// 10x10 FMJD International Draughts engine property & invariant audit.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const E = require(path.join(ROOT, 'engine.js'));

let rngState = 0x12345678;
const rand = () => {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return rngState / 4294967296;
};

// Run 200 random games checking piece conservation, majority capture, FEN roundtrip, and legal termination
let totalPlies = 0;
for (let g = 0; g < 200; g++) {
  let st = E.createInitialState();
  for (let p = 0; p < 120 && st.winner === 0; p++) {
    const moves = E.generateMoves(st);
    assert.ok(moves.length > 0);
    // Majority capture invariant: all legal moves have identical capture count
    const capLen = moves[0].captures.length;
    for (const m of moves) assert.equal(m.captures.length, capLen);
    // FEN roundtrip invariant
    const fen = E.toFEN(st);
    const rt = E.fromFEN(fen);
    assert.equal(E.toFEN(rt), fen);
    const mv = moves[Math.floor(rand() * moves.length)];
    const prevCount = E.countPieces(st);
    st = E.applyMove(st, mv);
    const nextCount = E.countPieces(st);
    assert.equal(nextCount.wTotal + nextCount.bTotal, prevCount.wTotal + prevCount.bTotal - mv.captures.length);
    totalPlies++;
  }
}
console.log(`PASS audit-engine: 200 random FMJD 10x10 games (${totalPlies} plies) verified.`);
