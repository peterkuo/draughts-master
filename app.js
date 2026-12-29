'use strict';

// International Draughts 10x10 (FMJD) Main UI Controller
// Full-bleed 10x10 SVG board (50 dark squares 1..50), click + drag play,
// calibrated L1-L6 AI, opponent-adjusted Eval + Eval Bar, Study Mode (with Guess Mode),
// Endgame Setup, PDN/FEN Import-Export, Post-Game 3-Mistake Review, QR Share, and P2P + Spectators.
(() => {
  const E = DraughtsEngine;
  const AI = DraughtsAI;
  const Classics = DraughtsClassics;
  const CFG = typeof DraughtsConfig !== 'undefined'
    ? DraughtsConfig
    : { id: 'draughts-master', publicUrl: 'https://peterkuo.github.io/draughts-master/', downloadPrefix: 'draughts-master', levels: [1, 2, 3, 4, 5, 6], defaultLevel: 2, isMaster: true };

  const STORAGE_KEY = 'taione:draughts-master:v1';
  const LANG_KEY = 'taione:draughts-master:lang';
  const MISTAKES_KEY = 'taione:draughts-master:mistakes:v1';
  const SCHEMA_VERSION = 1;
  const VALID_THEMES = new Set(['pine', 'wood', 'contrast']);
  const VALID_PROFILES = new Set(['fast', 'deep', 'ultra']);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const BG_PRESETS = {
    warm: { bg: '#f4f1e8', surface: '#fbf9f3', btn: '#e7e2d5', active: '#dcd5c4', ink: '#2c2a26', muted: '#5c564c', line: '#d6cfc0', accent: '#38574a', accentInk: '#ffffff', red: '#b52b27', dark: false },
    parchment: { bg: '#dfd9cb', surface: '#e8e2d5', btn: '#d5cebe', active: '#c8c0ae', ink: '#27231e', muted: '#524b41', line: '#c4bba8', accent: '#355245', accentInk: '#ffffff', red: '#a82622', dark: false },
    sage: { bg: '#d3dfd4', surface: '#dfe9e0', btn: '#c8d6c9', active: '#bacab9', ink: '#1e2820', muted: '#465448', line: '#b4c6b6', accent: '#2c5540', accentInk: '#ffffff', red: '#a42622', dark: false },
    slate: { bg: '#d4dce3', surface: '#e0e7ed', btn: '#c8d2dc', active: '#b9c5d1', ink: '#1d252d', muted: '#47535f', line: '#b2beca', accent: '#2b4f6e', accentInk: '#ffffff', red: '#a42622', dark: false },
    walnut: { bg: '#231f1b', surface: '#2e2923', btn: '#3a332b', active: '#473e34', ink: '#f3ece0', muted: '#c2b6a3', line: '#4d443a', accent: '#7da68d', accentInk: '#141c17', red: '#ff8c82', dark: true },
    charcoal: { bg: '#161918', surface: '#202523', btn: '#2a312e', active: '#353e3a', ink: '#eef1ed', muted: '#b1bbb5', line: '#3b4440', accent: '#7bb396', accentInk: '#111814', red: '#ff8c82', dark: true }
  };

  const $ = id => document.getElementById(id);

  function showErrorEscape() {
    const box = $('errorEscape');
    if (box) box.hidden = false;
  }
  window.addEventListener('error', () => showErrorEscape());
  window.addEventListener('unhandledrejection', ev => {
    if (ev && ev.reason && ev.reason.name === 'AbortError') return;
    showErrorEscape();
  });

  function hexToRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    const c = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return '#' + c(r) + c(g) + c(b);
  }
  function relLum([r, g, b]) {
    const f = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function deriveCustomPalette(hex) {
    const rgb = hexToRgb(hex) || [244, 241, 232];
    const dark = relLum(rgb) < 0.32;
    const s = d => rgbToHex(rgb[0] + d, rgb[1] + d, rgb[2] + d);
    return {
      bg: rgbToHex(...rgb), surface: s(dark ? 14 : 11), btn: s(dark ? 26 : -14), active: s(dark ? 38 : -26),
      ink: dark ? '#f2f0eb' : '#1f1d1a', muted: dark ? '#c2beb5' : '#4a4640', line: s(dark ? 42 : -30),
      accent: dark ? '#7cb396' : '#2f5242', accentInk: dark ? '#101814' : '#ffffff', red: dark ? '#ff8c82' : '#a82622', dark
    };
  }
  function applyBgTheme(key, customHex) {
    const p = key === 'custom' ? deriveCustomPalette(customHex) : (BG_PRESETS[key] || BG_PRESETS.warm);
    const rs = document.documentElement.style;
    rs.setProperty('--bg', p.bg);
    rs.setProperty('--surface', p.surface);
    rs.setProperty('--btn', p.btn);
    rs.setProperty('--btn-active', p.active);
    rs.setProperty('--ink', p.ink);
    rs.setProperty('--muted', p.muted);
    rs.setProperty('--line', p.line);
    rs.setProperty('--accent', p.accent);
    rs.setProperty('--accent-ink', p.accentInk);
    rs.setProperty('--red', p.red);
    document.body.dataset.bgDark = p.dark ? '1' : '0';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', p.bg);
    for (const sw of document.querySelectorAll('.bg-swatch')) {
      sw.setAttribute('aria-checked', String(sw.dataset.bgTheme === key));
    }
    if ($('bgColorPicker')) {
      $('bgColorPicker').value = key === 'custom' && /^#[0-9a-f]{6}$/i.test(customHex || '') ? customHex : p.bg;
    }
  }

  // --- Audio (subtle wooden tap, with pagehide release) ---
  let audioCtx = null;
  function playTap(isCapture = false, isCrown = false) {
    if (!state.prefs.sound || typeof AudioContext === 'undefined') return;
    try {
      if (!audioCtx) audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isCrown ? 620 : (isCapture ? 460 : 320), now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } catch {}
  }
  window.addEventListener('pagehide', () => {
    if (audioCtx) {
      try { audioCtx.close(); } catch {}
      audioCtx = null;
    }
  });

  // --- i18n ---
  let langPref = 'auto';
  let entryLang = matchLanguage(new URLSearchParams(location.search).get('lang'));
  let currentLang = 'en';

  function resolveLang(pref) {
    if (pref && pref !== 'auto' && Object.hasOwn(messages, pref)) return pref;
    return detectLanguage(navigator.languages, navigator.language);
  }
  function t(key, vars) {
    let s = (messages[currentLang] && messages[currentLang][key]) || (messages.en && messages.en[key]) || '';
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', String(v));
    }
    return s;
  }

  // --- Toast & Clipboard ---
  function showToast(msg, anchorEl) {
    const toast = $('appToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('fading');
    try {
      if (toast.matches(':popover-open')) toast.hidePopover();
      toast.showPopover();
    } catch { toast.hidden = false; }
    const vw = window.innerWidth, vh = window.innerHeight;
    let left = Math.round((vw - toast.offsetWidth) / 2);
    let top = Math.round(vh - toast.offsetHeight - 28);
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const r = anchorEl.getBoundingClientRect();
      left = Math.max(10, Math.min(vw - toast.offsetWidth - 10, Math.round(r.left + r.width / 2 - toast.offsetWidth / 2)));
      top = Math.max(10, Math.round(r.top - toast.offsetHeight - 8));
      if (top < 10) top = Math.min(vh - toast.offsetHeight - 10, Math.round(r.bottom + 8));
    }
    toast.style.left = left + 'px';
    toast.style.top = top + 'px';
    clearTimeout(toast._t1);
    clearTimeout(toast._t2);
    toast._t1 = setTimeout(() => toast.classList.add('fading'), 1550);
    toast._t2 = setTimeout(() => {
      try { toast.hidePopover(); } catch { toast.hidden = true; }
      toast.classList.remove('fading');
    }, 1820);
  }

  async function copyText(text, okMsg, anchorEl) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(okMsg || t('copiedUrl'), anchorEl);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) {
        showToast(okMsg || t('copiedUrl'), anchorEl);
        return true;
      }
    } catch {}
    const row = $('copyFallbackRow');
    if (row) {
      $('copyFallbackLabel').textContent = t('copyFallback');
      const inp = $('copyFallbackInput');
      inp.value = text;
      row.hidden = false;
      inp.focus();
      inp.select();
    }
    return false;
  }

  // --- App State ---
  const initBoard = E.createInitialState();
  const state = {
    mode: 'solo', // 'solo' | 'local' | 'online' | 'spectate' | 'study' | 'setup'
    level: CFG.defaultLevel || 2,
    humanSide: E.WHITE, // White moves first in 10x10 FMJD
    flipped: false, // false = White at bottom (rows 6..9), true = Black at bottom
    startState: initBoard,
    history: [initBoard],
    moves: [],
    viewPly: 0,
    selectedSq: null,
    evalOn: false,
    evalResult: null,
    aiThinking: false,
    // Study mode
    studyGame: null,
    studyCat: 'all',
    studyGuess: false,
    studyPlayTimer: null,
    studyEvalPaused: false,
    returnToStudy: null,
    // Setup mode
    setupBoard: null,
    setupBrush: 'w',
    // P2P & Local 2P
    pvpSession: null,
    pvpRole: null,
    pvpRoomCode: '',
    pvpMySide: E.WHITE,
    pvpConnected: false,
    pvpSpectators: 0,
    pvpRules: { undo: 'consent', assist: 'off' },
    pvpPending: null,
    localOrient: 'same',
    // Preferences
    prefs: {
      sound: true,
      showNums: true,
      boardTheme: 'pine',
      bgTheme: 'warm',
      bgCustom: '#f4f1e8',
      evalProfile: 'fast'
    }
  };

  let aiTimer = null;
  let newGameArmed = false;
  let newGameArmTimer = null;

  function currentBoard() {
    return state.history[state.viewPly] || state.startState;
  }

  function isHumanTurn() {
    const b = currentBoard();
    if (b.winner !== 0) return false;
    if (state.mode === 'setup' || state.mode === 'spectate') return false;
    if (state.mode === 'study') return state.studyGuess && state.viewPly < state.moves.length;
    if (state.mode === 'solo') return !state.aiThinking && b.turn === state.humanSide;
    if (state.mode === 'local') return true;
    if (state.mode === 'online') return state.pvpConnected && b.turn === state.pvpMySide;
    return false;
  }

  function canUseEval() {
    if (state.mode === 'setup') return false;
    if (state.mode === 'study' && state.studyGuess) return false;
    if (state.mode === 'local' || state.mode === 'online') {
      const a = state.pvpRules.assist || 'off';
      if (a === 'off') return false;
      const side = state.mode === 'online' ? state.pvpMySide : currentBoard().turn;
      if (a === 'white' && side !== E.WHITE) return false;
      if (a === 'black' && side !== E.BLACK) return false;
    }
    return true;
  }

  // --- Persistence ---
  function saveLocal() {
    if (state.mode === 'online' || state.mode === 'spectate' || state.mode === 'study' || state.mode === 'setup') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        level: state.level,
        humanSide: state.humanSide,
        flipped: state.flipped,
        prefs: state.prefs,
        startFen: E.toFEN(state.startState),
        moves: state.moves.map(m => m.notation || E.formatMove(m)),
        viewPly: state.viewPly
      }));
    } catch {}
  }

  function loadLocal() {
    try {
      const savedLang = localStorage.getItem(LANG_KEY);
      if (savedLang && Object.hasOwn(messages, savedLang)) langPref = savedLang;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (!d || typeof d !== 'object' || (d.schemaVersion !== undefined && d.schemaVersion !== SCHEMA_VERSION)) {
        try { localStorage.removeItem(STORAGE_KEY); } catch {}
        return;
      }
      if (Number.isInteger(d.level) && d.level >= 1 && d.level <= 6) state.level = d.level;
      if (d.humanSide === E.WHITE || d.humanSide === E.BLACK) state.humanSide = d.humanSide;
      if (typeof d.flipped === 'boolean') state.flipped = d.flipped;
      if (d.prefs && typeof d.prefs === 'object') {
        if (typeof d.prefs.sound === 'boolean') state.prefs.sound = d.prefs.sound;
        if (typeof d.prefs.showNums === 'boolean') state.prefs.showNums = d.prefs.showNums;
        if (VALID_THEMES.has(d.prefs.boardTheme)) state.prefs.boardTheme = d.prefs.boardTheme;
        if (d.prefs.bgTheme === 'custom' || Object.hasOwn(BG_PRESETS, d.prefs.bgTheme)) state.prefs.bgTheme = d.prefs.bgTheme;
        if (typeof d.prefs.bgCustom === 'string' && /^#[0-9a-f]{6}$/i.test(d.prefs.bgCustom)) state.prefs.bgCustom = d.prefs.bgCustom;
        if (VALID_PROFILES.has(d.prefs.evalProfile)) state.prefs.evalProfile = d.prefs.evalProfile;
      }
      if (typeof d.startFen === 'string') {
        const st0 = E.fromFEN(d.startFen);
        if (st0) {
          let cur = st0;
          const hist = [st0];
          const mvs = [];
          for (const tok of (Array.isArray(d.moves) ? d.moves : [])) {
            const mv = E.parseMove(cur, tok);
            if (!mv) break;
            cur = E.applyMove(cur, mv);
            mvs.push(cur.lastMove);
            hist.push(cur);
          }
          state.startState = st0;
          state.history = hist;
          state.moves = mvs;
          state.viewPly = Math.min(hist.length - 1, Math.max(0, Number.isInteger(d.viewPly) ? d.viewPly : hist.length - 1));
        }
      }
    } catch {
      try { localStorage.removeItem(STORAGE_KEY); } catch {}
    }
  }

  // --- SVG 10x10 Board Rendering (Full-Bleed 520x520) ---
  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  // flipped === false -> White (rows 6..9) at bottom (vr = r, vc = c)
  // flipped === true  -> Black (rows 0..3) at bottom (vr = 9 - r, vc = 9 - c)
  function toVisualRC(r, c) {
    return state.flipped ? [9 - r, 9 - c] : [r, c];
  }

  const PAD = 10;
  const CELL = 50; // 10 * 50 + 20 = 520

  function sqCenter(sq) {
    const r = E.SQ_ROW[sq];
    const c = E.SQ_COL[sq];
    const [vr, vc] = toVisualRC(r, c);
    return [PAD + vc * CELL + CELL / 2, PAD + vr * CELL + CELL / 2];
  }

  function renderBoard() {
    const svg = $('boardSvg');
    if (!svg) return;
    svg.textContent = '';

    // Minimal frame for maximum full-bleed 10x10 board area
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: 520, height: 520, rx: 10, fill: 'var(--board-frame)' }));
    svg.appendChild(svgEl('rect', { x: PAD - 2, y: PAD - 2, width: 504, height: 504, rx: 4, fill: '#23201b' }));

    const bState = state.mode === 'setup' ? state.setupBoard : currentBoard();
    const legal = state.mode === 'setup' ? [] : E.generateMoves(bState);
    const hasCap = legal.length > 0 && legal[0].isCapture;
    const lastMove = (state.mode !== 'setup' && state.viewPly > 0) ? state.moves[state.viewPly - 1] : null;

    const forcedFrom = new Set();
    if (hasCap && bState.winner === 0 && state.mode !== 'spectate') {
      for (const m of legal) forcedFrom.add(m.from);
    }

    const selMoves = state.selectedSq ? legal.filter(m => m.from === state.selectedSq) : [];
    const targetMap = new Map();
    for (const m of selMoves) targetMap.set(m.to, m);

    // 1. 10x10 squares
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const [vr, vc] = toVisualRC(r, c);
        const x = PAD + vc * CELL;
        const y = PAD + vr * CELL;
        const isDark = (r + c) % 2 === 1;
        const sq = isDark ? E.rcToSq(r, c) : 0;

        const rect = svgEl('rect', {
          x, y, width: CELL, height: CELL,
          fill: isDark ? 'var(--sq-dark)' : 'var(--sq-light)'
        });
        if (isDark) {
          rect.style.cursor = 'pointer';
          rect.addEventListener('click', () => onSquareClick(sq));
        }
        svg.appendChild(rect);

        if (lastMove && isDark && (sq === lastMove.from || sq === lastMove.to)) {
          svg.appendChild(svgEl('rect', {
            x: x + 1.5, y: y + 1.5, width: CELL - 3, height: CELL - 3, rx: 3,
            fill: sq === lastMove.to ? 'rgba(244, 200, 76, 0.36)' : 'rgba(244, 200, 76, 0.20)',
            'pointer-events': 'none'
          }));
        }

        if (isDark && state.prefs.showNums) {
          const nt = svgEl('text', {
            x: x + 2.5, y: y + 9.5,
            fill: 'rgba(255, 255, 255, 0.72)',
            'font-size': '8.5', 'font-weight': '700', 'pointer-events': 'none'
          });
          nt.textContent = String(sq);
          svg.appendChild(nt);
        }
      }
    }

    // 2. Multi-jump dashed preview paths for selected piece
    for (const m of selMoves) {
      if (m.path && m.path.length > 2) {
        const pts = m.path.map(s => sqCenter(s).join(',')).join(' ');
        svg.appendChild(svgEl('polyline', {
          points: pts, fill: 'none', stroke: 'rgba(255, 224, 118, 0.88)',
          'stroke-width': 3, 'stroke-dasharray': '5 4', 'pointer-events': 'none'
        }));
      }
    }

    // 3. Pieces (1..50)
    for (let sq = 1; sq <= 50; sq++) {
      const p = bState.board[sq];
      if (p === E.EMPTY) continue;
      const [cx, cy] = sqCenter(sq);
      const isBlack = p < 0;
      const isKing = E.isKing(p);

      const g = svgEl('g', { style: 'cursor:pointer' });
      g.addEventListener('click', () => onSquareClick(sq));

      if (forcedFrom.has(sq)) {
        g.appendChild(svgEl('circle', {
          cx, cy, r: 21.5, fill: 'none', stroke: '#f2b84b',
          'stroke-width': 2.5, 'stroke-dasharray': '4 3'
        }));
      }
      if (state.selectedSq === sq) {
        g.appendChild(svgEl('circle', {
          cx, cy, r: 22, fill: 'none', stroke: '#ffe37a', 'stroke-width': 3
        }));
      }

      // Drop shadow
      g.appendChild(svgEl('circle', { cx: cx + 1, cy: cy + 2, r: 18.5, fill: 'rgba(0,0,0,0.34)' }));
      // Disc
      g.appendChild(svgEl('circle', {
        cx, cy, r: 18.5,
        fill: isBlack ? '#242320' : '#f4eee0',
        stroke: isBlack ? '#0f0e0c' : '#b7aa92',
        'stroke-width': 1.7
      }));
      // Inner concentric ridge
      g.appendChild(svgEl('circle', {
        cx, cy, r: 13.5, fill: 'none',
        stroke: isBlack ? 'rgba(255,255,255,0.18)' : 'rgba(92,76,54,0.24)',
        'stroke-width': 1.3
      }));

      if (isKing) {
        g.appendChild(svgEl('path', {
          d: `M${cx - 8} ${cy + 5} L${cx - 9} ${cy - 4} L${cx - 4} ${cy} L${cx} ${cy - 7} L${cx + 4} ${cy} L${cx + 9} ${cy - 4} L${cx + 8} ${cy + 5} Z`,
          fill: isBlack ? '#eab955' : '#b57f24',
          stroke: isBlack ? '#6b4d14' : '#634310',
          'stroke-width': '0.9', 'stroke-linejoin': 'round'
        }));
      }
      svg.appendChild(g);
    }

    // 4. Legal target dots for selected piece
    for (const [toSq, mv] of targetMap.entries()) {
      const [cx, cy] = sqCenter(toSq);
      const hit = svgEl('circle', {
        cx, cy, r: mv.isCapture ? 10 : 8,
        fill: mv.isCapture ? 'rgba(234, 185, 85, 0.85)' : 'rgba(255, 255, 255, 0.72)',
        stroke: '#2c2a26', 'stroke-width': 1.5,
        style: 'cursor:pointer'
      });
      hit.addEventListener('click', () => onSquareClick(toSq));
      svg.appendChild(hit);
    }

    // 5. Eval best-move arrow overlay (hidden in Setup & Guess Mode)
    if (state.evalOn && state.evalResult && state.evalResult.bestMove &&
        state.mode !== 'setup' && !(state.mode === 'study' && state.studyGuess)) {
      const bm = state.evalResult.bestMove;
      const evalLayer = svgEl('g', { class: 'layer-eval', 'data-share-omit': '1', 'pointer-events': 'none' });
      const pathPts = (bm.path && bm.path.length >= 2) ? bm.path : [bm.from, bm.to];
      const pts = pathPts.map(s => sqCenter(s).join(',')).join(' ');
      evalLayer.appendChild(svgEl('polyline', {
        points: pts, fill: 'none', stroke: '#38574a',
        'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: '0.82'
      }));
      const [tx, ty] = sqCenter(bm.to);
      evalLayer.appendChild(svgEl('circle', { cx: tx, cy: ty, r: 9, fill: '#38574a', stroke: '#fff', 'stroke-width': 1.6 }));
      svg.appendChild(evalLayer);
    }
  }

  function updateEvalBar() {
    const bar = $('evalBar');
    const fill = $('evalBarFill');
    if (!bar || !fill) return;
    if (!state.evalOn || !state.evalResult || !canUseEval()) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const pct = state.evalResult.whiteWinPct;
    const isHorizontal = window.matchMedia('(max-width: 719px), (orientation: portrait)').matches;
    if (isHorizontal) {
      fill.style.width = pct + '%';
      fill.style.height = '100%';
    } else {
      fill.style.height = pct + '%';
      fill.style.width = '100%';
    }
  }

  function renderStatus() {
    const b = state.mode === 'setup' ? state.setupBoard : currentBoard();
    const stText = $('statusText');
    const stMeta = $('statusMeta');
    const badge = $('modeBadge');

    if (badge) {
      badge.className = 'mode-badge';
      if (state.mode === 'solo') badge.textContent = t('modeSolo');
      else if (state.mode === 'local') { badge.textContent = t('modeLocal'); badge.classList.add('is-pvp'); }
      else if (state.mode === 'online') { badge.textContent = t('modeOnline'); badge.classList.add('is-pvp'); }
      else if (state.mode === 'spectate') { badge.textContent = t('modeTagSpectator'); badge.classList.add('is-pvp'); }
      else if (state.mode === 'study') { badge.textContent = t('modeStudy'); badge.classList.add('is-study'); }
      else if (state.mode === 'setup') { badge.textContent = t('modeSetup'); badge.classList.add('is-endgame'); }
    }

    const cnt = E.countPieces(b);
    if (stMeta) {
      let evalTag = '';
      if (state.evalOn && canUseEval()) {
        if (state.evalRunning) {
          evalTag = ' · Scan…';
        } else if (state.evalResult) {
          const dInt = Math.max(1, Math.floor(Number(state.evalResult.depth) || 0));
          const bk = state.evalResult.backend === 'scan-wasm' ? `Scan d${dInt}` : `JS d${dInt}`;
          evalTag = ` · ${t('sideWhiteShort')} ${state.evalResult.whiteWinPct}% (${bk})`;
        }
      }
      stMeta.textContent = `○${cnt.wTotal} ●${cnt.bTotal}${evalTag}`;
    }

    stText.classList.remove('check-alert', 'is-capture');
    if (state.mode === 'setup') {
      stText.textContent = `${t('modeSetup')} · ${b.turn === E.WHITE ? t('whiteFirst') : t('blackFirst')}`;
    } else if (b.winner === E.WHITE) {
      stText.textContent = t('whiteWins');
    } else if (b.winner === E.BLACK) {
      stText.textContent = t('blackWins');
    } else if (b.winner === 2) {
      stText.textContent = t('drawResult');
    } else if (state.aiThinking) {
      stText.textContent = t('aiThinking');
    } else {
      const legal = E.generateMoves(b);
      const mustCap = legal.length > 0 && legal[0].isCapture;
      const sideLbl = b.turn === E.WHITE ? t('sideWhite') : t('sideBlack');
      const turnLabel = ['en', 'zh-TW', 'zh-CN'].includes(currentLang)
        ? `${sideLbl} ${t('toMove')}`
        : t(b.turn === E.WHITE ? 'turnWhite' : 'turnBlack');
      stText.textContent = mustCap ? `${sideLbl} · ${t('mustCapture')}` : turnLabel;
      if (mustCap) stText.classList.add('is-capture');
    }

    if ($('resultShareBtn')) $('resultShareBtn').hidden = !(state.mode !== 'setup' && state.mode !== 'study' && b.winner !== 0);
    if ($('resumeAiBtn')) $('resumeAiBtn').hidden = !(state.mode === 'solo' && b.winner === 0 && !state.aiThinking && b.turn !== state.humanSide);
    if ($('backToStudyBtn')) $('backToStudyBtn').hidden = !(state.mode !== 'study' && state.returnToStudy);
    if ($('reviewStrip')) $('reviewStrip').hidden = !(state.mode !== 'setup' && state.mode !== 'study' && b.winner !== 0 && state.moves.length >= 4);
  }

  function renderMoveLog() {
    const log = $('moveLog');
    if (!log) return;
    log.textContent = '';
    if (state.moves.length === 0) return;

    for (let i = 0; i < state.moves.length; i++) {
      const m = state.moves[i];
      const ply = i + 1;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'move-chip' + (ply === state.viewPly ? ' active' : '');
      const num = i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : '';
      btn.textContent = `${num}${m.notation || E.formatMove(m)}`;
      btn.addEventListener('click', () => jumpToPly(ply));
      log.appendChild(btn);
    }
    const active = log.querySelector('.move-chip.active');
    if (active) {
      log.scrollTop = Math.max(0, active.offsetTop - log.offsetTop - log.clientHeight / 2);
    }
  }

  function renderControls() {
    const inSetup = state.mode === 'setup';
    const inStudy = state.mode === 'study';
    const inP2p = state.mode === 'online' || state.mode === 'spectate';

    $('playBar').hidden = inSetup || inStudy;
    $('setupBar').hidden = !inSetup;
    $('studyBar').hidden = !inStudy;
    $('levelSelect').hidden = state.mode !== 'solo';

    $('undoBtn').disabled = state.viewPly === 0 || state.mode === 'spectate' || (state.mode === 'online' && state.pvpRules.undo === 'none');
    $('redoBtn').disabled = inP2p || state.viewPly >= state.history.length - 1;
    $('swapBtn').disabled = state.mode !== 'solo';

    const allowEv = canUseEval();
    $('evalBtn').disabled = !allowEv;
    $('evalBtn').setAttribute('aria-pressed', String(state.evalOn));
    if ($('evalProfileQuick')) $('evalProfileQuick').hidden = !(state.evalOn && allowEv);
    if ($('evalSlot')) {
      $('evalSlot').classList.toggle('is-pair', state.evalOn && allowEv);
      $('evalSlot').classList.toggle('is-single', !(state.evalOn && allowEv));
    }
    $('playBar').classList.toggle('eval-open', state.evalOn && allowEv);

    if (inSetup && state.setupBoard) {
      $('setupTurnBtn').textContent = state.setupBoard.turn === E.WHITE ? t('whiteFirst') : t('blackFirst');
      $('setupSideBtn').textContent = state.flipped ? t('sideBlack') : t('sideWhite');
    }
    if (inStudy) {
      $('studyGuessBtn').setAttribute('aria-pressed', String(state.studyGuess));
      $('studyEvalBtn').setAttribute('aria-pressed', String(state.evalOn));
      $('studyEvalBtn').disabled = state.studyGuess;
    }
  }

  function renderAll() {
    renderBoard();
    renderStatus();
    renderMoveLog();
    renderControls();
    updateEvalBar();
  }

  // --- Gameplay ---
  function onSquareClick(sq) {
    if (state.mode === 'setup') {
      const b = state.setupBoard;
      if (state.setupBrush === 'erase') b.board[sq] = E.EMPTY;
      else if (state.setupBrush === 'w') b.board[sq] = E.W_MAN;
      else if (state.setupBrush === 'W') b.board[sq] = E.W_KING;
      else if (state.setupBrush === 'b') b.board[sq] = E.B_MAN;
      else if (state.setupBrush === 'B') b.board[sq] = E.B_KING;
      playTap(false, false);
      renderAll();
      return;
    }

    if (!isHumanTurn()) return;
    const b = currentBoard();
    const legal = E.generateMoves(b);

    // Check if clicking a destination of selected piece
    if (state.selectedSq) {
      const mv = legal.find(m => m.from === state.selectedSq && m.to === sq);
      if (mv) {
        if (state.mode === 'study') {
          handleStudyGuess(mv);
        } else {
          commitMove(mv, true);
        }
        return;
      }
    }

    // Select a friendly piece that has legal moves
    if (E.sideOf(b.board[sq]) === b.turn) {
      const hasMv = legal.some(m => m.from === sq);
      if (hasMv) {
        state.selectedSq = state.selectedSq === sq ? null : sq;
        renderBoard();
        return;
      } else if (legal.length > 0 && legal[0].isCapture) {
        showToast(t('mustCapture'), $('boardWrap'));
      }
    }
    state.selectedSq = null;
    renderBoard();
  }

  function commitMove(mv, fromLocal) {
    if (state.viewPly < state.history.length - 1) {
      state.history = state.history.slice(0, state.viewPly + 1);
      state.moves = state.moves.slice(0, state.viewPly);
    }
    const cur = currentBoard();
    const next = E.applyMove(cur, mv);
    state.history.push(next);
    state.moves.push(next.lastMove);
    state.viewPly = state.history.length - 1;
    state.selectedSq = null;
    state.evalResult = null;
    playTap(mv.isCapture, next.lastMove && next.lastMove.promoted);

    if (fromLocal && state.mode === 'online' && state.pvpSession) {
      state.pvpSession.send({ type: 'move', move: next.lastMove.notation, ply: state.viewPly });
      if (state.pvpRole === 'host') broadcastSpectators();
    }

    if (state.mode === 'local' && state.localOrient === 'flip' && next.winner === 0) {
      state.flipped = next.turn === E.BLACK;
    }

    saveLocal();
    renderAll();
    if (state.evalOn && canUseEval()) triggerEval();
    maybeScheduleAi();
  }

  function maybeScheduleAi() {
    clearTimeout(aiTimer);
    const b = currentBoard();
    if (state.mode !== 'solo' || b.winner !== 0 || b.turn === state.humanSide || state.viewPly !== state.history.length - 1) {
      state.aiThinking = false;
      return;
    }
    state.aiThinking = true;
    renderStatus();
    const stillCurrent = () => aiTimer === timer && state.mode === 'solo' && currentBoard() === b &&
      !b.winner && b.turn !== state.humanSide && state.viewPly === state.history.length - 1;
    const timer = aiTimer = setTimeout(async () => {
      if (!stillCurrent()) return;
      try {
        const mv = typeof AI.chooseMoveAsync === 'function'
          ? await AI.chooseMoveAsync(currentBoard(), state.level)
          : AI.chooseMove(currentBoard(), state.level);
        if (!stillCurrent()) return;
        state.aiThinking = false;
        if (mv) commitMove(mv, false);
        else renderAll();
      } catch {
        if (!stillCurrent()) return;
        state.aiThinking = false;
        renderAll();
      }
    }, 60);
  }

  let evalSeq = 0;
  async function triggerEval() {
    if (!state.evalOn || !canUseEval()) {
      state.evalResult = null;
      state.evalRunning = false;
      updateEvalBar();
      renderBoard();
      renderControls();
      return;
    }
    const b = currentBoard();
    if (b.winner !== 0) {
      state.evalResult = null;
      state.evalRunning = false;
      updateEvalBar();
      renderControls();
      return;
    }
    const mySeq = ++evalSeq;
    state.evalRunning = true;
    renderControls();
    renderStatus();

    const useOpp = state.mode === 'solo' && state.level < 6;
    const opts = {
      profile: state.prefs.evalProfile,
      opponentLevel: useOpp ? state.level : 6,
      humanSide: useOpp ? state.humanSide : null
    };
    const res = typeof AI.evaluatePositionAsync === 'function'
      ? await AI.evaluatePositionAsync(b, opts)
      : AI.evaluatePosition(b, opts);

    if (mySeq !== evalSeq || !state.evalOn) return;
    state.evalRunning = false;
    state.evalResult = res;
    renderBoard();
    renderStatus();
    renderControls();
    updateEvalBar();
  }

  function jumpToPly(ply) {
    if (state.mode === 'online' || state.mode === 'spectate' || state.mode === 'setup') return;
    clearTimeout(aiTimer);
    state.aiThinking = false;
    state.viewPly = Math.max(0, Math.min(state.history.length - 1, ply));
    state.selectedSq = null;
    state.evalResult = null;
    renderAll();
    if (state.evalOn && canUseEval()) triggerEval();
  }

  function startNewGame(opts = {}) {
    clearTimeout(aiTimer);
    stopStudyAuto();
    state.aiThinking = false;
    state.selectedSq = null;
    state.evalResult = null;
    if (opts.mode) state.mode = opts.mode;
    if (opts.humanSide) state.humanSide = opts.humanSide;
    state.flipped = state.mode === 'solo' ? (state.humanSide === E.BLACK) : false;
    const st0 = opts.startState ? E.cloneState(opts.startState) : E.createInitialState();
    state.startState = st0;
    state.history = [st0];
    state.moves = [];
    state.viewPly = 0;
    if ($('reviewResults')) $('reviewResults').hidden = true;
    saveLocal();
    renderAll();
    if (state.evalOn && canUseEval()) triggerEval();
    maybeScheduleAi();
  }

  // --- Study Mode ---
  function stopStudyAuto() {
    if (state.studyPlayTimer) {
      clearInterval(state.studyPlayTimer);
      state.studyPlayTimer = null;
    }
    if ($('studyPlayBtn')) $('studyPlayBtn').setAttribute('aria-pressed', 'false');
  }

  function openStudyDialog() {
    const cats = $('studyCats');
    cats.textContent = '';
    for (const c of Classics.CATEGORIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.setAttribute('aria-pressed', String(state.studyCat === c.id));
      btn.textContent = t(c.key);
      btn.addEventListener('click', () => { state.studyCat = c.id; openStudyDialog(); });
      cats.appendChild(btn);
    }
    const q = ($('studySearch').value || '').trim().toLowerCase();
    const list = $('studyList');
    list.textContent = '';
    for (const g of Classics.GAMES) {
      if (state.studyCat !== 'all' && g.cat !== state.studyCat) continue;
      const title = Classics.getTitle(g, currentLang);
      const note = Classics.getNote(g, currentLang);
      if (q && !title.toLowerCase().includes(q) && !note.toLowerCase().includes(q)) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'study-item';
      const stg = document.createElement('strong');
      stg.textContent = title;
      const sm = document.createElement('small');
      sm.textContent = note;
      btn.append(stg, sm);
      btn.addEventListener('click', () => {
        $('studyDialog').close();
        loadStudy(g);
      });
      list.appendChild(btn);
    }
    if (!$('studyDialog').open) $('studyDialog').showModal();
  }

  function loadStudy(g) {
    closePvp();
    stopStudyAuto();
    state.mode = 'study';
    state.studyGame = g;
    state.studyGuess = false;
    state.returnToStudy = null;
    const st0 = g.fen ? E.fromFEN(g.fen) : E.createInitialState();
    let cur = st0;
    const hist = [st0];
    const mvs = [];
    for (const tok of (g.moves || [])) {
      const mv = E.parseMove(cur, tok);
      if (!mv) break;
      cur = E.applyMove(cur, mv);
      mvs.push(cur.lastMove);
      hist.push(cur);
    }
    state.startState = st0;
    state.history = hist;
    state.moves = mvs;
    state.viewPly = 0;
    state.flipped = false;
    state.selectedSq = null;
    state.evalResult = null;
    $('studyTitle').textContent = Classics.getTitle(g, currentLang);
    const note = Classics.getNote(g, currentLang);
    $('studyNote').textContent = note;
    $('studyNote').hidden = !note;
    $('studyStatus').textContent = '';
    renderStudyMoves();
    renderAll();
  }

  function renderStudyMoves() {
    const box = $('studyMoves');
    if (!box) return;
    box.textContent = '';
    const s0 = document.createElement('button');
    s0.type = 'button';
    s0.className = 'move-chip' + (state.viewPly === 0 ? ' active' : '');
    s0.textContent = t('studyStartChip');
    s0.addEventListener('click', () => { stopStudyAuto(); jumpToPly(0); renderStudyMoves(); });
    box.appendChild(s0);
    for (let i = 0; i < state.moves.length; i++) {
      const ply = i + 1;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'move-chip' + (state.viewPly === ply ? ' active' : '');
      b.textContent = `${ply}. ${state.moves[i].notation}`;
      b.addEventListener('click', () => { stopStudyAuto(); jumpToPly(ply); renderStudyMoves(); });
      box.appendChild(b);
    }
  }

  function handleStudyGuess(mv) {
    if (state.viewPly >= state.moves.length) return;
    const expected = state.moves[state.viewPly];
    if (mv.from === expected.from && mv.to === expected.to) {
      playTap(mv.isCapture, false);
      $('studyStatus').textContent = '✓ ' + expected.notation;
      state.viewPly++;
      state.selectedSq = null;
      renderStudyMoves();
      renderAll();
    } else {
      playTap(false, false);
      $('studyStatus').textContent = `✗ ${E.formatMove(mv)} (${expected.notation})`;
    }
  }

  // --- Setup Mode ---
  function enterSetup(initial) {
    closePvp();
    stopStudyAuto();
    clearTimeout(aiTimer);
    state.aiThinking = false;
    state.mode = 'setup';
    state.setupBoard = E.cloneState(initial || currentBoard());
    state.setupBoard.winner = 0;
    state.selectedSq = null;
    state.evalResult = null;
    renderAll();
  }

  // --- Post-game Top 3 Mistakes Review ---
  function runMistakeReview() {
    if (state.moves.length < 4) return;
    const prog = $('reviewProgress');
    const resBox = $('reviewResults');
    const list = $('reviewList');
    const closeBtn = $('reviewCloseBtn');
    if (prog) { prog.hidden = false; prog.textContent = 'Analyzing...'; }
    const drops = [];
    const evals = [];
    for (let i = 0; i < state.history.length; i++) {
      const ev = AI.evaluatePosition(state.history[i], { profile: 'fast', maxDepth: 4, maxNodes: 8000 });
      evals.push(ev.objectiveWhiteWinPct);
      if (i > 0) {
        const mover = state.moves[i - 1].side;
        const delta = mover === E.WHITE ? (evals[i - 1] - evals[i]) : (evals[i] - evals[i - 1]);
        if (delta >= 8) {
          drops.push({ ply: i, notation: state.moves[i - 1].notation, drop: delta });
        }
      }
    }
    drops.sort((a, b) => b.drop - a.drop);
    if (prog) prog.hidden = true;
    if (closeBtn) closeBtn.hidden = false;
    if (resBox) resBox.hidden = false;
    if (list) {
      list.textContent = '';
      const top3 = drops.slice(0, 3);
      if (top3.length === 0) {
        const p = document.createElement('div');
        p.className = 'muted';
        p.textContent = t('reviewNoMistakes') || 'Clean game — no major blunders detected!';
        list.appendChild(p);
      } else {
        for (const item of top3) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'review-item';
          const sp1 = document.createElement('span');
          sp1.textContent = `#${item.ply} ${item.notation}`;
          const sp2 = document.createElement('span');
          sp2.className = 'review-drop';
          sp2.textContent = `-${item.drop}%`;
          btn.append(sp1, sp2);
          btn.addEventListener('click', () => jumpToPly(item.ply - 1));
          list.appendChild(btn);
        }
      }
    }
  }

  // --- Share, QR, Export, Import ---
  function getCleanUrl() {
    if (window.location.origin && /^https?:\/\//.test(window.location.origin)) {
      return window.location.origin + window.location.pathname;
    }
    return CFG.publicUrl;
  }

  function buildShareUrl(opts = {}) {
    const base = getCleanUrl();
    if (opts.room) return `${base}?room=${encodeURIComponent(opts.room)}`;
    const b = state.mode === 'setup' ? state.setupBoard : currentBoard();
    return `${base}#fen=${encodeURIComponent(E.toFEN(b))}`;
  }

  function renderQr(box, url) {
    if (!box) return;
    box.textContent = '';
    if (typeof QrEncode !== 'function') return;
    try {
      const svgStr = QrEncode(url, 'svg', { ecc: 'medium', border: 2 });
      if (svgStr && svgStr.includes('<svg')) {
        const doc = new DOMParser().parseFromString(svgStr, 'image/svg+xml');
        if (doc.documentElement && doc.documentElement.tagName.toLowerCase() === 'svg') {
          box.appendChild(document.importNode(doc.documentElement, true));
        }
      }
    } catch {}
  }

  function shareApp(anchorEl) {
    const url = getCleanUrl();
    if (navigator.share) {
      navigator.share({ title: t('appTitle'), text: t('appTitle'), url }).catch(err => {
        if (err && err.name === 'AbortError') return;
        copyText(url, t('copiedUrl'), anchorEl);
      });
      return;
    }
    copyText(url, t('copiedUrl'), anchorEl);
  }

  // --- P2P Online ---
  function closePvp() {
    if (state.pvpSession) {
      try { state.pvpSession.close(); } catch {}
      state.pvpSession = null;
    }
    state.pvpRole = null;
    state.pvpRoomCode = '';
    state.pvpConnected = false;
    state.pvpSpectators = 0;
    state.pvpPending = null;
    if ($('pvpConsentBanner')) $('pvpConsentBanner').hidden = true;
  }

  function broadcastSpectators() {
    if (!state.pvpSession || state.pvpRole !== 'host') return;
    state.pvpSession.broadcastSpectators({
      type: 'sync',
      fen: E.toFEN(state.startState),
      moves: state.moves.map(m => m.notation)
    });
  }

  function startOnlineRoom(role, code, hostSide) {
    clearTimeout(aiTimer);
    aiTimer = null;
    state.aiThinking = false;
    if (typeof BoardPvP === 'undefined') return;
    closePvp();
    state.pvpRole = role;
    state.pvpRoomCode = code;
    state.mode = role === 'spectator' ? 'spectate' : 'online';
    if (role === 'host') {
      state.pvpMySide = hostSide === 'rand' ? (Math.random() < 0.5 ? E.WHITE : E.BLACK) : (hostSide === 'b' ? E.BLACK : E.WHITE);
      startNewGame({ mode: 'online' });
      state.flipped = state.pvpMySide === E.BLACK;
    }
    const cbs = {
      onStatus(st) {
        if (st === 'connected') {
          state.pvpConnected = true;
          if ($('pvpDialog').open) $('pvpDialog').close();
          if (role === 'host') {
            state.pvpSession.send({ type: 'init', hostSide: state.pvpMySide, fen: E.toFEN(state.startState), moves: state.moves.map(m => m.notation), rules: state.pvpRules });
          }
          renderAll();
        } else if (st === 'disconnected' || st === 'closed') {
          state.pvpConnected = false;
          renderAll();
        }
      },
      onSpectator(_, count) {
        state.pvpSpectators = count;
        broadcastSpectators();
        renderControls();
      },
      onMessage(msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'init' || msg.type === 'sync') {
          const st0 = E.fromFEN(msg.fen) || E.createInitialState();
          let cur = st0;
          const hist = [st0];
          const mvs = [];
          for (const tok of (msg.moves || [])) {
            const mv = E.parseMove(cur, tok);
            if (!mv) break;
            cur = E.applyMove(cur, mv);
            mvs.push(cur.lastMove);
            hist.push(cur);
          }
          state.startState = st0;
          state.history = hist;
          state.moves = mvs;
          state.viewPly = hist.length - 1;
          if (msg.type === 'init') {
            state.pvpMySide = msg.hostSide === E.WHITE ? E.BLACK : E.WHITE;
            state.flipped = state.pvpMySide === E.BLACK;
            if (msg.rules) state.pvpRules = msg.rules;
          }
          renderAll();
        } else if (msg.type === 'move' && msg.move) {
          const mv = E.parseMove(currentBoard(), msg.move);
          if (mv) commitMove(mv, false);
        }
      }
    };
    state.pvpSession = role === 'host'
      ? BoardPvP.createRoom(CFG.id, code, cbs)
      : BoardPvP.joinRoom(CFG.id, code, cbs);
    renderAll();
  }

  // --- Translations & Init ---
  function applyTranslations() {
    currentLang = entryLang || resolveLang(langPref);
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('appTitle');
    document.querySelectorAll('[data-text]').forEach(el => {
      const k = el.getAttribute('data-text');
      if (k) el.textContent = t(k);
    });
    const lvSel = $('levelSelect');
    if (lvSel) {
      lvSel.textContent = '';
      const gLite = document.createElement('optgroup');
      gLite.label = t('levelGroupLite') || 'L1–L5 Lite (Instant)';
      for (const lv of [1, 2, 3, 4, 5]) {
        const opt = document.createElement('option');
        opt.value = String(lv);
        opt.textContent = t('level' + lv);
        if (lv === state.level) opt.selected = true;
        gLite.appendChild(opt);
      }
      const gGm = document.createElement('optgroup');
      gGm.label = t('levelGroupGm') || 'L6 Scan 3.1 WASM';
      const opt6 = document.createElement('option');
      opt6.value = '6';
      opt6.textContent = t('level6') + ' (Scan 3.1)';
      if (state.level === 6) opt6.selected = true;
      gGm.appendChild(opt6);
      lvSel.append(gLite, gGm);
    }
    renderAll();
  }

  function populateLanguages() {
    const sel = $('language');
    if (!sel) return;
    sel.textContent = '';
    const autoOpt = document.createElement('option');
    autoOpt.value = 'auto';
    autoOpt.textContent = t('auto');
    sel.appendChild(autoOpt);
    for (const [code, pack] of Object.entries(messages)) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = pack.name;
      sel.appendChild(opt);
    }
    sel.value = entryLang || langPref;
    sel.options[0].textContent = messages[resolveLang(sel.value)].auto;
    sel.addEventListener('change', () => {
      entryLang = null;
      langPref = sel.value;
      sel.options[0].textContent = messages[resolveLang(langPref)].auto;
      try { localStorage.setItem(LANG_KEY, langPref); } catch {}
      applyTranslations();
    });
  }

  function bindEvents() {
    $('levelSelect').addEventListener('change', e => {
      state.level = Math.max(1, Math.min(6, Number(e.target.value) || 2));
      saveLocal();
      if (state.evalOn) triggerEval();
    });

    $('help').addEventListener('click', () => $('helpDialog').showModal());
    $('quickShareBtn').addEventListener('click', () => {
      $('notationDialog').showModal();
    });
    if ($('resultShareBtn')) $('resultShareBtn').addEventListener('click', () => shareApp($('resultShareBtn')));
    if ($('shareAppBtn')) $('shareAppBtn').addEventListener('click', () => shareApp($('shareAppBtn')));

    $('undoBtn').addEventListener('click', () => {
      if (state.viewPly <= 0) return;
      clearTimeout(aiTimer);
      state.aiThinking = false;
      const step = (state.mode === 'solo' && state.viewPly >= 2 && currentBoard().turn === state.humanSide) ? 2 : 1;
      jumpToPly(Math.max(0, state.viewPly - step));
      saveLocal();
    });
    $('redoBtn').addEventListener('click', () => {
      if (state.viewPly >= state.history.length - 1) return;
      jumpToPly(state.viewPly + 1);
      saveLocal();
    });
    $('swapBtn').addEventListener('click', () => {
      if (state.mode !== 'solo') return;
      state.humanSide = -state.humanSide;
      state.flipped = state.humanSide === E.BLACK;
      saveLocal();
      renderAll();
      maybeScheduleAi();
    });
    $('resumeAiBtn').addEventListener('click', () => maybeScheduleAi());
    $('backToStudyBtn').addEventListener('click', () => {
      if (state.returnToStudy) loadStudy(state.returnToStudy);
    });

    $('evalBtn').addEventListener('click', () => {
      if (!canUseEval()) return;
      state.evalOn = !state.evalOn;
      if (state.evalOn) triggerEval();
      else { state.evalResult = null; renderAll(); }
    });
    const onProf = e => {
      if (VALID_PROFILES.has(e.target.value)) {
        state.prefs.evalProfile = e.target.value;
        if ($('evalProfileSelect')) $('evalProfileSelect').value = e.target.value;
        if ($('evalProfileQuick')) $('evalProfileQuick').value = e.target.value;
        saveLocal();
        if (state.evalOn) triggerEval();
      }
    };
    if ($('evalProfileSelect')) $('evalProfileSelect').addEventListener('change', onProf);
    if ($('evalProfileQuick')) $('evalProfileQuick').addEventListener('change', onProf);

    $('newGameQuickBtn').addEventListener('click', () => {
      const inProgress = state.mode === 'solo' && state.moves.length > 0 && currentBoard().winner === 0;
      if (inProgress && !newGameArmed) {
        newGameArmed = true;
        showToast(t('confirmNewGame') || 'Tap again to start new game', $('newGameQuickBtn'));
        newGameArmTimer = setTimeout(() => { newGameArmed = false; }, 3000);
        return;
      }
      newGameArmed = false;
      clearTimeout(newGameArmTimer);
      $('optSideWhite').setAttribute('aria-pressed', String(state.humanSide === E.WHITE));
      $('optSideBlack').setAttribute('aria-pressed', String(state.humanSide === E.BLACK));
      $('newGameDialog').showModal();
    });
    $('optSideWhite').addEventListener('click', () => {
      $('optSideWhite').setAttribute('aria-pressed', 'true');
      $('optSideBlack').setAttribute('aria-pressed', 'false');
    });
    $('optSideBlack').addEventListener('click', () => {
      $('optSideWhite').setAttribute('aria-pressed', 'false');
      $('optSideBlack').setAttribute('aria-pressed', 'true');
    });
    $('newGameBtn').addEventListener('click', () => {
      const side = $('optSideWhite').getAttribute('aria-pressed') === 'true' ? E.WHITE : E.BLACK;
      $('newGameDialog').close();
      closePvp();
      startNewGame({ mode: 'solo', humanSide: side });
    });
    $('flipBoardBtn').addEventListener('click', () => {
      state.flipped = !state.flipped;
      $('newGameDialog').close();
      saveLocal();
      renderAll();
    });

    $('menuBtn').addEventListener('click', () => $('gameDialog').showModal());
    $('soloAiBtn').addEventListener('click', () => { $('gameDialog').close(); closePvp(); startNewGame({ mode: 'solo' }); });
    $('pvpBtn').addEventListener('click', () => { $('gameDialog').close(); $('pvpDialog').showModal(); });
    $('studyLibraryBtn').addEventListener('click', () => { $('gameDialog').close(); openStudyDialog(); });
    $('endgameBtn').addEventListener('click', () => { $('gameDialog').close(); enterSetup(); });
    $('notationBtn').addEventListener('click', () => { $('gameDialog').close(); $('notationDialog').showModal(); });

    // Setup controls
    document.querySelectorAll('.ck-tray-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.setupBrush = btn.dataset.brush || 'w';
        document.querySelectorAll('.ck-tray-btn').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      });
    });
    $('setupTurnBtn').addEventListener('click', () => {
      if (!state.setupBoard) return;
      state.setupBoard.turn = -state.setupBoard.turn;
      renderAll();
    });
    $('setupSideBtn').addEventListener('click', () => {
      state.flipped = !state.flipped;
      renderAll();
    });
    $('setupShareBtn').addEventListener('click', () => {
      renderQr($('qrBox'), buildShareUrl());
      $('qrDialog').showModal();
    });
    $('presetFirstBtn').addEventListener('click', () => {
      state.setupBoard = E.fromFEN('W:W29,33,39,45:B19,17,7,16');
      renderAll();
    });
    $('preset2KBtn').addEventListener('click', () => {
      state.setupBoard = E.fromFEN('W:WK5,K27,K46:BK17');
      renderAll();
    });
    $('setupClearBtn').addEventListener('click', () => {
      state.setupBoard = E.createInitialState();
      state.setupBoard.board.fill(E.EMPTY);
      renderAll();
    });
    $('setupResetBtn').addEventListener('click', () => {
      state.setupBoard = E.createInitialState();
      renderAll();
    });
    $('setupCancelBtn').addEventListener('click', () => {
      state.mode = 'solo';
      state.setupBoard = null;
      renderAll();
    });
    $('setupStartBtn').addEventListener('click', () => {
      const v = E.validateSetup(state.setupBoard);
      if (!v.ok) {
        showToast(t('setupInvalid') || 'Both sides need pieces and legal moves.', $('setupStartBtn'));
        return;
      }
      const st0 = E.cloneState(state.setupBoard);
      state.setupBoard = null;
      startNewGame({ mode: 'solo', humanSide: st0.turn, startState: st0 });
    });

    // Study controls
    $('studySearch').addEventListener('input', () => openStudyDialog());
    $('studyFirstBtn').addEventListener('click', () => { stopStudyAuto(); jumpToPly(0); renderStudyMoves(); });
    $('studyPrevBtn').addEventListener('click', () => { stopStudyAuto(); jumpToPly(state.viewPly - 1); renderStudyMoves(); });
    $('studyNextBtn').addEventListener('click', () => { stopStudyAuto(); jumpToPly(state.viewPly + 1); renderStudyMoves(); });
    $('studyPlayBtn').addEventListener('click', () => {
      if (state.studyPlayTimer) { stopStudyAuto(); return; }
      $('studyPlayBtn').setAttribute('aria-pressed', 'true');
      state.studyPlayTimer = setInterval(() => {
        if (state.viewPly >= state.moves.length) { stopStudyAuto(); return; }
        jumpToPly(state.viewPly + 1);
        renderStudyMoves();
      }, 900);
    });
    $('studyEvalBtn').addEventListener('click', () => {
      if (state.studyGuess) return;
      state.evalOn = !state.evalOn;
      if (state.evalOn) triggerEval();
      else { state.evalResult = null; renderAll(); }
    });
    $('studyGuessBtn').addEventListener('click', () => {
      state.studyGuess = !state.studyGuess;
      if (state.studyGuess) {
        stopStudyAuto();
        if (state.evalOn) { state.studyEvalPaused = true; state.evalOn = false; state.evalResult = null; }
      } else if (state.studyEvalPaused) {
        state.evalOn = true; state.studyEvalPaused = false;
      }
      renderAll();
      if (state.evalOn && !state.studyGuess) triggerEval();
    });
    $('studyTakeoverBtn').addEventListener('click', () => {
      stopStudyAuto();
      const g = state.studyGame;
      const snap = E.cloneState(currentBoard());
      state.studyGuess = false;
      startNewGame({ mode: 'solo', humanSide: snap.turn, startState: snap });
      state.returnToStudy = g;
      renderStatus();
    });
    $('studyFlipBtn').addEventListener('click', () => { state.flipped = !state.flipped; renderBoard(); });
    $('studyShareBtn').addEventListener('click', () => copyText(buildShareUrl(), t('copiedUrl'), $('studyShareBtn')));
    $('studyListBtn').addEventListener('click', () => openStudyDialog());
    $('studyExitBtn').addEventListener('click', () => { stopStudyAuto(); state.returnToStudy = null; startNewGame({ mode: 'solo' }); });

    // Review strip
    if ($('reviewMistakesBtn')) $('reviewMistakesBtn').addEventListener('click', runMistakeReview);
    if ($('reviewCloseBtn')) $('reviewCloseBtn').addEventListener('click', () => { $('reviewResults').hidden = true; $('reviewCloseBtn').hidden = true; });

    // Notation / Export / Import
    $('showQrBtn').addEventListener('click', () => { renderQr($('qrBox'), buildShareUrl()); $('qrDialog').showModal(); });
    $('copyShareUrlBtn').addEventListener('click', () => copyText(buildShareUrl(), t('copiedUrl'), $('copyShareUrlBtn')));
    $('copyStudyUrlBtn').addEventListener('click', () => copyText(buildShareUrl(), t('copiedUrl'), $('copyStudyUrlBtn')));
    $('copyPdnBtn').addEventListener('click', () => copyText(E.exportPDN(state.moves.slice(0, state.viewPly)), t('copiedPdn'), $('copyPdnBtn')));
    $('downloadPdnBtn').addEventListener('click', () => {
      const txt = E.exportPDN(state.moves.slice(0, state.viewPly));
      const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.setAttribute('download', `${CFG.downloadPrefix}-${Date.now()}.txt`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t('downloadedPdn') || 'Downloaded .txt', $('downloadPdnBtn'));
    });
    $('copyFenBtn').addEventListener('click', () => copyText(E.toFEN(currentBoard()), t('copiedFen'), $('copyFenBtn')));

    const doImport = target => {
      const parsed = E.importText($('importInput').value);
      if (!parsed) { $('importStatus').textContent = t('errImportInvalid') || 'Invalid PDN / FEN'; return; }
      $('importStatus').textContent = '';
      $('notationDialog').close();
      if (target === 'setup') { enterSetup(parsed.state); return; }
      closePvp();
      state.mode = target === 'study' ? 'study' : 'solo';
      state.startState = parsed.startState;
      let cur = parsed.startState;
      const hist = [cur];
      for (const m of parsed.moves) { cur = E.applyMove(cur, m); hist.push(cur); }
      state.history = hist;
      state.moves = parsed.moves;
      state.viewPly = target === 'study' ? 0 : hist.length - 1;
      renderAll();
    };
    $('applyImportBtn').addEventListener('click', () => doImport('play'));
    $('importToStudyBtn').addEventListener('click', () => doImport('study'));
    $('importToSetupBtn').addEventListener('click', () => doImport('setup'));
    $('importFile').addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0];
      if (f) $('importInput').value = await f.text();
    });

    // P2P Dialog
    const setTab = tab => {
      $('pvpTabCreate').setAttribute('aria-pressed', String(tab === 'create'));
      $('pvpTabJoin').setAttribute('aria-pressed', String(tab === 'join'));
      $('pvpTabLocal').setAttribute('aria-pressed', String(tab === 'local'));
      $('pvpPaneCreate').hidden = tab !== 'create';
      $('pvpPaneJoin').hidden = tab !== 'join';
      $('pvpPaneLocal').hidden = tab !== 'local';
    };
    $('pvpTabCreate').addEventListener('click', () => setTab('create'));
    $('pvpTabJoin').addEventListener('click', () => setTab('join'));
    $('pvpTabLocal').addEventListener('click', () => setTab('local'));
    $('pvpCreateBtn').addEventListener('click', () => {
      const code = BoardPvP.generateRoomCode();
      $('pvpCreatedCode').textContent = code;
      $('pvpCreatedBox').hidden = false;
      renderQr($('pvpQrBox'), buildShareUrl({ room: code }));
      startOnlineRoom('host', code, 'w');
    });
    $('pvpJoinBtn').addEventListener('click', () => {
      const code = BoardPvP.sanitizeRoomCode($('pvpJoinInput').value);
      if (code.length >= 4) startOnlineRoom('guest', code, 'b');
    });
    $('pvpStartLocalBtn').addEventListener('click', () => {
      closePvp();
      state.localOrient = $('pvpLocalOrientInit').value || 'same';
      state.pvpRules = { undo: 'consent', assist: $('pvpLocalAssistInit').value || 'off' };
      $('pvpDialog').close();
      startNewGame({ mode: 'local' });
    });

    // Preferences
    $('soundToggle').checked = state.prefs.sound;
    $('soundToggle').addEventListener('change', e => { state.prefs.sound = e.target.checked; saveLocal(); });
    $('showNumsToggle').checked = state.prefs.showNums;
    $('showNumsToggle').addEventListener('change', e => { state.prefs.showNums = e.target.checked; saveLocal(); renderBoard(); });
    $('boardThemeSelect').value = state.prefs.boardTheme;
    $('boardThemeSelect').addEventListener('change', e => {
      state.prefs.boardTheme = e.target.value;
      document.body.setAttribute('data-board-theme', state.prefs.boardTheme);
      saveLocal();
    });
    document.querySelectorAll('.bg-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        state.prefs.bgTheme = btn.dataset.bgTheme || 'warm';
        applyBgTheme(state.prefs.bgTheme, state.prefs.bgCustom);
        saveLocal();
      });
    });
    if ($('bgColorPicker')) {
      $('bgColorPicker').addEventListener('input', e => {
        state.prefs.bgTheme = 'custom';
        state.prefs.bgCustom = e.target.value;
        applyBgTheme('custom', state.prefs.bgCustom);
        saveLocal();
      });
    }

    // Error escape & keyboard shortcuts
    if ($('errorReloadBtn')) $('errorReloadBtn').addEventListener('click', () => window.history.go(0));
    if ($('errorResetBtn')) $('errorResetBtn').addEventListener('click', () => {
      try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(LANG_KEY); } catch {}
      window.history.go(0);
    });
    if ($('copyFallbackClose')) $('copyFallbackClose').addEventListener('click', () => { $('copyFallbackRow').hidden = true; });
    document.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === '?') { e.preventDefault(); $('helpDialog').showModal(); }
    });
  }

  window.__draughtsCanUpdate = () => state.moves.length === 0 || currentBoard().winner !== 0;

  window.addEventListener('DOMContentLoaded', () => {
    if (typeof RELEASE !== 'undefined') {
      if ($('version')) $('version').textContent = RELEASE;
      if ($('activeVersion')) $('activeVersion').textContent = RELEASE;
    }
    loadLocal();
    document.body.setAttribute('data-board-theme', state.prefs.boardTheme || 'pine');
    applyBgTheme(state.prefs.bgTheme || 'warm', state.prefs.bgCustom || '#f4f1e8');
    populateLanguages();
    applyTranslations();
    bindEvents();

    // URL hash FEN or ?room= support
    const qs = new URLSearchParams(window.location.search);
    const room = qs.get('room');
    const hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    const fen = hash.get('fen');
    if (room && /^\d{4,6}$/.test(room)) {
      startOnlineRoom('guest', room, 'b');
    } else if (fen) {
      const st = E.fromFEN(fen);
      if (st) startNewGame({ mode: 'solo', humanSide: st.turn, startState: st });
    }
    window.addEventListener('resize', updateEvalBar);
    maybeScheduleAi();
  });
})();
