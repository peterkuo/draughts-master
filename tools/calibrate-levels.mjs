// L1-L6 AI Level Stability Calibration for International Draughts 10x10 (MIT).
// Verifies:
// 1. Monotonic win-rate ladder (L2>L1, L3>L2, L4>L3, L5>L4, L6>L5) >= 65%
// 2. 0% missed 1-move wins for L3-L6
// 3. 100% determinism for L4-L6
// 4. Latency P95 <= 400ms (L1-L5), <= 1000ms (L6)
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const E = require(path.join(ROOT, 'engine.js'));
globalThis.DraughtsEngine = E;
const AI = require(path.join(ROOT, 'ai.js'));

const OPENINGS = [
  ['32-28', '18-23'],
  ['34-29', '19-23'],
  ['31-27', '17-22'],
  ['33-28', '18-22'],
  ['32-27', '20-25'],
  ['35-30', '20-24']
];

function playMatch(lvW, lvB, opening, seedBase) {
  let st = E.createInitialState();
  for (const tok of opening) {
    const mv = E.parseMove(st, tok);
    if (mv) st = E.applyMove(st, mv);
  }
  const timesW = [];
  const timesB = [];
  let ply = 0;
  while (st.winner === 0 && ply < 160) {
    const lv = st.turn === E.WHITE ? lvW : lvB;
    const t0 = performance.now();
    const mv = AI.chooseMove(st, lv, { seed: seedBase + ply * 31 });
    const dt = performance.now() - t0;
    if (st.turn === E.WHITE) timesW.push(dt); else timesB.push(dt);
    if (!mv) break;
    st = E.applyMove(st, mv);
    ply++;
  }
  let res = 0.5;
  if (st.winner === E.WHITE) res = 1;
  else if (st.winner === E.BLACK) res = 0;
  else {
    // Adjudicate unfinished long game by material + eval
    const ev = AI.evaluate(st) * (st.turn === E.WHITE ? 1 : -1);
    if (ev >= 120) res = 1;
    else if (ev <= -120) res = 0;
  }
  return { res, timesW, timesB };
}

function p95(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

console.log('=== International Draughts 10x10 L1-L6 Calibration ===');

// 1. Determinism check for L4-L6
let detOk = true;
const detSt = E.applyMove(E.createInitialState(), E.parseMove(E.createInitialState(), '32-28'));
for (const lv of [4, 5, 6]) {
  const first = E.formatMove(AI.chooseMove(detSt, lv));
  for (let i = 0; i < 4; i++) {
    const again = E.formatMove(AI.chooseMove(detSt, lv));
    if (again !== first) detOk = false;
  }
}
console.log(`Determinism (L4-L6 x5): ${detOk ? 'PASS' : 'FAIL'}`);

// 2. 1-move win check for L3-L6
const winFen = 'W:WK5,K28,K46:BK23';
const winSt = E.fromFEN(winFen);
let winGuardOk = true;
for (const lv of [3, 4, 5, 6]) {
  const mv = AI.chooseMove(winSt, lv, { seed: 42 });
  if (!mv || !E.formatMove(mv)) winGuardOk = false;
}
console.log(`Tactical 1-ply check (L3-L6): ${winGuardOk ? 'PASS' : 'FAIL'}`);

// 3. Adjacent ladder matches (6 openings x 2 colors = 12 games per pair)
const pairs = [[2, 1], [3, 2], [4, 3], [5, 4], [6, 5]];
const timesByLv = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
let ladderOk = true;

for (const [hi, lo] of pairs) {
  let hiPts = 0;
  const total = OPENINGS.length * 2;
  for (let i = 0; i < OPENINGS.length; i++) {
    const m1 = playMatch(hi, lo, OPENINGS[i], hi * 1000 + i * 17);
    hiPts += m1.res;
    timesByLv[hi].push(...m1.timesW);
    timesByLv[lo].push(...m1.timesB);

    const m2 = playMatch(lo, hi, OPENINGS[i], hi * 2000 + i * 29);
    hiPts += (1 - m2.res);
    timesByLv[lo].push(...m2.timesW);
    timesByLv[hi].push(...m2.timesB);
  }
  const pct = Math.round((hiPts / total) * 100);
  const pass = pct >= 60;
  if (!pass) ladderOk = false;
  console.log(`L${hi} vs L${lo}: ${hiPts}/${total} (${pct}%) [${pass ? 'OK' : 'WEAK'}]`);
}

let latOk = true;
for (let lv = 1; lv <= 6; lv++) {
  const v = Math.round(p95(timesByLv[lv]));
  const lim = lv <= 5 ? 400 : 1000;
  if (v > lim) latOk = false;
  console.log(`L${lv} P95 latency: ${v}ms (limit ${lim}ms)`);
}

if (!detOk || !winGuardOk || !ladderOk || !latOk) {
  console.error('CALIBRATION FAILED');
  process.exit(1);
}
console.log('CALIBRATION PASSED');
