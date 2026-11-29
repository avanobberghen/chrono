/* Chrono: training stopwatch for coaches.
   How it works: every tap (start, split, lap, finish, undo) is appended as one row to the "events" log.
   Times are always recomputed from that log. Rows are never modified, so two phones that were offline
   cannot overwrite each other: each one simply sends its rows when the network comes back. */
(() => {
'use strict';

/* ---------- settings, connection and language ---------- */
const CFG = self.CHRONO_CONFIG || {};
// Accept a project URL pasted with a path (e.g. .../rest/v1/): keep only https://xxx.supabase.co
try { if (CFG.SUPABASE_URL) CFG.SUPABASE_URL = new URL(String(CFG.SUPABASE_URL).trim()).origin; } catch (e) {}
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(CFG.SUPABASE_URL || '') && (CFG.SUPABASE_KEY || '').length > 20 && !/YOUR/.test((CFG.SUPABASE_URL || '') + (CFG.SUPABASE_KEY || ''));
const sb = configured && self.supabase ? self.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY) : null;

const SET = Object.assign({ appName: 'Chrono', clubName: '', logo: '', language: 'auto', languages: ['en'], mode: 'auto', dark: {}, light: {} }, self.CHRONO_SETTINGS || {});
// Background map of the GPS tab (any "slippy map" tile server; see README).
const MAP = Object.assign({ tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19 }, SET.map || {});
const VERSION = self.CHRONO_VERSION || '';

/* ---------- local storage ---------- */
const L = {
  get(k, d) { try { const v = localStorage.getItem('chrono:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('chrono:' + k, JSON.stringify(v)); } catch (e) { console.warn('local storage full or unavailable', e); } }
};
const db = {
  me: L.get('me', null), riders: L.get('riders', []), sessions: L.get('sessions', []), events: L.get('events', {}),
  gpx: L.get('gpx', {}), outbox: L.get('outbox', []), failed: L.get('failed', []), offset: L.get('offset', 0),
  coaches: L.get('coaches', []), pend: L.get('pend', {}), live: L.get('live', {}), screens: L.get('screens', [])
};
const save = (...keys) => keys.forEach(k => L.set(k, db[k]));

/* ---------- translations (files in lang/) ---------- */
let LANGS = {}, LANG = 'en', DICT = {}, LOC = 'en';
function pickLang() {
  const avail = SET.languages.filter(c => LANGS[c]), saved = L.get('lang', null);
  if (saved && LANGS[saved]) return saved;
  if (SET.language !== 'auto' && LANGS[SET.language]) return SET.language;
  for (const l of (navigator.languages || [navigator.language || ''])) { const c = String(l).toLowerCase().split('-')[0]; if (avail.includes(c)) return c; }
  return avail[0] || Object.keys(LANGS)[0] || 'en';
}
function setLang(code) { LANG = code; DICT = LANGS[code] || {}; LOC = DICT._locale || code; try { document.documentElement.lang = code; } catch (e) {} }
// t('key', {n: 3, name: 'Léo'}): a value may be a string with {placeholders}, a {one, other} plural object, or a function.
function t(k, p) {
  p = p || {}; let v = DICT[k]; if (v == null) v = (LANGS.en || {})[k]; if (v == null) return k;
  if (typeof v === 'function') return String(v(p));
  if (typeof v === 'object') { let cat = 'other'; try { cat = new Intl.PluralRules(LOC).select(Number(p.n)); } catch (e) {} v = v[cat] != null ? v[cat] : v.other; }
  return String(v).replace(/\{(\w+)\}/g, (m, x) => p[x] != null ? p[x] : m);
}

/* ---------- theme (settings.js) ---------- */
function applyTheme() {
  const map = { bg: 'bg', surface: 'surface', line: 'line', ink: 'ink', muted: 'muted', accent: 'accent', accentInk: 'accent-ink', go: 'go', stop: 'stop', split: 'split', lap: 'lap', actInk: 'act-ink' };
  const ok = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i.test(v.trim());
  const vars = (pal, scheme) => Object.keys(map).filter(k => ok(pal[k])).map(k => '--' + map[k] + ':' + pal[k].trim() + ';').join('') + 'color-scheme:' + scheme + ';';
  const Lt = vars(SET.light || {}, 'light'), Dk = vars(SET.dark || {}, 'dark');
  const css = SET.mode === 'dark' ? ':root{' + Dk + '}' : SET.mode === 'light' ? ':root{' + Lt + '}' : ':root{' + Lt + '}@media (prefers-color-scheme:dark){:root{' + Dk + '}}';
  const st = document.createElement('style'); st.id = 'theme'; st.textContent = css; (document.head || document.documentElement).appendChild(st);
  const dark = SET.mode === 'dark' || (SET.mode !== 'light' && self.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector && document.querySelector('meta[name="theme-color"]'), pal = dark ? SET.dark : SET.light;
  if (meta && pal && ok(pal.bg)) meta.setAttribute('content', pal.bg);
  document.title = SET.appName + (SET.clubName ? ' · ' + SET.clubName : '');
}
const logoImg = cls => SET.logo ? `<img class="${cls}" src="${String(SET.logo).replace(/["<>]/g, '')}" alt="${esc(SET.clubName)}">` : '';

/* ---------- helpers ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => (self.crypto && crypto.randomUUID) ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
const now = () => Date.now() + db.offset;
const iso = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const today = () => iso(Date.now());
const CORE = self.CHRONO_CORE;      // core.js: times and rankings, shared with the result screen
const fmt = CORE.fmt;
const nRiders = n => t('riders.count', { n });
const nRuns = n => t('runs.count', { n });
const fDate = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return d; } };
const buzz = () => { try { navigator.vibrate && navigator.vibrate(25); } catch (e) {} };
const $ = id => document.getElementById(id);

/* ---------- screen state ---------- */
const ui = { view: db.me ? 'home' : 'login', sid: null, tab: 'chrono', poste: L.get('poste', 'start'), sheet: null, adminTab: 'youth',
  multi: false, sel: [], showArch: false, det: {}, cat: '', exp: { analysis: true, map: true, track: true, runs: false }, pdf: null, loginMode: 'in', undo: null, confirmDel: false, busy: false, tzone: L.get('tzone', null), tedit: null, zdel: null };
const app = $('app');
let R = [], ORPH = {};            // runs computed for the open session, taps received before their start
let netOK = navigator.onLine !== false, authed = false, pushing = false;
let holding = false, dirty = false, downTs = 0;

const cur = () => db.sessions.find(s => s.id === ui.sid);
const rcat = id => { const r = db.riders.find(r => r.id === id); return r && r.category ? r.category : ''; };
const byNat = (a, b) => a.localeCompare(b, LOC, { numeric: true, sensitivity: 'base' });
const catsOf = ids => [...new Set(ids.map(rcat).filter(Boolean))].sort(byNat);
const inCat = id => !ui.cat || rcat(id) === ui.cat;
// Category filter chips, shown in Results, Analysis and Export when riders have categories.
function catChips(s) {
  const cats = catsOf([...s.rider_ids, ...R.map(x => x.riderId)]); if (!cats.length) { ui.cat = ''; return ''; }
  if (ui.cat && !cats.includes(ui.cat)) ui.cat = '';
  return `<div class="chips" role="group" aria-label="${t('cat.filter')}">${['', ...cats].map(c => `<button class="chip ${ui.cat === c ? 'on' : ''}" aria-pressed="${ui.cat === c}" data-act="setcat" data-id="${esc(c)}">${c ? esc(c) : t('cat.all')}</button>`).join('')}</div>`;
}
const rname = id => { const r = db.riders.find(r => r.id === id); return r ? r.name : t('riders.unknown'); };
const isAdmin = () => db.me && db.me.role === 'admin';

/* ---------- runs, computed from the event log ---------- */
// Taps cancelled by a 'void'. Undoing a correction voids its 'void' rows, which brings the original taps back.
// The rules (undo, DNF, laps) are in core.js.
function runsOf(sid) { const o = CORE.runsOf(db.events[sid] || []); ORPH = o.orph; return o.runs; }
const active = r => R.find(x => x.riderId === r && x.end == null && x.dnf == null);
const dnfs = r => R.filter(x => x.riderId === r && x.dnf != null).length;
// A session is frozen from the day after its date: no more timing, results can only be corrected
// by an admin who switches on "Edit" in the Results tab (corrections are logged like any tap).
const locked = s => !!s && s.date < today();
const editing = s => locked(s) && isAdmin() && ui.editSid === s.id;
// Locked by an admin (competition, version 1.12): the database refuses every new tap until it is unlocked.
const sealed = s => !!s && s.locked === true;
const canChange = s => !sealed(s) && (!locked(s) || editing(s));
function guard() { const s = cur(); if (canChange(s)) return true; toast(t(sealed(s) ? 'seal.blocked' : 'lock.blocked')); return false; }
const sealTag = s => sealed(s) ? ` <span class="tag seal">${t('seal.tag')}</span>` : '';
const times = r => R.filter(x => x.riderId === r && x.end != null).map(x => x.end - x.start);
// Laps done by a rider: a finished run on a circuit is its laps (each "Lap" tap) plus the last one ended by "Finish"
// Lap times of a run: each "Lap" tap ends a lap; "Finish" ends the last one (an abandon has no last lap)
const lapTimes = x => { if (!x.laps.length) return []; const b = [x.start, ...x.laps, ...(x.end != null ? [x.end] : [])]; return b.slice(1).map((v, j) => v - b[j]); };
const lapsOf = r => R.filter(x => x.riderId === r && x.end != null && x.laps.length).reduce((a, x) => a + x.laps.length + 1, 0);
const runsLabel = (r, n) => { const l = lapsOf(r); return nRuns(n) + (l ? ' · ' + t('laps.count', { n: l }) : ''); };
const best = r => { const ts = times(r); return ts.length ? Math.min(...ts) : null; };

/* ---------- event log: record a tap ---------- */
function emit(type, riderId, ts, target, data) {
  const ev = { id: uuid(), session_id: ui.sid, rider_id: riderId, type, ts: Math.round(ts), target: target || null };
  if (data) ev.data = data;   // trial passages only: other taps keep working on a database without the data column
  (db.events[ui.sid] = db.events[ui.sid] || []).push(ev);
  db.outbox.push({ k: 'ins', t: 'events', row: ev });
  save('events', 'outbox'); push();
  return ev;
}
let noCatCol = false;              // true when the riders table has no category column yet
const fresh = new Map();           // rows changed a moment ago: keep the local version for one minute
function queue(op) { fresh.set(op.k === 'ins' ? op.row.id : op.id, Date.now()); db.outbox.push(op); save('outbox'); push(); }

/* ---------- synchronisation ---------- */
const isNetErr = e => !e || (!e.code && /fetch|network|load failed|timeout|abort/i.test(e.message || ''));
const isAuthErr = res => res.status === 401 || res.status === 403 || (res.error && /^(42501|PGRST30[0-3])$/.test(res.error.code || ''));
function setNet(v) { netOK = v; paintNet(); }
function netLabel() {
  const n = db.outbox.length, pend = n ? ' · ' + t('net.pending', { n }) : '';
  if (db.me && sb && !authed && netOK) return ['off', t('net.reconnect') + pend];
  if (!netOK) return ['off', t('net.offline') + pend];
  if (n) return ['off', t('net.sending') + pend];
  return ['', t('net.synced')];
}
function paintNet() { const el = $('net'); if (!el) return; const [c, l] = netLabel(); el.className = 'net ' + c; el.innerHTML = '<i></i>' + esc(l); }

async function push() {
  if (!sb || !authed || pushing || !db.outbox.length) { paintNet(); return; }
  pushing = true;
  try {
    while (db.outbox.length) {
      const op = db.outbox[0]; let n = 1, res;
      if (op.k === 'ins') {
        while (n < db.outbox.length && n < 200 && db.outbox[n].k === 'ins' && db.outbox[n].t === op.t) n++;
        res = await sb.from(op.t).upsert(db.outbox.slice(0, n).map(o => o.row), { onConflict: 'id', ignoreDuplicates: true });
      } else if (op.k === 'upd') res = await sb.from(op.t).update(op.patch).eq('id', op.id);
      else res = await sb.from(op.t).delete().eq('id', op.id);
      if (res.error) {
        if (isNetErr(res.error)) { setNet(false); break; }
        if (op.t === 'events' && res.error.code === '42501' && await dropSealed(db.outbox.slice(0, n))) continue;
        if (isAuthErr(res)) { authed = false; toast(t('toast.sessionExpired')); break; }
        console.warn('change rejected', op, res.error);
        db.failed.push(...db.outbox.slice(0, n).map(o => ({ op: o, error: res.error.message }))); save('failed');
        toast(t('toast.rejected', { msg: res.error.message }));
      } else netOK = true;
      db.outbox.splice(0, n); save('outbox'); paintNet();
    }
  } catch (e) { setNet(false); } finally { pushing = false; paintNet(); }
}

// Taps refused because an admin locked their session: set aside (in db.failed) instead of blocking the queue.
async function dropSealed(ops) {
  if (noLiveCol) return false;
  const sids = [...new Set(ops.map(o => o.row.session_id))];
  const { data, error } = await sb.from('sessions').select('id,locked').in('id', sids);
  if (error || !data) return false;
  const shut = new Set(data.filter(x => x.locked).map(x => x.id)); if (!shut.size) return false;
  const out = db.outbox.filter(o => o.t === 'events' && o.k === 'ins' && shut.has(o.row.session_id)), gone = new Set(out.map(o => o.row.id));
  db.failed.push(...out.map(o => ({ op: o, error: 'session locked' }))); db.outbox = db.outbox.filter(o => !out.includes(o));
  shut.forEach(id => { const s = db.sessions.find(x => x.id === id); if (s) s.locked = true; if (db.events[id]) db.events[id] = db.events[id].filter(e => !gone.has(e.id)); });
  save('failed', 'outbox', 'sessions', 'events'); toast(t('seal.refused', { n: out.length })); render(true);
  return true;
}
const pendIds = (tb, k) => new Set(db.outbox.filter(o => o.t === tb && (!k || o.k === k)).map(o => o.k === 'ins' ? o.row.id : o.id));
function mergeRows(local, server, tb) {
  const keep = pendIds(tb), gone = pendIds(tb, 'del'), m = new Map(server.map(x => [x.id, x]));
  local.forEach(x => { if (keep.has(x.id) || Date.now() - (fresh.get(x.id) || 0) < 60000) m.set(x.id, x); });
  return [...m.values()].filter(x => !gone.has(x.id));
}
async function pull() {
  if (!sb || !authed) return;
  try {
    const [r, s] = await Promise.all([
      sb.from('riders').select(noCatCol ? 'id,name,grp,active' : 'id,name,grp,active,category').order('name'),
      sb.from('sessions').select('id,name,date,archived,rider_ids' + (noTrialCol ? '' : ',trial') + (noKindCol ? '' : ',kind') + (noLiveCol ? '' : ',locked,mode')).order('date', { ascending: false })
    ]);
    if (r.error && r.error.code === '42703' && !noCatCol) { noCatCol = true; return pull(); }
    if (s.error && s.error.code === '42703') {   // columns added by update-1.9.sql (trial) and update-1.10.sql (kind) not there yet
      if (/locked|mode/.test(s.error.message) && !noLiveCol) { noLiveCol = true; return pull(); }   // update-1.12.sql not run yet
      if (/kind/.test(s.error.message) && !noKindCol) { noKindCol = true; return pull(); }
      if (!noTrialCol) { noTrialCol = true; return pull(); }
      if (!noKindCol) { noKindCol = true; return pull(); }
    }   // database not updated for categories yet (see README)
    const err = r.error || s.error;
    if (err) { if (isNetErr(err)) setNet(false); else if (isAuthErr(r.error ? r : s)) authed = false; paintNet(); return; }
    setNet(true);
    db.riders = mergeRows(db.riders, r.data, 'riders'); const was = new Map(db.sessions.map(x => [x.id, x])); db.sessions = mergeRows(db.sessions, s.data, 'sessions'); db.sessions.forEach(x => { const o = was.get(x.id); if (o) ['trial', 'kind', 'locked', 'mode'].forEach(k => { if (!(k in x) && o[k]) x[k] = o[k]; }); });
    save('riders', 'sessions');
    if (ui.view === 'session' && !cur()) { ui.view = 'home'; toast(t('toast.sessionGone')); }
    if (ui.view === 'session') await pullEvents(ui.sid);
    if (isAdmin()) { await pullCoaches(); if (ui.view === 'admin' && ui.adminTab === 'live') await pullScreens(); }
    render(true);
  } catch (e) { setNet(false); }
}
async function pullEvents(sid) {
  if (!sb || !authed || !sid) return;
  try {
    let all = [], from = 0;
    for (;;) {
      const { data, error } = await sb.from('events').select(noDataCol ? 'id,session_id,rider_id,type,ts,target' : 'id,session_id,rider_id,type,ts,target,data').eq('session_id', sid).order('created_at').order('id').range(from, from + 999);
      if (error && error.code === '42703' && !noDataCol) { noDataCol = true; return pullEvents(sid); }
      if (error) { if (isNetErr(error)) setNet(false); return; }
      all = all.concat(data); if (data.length < 1000) break; from += 1000;
    }
    setNet(true);
    const have = new Set(all.map(e => e.id));     // the log only grows: keep everything known locally too
    (db.events[sid] || []).forEach(e => { if (!have.has(e.id)) all.push(e); });
    const changed = all.length !== (db.events[sid] || []).length;
    db.events[sid] = all.map(e => ({ ...e, ts: Number(e.ts) })); save('events');
    if (changed) render(true);
  } catch (e) { setNet(false); }
}
async function pullCoaches() {
  if (!sb) return null;
  const { data, error } = await sb.from('allowed_users').select('email,name,role,user_id').order('name');
  if (!error) { db.coaches = data; save('coaches'); }
  return error;
}
async function pullGpx(sid) {
  if (!sb || !authed || pendIds('sessions').has(sid)) return;
  const { data, error } = await sb.from('sessions').select('gpx').eq('id', sid).maybeSingle();
  if (error || !data) return;
  if (data.gpx) db.gpx[sid] = data.gpx; else delete db.gpx[sid];
  save('gpx'); render(true);
}
async function syncClock() {
  if (!sb) return;
  try {
    let bestS = null;
    for (let i = 0; i < 5; i++) {
      const t0 = Date.now(), { data, error } = await sb.rpc('server_time'), t1 = Date.now();
      if (error || data == null) return;
      if (!bestS || t1 - t0 < bestS.rtt) bestS = { rtt: t1 - t0, off: Number(data) - (t0 + t1) / 2 };
    }
    db.offset = Math.round(bestS.off); save('offset');
  } catch (e) {}
}

/* realtime: taps from other coaches arrive without waiting */
let chanSession = null, chanMeta = null, pullTimer = null;
function subscribeSession(sid) {
  if (!sb) return;
  if (chanSession) { sb.removeChannel(chanSession); chanSession = null; }
  if (!sid) return;
  chanSession = sb.channel('session-' + sid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: 'session_id=eq.' + sid }, p => {
      const e = p.new, list = db.events[sid] = db.events[sid] || [];
      if (!e || list.some(x => x.id === e.id)) return;
      list.push({ id: e.id, session_id: e.session_id, rider_id: e.rider_id, type: e.type, ts: Number(e.ts), target: e.target, data: e.data || null });
      save('events'); render(true);
    })
    .subscribe(st => { if (st === 'SUBSCRIBED') pullEvents(sid); });
}
function subscribeMeta() {
  if (!sb || chanMeta) return;
  const soon = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pull, 600); };
  chanMeta = sb.channel('meta')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, soon)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'riders' }, soon)
    .subscribe();
}

/* ---------- sign-in ---------- */
async function afterLogin(user) {
  authed = true;
  const { data, error } = await sb.from('allowed_users').select('email,name,role').eq('user_id', user.id).maybeSingle();
  if (error) { if (isNetErr(error)) setNet(false); if (!db.me || db.me.id !== user.id) { authed = false; toast(t('toast.serverUnreachable')); } paintNet(); return; }
  if (!data) { authed = false; db.me = null; save('me'); await sb.auth.signOut(); ui.view = 'login'; render(); toast(t('toast.notCoach')); return; }
  if (data.role === 'screen') { location.replace('screen.html'); return; }   // a display account: open the result screen
  if (data.role === 'sync') { authed = false; db.me = null; save('me'); await sb.auth.signOut(); ui.view = 'login'; render(); toast(t('seal.syncAccount')); return; }
  db.me = { id: user.id, email: data.email, name: data.name, role: data.role }; save('me');
  if (ui.view === 'login') ui.view = 'home';
  render(); subscribeMeta(); syncClock(); await push(); await pull();
  if (ui.view === 'session') subscribeSession(ui.sid);
}
function initAuth() {
  if (!sb) return;
  sb.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === 'PASSWORD_RECOVERY') { ui.view = 'newpass'; render(); return; }
      if (session && session.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED')) {
        if (!authed || !db.me || db.me.id !== session.user.id) afterLogin(session.user);
      } else if (event === 'INITIAL_SESSION' && !session && navigator.onLine !== false && ui.view !== 'newpass') {
        authed = false; if (db.me) { ui.view = 'login'; render(); toast(t('toast.signInAgain')); }
      } else if (event === 'SIGNED_OUT') { authed = false; paintNet(); }
    }, 0);
  });
}
const authMsg = e => /invalid login/i.test(e.message) ? t('auth.wrong')
  : /not confirmed/i.test(e.message) ? t('auth.notConfirmed')
  : /already registered/i.test(e.message) ? t('auth.exists')
  : /rate limit/i.test(e.message) ? t('auth.rateLimit')
  : isNetErr(e) ? t('auth.noNetwork')
  : null;

/* ---------- views ---------- */
const V = {
  setup() {
    return `<div class="login">${logoImg('logo')}<h1>${esc(SET.appName)}</h1><div class="hint">${t('setup.notConfigured')}${configured && !sb ? '<br><br>' + t('setup.libMissing') : ''}</div></div>`;
  },
  login() {
    const m = ui.loginMode, T = { in: t('login.signIn'), up: t('login.create'), forgot: t('login.sendLink') };
    return `<form class="login" data-form="auth">${logoImg('logo')}<h1>${esc(SET.appName)}</h1><div>${esc(SET.clubName ? t('login.clubArea', { club: SET.clubName }) : t('login.area'))}</div>
      <div class="field">${t('login.email')}<input id="l-mail" type="email" autocomplete="username" required value="${esc(L.get('lastmail', ''))}"></div>
      ${m !== 'forgot' ? `<div class="field">${m === 'up' ? t('login.newPassword') : t('login.password')}<input id="l-pass" type="password" autocomplete="${m === 'up' ? 'new-password' : 'current-password'}" required minlength="${m === 'up' ? 8 : 1}"></div>` : ''}
      <button class="primary" type="submit" ${ui.busy ? 'disabled' : ''}>${ui.busy ? t('login.wait') : T[m]}</button>
      ${m === 'up' ? `<div class="note">${t('login.mustBeAdded')}</div>` : ''}
      <div class="tools">${m !== 'in' ? `<button type="button" class="ghost" data-act="lmode" data-id="in">${t('login.haveAccount')}</button>` : ''}${m !== 'up' ? `<button type="button" class="ghost" data-act="lmode" data-id="up">${t('login.firstTime')}</button>` : ''}${m === 'in' ? `<button type="button" class="ghost" data-act="lmode" data-id="forgot">${t('login.forgot')}</button>` : ''}</div></form>${footer()}`;
  },
  newpass() {
    return `<form class="login" data-form="newpass"><h1>${t('newpass.title')}</h1>
      <div class="field">${t('newpass.label')}<input id="np" type="password" autocomplete="new-password" required minlength="8"></div>
      <button class="primary" type="submit">${t('common.save')}</button></form>`;
  },
  home() {
    const td = today(), live = db.sessions.filter(s => !s.archived), arch = db.sessions.filter(s => s.archived).sort((a, b) => a.date < b.date ? 1 : -1);
    const up = live.filter(s => s.date >= td).sort((a, b) => a.date < b.date ? -1 : 1), past = live.filter(s => s.date < td).sort((a, b) => a.date < b.date ? 1 : -1);
    const card = s => `<li><button class="card" data-act="open" data-id="${s.id}"><span class="grow"><b>${esc(s.name)}${kindTag(s)}${sealTag(s)}</b><small>${fDate(s.date)} · ${nRiders(s.rider_ids.length)}</small></span>${s.archived ? `<span class="tag">${t('home.archivedTag')}</span>` : s.date === td ? `<span class="tag today">${t('home.todayTag')}</span>` : s.date > td ? `<span class="tag">${t('home.upcomingTag')}</span>` : ''}</button></li>`;
    const [c, lab] = netLabel();
    return `<header class="bar"><div class="brand">${logoImg('')}<h1>${esc(SET.appName)}<small>${esc([SET.clubName, db.me ? db.me.name : ''].filter(Boolean).join(' · '))}</small></h1></div>${isAdmin() ? `<button class="ghost" data-act="admin">${t('home.admin')}</button>` : ''}<button class="ghost" data-act="logout">${t('home.signOut')}</button></header>
    <div class="tools"><button class="net ${c}" id="net" data-act="sync"><i></i>${esc(lab)}</button></div>
    <h2>${t('home.upcoming')}</h2><ul class="list">${up.map(card).join('') || `<li class="hint">${t('home.noUpcoming')}</li>`}</ul>
    <h2>${t('home.past')}</h2><ul class="list">${past.map(card).join('') || `<li class="hint">${t('home.noPast')}</li>`}</ul>
    ${arch.length ? `<div class="tools"><button class="ghost" data-act="arch">${t(ui.showArch ? 'home.hideArchived' : 'home.showArchived', { n: arch.length })}</button></div>${ui.showArch ? `<ul class="list">${arch.map(card).join('')}</ul>` : ''}` : ''}
    ${footer()}<button class="fab" data-act="new" aria-label="${t('home.newSession')}">+</button>`;
  },
  session() {
    const s = cur(), P = postsOf(s), isTrial = kindOf(s) === 'trial';
    if (P.length && !P.some(([k]) => k === ui.poste)) ui.poste = P[0][0];   // the saved post is not offered for this type of session
    const T = [['chrono', isTrial ? t('post.trial') : t('tab.chrono')], ['results', t('tab.results')], ['analysis', t('tab.analysis')], ['gpx', t('tab.gpx')], ['export', t('tab.export')], ['setup', t('tab.setup')]], [c, lab] = netLabel();
    return `<header class="bar"><button class="back" data-act="home">‹ ${t('session.back')}</button><span style="flex:1"></span>
      <button class="net ${c}" id="net" data-act="sync"><i></i>${esc(lab)}</button></header>
    <header class="bar" style="padding-top:0"><h1>${esc(s.name)}${kindTag(s)}${sealTag(s)}<small>${fDate(s.date)} · ${nRiders(s.rider_ids.length)}${s.archived ? ' · ' + t('session.archived') : ''}</small></h1></header>
    <div class="tabs" role="tablist">${T.map(([k, l]) => `<button role="tab" aria-selected="${ui.tab === k}" data-act="tab" data-id="${k}">${l}</button>`).join('')}</div>
    ${ui.tab === 'chrono' ? isTrial ? trialView(s) : `${locked(s) || sealed(s) || P.length < 2 ? '' : `<div class="label">${t('session.myPost')}</div><div class="seg">${P.map(([k, l]) => `<button aria-pressed="${ui.poste === k}" data-act="poste" data-id="${k}">${l}</button>`).join('')}</div>`}${ui.poste === 'trial' && !locked(s) && !sealed(s) ? trialView(s) : chrono(s)}` : ui.tab === 'setup' ? setupView(s) : ui.tab === 'results' ? results(s) : ui.tab === 'analysis' ? analysis(s) : ui.tab === 'export' ? exportView(s) : gpxView(s)}`;
  },
  admin() {
    const y = ui.adminTab === 'youth', lv = ui.adminTab === 'live', riders = db.riders.filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name, LOC));
    return `<header class="bar"><button class="back" data-act="home">‹ ${t('session.back')}</button></header>
    <header class="bar" style="padding-top:0"><h1>${t('admin.title')}<small>${t('admin.subtitle')}</small></h1></header>
    <div class="tabs" role="tablist"><button role="tab" aria-selected="${y}" data-act="atab" data-id="youth">${t('admin.ridersTab', { n: riders.length })}</button><button role="tab" aria-selected="${ui.adminTab === 'coach'}" data-act="atab" data-id="coach">${t('admin.coachesTab', { n: db.coaches.length })}</button><button role="tab" aria-selected="${lv}" data-act="atab" data-id="live">${t('live.tab')}</button></div>
    ${lv ? liveView() : y ? `<form class="inline" data-form="youth"><input id="new-youth" placeholder="${t('admin.fullName')}" autocomplete="off" required><input id="new-grp" placeholder="${t('admin.group')}" autocomplete="off" list="grp-list" style="flex:0 1 96px"><input id="new-cat" placeholder="${t('cat.label')}" autocomplete="off" list="cat-list" style="flex:0 1 84px"><button class="primary" type="submit">${t('common.add')}</button></form>
      <div class="tools"><label class="ghost file">${t('admin.importCsv')}<input type="file" id="csv-youth" accept=".csv,text/csv,text/plain"></label><button class="ghost" data-act="ridercsv">${t('admin.exportCsv')}</button></div><div class="note">${t('admin.ridersCsvHelp')}</div>
      ${noCatCol ? `<div class="hint">${t('cat.dbMissing')}</div>` : ''}${lists()}
      <ul class="list">${riders.map(r => `<li class="line"><button class="grow linkrow" data-act="editrider" data-id="${r.id}">${esc(r.name)}<small>${esc([r.grp || t('admin.noGroup'), r.category].filter(Boolean).join(' · '))}</small></button><button data-act="delyouth" data-id="${r.id}">${t('common.remove')}</button></li>`).join('') || `<li class="hint">${t('admin.noRiders')}</li>`}</ul>`
    : `<form class="stack" data-form="coach"><div class="field">${t('admin.name')}<input id="c-name" autocomplete="off" required></div><div class="field">${t('login.email')}<input id="c-mail" type="email" autocomplete="off" required></div>
      <div class="field">${t('admin.role')}<select id="c-role"><option value="coach">${t('role.coach')}</option><option value="admin">${t('role.admin')}</option></select></div><button class="primary" type="submit">${t('admin.addCoach')}</button></form>
      <div class="tools"><label class="ghost file">${t('admin.importCsv')}<input type="file" id="csv-coach" accept=".csv,text/csv,text/plain"></label></div><div class="note">${t('admin.coachesCsvHelp')}</div>
      <ul class="list">${db.coaches.map(c => `<li class="line"><span class="grow">${esc(c.name)}<small>${esc(c.email)} · ${t(c.role === 'admin' ? 'role.admin' : 'role.coach')} · ${t(c.user_id ? 'admin.accountCreated' : 'admin.notYet')}</small></span>${db.me && c.email === db.me.email ? '' : `<button data-act="delcoach" data-id="${esc(c.email)}">${t('common.remove')}</button>`}</li>`).join('')}</ul>`}`;
  }
};

/* ---------- Live: what each result screen shows (admins). The page screen.html?ecran=<id> follows its row. ---------- */
const VIEWS = ['general', 'category', 'last', 'rotation', 'message'];
async function pullScreens() {
  if (!sb || !authed) return;
  const { data, error } = await sb.from('screens').select('id,name,session_id,view,options,live,updated_at').order('id');
  if (error) { noScreens = /42P01|PGRST20[05]/.test(error.code || '') || /screens/.test(error.message || ''); if (isNetErr(error)) setNet(false); return; }
  noScreens = false; db.screens = data; save('screens');
}
const screenUrl = id => new URL('screen.html?ecran=' + encodeURIComponent(id), location.href).href;
function liveView() {
  if (noScreens || noLiveCol) return `<div class="hint lock on">${t('live.needDb')}</div>`;
  const ss = [...db.sessions].sort((a, b) => a.date < b.date ? 1 : -1);
  const cats = [...new Set(db.riders.map(r => r.category).filter(Boolean))].sort(byNat);
  const card = sc => { const o = sc.options || {}, id = sc.id, opts = ss.filter(x => !x.archived || x.id === sc.session_id);
    return `<div class="zcard scr"><div class="zhead"><b class="grow">${esc(sc.name)}<small>${esc(id)}</small></b><span class="tag ${sc.live ? 'onair' : ''}">${t(sc.live ? 'live.onAir' : 'live.offAir')}</span></div>
    <label class="field">${t('live.session')}<select id="sc-${id}-sid"><option value="">${t('live.noSession')}</option>${opts.map(x => `<option value="${x.id}" ${x.id === sc.session_id ? 'selected' : ''}>${esc(x.name)} · ${fDate(x.date)}${sealed(x) ? ' · ' + t('seal.tag') : ''}</option>`).join('')}</select></label>
    <div class="zrow"><label class="field">${t('live.view')}<select id="sc-${id}-view">${VIEWS.map(v => `<option value="${v}" ${v === sc.view ? 'selected' : ''}>${t('live.view.' + v)}</option>`).join('')}</select></label>
    <label class="field">${t('cat.label')}<select id="sc-${id}-cat"><option value="">${t('cat.all')}</option>${[...new Set([...cats, o.category].filter(Boolean))].map(c => `<option value="${esc(c)}" ${c === o.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label></div>
    <div class="zrow"><label class="field">${t('live.rotate')}<input id="sc-${id}-rot" type="number" min="4" max="120" inputmode="numeric" value="${+o.rotate_s || 10}"></label>
    <label class="field">${t('live.message')}<input id="sc-${id}-msg" value="${esc(o.message || '')}" maxlength="140" placeholder="${t('live.messageHint')}"></label></div>
    <div class="tools"><button class="${sc.live ? 'ghost' : 'primary'}" data-act="scrlive" data-id="${id}">${t(sc.live ? 'live.cut' : 'live.publish')}</button>${sc.live ? `<button class="primary" data-act="scrsave" data-id="${id}">${t('live.update')}</button>` : ''}
      <a class="ghost navlink" href="${esc(screenUrl(id))}" target="_blank" rel="noopener">${t('live.open')}</a><button class="ghost" data-act="scrcopy" data-id="${id}">${t('live.copyLink')}</button>
      <button class="ghost danger" data-act="scrdel" data-id="${id}">${t(ui.scrDel === id ? 'live.confirmDelete' : 'results.delete')}</button></div></div>`; };
  return `<div class="note">${t('live.help')}</div>
    ${db.screens.map(card).join('') || `<div class="hint">${t('live.none')}</div>`}
    <h2>${t('live.addTitle')}</h2><form class="inline" data-form="screen"><input id="ns-id" placeholder="ecran1" pattern="[a-z0-9-]{1,32}" autocomplete="off" required style="flex:0 1 110px" aria-label="${t('live.screenId')}"><input id="ns-name" placeholder="${t('live.screenName')}" autocomplete="off" required><button class="primary" type="submit">${t('common.add')}</button></form>
    <div class="note">${t('live.addHelp')}</div>`;
}
function screenForm(id) {
  const v = k => { const el = $('sc-' + id + '-' + k); return el ? el.value : ''; };
  const rot = Math.min(120, Math.max(4, parseInt(v('rot'), 10) || 10)), o = { rotate_s: rot };
  if (v('cat')) o.category = v('cat'); if (v('msg').trim()) o.message = v('msg').trim();
  return { session_id: v('sid') || null, view: VIEWS.includes(v('view')) ? v('view') : 'general', options: o };
}
async function saveScreen(id, patch, msg) {
  const { error } = await sb.from('screens').update(patch).eq('id', id);
  if (error) { toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); return; }
  await pullScreens(); render(); if (msg) toast(msg);
}

function footer() {
  const langs = SET.languages.filter(c => LANGS[c]);
  const pick = langs.length > 1 ? `<label class="langpick">${t('footer.language')} <select id="lang-pick">${langs.map(c => `<option value="${c}" ${c === LANG ? 'selected' : ''}>${esc(LANGS[c]._name || c)}</option>`).join('')}</select></label>` : '';
  return `<footer class="foot">${pick}<span>${VERSION ? t('footer.version', { v: esc(VERSION) }) : ''}</span><button class="linkish" data-act="checkupdate">${t('footer.checkUpdate')}</button></footer>`;
}

/* Session type: decides which posts are offered. Sessions made before 1.10 have no type and offer every post. */
const KINDS = ['course', 'circuit', 'trial'];
const kindOf = s => (s && KINDS.includes(s.kind) ? s.kind : null);
const kindTag = s => kindOf(s) ? ` <span class="tag kind">${t('kind.' + kindOf(s))}</span>` : '';
const kindSelect = (id, v) => `<div class="field">${t('kind.label')}<select id="${id}">${KINDS.map(k => `<option value="${k}" ${k === v ? 'selected' : ''}>${t('kind.' + k)}</option>`).join('')}</select></div>`;
let noKindCol = false;   // database not updated for session types yet (update-1.10.sql)
let noLiveCol = false, noScreens = false;   // database not updated for locking and screens yet (update-1.12.sql)
function postsOf(s) {
  const all = { start: t('post.start'), inter: t('post.split'), finish: t('post.finish'), both: t('post.both'), trial: t('post.trial') };
  const keys = { course: ['start', 'inter', 'finish'], circuit: ['both', 'inter'], trial: [] }[kindOf(s)] || ['start', 'inter', 'finish', 'both', 'trial'];
  return keys.map(k => [k, all[k]]);
}
const sessRow = s => { const row = { ...s, gpx: null }; if (noKindCol) delete row.kind; if (noLiveCol) { delete row.locked; delete row.mode; } if (!row.trial) delete row.trial; return row; };
const noRiders = () => `<li class="hint">${t('chrono.noRiders')}<div class="tools"><button class="ghost" data-act="people">${t('chrono.peopleBtn')}</button></div></li>`;
function chrono(s) {
  const frozen = locked(s) || sealed(s), p = ui.poste, canStart = !frozen && (p === 'start' || p === 'both'), pend = db.pend[s.id] || {};
  const cp = r => { const a = active(r); return a.splits.length + a.laps.length; }, last = r => { const a = active(r); return Math.max(a.start, ...a.splits, ...a.laps); };
  const running = s.rider_ids.filter(r => active(r)).sort((a, b) => cp(b) - cp(a) || last(a) - last(b));
  let idle = s.rider_ids.filter(r => !active(r));
  if (p === 'start') idle = idle.map((r, i) => [r, i]).sort((a, b) => times(a[0]).length - times(b[0]).length || a[1] - b[1]).map(x => x[0]);
  else idle.sort((a, b) => (best(a) ?? 1e15) - (best(b) ?? 1e15));
  const ranked = s.rider_ids.filter(r => best(r) != null).sort((a, b) => best(a) - best(b));
  const row = r => {
    const a = active(r), ts = times(r); let sub, time = '', btn = '';
    if (a) {
      if (a.laps.length) { const l = a.laps, d = l[l.length - 1] - (l[l.length - 2] ?? a.start); sub = t('chrono.onLap', { lap: l.length + 1, time: fmt(d) }); }
      else if (a.splits.length) { const i = a.splits.length - 1, e = a.splits[i] - a.start, rk = 1 + R.filter(x => x !== a && x.splits[i] != null && x.splits[i] - x.start < e).length; sub = t('chrono.atSplit', { i: i + 1, time: fmt(e), rank: t('ordinal', { n: rk }) }); }
      else sub = t('chrono.running');
      time = `<span class="time" data-start="${a.start}">${fmt(now() - a.start, 1)}</span>`;
      const pd = pend[r];
      const dnfBtn = `<button class="act dnf" data-act="dnf" data-id="${r}" aria-label="${esc(t('chrono.dnfAria', { name: rname(r) }))}">${t('btn.dnf')}</button>`;
      if (pd != null) { time = ''; sub = t('chrono.stoppedAt', { time: fmt(pd - a.start) }); btn = `<span class="duo"><button class="act lap" data-act="lap" data-id="${r}">${t('btn.lap')}</button><button class="act stop" data-act="fin" data-id="${r}">${t('btn.finish')}</button>${dnfBtn}<button class="act x" data-act="nostop" data-id="${r}" aria-label="${t('chrono.cancelStop')}">✕</button></span>`; }
      else if (p === 'inter') btn = `<button class="act split" data-act="split" data-id="${r}">${t('btn.split')}</button>`;
      else if (p === 'finish' || p === 'both') btn = `<button class="act stop" data-act="stop" data-id="${r}">${t('btn.stop')}</button>`;   // DNF comes after Stop
    } else {
      const nd = dnfs(r);
      sub = ORPH[r] ? t('chrono.waitingStart') : ts.length ? t('chrono.runsBest', { runs: runsLabel(r, ts.length), time: fmt(Math.min(...ts)) }) + (nd ? ' · ' + t('chrono.dnfCount', { n: nd }) : '') : nd ? t('chrono.dnfCount', { n: nd }) : t('chrono.notStarted');
      if (ts.length) time = `<span class="time">${fmt(ts[ts.length - 1])}</span>`;
      if (canStart) btn = ui.multi ? `<button class="act pick" aria-pressed="${ui.sel.includes(r)}" data-act="pick" data-id="${r}" aria-label="${esc(t('chrono.select', { name: rname(r) }))}">${ui.sel.includes(r) ? '✓' : '+'}</button>` : `<button class="act go" data-act="start" data-id="${r}">${t('btn.start')}</button>`;
      else btn = `<button class="act late" data-act="${p === 'inter' ? 'split' : 'stop'}" data-id="${r}">${t(p === 'inter' ? 'btn.split' : 'btn.stop')}</button>`;
    }
    if (frozen) btn = '';
    const pos = a ? '●' : (ranked.indexOf(r) >= 0 ? ranked.indexOf(r) + 1 : '–');
    return `<li class="row ${a ? 'run' : ''}"><span class="pos">${pos}</span><div class="who"><b>${esc(rname(r))}</b><small>${sub}</small></div>${time || '<span></span>'}${btn || '<span></span>'}</li>`;
  };
  const order = p === 'start' ? [...idle, ...running] : [...running, ...idle];
  const lockMsg = sealed(s) ? `<div class="hint lock on">${t('seal.banner')} ${t(isAdmin() ? 'seal.adminHint' : 'seal.coachHint')}</div>`
    : frozen ? `<div class="hint lock">${t('lock.banner', { date: fDate(s.date) })} ${t(isAdmin() ? 'lock.adminHint' : 'lock.coachHint')}</div>` : '';
  const wait = !frozen && !canStart && !running.length && s.rider_ids.length ? `<div class="hint">${t('chrono.waitHint')}</div>` : '';
  const n = ui.sel.length, multi = canStart && idle.length ? `<div class="tools"><button class="ghost" data-act="multi">${t(ui.multi ? 'chrono.leaveGroup' : 'chrono.groupStart')}</button>${ui.multi ? `<button class="ghost" data-act="pickall">${t('chrono.selectAll')}</button>` : ''}</div>` : '';
  const bar = ui.multi && canStart ? `<div class="gobar"><button class="act go" data-act="startsel" ${n ? '' : 'disabled'}>${n ? t('chrono.startN', { riders: nRiders(n) }) : t('chrono.selectRiders')}</button></div>` : '';
  return `${lockMsg}${wait}${multi}<ul class="list tight">${order.map(row).join('') || noRiders()}</ul>
  ${bar}`;
}

function results(s) {
  const ids = [...new Set([...s.rider_ids, ...R.map(r => r.riderId)])].filter(r => (times(r).length || dnfs(r)) && inCat(r)).sort((a, b) => (best(a) ?? 1e15) - (best(b) ?? 1e15)), chips = catChips(s);
  const ed = canChange(s), lockBar = sealed(s) ? `<div class="hint lock on">${t('seal.banner')}</div>` : locked(s) ? (isAdmin() ? `<div class="hint lock ${editing(s) ? 'on' : ''}">${t(editing(s) ? 'lock.editing' : 'lock.frozen')}<div class="tools"><button class="${editing(s) ? 'primary' : 'ghost'}" data-act="editres">${t(editing(s) ? 'lock.stopEdit' : 'lock.edit')}</button>${editing(s) ? `<button class="ghost" data-act="runadd">${t('lock.addRun')}</button>` : ''}</div></div>` : `<div class="hint lock">${t('lock.frozen')}</div>`) : '';
  const addBtn = kindOf(s) === 'trial' ? '' : ed && !locked(s) ? `<div class="tools"><button class="ghost" data-act="runadd">${t('lock.addRun')}</button></div>` : '';   // frozen sessions: in the admin bar above
  const tri = trialResults(s);
  if (!ids.length) return `${chips}${lockBar}${tri || `<div class="hint">${t('results.none')}</div>`}${addBtn}`;
  return `${chips}${lockBar}${tri}${tri ? `<h2>${t('tab.chrono')}</h2>` : ''}<ul class="list">${ids.map((r, i) => {
    const ts = times(r), avg = ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : null, runs = R.filter(x => x.riderId === r && (x.end != null || x.dnf != null)), nd = dnfs(r), all = runs.flatMap(lapTimes), bl = all.length > 1 ? Math.min(...all) : null;
    return `<li><details class="res" data-k="run-${r}"><summary><span class="pos">${ts.length ? i + 1 : '–'}</span><div class="who"><b>${esc(rname(r))}</b><small>${[runsLabel(r, ts.length), nd ? t('chrono.dnfCount', { n: nd }) : '', rcat(r) ? esc(rcat(r)) : '', t('results.details')].filter(Boolean).join(' · ')}</small></div>
      ${ts.length ? `<div class="stats"><span>${t('results.best')}</span><span>${t('results.avg')}</span><span>${t('results.max')}</span><b class="best">${fmt(Math.min(...ts))}</b><b>${fmt(avg)}</b><b>${fmt(Math.max(...ts))}</b></div>` : `<b class="dnftag">${t('btn.dnf')}</b>`}</summary>
      <div class="runs">${runs.map((x, k) => { const L = lapTimes(x), ex = [...x.splits.map((v, j) => t('results.splitN', { i: j + 1, time: fmt(v - x.start) }))];
        const tools = ed ? `<button data-act="runedit" data-id="${x.id}" class="mod">${t('lock.modify')}</button>${x.dnf == null ? `<button data-act="rundnf" data-id="${x.id}" class="dnfbtn">${t('btn.dnf')}</button>` : ''}<button data-act="delrun" data-id="${x.id}">${t('results.delete')}</button>` : '';
        const laps = L.map((d, j) => `<div class="lap"><span></span><b class="${d === bl ? 'best' : ''}">${fmt(d)}</b><em>${t('results.lapOnly', { i: j + 1 })}${d === bl ? ' · ' + t('results.bestLap') : ''}</em>${ed ? `<button data-act="lapedit" data-id="${x.id}" data-i="${j}" class="mod">${t('lock.modify')}</button>` : ''}</div>`).join('');
        if (x.dnf != null) return `<div><span>${k + 1}.</span><b class="dnftag">${t('btn.dnf')}</b><em>${t('results.dnfAfter', { time: fmt(x.dnf - x.start) })}${ex.length ? ' · ' + ex.join(' · ') : ''}</em>${tools}</div>${laps}`;
        return `<div><span>${k + 1}.</span><b>${fmt(x.end - x.start)}</b><em>${[L.length ? t('laps.count', { n: L.length }) : '', ...ex].filter(Boolean).join(' · ')}</em>${tools}</div>${laps}`; }).join('')}</div></details></li>`; }).join('')}</ul>
  ${addBtn}<div class="tools"><button class="ghost" data-act="csv">${t('results.exportCsv')}</button><button class="ghost" data-act="copy">${t('results.copy')}</button></div>`;
}

/* ---------- Trial: zones with gates worth points, penalties and a time limit ---------- */
// Zones are set per session in the Setup tab (sessions.trial). A finished passage is one 'trial' row in the
// event log, with its details in `data`; a correction adds a new row whose target is the row it replaces.
// A passage in progress (timer, gates, penalties) lives on the judging phone only, until "Finish".
const GATE_PTS = [3, 5, 10], DEF_GATES = [3, 3, 5, 5, 10, 5], DEF_PEN = 5, DEF_TIME = 120000;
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
const trialsOf = sid => CORE.trialsOf(db.events[sid] || []);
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
  document.querySelectorAll('[data-tleft]').forEach(el => { const l = liveOf(s.id, el.dataset.tleft); if (l) el.textContent = mmss(l.z.time - elapsed(l)); });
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
      : l.st === 'stop' ? `<button class="act go" data-act="tgo" data-id="${r}">${t('btn.start')}</button><button class="act lap" data-act="tpause" data-id="${r}">${t('trial.pause')}</button><button class="act stop" data-act="tfin" data-id="${r}">${t('btn.finish')}</button>`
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

/* ---------- PDF export ----------
   A small PDF writer (A4, Helvetica, lines, circles, one JPEG logo), so the export works offline
   without any library. Text is encoded in WinAnsi (Western European characters). */
// Character widths (1/1000 em) of Helvetica and Helvetica-Bold for codes 32–255 (WinAnsi), from Adobe's AFM files.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,556,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,556,556,333,556,537,278,333,556,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,556,556,556,278,556,500,1000,556,556,333,1000,667,333,1000,556,611,556,556,278,278,500,500,350,556,1000,333,1000,556,333,944,556,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,556,556,333,611,556,278,333,556,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
const CP1252 = { 0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017D: 142, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155, 0x0153: 156, 0x017E: 158, 0x0178: 159, 0x2212: 45, 0x2192: 150, 0x202F: 32 };
const winAnsi = str => { const out = []; for (const ch of String(str)) { const u = ch.codePointAt(0); out.push(u < 128 ? u : (u >= 160 && u <= 255) ? u : CP1252[u] || 63); } return out; };
function makePdf(title) {
  const W = 595.28, A4 = 841.89, pages = [], images = [], f = v => (+v).toFixed(2);
  let ops = null;
  const rgb = hex => { let h = String(hex || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); };
  const P = {
    W, H: A4, A4, pages,   // H: height used to place content (larger while laying out one tall page)
    wrap(i, pre, post) { pages[i].unshift(pre); pages[i].push(post); },
    page() { ops = []; pages.push(ops); },
    goto(i) { ops = pages[i]; },
    width(s, size, bold) { const T = bold ? HELVB : HELV; return winAnsi(s).reduce((a, c) => a + (c >= 32 ? T[c - 32] : 556), 0) * size / 1000; },
    fit(s, size, bold, max) { s = String(s); if (P.width(s, size, bold) <= max) return s; while (s.length > 1 && P.width(s + '…', size, bold) > max) s = s.slice(0, -1); return s + '…'; },
    text(x, y, s, o) {
      o = o || {}; const size = o.size || 10, bold = !!o.bold; s = String(s); if (o.max) s = P.fit(s, size, bold, o.max);
      const w = P.width(s, size, bold), xx = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(o.color || '#14202E')} rg ${f(xx)} ${f(P.H - y)} Td <${winAnsi(s).map(c => c.toString(16).padStart(2, '0')).join('')}> Tj ET`);
      return w;
    },
    rect(x, y, w, h, o) { o = o || {}; ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || .5) + ' w ' : ''}${f(x)} ${f(P.H - y - h)} ${f(w)} ${f(h)} re ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); },
    line(x1, y1, x2, y2, o) { o = o || {}; ops.push(`q ${rgb(o.color || '#999999')} RG ${f(o.lw || .5)} w ${o.dash ? '[' + o.dash.join(' ') + '] 0 d ' : ''}${f(x1)} ${f(P.H - y1)} m ${f(x2)} ${f(P.H - y2)} l S Q`); },
    circle(x, y, r, o) {
      o = o || {}; const k = .5523 * r, c = P.H - y;
      ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || 1) + ' w ' : ''}${f(x + r)} ${f(c)} m ${f(x + r)} ${f(c + k)} ${f(x + k)} ${f(c + r)} ${f(x)} ${f(c + r)} c ${f(x - k)} ${f(c + r)} ${f(x - r)} ${f(c + k)} ${f(x - r)} ${f(c)} c ${f(x - r)} ${f(c - k)} ${f(x - k)} ${f(c - r)} ${f(x)} ${f(c - r)} c ${f(x + k)} ${f(c - r)} ${f(x + r)} ${f(c - k)} ${f(x + r)} ${f(c)} c ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`);
    },
    poly(pts, o) { o = o || {}; ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || 1) + ' w 1 j ' : ''}${pts.map((p, i) => f(p[0]) + ' ' + f(P.H - p[1]) + (i ? ' l' : ' m')).join(' ')}${o.close ? ' h' : ''} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); },
    image(img, x, y, w, h) { let i = images.indexOf(img); if (i < 0) i = images.push(img) - 1; ops.push(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(P.H - y - h)} cm /Im${i} Do Q`); },
    build() {
      const enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
      const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
      const obj = (n, body) => { offs[n] = len; put(n + ' 0 obj\n'); body(); put('\nendobj\n'); };
      const first = 5 + images.length, info = first + pages.length * 2;
      put('%PDF-1.4\n');
      obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
      obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => (first + i * 2) + ' 0 R').join(' ')}] >>`));
      obj(3, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
      obj(4, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
      images.forEach((im, i) => obj(5 + i, () => { put(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`); put(im.bytes); put('\nendstream'); }));
      const xo = images.map((_, i) => `/Im${i} ${5 + i} 0 R`).join(' ');
      pages.forEach((p, i) => {
        obj(first + i * 2, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(A4)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo ? ' /XObject << ' + xo + ' >>' : ''} >> /Contents ${first + i * 2 + 1} 0 R >>`));
        obj(first + i * 2 + 1, () => { const b = enc.encode(p.join('\n')); put(`<< /Length ${b.length} >>\nstream\n`); put(b); put('\nendstream'); });
      });
      const u16 = s => '<FEFF' + [...String(s)].map(c => { const u = c.codePointAt(0); return u > 0xFFFF ? '' : u.toString(16).padStart(4, '0'); }).join('') + '>';
      obj(info, () => put(`<< /Title ${u16(title)} /Producer ${u16(SET.appName)} >>`));
      const xref = len, n = info + 1;
      put(`xref\n0 ${n}\n0000000000 65535 f \n` + Array.from({ length: n - 1 }, (_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
      put(`trailer\n<< /Size ${n} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      const out = new Uint8Array(len); let o = 0; chunks.forEach(c => { out.set(c, o); o += c.length; }); return out;
    }
  };
  return P;
}
// The logo as a JPEG on a white background, for the PDF header.
let logoJpeg = null;
function loadLogo() {
  if (logoJpeg) return logoJpeg;
  logoJpeg = new Promise(res => {
    if (!SET.logo || typeof Image === 'undefined') return res(null);
    const img = new Image();
    img.onload = () => { try { const k = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k)), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
      cv.toBlob(b => b ? b.arrayBuffer().then(a => res({ bytes: new Uint8Array(a), w, h })) : res(null), 'image/jpeg', .92); } catch (e) { res(null); } };
    img.onerror = () => res(null); img.src = SET.logo;
  });
  return logoJpeg;
}

const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min'; };
/* Map picture for the PDF: map tiles (when the network allows) with the tracks and course points
   drawn on top, as one JPEG. Without network the tracks are drawn on a plain background. */
function mapImage(tracks, C, W, H, mg) {
  return new Promise(resolve => {
    const pts = tracks.flatMap(tk => trackStats(tk.pts).xy).concat(C ? C.gates.map(g => [g.lat, g.lon]) : []); if (!pts.length) return resolve(null);
    const X = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z, Y = (lat, z) => { const sn = Math.sin(lat * RAD); return (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * 256 * 2 ** z; };
    const la = pts.map(p => p[0]), lo = pts.map(p => p[1]), la0 = Math.min(...la), la1 = Math.max(...la), lo0 = Math.min(...lo), lo1 = Math.max(...lo);
    // Largest tile zoom where the track fits, then a scale between 1 and 2 so it fills the frame (fill = share of the frame used)
    const fw = W - 2 * mg, fh = H - 2 * mg; let z = Math.min(17, MAP.maxZoom || 17);
    while (z > 1 && (X(lo1, z) - X(lo0, z) > fw || Y(la0, z) - Y(la1, z) > fh)) z--;
    const bw = X(lo1, z) - X(lo0, z), bh = Y(la0, z) - Y(la1, z), k = Math.max(1, Math.min(1.98, bw ? fw / bw : 2, bh ? fh / bh : 2));
    const PX = lon => X(lon, z) * k, PY = lat => Y(lat, z) * k, TS = 256 * k;
    const ox = (PX(lo0) + PX(lo1)) / 2 - W / 2, oy = (PY(la0) + PY(la1)) / 2 - H / 2;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d');
    cx.fillStyle = '#EEF2F6'; cx.fillRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), pal = Object.assign({ accent: '#2A5684', muted: '#55687F', go: '#16794A', stop: '#C33A2F', split: '#8A6A00' }, SET.light || {});
    const overlay = () => {
      tracks.forEach(tk => { const ref = tk.ref || (C && C.refs.includes(tk.riderId)); cx.beginPath(); trackStats(tk.pts).xy.forEach((p, i) => { const px = PX(p[1]) - ox, py = PY(p[0]) - oy; i ? cx.lineTo(px, py) : cx.moveTo(px, py); });
        cx.lineJoin = 'round'; cx.lineCap = 'round'; cx.strokeStyle = '#FFFFFF'; cx.lineWidth = ref ? 9 : 7; cx.globalAlpha = .85; cx.stroke(); cx.globalAlpha = 1; cx.strokeStyle = ref ? pal.accent : pal.muted; cx.lineWidth = ref ? 5 : 3.5; cx.stroke(); });
      if (C) C.gates.forEach(g => { const px = PX(g.lon) - ox, py = PY(g.lat) - oy, lab = gateShort(g.key);
        cx.beginPath(); cx.arc(px, py, 13, 0, 7); cx.fillStyle = g.key === 'start' ? pal.go : g.key === 'finish' ? pal.stop : pal.split; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#FFFFFF'; cx.stroke();
        cx.font = 'bold 24px Helvetica, Arial, sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 6; cx.strokeStyle = '#FFFFFF'; cx.strokeText(lab, px, py - 22); cx.fillStyle = '#14202E'; cx.fillText(lab, px, py - 22); });
    };
    const finish = tiles => { overlay(); try { cv.toBlob(b => b ? b.arrayBuffer().then(a => resolve({ bytes: new Uint8Array(a), w: W, h: H, tiles })) : resolve(null), 'image/jpeg', .86); } catch (e) { resolve(null); } };
    if (!MAP.tiles || navigator.onLine === false) return finish(false);
    const jobs = [], n = 2 ** z;
    for (let tx = Math.floor(ox / TS); tx <= Math.floor((ox + W) / TS); tx++) for (let ty = Math.floor(oy / TS); ty <= Math.floor((oy + H) / TS); ty++) {
      if (ty < 0 || ty >= n) continue;
      const url = MAP.tiles.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty).replace('{s}', 'a').replace('{r}', '');
      jobs.push(new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous'; const tm = setTimeout(() => ok(null), 8000);
        im.onload = () => { clearTimeout(tm); ok({ im, x: tx * TS - ox, y: ty * TS - oy }); }; im.onerror = () => { clearTimeout(tm); ok(null); }; im.src = url; }));
    }
    Promise.all(jobs).then(list => {
      const got = list.filter(Boolean); got.forEach(tl => cx.drawImage(tl.im, Math.floor(tl.x), Math.floor(tl.y), Math.ceil(TS) + 1, Math.ceil(TS) + 1));
      if (got.length) { cx.fillStyle = 'rgba(255,255,255,.18)'; cx.fillRect(0, 0, W, H); }
      try { cx.getImageData(0, 0, 1, 1); } catch (e) { cx.fillStyle = '#EEF2F6'; cx.fillRect(0, 0, W, H); return finish(false); }   // tiles without CORS: plain background
      finish(got.length > 0);
    });
  });
}

// Session report: everything is computed from the same runs as the Results and Analysis tabs.
// It is first laid out on one tall page and shrunk to fit A4; a very large group (text would get
// too small) is laid out again over several pages instead.
async function buildReport(s, opt) {
  const logo = await loadLogo(), C = course(s.id), pal = Object.assign({ accent: '#2A5684', go: '#16794A', stop: '#C33A2F' }, SET.light || {});
  const INK = '#14202E', MUTED = '#5B6B80', LINE = '#D5DEE8', ZEBRA = '#F3F6FA', ACC = pal.accent;
  const fin = R.filter(x => x.end != null && inCat(x.riderId)), byRider = r => fin.filter(x => x.riderId === r).sort((a, b) => a.start - b.start);
  const bestOf = r => Math.min(...byRider(r).map(x => x.end - x.start));
  const riders = [...new Set(fin.map(x => x.riderId))].sort((a, b) => bestOf(a) - bestOf(b));
  const dnfRuns = R.filter(x => x.dnf != null && inCat(x.riderId)), dnfOf = r => dnfRuns.filter(x => x.riderId === r).length, dnfOnly = [...new Set(dnfRuns.map(x => x.riderId))].filter(r => !riders.includes(r));
  const tracks = tracksOf(s.id).filter(tk => tk.pts.length > 1);
  // Visual block of the two map columns: on the left the course map (3/4) above its elevation profile (1/4),
  // on the right the whole activity over the same height.
  const seg = C ? courseSegment(s.id, C) : null, COLW = (595.28 - 2 * 36 - 14) / 2, VIS = 190, CMH = Math.round(VIS * .75), PRH = VIS - CMH - 4, CM = Math.round(1000 * 28.35 / COLW);
  const courseImg = opt.map && seg ? await mapImage([{ pts: seg.pts, riderId: seg.riderId, ref: true }], C, 1000, Math.round(1000 * CMH / COLW), CM) : null;
  const allImg = opt.map && tracks.length ? await mapImage(tracks, C, 1000, Math.round(1000 * (seg ? VIS : CMH) / COLW), CM) : null;
  // CM: 1 cm (28.35 pt) expressed in image pixels
  const title = s.name + ' · ' + fDate(s.date) + (ui.cat ? ' · ' + ui.cat : '');
  const sec = v => num(v / 1000, 2) + ' s', M = 36, FOOT = 40;

  const draw = (P, single) => {
    const CW = P.W - 2 * M, BOTTOM = single ? Infinity : P.A4 - FOOT - 8; let y = M;
    const newPage = () => { P.page(); y = M; };
    let inSide = false;
    const room = h => { if (inSide) return false; if (y + h > BOTTOM) { newPage(); return true; } return false; };
    const heading = (txt, x, w, sub) => { x = x == null ? M : x; w = w || CW; y += 9; P.text(x, y + 7, txt.toUpperCase(), { size: 7.5, bold: true, color: ACC }); if (sub) P.text(x + w, y + 7, sub, { size: 6.5, color: MUTED, align: 'right', max: w - P.width(txt.toUpperCase(), 7.5, true) - 12 }); y += 10; P.line(x, y, x + w, y, { color: ACC, lw: .8 }); y += 3; };
    // Compact table; columns without w share the remaining width. Breaks across pages only in full width.
    const table = (cols, rows, o) => {
      o = o || {}; const x0 = o.x == null ? M : o.x, TW = o.w || CW, rh = o.sub ? 19 : 12.5, free = cols.filter(c => !c.w), fixed = cols.reduce((a, c) => a + (c.w || 0), 0);
      free.forEach(c => { c.w = (TW - fixed) / free.length; });
      // Header labels wrap onto two lines
      const wrap2 = (txt, w) => { const words = String(txt).split(' '); let l1 = ''; while (words.length && P.width((l1 ? l1 + ' ' : '') + words[0], 6.8, true) <= w) l1 += (l1 ? ' ' : '') + words.shift(); if (!l1) l1 = words.shift() || ''; return [l1, words.join(' ')]; };
      const HH = 20, head = () => { P.rect(x0, y, TW, HH, { fill: ZEBRA }); let x = x0; cols.forEach(c => { const [l1, l2] = wrap2(c.label, c.w - 5), tx = c.align === 'right' ? x + c.w - 3 : x + 3;
        if (l2) { P.text(tx, y + 8.2, l1, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); P.text(tx, y + 16.2, l2, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); }
        else P.text(tx, y + 12.4, l1, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); x += c.w; }); y += HH; };
      if (o.x == null) room(rh * 3); head();
      rows.forEach((r, i) => {
        if (o.x == null && room(rh)) head();
        if (o.highlight && o.highlight(i)) P.rect(x0, y, TW, rh, { fill: '#EAF1FA' });
        let x = x0; cols.forEach((c, j) => { const v = r[j], tx = c.align === 'right' ? x + c.w - 3 : x + 3;
          if (v != null && v !== '') P.text(tx, y + 9, v, { size: 8, bold: c.bold || (o.boldCell && o.boldCell(i, j)), color: (o.color && o.color(i, j)) || (c.muted ? MUTED : INK), align: c.align, max: c.w - 4 });
          const sub = o.sub && o.sub(i, j); if (sub) P.text(tx, y + 16, sub, { size: 6, color: MUTED, align: c.align, max: c.w - 4 }); x += c.w; });
        y += rh; P.line(x0, y, x0 + TW, y, { color: LINE, lw: .35 });
      });
      y += 2;
    };
    // Two blocks side by side (single page), or one under the other (several pages)
    const side = (leftW, left, right, est) => {
      // Over several pages too: move to a new page first if the block doesn't fit, then lay out both columns
      if (!single) { room(est); inSide = true; }
      const y0 = y; left(M, leftW); const y1 = y; y = y0; right(M + leftW + 14, CW - leftW - 14); y = Math.max(y, y1); inSide = false;
    };

    newPage();
    // Header
    let tx = M;
    if (logo) { const h = 40, w = h * logo.w / logo.h; P.image(logo, M, y, w, h); tx = M + w + 12; }
    P.text(tx, y + 15, s.name, { size: 15, bold: true, max: M + CW - tx });
    P.text(tx, y + 28, [SET.clubName, fDate(s.date), ui.cat ? t('cat.label') + ' ' + ui.cat : ''].filter(Boolean).join(' · '), { size: 8.5, color: MUTED, max: M + CW - tx });
    if (C) P.text(tx, y + 39, [C.total ? t('gpx.courseLength') + ' ' + metres(C.total) : '', C.lap ? t('gpx.lapLength') + ' ' + metres(C.lap) : ''].filter(Boolean).join(' · '), { size: 8, color: MUTED, max: M + CW - tx });
    y += 48;
    // Trial: ranking, and the trial analysis when the analysis is ticked
    if (trialStats(s)) {
      const c = { P, y, M, CW, INK, MUTED, LINE, ACC, single,
        heading: (txt, yy, sub, x, w) => { y = yy; heading(txt, x, w, sub); return y; }, table: (cols, rows, yy, o) => { y = yy; table(cols, rows, o); return y; }, room: (h, yy) => { y = yy; room(h); return y; } };
      y = trialPdf(s, opt, c) + 6;
      if (!fin.length) return y;
    }
    if (!fin.length) { P.text(M, y + 10, t('analysis.none'), { size: 9, color: MUTED, max: CW }); return y + 20; }

    // Summary
    const top = bestOf(riders[0]), bests = riders.map(bestOf), bestRun = byRider(riders[0]).find(x => x.end - x.start === top), bestSpeed = C ? kmh(runDist(bestRun, C), top) : null;
    const tiles = [[t('analysis.runs'), String(fin.length), nRiders(riders.length)], [t('analysis.sessionBest'), fmt(top), rname(riders[0])], [t('analysis.medianBest'), fmt(med(bests)), t('analysis.medianBestSub')],
      bestSpeed ? [t('analysis.topSpeed'), num(bestSpeed, 1) + ' km/h', t('analysis.onBestRun')] : [t('analysis.spread'), '+' + sec(Math.max(...bests) - top), t('analysis.spreadSub')]];
    const tw = (CW - 18) / 4; tiles.forEach((tl, i) => { const x = M + i * (tw + 6); P.rect(x, y, tw, 36, { stroke: LINE, lw: .7 }); P.text(x + 6, y + 10, tl[0], { size: 6.6, color: MUTED, max: tw - 10 }); P.text(x + 6, y + 23, tl[1], { size: 12, bold: true, max: tw - 10 }); P.text(x + 6, y + 32, tl[2], { size: 6.6, color: MUTED, max: tw - 10 }); });
    y += 40;

    // Ranking
    const cats = catsOf(riders), showCat = cats.length > 0, catRank = showCat && !ui.cat, speed = C && (C.total || C.lap);
    const rc = [{ label: '#', w: 18, align: 'right', bold: true }, { label: t('csv.name'), bold: true }];
    if (showCat) rc.push({ label: t('cat.short'), w: 38, muted: true });
    if (catRank) rc.push({ label: t('export.catRank'), w: 36, align: 'right' });
    rc.push({ label: t('export.runsShort'), w: 34, align: 'right' });
    if (dnfRuns.length) rc.push({ label: t('btn.dnf'), w: 26, align: 'right' });
    rc.push({ label: t('results.best'), w: 46, align: 'right', bold: true }, { label: t('results.avg'), w: 46, align: 'right' }, { label: t('export.slowest'), w: 46, align: 'right', muted: true }, { label: t('export.gap'), w: 46, align: 'right' });
    if (speed) rc.push({ label: t('export.kmh'), w: 40, align: 'right' });
    heading(t('export.ranking'), null, null, ui.cat ? t('export.rankingCat', { cat: ui.cat }) : catRank ? t('export.rankingHelp') : '');
    table(rc, riders.map((r, i) => {
      const v = byRider(r).map(x => x.end - x.start), b = Math.min(...v), row = [String(i + 1), rname(r)];
      if (showCat) row.push(rcat(r));
      if (catRank) row.push(rcat(r) ? String(riders.filter(x => rcat(x) === rcat(r)).indexOf(r) + 1) : '');
      row.push(String(v.length));
      if (dnfRuns.length) row.push(dnfOf(r) ? String(dnfOf(r)) : '');
      row.push(fmt(b), fmt(v.reduce((a, c) => a + c, 0) / v.length), fmt(Math.max(...v)), i ? '+' + sec(b - top) : '');
      if (speed) { const d = runDist(byRider(r).find(x => x.end - x.start === b), C); row.push(d ? num(kmh(d, b), 1) : ''); }
      return row;
    }).concat(dnfOnly.map(r => { const row = ['–', rname(r)]; if (showCat) row.push(rcat(r)); if (catRank) row.push(''); row.push('0', String(dnfOf(r)), t('btn.dnf')); return row; })), { highlight: i => i === 0 });

    // Two maps side by side: the timed course (with its profile) on the left, the whole activity on the right
    const gpsTable = (x, w) => {
      heading(t('export.trackData'), x, w);
      table([{ label: t('export.totalDistance'), align: 'right' }, { label: t('export.totalDuration'), align: 'right' }, { label: t('gpx.climb'), align: 'right' }],
        tracks.map(tk => { const st = trackStats(tk.pts); return [metres(st.dist), st.dur ? fmtDur(st.dur) : '–', Math.round(st.up) + ' m']; }), { x: single || inSide ? x : null, w });
    };
    const mapBox = (img, x, w) => { const h = w * img.h / img.w; if (!single) room(h + 8); P.image(img, x, y, w, h); P.rect(x, y, w, h, { stroke: LINE, lw: .5 }); if (img.tiles) P.text(x + w - 3, y + h - 3, '© OpenStreetMap contributors', { size: 5, color: MUTED, align: 'right' }); y += h + 4; };
    const profilePdf = (x, w, h) => {
      if (!seg || !seg.ele) return;
      if (!single) room(h + 6);
      const L = 30, B = 9, T = 8, ys = seg.prof.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(hi - lo, 5), base = lo - (span - (hi - lo)) / 2;
      const X = dd => x + L + dd / seg.dist * (w - L - 4), Y = v => y + T + (1 - (v - base) / span) * (h - T - B);
      seg.gates.forEach(g => { P.line(X(g.d), y + T - 3, X(g.d), y + h - B, { color: LINE, lw: .5, dash: [2, 2] }); P.text(X(g.d), y + T - 4, gateShort(g.key), { size: 6, bold: true, color: MUTED, align: 'center' }); });
      const line = seg.prof.map(p => [X(p[0]), Y(p[1])]);
      P.poly([[X(0), y + h - B], ...line, [X(seg.dist), y + h - B]], { fill: '#DCE7F3', close: true }); P.poly(line, { stroke: ACC, lw: 1.3 });
      P.line(x + L, y + T - 3, x + L, y + h - B, { color: MUTED, lw: .6 }); P.line(x + L, y + h - B, x + w - 2, y + h - B, { color: MUTED, lw: .6 });
      P.text(x + L - 3, Y(hi) + 2, Math.round(hi) + ' m', { size: 6, color: MUTED, align: 'right' }); P.text(x + L - 3, Y(lo) + 2, Math.round(lo) + ' m', { size: 6, color: MUTED, align: 'right' });
      P.text(x + L, y + h - 2, '0', { size: 6, color: MUTED }); P.text(x + w - 2, y + h - 2, metres(C.total || C.lap || seg.dist), { size: 6, color: MUTED, align: 'right' }); P.text(x + (L + w) / 2, y + h - 2, t('course.axis'), { size: 6, color: MUTED, align: 'center' });
      y += h;
    };
    const left = (x, w) => {
      heading(t('course.title'), x, w);
      if (!seg) { P.text(x, y + 8, t('export.mapNoCourse'), { size: 7, color: MUTED, max: w }); y += 22; return; }
      if (courseImg) mapBox(courseImg, x, w);
      profilePdf(x, w, PRH); y += 4;
      const lines = [[t('course.length'), C.total ? metres(C.total) : C.lap ? metres(C.lap) + ' (' + t('course.lap') + ')' : metres(seg.dist)], ...(seg.ele ? [[t('gpx.climb'), Math.round(seg.up) + ' m'], [t('gpx.descent'), Math.round(seg.down) + ' m']] : []),
        ...Object.keys(C.seg).filter(k => k !== 'total').map(k => { const [a, b] = k.split('>'); return [gateLabel(a) + ' – ' + gateLabel(b), metres(C.seg[k])]; })];
      lines.forEach(([l, v]) => { P.text(x, y + 8, l, { size: 7.5, color: MUTED, max: w - 60 }); P.text(x + w, y + 8, v, { size: 7.5, bold: true, align: 'right' }); y += 10.5; });
      P.text(x, y + 7, t('export.mapLegend'), { size: 6.3, color: MUTED, max: w }); y += 10;
    };
    const right = (x, w) => {
      heading(t('course.activity'), x, w);
      if (allImg) mapBox(allImg, x, w);
      if (opt.track) { y -= 6; gpsTable(x, w); }
    };
    if (opt.map && tracks.length) side((CW - 14) / 2, left, right, 24 + VIS + 4 + (4 + (C ? Object.keys(C.seg).length : 0)) * 10.5 + 14);
    else if (opt.track && tracks.length) gpsTable(M, CW);

    if (opt.analysis) {
      // Every run on one time axis (with the category comparison next to it)
      const allT = fin.map(x => x.end - x.start), lo = Math.min(...allT), hi = Math.max(...allT), pad = Math.max(500, (hi - lo) * .06), a0 = lo - pad, a1 = hi + pad;
      const catsAll = ui.cat ? [] : catsOf(riders);
      const chart = (x, w) => {
        const LX = x + 92, RW = w - 96, X = v => LX + (v - a0) / (a1 - a0) * RW, rowH = 11, ticks = [0, 1, 2, 3].map(i => a0 + (a1 - a0) * (i + .5) / 4);
        heading(t('analysis.everyRun'), x, w, t('export.everyRunShort'));
        let top0 = y;
        const axis = () => { ticks.forEach(v => { P.line(X(v), top0, X(v), y, { color: LINE, lw: .35 }); P.text(X(v), y + 8, fmt(v, 1), { size: 6.5, color: MUTED, align: 'center' }); }); y += 11; };
        if (!single) room(Math.min(riders.length * rowH + 30, 400));
        riders.forEach(r => {
          if (!single && y + rowH + 12 > BOTTOM) { axis(); newPage(); top0 = y; }
          const cy = y + 5.5, rs = byRider(r), b = bestOf(r), avg = rs.reduce((a, q) => a + q.end - q.start, 0) / rs.length;
          P.text(LX - 6, cy + 2.6, rname(r), { size: 7.5, align: 'right', max: 86 });
          P.line(LX, cy, LX + RW, cy, { color: LINE, lw: .35, dash: [1, 2] });
          if (rs.length > 1) P.line(X(avg), cy - 4, X(avg), cy + 4, { color: MUTED, lw: 1.2 });
          rs.forEach(q => { const v = q.end - q.start; if (v === b) P.circle(X(v), cy, 3, { fill: ACC }); else P.circle(X(v), cy, 2.5, { fill: '#FFFFFF', stroke: ACC, lw: 1 }); });
          y += rowH;
        });
        axis();
      };
      const catTable = (x, w) => { heading(t('analysis.byCategory'), x, w); table([{ label: t('cat.label'), bold: true }, { label: t('analysis.ridersCol'), w: 34, align: 'right' }, { label: t('results.best'), w: 44, align: 'right', bold: true }, { label: t('export.typical'), w: 44, align: 'right' }],
        catsAll.map(c => { const rs = riders.filter(r => rcat(r) === c), b = rs.map(bestOf); return [c, String(rs.length), fmt(b[0]), fmt(med(b))]; }), { x: single || inSide ? x : null, w }); };
      if (catsAll.length > 1) side(CW * .64, chart, catTable); else chart(M, CW);

      // Per rider: progress during the session, best sectors, ideal time
      const nS = Math.max(0, ...fin.filter(x => !x.laps.length).map(x => x.splits.length)), multi = riders.some(r => byRider(r).length > 1);
      if (nS || multi) {
        const keys = [...Array(nS + 1).keys()].map(i => [i ? 'split' + i : 'start', i < nS ? 'split' + (i + 1) : 'finish']);
        const secOf = (x, i) => { const b = i ? x.splits[i - 1] : x.start, e = i < nS ? x.splits[i] : x.end; return b != null && e != null && (i < nS ? x.splits.length > i : x.splits.length === nS) ? e - b : null; };
        const tab = riders.map(r => ({ r, v: byRider(r).map(x => x.end - x.start), sec: nS ? keys.map((_, i) => { const v = byRider(r).filter(x => !x.laps.length).map(x => secOf(x, i)).filter(v => v != null); return v.length ? Math.min(...v) : null; }) : [] }));
        const colBest = keys.map((_, i) => Math.min(...tab.map(x => x.sec[i]).filter(v => v != null)));
        const cols = [{ label: t('csv.name'), bold: true }];
        if (multi) cols.push({ label: t('analysis.firstToLast'), w: 58, align: 'right' }, { label: t('analysis.consistency'), w: 52, align: 'right' });
        if (nS) cols.push(...keys.map(([a, b]) => ({ label: gateShort(a) + '–' + gateShort(b) + (C && C.seg[segKey(a, b)] ? ' ' + metres(C.seg[segKey(a, b)]) : ''), w: Math.min(62, (CW - 260) / keys.length), align: 'right' })), { label: t('analysis.ideal'), w: 46, align: 'right' }, { label: t('analysis.gain'), w: 44, align: 'right' });
        heading(t('export.perRider'));
        table(cols, tab.map(({ r, v, sec: sv }) => {
          const row = [rname(r)];
          if (multi) { if (v.length > 1) { const d = v[v.length - 1] - v[0], m = v.reduce((a, b) => a + b, 0) / v.length; row.push((d > 0 ? '+' : d < 0 ? '-' : '') + sec(Math.abs(d)), '± ' + sec(Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length))); } else row.push('–', '–'); }
          if (nS) { const ideal = sv.every(x => x != null) ? sv.reduce((a, b) => a + b, 0) : null, g = ideal != null ? bestOf(r) - ideal : null; row.push(...sv.map(x => x != null ? fmt(x) : '–'), ideal != null ? fmt(ideal) : '–', g > 0 ? '-' + sec(g) : g === 0 ? '0' : '–'); }
          return row;
        }), { boldCell: (i, j) => { const k = j - 1 - (multi ? 2 : 0); return nS && k >= 0 && k < keys.length && tab[i].sec[k] === colBest[k]; } });
        [multi ? t('export.legendConsistency') : '', nS ? t('export.legendSectors') : ''].filter(Boolean).forEach(l => {   // legend, wrapped to the page width
          const words = l.split(' '); let line = '';
          words.forEach(w => { if (line && P.width(line + ' ' + w, 6.5, false) > CW) { P.text(M, y + 7, line, { size: 6.5, color: MUTED }); y += 8.5; line = w; } else line = line ? line + ' ' + w : w; });
          if (line) { P.text(M, y + 7, line, { size: 6.5, color: MUTED }); y += 9; } });
      }

      // Laps (circuit)
      const lapR = riders.filter(r => byRider(r).some(x => x.laps.length));
      if (lapR.length) {
        heading(t('analysis.laps'));
        table([{ label: t('csv.name'), bold: true }, { label: t('export.lapsN'), w: 44, align: 'right' }, { label: t('analysis.bestLap'), w: 58, align: 'right', bold: true }, { label: t('results.avg'), w: 58, align: 'right' }, ...(C && C.lap ? [{ label: 'km/h', w: 40, align: 'right' }] : [])],
          lapR.map(r => { const L2 = byRider(r).flatMap(x => [...x.laps, x.end].map((v, j, arr) => v - (j ? arr[j - 1] : x.start))), b = Math.min(...L2); return [rname(r), String(L2.length), fmt(b), fmt(L2.reduce((a, c) => a + c, 0) / L2.length), ...(C && C.lap ? [num(kmh(C.lap, b), 1)] : [])]; }));
      }
    }

    // Every run, in order: one column per run (in blocks of 8 runs when there are more)
    if (opt.runs) {
      const all = riders.concat(dnfOnly).map(r => ({ r, rs: fin.concat(dnfRuns).filter(x => x.riderId === r).sort((a, c) => a.start - c.start), b: riders.includes(r) ? bestOf(r) : null }));
      const nMax = Math.max(...all.map(x => x.rs.length)), PER = 8, withSub = all.some(x => x.rs.some(v => v.splits.length || v.laps.length));
      for (let c0 = 0; c0 < nMax; c0 += PER) {
        const n = Math.min(PER, nMax - c0), cw = Math.min(62, (CW - 120) / n);
        heading(t('export.allRuns') + (nMax > PER ? ' (' + (c0 + 1) + '–' + (c0 + n) + ')' : ''), null, null, t('export.allRunsHelp'));
        const cell = (x, k) => x.rs[c0 + k];
        table([{ label: t('csv.name'), bold: true }, ...Array.from({ length: n }, (_, k) => ({ label: t('export.runN', { i: c0 + k + 1 }), w: cw, align: 'right' }))],
          all.map(x => [rname(x.r), ...Array.from({ length: n }, (_, k) => { const v = cell(x, k); return !v ? '' : v.dnf != null ? t('btn.dnf') : fmt(v.end - v.start); })]),
          { boldCell: (i, j) => { const v = j && cell(all[i], j - 1); return !!v && v.dnf == null && v.end - v.start === all[i].b; },
            color: (i, j) => { const v = j && cell(all[i], j - 1); return !v ? null : v.dnf != null ? pal.stop : v.end - v.start === all[i].b ? ACC : null; },
            sub: withSub ? (i, j) => { const v = j && cell(all[i], j - 1); if (!v || v.dnf != null) return ''; return v.splits.length ? v.splits.map(sp => fmt(sp - v.start)).join(' · ') : v.laps.length ? t('results.lapsCount', { n: v.laps.length + 1 }) : ''; } : null });
      }
    }
    y += 4; P.text(M, y + 7, t('analysis.basedOn', { runs: nRuns(fin.length) }) + (C ? ' ' + t('analysis.speedFrom') : ''), { size: 6.5, color: MUTED, max: CW }); y += 10;
    return y;
  };

  // One page if the content still reads well when shrunk to A4, otherwise several pages.
  let P = makePdf(title); P.H = 6000;
  const end = draw(P, true), avail = P.A4 - FOOT - 8 - M, k = Math.min(1, avail / (end - M));
  if (k >= .72) {
    const CW = P.W - 2 * M, dx = M * (1 - k) + CW * (1 - k) / 2, dy = P.A4 - M - k * (P.H - M);
    P.wrap(0, `q ${k.toFixed(4)} 0 0 ${k.toFixed(4)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm`, 'Q'); P.H = P.A4;
  } else { P = makePdf(title); draw(P, false); }
  // Footer on every page
  const stamp = new Date().toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }), CW = P.W - 2 * M;
  P.pages.forEach((_, i) => { P.goto(i); P.line(M, P.A4 - 30, M + CW, P.A4 - 30, { color: LINE, lw: .5 }); P.text(M, P.A4 - 19, [SET.clubName, SET.appName].filter(Boolean).join(' · '), { size: 7, color: MUTED }); P.text(P.W / 2, P.A4 - 19, t('export.generated', { date: stamp }), { size: 7, color: MUTED, align: 'center' }); if (P.pages.length > 1) P.text(M + CW, P.A4 - 19, t('export.page', { i: i + 1, n: P.pages.length }), { size: 7, color: MUTED, align: 'right' }); });
  const slug = (s.date + '-' + s.name + (ui.cat ? '-' + ui.cat : '')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return { bytes: P.build(), name: slug + '.pdf', pages: P.pages.length };
}

/* Export tab. The PDF is prepared as soon as the tab opens and again after each change, so that
   "Share" can hand it to the phone straight away (phones only allow sharing right after a tap). */
// Everything the PDF shows: when any of it changes, the PDF is prepared again
const expSig = s => [s.id, s.name, s.date, s.rider_ids.join(','), ui.cat, JSON.stringify(ui.exp), LANG, (db.events[s.id] || []).length, tracksOf(s.id).map(tk => tk.id + tk.riderId + tk.pts.length).join(','), db.riders.map(r => r.id + r.name + (r.category || '') + (r.active === false ? '-' : '')).join(',')].join('|');
function exportView(s) {
  const fin = R.filter(x => x.end != null && inCat(x.riderId)), nS = Math.max(0, ...fin.map(x => x.splits.length)), cats = catsOf(fin.map(x => x.riderId));
  const o = ui.exp, ready = ui.pdf && ui.pdf.sig === expSig(s), hasTracks = tracksOf(s.id).length > 0;
  const box = (k, label, show) => show ? `<label class="check"><input type="checkbox" data-opt="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>` : '';
  const canShare = !!(navigator.canShare && self.File);
  return `${catChips(s)}<div class="hint">${t('export.intro')}</div>
    <div class="checks"><label class="check"><input type="checkbox" checked disabled> ${t('export.ranking')}</label>${box('analysis', t('export.optAnalysis'), true)}${box('map', t('export.optMap'), hasTracks)}${box('track', t('export.optTrack'), hasTracks)}${box('runs', t('export.allRuns'), true)}</div>
    ${hasTracks ? '' : `<div class="note">${t('export.noTrack')}</div>`}
    <div class="tools">${canShare ? `<button class="primary" data-act="pdfshare" ${ready ? '' : 'disabled'}>${ready ? t('export.share') : t('export.preparing')}</button>` : ''}<button class="${canShare ? 'ghost' : 'primary'}" data-act="pdfdown" ${ready ? '' : 'disabled'}>${ready ? t('export.download') : t('export.preparing')}</button></div>
    ${ready ? `<div class="note">${esc(ui.pdf.name)} · ${t('export.pages', { n: ui.pdf.pages })} · ${num(ui.pdf.bytes.length / 1024, 0)} ko</div>` : ''}
    <div class="note">${t('export.privacy')}</div>
    <h2>${t('export.data')}</h2><div class="tools"><button class="ghost" data-act="csv">${t('results.exportCsv')}</button><button class="ghost" data-act="copy">${t('results.copy')}</button></div>`;
}
let pdfBusy = '';
function prepareExport(s) {
  const sig = expSig(s); if ((ui.pdf && ui.pdf.sig === sig) || pdfBusy === sig) return;
  pdfBusy = sig;
  buildReport(s, ui.exp).then(r => { pdfBusy = ''; if (expSig(s) === sig) { ui.pdf = Object.assign(r, { sig }); if (ui.view === 'session' && ui.tab === 'export') render(true); } })
    .catch(e => { pdfBusy = ''; console.error(e); toast(t('export.failed')); });
}
function saveBlob(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

/* ---------- Analysis ---------- */
// Small SVG helpers. Colours come from the theme; one hue per chart, identity is carried by row labels.
function sparkSvg(vals, bestI, w, h) {
  if (vals.length < 2) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), span = (hi - lo) || 1, X = i => 4 + i * (w - 8) / (vals.length - 1), Y = v => 4 + (v - lo) / span * (h - 8);  // faster = higher
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${vals.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>${vals.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === bestI ? 4 : 2.5}" fill="${i === bestI ? 'var(--accent)' : 'var(--surface)'}" stroke="var(--accent)" stroke-width="1.5"><title>${t('analysis.runN', { i: i + 1 })} : ${fmt(v)}</title></circle>`).join('')}</svg>`;
}
function analysis(s) {
  const chips = catChips(s), finAll = R.filter(x => x.end != null), fin = finAll.filter(x => inCat(x.riderId)), tri = trialAnalysis(s);
  if (!fin.length) return `${chips}${tri || `<div class="hint">${t('analysis.none')}</div>`}`;
  const C = course(s.id), riders = [...new Set(fin.map(x => x.riderId))];
  const byRider = r => fin.filter(x => x.riderId === r).sort((a, b) => a.start - b.start);
  const bestOf = r => Math.min(...byRider(r).map(x => x.end - x.start));
  riders.sort((a, b) => bestOf(a) - bestOf(b));
  const top = bestOf(riders[0]), allT = fin.map(x => x.end - x.start), bests = riders.map(bestOf);
  const tile = (l, v, sub) => `<div class="kpi"><span>${l}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const bestRun = byRider(riders[0]).find(x => x.end - x.start === top), bestSpeed = C ? kmh(runDist(bestRun, C), top) : null;
  let h = chips + (tri ? tri + `<h2>${t('tab.chrono')}</h2>` : '') + `<div class="kpis k4">${tile(t('analysis.runs'), fin.length, nRiders(riders.length))}${tile(t('analysis.sessionBest'), fmt(top), esc(rname(riders[0])))}${tile(t('analysis.medianBest'), fmt(med(bests)), t('analysis.medianBestSub'))}${bestSpeed ? tile(t('analysis.topSpeed'), num(bestSpeed, 1) + ' km/h', t('analysis.onBestRun')) : tile(t('analysis.spread'), '+' + num((Math.max(...bests) - top) / 1000, 2) + ' s', t('analysis.spreadSub'))}</div>`;

  // 1. Every run on one time axis
  const lo = Math.min(...allT), hi = Math.max(...allT), pad = Math.max(500, (hi - lo) * .06), a0 = lo - pad, a1 = hi + pad, W = 320, LX = 92, RW = W - LX - 8, rowH = 24;
  const X = v => (LX + (v - a0) / (a1 - a0) * RW).toFixed(1), ticks = [0, 1, 2, 3].map(i => a0 + (a1 - a0) * (i + .5) / 4);
  const H = riders.length * rowH + 22;
  h += `<h2>${t('analysis.everyRun')}</h2><div class="note">${t('analysis.everyRunHelp')}</div><div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('analysis.everyRun')}">
    ${ticks.map(v => `<line x1="${X(v)}" y1="0" x2="${X(v)}" y2="${H - 18}" stroke="var(--line)"/><text x="${X(v)}" y="${H - 5}" text-anchor="middle">${fmt(v, 1)}</text>`).join('')}
    ${riders.map((r, i) => { const y = i * rowH + 12, rs = byRider(r), b = bestOf(r), avg = rs.reduce((a, x) => a + x.end - x.start, 0) / rs.length;
      return `<text x="${LX - 6}" y="${y + 4}" text-anchor="end" class="rl">${esc(rname(r).slice(0, 14))}</text><line x1="${LX}" y1="${y}" x2="${W - 8}" y2="${y}" stroke="var(--line)" stroke-dasharray="2 3"/>
      ${rs.length > 1 ? `<line x1="${X(avg)}" y1="${y - 7}" x2="${X(avg)}" y2="${y + 7}" stroke="var(--muted)" stroke-width="2"><title>${t('results.avg')} ${fmt(avg)}</title></line>` : ''}
      ${rs.map((x, k) => { const v = x.end - x.start, isB = v === b; return `<circle cx="${X(v)}" cy="${y}" r="${isB ? 5 : 4}" fill="${isB ? 'var(--accent)' : 'var(--surface)'}" stroke="var(--accent)" stroke-width="2"><title>${esc(rname(r))} · ${t('analysis.runN', { i: k + 1 })} : ${fmt(v)}</title></circle>`; }).join('')}`; }).join('')}
  </svg></div>`;

  // 2. Gap to the session best
  const gapMax = Math.max(...bests) - top || 1;
  h += `<h2>${t('analysis.gap')}</h2><ul class="bars">${riders.map(r => { const g = bestOf(r) - top, d = C ? runDist(byRider(r).find(x => x.end - x.start === bestOf(r)), C) : null;
    return `<li><span class="bn">${esc(rname(r))}</span><span class="bt"><i style="width:${g ? Math.max(2, g / gapMax * 100).toFixed(1) : 0}%"></i></span><span class="bv">${g ? '+' + num(g / 1000, 2) + ' s' : t('analysis.leader')}${d ? `<small>${num(kmh(d, bestOf(r)), 1)} km/h</small>` : ''}</span></li>`; }).join('')}</ul>`;

  // 3. Progress during the session
  const multi = riders.filter(r => byRider(r).length > 1);
  if (multi.length) h += `<h2>${t('analysis.progress')}</h2><div class="note">${t('analysis.progressHelp')}</div><div class="scroll"><table class="atable"><thead><tr><th>${t('csv.name')}</th><th>${t('analysis.trend')}</th><th>${t('analysis.firstToLast')}</th><th>${t('analysis.consistency')}</th></tr></thead><tbody>${multi.map(r => {
    const v = byRider(r).map(x => x.end - x.start), d = v[v.length - 1] - v[0], m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
    return `<tr><td>${esc(rname(r))}</td><td>${sparkSvg(v, v.indexOf(Math.min(...v)), 96, 28)}</td><td class="${d < 0 ? 'better' : d > 0 ? 'worse' : ''}">${d < 0 ? '▲ ' : d > 0 ? '▼ ' : ''}${d > 0 ? '+' : d < 0 ? '−' : ''}${num(Math.abs(d) / 1000, 2)} s</td><td>±${num(sd / 1000, 2)} s</td></tr>`; }).join('')}</tbody></table></div>`;

  // 4. Sectors (when splits were taken)
  const nS = Math.max(0, ...fin.filter(x => !x.laps.length).map(x => x.splits.length));
  if (nS) {
    const keys = [...Array(nS + 1).keys()].map(i => [i ? 'split' + i : 'start', i < nS ? 'split' + (i + 1) : 'finish']);
    const secOf = (x, i) => { const b = i ? x.splits[i - 1] : x.start, e = i < nS ? x.splits[i] : x.end; return b != null && e != null && (i < nS ? x.splits.length > i : x.splits.length === nS) ? e - b : null; };
    const bestSec = r => keys.map((_, i) => { const v = byRider(r).filter(x => !x.laps.length).map(x => secOf(x, i)).filter(v => v != null); return v.length ? Math.min(...v) : null; });
    const table = riders.map(r => ({ r, sec: bestSec(r) })), colBest = keys.map((_, i) => table.map(x => x.sec[i]).filter(v => v != null).sort((a, b) => a - b));
    const shade = (v, i) => { if (v == null) return ''; const rk = colBest[i].indexOf(v); return rk === 0 ? 's1' : rk === 1 ? 's2' : rk === 2 ? 's3' : ''; };
    h += `<h2>${t('analysis.sectors')}</h2><div class="note">${t('analysis.sectorsHelp')}</div><div class="scroll"><table class="atable sec"><thead><tr><th>${t('csv.name')}</th>${keys.map(([a, b]) => `<th>${esc(gateShort(a))}→${esc(gateShort(b))}${C && C.seg[segKey(a, b)] ? `<small>${metres(C.seg[segKey(a, b)])}</small>` : ''}</th>`).join('')}<th>${t('analysis.ideal')}</th><th>${t('analysis.gain')}</th></tr></thead><tbody>${table.map(({ r, sec }) => {
      const ideal = sec.every(v => v != null) ? sec.reduce((a, b) => a + b, 0) : null, gain = ideal != null ? bestOf(r) - ideal : null;
      return `<tr><td>${esc(rname(r))}</td>${sec.map((v, i) => { const dist = C && C.seg[segKey(keys[i][0], keys[i][1])]; return `<td class="${shade(v, i)}">${v != null ? fmt(v) : '–'}${v != null && dist ? `<small>${num(kmh(dist, v), 1)} km/h</small>` : ''}</td>`; }).join('')}<td>${ideal != null ? fmt(ideal) : '–'}</td><td>${gain > 0 ? '−' + num(gain / 1000, 2) + ' s' : gain === 0 ? '0' : '–'}</td></tr>`; }).join('')}</tbody></table></div>`;
  }

  // 5. Laps (circuit)
  const lapRiders = riders.filter(r => byRider(r).some(x => x.laps.length));
  if (lapRiders.length) h += `<h2>${t('analysis.laps')}</h2><table class="atable"><thead><tr><th>${t('csv.name')}</th><th>${t('analysis.lapTimes')}</th><th>${t('analysis.bestLap')}</th><th>${t('results.avg')}</th></tr></thead><tbody>${lapRiders.map(r => {
    const L2 = byRider(r).flatMap(x => [...x.laps, x.end].map((v, j, arr) => v - (j ? arr[j - 1] : x.start))), b = Math.min(...L2), avg = L2.reduce((a, c) => a + c, 0) / L2.length;
    return `<tr><td>${esc(rname(r))}</td><td>${sparkSvg(L2, L2.indexOf(b), 96, 28)}</td><td>${fmt(b)}${C && C.lap ? `<small>${num(kmh(C.lap, b), 1)} km/h</small>` : ''}</td><td>${fmt(avg)}</td></tr>`; }).join('')}</tbody></table>`;

  // 6. Comparison between categories (age classes)
  const cats = ui.cat ? [] : catsOf(finAll.map(x => x.riderId));
  if (cats.length > 1) {
    const rows = cats.map(c => { const rs = [...new Set(finAll.filter(x => rcat(x.riderId) === c).map(x => x.riderId))], b = rs.map(r => Math.min(...finAll.filter(x => x.riderId === r).map(x => x.end - x.start))).sort((a, b) => a - b);
      return { c, n: rs.length, best: b[0], who: rs.find(r => Math.min(...finAll.filter(x => x.riderId === r).map(x => x.end - x.start)) === b[0]), med: med(b) }; });
    const hasNone = finAll.some(x => !rcat(x.riderId));
    h += `<h2>${t('analysis.byCategory')}</h2><div class="note">${t('analysis.byCategoryHelp')}</div><table class="atable"><thead><tr><th>${t('cat.label')}</th><th>${t('analysis.ridersCol')}</th><th>${t('results.best')}</th><th>${t('analysis.medianBest')}</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.c)}</td><td>${x.n}</td><td>${fmt(x.best)}<small>${esc(rname(x.who))}</small></td><td>${fmt(x.med)}${C && C.total ? `<small>${num(kmh(C.total, x.med), 1)} km/h</small>` : ''}</td></tr>`).join('')}</tbody></table>${hasNone ? `<div class="note">${t('cat.someMissing')}</div>` : ''}`;
  }

  h += `<div class="note">${t('analysis.basedOn', { runs: nRuns(fin.length) })}${C ? ' ' + t('analysis.speedFrom') : ' ' + t('analysis.speedHint')}</div>`;
  return h;
}

/* ---------- sheets ---------- */
function sheet() {
  if (ui.sheet === 'tedit') return trialEditSheet();
  if (ui.sheet === 'dup') { const s = cur(); if (!s) return '';
    return `<div class="veil"><form class="sheet" data-form="dup"><h3>${t('dup.title')}</h3><div class="note">${t('dup.help', { riders: nRiders(s.rider_ids.length) })}</div>
    <div class="field">${t('sheet.name')}<input id="d-name" value="${esc(t('dup.copyName', { name: s.name }))}" autocomplete="off" required></div>
    <div class="field">${t('sheet.date')}<input id="d-date" type="date" value="${today()}"></div>
    <button class="primary" type="submit">${t('dup.create')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`; }
  if (ui.sheet === 'new') return `<div class="veil"><form class="sheet" data-form="new"><h3>${t('sheet.newTitle')}</h3>
    <div class="field">${t('sheet.name')}<input id="n-name" placeholder="${t('sheet.namePlaceholder')}" autocomplete="off"></div>
    <div class="field">${t('sheet.date')}<input id="n-date" type="date" value="${today()}"></div>${kindSelect('n-kind', L.get('kind', 'course'))}${noKindCol ? `<div class="note">${t('kind.needDb')}</div>` : ''}
    <button class="primary" type="submit">${t('sheet.createAndPick')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`;
  if (ui.sheet === 'lapedit') { const x = R.find(q => q.id === ui.runId), L = x ? lapTimes(x) : []; if (L[ui.lapI] == null) return '';
    return `<div class="veil"><form class="sheet" data-form="lapedit"><h3>${t('results.lapTitle', { i: ui.lapI + 1, name: esc(rname(x.riderId)) })}</h3><div class="note">${t('results.lapHelp')}</div>
    <div class="field">${t('lock.time')}<input id="le-time" inputmode="decimal" autocomplete="off" value="${fmt(L[ui.lapI])}" placeholder="0:45.20"></div>
    <button class="primary" type="submit">${t('common.save')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`; }
  if (ui.sheet === 'runedit') { const x = R.find(q => q.id === ui.runId); if (!x) return ''; const k = R.filter(q => q.riderId === x.riderId && q.start <= x.start).length;
    return `<div class="veil"><form class="sheet" data-form="runedit"><h3>${t('lock.editTitle', { i: k, name: esc(rname(x.riderId)) })}</h3>
    <div class="field">${t('lock.time')}<input id="re-time" inputmode="decimal" autocomplete="off" value="${x.end != null ? fmt(x.end - x.start) : ''}" placeholder="1:23.45"></div>
    <button class="primary" type="submit">${t('common.save')}</button>${x.dnf == null ? `<button type="button" class="ghost danger" data-act="runtodnf">${t('lock.toDnf')}</button>` : ''}<button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`; }
  if (ui.sheet === 'runadd') { const s = cur(); if (!s) return '';
    return `<div class="veil"><form class="sheet" data-form="runadd"><h3>${t('lock.addRun')}</h3>
    <div class="field">${t('export.rider')}<select id="ra-rider">${s.rider_ids.map(r => `<option value="${r}">${esc(rname(r))}</option>`).join('')}</select></div>
    <div class="field">${t('lock.time')}<input id="ra-time" inputmode="decimal" autocomplete="off" placeholder="1:23.45"></div>
    <button class="primary" type="submit">${t('common.add')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`; }
  if (ui.sheet === 'rider') { const r = db.riders.find(x => x.id === ui.edit); if (!r) return '';
    return `<div class="veil"><form class="sheet" data-form="rider"><h3>${t('admin.editRider')}</h3>
    <div class="field">${t('admin.fullName')}<input id="r-name" value="${esc(r.name)}" required autocomplete="off"></div>
    <div class="field">${t('admin.group')}<input id="r-grp" value="${esc(r.grp || '')}" list="grp-list" autocomplete="off"></div>
    <div class="field">${t('cat.label')}<input id="r-cat" value="${esc(r.category || '')}" list="cat-list" placeholder="${t('cat.placeholder')}" autocomplete="off"></div>${lists()}
    <button class="primary" type="submit">${t('common.save')}</button><button type="button" class="ghost" data-act="close">${t('common.cancel')}</button></form></div>`; }
  if (ui.sheet === 'nav') { const C = course(ui.sid), g = C && C.gates.find(x => x.key === ui.nav); if (!g) return '';
    return `<div class="veil"><div class="sheet"><h3>${t('nav.title', { point: esc(gateLabel(g.key)) })}</h3><div class="note">${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}</div>
    <div class="navlist">${navLinks(g).map(([k, u]) => `<a class="ghost navlink" href="${esc(u)}" target="_blank" rel="noopener">${t('nav.' + k)}</a>`).join('')}</div>
    <button class="ghost" data-act="copycoords">${t('nav.copy')}</button><button class="primary" data-act="close">${t('common.done')}</button></div></div>`; }
  if (ui.sheet === 'people') { const s = cur(); if (!s) return ''; return `<div class="veil"><div class="sheet"><h3>${t('chrono.peopleBtn')}</h3>
    <div class="field">${t('sheet.addRider')}<input id="q" placeholder="${t('sheet.typeName')}" autocomplete="off"></div><div class="sugg" id="sugg">${sugg('')}</div>
    ${rmChips(s)}<ul class="list">${s.rider_ids.map(r => `<li class="line"><span class="grow">${esc(rname(r))}</span><button data-act="rmrider" data-id="${r}">${t('common.remove')}</button></li>`).join('')}</ul>
    <div class="field">${t('sheet.name')}<input id="e-name" value="${esc(s.name)}" autocomplete="off"></div>
    <div class="field">${t('sheet.date')}<input id="e-date" type="date" value="${esc(s.date)}" ${locked(s) && !isAdmin() ? 'disabled' : ''}></div>${kindSelect('e-kind', kindOf(s) || '')}
    <button class="primary" data-act="close">${t('common.done')}</button>
</div></div>`; }
  return '';
}
// Suggestions for the group and category fields
const lists = () => `<datalist id="grp-list">${[...new Set(db.riders.map(r => r.grp).filter(Boolean))].sort(byNat).map(g => `<option value="${esc(g)}">`).join('')}</datalist><datalist id="cat-list">${[...new Set(db.riders.map(r => r.category).filter(Boolean))].sort(byNat).map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
// Chips to remove a whole group or category from the session's riders
function rmChips(s) {
  const rs = s.rider_ids.map(id => db.riders.find(r => r.id === id)).filter(Boolean);
  const groups = [...new Set(rs.map(r => r.grp).filter(Boolean))].sort(byNat), cats = [...new Set(rs.map(r => r.category).filter(Boolean))].sort(byNat);
  if (!groups.length && !cats.length) return '';
  return `<div class="sugg">${groups.map(g => `<button class="chip rm" data-act="rmgroup" data-id="${esc(g)}">${t('sheet.removeGroup', { group: esc(g) })}</button>`).join('')}${cats.map(c => `<button class="chip rm" data-act="rmcat" data-id="${esc(c)}">${t('sheet.removeGroup', { group: esc(c) })}</button>`).join('')}</div>`;
}
function sugg(q) {
  const s = cur(), n = q.trim().toLowerCase(), pool = db.riders.filter(r => r.active !== false && !s.rider_ids.includes(r.id)), groups = [...new Set(pool.map(r => r.grp).filter(Boolean))].sort();
  const list = pool.filter(r => r.name.toLowerCase().includes(n)).sort((a, b) => a.name.localeCompare(b.name, LOC)).slice(0, n ? 8 : 16);
  let h = list.map(r => `<button class="chip" data-act="addrider" data-id="${r.id}">+ ${esc(r.name)}</button>`).join('');
  if (!n) h = groups.map(g => `<button class="chip add" data-act="addgroup" data-id="${esc(g)}">${t('sheet.addGroup', { group: esc(g) })}</button>`).join('') + [...new Set(pool.map(r => r.category).filter(Boolean))].sort(byNat).map(c => `<button class="chip add" data-act="addcat" data-id="${esc(c)}">${t('sheet.addGroup', { group: esc(c) })}</button>`).join('') + h;
  if (n && !db.riders.some(r => r.active !== false && r.name.toLowerCase() === n)) h += `<button class="chip add" data-act="addnew">${t('sheet.createRider', { name: esc(q.trim()) })}</button>`;
  return h || `<span class="note">${t('sheet.allIn')}</span>`;
}

/* ---------- rendering ---------- */
const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
function render(bg) {
  if (bg && (holding || typing())) { dirty = true; return; }
  if (!configured || (!sb && !db.me)) { app.innerHTML = V.setup(); return; }
  if (ui.view === 'session' && !cur()) ui.view = 'home';
  if (ui.view !== 'login' && ui.view !== 'newpass' && !db.me) ui.view = 'login';
  if (ui.view === 'admin' && !isAdmin()) ui.view = 'home';
  R = ui.view === 'session' ? runsOf(ui.sid) : [];
  const open = new Set([...document.querySelectorAll('details[data-k][open]')].map(d => d.dataset.k));   // keep opened details open across refreshes
  app.innerHTML = V[ui.view]() + sheet();
  open.forEach(k => { const d = document.querySelector(`details[data-k="${k}"]`); if (d) d.open = true; });
  const tb = document.querySelector('.tabs'), sel = tb && tb.querySelector('[aria-selected="true"]');   // keep the open tab visible
  if (sel) { if (sel.offsetLeft + sel.offsetWidth > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = sel.offsetLeft + sel.offsetWidth - tb.clientWidth; else if (sel.offsetLeft < tb.scrollLeft) tb.scrollLeft = sel.offsetLeft; }
  if (ui.view === 'session' && ui.tab === 'gpx') placeMap(cur());
  if (ui.view === 'session' && ui.tab === 'export') prepareExport(cur());
}
let toastT;
// btn: optional {act, label} shown as a button in the toast
function toast(msg, btn, ms) {
  document.querySelectorAll('.toast').forEach(e => e.remove()); clearTimeout(toastT);
  const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status');
  d.innerHTML = '<span>' + esc(msg) + '</span>' + [].concat(btn || []).map(b => `<button data-act="${b.act}" ${b.id ? `data-id="${b.id}"` : ''} class="${b.cls || ''}">${esc(b.label)}</button>`).join(''); document.body.appendChild(d);
  if (ms !== 0) toastT = setTimeout(() => d.remove(), ms || (btn ? 7000 : 5000));
}
const undoBtn = () => ({ act: 'undo', label: t('common.undo') });
const tapTs = () => (downTs && now() - downTs < 1500) ? downTs : now();
const setRiders = (s, ids) => { s.rider_ids = ids; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { rider_ids: ids } }); };
// Removes the session's riders that match; their times stay in the results
function removeRiders(match) { const s = cur(), out = s.rider_ids.filter(id => { const r = db.riders.find(x => x.id === id); return r && match(r); }); if (!out.length) return;
  setRiders(s, s.rider_ids.filter(id => !out.includes(id))); if (db.pend[s.id]) { out.forEach(id => delete db.pend[s.id][id]); save('pend'); } toast(t('toast.ridersRemoved', { riders: nRiders(out.length), n: out.length })); }
const addRider = (name, grp, cat) => { const r = { id: uuid(), name, grp: grp || '', active: true }; if (cat) r.category = cat; db.riders.push(r); save('riders'); queue({ k: 'ins', t: 'riders', row: r }); return r; };
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
let wake = null;
async function keepAwake() { try { if (ui.view === 'session' && 'wakeLock' in navigator && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) {} }

/* ---------- app updates (see sw.js and version.js) ---------- */
let swReg = null, hadController = false, updateFound = false;
function initUpdates() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    reg.addEventListener('updatefound', () => { updateFound = true; });
  }).catch(() => {});
  // A new version has taken over: offer to reload. Every tap is already saved, so reloading loses nothing.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    toast(t('update.ready'), { act: 'reload', label: t('update.reload') }, 0);
  });
}

/* ---------- actions ---------- */
const A = {
  home() { ui.view = 'home'; ui.editSid = null; ui.place = null; ui.sheet = null; ui.multi = false; ui.sel = []; ui.sid = null; subscribeSession(null); if (wake) { try { wake.release(); } catch (e) {} wake = null; } },
  open(d) { ui.view = 'session'; ui.sid = d.id; ui.tab = 'chrono'; ui.multi = false; ui.sel = []; subscribeSession(d.id); pullEvents(d.id); keepAwake(); },
  admin() { ui.view = 'admin'; pullCoaches().then(() => render(true)); if (ui.adminTab === 'live') pullScreens().then(() => render(true)); },
  atab(d) { ui.adminTab = d.id; ui.scrDel = null; if (d.id === 'live') pullScreens().then(() => render(true)); },
  // Live: publish a session on a screen, update what it shows, or cut it (the screen then shows the club logo)
  scrlive(d) { const sc = db.screens.find(x => x.id === d.id); if (!sc) return; const f = screenForm(d.id);
    if (!sc.live && !f.session_id && f.view !== 'message') { toast(t('live.pickSession')); return; }
    return saveScreen(d.id, sc.live ? { live: false } : { ...f, live: true }, t(sc.live ? 'live.cutDone' : 'live.published', { name: sc.name })); },
  scrsave(d) { const sc = db.screens.find(x => x.id === d.id); if (!sc) return; return saveScreen(d.id, screenForm(d.id), t('live.updated', { name: sc.name })); },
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
Object.assign(A, TA);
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
  youth() { const n = $('new-youth').value.trim(), g = $('new-grp').value.trim(), c = $('new-cat').value.trim(); if (!n) return; if (db.riders.some(r => r.active !== false && r.name.toLowerCase() === n.toLowerCase())) { toast(t('toast.riderExists', { name: n })); return; } addRider(n, g, c); render(); $('new-youth').focus(); },
  rider() { const r = db.riders.find(x => x.id === ui.edit); if (!r) return; const p = { name: $('r-name').value.trim() || r.name, grp: $('r-grp').value.trim() }, c = $('r-cat').value.trim();
    if (c || r.category) p.category = c; Object.assign(r, p); save('riders'); queue({ k: 'upd', t: 'riders', id: r.id, patch: p }); ui.sheet = null; render(); toast(t('toast.riderSaved', { name: r.name })); },
  async screen() {
    const id = $('ns-id').value.trim().toLowerCase(), name = $('ns-name').value.trim();
    if (!/^[a-z0-9-]{1,32}$/.test(id)) { toast(t('live.badId')); return; } if (!name) return;
    const { error } = await sb.from('screens').insert({ id, name });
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
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const act = el.dataset.act, r = A[act](el.dataset); dirty = false;
  if (!(r && r.then) && act !== 'pdfshare' && act !== 'pdfdown') render();
  if (ui.sheet === 'people' && /^add/.test(act)) { const q = $('q'); if (q) q.focus(); }
});
document.addEventListener('submit', e => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); F[f.dataset.form](); });
document.addEventListener('input', e => { if (e.target.id === 'q') $('sugg').innerHTML = sugg(e.target.value); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'q') { e.preventDefault(); const b = document.querySelector('#sugg .chip'); if (b) b.click(); } });
// Text files: UTF-8, or Windows-1252 (what Excel often writes for "CSV"), so accented names still match
function readFile(input, cb) { const f = input.files && input.files[0]; if (!f) return; const r = new FileReader();
  r.onload = () => { let txt; try { txt = new TextDecoder('utf-8', { fatal: true }).decode(r.result); } catch (e) { txt = new TextDecoder('windows-1252').decode(r.result); } cb(txt, f.name); };
  r.readAsArrayBuffer(f); input.value = ''; }
/* Riders .csv: name ; group ; category. Exported from the Admin screen, edited (e.g. in Excel), imported back:
   new names are added; for names already in the list, the group and category columns present in the file replace the current ones. */
const csvCell = v => String(v || '').replace(/[;\r\n]/g, ' ').trim();
function exportRiders() {
  const rows = db.riders.filter(r => r.active !== false).sort((a, b) => byNat(a.name, b.name)).map(r => [r.name, r.grp, r.category].map(csvCell).join(';'));
  download(t('admin.ridersFile') + '.csv', [[t('csv.name'), t('admin.group'), t('cat.label')].join(';'), ...rows].join('\r\n'));
}
function importRiders(rows) {
  const by = new Map(db.riders.filter(r => r.active !== false).map(r => [r.name.toLowerCase(), r])); let added = 0, updated = 0, same = 0;
  rows.forEach(c => {
    const r = by.get(c[0].toLowerCase());
    if (!r) { by.set(c[0].toLowerCase(), addRider(c[0], c[1] || '', c[2] || '')); added++; return; }
    const p = {}; if (c.length > 1 && (r.grp || '') !== c[1]) p.grp = c[1]; if (c.length > 2 && (r.category || '') !== c[2]) p.category = c[2];
    if (!Object.keys(p).length) { same++; return; }
    Object.assign(r, p); queue({ k: 'upd', t: 'riders', id: r.id, patch: p }); updated++;
  });
  save('riders'); render(); toast(t('toast.ridersCsv', { added, updated, same }));
}
const csvRows = txt => txt.replace(/^﻿/, '').split(/\r?\n/).map(l => l.split(/[;,\t]/).map(c => c.trim().replace(/^"|"$/g, ''))).filter(r => r[0] && !/^(name|nom|prénom|prenom|vorname)$/i.test(r[0]));
document.addEventListener('change', e => {
  const id = e.target.id, s = cur();
  if (e.target.dataset && e.target.dataset.opt) { ui.exp[e.target.dataset.opt] = e.target.checked; render(); return; }
  if (e.target.dataset && e.target.dataset.z && e.target.dataset.f) { trialChange(e.target); return; }
  if (id === 'lang-pick') { L.set('lang', e.target.value); setLang(e.target.value); e.target.blur(); render(); return; }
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

/* ---------- start-up: load the language files listed in settings.js, then show the app ---------- */
function loadScript(src) { return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => res(); document.head.appendChild(s); }); }
function boot() {
  LANGS = self.CHRONO_LANGS || {};
  setLang(pickLang()); applyTheme();
  setInterval(() => { const n = now(); document.querySelectorAll('[data-start]').forEach(el => { el.textContent = fmt(n - el.dataset.start, 1); }); }, 70);
  setInterval(() => { if (document.visibilityState !== 'visible' || !authed) return; push(); if (ui.view === 'session') pullEvents(ui.sid); }, 8000);
  setInterval(() => { if (document.visibilityState === 'visible' && authed) pull(); }, 60000);
  setInterval(syncClock, 600000);
  setInterval(trialTick, 250);
  render(); initAuth(); initUpdates();
}
const missing = SET.languages.filter(c => !(self.CHRONO_LANGS || {})[c]);
if (missing.length) Promise.all(missing.map(c => loadScript('lang/' + encodeURIComponent(c) + '.js'))).then(boot); else boot();
self.__chrono = { db, ui, A, F, runsOf, render, push, pull, t, parseFit, parseGpx, course, detectRuns, tracksOf, trialsOf, trialRank };   // handy for troubleshooting in the browser console
})();
