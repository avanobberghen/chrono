/* Shared by the app (js/) and the result screen (screen.js): times and rankings, computed from the
   event log only. Nothing here reads or writes storage, so both pages always rank the same way.
   Types (TapEvent, Run, ...) are described in types.d.ts. */
/** @type {ChronoCore} */
self.CHRONO_CORE = (() => {
'use strict';

/** Taps cancelled by a 'void'. Undoing a correction voids its 'void' rows, which brings the original taps back.
 * @param {TapEvent[]} evs @returns {Set<string>} ids of the cancelled taps */
function voidedOf(evs) {
  const vs = evs.filter(e => e.type === 'void'), ids = new Set(vs.map(e => e.id)), undone = new Set(vs.filter(e => ids.has(e.target)).map(e => e.target));
  return new Set(vs.filter(e => !undone.has(e.id) && !ids.has(e.target)).map(e => e.target));
}

/** Runs of a session, in order of start.
 * @param {TapEvent[]} evs the session's log, in any order
 * @returns {{ runs: Run[], orph: Record<string, number> }} orph: per rider, taps received before their start */
function runsOf(evs) {
  const voided = voidedOf(evs);
  const list = evs.filter(e => e.type !== 'void' && e.type !== 'trial' && !voided.has(e.id)).sort((a, b) => a.ts - b.ts);
  /** @type {Record<string, Run>} */ const open = {};
  /** @type {Run[]} */ const runs = [];
  /** @type {Record<string, number>} */ const orph = {};
  for (const e of list) {
    const o = open[e.rider_id];
    if (e.type === 'start') {
      if (!o) { const r = { id: e.id, riderId: e.rider_id, start: e.ts, splits: [], laps: [], end: null, evs: [e.id] }; open[e.rider_id] = r; runs.push(r); orph[e.rider_id] = 0; }
    } else if (o) {
      o.evs.push(e.id);
      if (e.type === 'split') o.splits.push(e.ts); else if (e.type === 'lap') o.laps.push(e.ts);
      // A finish whose target is the run's start marks an abandon (DNF): stored as a finish row, so no database change is needed.
      else if (e.type === 'finish') { if (e.target) o.dnf = e.ts; else o.end = e.ts; delete open[e.rider_id]; }
    } else orph[e.rider_id] = (orph[e.rider_id] || 0) + 1;
  }
  return { runs, orph };
}

/** Timed ranking: each rider's best finished run, fastest first (abandons and runs in progress are left out).
 * @param {Run[]} runs @param {string[]} [ids] only these riders @returns {TimedRow[]} last: time of the latest finished run */
function timedRank(runs, ids) {
  const keep = ids ? new Set(ids) : null, by = new Map();
  runs.forEach(x => { if (x.end == null || (keep && !keep.has(x.riderId))) return;
    const o = by.get(x.riderId) || { r: x.riderId, times: [], last: null, lastEnd: 0 }, ms = x.end - x.start;
    o.times.push(ms); if (x.end > o.lastEnd) { o.lastEnd = x.end; o.last = ms; } by.set(x.riderId, o); });
  return [...by.values()].map(o => ({ r: o.r, n: o.times.length, best: Math.min(...o.times), avg: o.times.reduce((a, b) => a + b, 0) / o.times.length, last: o.last, lastEnd: o.lastEnd }))
    .sort((a, b) => a.best - b.best);
}

/** Trial: points of a passage (gates cleared). @param {{ g: [number, number][] }} d @returns {number} */
const tpts = d => d.g.reduce((a, [p, ok]) => a + (ok ? p : 0), 0);
/** Finished trial passages of a session, corrections applied, in order of time.
 * @param {TapEvent[]} evs @returns {TrialPassage[]} */
function trialsOf(evs) {
  const voided = voidedOf(evs);
  const tr = evs.filter(e => e.type === 'trial' && e.data && !voided.has(e.id)), replaced = new Set(tr.map(e => e.target).filter(Boolean));
  const first = new Map(tr.map(e => [e.id, e.ts]));   // a corrected passage keeps its place: the time of the original
  return tr.filter(e => !replaced.has(e.id)).map(e => ({ id: e.id, orig: e.data.o || e.id, riderId: e.rider_id, ts: first.get(e.data.o) || e.ts, ...e.data, pts: tpts(e.data) }))
    .sort((a, b) => a.ts - b.ts);
}
/** Trial ranking: all passages count. Most points, then fewest penalties, then the fastest.
 * @param {TapEvent[]} evs @param {string[]} ids riders to rank (those without a passage are left out) @returns {TrialRow[]} */
function trialRank(evs, ids) {
  const P = trialsOf(evs);
  return ids.map(r => { const ps = P.filter(x => x.riderId === r);
    return { r, ps, n: ps.length, pts: ps.reduce((a, x) => a + x.pts, 0), pen: ps.reduce((a, x) => a + x.pen, 0), ms: ps.reduce((a, x) => a + x.ms, 0) }; })
    .filter(x => x.n).sort((a, b) => b.pts - a.pts || a.pen - b.pen || a.ms - b.ms);
}

/** 83450 → "1:23.45" (dec = 1: "1:23.4"); null → "–". Hundredths are cut, not rounded.
 * @param {number | null | undefined} ms @param {number} [dec] @returns {string} */
function fmt(ms, dec) {
  dec = dec == null ? 2 : dec; if (ms == null || isNaN(ms)) return '–'; ms = Math.max(0, ms);
  const m = Math.floor(ms / 60000), s = (ms % 60000) / 1000, k = dec === 1 ? 10 : 100, f = Math.floor(s * k) / k;
  return m + ':' + (f < 10 ? '0' : '') + f.toFixed(dec);
}

/** Colours for the zone title bands of a result screen (Admin > Live > Screens), with white text.
 *  Each has a shade for dark screens and one for light screens; white on each is at least 4.9:1 (readable outdoors). */
const bands = [
  { id: 'blue', dark: '#2563C9', light: '#1D4F9E' }, { id: 'navy', dark: '#2B5797', light: '#13345C' },
  { id: 'teal', dark: '#0E7C83', light: '#0B6268' }, { id: 'green', dark: '#1E7B45', light: '#17633A' },
  { id: 'olive', dark: '#5C6A12', light: '#4B570E' }, { id: 'orange', dark: '#B5500C', light: '#97420A' },
  { id: 'red', dark: '#B42620', light: '#981F1A' }, { id: 'raspberry', dark: '#A51C5C', light: '#89174C' },
  { id: 'violet', dark: '#6A3FB0', light: '#573392' }, { id: 'plum', dark: '#7D2C71', light: '#66245C' },
  { id: 'slate', dark: '#44546A', light: '#364457' }, { id: 'graphite', dark: '#4A515C', light: '#1F2329' }
];

return { voidedOf, runsOf, timedRank, tpts, trialsOf, trialRank, fmt, bands };
})();
