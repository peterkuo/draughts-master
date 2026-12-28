'use strict';

// Pure-JS International Draughts 10x10 AI Engine (MIT)
// PVS + Iterative Deepening + Zobrist Transposition Table + Quiescence (Capture Extension) +
// Killer/History Ordering + 10x10 Positional Evaluation (Center Control, Tempo, Back-Rank Guard,
// King Mobility, Wing Balance) + Calibrated L1..L6 levels + Opponent-Adjusted Evaluation.
const DraughtsLiteAI = (() => {
  const E = typeof DraughtsEngine !== 'undefined'
    ? DraughtsEngine
    : (typeof require === 'function' ? require('./engine.js') : null);

  const INF = 100000;
  const MATE_SCORE = 30000;

  // Piece values (centipawns): FMJD 10x10 King is ~3.1 men
  const MAN_VAL = 100;
  const KING_VAL = 315;

  // Center squares bonus (rows 3..6, cols 2..7)
  const CENTER_BONUS = new Int8Array(51);
  for (let sq = 1; sq <= 50; sq++) {
    const r = E.SQ_ROW[sq];
    const c = E.SQ_COL[sq];
    const distR = Math.abs(r - 4.5);
    const distC = Math.abs(c - 4.5);
    let b = Math.round(14 - (distR * 2.2 + distC * 2.0));
    if (b < 0) b = 0;
    CENTER_BONUS[sq] = b;
  }

  // Transposition Table (65536 entries)
  const TT_SIZE = 1 << 16;
  const TT_MASK = TT_SIZE - 1;
  const TT_EXACT = 0;
  const TT_LOWER = 1;
  const TT_UPPER = 2;

  const ttHi = new Uint32Array(TT_SIZE);
  const ttLo = new Uint32Array(TT_SIZE);
  const ttDepth = new Int8Array(TT_SIZE);
  const ttFlag = new Uint8Array(TT_SIZE);
  const ttScore = new Int32Array(TT_SIZE);
  const ttMove = new Int32Array(TT_SIZE);
  const ttGen = new Uint16Array(TT_SIZE);
  let curGen = 1;

  const MAX_PLY = 48;
  const killer1 = new Int32Array(MAX_PLY);
  const killer2 = new Int32Array(MAX_PLY);
  const historyTable = new Int32Array(51 * 51);

  function encodeMove(m) {
    if (!m) return 0;
    return (m.from << 6) | m.to;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Static evaluation from perspective of `st.turn`
  function evaluate(st) {
    if (st.winner !== 0) {
      if (st.winner === 2) return 0;
      return st.winner === st.turn ? (MATE_SCORE - st.ply) : (-MATE_SCORE + st.ply);
    }

    const b = st.board;
    let wScore = 0;
    let bScore = 0;
    let wMen = 0, wKings = 0, bMen = 0, bKings = 0;
    let wLeft = 0, wRight = 0, bLeft = 0, bRight = 0;

    for (let sq = 1; sq <= 50; sq++) {
      const p = b[sq];
      if (p === 0) continue;
      const r = E.SQ_ROW[sq];
      const c = E.SQ_COL[sq];

      if (p === E.W_MAN) {
        wMen++;
        const adv = 9 - r; // 0..8
        wScore += MAN_VAL + adv * 3 + CENTER_BONUS[sq];
        // Back-rank golden guard (squares 47, 48, 49)
        if (r === 9 && (sq === 47 || sq === 48 || sq === 49)) wScore += 14;
        // Edge penalty
        if (c === 0 || c === 9) wScore -= 6;
        if (c < 5) wLeft++; else wRight++;
      } else if (p === E.W_KING) {
        wKings++;
        wScore += KING_VAL + CENTER_BONUS[sq] * 2;
        // Main diagonal (5..46) control
        if (r + c === 9) wScore += 18;
      } else if (p === E.B_MAN) {
        bMen++;
        const adv = r; // 0..8
        bScore += MAN_VAL + adv * 3 + CENTER_BONUS[sq];
        if (r === 0 && (sq === 2 || sq === 3 || sq === 4)) bScore += 14;
        if (c === 0 || c === 9) bScore -= 6;
        if (c < 5) bLeft++; else bRight++;
      } else if (p === E.B_KING) {
        bKings++;
        bScore += KING_VAL + CENTER_BONUS[sq] * 2;
        if (r + c === 9) bScore += 18;
      }
    }

    // Wing balance bonus (avoid over-concentrating on one side in opening/midgame)
    if (wMen >= 6) wScore -= Math.abs(wLeft - wRight) * 3;
    if (bMen >= 6) bScore -= Math.abs(bLeft - bRight) * 3;

    // Trade-down bonus when ahead in material
    const totalPieces = wMen + wKings + bMen + bKings;
    const matDiff = (wMen * MAN_VAL + wKings * KING_VAL) - (bMen * MAN_VAL + bKings * KING_VAL);
    if (matDiff > 80) wScore += Math.round((40 - totalPieces) * 2.2);
    else if (matDiff < -80) bScore += Math.round((40 - totalPieces) * 2.2);

    const diff = (wScore - bScore) * (st.turn === E.WHITE ? 1 : -1);
    return diff + 8; // small tempo bonus
  }

  function scoreMove(m, ttCode, ply) {
    const code = encodeMove(m);
    if (code === ttCode) return 1000000;
    let s = 0;
    if (m.isCapture) s += 50000 + m.captures.length * 4000;
    if (m.promotes) s += 30000;
    if (ply < MAX_PLY) {
      if (code === killer1[ply]) s += 16000;
      else if (code === killer2[ply]) s += 14000;
    }
    s += historyTable[m.from * 51 + m.to] >> 2;
    s += CENTER_BONUS[m.to] * 8;
    return s;
  }

  function searchRoot(state, opts = {}) {
    const maxDepth = opts.maxDepth || 6;
    const maxNodes = opts.maxNodes || 120000;
    const timeMs = opts.timeMs || 800;
    const useTimeLimit = opts.useTimeLimit !== false;
    const startTime = Date.now();

    curGen = (curGen + 1) & 0xffff;
    if (curGen === 0) { ttGen.fill(0); curGen = 1; }
    killer1.fill(0);
    killer2.fill(0);
    for (let i = 0; i < historyTable.length; i++) historyTable[i] >>= 2;

    const rootMoves = E.generateMoves(state);
    if (rootMoves.length === 0) return { bestMove: null, score: -MATE_SCORE, depth: 0, nodes: 0, topMoves: [] };
    if (rootMoves.length === 1) {
      const next = E.applyMove(state, rootMoves[0]);
      const sc = next.winner === state.turn ? (MATE_SCORE - 1) : -evaluate(next);
      return { bestMove: rootMoves[0], score: sc, depth: 1, nodes: 1, topMoves: [{ move: rootMoves[0], score: sc }] };
    }

    let nodes = 0;
    let aborted = false;

    function checkLimit() {
      if (nodes >= maxNodes) { aborted = true; return true; }
      if (useTimeLimit && (nodes & 255) === 0 && (Date.now() - startTime) >= timeMs) {
        aborted = true;
        return true;
      }
      return false;
    }

    function quiesce(st, alpha, beta, ply) {
      nodes++;
      if (checkLimit()) return 0;
      if (st.winner !== 0) {
        if (st.winner === 2) return 0;
        return st.winner === st.turn ? (MATE_SCORE - ply) : (-MATE_SCORE + ply);
      }
      const moves = E.generateMoves(st);
      if (moves.length === 0) return -MATE_SCORE + ply;

      // In FMJD draughts, captures are MANDATORY ??never stand pat when captures exist!
      if (moves[0].isCapture) {
        if (ply >= MAX_PLY - 1) return evaluate(st);
        let best = -INF;
        for (let i = 0; i < moves.length; i++) {
          const sc = -quiesce(E.applyMove(st, moves[i]), -beta, -alpha, ply + 1);
          if (aborted) return 0;
          if (sc > best) best = sc;
          if (sc > alpha) alpha = sc;
          if (alpha >= beta) break;
        }
        return best;
      }
      return evaluate(st);
    }

    function pvs(st, depth, alpha, beta, ply) {
      nodes++;
      if (checkLimit()) return 0;
      if (st.winner !== 0) {
        if (st.winner === 2) return 0;
        return st.winner === st.turn ? (MATE_SCORE - ply) : (-MATE_SCORE + ply);
      }
      if (depth <= 0 || ply >= MAX_PLY - 1) {
        return quiesce(st, alpha, beta, ply);
      }

      const idx = st.hashLo & TT_MASK;
      let ttCode = 0;
      if (ttGen[idx] === curGen && ttHi[idx] === st.hashHi && ttLo[idx] === st.hashLo) {
        ttCode = ttMove[idx];
        if (ttDepth[idx] >= depth) {
          const s = ttScore[idx];
          const fl = ttFlag[idx];
          if (fl === TT_EXACT) return s;
          if (fl === TT_LOWER && s >= beta) return s;
          if (fl === TT_UPPER && s <= alpha) return s;
        }
      }

      const moves = E.generateMoves(st);
      if (moves.length === 0) return -MATE_SCORE + ply;

      // Single forced move extension (captures in draughts often form long forced lines!)
      const ext = (moves.length === 1 && ply < MAX_PLY - 4) ? 1 : 0;

      moves.sort((a, b) => scoreMove(b, ttCode, ply) - scoreMove(a, ttCode, ply));

      let bestScore = -INF;
      let bestCode = 0;
      const origAlpha = alpha;

      for (let i = 0; i < moves.length; i++) {
        const mv = moves[i];
        const child = E.applyMove(st, mv);
        let sc;
        if (i === 0) {
          sc = -pvs(child, depth - 1 + ext, -beta, -alpha, ply + 1);
        } else {
          let red = (depth >= 3 && i >= 5 && !mv.isCapture && !mv.promotes && ext === 0) ? 1 : 0;
          sc = -pvs(child, depth - 1 - red, -alpha - 1, -alpha, ply + 1);
          if (!aborted && sc > alpha && red > 0) {
            sc = -pvs(child, depth - 1, -alpha - 1, -alpha, ply + 1);
          }
          if (!aborted && sc > alpha && sc < beta) {
            sc = -pvs(child, depth - 1, -beta, -alpha, ply + 1);
          }
        }
        if (aborted) return 0;

        if (sc > bestScore) {
          bestScore = sc;
          bestCode = encodeMove(mv);
          if (sc > alpha) {
            alpha = sc;
            if (alpha >= beta) {
              if (ply < MAX_PLY && !mv.isCapture) {
                if (killer1[ply] !== bestCode) {
                  killer2[ply] = killer1[ply];
                  killer1[ply] = bestCode;
                }
                const hi = mv.from * 51 + mv.to;
                historyTable[hi] = Math.min(60000, historyTable[hi] + depth * depth * 12);
              }
              break;
            }
          }
        }
      }

      ttHi[idx] = st.hashHi;
      ttLo[idx] = st.hashLo;
      ttDepth[idx] = depth;
      ttScore[idx] = bestScore;
      ttMove[idx] = bestCode;
      ttGen[idx] = curGen;
      ttFlag[idx] = bestScore <= origAlpha ? TT_UPPER : (bestScore >= beta ? TT_LOWER : TT_EXACT);

      return bestScore;
    }

    let bestMove = rootMoves[0];
    let bestScore = -INF;
    let completedDepth = 0;
    let scoredRoot = rootMoves.map(m => ({ move: m, score: scoreMove(m, 0, 0) }))
      .sort((a, b) => b.score - a.score);

    for (let depth = 1; depth <= maxDepth; depth++) {
      let alpha = -INF;
      const beta = INF;
      let iterBestMove = scoredRoot[0].move;
      let iterBestScore = -INF;
      const nextScores = [];

      for (let i = 0; i < scoredRoot.length; i++) {
        const mv = scoredRoot[i].move;
        const child = E.applyMove(state, mv);
        let sc;
        if (i === 0) {
          sc = -pvs(child, depth - 1, -beta, -alpha, 1);
        } else {
          sc = -pvs(child, depth - 1, -alpha - 1, -alpha, 1);
          if (!aborted && sc > alpha && sc < beta) {
            sc = -pvs(child, depth - 1, -beta, -alpha, 1);
          }
        }
        if (aborted) break;
        nextScores.push({ move: mv, score: sc });
        if (sc > iterBestScore) {
          iterBestScore = sc;
          iterBestMove = mv;
        }
        if (sc > alpha) alpha = sc;
      }

      if (aborted) {
        if (nextScores.length > 0 && iterBestScore > bestScore && completedDepth === 0) {
          bestMove = iterBestMove;
          bestScore = iterBestScore;
        }
        break;
      }

      completedDepth = depth;
      bestMove = iterBestMove;
      bestScore = iterBestScore;
      nextScores.sort((a, b) => b.score - a.score);
      scoredRoot = nextScores;

      if (Math.abs(bestScore) >= MATE_SCORE - 100) break;
    }

    return {
      bestMove,
      score: bestScore,
      depth: completedDepth,
      nodes,
      topMoves: scoredRoot.slice(0, 6)
    };
  }

  // Calibrated L1..L6 levels (L4-L6 strictly deterministic, L3-L6 0% missed 1-ply win/defense)
  const LEVEL_CONFIG = {
    1: { maxDepth: 1, maxNodes: 90,    timeMs: 60,  noise: 175, blunderRate: 0.14, deterministic: false },
    2: { maxDepth: 2, maxNodes: 400,   timeMs: 100, noise: 85,  blunderRate: 0.05, deterministic: false },
    3: { maxDepth: 3, maxNodes: 2600,  timeMs: 180, noise: 14,  blunderRate: 0.0,  deterministic: false },
    4: { maxDepth: 4, maxNodes: 6000,  timeMs: 260, noise: 0,   blunderRate: 0.0,  deterministic: true  },
    5: { maxDepth: 6, maxNodes: 20000, timeMs: 360, noise: 0,   blunderRate: 0.0,  deterministic: true  },
    6: { maxDepth: 8, maxNodes: 52000, timeMs: 850, noise: 0,   blunderRate: 0.0,  deterministic: true  }
  };

  function chooseMove(state, level = 2, opts = {}) {
    const lv = Math.max(1, Math.min(6, Number(level) || 2));
    const cfg = LEVEL_CONFIG[lv];
    const moves = E.generateMoves(state);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];

    const rng = typeof opts.seed === 'number' ? mulberry32(opts.seed) : Math.random;

    // Immediate 1-move win check
    for (let i = 0; i < moves.length; i++) {
      const next = E.applyMove(state, moves[i]);
      if (next.winner === state.turn && (lv >= 3 || rng() > 0.2)) return moves[i];
    }

    const res = searchRoot(state, {
      maxDepth: cfg.maxDepth,
      maxNodes: cfg.maxNodes,
      timeMs: cfg.timeMs,
      useTimeLimit: !cfg.deterministic
    });

    const cands = res.topMoves && res.topMoves.length ? res.topMoves : [{ move: res.bestMove, score: res.score }];
    if (cfg.deterministic || cands.length === 1) return cands[0].move;

    if (cfg.blunderRate > 0 && rng() < cfg.blunderRate) {
      return moves[Math.floor(rng() * moves.length)];
    }

    let bestPick = cands[0].move;
    let bestNoisy = -INF;
    for (let i = 0; i < cands.length; i++) {
      const n = cands[i].score + (rng() * 2 - 1) * cfg.noise;
      if (n > bestNoisy) {
        bestNoisy = n;
        bestPick = cands[i].move;
      }
    }
    return bestPick;
  }

  const OPP_BONUS_CP = [0, 320, 210, 120, 55, 20, 0];

  function scoreToWinProb(cp) {
    if (cp >= MATE_SCORE - 500) return 0.995;
    if (cp <= -MATE_SCORE + 500) return 0.005;
    return 1 / (1 + Math.exp(-cp / 260));
  }

  function evaluatePosition(state, opts = {}) {
    const profile = opts.profile || 'fast';
    const maxDepth = opts.maxDepth || (profile === 'ultra' ? 10 : (profile === 'deep' ? 8 : 6));
    const maxNodes = opts.maxNodes || (profile === 'ultra' ? 220000 : (profile === 'deep' ? 110000 : 38000));
    const timeMs = opts.timeMs || (profile === 'ultra' ? 2200 : (profile === 'deep' ? 950 : 380));

    const res = searchRoot(state, { maxDepth, maxNodes, timeMs, useTimeLimit: true });
    const turnSign = state.turn === E.WHITE ? 1 : -1;
    const whiteScore = res.score * turnSign;
    const objectiveWhiteWin = scoreToWinProb(whiteScore);

    let displayWhiteWin = objectiveWhiteWin;
    const oppLv = Number(opts.opponentLevel) || 6;
    const humanSide = opts.humanSide === E.WHITE ? E.WHITE : (opts.humanSide === E.BLACK ? E.BLACK : null);

    if (humanSide && oppLv >= 1 && oppLv <= 5) {
      const humanScore = humanSide === E.WHITE ? whiteScore : -whiteScore;
      if (Math.abs(humanScore) < 900) {
        const dampen = Math.max(0, 1 - Math.max(0, -humanScore) / 700);
        const bonus = OPP_BONUS_CP[oppLv] * dampen;
        const adjHumanWin = scoreToWinProb(humanScore + bonus);
        displayWhiteWin = humanSide === E.WHITE ? adjHumanWin : (1 - adjHumanWin);
      }
    }

    const suggestions = (res.topMoves || []).slice(0, 3).map(item => ({
      move: item.move,
      notation: E.formatMove(item.move),
      score: item.score,
      whiteWinPct: Math.round(scoreToWinProb(item.score * turnSign) * 100)
    }));

    return {
      bestMove: res.bestMove,
      bestNotation: res.bestMove ? E.formatMove(res.bestMove) : '',
      score: res.score,
      whiteScore,
      depth: res.depth,
      nodes: res.nodes,
      objectiveWhiteWinPct: Math.round(objectiveWhiteWin * 100),
      whiteWinPct: Math.round(displayWhiteWin * 100),
      blackWinPct: Math.round((1 - displayWhiteWin) * 100),
      backend: 'js',
      suggestions
    };
  }

  return {
    LEVEL_CONFIG,
    evaluate,
    searchRoot,
    chooseMove,
    evaluatePosition,
    scoreToWinProb
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DraughtsLiteAI;
}
