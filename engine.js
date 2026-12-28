'use strict';

// International Draughts 10x10 (FMJD Official Rules) Engine
// 50 dark playable squares numbered 1..50 (row 0 cols 1,3,5,7,9 = 1..5; row 9 cols 0,2,4,6,8 = 46..50).
// White (side = 1) starts at 31..50 and moves FIRST (upward toward 1..5).
// Black (side = -1) starts at 1..20 and moves downward toward 46..50.
// Rules: Flying Kings, forward & backward man captures, Mandatory Majority Capture,
// delayed capture removal (Turkish Strike / no repeat jump over same piece),
// promotion ONLY when ending turn on opponent's back rank, 25-move king-only draw, 3-fold repetition.
const DraughtsEngine = (() => {
  const EMPTY = 0;
  const W_MAN = 1;
  const W_KING = 2;
  const B_MAN = -1;
  const B_KING = -2;

  const WHITE = 1;
  const BLACK = -1;

  // Square <-> (row, col) lookup tables for 1..50
  const SQ_ROW = new Int8Array(51);
  const SQ_COL = new Int8Array(51);
  const RC_SQ = new Int8Array(100);
  RC_SQ.fill(0);

  for (let sq = 1; sq <= 50; sq++) {
    const r = Math.floor((sq - 1) / 5);
    const c = ((sq - 1) % 5) * 2 + (r % 2 === 0 ? 1 : 0);
    SQ_ROW[sq] = r;
    SQ_COL[sq] = c;
    RC_SQ[r * 10 + c] = sq;
  }

  // 4 diagonal directions: 0:NW (-1,-1), 1:NE (-1,+1), 2:SW (+1,-1), 3:SE (+1,+1)
  const DR = [-1, -1, 1, 1];
  const DC = [-1, 1, -1, 1];
  const NEIGH = Array.from({ length: 51 }, () => new Int8Array(4));

  for (let sq = 1; sq <= 50; sq++) {
    const r = SQ_ROW[sq];
    const c = SQ_COL[sq];
    for (let d = 0; d < 4; d++) {
      const nr = r + DR[d];
      const nc = c + DC[d];
      NEIGH[sq][d] = (nr >= 0 && nr < 10 && nc >= 0 && nc < 10) ? RC_SQ[nr * 10 + nc] : 0;
    }
  }

  // Deterministic Zobrist hashing (51 squares x 5 piece states + side)
  const Z_HI = new Uint32Array(51 * 5);
  const Z_LO = new Uint32Array(51 * 5);
  const Z_SIDE_HI = 0x9e3779b9;
  const Z_SIDE_LO = 0x7f4a7c15;
  (() => {
    let x = 0x243f6a88, y = 0x85a308d3, z = 0x13198a2e, w = 0x03707344;
    const next = () => {
      const t = x ^ (x << 11);
      x = y; y = z; z = w;
      w = (w ^ (w >>> 19)) ^ (t ^ (t >>> 8));
      return w >>> 0;
    };
    for (let i = 0; i < Z_HI.length; i++) {
      Z_HI[i] = next();
      Z_LO[i] = next();
    }
  })();

  function pieceSlot(p) {
    return p + 2; // -2->0, -1->1, 0->2, 1->3, 2->4
  }

  function computeHash(board, turn) {
    let hi = turn === WHITE ? 0 : Z_SIDE_HI;
    let lo = turn === WHITE ? 0 : Z_SIDE_LO;
    for (let sq = 1; sq <= 50; sq++) {
      const p = board[sq];
      if (p !== 0) {
        const idx = sq * 5 + pieceSlot(p);
        hi = (hi ^ Z_HI[idx]) >>> 0;
        lo = (lo ^ Z_LO[idx]) >>> 0;
      }
    }
    return { hi, lo };
  }

  function posKey(board, turn) {
    const { hi, lo } = computeHash(board, turn);
    return hi.toString(16) + ':' + lo.toString(16);
  }

  function sqToRC(sq) {
    return { r: SQ_ROW[sq], c: SQ_COL[sq] };
  }

  function rcToSq(r, c) {
    if (r < 0 || r >= 10 || c < 0 || c >= 10) return 0;
    return RC_SQ[r * 10 + c];
  }

  function sideOf(p) {
    return p > 0 ? WHITE : (p < 0 ? BLACK : 0);
  }

  function isKing(p) {
    return p === W_KING || p === B_KING;
  }

  function isPromotionRank(sq, side) {
    return side === WHITE ? (sq >= 1 && sq <= 5) : (sq >= 46 && sq <= 50);
  }

  function createInitialState() {
    const board = new Int8Array(51);
    for (let sq = 1; sq <= 20; sq++) board[sq] = B_MAN;
    for (let sq = 31; sq <= 50; sq++) board[sq] = W_MAN;
    const h = computeHash(board, WHITE);
    const key = h.hi.toString(16) + ':' + h.lo.toString(16);
    return {
      board,
      turn: WHITE,
      ply: 0,
      halfMoveClock: 0, // plies without capture or man move (draw at 50 = 25 full moves)
      hashHi: h.hi,
      hashLo: h.lo,
      repCounts: { [key]: 1 },
      history: [],
      lastMove: null,
      winner: 0, // 0 = ongoing, 1 = WHITE, -1 = BLACK, 2 = DRAW
      drawReason: ''
    };
  }

  function cloneState(st) {
    return {
      board: new Int8Array(st.board),
      turn: st.turn,
      ply: st.ply,
      halfMoveClock: st.halfMoveClock,
      hashHi: st.hashHi,
      hashLo: st.hashLo,
      repCounts: { ...st.repCounts },
      history: st.history.slice(),
      lastMove: st.lastMove ? { ...st.lastMove } : null,
      winner: st.winner,
      drawReason: st.drawReason
    };
  }

  // Generate all FMJD legal moves (mandatory majority capture)
  function generateMoves(st) {
    if (st.winner !== 0) return [];
    const board = st.board;
    const side = st.turn;
    const captures = [];
    const visited = new Uint8Array(51);

    function dfsMan(sq, originSq, path, caps) {
      let extended = false;
      for (let d = 0; d < 4; d++) {
        const mid = NEIGH[sq][d];
        if (!mid) continue;
        const mp = board[mid];
        if (sideOf(mp) !== -side || visited[mid]) continue;
        const land = NEIGH[mid][d];
        if (!land) continue;
        if (board[land] !== EMPTY && land !== originSq) continue;
        extended = true;
        visited[mid] = 1;
        path.push(land);
        caps.push(mid);
        dfsMan(land, originSq, path, caps);
        caps.pop();
        path.pop();
        visited[mid] = 0;
      }
      if (!extended && caps.length > 0) {
        const to = path[path.length - 1];
        captures.push({
          from: originSq,
          to,
          path: path.slice(),
          captures: caps.slice(),
          isCapture: true,
          promotes: isPromotionRank(to, side)
        });
      }
    }

    function dfsKing(sq, originSq, path, caps) {
      let extended = false;
      for (let d = 0; d < 4; d++) {
        let cur = NEIGH[sq][d];
        // Slide over empty squares (or vacated originSq)
        while (cur && (board[cur] === EMPTY || cur === originSq)) {
          cur = NEIGH[cur][d];
        }
        if (!cur) continue;
        const mp = board[cur];
        if (sideOf(mp) !== -side || visited[cur]) continue;
        const mid = cur;
        let land = NEIGH[mid][d];
        const landings = [];
        while (land && (board[land] === EMPTY || land === originSq)) {
          landings.push(land);
          land = NEIGH[land][d];
        }
        if (landings.length === 0) continue;
        extended = true;
        visited[mid] = 1;
        caps.push(mid);
        for (let i = 0; i < landings.length; i++) {
          const lsq = landings[i];
          path.push(lsq);
          dfsKing(lsq, originSq, path, caps);
          path.pop();
        }
        caps.pop();
        visited[mid] = 0;
      }
      if (!extended && caps.length > 0) {
        const to = path[path.length - 1];
        captures.push({
          from: originSq,
          to,
          path: path.slice(),
          captures: caps.slice(),
          isCapture: true,
          promotes: false
        });
      }
    }

    for (let sq = 1; sq <= 50; sq++) {
      const p = board[sq];
      if (sideOf(p) !== side) continue;
      if (isKing(p)) {
        dfsKing(sq, sq, [sq], []);
      } else {
        dfsMan(sq, sq, [sq], []);
      }
    }

    if (captures.length > 0) {
      let maxCap = 0;
      for (let i = 0; i < captures.length; i++) {
        if (captures[i].captures.length > maxCap) maxCap = captures[i].captures.length;
      }
      // Majority capture filter + deduplicate identical (from, to, sorted capture set)
      const best = [];
      const seen = new Set();
      for (let i = 0; i < captures.length; i++) {
        const m = captures[i];
        if (m.captures.length !== maxCap) continue;
        const key = m.from + '>' + m.to + ':' + m.captures.slice().sort((a, b) => a - b).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        best.push(m);
      }
      return best;
    }

    // Quiet moves (only when no capture is available)
    const quiet = [];
    const manDirs = side === WHITE ? [0, 1] : [2, 3];
    for (let sq = 1; sq <= 50; sq++) {
      const p = board[sq];
      if (sideOf(p) !== side) continue;
      if (isKing(p)) {
        for (let d = 0; d < 4; d++) {
          let cur = NEIGH[sq][d];
          while (cur && board[cur] === EMPTY) {
            quiet.push({
              from: sq,
              to: cur,
              path: [sq, cur],
              captures: [],
              isCapture: false,
              promotes: false
            });
            cur = NEIGH[cur][d];
          }
        }
      } else {
        for (let i = 0; i < 2; i++) {
          const to = NEIGH[sq][manDirs[i]];
          if (to && board[to] === EMPTY) {
            quiet.push({
              from: sq,
              to,
              path: [sq, to],
              captures: [],
              isCapture: false,
              promotes: isPromotionRank(to, side)
            });
          }
        }
      }
    }
    return quiet;
  }

  function applyMove(st, move) {
    const next = cloneState(st);
    const board = next.board;
    const side = next.turn;
    const movingPiece = board[move.from];
    const wasMan = !isKing(movingPiece);

    board[move.from] = EMPTY;
    if (move.captures && move.captures.length > 0) {
      for (let i = 0; i < move.captures.length; i++) {
        board[move.captures[i]] = EMPTY;
      }
    }
    const finalPiece = (wasMan && isPromotionRank(move.to, side))
      ? (side === WHITE ? W_KING : B_KING)
      : movingPiece;
    board[move.to] = finalPiece;

    next.turn = -side;
    next.ply = st.ply + 1;
    next.halfMoveClock = (move.isCapture || wasMan) ? 0 : (st.halfMoveClock + 1);

    const h = computeHash(board, next.turn);
    next.hashHi = h.hi;
    next.hashLo = h.lo;
    const key = h.hi.toString(16) + ':' + h.lo.toString(16);
    next.repCounts[key] = (next.repCounts[key] || 0) + 1;

    const notation = formatMove(move);
    const rec = {
      ...move,
      side,
      notation,
      promoted: wasMan && isKing(finalPiece)
    };
    next.lastMove = rec;
    next.history.push(rec);

    // Check termination
    const oppMoves = generateMoves(next);
    if (oppMoves.length === 0) {
      next.winner = side;
    } else if (next.halfMoveClock >= 50) {
      next.winner = 2;
      next.drawReason = '25move';
    } else if (next.repCounts[key] >= 3) {
      next.winner = 2;
      next.drawReason = 'repetition';
    }
    return next;
  }

  function countPieces(st) {
    let wMan = 0, wKing = 0, bMan = 0, bKing = 0;
    for (let sq = 1; sq <= 50; sq++) {
      const p = st.board[sq];
      if (p === W_MAN) wMan++;
      else if (p === W_KING) wKing++;
      else if (p === B_MAN) bMan++;
      else if (p === B_KING) bKing++;
    }
    return { wMan, wKing, bMan, bKing, wTotal: wMan + wKing, bTotal: bMan + bKing };
  }

  function formatMove(move) {
    if (!move) return '';
    return move.isCapture ? `${move.from}x${move.to}` : `${move.from}-${move.to}`;
  }

  function formatMoveFull(move) {
    if (!move) return '';
    if (!move.isCapture) return `${move.from}-${move.to}`;
    return Array.isArray(move.path) && move.path.length > 2 ? move.path.join('x') : `${move.from}x${move.to}`;
  }

  function parseMove(st, str) {
    if (!str) return null;
    const clean = String(str).trim().replace(/[!?+#]+$/g, '');
    const legal = generateMoves(st);
    const parts = clean.split(/[-xX]/).map(s => Number(s)).filter(n => Number.isInteger(n) && n >= 1 && n <= 50);
    if (parts.length < 2) return null;
    const from = parts[0];
    const to = parts[parts.length - 1];
    const isCap = /[xX]/.test(clean);
    // Exact full-path match first
    if (parts.length > 2) {
      const exact = legal.find(m => m.isCapture && m.path.length === parts.length && m.path.every((sq, i) => sq === parts[i]));
      if (exact) return exact;
    }
    return legal.find(m => m.from === from && m.to === to && (isCap ? m.isCapture : !m.isCapture))
      || legal.find(m => m.from === from && m.to === to)
      || null;
  }

  // Standard FMJD FEN: W:W31,32,...:B1,2,... (supports K prefix and ranges)
  function toFEN(st) {
    const turnChar = st.turn === WHITE ? 'W' : 'B';
    const wList = [];
    const bList = [];
    for (let sq = 1; sq <= 50; sq++) {
      const p = st.board[sq];
      if (p === W_MAN) wList.push(String(sq));
      else if (p === W_KING) wList.push('K' + sq);
      else if (p === B_MAN) bList.push(String(sq));
      else if (p === B_KING) bList.push('K' + sq);
    }
    return `${turnChar}:W${wList.join(',')}:B${bList.join(',')}`;
  }

  function fromFEN(fen) {
    if (typeof fen !== 'string') return null;
    const clean = fen.trim().replace(/^\[FEN\s+"|"\]$/g, '').trim();
    const parts = clean.split(':');
    if (parts.length < 3) return null;
    const turnStr = parts[0].toUpperCase();
    if (turnStr !== 'W' && turnStr !== 'B') return null;
    const turn = turnStr === 'W' ? WHITE : BLACK;
    const board = new Int8Array(51);

    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i].trim();
      if (!seg) continue;
      const sideChar = seg[0].toUpperCase();
      if (sideChar !== 'W' && sideChar !== 'B') continue;
      const side = sideChar === 'W' ? WHITE : BLACK;
      const body = seg.slice(1).trim();
      if (!body) continue;
      const tokens = body.split(',');
      for (const rawTok of tokens) {
        const tok = rawTok.trim();
        if (!tok) continue;
        const king = tok[0].toUpperCase() === 'K';
        const numPart = king ? tok.slice(1) : tok;
        if (numPart.includes('-')) {
          const [a, b] = numPart.split('-').map(Number);
          if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 50 || a > b) return null;
          for (let sq = a; sq <= b; sq++) {
            board[sq] = side === WHITE ? (king ? W_KING : W_MAN) : (king ? B_KING : B_MAN);
          }
        } else {
          const sq = Number(numPart);
          if (!Number.isInteger(sq) || sq < 1 || sq > 50) return null;
          board[sq] = side === WHITE ? (king ? W_KING : W_MAN) : (king ? B_KING : B_MAN);
        }
      }
    }

    const h = computeHash(board, turn);
    const key = h.hi.toString(16) + ':' + h.lo.toString(16);
    const st = {
      board,
      turn,
      ply: 0,
      halfMoveClock: 0,
      hashHi: h.hi,
      hashLo: h.lo,
      repCounts: { [key]: 1 },
      history: [],
      lastMove: null,
      winner: 0,
      drawReason: ''
    };
    const legal = generateMoves(st);
    if (legal.length === 0) st.winner = -turn;
    return st;
  }

  // Scan 3.1 Hub protocol position string: 51 chars: [W|B] + 50 squares (w/b/W/B/e)
  function toHubPosition(st) {
    let s = st.turn === WHITE ? 'W' : 'B';
    for (let sq = 1; sq <= 50; sq++) {
      const p = st.board[sq];
      if (p === W_MAN) s += 'w';
      else if (p === W_KING) s += 'W';
      else if (p === B_MAN) s += 'b';
      else if (p === B_KING) s += 'B';
      else s += 'e';
    }
    return s;
  }

  function exportPDN(history, startFen = null) {
    const lines = [
      '[GameType "20"]',
      '[Event "TaiOne International Draughts 10x10"]'
    ];
    if (startFen) {
      lines.push('[SetUp "1"]');
      lines.push(`[FEN "${startFen}"]`);
    }
    const tokens = [];
    for (let i = 0; i < history.length; i++) {
      if (i % 2 === 0) tokens.push(`${Math.floor(i / 2) + 1}.`);
      tokens.push(history[i].notation || formatMove(history[i]));
    }
    lines.push('');
    lines.push(tokens.join(' '));
    return lines.join('\n');
  }

  function importText(raw) {
    if (typeof raw !== 'string') return null;
    const text = raw.trim();
    if (!text) return null;

    // Direct FEN?
    if (/^[WB]:W/i.test(text)) {
      const st = fromFEN(text);
      return st ? { startState: st, state: st, moves: [], startFen: toFEN(st) } : null;
    }

    // PDN with optional [FEN "..."]
    let startFen = null;
    const fenMatch = /\[FEN\s+"([^"]+)"\]/i.exec(text);
    if (fenMatch) startFen = fenMatch[1];
    const startState = startFen ? fromFEN(startFen) : createInitialState();
    if (!startState) return null;

    // Strip headers, comments {...}, variations (...), result tokens
    const body = text
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\{[^}]*\}/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b\d+\.+/g, ' ')
      .replace(/\b(1-0|0-1|1\/2-1\/2|2-0|0-2|1-1|\*)\b/g, ' ');

    const rawTokens = body.split(/\s+/).filter(Boolean);
    let cur = cloneState(startState);
    const moves = [];
    for (const tok of rawTokens) {
      const mv = parseMove(cur, tok);
      if (!mv) break;
      cur = applyMove(cur, mv);
      moves.push(cur.lastMove);
    }
    if (rawTokens.length > 0 && moves.length === 0) return null;
    return { startState, state: cur, moves, startFen };
  }

  function validateSetup(st) {
    const c = countPieces(st);
    if (c.wTotal === 0 || c.bTotal === 0) return { ok: false, reason: 'bothSidesRequired' };
    // Check no unpromoted men on back rank
    for (let sq = 1; sq <= 5; sq++) if (st.board[sq] === W_MAN) return { ok: false, reason: 'manOnBackRank' };
    for (let sq = 46; sq <= 50; sq++) if (st.board[sq] === B_MAN) return { ok: false, reason: 'manOnBackRank' };
    const legal = generateMoves({ ...st, winner: 0 });
    if (legal.length === 0) return { ok: false, reason: 'noLegalMoves' };
    return { ok: true };
  }

  return {
    EMPTY, W_MAN, W_KING, B_MAN, B_KING, WHITE, BLACK,
    SQ_ROW, SQ_COL, RC_SQ, NEIGH,
    sqToRC, rcToSq, sideOf, isKing, isPromotionRank,
    createInitialState, cloneState, generateMoves, applyMove,
    countPieces, formatMove, formatMoveFull, parseMove,
    toFEN, fromFEN, toHubPosition, exportPDN, importText,
    validateSetup, computeHash, posKey
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = DraughtsEngine;
}
