// Test FMJD 10x10 rules on isolated engine copies. Only failed assertions kill a mutant.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../engine.js', import.meta.url), 'utf8');
function load(code) {
  const sandbox = { module: { exports: {} } };
  runInNewContext(code, sandbox, { timeout: 3000 });
  return sandbox.module.exports;
}

function suite(E) {
  const start = E.createInitialState();
  assert.equal(E.generateMoves(start).length, 9);
  const step = E.parseMove(start, '32-28');
  assert.ok(step);
  const after = E.applyMove(start, step);
  assert.equal(after.turn, E.BLACK);
  assert.equal(after.halfMoveClock, 0);
  assert.equal(start.board[32], E.W_MAN);
  assert.equal(after.board[32], E.EMPTY);

  // Backwards capture is compulsory. Prefer the longer of two available jumps.
  const back = E.generateMoves(E.fromFEN('W:W32:B38'));
  assert.equal(back.length, 1);
  assert.equal(E.formatMove(back[0]), '32x43');
  const choice = E.fromFEN('W:W32:B27,17,28');
  const moves = E.generateMoves(choice);
  assert.equal(moves.length, 1);
  assert.equal(E.formatMoveFull(moves[0]), '32x21x12');
  assert.equal(moves[0].captures.length, 2);
  const jumped = E.applyMove(choice, moves[0]);
  assert.equal(jumped.board[27], E.EMPTY);
  assert.equal(jumped.board[17], E.EMPTY);
  assert.equal(jumped.board[28], E.B_MAN);
  const promotion = E.fromFEN('W:W7:B45');
  const crown = E.parseMove(promotion, '7-1');
  assert.ok(crown);
  assert.equal(E.applyMove(promotion, crown).board[1], E.W_KING);
  assert.equal(E.validateSetup(E.fromFEN('W:W1,32:B45')).ok, false);

  const kings = E.fromFEN('W:WK28:BK2');
  assert.equal(E.generateMoves(kings).length, 17);
  const slide = E.parseMove(kings, '28-50');
  assert.ok(slide);
  kings.halfMoveClock = 48;
  assert.equal(E.applyMove(kings, slide).winner, 0);
  kings.halfMoveClock = 49;
  const drawn = E.applyMove(kings, slide);
  assert.equal(drawn.winner, 2);
  assert.equal(drawn.drawReason, '25move');
  assert.equal(E.generateMoves(drawn).length, 0);
  let loop = E.fromFEN('W:WK28:BK2');
  const cycle = ['28-50', '2-7', '50-28', '7-2'];
  for (const notation of [...cycle, ...cycle]) {
    const m = E.parseMove(loop, notation);
    assert.ok(m, notation);
    loop = E.applyMove(loop, m);
  }
  assert.equal(loop.drawReason, 'repetition');
}

const mutants = [
  ['forced capture', 'if (captures.length > 0)', 'if (false)'],
  ['jump chain', 'dfsMan(land, originSq, path, caps);', 'extended = false;'],
  ['majority', 'if (m.captures.length !== maxCap) continue;', ''],
  ['captured pieces', 'board[move.captures[i]] = EMPTY;', ''],
  ['promotion', 'wasMan && isPromotionRank(move.to, side)', 'false'],
  ['flying king', 'while (cur && board[cur] === EMPTY) {\n            quiet.push', 'if (cur && board[cur] === EMPTY) {\n            quiet.push'],
  ['turn', 'next.turn = -side;', 'next.turn = side;'],
  ['clock reset', 'move.isCapture || wasMan', 'move.isCapture'],
  ['draw boundary', 'next.halfMoveClock >= 50', 'next.halfMoveClock > 50'],
  ['repetition', 'next.repCounts[key] >= 3', 'next.repCounts[key] > 3'],
  ['notation', 'return move.isCapture ?', 'return false ?'],
  ['setup', 'if (st.board[sq] === W_MAN) return { ok: false', 'if (false) return { ok: false']
];

suite(load(source));
for (const [name, target, replacement] of mutants) {
  assert.equal(source.split(target).length, 2, 'Missing or ambiguous mutant target: ' + name);
  const engine = load(source.replace(target, replacement));
  assert.throws(() => suite(engine), { code: 'ERR_ASSERTION' }, 'Survived: ' + name);
  console.log('KILLED', name);
}
console.log('Mutation Score: ' + mutants.length + '/' + mutants.length);
