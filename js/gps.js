/* Chrono app, gps.js: GPS tracks (GPX and FIT): reading files, finding the course, cutting runs, maps and charts.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- GPS tracks (GPX and FIT) ---------- */
// A track is a list of points [lat, lon, elevation|null, time in ms|null], at most MAXPTS points.
const MAXPTS = 4000, RAD = Math.PI / 180, RE = 6371000, FIT_EPOCH = 631065600; // FIT time counts from 1989-12-31 UTC
function thin(pts) {
  if (pts.length <= MAXPTS) return pts;
  const k = pts.length / MAXPTS; return pts.filter((_, i) => Math.floor(i / k) !== Math.floor((i - 1) / k) || i === pts.length - 1);
}
const roundPt = p => [+p[0].toFixed(6), +p[1].toFixed(6), p[2] == null || isNaN(p[2]) ? null : +p[2].toFixed(1), p[3] || null];
function parseGpx(txt) {
  const doc = new DOMParser().parseFromString(txt, 'application/xml'); let n = [...doc.getElementsByTagName('trkpt')]; if (!n.length) n = [...doc.getElementsByTagName('rtept')];
  const pts = n.map(p => { const e = p.getElementsByTagName('ele')[0], tm = p.getElementsByTagName('time')[0]; return [+p.getAttribute('lat'), +p.getAttribute('lon'), e ? +e.textContent : null, tm ? Date.parse(tm.textContent) : null]; }).filter(p => isFinite(p[0]) && isFinite(p[1]));
  return thin(pts).map(roundPt);
}
// Minimal FIT decoder: reads only the "record" messages (global number 20) and their
// timestamp (253), position_lat (0), position_long (1), altitude (2) and enhanced_altitude (78).
function parseFit(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), hs = u8[0];
  if (hs < 12 || String.fromCharCode(u8[8], u8[9], u8[10], u8[11]) !== '.FIT') throw new Error('not a FIT file');
  const end = Math.min(hs + dv.getUint32(4, true), u8.length), defs = {}, pts = [];
  let p = hs, lastTs = 0;
  const read = (d, at) => {
    const v = {};
    for (const f of d.fields) {
      if (f.num !== 253 && f.num !== 0 && f.num !== 1 && f.num !== 2 && f.num !== 78) continue;
      const o = at + f.off;
      if (f.sz === 4) { const x = (f.num === 0 || f.num === 1) ? dv.getInt32(o, d.le) : dv.getUint32(o, d.le); if (x !== 0x7FFFFFFF && x !== 0xFFFFFFFF) v[f.num] = x; }
      else if (f.sz === 2) { const x = dv.getUint16(o, d.le); if (x !== 0xFFFF) v[f.num] = x; }
    }
    return v;
  };
  const record = (v, ts) => {
    if (v[0] == null || v[1] == null) return;
    const ele = v[78] != null ? v[78] / 5 - 500 : v[2] != null ? v[2] / 5 - 500 : null;
    pts.push([v[0] * 180 / 2147483648, v[1] * 180 / 2147483648, ele, ts ? (ts + FIT_EPOCH) * 1000 : null]);
  };
  while (p < end) {
    const h = u8[p++];
    if (h & 0x80) {                                   // data message with a compressed timestamp
      const d = defs[(h >> 5) & 3]; if (!d || p + d.size > end) break;
      const off = h & 0x1F; lastTs = lastTs + ((off - (lastTs & 0x1F)) & 0x1F);
      const v = read(d, p); p += d.size; if (d.g === 20) record(v, lastTs);
    } else if (h & 0x40) {                            // definition message
      const le = u8[p + 1] === 0, g = dv.getUint16(p + 2, le), nf = u8[p + 4]; p += 5;
      const fields = []; let size = 0;
      for (let i = 0; i < nf; i++) { fields.push({ num: u8[p], sz: u8[p + 1], off: size }); size += u8[p + 1]; p += 3; }
      if (h & 0x20) { const nd = u8[p++]; for (let i = 0; i < nd; i++) { size += u8[p + 1]; p += 3; } }   // developer fields: skipped
      defs[h & 0x0F] = { le, g, fields, size };
    } else {                                          // normal data message
      const d = defs[h & 0x0F]; if (!d || p + d.size > end) break;
      const v = read(d, p); p += d.size; if (v[253] != null) lastTs = v[253]; if (d.g === 20) record(v, lastTs);
    }
  }
  return thin(pts).map(roundPt);
}
async function readTrackFile(file) {
  let buf = await file.arrayBuffer(), u8 = new Uint8Array(buf);
  if (u8[0] === 0x1F && u8[1] === 0x8B && self.DecompressionStream) {   // .gz export (Strava, etc.)
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); u8 = new Uint8Array(buf);
  }
  if (u8.length > 12 && String.fromCharCode(u8[8], u8[9], u8[10], u8[11]) === '.FIT') return parseFit(buf);
  return parseGpx(new TextDecoder().decode(u8));
}

// Tracks of a session. Older data held a single track as {name, riderId, pts}.
function tracksOf(sid) {
  const g = db.gpx[sid]; if (!g) return [];
  if (!g.tracks && g.pts) { db.gpx[sid] = { tracks: [{ id: 't0', name: g.name, riderId: g.riderId || null, pts: g.pts }] }; return db.gpx[sid].tracks; }
  return g.tracks || [];
}
function saveTracks(sid, tracks) { const man = (db.gpx[sid] || {}).manual; db.gpx[sid] = { tracks }; if (man && tracks.some(tk => tk.id === man.track)) db.gpx[sid].manual = man; save('gpx'); queue({ k: 'upd', t: 'sessions', id: sid, patch: { gpx: tracks.length ? db.gpx[sid] : null } }); }

const hav = (a, b) => { const x = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2; return 2 * RE * Math.asin(Math.sqrt(x)); };
const cumCache = new WeakMap();
function cum(pts) { let c = cumCache.get(pts); if (c) return c; c = new Float64Array(pts.length); for (let i = 1; i < pts.length; i++) c[i] = c[i - 1] + hav(pts[i - 1], pts[i]); cumCache.set(pts, c); return c; }
const timed = pts => pts.length > 1 && pts[0][3] && pts[pts.length - 1][3];
// Where the rider was at time ts (linear interpolation), and the distance travelled since the start of the track.
function at(pts, ts) {
  const n = pts.length; if (!timed(pts) || ts < pts[0][3] - 2000 || ts > pts[n - 1][3] + 2000) return null;
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if ((pts[m][3] || 0) <= ts) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], f = b[3] > a[3] ? Math.min(1, Math.max(0, (ts - a[3]) / (b[3] - a[3]))) : 0, c = cum(pts);
  return { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, d: c[lo] + (c[hi] - c[lo]) * f, ele: a[2] != null && b[2] != null ? a[2] + (b[2] - a[2]) * f : (a[2] != null ? a[2] : b[2]) };
}
const med = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/* The course: start, split and finish points found by matching the timed runs with the position
   of the rider who carried the device. Distances are measured along the track. */
const segKey = (a, b) => a + '>' + b;
/* Course points placed by hand on a track (when the device was carried by someone who was not timed).
   Stored as indexes into that track's points; distances are measured along the track. */
function manualCourse(sid) {
  const man = (db.gpx[sid] || {}).manual; if (!man) return null;
  const tk = tracksOf(sid).find(x => x.id === man.track); if (!tk || man.start == null || man.finish == null) return null;
  const P = tk.pts, c = cum(P), n = P.length, ok = i => i >= 0 && i < n, circuit = hav(P[man.start], P[man.finish]) < 30;
  if (!ok(man.start) || !ok(man.finish)) return null;
  let i0 = man.start, i1 = man.finish, lap = null;
  if (i1 <= i0 || c[i1] - c[i0] < 60) {   // finish not after the start (older points): take the first return near the start
    if (!circuit) { i0 = Math.min(man.start, man.finish); i1 = Math.max(man.start, man.finish); }
    else { let far = false, best = null; i1 = null;
      for (let j = i0 + 1; j < n; j++) { const dd = hav(P[i0], P[j]); if (dd > 60) { if (best != null) break; far = true; } else if (far && dd < 35 && (best == null || dd < best)) { best = dd; i1 = j; } }
      if (i1 == null) return null; }
  }
  if (circuit) lap = c[i1] - c[i0];
  const splits = (man.splits || []).filter(i => ok(i) && i > i0 && i < i1).sort((a, b) => a - b);
  const keys = [['start', i0], ...splits.map((i, k) => ['split' + (k + 1), i]), ['finish', circuit ? i0 : i1]];
  const gates = keys.map(([key, i]) => ({ key, lat: P[i][0], lon: P[i][1], n: 1 }));
  const seg = {}, idx = [i0, ...splits, i1]; keys.slice(1).forEach(([k], j) => { seg[segKey(keys[j][0], k)] = c[idx[j + 1]] - c[idx[j]]; });
  if (!circuit) seg.total = c[i1] - c[i0];
  return { gates, seg, total: circuit ? null : c[i1] - c[i0], lap, circuit, runs: 0, refs: [], manual: { track: tk.id, name: tk.name, i0, i1, splits } };
}
function course(sid) {
  const mc = manualCourse(sid); if (mc) return mc;
  const tracks = tracksOf(sid).filter(tk => tk.riderId && timed(tk.pts));
  const G = {}, S = {}, laps = [], refs = new Set(); let n = 0;
  const add = (o, k, v) => (o[k] = o[k] || []).push(v);
  for (const tk of tracks) for (const r of R.filter(x => x.riderId === tk.riderId && x.end != null)) {
    const a0 = at(tk.pts, r.start), a1 = at(tk.pts, r.end); if (!a0 || !a1) continue;
    n++; refs.add(tk.riderId); add(G, 'start', a0);
    let prev = a0, pk = 'start';
    r.splits.forEach((ts, i) => { const a = at(tk.pts, ts); if (!a) return; const k = 'split' + (i + 1); add(G, k, a); add(S, segKey(pk, k), a.d - prev.d); prev = a; pk = k; });
    add(G, 'finish', a1);
    if (r.laps.length) { let q = a0; [...r.laps, r.end].forEach(ts => { const a = at(tk.pts, ts); if (a) { laps.push(a.d - q.d); q = a; } }); }
    else { add(S, segKey(pk, 'finish'), a1.d - prev.d); add(S, 'total', a1.d - a0.d); }
  }
  if (!n) return null;
  const order = k => k === 'start' ? 0 : k === 'finish' ? 1e3 : +k.slice(5);
  const gates = Object.keys(G).sort((a, b) => order(a) - order(b)).map(k => ({ key: k, lat: med(G[k].map(x => x.lat)), lon: med(G[k].map(x => x.lon)), n: G[k].length }));
  const seg = {}; Object.keys(S).forEach(k => { seg[k] = med(S[k]); });
  const st = gates.find(g => g.key === 'start'), fi = gates.find(g => g.key === 'finish');
  return { gates, seg, total: seg.total || null, lap: laps.length ? med(laps) : null, circuit: !!(st && fi && hav([st.lat, st.lon], [fi.lat, fi.lon]) < 30), runs: n, refs: [...refs] };
}
/* The timed course alone: the part of the reference track between start and finish (first lap on a
   circuit) of the fastest timed run, with its length, climb, descent and elevation profile. */
function courseSegment(sid, C) {
  if (!C) return null;
  if (C.manual) { const tk = tracksOf(sid).find(x => x.id === C.manual.track), m = C.manual, c = cum(tk.pts);
    return segOf(tk.pts.slice(m.i0, m.i1 + 1), [{ key: 'start', d: 0 }, ...m.splits.map((i, k) => ({ key: 'split' + (k + 1), d: c[i] - c[m.i0] }))], '__course'); }
  /** @type {any} */
  let pick = null;
  tracksOf(sid).filter(tk => tk.riderId && C.refs.includes(tk.riderId) && timed(tk.pts)).forEach(tk => R.filter(x => x.riderId === tk.riderId && x.end != null).forEach(x => {
    const e = x.laps.length ? x.laps[0] : x.end; if (!at(tk.pts, x.start) || !at(tk.pts, e)) return;
    if (!pick || e - x.start < pick.e - pick.x.start) pick = { x, e, tk };
  }));
  if (!pick) return null;
  const { x, e, tk } = pick, ip = ts => { const a = at(tk.pts, ts); return [a.lat, a.lon, a.ele, ts]; };
  const pts = [ip(x.start), ...tk.pts.filter(p => p[3] > x.start && p[3] < e), ip(e)];
  const at0 = at(tk.pts, x.start), gd = [{ key: 'start', d: 0 }];
  if (!x.laps.length) x.splits.forEach((ts, i) => { const a = at(tk.pts, ts); if (a) gd.push({ key: 'split' + (i + 1), d: a.d - at0.d }); });
  return segOf(pts, gd, tk.riderId);
}
function segOf(pts, gd, riderId) {
  const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + hav(pts[i - 1], pts[i]));
  const raw = pts.map(p => p[2]), hasEle = raw.filter(v => v != null).length >= pts.length / 2;
  const sm = raw.map((_, i) => { const w = raw.slice(Math.max(0, i - 2), i + 3).filter(v => v != null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; });   // light smoothing of GPS noise
  let up = 0, down = 0, ref = null;
  sm.forEach(v => { if (v == null) return; if (ref == null) ref = v; else if (v - ref > 1) { up += v - ref; ref = v; } else if (ref - v > 1) { down += ref - v; ref = v; } });
  const step = Math.max(1, Math.floor(pts.length / 300)), prof = sm.map((v, i) => [d[i], v]).filter((p, i) => p[1] != null && (i % step === 0 || i === pts.length - 1));
  gd = gd.concat([{ key: 'finish', d: d[d.length - 1] }]);
  return { pts, dist: d[d.length - 1], up, down, prof, ele: hasEle && prof.length > 1, gates: gd, riderId };
}
/* Placing the course points by hand: tap the track on the activity map (start, finish, then splits if any). */
function placeBar() {
  const p = ui.place; if (!p) return '';
  const msg = p.step === 'start' ? t('place.start') : p.step === 'finish' ? t('place.finish') : p.step === 'split' ? t('place.split') : t('place.done');
  return `<div class="hint lock on" id="placebar">${msg}${self.L && self.L.map ? '' : ' ' + t('place.needMap')}<div class="tools">${p.step === 'done' ? `<button class="ghost" data-act="placesplit">${t('place.addSplit')}</button><button class="primary" data-act="placesave">${t('place.save')}</button>` : ''}<button class="ghost" data-act="placecancel">${t('common.cancel')}</button></div></div>`;
}
function placeAt(ll) {
  const p = ui.place; if (!p) return;
  const tk = tracksOf(ui.sid).find(x => x.id === p.track); if (!tk) return;
  // The same place can be passed several times (a loop, several laps): keep one point per pass near the tap,
  // then take the first pass in the right order (finish after the start, split between them).
  const P = tk.pts, c = cum(P), D = P.map(q => hav([ll.lat, ll.lng], q)), bd = Math.min(...D);
  if (bd > 150) { toast(t('place.tooFar')); return; }
  const passes = []; let cur = null;
  D.forEach((d, i) => { if (d <= bd + 15) { if (cur && i === cur.last + 1) { cur.last = i; if (d < D[cur.i]) cur.i = i; } else passes.push(cur = { i, last: i }); } else cur = null; });
  const pick = ok => (passes.find(x => ok(x.i)) || {}).i;
  let best;
  if (p.step === 'start') best = pick(() => true);
  else if (p.step === 'finish') best = pick(i => i > p.start && c[i] - c[p.start] > 60);
  else best = pick(i => i > p.start && (p.finish == null || i < p.finish));
  if (best == null) { toast(t(p.step === 'finish' ? 'place.afterStart' : 'place.between')); return; }
  if (p.step === 'start') { p.start = best; p.step = 'finish'; }
  else if (p.step === 'finish') { p.finish = best; p.step = 'done'; }
  else if (p.step === 'split') { p.splits.push(best); p.step = 'done'; }
  render();
}
// Elevation profile (SVG) for the GPS tab: altitude against distance, with the course points
function profileSvg(seg, total) {
  if (!seg || !seg.ele) return '';
  const W = 320, H = 130, L = 40, B = 18, T = 14, ys = seg.prof.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(hi - lo, 5), base = lo - (span - (hi - lo)) / 2;
  const X = dd => L + dd / seg.dist * (W - L - 8), Y = v => T + (1 - (v - base) / span) * (H - T - B);
  const line = seg.prof.map(p => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ');
  return `<div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('course.profile')}">
    <line x1="${L}" y1="${T - 4}" x2="${L}" y2="${H - B}" stroke="var(--muted)"/><line x1="${L}" y1="${H - B}" x2="${W - 6}" y2="${H - B}" stroke="var(--muted)"/>
    ${seg.gates.map(g => `<line x1="${X(g.d).toFixed(1)}" y1="${T - 4}" x2="${X(g.d).toFixed(1)}" y2="${H - B}" stroke="var(--line)" stroke-dasharray="3 3"/><text x="${X(g.d).toFixed(1)}" y="${T - 6}" text-anchor="middle" class="rl">${esc(gateShort(g.key))}</text>`).join('')}
    <polygon points="${X(0)},${H - B} ${line} ${X(seg.dist).toFixed(1)},${H - B}" fill="var(--accent)" opacity=".18"/><polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    <text x="${L - 4}" y="${(Y(hi) + 3).toFixed(1)}" text-anchor="end">${Math.round(hi)} m</text><text x="${L - 4}" y="${(Y(lo) + 3).toFixed(1)}" text-anchor="end">${Math.round(lo)} m</text>
    <text x="${L}" y="${H - 4}">0</text><text x="${W - 6}" y="${H - 4}" text-anchor="end">${metres(total || seg.dist)}</text><text x="${(L + W) / 2}" y="${H - 4}" text-anchor="middle">${t('course.axis')}</text></svg></div>`;
}
// Distance covered by a run, from the course: one lap length per lap, or the start-to-finish length.
function runDist(r, C) { if (!C) return null; if (r.laps.length) return C.lap ? C.lap * (r.laps.length + 1) : null; return C.total; }
const kmh = (m, ms) => m && ms > 0 ? m / (ms / 1000) * 3.6 : null;

// Times when a track passes within `rad` metres of a gate (closest point of each pass).
function passes(pts, g, rad) {
  const out = [], kx = Math.cos(g.lat * RAD) * RE * RAD, ky = RE * RAD; let bestP = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; if (!a[3] || !b[3]) continue;
    const ax = (a[1] - g.lon) * kx, ay = (a[0] - g.lat) * ky, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky, L = dx * dx + dy * dy;
    const f = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, d = Math.hypot(ax + dx * f, ay + dy * f);
    if (d < rad) { const ts = a[3] + (b[3] - a[3]) * f; if (!bestP || d < bestP.d) bestP = { d, ts }; }
    else if (bestP) { out.push(Math.round(bestP.ts)); bestP = null; }
  }
  if (bestP) out.push(Math.round(bestP.ts));
  return out.filter((v, i, arr) => !i || v - arr[i - 1] > 5000);
}
/* Runs found on a track by the course points alone: this is how the start, split and finish found
   on one rider's track are applied to the other riders who recorded their ride. */
function detectRuns(tk, C) {
  if (!C || !timed(tk.pts)) return [];
  const G = k => C.gates.find(g => g.key === k), RADIUS = 20, found = [];
  const known = r => tk.riderId && R.some(x => x.riderId === tk.riderId && Math.abs(x.start - r.start) < 10000);
  if (C.circuit) {
    const P = passes(tk.pts, G('start'), RADIUS); let grp = [];
    const flush = () => { if (grp.length > 1) found.push({ start: grp[0], splits: [], laps: grp.slice(1, -1), end: grp[grp.length - 1] }); grp = []; };
    P.forEach(v => { if (grp.length && v - grp[grp.length - 1] > 600000) flush(); grp.push(v); }); flush();
  } else if (G('start') && G('finish')) {
    const S = passes(tk.pts, G('start'), RADIUS), F = passes(tk.pts, G('finish'), RADIUS);
    const splitGates = C.gates.filter(g => g.key.startsWith('split')).map(g => passes(tk.pts, g, RADIUS));
    S.forEach((s, i) => {
      const f = F.find(v => v > s + 3000); if (!f || f - s > 1200000 || (S[i + 1] && S[i + 1] < f)) return;
      const splits = []; for (const P of splitGates) { const v = P.find(x => x > s && x < f); if (v == null) break; splits.push(v); }
      found.push({ start: s, splits, laps: [], end: f });
    });
  }
  return found.filter(r => !known(r));
}

function trackStats(pts) {
  const xy = [], seg = [], step = Math.max(1, Math.floor(pts.length / 400)), c = cum(pts); let up = 0, down = 0, ref = pts[0][2];
  pts.forEach((p, i) => {
    if (i % step === 0 || i === pts.length - 1) xy.push(p);
    if (!i) return; const q = pts[i - 1];
    if (p[2] != null && ref != null) { const de = p[2] - ref; if (de > 1) { up += de; ref = p[2]; } else if (de < -1) { down -= de; ref = p[2]; } } else if (ref == null) ref = p[2];
    if (p[3] && q[3] && p[3] > q[3]) { const v = (c[i] - c[i - 1]) / ((p[3] - q[3]) / 1000) * 3.6; if (v < 150) seg.push([c[i], v]); }   // ignore GPS jumps
  });
  const sm = seg.map((s, i) => { const w = seg.slice(Math.max(0, i - 2), i + 3); return [s[0], w.reduce((a, b) => a + b[1], 0) / w.length]; }), ss = Math.max(1, Math.floor(sm.length / 200));
  const dist = c[c.length - 1], dur = timed(pts) ? pts[pts.length - 1][3] - pts[0][3] : null;
  return { dist, up, down, dur, vavg: dur ? dist / (dur / 1000) * 3.6 : 0, vmax: sm.length ? Math.max(...sm.map(s => s[1])) : 0, xy, sp: sm.filter((_, i) => i % ss === 0) };
}
const num = (v, d) => { try { return v.toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d }); } catch (e) { return v.toFixed(d); } };
const metres = m => m >= 1000 ? num(m / 1000, 2) + ' km' : Math.round(m) + ' m';
const gateLabel = k => k === 'start' ? t('gate.start') : k === 'finish' ? t('gate.finish') : t('gate.split', { i: k.slice(5) });
const gateShort = k => k === 'start' ? t('gate.startShort') : k === 'finish' ? t('gate.finishShort') : t('gate.splitShort', { i: k.slice(5) });

function mapSvg(tracks, C, seg) {
  const all = tracks.flatMap(tk => trackStats(tk.pts).xy); if (!all.length) return '';
  const c0 = Math.cos(all[0][0] * RAD), X = p => p[1] * c0, Y = p => p[0];
  const pts = all.concat(C ? C.gates.map(g => [g.lat, g.lon]) : []), xs = pts.map(X), ys = pts.map(Y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), sc = Math.min(296 / ((x1 - x0) || 1e-9), 176 / ((y1 - y0) || 1e-9));
  const ox = 12 + (296 - (x1 - x0) * sc) / 2, oy = 188 - (176 - (y1 - y0) * sc) / 2;
  const P = p => [(ox + (X(p) - x0) * sc).toFixed(1), (oy - (Y(p) - y0) * sc).toFixed(1)];
  const lines = tracks.map(tk => { const ref = C && C.refs.includes(tk.riderId); return `<polyline points="${trackStats(tk.pts).xy.map(p => P(p).join(',')).join(' ')}" fill="none" stroke="${ref ? 'var(--accent)' : 'var(--muted)'}" stroke-width="${ref ? 3 : 2}" stroke-opacity="${ref ? 1 : .6}" stroke-linejoin="round" stroke-linecap="round"><title>${esc(tk.name)}</title></polyline>`; }).join('');
  const gates = C ? C.gates.map(g => { const [x, y] = P([g.lat, g.lon]), col = g.key === 'start' ? 'var(--go)' : g.key === 'finish' ? 'var(--stop)' : 'var(--split)';
    return `<g data-act="nav" data-id="${g.key}" class="gtap"><circle cx="${x}" cy="${y}" r="7" fill="${col}" stroke="var(--surface)" stroke-width="2"><title>${esc(gateLabel(g.key))}</title></circle><text x="${x}" y="${(+y - 11).toFixed(1)}" text-anchor="middle" class="gtext">${esc(gateShort(g.key))}</text></g>`; }).join('') : '';
  const segLine = seg ? `<polyline points="${seg.pts.map(p => P(p).join(',')).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>` : '';
  return `<div class="plot"><svg viewBox="0 0 320 200" role="img" aria-label="${t('gpx.trackAria')}">${lines}${segLine}${gates}</svg></div>`;
}
function speedSvg(st) {
  if (st.sp.length < 2) return '';
  const vm = Math.max(st.vmax, 1), D = st.dist || 1, sp = st.sp.map(p => (30 + p[0] / D * 280).toFixed(1) + ',' + (95 - p[1] / vm * 80).toFixed(1));
  return `<div class="plot"><svg viewBox="0 0 320 112" role="img" aria-label="${t('gpx.speedAria')}"><line x1="30" y1="15" x2="310" y2="15" stroke="var(--line)"/><line x1="30" y1="95" x2="310" y2="95" stroke="var(--line)"/>
    <polygon points="30,95 ${sp.join(' ')} 310,95" fill="var(--accent)" opacity=".18"/><polyline points="${sp.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2"/>
    <text x="26" y="18" text-anchor="end">${Math.round(vm)}</text><text x="26" y="98" text-anchor="end">0</text><text x="30" y="108">${t('gpx.speedAxis')}</text><text x="310" y="108" text-anchor="end">${metres(st.dist)}</text></svg></div>`;
}
const importBtn = cls => `<label class="${cls} file">${t('gpx.import')}<input type="file" id="gpx-file" accept=".gpx,.fit,.gz,application/gpx+xml,application/octet-stream,text/xml,application/xml"></label>`;

function gpxView(s) {
  const tracks = tracksOf(s.id);
  if (!tracks.length) return `<div class="hint">${t('gpx.intro')}</div><div class="tools">${importBtn('primary')}</div>`;
  const C = course(s.id), k = (l, v) => `<div class="kpi"><span>${l}</span><b>${v}</b></div>`;
  ui.det = {};
  let head;
  if (C) {
    const segs = Object.keys(C.seg).filter(x => x !== 'total').map(x => { const [a, b] = x.split('>'); return `<div><span>${esc(gateLabel(a))} → ${esc(gateLabel(b))}</span><b>${metres(C.seg[x])}</b></div>`; }).join('');
    const sg = courseSegment(s.id, C);
    head = `<h2>${t('course.title')}</h2>${sg ? `<div id="course-slot" class="mapslot ${ui.mapBig ? 'big' : ''}">${mapSvg([{ pts: sg.pts, riderId: sg.riderId }], C, sg)}</div>` : ''}<div class="kpis">${C.total ? k(t('course.length'), metres(C.total)) : ''}${C.lap ? k(t('gpx.lapLength'), metres(C.lap)) : ''}${sg && sg.ele ? k(t('gpx.climb'), Math.round(sg.up) + ' m') + k(t('gpx.descent'), Math.round(sg.down) + ' m') : k(t('gpx.gatesFound'), C.gates.length)}</div>${profileSvg(sg, C.total || C.lap)}
      ${segs ? `<div class="res"><div class="runs segs">${segs}</div></div>` : ''}
      <div class="note">${C.manual ? t('place.manualNote', { name: esc(C.manual.name) }) : t('gpx.courseFrom', { runs: nRuns(C.runs), names: esc(C.refs.map(rname).join(', ')) })}</div>${C.manual ? `<div class="tools"><button class="ghost" data-act="placeclear">${t('place.clear')}</button></div>` : ''}`;
  } else head = `<div class="hint">${t('gpx.noCourse')} ${t('place.orHand')}</div>`;
  const cards = tracks.map((tk, ti) => {
    const st = trackStats(tk.pts), mine = tk.riderId ? R.filter(x => x.riderId === tk.riderId && x.end != null) : [];
    const rows = mine.map((x, i) => { const sl = timed(tk.pts) ? tk.pts.filter(p => p[3] && p[3] >= x.start && p[3] <= x.end) : []; if (sl.length < 2) return `<div><span>${i + 1}.</span><b>${fmt(x.end - x.start)}</b><em>${t('gpx.noPoints')}</em></div>`; const ss = trackStats(sl); return `<div><span>${i + 1}.</span><b>${fmt(x.end - x.start)}</b><em>${t('gpx.runLine', { m: Math.round(ss.dist), avg: num(kmh(ss.dist, x.end - x.start), 1), max: num(ss.vmax, 1) })}</em></div>`; }).join('');
    const det = detectRuns(tk, C);
    const detRows = det.map((r, i) => { const id = tk.id + ':' + i; ui.det[id] = { r, rider: tk.riderId }; const d = runDist(r, C);
      return `<div><span>${new Date(r.start).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' })}</span><b>${fmt(r.end - r.start)}</b><em>${[r.laps.length ? t('results.lapsCount', { n: r.laps.length + 1 }) : '', d ? num(kmh(d, r.end - r.start), 1) + ' km/h' : ''].filter(Boolean).join(' · ')}</em>${tk.riderId && canChange(s) ? `<button data-act="gpsadd" data-id="${esc(id)}">${t('gpx.addRun')}</button>` : ''}</div>`; }).join('');
    return `<details class="res trk" ${ti === 0 ? 'open' : ''}><summary class="trk-head"><div class="who"><b>${esc(tk.name)}</b><small>${tk.riderId ? esc(rname(tk.riderId)) : t('gpx.riderNotSet')} · ${metres(st.dist)}</small></div></summary>
      <div class="trk-body">
      <div class="field">${t('gpx.carriedBy')}<select data-track="${esc(tk.id)}"><option value="">${t('gpx.notSpecified')}</option>${s.rider_ids.map(r => `<option value="${r}" ${tk.riderId === r ? 'selected' : ''}>${esc(rname(r))}</option>`).join('')}</select></div>
      ${!timed(tk.pts) ? `<div class="note">${t('gpx.noTime')}</div>` : ''}
      <div class="kpis">${k(t('gpx.distance'), metres(st.dist))}${k(t('gpx.duration'), st.dur ? fmt(st.dur, 1) : '–')}${k(t('gpx.avgSpeed'), st.dur ? num(st.vavg, 1) + ' km/h' : '–')}${k(t('gpx.maxSpeed'), st.vmax ? num(st.vmax, 1) + ' km/h' : '–')}${k(t('gpx.climb'), Math.round(st.up) + ' m')}${k(t('gpx.descent'), Math.round(st.down) + ' m')}</div>
      ${speedSvg(st)}
      ${rows ? `<h2>${t('gpx.timedRuns')}</h2><div class="runs">${rows}</div>` : ''}
      ${detRows ? `<h2>${t('gpx.detectedRuns')}</h2><div class="note">${t(tk.riderId ? 'gpx.detectedHelp' : 'gpx.detectedNoRider')}</div><div class="runs">${detRows}</div>` : ''}
      <div class="tools">${timed(tk.pts) || tk.pts.length > 1 ? `<button class="ghost" data-act="placestart" data-id="${esc(tk.id)}">${t('place.button')}</button>` : ''}<button class="ghost" data-act="trkdel" data-id="${esc(tk.id)}">${t('gpx.remove')}</button></div></div></details>`;
  }).join('');
  const pointsList = C ? `<h2>${t('gpx.coursePoints')}</h2><ul class="list">${C.gates.map(g => `<li class="line gate"><i class="dot ${g.key === 'start' ? 'go' : g.key === 'finish' ? 'stop' : 'split'}"></i><span class="grow">${esc(gateLabel(g.key))}<small>${g.lat.toFixed(5)}, ${g.lon.toFixed(5)}</small></span><button class="navbtn" data-act="nav" data-id="${g.key}">${t('gpx.navigate')}</button></li>`).join('')}</ul>` : '';
  const activity = `<h2>${t('course.activity')}</h2>${placeBar()}<div id="map-slot" class="mapslot ${ui.mapBig ? 'big' : ''}">${mapSvg(tracks, C, C ? courseSegment(s.id, C) : null)}</div><div class="tools maptools"><button class="ghost" data-act="mapbig">${t(ui.mapBig ? 'gpx.mapSmall' : 'gpx.mapBig')}</button></div>`;
  return `${C ? head + pointsList + activity : activity + head}<h2>${t('gpx.tracks', { n: tracks.length })}</h2><ul class="list"><li>${cards}</li></ul><div class="tools">${importBtn('ghost')}</div>`;
}

/* Interactive map: Leaflet with map tiles. The map object is kept between renders and moved into
   the new #map-slot each time, so zoom and position survive. Without network the drawn map above stays. */
// Leaflet's global is read as self.L: inside this file, L is the local storage helper.
/** @type {any} */
const LF = new Proxy({}, { get: (_, k) => self.L[k] });
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
let leafletP = null;
const LM = {};   // one Leaflet map per slot: map-slot (whole activity), course-slot (timed course)
function loadLeaflet() {
  if (self.L && self.L.map) return Promise.resolve(true);
  if (!leafletP) { const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.css'; document.head.appendChild(css);
    leafletP = loadScript(LEAFLET + 'leaflet.js').then(() => !!(self.L && self.L.map)); leafletP.then(ok => { if (!ok) leafletP = null; }); }
  return leafletP;
}
function placeMap(s) {
  const ids = ['course-slot', 'map-slot'].filter(id => $(id)); if (!ids.length) return;
  const attach = () => ids.forEach(id => {
    const slot = $(id); if (!slot || !self.L || !self.L.map) return;
    const m = LM[id] = LM[id] || {};
    if (!m.box) { m.box = document.createElement('div'); m.box.className = 'lmap'; }
    slot.innerHTML = ''; slot.appendChild(m.box); slot.classList.add('live');
    if (!m.map) {
      m.map = LF.map(m.box, { zoomControl: true });
      LF.tileLayer(MAP.tiles, { maxZoom: MAP.maxZoom, attribution: MAP.attribution }).addTo(m.map);
      m.group = LF.layerGroup().addTo(m.map);
      if (id === 'map-slot') m.map.on('click', e => { if (ui.place) placeAt(e.latlng); });
    }
    m.map.invalidateSize();
    const tracks = tracksOf(s.id), C = course(s.id), seg = C ? courseSegment(s.id, C) : null, only = id === 'course-slot';
    const sig = [JSON.stringify(ui.place || ''), s.id, LANG, ui.mapBig, tracks.map(tk => tk.id + (tk.riderId || '') + tk.pts.length).join(','), C ? C.gates.map(g => g.key + g.lat.toFixed(6) + g.lon.toFixed(6)).join(',') : '', seg ? seg.pts.length : 0].join('|');
    if (sig !== m.sig) { m.sig = sig; drawMap(m, only ? [] : tracks, C, seg, only); }
  });
  if (self.L && self.L.map) attach(); else loadLeaflet().then(ok => { if (ok && ui.view === 'session' && ui.tab === 'gpx') attach(); });
}
// only = true: the timed course alone, zoomed on it; otherwise every track, with the course drawn thicker
function drawMap(m, tracks, C, seg, only) {
  m.group.clearLayers();
  const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue('--' + n).trim() || '#4A90E2', all = [];
  tracks.forEach(tk => { const ref = C && C.refs.includes(tk.riderId), ll = tk.pts.map(p => [p[0], p[1]]); all.push(...ll);
    LF.polyline(ll, { color: ref ? col('accent') : col('muted'), weight: ref ? 4 : 3, opacity: ref ? .8 : .7 }).bindTooltip(esc(tk.name + (tk.riderId ? ' · ' + rname(tk.riderId) : ''))).addTo(m.group); });
  if (seg) { const ll = seg.pts.map(p => [p[0], p[1]]); if (only) all.push(...ll); LF.polyline(ll, { color: col('accent'), weight: only ? 6 : 7, opacity: .95 }).bindTooltip(esc(t('course.title'))).addTo(m.group); }
  if (C) C.gates.forEach(g => { all.push([g.lat, g.lon]);
    LF.circleMarker([g.lat, g.lon], { radius: 11, color: '#fff', weight: 3, fillColor: col(g.key === 'start' ? 'go' : g.key === 'finish' ? 'stop' : 'split'), fillOpacity: 1 })
      .bindTooltip(esc(gateShort(g.key)), { permanent: true, direction: 'top', offset: [0, -12], className: 'gtip' })
      .on('click', () => { if (ui.place) return; ui.nav = g.key; ui.sheet = 'nav'; render(); }).addTo(m.group); });
  const p = ui.place, ptk = p && !only && tracksOf(ui.sid).find(x => x.id === p.track);
  if (ptk) [['start', p.start], ['finish', p.finish], ...p.splits.map((i, k) => ['split' + (k + 1), i])].forEach(([key, i]) => { if (i == null) return;
    LF.circleMarker([ptk.pts[i][0], ptk.pts[i][1]], { radius: 12, color: '#fff', weight: 3, fillColor: col(key === 'start' ? 'go' : key === 'finish' ? 'stop' : 'split'), fillOpacity: 1, bubblingMouseEvents: false })
      .bindTooltip(esc(gateShort(key)), { permanent: true, direction: 'top', offset: [0, -12], className: 'gtip' }).addTo(m.group); });
  if (all.length) m.map.fitBounds(LF.latLngBounds(all), { padding: [38, 38], maxZoom: 18 });
}
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Links that open a point in a navigation app. Each app opens if installed, otherwise its web page.
function navLinks(g) {
  const ll = g.lat.toFixed(6) + ',' + g.lon.toFixed(6), label = encodeURIComponent(gateLabel(g.key) + ((cur() || {}).name ? ' · ' + cur().name : ''));
  const L2 = [
    ['google', 'https://www.google.com/maps/dir/?api=1&destination=' + ll],
    ['apple', 'https://maps.apple.com/?daddr=' + ll + '&q=' + label],
    ['waze', 'https://waze.com/ul?ll=' + ll + '&navigate=yes'],
    ['osm', 'https://www.openstreetmap.org/?mlat=' + g.lat.toFixed(6) + '&mlon=' + g.lon.toFixed(6) + '#map=17/' + g.lat.toFixed(6) + '/' + g.lon.toFixed(6)]
  ];
  if (isIOS()) L2.unshift(L2.splice(1, 1)[0]); else L2.push(['other', 'geo:' + ll + '?q=' + ll + '(' + label + ')']);
  return L2;
}
