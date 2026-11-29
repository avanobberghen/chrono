/* Chrono app, actions.js: What buttons (A), forms (F) and other page events do; riders and coaches .csv files.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- actions ---------- */
const A = {
  home() { ui.view = 'home'; ui.editSid = null; ui.place = null; ui.sheet = null; ui.multi = false; ui.sel = []; ui.sid = null; subscribeSession(null); if (wake) { try { wake.release(); } catch (e) {} wake = null; } },
  open(d) { ui.view = 'session'; ui.sid = d.id; ui.tab = 'chrono'; ui.multi = false; ui.sel = []; subscribeSession(d.id); pullEvents(d.id); keepAwake(); },
  admin() { ui.view = 'admin'; pullCoaches().then(() => render(true)); if (ui.adminTab === 'live') pullScreens().then(() => render(true)); },
  // Computer layout: profile menu and side menu
  prof() { ui.prof = !ui.prof; },
  // Theme of the screen being added (Screens page): no redraw, so that what was typed in the form stays
  // Colour of the title bands on a screen's card: no redraw, so that the other settings of the card stay as chosen
  scband(d) { const inp = $('sc-' + d.id + '-band'); if (!inp) return Promise.resolve(); inp.value = d.band || '';
    document.querySelectorAll(`[data-act="scband"][data-id="${d.id}"]`).forEach((/** @type {HTMLElement} */ b) => { const on = String(b.dataset.band === inp.value); b.setAttribute('aria-pressed', on); b.setAttribute('aria-checked', on); });
    return Promise.resolve(); },
  nstheme(d) { ui.nsTheme = d.id === 'light' ? 'light' : 'dark'; document.querySelectorAll('[data-act="nstheme"]').forEach((/** @type {HTMLElement} */ b) => { const on = String(b.dataset.id === ui.nsTheme); b.setAttribute('aria-pressed', on); b.setAttribute('aria-checked', on); }); return Promise.resolve(); },
  go(d) { if (d.id === 'home') { A.home(); return; } ui.view = 'admin'; ui.sid = null; subscribeSession(null); A.atab(d); if (d.id === 'youth' || d.id === 'coach') pullCoaches().then(() => render(true)); },
  atab(d) { ui.adminTab = d.id; ui.scrDel = null; ui.layDel = null; if (d.id !== 'layouts') ui.lay = null; if (d.id === 'live' || d.id === 'layouts') Promise.all([pullScreens(), pullLayouts()]).then(() => render(true)); },
  // Live: publish a session on a screen, update what it shows, or cut it (the screen then shows the club logo)
  scrlive(d) { const sc = db.screens.find(x => x.id === d.id); if (!sc) return; const f = screenForm(d.id), bad = screenProblem(f); if (!sc.live && bad) { toast(bad, null, 8000); return Promise.resolve(); }   // no redraw: the card keeps what was chosen
    if (!sc.live && !f.session_id && f.view !== 'message') { toast(t('live.pickSession')); return; }
    return saveScreen(d.id, sc.live ? { live: false } : { ...f, live: true }, t(sc.live ? 'live.cutDone' : 'live.published', { name: sc.name })); },
  scrsave(d) { const sc = db.screens.find(x => x.id === d.id); if (!sc) return; const bad = screenProblem(screenForm(d.id)); if (bad) { toast(bad, null, 8000); return Promise.resolve(); } return saveScreen(d.id, screenForm(d.id), t('live.updated', { name: sc.name })); },
  scrcopy(d) { const u = screenUrl(d.id); try { navigator.clipboard.writeText(u).then(() => toast(t('live.linkCopied')), () => toast(u, null, 10000)); } catch (e) { toast(u, null, 10000); } },
  scrdel(d) { if (ui.scrDel !== d.id) { ui.scrDel = d.id; return; } ui.scrDel = null;   // second tap: delete
    return sb.from('screens').delete().eq('id', d.id).then(async ({ error }) => { if (error) toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); await pullScreens(); render(); }); },
  // Competition lock (admins): the database then refuses every new tap in this session
  seal() { const s = cur(); if (!s || !isAdmin() || noLiveCol) return; s.locked = !sealed(s); save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { locked: s.locked } }); toast(t(s.locked ? 'seal.locked' : 'seal.unlocked')); },
  lmode(d) { ui.loginMode = d.id; },
  async logout() {
    if (db.outbox.length) { toast(t('toast.waitSync', { n: db.outbox.length })); return; }
    authed = false; db.me = null; save('me'); ui.view = 'login'; render(); if (sb) { try { await sb.auth.signOut(); } catch (e) {} }
  },
  sync() { setNet(navigator.onLine !== false); syncClock(); push().then(pull); toast(navigator.onLine === false ? t('toast.noNetworkKept') : t('toast.syncStarted')); },
  reload() { location.reload(); },
  async checkupdate() {
    if (!swReg) { toast(t('update.unavailable')); return; }
    updateFound = false; toast(t('update.checking'));
    try { await swReg.update(); } catch (e) { toast(t('auth.noNetwork')); return; }
    setTimeout(() => { if (!updateFound) toast(t('update.latest')); }, 2500);
  },
  new() { ui.sheet = 'new'; }, dup() { ui.sheet = 'dup'; }, close() { ui.sheet = null; ui.confirmDel = false; ui.tedit = null; }, people() { ui.sheet = 'people'; ui.confirmDel = false; },
  arch() { ui.showArch = !ui.showArch; },
  archive() { const s = cur(); s.archived = !s.archived; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { archived: s.archived } }); if (s.archived) { A.home(); toast(t('toast.archived')); } else toast(t('toast.unarchived')); },
  delsession() { if (!ui.confirmDel) { ui.confirmDel = true; return; } const id = ui.sid; db.sessions = db.sessions.filter(s => s.id !== id); delete db.events[id]; delete db.gpx[id]; delete db.pend[id]; save('sessions', 'events', 'gpx', 'pend'); queue({ k: 'del', t: 'sessions', id }); A.home(); toast(t('toast.sessionDeleted')); },
  tab(d) { ui.tab = d.id; ui.confirmDel = false; if (d.id !== 'chrono' && !db.gpx[ui.sid]) pullGpx(ui.sid); },
  poste(d) { ui.poste = d.id; L.set('poste', d.id); ui.multi = false; ui.sel = []; },
  multi() { ui.multi = !ui.multi; ui.sel = []; },
  pick(d) { const i = ui.sel.indexOf(d.id); if (i < 0) ui.sel.push(d.id); else ui.sel.splice(i, 1); },
  pickall() { ui.sel = cur().rider_ids.filter(r => !active(r)); },
  start(d) { if (!guard()) return; if (active(d.id)) return; const e = emit('start', d.id, tapTs()); ui.undo = [e]; buzz(); toast(t('toast.started', { name: rname(d.id) }), undoBtn()); },
  startsel() { if (!guard()) return; const ts = tapTs(), ids = ui.sel.filter(r => cur().rider_ids.includes(r) && !active(r)); if (!ids.length) return; ui.undo = ids.map(r => emit('start', r, ts)); ui.sel = []; ui.multi = false; buzz(); toast(t('toast.groupStarted', { riders: nRiders(ids.length) }), undoBtn()); },
  split(d) { if (!guard()) return; const ts = tapTs(), a = active(d.id), e = emit('split', d.id, ts); ui.undo = [e]; buzz(); toast(a ? t('toast.split', { i: a.splits.length + 1, name: rname(d.id), time: fmt(ts - a.start) }) : t('toast.splitEarly', { name: rname(d.id) }), undoBtn()); },
  stop(d) { if (!guard()) return;
    const ts = tapTs(), a = active(d.id); buzz();
    if (a && ui.poste === 'both') { (db.pend[ui.sid] = db.pend[ui.sid] || {})[d.id] = ts; save('pend'); return; }
    const e = emit('finish', d.id, ts); ui.undo = [e];
    // Finish post: the run is recorded at once; the message offers to turn it into a DNF (or to undo it)
    toast(a ? t('toast.finished', { name: rname(d.id), time: fmt(ts - a.start) }) : t('toast.finishEarly', { name: rname(d.id) }), a ? [undoBtn(), { act: 'stopdnf', id: e.id, label: t('btn.dnf'), cls: 'dnf' }] : undoBtn(), a ? 9000 : undefined);
  },
  lap(d) { if (!guard()) return; const p = db.pend[ui.sid] || {}, ts = p[d.id], a = active(d.id); delete p[d.id]; save('pend'); if (ts == null || !a) return; ui.undo = [emit('lap', d.id, ts)]; toast(t('toast.lap', { i: a.laps.length + 1, name: rname(d.id), time: fmt(ts - (a.laps[a.laps.length - 1] ?? a.start)) }), undoBtn()); },
  fin(d) { if (!guard()) return; const p = db.pend[ui.sid] || {}, ts = p[d.id], a = active(d.id); delete p[d.id]; save('pend'); if (ts == null || !a) return; ui.undo = [emit('finish', d.id, ts)]; toast(t('toast.finished', { name: rname(d.id), time: fmt(ts - a.start) }), undoBtn()); },
  dnf(d) { if (!guard()) return; const a = active(d.id); if (!a) return; const p = db.pend[ui.sid] || {}, ts = p[d.id] != null ? p[d.id] : tapTs(); delete p[d.id]; save('pend'); buzz();
    ui.undo = [emit('finish', d.id, ts, a.id)]; toast(t('toast.dnf', { name: rname(d.id) }), undoBtn()); },
  nostop(d) { const p = db.pend[ui.sid] || {}; delete p[d.id]; save('pend'); },
  undo() { (ui.undo || []).forEach(e => emit('void', e.rider_id, now(), e.id)); ui.undo = null; document.querySelectorAll('.toast').forEach(e => e.remove()); },
  delrun(d) { if (!guard()) return; const run = R.find(x => x.id === d.id); if (!run) return; const evs = (db.events[ui.sid] || []).filter(e => run.evs.includes(e.id)); evs.forEach(e => emit('void', e.rider_id, now(), e.id)); toast(t('toast.runDeleted')); },
  copy() {
    const s = cur(), ids = s.rider_ids.filter(r => times(r).length).sort((a, b) => best(a) - best(b));
    const txt = [[t('csv.rank'), t('csv.name'), t('csv.runs'), t('results.best'), t('results.avg'), t('results.max')].join(';'), ...ids.map((r, i) => { const ts = times(r); return [i + 1, rname(r), ts.length, fmt(Math.min(...ts)), fmt(ts.reduce((a, b) => a + b, 0) / ts.length), fmt(Math.max(...ts))].join(';'); })].join('\n');
    try { navigator.clipboard.writeText(txt).then(() => toast(t('toast.copied')), () => toast(t('toast.copyRefused'))); } catch (e) { toast(t('toast.copyRefused')); }
  },
  csv() {
    const s = cur(), dec = (1.5).toLocaleString(LOC).charAt(1), sec = v => (v / 1000).toFixed(2).replace('.', dec), count = {};
    const rows = [[t('csv.name'), t('csv.run'), t('csv.startTime'), t('csv.time'), t('csv.seconds'), t('csv.splits'), t('csv.laps')].join(';')];
    R.filter(x => x.end != null || x.dnf != null).sort((a, b) => a.start - b.start).forEach(x => { count[x.riderId] = (count[x.riderId] || 0) + 1; const dn = x.dnf != null;
      rows.push([rname(x.riderId), count[x.riderId], new Date(x.start).toLocaleTimeString(LOC), dn ? t('btn.dnf') : fmt(x.end - x.start), dn ? '' : sec(x.end - x.start), x.splits.map(v => sec(v - x.start)).join(' | '), x.laps.map((v, j) => sec(v - (x.laps[j - 1] ?? x.start))).join(' | ')].join(';')); });
    download('chrono-' + s.date + '-' + s.name.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) + '.csv', rows.join('\r\n'));
  },
  addrider(d) { const s = cur(); if (!s.rider_ids.includes(d.id)) setRiders(s, [...s.rider_ids, d.id]); },
  addcat(d) { const s = cur(), add = db.riders.filter(r => r.active !== false && r.category === d.id && !s.rider_ids.includes(r.id)).sort((a, b) => a.name.localeCompare(b.name, LOC)).map(r => r.id); setRiders(s, [...s.rider_ids, ...add]); },
  setcat(d) { ui.cat = d.id; },
  editres() { if (!isAdmin()) return; ui.editSid = ui.editSid === ui.sid ? null : ui.sid; },
  runedit(d) { if (!guard()) return; ui.runId = d.id; ui.sheet = 'runedit'; },
  runadd() { if (!guard()) return; ui.sheet = 'runadd'; },
  lapedit(d) { if (!guard()) return; ui.runId = d.id; ui.lapI = +d.i; ui.sheet = 'lapedit'; },
  stopdnf(d) { const x = R.find(q => q.evs.includes(d.id)); if (!x) return; ui.runId = x.id; A.runtodnf(); },
  rundnf(d) { ui.runId = d.id; A.runtodnf(); },
  runtodnf() { const x = R.find(q => q.id === ui.runId); if (!x || !guard()) return; const c = closing(x), ev = []; if (c) ev.push(emit('void', x.riderId, now(), c.id)); ev.push(emit('finish', x.riderId, x.end != null ? x.end : now(), x.id)); ui.undo = ev; ui.sheet = null; toast(t('toast.dnf', { name: rname(x.riderId) }), undoBtn()); },
  // Share must be called right after the tap: the PDF is already prepared (see prepareExport).
  pdfshare() { const p = ui.pdf; if (!p) return; const file = new File([p.bytes], p.name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: p.name }).catch(e => { if (e && e.name !== 'AbortError') saveBlob(p.name, file); });
    else saveBlob(p.name, file); },
  pdfdown() { const p = ui.pdf; if (p) saveBlob(p.name, new Blob([p.bytes], { type: 'application/pdf' })); },
  ridercsv() { exportRiders(); },
  editrider(d) { ui.edit = d.id; ui.sheet = 'rider'; },
  addgroup(d) { const s = cur(), add = db.riders.filter(r => r.active !== false && r.grp === d.id && !s.rider_ids.includes(r.id)).sort((a, b) => a.name.localeCompare(b.name, LOC)).map(r => r.id); setRiders(s, [...s.rider_ids, ...add]); },
  addnew() { const n = $('q').value.trim(); if (!n) return; const r = addRider(n, ''), s = cur(); setRiders(s, [...s.rider_ids, r.id]); },
  rmgroup(d) { removeRiders(r => r.grp === d.id); },
  rmcat(d) { removeRiders(r => r.category === d.id); },
  rmrider(d) { const s = cur(); setRiders(s, s.rider_ids.filter(r => r !== d.id)); if (db.pend[s.id]) { delete db.pend[s.id][d.id]; save('pend'); } },
  delyouth(d) { const r = db.riders.find(r => r.id === d.id); if (!r) return; r.active = false; save('riders'); queue({ k: 'upd', t: 'riders', id: r.id, patch: { active: false } }); toast(t('toast.riderRemoved', { name: r.name })); },
  async delcoach(d) { const { error } = await sb.from('allowed_users').delete().eq('email', d.id); if (error) toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); await pullCoaches(); render(); },
  nav(d) { ui.nav = d.id; ui.sheet = 'nav'; },
  mapbig() { ui.mapBig = !ui.mapBig; },
  copycoords() { const C = course(ui.sid), g = C && C.gates.find(x => x.key === ui.nav); if (!g) return; const v = g.lat.toFixed(6) + ', ' + g.lon.toFixed(6);
    try { navigator.clipboard.writeText(v).then(() => toast(t('nav.copied')), () => toast(v, null, 10000)); } catch (e) { toast(v, null, 10000); } },
  placestart(d) { ui.place = { track: d.id, step: 'start', start: null, finish: null, splits: [] }; ui.mapBig = false; loadLeaflet(); setTimeout(() => { const el = $('placebar'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60); },
  placesplit() { if (ui.place) ui.place.step = 'split'; },
  placecancel() { ui.place = null; },
  placesave() { const p = ui.place; if (!p || p.start == null || p.finish == null) return; const g = db.gpx[ui.sid]; g.manual = { track: p.track, start: p.start, finish: p.finish, splits: p.splits };
    ui.place = null; saveTracks(ui.sid, tracksOf(ui.sid)); toast(manualCourse(ui.sid) ? t('place.saved') : t('place.noLap')); },
  placeclear() { const g = db.gpx[ui.sid]; if (!g) return; delete g.manual; saveTracks(ui.sid, tracksOf(ui.sid)); },
  trkdel(d) { saveTracks(ui.sid, tracksOf(ui.sid).filter(tk => tk.id !== d.id)); },
  // Add a run found on a GPS track to the results, as if it had been timed by the coaches.
  gpsadd(d) { if (!guard()) return; const x = (ui.det || {})[d.id]; if (!x || !x.rider) return; const r = x.r, ev = [emit('start', x.rider, r.start)]; r.splits.forEach(v => ev.push(emit('split', x.rider, v))); r.laps.forEach(v => ev.push(emit('lap', x.rider, v))); ev.push(emit('finish', x.rider, r.end)); ui.undo = ev; toast(t('toast.gpsAdded', { name: rname(x.rider), time: fmt(r.end - r.start) }), undoBtn()); }
};

/* forms */
// "1:23.45", "83.45" or "1:23,45" → milliseconds
Object.assign(A, TA, LA);
const parseTime = v => { const m = String(v).trim().replace(',', '.').match(/^(?:(\d+):)?(\d+(?:\.\d*)?)$/); if (!m) return null; const ms = Math.round(((+m[1] || 0) * 60 + +m[2]) * 1000); return ms > 0 ? ms : null; };
// Closing event of a run (finish or abandon), to be cancelled when the run is corrected
const closing = x => (db.events[ui.sid] || []).find(e => x.evs.includes(e.id) && e.type === 'finish');
const F = {
  tedit() { trialEditSave(); },
  // One lap: its end and every later tap of the run move by the difference, so the other laps keep their times
  lapedit() { const x = R.find(q => q.id === ui.runId), ms = parseTime($('le-time').value), L = x ? lapTimes(x) : []; if (!x || !guard() || L[ui.lapI] == null) return; if (!ms) { toast(t('lock.invalid')); return; }
    const end = [...x.laps, x.end][ui.lapI], delta = ms - L[ui.lapI], ev = [];
    if (delta) (db.events[ui.sid] || []).filter(e => x.evs.includes(e.id) && e.type !== 'start' && e.ts >= end).forEach(e => { ev.push(emit('void', x.riderId, now(), e.id)); ev.push(emit(e.type, x.riderId, e.ts + delta, e.target)); });
    ui.undo = ev; ui.sheet = null; render(); toast(t('results.lapFixed', { i: ui.lapI + 1, name: rname(x.riderId), time: fmt(ms) }), undoBtn()); },
  runedit() { const x = R.find(q => q.id === ui.runId), ms = parseTime($('re-time').value); if (!x || !guard()) return; if (!ms) { toast(t('lock.invalid')); return; }
    const c = closing(x), ev = []; if (c) ev.push(emit('void', x.riderId, now(), c.id)); ev.push(emit('finish', x.riderId, x.start + ms)); ui.undo = ev; ui.sheet = null; render(); toast(t('lock.fixed', { name: rname(x.riderId), time: fmt(ms) }), undoBtn()); },
  runadd() { const s = cur(), r = $('ra-rider').value, ms = parseTime($('ra-time').value); if (!s || !r || !guard()) return; if (!ms) { toast(t('lock.invalid')); return; }
    const evs = db.events[ui.sid] || [], base = evs.length ? Math.max(...evs.map(e => +e.ts)) + 60000 : new Date(s.date + 'T12:00:00').getTime();   // after the existing runs, so the order stays right
    ui.undo = [emit('start', r, base), emit('finish', r, base + ms)]; ui.sheet = null; render(); toast(t('lock.added', { name: rname(r), time: fmt(ms) }), undoBtn()); },
  async auth() {
    const email = $('l-mail').value.trim().toLowerCase(), pass = $('l-pass') ? $('l-pass').value : '', redirect = location.origin + location.pathname;
    if (!sb) { toast(t('setup.libMissing')); return; }
    L.set('lastmail', email); ui.busy = true; render();
    try {
      if (ui.loginMode === 'in') { const { error } = await sb.auth.signInWithPassword({ email, password: pass }); if (error) toast(authMsg(error) || t('auth.refused', { msg: error.message })); }
      else if (ui.loginMode === 'up') {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: redirect } });
        if (error) toast(authMsg(error) || t('auth.notAllowed'));
        else if (!data.session) { ui.loginMode = 'in'; toast(t('auth.checkEmail')); }
      } else { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirect }); toast(error ? (authMsg(error) || t('auth.refused', { msg: error.message })) : t('auth.linkSent')); ui.loginMode = 'in'; }
    } catch (e) { toast(t('auth.noNetwork')); }
    ui.busy = false; if (ui.view === 'login') render();
  },
  async newpass() { const { error } = await sb.auth.updateUser({ password: $('np').value }); if (error) { toast(t('auth.refused', { msg: error.message })); return; } ui.view = db.me ? 'home' : 'login'; render(); toast(t('toast.passwordSaved')); const { data } = await sb.auth.getSession(); if (data && data.session) afterLogin(data.session.user); },
  // New session with the same riders, no times
  dup() { const src = cur(); if (!src) return; const s = { id: uuid(), name: $('d-name').value.trim() || src.name, date: $('d-date').value || today(), archived: false, rider_ids: [...src.rider_ids] }; if (kindOf(src)) s.kind = src.kind; if (zonesOf(src).length) s.trial = JSON.parse(JSON.stringify(src.trial));
    db.sessions.push(s); save('sessions'); queue({ k: 'ins', t: 'sessions', row: sessRow(s) }); ui.sheet = null; A.open({ id: s.id }); render(); toast(t('dup.done', { name: s.name })); },
  new() { const s = { id: uuid(), name: $('n-name').value.trim() || t('sheet.untitled'), date: $('n-date').value || today(), archived: false, rider_ids: [], kind: $('n-kind').value }; L.set('kind', s.kind); db.sessions.push(s); save('sessions'); queue({ k: 'ins', t: 'sessions', row: sessRow(s) }); A.open({ id: s.id }); ui.sheet = 'people'; render(); },
  youth() { const n = $('new-youth').value.trim(), g = $('new-grp').value.trim(), c = $('new-cat').value.trim(), gen = $('new-gen').value; if (!n) return; if (db.riders.some(r => r.active !== false && r.name.toLowerCase() === n.toLowerCase())) { toast(t('toast.riderExists', { name: n })); return; } L.set('gen', gen); addRider(n, g, c, gen); render(); $('new-youth').focus(); },
  rider() { const r = db.riders.find(x => x.id === ui.edit); if (!r) return; const p = { name: $('r-name').value.trim() || r.name, grp: $('r-grp').value.trim() }, c = $('r-cat').value.trim();
    if (c || r.category) p.category = c; const gen = $('r-gen').value; if (!noGenderCol && gen !== (r.gender || '')) p.gender = gen; Object.assign(r, p); save('riders'); queue({ k: 'upd', t: 'riders', id: r.id, patch: p }); ui.sheet = null; render(); toast(t('toast.riderSaved', { name: r.name })); },
  async screen() {
    const id = $('ns-id').value.trim().toLowerCase(), name = $('ns-name').value.trim(), ori = $('ns-ori') ? $('ns-ori').value : '';
    if (!/^[a-z0-9-]{1,32}$/.test(id)) { toast(t('live.badId')); return; } if (!name) return;
    const { error } = await sb.from('screens').insert(Object.assign({ id, name }, ori ? { orientation: ori } : {}, ui.nsTheme === 'light' ? { options: { theme: 'light' } } : {}));
    if (error) { toast(isNetErr(error) ? t('toast.retryLater') : /duplicate/i.test(error.message) ? t('live.exists') : t('toast.refused', { msg: error.message })); return; }
    await pullScreens(); render(); toast(t('live.added', { name }));
  },
  async coach() {
    const row = { name: $('c-name').value.trim(), email: $('c-mail').value.trim().toLowerCase(), role: $('c-role').value }; if (!row.name || !row.email) return;
    const { error } = await sb.from('allowed_users').insert(row);
    if (error) { toast(isNetErr(error) ? t('toast.retryLater') : /duplicate/i.test(error.message) ? t('toast.coachExists') : t('toast.refused', { msg: error.message })); return; }
    await pullCoaches(); render(); toast(t('toast.coachAdded', { name: row.name }));
  }
};

/* ---------- events ---------- */
document.addEventListener('pointerdown', () => { downTs = now(); holding = true; }, true);
const release = () => setTimeout(() => { holding = false; if (dirty && !typing()) { dirty = false; render(); } }, 160);
document.addEventListener('pointerup', release, true); document.addEventListener('pointercancel', release, true);
document.addEventListener('focusout', () => setTimeout(() => { if (dirty && !typing() && !holding) { dirty = false; render(); } }, 120));
document.addEventListener('click', (/** @type {any} */ e) => {
  const el = e.target.closest('[data-act]');
  if (!el && ui.prof && !e.target.closest('.pmenu')) { ui.prof = false; render(); return; }   // a tap outside closes the profile menu
  if (!el || el.disabled) return;
  const act = el.dataset.act; if (act !== 'prof') ui.prof = false;
  const r = A[act](el.dataset, e); dirty = false;
  if (!(r && r.then) && act !== 'pdfshare' && act !== 'pdfdown') render();
  if (ui.sheet === 'people' && /^add/.test(act)) { const q = $('q'); if (q) q.focus(); }
});
document.addEventListener('submit', (/** @type {any} */ e) => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); F[f.dataset.form](); });
document.addEventListener('input', (/** @type {any} */ e) => { if (e.target.id === 'q') $('sugg').innerHTML = sugg(e.target.value); });
document.addEventListener('keydown', (/** @type {any} */ e) => { if (e.key === 'Enter' && e.target.id === 'q') { e.preventDefault(); const b = /** @type {HTMLElement} */ (document.querySelector('#sugg .chip')); if (b) b.click(); } });
// Text files: UTF-8, or Windows-1252 (what Excel often writes for "CSV"), so accented names still match
/** Reads a text file chosen in an <input type=file>. @param {HTMLInputElement} input @param {(text: string, name: string) => void} cb */
function readFile(input, cb) { const f = input.files && input.files[0]; if (!f) return; const r = new FileReader();
  r.onload = () => { let txt; try { txt = new TextDecoder('utf-8', { fatal: true }).decode(/** @type {ArrayBuffer} */ (r.result)); } catch (e) { txt = new TextDecoder('windows-1252').decode(/** @type {ArrayBuffer} */ (r.result)); } cb(txt, f.name); };
  r.readAsArrayBuffer(f); input.value = ''; }
/* Riders .csv: name ; group ; category ; gender (F or M). Exported from the Admin screen, edited (e.g. in Excel), imported back:
   new names are added; for names already in the list, the group, category and gender columns present in the file replace the current ones. */
const csvCell = v => String(v || '').replace(/[;\r\n]/g, ' ').trim();
function exportRiders() {
  const rows = db.riders.filter(r => r.active !== false).sort((a, b) => byNat(a.name, b.name)).map(r => [r.name, r.grp, r.category, r.gender].map(csvCell).join(';'));
  download(t('admin.ridersFile') + '.csv', [[t('csv.name'), t('admin.group'), t('cat.label'), t('gender.label')].join(';'), ...rows].join('\r\n'));
}
function importRiders(rows) {
  const by = new Map(db.riders.filter(r => r.active !== false).map(r => [r.name.toLowerCase(), r])); let added = 0, updated = 0, same = 0;
  rows.forEach(c => {
    const r = by.get(c[0].toLowerCase());
    if (!r) { by.set(c[0].toLowerCase(), addRider(c[0], c[1] || '', c[2] || '', toGender(c[3]))); added++; return; }
    const p = {}; if (c.length > 1 && (r.grp || '') !== c[1]) p.grp = c[1]; if (c.length > 2 && (r.category || '') !== c[2]) p.category = c[2];
    if (c.length > 3 && !noGenderCol && (r.gender || '') !== toGender(c[3])) p.gender = toGender(c[3]);
    if (!Object.keys(p).length) { same++; return; }
    Object.assign(r, p); queue({ k: 'upd', t: 'riders', id: r.id, patch: p }); updated++;
  });
  save('riders'); render(); toast(t('toast.ridersCsv', { added, updated, same }));
}
const csvRows = txt => txt.replace(/^﻿/, '').split(/\r?\n/).map(l => l.split(/[;,\t]/).map(c => c.trim().replace(/^"|"$/g, ''))).filter(r => r[0] && !/^(name|nom|prénom|prenom|vorname)$/i.test(r[0]));
document.addEventListener('change', (/** @type {any} */ e) => {
  if (layoutChange(e.target)) return;   // a field of the layout editor (layouts.js)
  if (/^sc-.+-theme$/.test(e.target.id)) { const c = e.target.closest('.scr'), th = e.target.value === 'light' ? 'light' : 'dark';   // colours shown in the shade of the theme
    if (c) c.querySelectorAll('.sw[data-dark]').forEach((/** @type {HTMLElement} */ b) => { b.style.setProperty('--c', b.dataset[th]); }); return; }
  if (/^sc-.+-lay$/.test(e.target.id)) { const c = e.target.closest('.scr'); if (c) c.classList.toggle('has-lay', !!e.target.value); return; }   // a layout replaces the simple display: hide its fields
  const id = e.target.id, s = cur();
  if (e.target.dataset && e.target.dataset.opt) { ui.exp[e.target.dataset.opt] = e.target.checked; render(); return; }
  if (e.target.dataset && e.target.dataset.z && e.target.dataset.f) { trialChange(e.target); return; }
  if (id === 'theme-pick') { L.set('mode', e.target.value); applyTheme(); e.target.blur(); ui.prof = false; render(); return; }
  if (id === 'lang-pick') { L.set('lang', e.target.value); setLang(e.target.value); e.target.blur(); ui.prof = false; render(); return; }
  if (id === 'e-name' && s) { const v = e.target.value.trim(); if (v) { s.name = v; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { name: v } }); } }
  if (id === 'e-kind' && s && KINDS.includes(e.target.value)) { s.kind = e.target.value; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { kind: s.kind } }); if (noKindCol) toast(t('kind.needDb')); render(); return; }
  if (id === 'e-date' && s && e.target.value) { s.date = e.target.value; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { date: s.date } }); }
  if (e.target.dataset && e.target.dataset.track) { const tr = tracksOf(ui.sid), tk = tr.find(x => x.id === e.target.dataset.track); if (tk) { tk.riderId = e.target.value || null; saveTracks(ui.sid, tr); } e.target.blur(); render(); return; }
  if (id === 'gpx-file') { const f = e.target.files && e.target.files[0], sid = ui.sid; e.target.value = ''; if (!f) return;
    readTrackFile(f).then(pts => { if (pts.length < 2) throw new Error('empty'); const tr = tracksOf(sid); tr.push({ id: uuid().slice(0, 8), name: f.name, riderId: null, pts }); saveTracks(sid, tr); render(); toast(t('gpx.imported', { n: pts.length })); }).catch(() => toast(t('gpx.unreadable'))); }
  if (id === 'csv-youth') readFile(e.target, txt => importRiders(csvRows(txt)));
  if (id === 'csv-coach') readFile(e.target, async txt => { const rows = csvRows(txt).filter(r => /@/.test(r[1] || '')).map(r => ({ name: r[0], email: r[1].toLowerCase(), role: /admin/i.test(r[2] || '') ? 'admin' : 'coach' })); if (!rows.length) { toast(t('toast.coachCsvEmpty')); return; } const { error } = await sb.from('allowed_users').upsert(rows, { onConflict: 'email', ignoreDuplicates: true }); await pullCoaches(); render(); toast(error ? (isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })) : t('toast.coachesImported', { n: rows.length })); });
});
self.addEventListener('online', () => { setNet(true); syncClock(); push().then(pull); });
self.addEventListener('offline', () => setNet(false));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (swReg) swReg.update().catch(() => {}); push().then(() => ui.view === 'session' ? pullEvents(ui.sid) : pull()); } });
