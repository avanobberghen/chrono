// Unit tests of core.js: how times and rankings are computed from the event log.
// Run: node --test tests/unit/*.test.js   (Node 18 or later, nothing to install)
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.self = globalThis;
require('../../core.js');
const C = self.CHRONO_CORE;

// Small helpers to write event logs by hand
let n = 0;
const ev = (type, rider, ts, extra) => Object.assign({ id: 'e' + (++n), rider_id: rider, type, ts, target: null }, extra);
const voidOf = (e, ts) => ev('void', e.rider_id, ts, { target: e.id });

test('a start and a finish make one run', () => {
  const s = ev('start', 'A', 1000), f = ev('finish', 'A', 61000);
  const { runs } = C.runsOf([s, f]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].end - runs[0].start, 60000);
  assert.deepEqual(runs[0].evs, [s.id, f.id]);
});

test('events are sorted by time, whatever order they arrive in (offline phones)', () => {
  const { runs } = C.runsOf([ev('finish', 'A', 61000), ev('split', 'A', 30000), ev('start', 'A', 1000)]);
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].splits, [30000]);
  assert.equal(runs[0].end, 61000);
});

test('splits and laps are kept in order', () => {
  const { runs } = C.runsOf([ev('start', 'A', 0), ev('split', 'A', 10), ev('lap', 'A', 20), ev('split', 'A', 30), ev('lap', 'A', 40), ev('finish', 'A', 60)]);
  assert.deepEqual(runs[0].splits, [10, 30]);
  assert.deepEqual(runs[0].laps, [20, 40]);
  assert.equal(runs[0].end, 60);
});

test('a second start while a run is open is ignored', () => {
  const { runs } = C.runsOf([ev('start', 'A', 0), ev('start', 'A', 500), ev('finish', 'A', 1000)]);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].start, 0);
});

test('a finish whose target is the start is an abandon (DNF)', () => {
  const s = ev('start', 'A', 0);
  const { runs } = C.runsOf([s, ev('finish', 'A', 5000, { target: s.id })]);
  assert.equal(runs[0].end, null);
  assert.equal(runs[0].dnf, 5000);
  assert.deepEqual(C.timedRank(runs), [], 'an abandon is not ranked');
});

test('a tap before any start is counted as waiting for its start', () => {
  const { runs, orph } = C.runsOf([ev('finish', 'A', 100), ev('split', 'A', 50)]);
  assert.equal(runs.length, 0);
  assert.equal(orph.A, 2);
});

test('undo: a voided tap disappears, undoing the undo brings it back', () => {
  const s = ev('start', 'A', 0), f = ev('finish', 'A', 1000), v = voidOf(f, 2000);
  assert.equal(C.runsOf([s, f, v]).runs[0].end, null, 'finish voided: run still open');
  assert.equal(C.runsOf([s, f, v, voidOf(v, 3000)]).runs[0].end, 1000, 'void voided: finish back');
});

test('correcting a time: void the finish, add a new one', () => {
  const s = ev('start', 'A', 0), f = ev('finish', 'A', 1000);
  const { runs } = C.runsOf([s, f, voidOf(f, 5000), ev('finish', 'A', 1500)]);
  assert.equal(runs[0].end, 1500);
});

test('timed ranking: best time first, with count, average and last run', () => {
  const log = [ev('start', 'A', 0), ev('finish', 'A', 70), ev('start', 'A', 100), ev('finish', 'A', 150),
               ev('start', 'B', 0), ev('finish', 'B', 60), ev('start', 'C', 0)];
  const r = C.timedRank(C.runsOf(log).runs);
  assert.deepEqual(r.map(x => x.r), ['A', 'B'], 'C has no finished run');
  assert.equal(r[0].best, 50); assert.equal(r[0].n, 2); assert.equal(r[0].avg, 60); assert.equal(r[0].last, 50);
  assert.deepEqual(C.timedRank(C.runsOf(log).runs, ['B']).map(x => x.r), ['B'], 'filter by riders');
});

// Trial passages: data.g = [[points, cleared], ...]
const pass = (rider, ts, gates, pen, ms, extra) => ev('trial', rider, ts, Object.assign({ data: { z: 'z1', zn: 'Zone 1', g: gates, pen, max: 5, lim: 120000, ms } }, extra));

test('trial points: only cleared gates count', () => {
  assert.equal(C.tpts({ g: [[3, 1], [5, 0], [10, 1]] }), 13);
});

test('trial: a correction replaces the passage and keeps its place in time', () => {
  const p = pass('A', 1000, [[3, 1], [5, 0]], 2, 40000);
  const fix = pass('A', 9000, [[3, 1], [5, 1]], 1, 40000, { target: p.id });
  fix.data.o = p.id;
  const list = C.trialsOf([p, fix, pass('B', 5000, [[3, 1]], 0, 30000)]);
  assert.equal(list.length, 2);
  const a = list.find(x => x.riderId === 'A');
  assert.equal(a.pts, 8); assert.equal(a.pen, 1);
  assert.equal(a.ts, 1000, 'the corrected passage keeps the original time');
  assert.deepEqual(list.map(x => x.riderId), ['A', 'B'], 'order by time of the original passage');
});

test('trial: a voided passage does not count', () => {
  const p = pass('A', 1000, [[10, 1]], 0, 1000);
  assert.deepEqual(C.trialsOf([p, voidOf(p, 2000)]), []);
});

test('trial ranking: points, then fewest penalties, then fastest', () => {
  const log = [
    pass('A', 1, [[10, 1]], 2, 50000),   // 10 pts, 2 pen
    pass('B', 2, [[10, 1]], 1, 90000),   // 10 pts, 1 pen      → before A
    pass('C', 3, [[10, 1]], 1, 60000),   // 10 pts, 1 pen, faster → before B
    pass('D', 4, [[5, 1]], 0, 10000),    // 5 pts → last
    pass('D', 5, [[3, 0]], 0, 10000)     // all passages add up
  ];
  const r = C.trialRank(log, ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(r.map(x => x.r), ['C', 'B', 'A', 'D'], 'E has no passage');
  assert.equal(r[3].n, 2); assert.equal(r[3].pts, 5); assert.equal(r[3].ms, 20000);
});

test('time format', () => {
  assert.equal(C.fmt(83450), '1:23.45');
  assert.equal(C.fmt(83459), '1:23.45', 'cut, not rounded');
  assert.equal(C.fmt(5000), '0:05.00');
  assert.equal(C.fmt(83450, 1), '1:23.4');
  assert.equal(C.fmt(-20), '0:00.00');
  assert.equal(C.fmt(null), '–');
});
