/* Chrono app, trial.js: Trial: zones, judging a passage, trial results, and the trial analysis (tab and PDF pages).
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- Trial: zones with gates worth points, penalties and a time limit ---------- */
// Zones are set per session in the Setup tab (sessions.trial). A finished passage is one 'trial' row in the
// event log, with its details in `data`; a correction adds a new row whose target is the row it replaces.
// A passage in progress (timer, gates, penalties) lives on the judging phone only, until "Finish".
const GATE_PTS = [3, 5, 10], DEF_GATES = [3, 3, 5, 5, 10, 5], DEF_PEN = 5, DEF_TIME = 120000;
/** @param {Session} s @returns {Zone[]} */
const zonesOf = s => (s && s.trial && s.trial.zones) || [];
const gateCls = p => p >= 10 ? 'g10' : p >= 5 ? 'g5' : 'g3';
const mmss = ms => { const v = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };
const tpts = CORE.tpts;
let noTrialCol = false, noDataCol = false;   // database not updated for trial yet (supabase/update-1.9.sql)

function saveTrial(s) {
  save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { trial: s.trial } });
  if (noTrialCol) toast(t('trial.needDb'));
}
// Finished passages of a session, corrections applied
// Ranking: all passages count. Most points, then fewest penalties, then the fastest (core.js).
/** @param {string} sid */
const trialsOf = sid => CORE.trialsOf(db.events[sid] || []);
/** @param {string} sid @param {string[]} ids */
const trialRank = (sid, ids) => CORE.trialRank(db.events[sid] || [], ids);

// Passages in progress on this phone: db.live[sid][riderId]
const liveOf = (sid, r) => (db.live[sid] || {})[r];
const elapsed = l => l.acc + (l.st === 'run' ? now() - l.from : 0);
function setLive(sid, r, l) { const m = db.live[sid] = db.live[sid] || {}; if (l) m[r] = l; else delete m[r]; save('live'); }
function newLive(s, zid) {
  const z = zonesOf(s).find(x => x.id === zid) || zonesOf(s)[0];
  return { st: 'ready', z: { id: z.id, name: z.name, gates: [...z.gates], pen: z.pen, time: z.time }, gates: z.gates.map(() => 0), pen: 0, acc: 0, from: null };
}
// Time over (or maximum penalties): stops the timer, only "Finish" remains
function overLive(l, why) { if (l.st === 'run') l.acc = elapsed(l); l.before = l.acc; l.acc = l.z.time; l.st = 'over'; l.why = why; l.from = null; }
function trialTick() {
  const s = cur(); if (!s || ui.view !== 'session') return;
  let changed = false;
  Object.entries(db.live[s.id] || {}).forEach(([r, l]) => { if (l.st === 'run' && elapsed(l) >= l.z.time) { overLive(l, 'time'); changed = true; buzz(); } });
  if (changed) { save('live'); render(); return; }
  document.querySelectorAll('[data-tleft]').forEach((/** @type {HTMLElement} */ el) => { const l = liveOf(s.id, el.dataset.tleft); if (l) el.textContent = mmss(l.z.time - elapsed(l)); });
}

function gatesHtml(gates, done, act, rid, off) {
  return `<div class="gates">${gates.map((p, i) => `<button class="gate ${gateCls(p)}" aria-pressed="${!!done[i]}" data-act="${act}" data-id="${rid}" data-i="${i}" ${off ? 'disabled' : ''} aria-label="${esc(t('trial.gateAria', { i: i + 1, pts: p }))}"><b>${t('trial.gateShort', { i: i + 1 })}</b><span>${p}</span></button>`).join('')}</div>`;
}
function penHtml(pen, max, act, rid, off) {
  return `<div class="pen"><button class="act x" data-act="${act}" data-id="${rid}" data-d="-1" ${off || !pen ? 'disabled' : ''} aria-label="${t('trial.penLess')}">−</button>
    <div><small>${t('trial.penalties')}</small><b class="${pen >= max ? 'max' : ''}">${pen}/${max}</b></div>
    <button class="act x" data-act="${act}" data-id="${rid}" data-d="1" ${off || pen >= max ? 'disabled' : ''} aria-label="${t('trial.penMore')}">+</button></div>`;
}
// The Trial post: riders pass one at a time, so each row opens up for the passage
function trialView(s) {
  const zones = zonesOf(s);
  if (!zones.length) return `<div class="hint">${t('trial.noZones')}<div class="tools"><button class="ghost" data-act="tab" data-id="setup">${t('trial.goSetup')}</button></div></div>`;
  if (locked(s)) return `<div class="hint lock">${t('lock.banner', { date: fDate(s.date) })} ${t(isAdmin() ? 'lock.adminHint' : 'lock.coachHint')}</div><div class="tools"><button class="ghost" data-act="tab" data-id="results">${t('tab.results')}</button></div>`;
  const P = trialsOf(s.id), warn = noDataCol || noTrialCol ? `<div class="hint lock on">${t('trial.needDb')}</div>` : '';
  const row = r => {
    const l = liveOf(s.id, r), mine = P.filter(x => x.riderId === r);
    const sum = mine.length ? t('trial.summary', { runs: nRuns(mine.length), pts: mine.reduce((a, x) => a + x.pts, 0), pen: mine.reduce((a, x) => a + x.pen, 0) }) : t('chrono.notStarted');
    if (!l || l.st === 'pause') {
      const sub = l ? t('trial.paused', { zone: esc(l.z.name), left: mmss(l.z.time - l.acc) }) : sum;
      return `<li class="row ${l ? 'run' : ''}"><span class="pos">${l ? '⏸' : mine.length || '–'}</span><div class="who"><b>${esc(rname(r))}</b><small>${sub}</small></div><span></span>
        <button class="act ${l ? 'lap' : 'go'}" data-act="${l ? 'tresume' : 'topen'}" data-id="${r}">${t(l ? 'trial.resume' : 'trial.passage')}</button></li>`;
    }
    const ready = l.st === 'ready', done = l.gates.filter(Boolean).length, pts = l.z.gates.reduce((a, p, i) => a + (l.gates[i] ? p : 0), 0);
    const zone = ready && zones.length > 1 ? `<div class="chips">${zones.map(z => `<button class="chip ${z.id === l.z.id ? 'on' : ''}" data-act="tzone" data-id="${r}" data-z="${z.id}">${esc(z.name)}</button>`).join('')}</div>` : `<div class="tzone">${esc(l.z.name)}</div>`;
    const clock = l.st === 'over' ? `<div class="tclock over"><b>${mmss(l.z.time - l.acc)}</b><small>${t(l.why === 'pen' ? 'trial.overPen' : 'trial.overTime')}</small></div>`
      : `<div class="tclock ${l.st === 'run' ? 'on' : ''}"><b data-tleft="${r}">${mmss(l.z.time - elapsed(l))}</b><small>${t('trial.left')}</small></div>`;
    const btns = ready ? `<button class="act go" data-act="tgo" data-id="${r}">${t('btn.start')}</button><button class="ghost" data-act="tcancel" data-id="${r}">${t('common.cancel')}</button>`
      : l.st === 'run' ? `<button class="act stop" data-act="tstop" data-id="${r}">${t('btn.stop')}</button>`
      : l.st === 'stop' ? `<button class="act go" data-act="tgo" data-id="${r}">${t('trial.resume')}</button><button class="act lap" data-act="tpause" data-id="${r}">${t('trial.pause')}</button><button class="act stop" data-act="tfin" data-id="${r}">${t('btn.finish')}</button>`
      : `<button class="act stop" data-act="tfin" data-id="${r}">${t('btn.finish')}</button>`;
    return `<li class="tcard"><div class="thead"><div class="who"><b>${esc(rname(r))}</b><small>${mine.length ? sum : ''}</small></div>${clock}</div>${zone}
      ${gatesHtml(l.z.gates, l.gates, 'tgate', r, ready)}
      <div class="tsum"><span>${t('trial.gatesDone', { n: done, of: l.z.gates.length })}</span><b>${t('trial.ptsTotal', { pts })}</b></div>
      ${penHtml(l.pen, l.z.pen, 'tpen', r, ready)}<div class="tbtns">${btns}</div></li>`;
  };
  return `${warn}<ul class="list">${s.rider_ids.map(row).join('') || noRiders()}</ul>
`;
}

// Setup tab: the trial zones of the session
function setupView(s) {
  const zones = zonesOf(s), off = !canChange(s);
  const warn = noTrialCol ? `<div class="hint lock on">${t('trial.needDb')}</div>` : '';
  const zone = (z, k) => `<div class="zcard"><div class="zhead"><input class="zname" data-z="${z.id}" data-f="name" value="${esc(z.name)}" aria-label="${t('trial.zoneName')}" ${off ? 'disabled' : ''}>
      <button class="ghost danger" data-act="zdel" data-z="${z.id}" ${off ? 'disabled' : ''}>${t(ui.zdel === z.id ? 'trial.zoneDelConfirm' : 'results.delete')}</button></div>
    <div class="note">${t('trial.gatesHelp')}</div>
    <div class="gates">${z.gates.map((p, i) => `<button class="gate ${gateCls(p)} on" data-act="zgate" data-z="${z.id}" data-i="${i}" ${off ? 'disabled' : ''} aria-label="${esc(t('trial.gateAria', { i: i + 1, pts: p }))}"><b>${t('trial.gateShort', { i: i + 1 })}</b><span>${p}</span></button>`).join('')}</div>
    <div class="tools"><button class="ghost" data-act="zgadd" data-z="${z.id}" ${off ? 'disabled' : ''}>${t('trial.gateAdd')}</button><button class="ghost" data-act="zgrm" data-z="${z.id}" ${off || z.gates.length < 2 ? 'disabled' : ''}>${t('trial.gateRemove')}</button></div>
    <div class="zrow"><label class="field">${t('trial.maxPen')}<input type="number" min="1" max="99" inputmode="numeric" data-z="${z.id}" data-f="pen" value="${z.pen}" ${off ? 'disabled' : ''}></label>
    <label class="field">${t('trial.time')}<input inputmode="decimal" data-z="${z.id}" data-f="time" value="${mmss(z.time)}" placeholder="2:00" ${off ? 'disabled' : ''}></label></div>
    <div class="note">${t('trial.zoneTotal', { gates: z.gates.length, pts: z.gates.reduce((a, b) => a + b, 0) })}</div></div>`;
  return `<h2>${t('setup.session')}</h2><div class="tools"><button class="ghost" data-act="people">${t('chrono.peopleBtn')}</button><button class="ghost" data-act="dup">${t('dup.button')}</button><button class="ghost" data-act="archive">${t(s.archived ? 'chrono.unarchive' : 'chrono.archive')}</button>${isAdmin() ? `<button class="ghost danger" data-act="delsession">${t(ui.confirmDel ? 'sheet.confirmDelete' : 'sheet.deleteSession')}</button>` : ''}</div>
    ${isAdmin() ? `<h2>${t('seal.title')}</h2><div class="note">${t('seal.help')}</div>${noLiveCol ? `<div class="hint lock on">${t('live.needDb')}</div>` : `<div class="tools"><button class="${sealed(s) ? 'primary' : 'ghost'}" data-act="seal">${t(sealed(s) ? 'seal.unlock' : 'seal.lock')}</button></div>`}` : ''}
    ${kindOf(s) && kindOf(s) !== 'trial' && !zones.length ? '' : `<h2>${t('trial.title')}</h2><div class="note">${t('trial.setupHelp')}</div>${warn}${zones.map(zone).join('')}
    <div class="tools"><button class="ghost" data-act="zadd" ${off ? 'disabled' : ''}>${t('trial.zoneAdd')}</button></div>`}`;
}
function trialChange(el) {
  const s = cur(), z = zonesOf(s).find(x => x.id === el.dataset.z); if (!z || !guard()) return;
  const f = el.dataset.f, v = el.value.trim();
  if (f === 'name') { if (!v) return; z.name = v; }
  if (f === 'pen') { const n = parseInt(v, 10); if (!(n >= 1)) { toast(t('trial.badPen')); return; } z.pen = Math.min(99, n); }
  if (f === 'time') { const ms = parseTime(v); if (!ms) { toast(t('trial.badTime')); return; } z.time = ms; }
  saveTrial(s); render();
}

// Results: trial ranking with each passage, editable like timed runs
function trialResults(s) {
  const ids = [...new Set([...s.rider_ids, ...trialsOf(s.id).map(x => x.riderId)])].filter(inCat), rows = trialRank(s.id, ids);
  if (!rows.length) return '';
  const ed = canChange(s);
  return `<h2>${t('trial.title')}</h2><ul class="list">${rows.map((x, i) => {
    const zs = [...new Set(x.ps.map(p => p.z))], byZone = zs.length > 1 ? zs.map(z => { const q = x.ps.filter(p => p.z === z);
      return `<div class="zsum"><span>${esc(q[q.length - 1].zn)}</span><em>${t('trial.line', { pts: q.reduce((a, p) => a + p.pts, 0), pen: q.reduce((a, p) => a + p.pen, 0), time: mmss(q.reduce((a, p) => a + p.ms, 0)) })}</em></div>`; }).join('') : '';
    return `<li><details class="res" data-k="trial-${x.r}"><summary><span class="pos">${i + 1}</span><div class="who"><b>${esc(rname(x.r))}</b><small>${[nRuns(x.n), rcat(x.r) ? esc(rcat(x.r)) : '', t('results.details')].filter(Boolean).join(' · ')}</small></div>
      <div class="stats"><span>${t('trial.pts')}</span><span>${t('trial.penShort')}</span><span>${t('trial.timeShort')}</span><b class="best">${x.pts}</b><b>${x.pen}</b><b>${mmss(x.ms)}</b></div></summary>
      <div class="runs">${byZone}${x.ps.map((p, k) => `<div class="tpass"><div class="tp-head"><span>${k + 1}.</span><b>${t('trial.ptsTotal', { pts: p.pts })}</b><em>${esc(p.zn)}</em>${ed ? `<button class="mod" data-act="tedit" data-id="${p.id}">${t('lock.modify')}</button><button data-act="tdel" data-id="${p.id}">${t('results.delete')}</button>` : ''}</div>
      <div class="mgates">${p.g.map(([pts, ok], i) => `<i class="gate ${gateCls(pts)} ${ok ? 'on' : ''}" title="${esc(t('trial.gateAria', { i: i + 1, pts }))}">${pts}</i>`).join('')}</div>
      <div class="tp-meta"><span>${t('trial.gatesDone', { n: p.g.filter(g => g[1]).length, of: p.g.length })}</span><span>${t('trial.penN', { n: p.pen })}</span><span>${t('trial.timeN', { time: mmss(p.ms) })}</span>${p.over ? `<span class="over">${t(p.over === 'pen' ? 'trial.overPen' : 'trial.overTime')}</span>` : ''}</div></div>`).join('')}</div></details></li>`; }).join('')}</ul>
    <div class="note">${t('trial.rankNote')}</div>`;
}
function trialEditSheet() {
  const d = ui.tedit; if (!d) return '';
  return `<div class="veil"><form class="sheet" data-form="tedit"><h3>${t('trial.editTitle', { name: esc(rname(d.riderId)), zone: esc(d.zn) })}</h3>
    ${gatesHtml(d.g.map(g => g[0]), d.g.map(g => g[1]), 'tegate', 'x', false)}
    <div class="tsum"><span>${t('trial.gatesDone', { n: d.g.filter(g => g[1]).length, of: d.g.length })}</span><b>${t('trial.ptsTotal', { pts: tpts(d) })}</b></div>
    ${penHtml(d.pen, d.max, 'tepen', 'x', false)}
    <div class="field">${t('lock.time')}<input id="te-time" inputmode="decimal" autocomplete="off" value="${mmss(d.ms)}" placeholder="1:23"></div>
    <button class="primary" type="submit">${t('common.save')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`;
}
const TA = {
  zadd() { const s = cur(); if (!guard()) return; s.trial = s.trial || { zones: [] }; s.trial.zones = s.trial.zones || [];
    s.trial.zones.push({ id: uuid().slice(0, 8), name: t('trial.zoneN', { n: s.trial.zones.length + 1 }), gates: [...DEF_GATES], pen: DEF_PEN, time: DEF_TIME }); saveTrial(s); },
  zdel(d) { const s = cur(); if (!guard()) return; if (ui.zdel !== d.z) { ui.zdel = d.z; return; } ui.zdel = null; s.trial.zones = zonesOf(s).filter(z => z.id !== d.z); saveTrial(s); },
  zgate(d) { const s = cur(), z = zonesOf(s).find(x => x.id === d.z); if (!z || !guard()) return; const i = +d.i; z.gates[i] = GATE_PTS[(GATE_PTS.indexOf(z.gates[i]) + 1) % GATE_PTS.length]; saveTrial(s); },
  zgadd(d) { const s = cur(), z = zonesOf(s).find(x => x.id === d.z); if (!z || !guard()) return; z.gates.push(3); saveTrial(s); },
  zgrm(d) { const s = cur(), z = zonesOf(s).find(x => x.id === d.z); if (!z || !guard() || z.gates.length < 2) return; z.gates.pop(); saveTrial(s); },
  topen(d) { if (!guard()) return; const s = cur(); setLive(s.id, d.id, newLive(s, ui.tzone)); },
  tresume(d) { const l = liveOf(ui.sid, d.id); if (!l) return; l.st = 'stop'; save('live'); },
  tzone(d) { const l = liveOf(ui.sid, d.id); if (!l || l.st !== 'ready') return; ui.tzone = d.z; L.set('tzone', d.z); setLive(ui.sid, d.id, newLive(cur(), d.z)); },
  tcancel(d) { setLive(ui.sid, d.id, null); },
  tgo(d) { if (!guard()) return; const l = liveOf(ui.sid, d.id); if (!l || (l.st !== 'ready' && l.st !== 'stop')) return; if (l.st === 'ready') { ui.tzone = l.z.id; L.set('tzone', l.z.id); } l.st = 'run'; l.from = now(); save('live'); buzz(); },
  tstop(d) { const l = liveOf(ui.sid, d.id); if (!l || l.st !== 'run') return; l.acc = Math.min(elapsed(l), l.z.time); l.st = 'stop'; l.from = null; save('live'); buzz(); },
  tpause(d) { const l = liveOf(ui.sid, d.id); if (!l || l.st !== 'stop') return; l.st = 'pause'; save('live'); },
  tgate(d) { const l = liveOf(ui.sid, d.id); if (!l || l.st === 'ready' || l.st === 'pause') return; l.gates[+d.i] = l.gates[+d.i] ? 0 : 1; save('live'); buzz(); },
  tpen(d) { const l = liveOf(ui.sid, d.id); if (!l || l.st === 'ready' || l.st === 'pause') return;
    l.pen = Math.max(0, Math.min(l.z.pen, l.pen + +d.d));
    if (l.pen >= l.z.pen && l.st !== 'over') { overLive(l, 'pen'); buzz(); }
    else if (l.pen < l.z.pen && l.st === 'over' && l.why === 'pen') { l.acc = l.before; l.st = 'stop'; l.why = null; }   // the last penalty was a mistake
    save('live'); },
  tfin(d) { if (!guard()) return; const l = liveOf(ui.sid, d.id); if (!l || (l.st !== 'stop' && l.st !== 'over')) return;
    const data = { z: l.z.id, zn: l.z.name, g: l.z.gates.map((p, i) => [p, l.gates[i] ? 1 : 0]), pen: l.pen, max: l.z.pen, lim: l.z.time, ms: Math.min(l.acc, l.z.time), over: l.st === 'over' ? l.why : null };
    const e = emit('trial', d.id, now(), null, data); setLive(ui.sid, d.id, null); ui.undo = [e];
    toast(t('trial.saved', { name: rname(d.id), pts: tpts(data) }), undoBtn()); },
  tedit(d) { if (!guard()) return; const p = trialsOf(ui.sid).find(x => x.id === d.id); if (!p) return; ui.tedit = JSON.parse(JSON.stringify(p)); ui.sheet = 'tedit'; },
  tegate(d) { const x = ui.tedit; if (x) x.g[+d.i][1] = x.g[+d.i][1] ? 0 : 1; },
  tepen(d) { const x = ui.tedit; if (x) x.pen = Math.max(0, Math.min(x.max, x.pen + +d.d)); },
  tdel(d) { if (!guard()) return; const p = trialsOf(ui.sid).find(x => x.id === d.id); if (!p) return;
    const chain = (db.events[ui.sid] || []).filter(e => e.type === 'trial' && (e.id === p.orig || (e.data && e.data.o === p.orig)));
    chain.forEach(e => emit('void', e.rider_id, now(), e.id)); toast(t('trial.deleted')); }
};
function trialEditSave() {
  const x = ui.tedit; if (!x || !guard()) return; const ms = parseTime($('te-time').value); if (!ms) { toast(t('trial.badTime')); return; }
  const data = { z: x.z, zn: x.zn, g: x.g, pen: x.pen, max: x.max, lim: x.lim, ms: Math.min(ms, x.lim || ms), over: x.pen >= x.max ? 'pen' : ms >= (x.lim || Infinity) ? 'time' : null, o: x.orig };
  if (data.over === 'pen') data.ms = x.lim || ms;
  emit('trial', x.riderId, now(), x.id, data); ui.tedit = null; ui.sheet = null; render(); toast(t('trial.corrected'));
}

/* ---------- Trial analysis: what the gates, penalties and times tell (Analysis tab and PDF) ---------- */
const GATE_HEX = { g3: '#2E9B4F', g5: '#2F74D0', g10: '#D43A2F' };
function trialStats(s) {
  const P = trialsOf(s.id).filter(p => inCat(p.riderId));
  if (!P.length) return null;
  // Zones in the order of their first passage; gates from the passages themselves (the setup may have changed since)
  const zones = [];
  P.forEach(p => { let z = zones.find(x => x.id === p.z); if (!z) zones.push(z = { id: p.z, name: p.zn, gates: [] }); z.name = p.zn;
    p.g.forEach(([pts, ok], i) => { const g = z.gates[i] = z.gates[i] || { pts, n: 0, ok: 0 }; g.pts = pts; g.n++; g.ok += ok ? 1 : 0; }); });
  const riders = [...new Set(P.map(p => p.riderId))];
  const per = riders.map(r => {
    const ps = P.filter(p => p.riderId === r), poss = ps.reduce((a, p) => a + p.g.reduce((b, g) => b + g[0], 0), 0), pts = ps.reduce((a, p) => a + p.pts, 0);
    const tl = ps.filter(p => p.lim), tPct = tl.length ? tl.reduce((a, p) => a + p.ms / p.lim, 0) / tl.length : null;
    const cells = {}; ps.forEach(p => p.g.forEach(([, ok], i) => { const c = cells[p.z + ':' + i] = cells[p.z + ':' + i] || { n: 0, ok: 0 }; c.n++; c.ok += ok ? 1 : 0; }));
    return { r, ps, n: ps.length, pts, poss, pPct: poss ? pts / poss : 0, tPct, pen: ps.reduce((a, p) => a + p.pen, 0), prog: ps.map(p => { const m = p.g.reduce((b, g) => b + g[0], 0); return m ? p.pts / m : 0; }), cells };
  }).sort((a, b) => b.pPct - a.pPct || (a.tPct ?? 9) - (b.tPct ?? 9));
  return { P, zones, per };
}
const pct = v => Math.round(v * 100) + ' %';
const shortName = n => { const w = String(n).split(' '); return w.length > 1 ? w[0] + ' ' + w[1][0] : n; };

function trialAnalysis(s) {
  const T = trialStats(s); if (!T) return '';
  const { P, zones, per } = T, tile = (l, v, sub) => `<div class="kpi"><span>${l}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const allPoss = per.reduce((a, x) => a + x.poss, 0), allPts = per.reduce((a, x) => a + x.pts, 0);
  let h = `<h2>${t('trial.title')}</h2><div class="kpis k4">${tile(t('analysis.runs'), P.length, nRiders(per.length))}${tile(t('tan.pointsPct'), pct(allPts / (allPoss || 1)), t('tan.pointsPctSub'))}
    ${tile(t('tan.penAvg'), num(P.reduce((a, p) => a + p.pen, 0) / P.length, 1), t('tan.perPassage'))}${tile(t('tan.stopped'), P.filter(p => p.over).length, t('tan.stoppedSub'))}</div>`;

  // 1. Success rate of each gate, zone by zone
  h += `<h2>${t('tan.gates')}</h2><div class="note">${t('tan.gatesHelp')}</div>`;
  zones.forEach(z => {
    const n = z.gates.length, W = 320, H = 150, L = 30, B = 34, bw = Math.min(34, (W - L - 8) / n * .62), step = (W - L - 8) / n, Y = v => 12 + (1 - v) * (H - B - 12);
    h += `<div class="plot"><div class="ptitle">${esc(z.name)}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('tan.gates') + ' ' + z.name)}">
      ${[0, .5, 1].map(v => `<line x1="${L}" y1="${Y(v)}" x2="${W - 4}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${v * 100}%</text>`).join('')}
      ${z.gates.map((g, i) => { const r = g.ok / g.n, cx = L + step * (i + .5), c = GATE_HEX[gateCls(g.pts)];
        return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(r).toFixed(1)}" width="${bw.toFixed(1)}" height="${(Y(0) - Y(r)).toFixed(1)}" rx="4" fill="${c}"><title>${esc(t('trial.gateAria', { i: i + 1, pts: g.pts }))} : ${g.ok}/${g.n}</title></rect>
        <text x="${cx}" y="${Y(r) - 4}" text-anchor="middle" class="rl">${Math.round(r * 100)}%</text><text x="${cx}" y="${H - 20}" text-anchor="middle" class="rl">${t('trial.gateShort', { i: i + 1 })}</text><text x="${cx}" y="${H - 7}" text-anchor="middle">${g.pts} pts</text>`; }).join('')}
    </svg></div>`;
  });

  // 4. Skill against speed: one dot per rider
  const sc = per.filter(x => x.tPct != null);
  if (sc.length) {
    const W = 320, H = 240, L = 34, B = 28, R = 10, T0 = 10, xs = sc.map(x => x.tPct), x0 = Math.max(0, Math.min(...xs) - .1), x1 = Math.min(1, Math.max(...xs) + .1) || 1;
    const X = v => L + (v - x0) / ((x1 - x0) || 1) * (W - L - R), Y = v => T0 + (1 - v) * (H - T0 - B), mx = med(xs), my = med(sc.map(x => x.pPct));
    h += `<h2>${t('tan.scatter')}</h2><div class="note">${t('tan.scatterHelp')}</div><div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('tan.scatter')}">
      ${[0, .5, 1].map(v => `<line x1="${L}" y1="${Y(v)}" x2="${W - R}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${v * 100}%</text>`).join('')}
      <line x1="${X(mx)}" y1="${T0}" x2="${X(mx)}" y2="${H - B}" stroke="var(--muted)" stroke-dasharray="3 3"/><line x1="${L}" y1="${Y(my)}" x2="${W - R}" y2="${Y(my)}" stroke="var(--muted)" stroke-dasharray="3 3"/>
      <text x="${L + 4}" y="${T0 + 10}" class="q">${t('tan.qBest')}</text><text x="${W - R - 4}" y="${T0 + 10}" text-anchor="end" class="q">${t('tan.qSlow')}</text>
      <text x="${L + 4}" y="${H - B - 5}" class="q">${t('tan.qRush')}</text><text x="${W - R - 4}" y="${H - B - 5}" text-anchor="end" class="q">${t('tan.qWork')}</text>
      <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${t('tan.xAxis')}</text>
      ${sc.map((x, i) => `<circle cx="${X(x.tPct).toFixed(1)}" cy="${Y(x.pPct).toFixed(1)}" r="5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"><title>${esc(rname(x.r))} : ${pct(x.pPct)} ${t('tan.ofPoints')}, ${pct(x.tPct)} ${t('tan.ofTime')}</title></circle>
        <text x="${(X(x.tPct) + 7).toFixed(1)}" y="${(Y(x.pPct) + (i % 2 ? 11 : -4)).toFixed(1)}" class="rl sm">${esc(shortName(rname(x.r)))}</text>`).join('')}
    </svg></div>`;
  }

  // 5. Riders × gates: how often each rider cleared each gate
  h += `<h2>${t('tan.matrix')}</h2><div class="note">${t('tan.matrixHelp')}</div><div class="scroll"><table class="atable hm"><thead>
    ${zones.length > 1 ? `<tr><th></th>${zones.map(z => `<th colspan="${z.gates.length}" class="zh">${esc(z.name)}</th>`).join('')}</tr>` : ''}
    <tr><th>${t('csv.name')}</th>${zones.map(z => z.gates.map((g, i) => `<th class="gh"><i class="dot ${gateCls(g.pts)}"></i>${t('trial.gateShort', { i: i + 1 })}</th>`).join('')).join('')}</tr></thead><tbody>
    ${per.map(x => `<tr><td>${esc(rname(x.r))}</td>${zones.map(z => z.gates.map((g, i) => { const c = x.cells[z.id + ':' + i]; if (!c) return '<td class="na">–</td>';
      const r = c.ok / c.n; return `<td class="hc" style="--a:${(0.12 + r * .88).toFixed(2)};--c:${GATE_HEX[gateCls(g.pts)]}"><span class="${r >= .5 ? 'lt' : ''}">${c.ok}/${c.n}</span></td>`; }).join('')).join('')}</tr>`).join('')}
    </tbody></table></div>`;

  // 6. Progress, passage after passage
  const multi = per.filter(x => x.n > 1);
  if (multi.length) h += `<h2>${t('tan.progress')}</h2><div class="note">${t('tan.progressHelp')}</div><div class="scroll"><table class="atable"><thead><tr><th>${t('csv.name')}</th><th>${t('analysis.trend')}</th><th>${t('analysis.firstToLast')}</th><th>${t('tan.penFirstLast')}</th></tr></thead><tbody>
    ${multi.map(x => { const v = x.prog, d = v[v.length - 1] - v[0], pe = x.ps[x.ps.length - 1].pen - x.ps[0].pen;
      return `<tr><td>${esc(rname(x.r))}</td><td>${sparkSvg(v.map(q => -q), v.indexOf(Math.max(...v)), 96, 28)}</td><td class="${d > 0 ? 'better' : d < 0 ? 'worse' : ''}">${d > 0 ? '▲ +' : d < 0 ? '▼ −' : ''}${Math.round(Math.abs(d) * 100)} pts %</td>
        <td class="${pe < 0 ? 'better' : pe > 0 ? 'worse' : ''}">${pe > 0 ? '+' : pe < 0 ? '−' : ''}${Math.abs(pe)}</td></tr>`; }).join('')}</tbody></table></div>`;
  return h;
}

// The same, drawn in the PDF. P: the PDF writer; ctx: { M, CW, y, room, heading, table, single, INK, MUTED, LINE, ACC }
function trialPdf(s, opt, c) {
  const T = trialStats(s); if (!T) return c.y;
  const { zones, per } = T, { P, M, CW, INK, MUTED, LINE, ACC } = c; let y = c.y;
  const rank = trialRank(s.id, per.map(x => x.r));
  y = c.heading(t('tan.ranking'), y);
  y = c.table([{ label: '#', w: 18, align: 'right', bold: true }, { label: t('csv.name'), bold: true }, { label: t('export.runsShort'), w: 50, align: 'right' }, { label: t('trial.pts'), w: 50, align: 'right', bold: true }, { label: t('trial.penalties'), w: 56, align: 'right' }, { label: t('tan.totalTime'), w: 56, align: 'right' }, { label: t('tan.pointsPct'), w: 64, align: 'right' }],
    rank.map((x, i) => [String(i + 1), rname(x.r), String(x.n), String(x.pts), String(x.pen), mmss(x.ms), pct(per.find(q => q.r === x.r).pPct)]), y, { highlight: i => i === 0 });
  if (!opt.analysis) return y;
  const half = (CW - 14) / 2;
  // 1. Gate success, zones two by two
  y = c.heading(t('tan.gates'), y, t('tan.gatesShort'));
  for (let k = 0; k < zones.length; k += 2) {
    const H = 92; y = c.room(H + 4, y);
    zones.slice(k, k + 2).forEach((z, j) => {
      const x = M + j * (half + 14), w = half, L = 22, B = 20, n = z.gates.length, step = (w - L - 4) / n, bw = Math.min(22, step * .62), Y = v => y + 14 + (1 - v) * (H - B - 14);
      P.text(x, y + 7, z.name, { size: 7.5, bold: true, color: INK, max: w });
      [0, .5, 1].forEach(v => { P.line(x + L, Y(v), x + w, Y(v), { color: LINE, lw: .35 }); P.text(x + L - 3, Y(v) + 2, (v * 100) + '%', { size: 5.5, color: MUTED, align: 'right' }); });
      z.gates.forEach((g, i) => { const r = g.ok / g.n, cx = x + L + step * (i + .5);
        if (r > 0) P.rect(cx - bw / 2, Y(r), bw, Y(0) - Y(r), { fill: GATE_HEX[gateCls(g.pts)] });
        P.text(cx, Y(r) - 2, Math.round(r * 100) + '%', { size: 6, bold: true, align: 'center' });
        P.text(cx, y + H - 9, t('trial.gateShort', { i: i + 1 }), { size: 6, bold: true, align: 'center' }); P.text(cx, y + H - 2, g.pts + ' pts', { size: 5.5, color: MUTED, align: 'center' }); });
    });
    y += H + 6;
  }
  // 4 and 6 side by side: skill against speed, progress
  const sc = per.filter(x => x.tPct != null), multi = per.filter(x => x.n > 1);
  const H = 150; y = c.room(H + 30, y);
  const y0 = y;
  if (sc.length) {
    const x = M, w = multi.length ? half : CW; y = c.heading(t('tan.scatter'), y, '', x, w);
    const L = 24, B = 16, T0 = 2, xs = sc.map(q => q.tPct), x0 = Math.max(0, Math.min(...xs) - .1), x1 = Math.min(1, Math.max(...xs) + .1) || 1;
    const X = v => x + L + (v - x0) / ((x1 - x0) || 1) * (w - L - 4), Y = v => y + T0 + (1 - v) * (H - T0 - B), mx = med(xs), my = med(sc.map(q => q.pPct));
    [0, .5, 1].forEach(v => { P.line(x + L, Y(v), x + w, Y(v), { color: LINE, lw: .35 }); P.text(x + L - 3, Y(v) + 2, (v * 100) + '%', { size: 5.5, color: MUTED, align: 'right' }); });
    P.line(X(mx), y + T0, X(mx), Y(0), { color: MUTED, lw: .5, dash: [2, 2] }); P.line(x + L, Y(my), x + w, Y(my), { color: MUTED, lw: .5, dash: [2, 2] });
    P.text(x + L + 3, y + T0 + 7, t('tan.qBest'), { size: 5.8, color: MUTED }); P.text(x + w - 2, y + T0 + 7, t('tan.qSlow'), { size: 5.8, color: MUTED, align: 'right' });
    P.text(x + L + 3, Y(0) - 3, t('tan.qRush'), { size: 5.8, color: MUTED }); P.text(x + w - 2, Y(0) - 3, t('tan.qWork'), { size: 5.8, color: MUTED, align: 'right' });
    sc.forEach((q, i) => { P.circle(X(q.tPct), Y(q.pPct), 3, { fill: ACC }); P.text(X(q.tPct) + 5, Y(q.pPct) + (i % 2 ? 8 : -3), shortName(rname(q.r)), { size: 5.8, color: INK }); });
    P.text(x + (L + w) / 2, y + H - 2, t('tan.xAxis'), { size: 6, color: MUTED, align: 'center' });
    y += H + 4;
  }
  const yL = y; y = y0;
  if (multi.length) {
    const x = sc.length ? M + half + 14 : M, w = sc.length ? half : CW;
    y = c.heading(t('tan.progress'), y, '', x, w);
    const rowH = Math.min(18, (H - 14) / multi.length), N = Math.max(...multi.map(q => q.n));
    P.text(x, y + 6, t('csv.name'), { size: 6, bold: true, color: MUTED }); P.text(x + w, y + 6, t('analysis.firstToLast'), { size: 6, bold: true, color: MUTED, align: 'right' }); y += 9;
    multi.forEach(q => {
      const v = q.prog, d = v[v.length - 1] - v[0], sx = x + w * .38, sw = w * .42, X = i => sx + (N > 1 ? i / (N - 1) : 0) * sw, Y = p => y + 2 + (1 - p) * (rowH - 5);
      P.text(x, y + rowH / 2 + 2, rname(q.r), { size: 6.8, max: w * .36 });
      P.poly(v.map((p, i) => [X(i), Y(p)]), { stroke: ACC, lw: 1 }); v.forEach((p, i) => P.circle(X(i), Y(p), 1.4, { fill: ACC }));
      P.text(x + w, y + rowH / 2 + 2, (d > 0 ? '+' : d < 0 ? '−' : '') + Math.round(Math.abs(d) * 100) + ' %', { size: 6.8, bold: true, color: d > 0 ? '#16794A' : d < 0 ? '#C33A2F' : INK, align: 'right' });
      y += rowH; P.line(x, y, x + w, y, { color: LINE, lw: .3 });
    });
    P.text(x, y + 7, t('tan.progressPdf'), { size: 5.8, color: MUTED, max: w }); y += 10;
  }
  y = Math.max(y, yL);
  // 5. Riders × gates
  const cols = zones.flatMap(z => z.gates.map((g, i) => ({ z, g, i }))), cw = Math.min(24, (CW - 100) / cols.length), RH = 12;
  y = c.heading(t('tan.matrix'), y, t('tan.matrixShort')); y = c.room(RH * 3, y);
  const head = () => { let x = M + 100; if (zones.length > 1) { zones.forEach(z => { P.text(x + z.gates.length * cw / 2, y + 6, z.name, { size: 6, bold: true, color: MUTED, align: 'center', max: z.gates.length * cw }); x += z.gates.length * cw; }); y += 8; x = M + 100; }
    cols.forEach(cl => { P.text(x + cw / 2, y + 5, t('trial.gateShort', { i: cl.i + 1 }), { size: 5.8, bold: true, color: MUTED, align: 'center' }); P.rect(x + 2, y + 7, cw - 4, 1.8, { fill: GATE_HEX[gateCls(cl.g.pts)] }); x += cw; }); y += 11; };
  head();
  per.forEach(q => {
    const ny = c.room(RH, y); if (ny !== y) { y = ny; head(); }
    P.text(M, y + 8.5, rname(q.r), { size: 7, max: 96 });
    let x = M + 100; cols.forEach(cl => { const cc = q.cells[cl.z.id + ':' + cl.i];
      if (cc) { const r = cc.ok / cc.n; P.rect(x + .6, y + .6, cw - 1.2, RH - 1.2, { fill: mix(GATE_HEX[gateCls(cl.g.pts)], .12 + r * .88) }); P.text(x + cw / 2, y + 8.3, cc.ok + '/' + cc.n, { size: 5.8, bold: true, color: r >= .5 ? '#FFFFFF' : INK, align: 'center' }); }
      else P.text(x + cw / 2, y + 8.3, '–', { size: 6, color: MUTED, align: 'center' });
      x += cw; });
    y += RH;
  });
  return y + 4;
}
// A colour faded towards white (PDF has no transparency here)
function mix(hex, a) { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(255 - (255 - v) * a)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); }
