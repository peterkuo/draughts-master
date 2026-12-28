'use strict';

// International Draughts Grandmaster AI Adapter (GPL-3.0)
// - Lv.1–5 delegate directly to calibrated pure-JS DraughtsLiteAI (zero cold-start latency, R120).
// - Lv.6 ("Grandmaster") and ◎ Evaluate run Fabien Letouzey's Scan 3.1 WASM (world-champion engine,
//   with 8.55 MB pattern evaluation weights + 2/3-piece bitbases) in a background Web Worker,
//   with clean fallback to DraughtsLiteAI when offline (file://) or if WASM fails to load.
const DraughtsAI = (() => {
  const getEngine = () => (typeof DraughtsEngine !== 'undefined' ? DraughtsEngine : require('./engine.js'));
  const getLite = () => {
    if (typeof DraughtsLiteAI !== 'undefined') return DraughtsLiteAI;
    if (typeof globalThis !== 'undefined' && globalThis.DraughtsLiteAI) return globalThis.DraughtsLiteAI;
    if (typeof require === 'function') {
      try { return require('./lite-ai.js'); } catch {}
    }
    return null;
  };

  let worker = null;
  let readyPromise = null;
  let workerBroken = false;
  let currentJob = null;

  function canUseScanWorker() {
    if (workerBroken) return false;
    if (typeof Worker === 'undefined' || typeof location === 'undefined') return false;
    if (location.protocol === 'file:') return false;
    return true;
  }

  function resetWorker() {
    if (worker) {
      try { worker.terminate(); } catch {}
      worker = null;
    }
    readyPromise = null;
    currentJob = null;
  }

  function ensureScanReady() {
    if (!canUseScanWorker()) return Promise.reject(new Error('Scan WASM unavailable in this environment'));
    if (readyPromise) return readyPromise;

    readyPromise = new Promise((resolve, reject) => {
      try {
        const w = new Worker('./vendor/scan/scan_normal.wasm.js');
        worker = w;
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resetWorker();
            reject(new Error('Scan WASM init timeout'));
          }
        }, 20000);

        w.onerror = () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            workerBroken = true;
            resetWorker();
            reject(new Error('Scan WASM worker error'));
          } else if (currentJob) {
            const job = currentJob;
            currentJob = null;
            job.reject(new Error('Scan worker crashed'));
            resetWorker();
          }
        };

        w.onmessage = ev => {
          const line = String(ev.data || '').trim();
          if (!line) return;
          if (!settled) {
            if (line === 'wait') {
              w.postMessage('init');
            } else if (line === 'ready') {
              settled = true;
              clearTimeout(timer);
              resolve(w);
            }
            return;
          }
          if (currentJob) currentJob.onLine(line);
        };

        w.postMessage('hub');
      } catch (err) {
        workerBroken = true;
        resetWorker();
        reject(err);
      }
    });

    return readyPromise;
  }

  // Parse Scan Hub `info depth=14 ... score=0.45 pv="32-28 18-23"` & `done move=32-28`
  function parseHubFields(line) {
    const out = {};
    const rx = /(\w+)=("([^"]*)"|(\S+))/g;
    let m;
    while ((m = rx.exec(line)) !== null) {
      out[m[1]] = m[3] !== undefined ? m[3] : m[4];
    }
    return out;
  }

  async function queryScan(state, opts = {}) {
    const E = getEngine();
    const w = await ensureScanReady();
    const moveTimeSec = Math.max(0.15, Math.min(4.0, (opts.timeMs || 800) / 1000));
    const hubPos = E.toHubPosition(state);

    // Abort any previous job cleanly
    if (currentJob) {
      try { w.postMessage('stop'); } catch {}
      currentJob.resolve(currentJob.bestSoFar());
      currentJob = null;
    }

    return new Promise((resolve, reject) => {
      let bestMoveStr = '';
      let depth = 0;
      let scoreMen = 0;
      let pvTokens = [];
      let done = false;

      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(hardTimer);
        if (currentJob && currentJob.id === jobId) currentJob = null;
        resolve({ bestMoveStr, depth, scoreMen, pvTokens });
      };

      const hardTimer = setTimeout(() => {
        try { w.postMessage('stop'); } catch {}
        finish();
      }, Math.round(moveTimeSec * 1000) + 2500);

      const jobId = Date.now() + Math.random();
      currentJob = {
        id: jobId,
        bestSoFar: () => ({ bestMoveStr, depth, scoreMen, pvTokens }),
        resolve: finish,
        reject: err => {
          if (done) return;
          done = true;
          clearTimeout(hardTimer);
          reject(err);
        },
        onLine(line) {
          if (line.startsWith('info ')) {
            const f = parseHubFields(line);
            if (f.depth) depth = Math.max(depth, Number(f.depth) || 0);
            if (f.score !== undefined) {
              const s = parseFloat(f.score);
              if (Number.isFinite(s)) scoreMen = s;
            }
            if (f.pv) {
              pvTokens = f.pv.trim().split(/\s+/).filter(Boolean);
              if (pvTokens.length > 0 && !bestMoveStr) bestMoveStr = pvTokens[0];
            }
          } else if (line.startsWith('done ')) {
            const f = parseHubFields(line);
            if (f.move) bestMoveStr = f.move;
            finish();
          }
        }
      };

      w.postMessage('new-game');
      w.postMessage(`pos pos=${hubPos}`);
      w.postMessage(`level move-time=${moveTimeSec.toFixed(2)}`);
      w.postMessage('go think');
    });
  }

  function scoreMenToCp(scoreMen) {
    if (scoreMen >= 90) return 29000;
    if (scoreMen <= -90) return -29000;
    return Math.round(scoreMen * 100);
  }

  // Synchronous API (for L1-L5 & offline fallback)
  function chooseMove(state, level = 2, opts = {}) {
    const lite = getLite();
    return lite ? lite.chooseMove(state, level, opts) : null;
  }

  function evaluatePosition(state, opts = {}) {
    const lite = getLite();
    return lite ? lite.evaluatePosition(state, opts) : null;
  }

  // Async API: Lv.1–5 use calibrated DraughtsLiteAI; Lv.6 uses Scan 3.1 WASM!
  async function chooseMoveAsync(state, level = 2, opts = {}) {
    const E = getEngine();
    const lv = Math.max(1, Math.min(6, Number(level) || 2));
    const legal = E.generateMoves(state);
    if (legal.length === 0) return null;
    if (legal.length === 1) return legal[0];

    if (lv < 6 || !canUseScanWorker()) {
      return chooseMove(state, lv, opts);
    }

    try {
      const scanRes = await queryScan(state, { timeMs: opts.timeMs || 850 });
      if (scanRes && scanRes.bestMoveStr) {
        const parsed = E.parseMove(state, scanRes.bestMoveStr);
        if (parsed) return parsed;
      }
    } catch {}
    return chooseMove(state, 6, opts);
  }

  async function evaluatePositionAsync(state, opts = {}) {
    const E = getEngine();
    const lite = getLite();
    const profile = opts.profile || 'fast';
    const timeMs = profile === 'ultra' ? 2400 : (profile === 'deep' ? 1100 : 450);

    if (canUseScanWorker()) {
      try {
        const scanRes = await queryScan(state, { timeMs });
        const bestMove = scanRes.bestMoveStr ? E.parseMove(state, scanRes.bestMoveStr) : null;
        if (bestMove) {
          const cp = scoreMenToCp(scanRes.scoreMen);
          const turnSign = state.turn === E.WHITE ? 1 : -1;
          const whiteScore = cp * turnSign;
          const objWhiteWin = lite ? lite.scoreToWinProb(whiteScore) : (1 / (1 + Math.exp(-whiteScore / 260)));

          let dispWhiteWin = objWhiteWin;
          const oppLv = Number(opts.opponentLevel) || 6;
          const humanSide = opts.humanSide === E.WHITE ? E.WHITE : (opts.humanSide === E.BLACK ? E.BLACK : null);
          const OPP_BONUS = [0, 320, 210, 120, 55, 20, 0];
          if (humanSide && oppLv >= 1 && oppLv <= 5) {
            const hScore = humanSide === E.WHITE ? whiteScore : -whiteScore;
            if (Math.abs(hScore) < 900) {
              const dampen = Math.max(0, 1 - Math.max(0, -hScore) / 700);
              const adj = lite ? lite.scoreToWinProb(hScore + OPP_BONUS[oppLv] * dampen) : 0.5;
              dispWhiteWin = humanSide === E.WHITE ? adj : (1 - adj);
            }
          }

          return {
            bestMove,
            bestNotation: E.formatMove(bestMove),
            score: cp,
            whiteScore,
            depth: scanRes.depth || 12,
            pvTokens: scanRes.pvTokens || [E.formatMove(bestMove)],
            objectiveWhiteWinPct: Math.round(objWhiteWin * 100),
            whiteWinPct: Math.round(dispWhiteWin * 100),
            blackWinPct: Math.round((1 - dispWhiteWin) * 100),
            backend: 'scan-wasm',
            suggestions: [{
              move: bestMove,
              notation: E.formatMove(bestMove),
              score: cp,
              whiteWinPct: Math.round(objWhiteWin * 100)
            }]
          };
        }
      } catch {}
    }

    return evaluatePosition(state, opts);
  }

  function getBackendStatus() {
    if (worker && readyPromise && !workerBroken) return 'scan-wasm';
    return canUseScanWorker() ? 'scan-ready' : 'lite-js';
  }

  return {
    chooseMove,
    chooseMoveAsync,
    evaluatePosition,
    evaluatePositionAsync,
    ensureScanReady,
    getBackendStatus,
    resetWorker
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DraughtsAI;
}
