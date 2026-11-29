/* Chrono result screen, for a TV, a projector or a Raspberry Pi in kiosk mode.
   screen.html?ecran=ecran1            follows the row "ecran1" of the screens table, chosen in Admin > Live.
   screen.html?source=local            reads live.json next to the page (served by the competition PC), no internet needed.
   screen.html?source=local&file=x.json  another file.     screen.html?logout   signs the screen out.
   Rankings come from core.js (training) or from the ranking published by the competition PC (published_results). */
(() => {
'use strict';

/** @type {Partial<Window['CHRONO_CONFIG']>} */
const CFG = self.CHRONO_CONFIG || {};
const CORE = self.CHRONO_CORE;
try { if (CFG.SUPABASE_URL) CFG.SUPABASE_URL = new URL(String(CFG.SUPABASE_URL).trim()).origin; } catch (e) {}
const SET = Object.assign({ appName: 'Chrono', clubName: '', logo: '', language: 'auto', languages: ['en'], dark: {} }, self.CHRONO_SETTINGS || {});
const Q = new URLSearchParams(location.search);
const SCREEN = (Q.get('ecran') || Q.get('screen') || 'ecran1').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'ecran1';
const LOCAL = Q.get('source') === 'local', FILE = (Q.get('file') || 'live.json').replace(/[^\w.\-\/]/g, '');
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.97.0';
const ROWS = 11;            // rows per page: the layout is sized in vh so that 11 rows always fit
const FRESH_MS = 20000;     // a result this recent is highlighted

const LS = {
  get(k, d) { try { const v = localStorage.getItem('chrono-screen:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('chrono-screen:' + k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------- language (same files as the app) ---------- */
let LANGS = {}, DICT = {}, LOC = 'en';
function setLang() {
  LANGS = self.CHRONO_LANGS || {};
  const avail = SET.languages.filter(c => LANGS[c]); let code = avail[0] || 'en';
  if (SET.language !== 'auto' && LANGS[SET.language]) code = SET.language;
  else for (const l of (navigator.languages || [navigator.language || ''])) { const c = String(l).toLowerCase().split('-')[0]; if (avail.includes(c)) { code = c; break; } }
  DICT = LANGS[code] || {}; LOC = DICT._locale || code; document.documentElement.lang = code;
}
function t(k, p) {
  p = p || {}; let v = DICT[k]; if (v == null) v = (LANGS.en || {})[k]; if (v == null) return k;
  if (typeof v === 'function') return String(v(p));
  if (typeof v === 'object') { let cat = 'other'; try { cat = new Intl.PluralRules(LOC).select(Number(p.n)); } catch (e) {} v = v[cat] != null ? v[cat] : v.other; }
  return String(v).replace(/\{(\w+)\}/g, (m, x) => p[x] != null ? p[x] : m);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hhmm = (d, sec) => { try { return new Date(d).toLocaleTimeString(LOC, sec ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
const byNat = (a, b) => String(a).localeCompare(String(b), LOC, { numeric: true, sensitivity: 'base' });
const mmss = ms => { const v = Math.max(0, Math.round(ms / 1000)); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); };
/** @type {(id: string) => any} */
const $ = id => document.getElementById(id);
const root = $('scr');

function theme() {
  const p = SET.dark || {}, ok = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim());
  const map = { bg: 'bg', surface: 'surface', line: 'line', ink: 'ink', muted: 'muted', accent: 'accent', accentInk: 'accent-ink', go: 'go', stop: 'stop', split: 'split' };
  const css = Object.keys(map).filter(k => ok(p[k])).map(k => '--' + map[k] + ':' + p[k].trim()).join(';');
  const st = document.createElement('style'); st.textContent = ':root{' + css + '}'; document.head.appendChild(st);
  document.title = t('scr.title') + ' · ' + (SET.clubName || SET.appName);
}
const logo = cls => SET.logo ? `<img class="${cls}" src="${esc(String(SET.logo))}" alt="">` : '';

/* ---------- state ---------- */
// screen: the row of the screens table; sess, riders, evs: the session on air; pub: ranking published by the competition PC
const st = Object.assign({ screen: null, sess: null, riders: {}, evs: [], pub: null, local: null, at: 0 }, LS.get('model', {}));
let online = true, phase = 'boot', slide = 0, slideAt = Date.now(), lastSig = '', loginErr = '', busy = false;

/* ---------- what to show: a list of tables, each cut into pages of ROWS rows ---------- */
const rname = id => (st.riders[id] || {}).name || t('scr.unknown');
const rcat = id => (st.riders[id] || {}).category || '';
function computed(view, o) {
  const s = st.sess, evs = st.evs || [], ids = [...new Set([...(s.rider_ids || []), ...evs.filter(e => e.type !== 'void').map(e => e.rider_id)])];
  const cats = [...new Set(ids.map(rcat).filter(Boolean))].sort(byNat), nowMs = Date.now();
  const trial = CORE.trialsOf(evs);
  if (trial.length || s.kind === 'trial') {
    const cols = ['#', t('scr.name'), t('scr.cat'), t('scr.points'), t('scr.pen'), t('scr.time'), t('scr.passages')];
    if (view === 'last') {
      const zn = id => { const z = ((s.trial || {}).zones || []).find(x => x.id === id); return z ? z.name : ''; };
      return [{ name: t('scr.lastPassages'), columns: [t('scr.name'), t('scr.cat'), t('scr.zone'), t('scr.points'), t('scr.pen'), t('scr.time')],
        rows: trial.slice(-(ROWS - 1)).reverse().map(p => ({ c: [rname(p.riderId), rcat(p.riderId), p.zn || zn(p.z), p.pts, p.pen, mmss(p.ms || 0)], fresh: nowMs - p.ts < FRESH_MS })) }];
    }
    const table = (name, list) => ({ name, columns: cols, rows: CORE.trialRank(evs, list).map((x, i) => ({ c: [i + 1, rname(x.r), rcat(x.r), x.pts, x.pen, mmss(x.ms), x.n], fresh: x.ps.some(p => nowMs - p.ts < FRESH_MS) })) });
    return tables(view, o, cats, ids, table);
  }
  const runs = CORE.runsOf(evs).runs, cols = ['#', t('scr.name'), t('scr.cat'), t('scr.best'), t('scr.runs'), t('scr.last')];
  if (view === 'last') {
    const done = runs.filter(x => x.end != null).sort((a, b) => b.end - a.end).slice(0, ROWS - 1), rank = new Map(CORE.timedRank(runs).map((x, i) => [x.r, i + 1]));
    return [{ name: t('scr.lastFinishes'), columns: [t('scr.name'), t('scr.cat'), t('scr.time'), t('scr.rank'), t('scr.at')],
      rows: done.map(x => ({ c: [rname(x.riderId), rcat(x.riderId), CORE.fmt(x.end - x.start), rank.get(x.riderId) || '', hhmm(x.end, true)], fresh: nowMs - x.end < FRESH_MS })) }];
  }
  const table = (name, list) => ({ name, columns: cols, rows: CORE.timedRank(runs, list).map((x, i) => ({ c: [i + 1, rname(x.r), rcat(x.r), CORE.fmt(x.best), x.n, CORE.fmt(x.last)], fresh: nowMs - x.lastEnd < FRESH_MS, best: nowMs - x.lastEnd < FRESH_MS && x.last === x.best })) });
  return tables(view, o, cats, ids, table);
}
function tables(view, o, cats, ids, table) {
  if (view === 'category' && o.category) return [table(o.category, ids.filter(r => rcat(r) === o.category))];
  if (view === 'rotation' && cats.length) return cats.map(c => table(c, ids.filter(r => rcat(r) === c)));
  return [table(t('scr.general'), ids)];
}
// Published ranking (competition PC) or live.json: { title, tables: [{ name, columns: [...], rows: [[...], ...] }] }
function published(payload, view, o) {
  const all = (payload && Array.isArray(payload.tables) ? payload.tables : []).map(x => ({ name: String(x.name || ''), columns: (x.columns || []).map(String), rows: (x.rows || []).map(r => ({ c: [].concat(r).map(v => v == null ? '' : v) })) }));
  if (view === 'category' && o.category) { const m = all.filter(x => x.name.toLowerCase() === String(o.category).toLowerCase()); if (m.length) return m; }
  return all;
}
function model() {
  if (LOCAL) {
    const L = st.local; if (!L) return { kind: 'logo', note: t('scr.waitingFile', { file: FILE }) };
    const sc = L.screen || {}, o = { category: sc.category, rotate_s: sc.rotate_s, message: sc.message };
    if (sc.view === 'message') return { kind: 'message', text: o.message || '' };
    return { kind: 'tables', title: L.title || '', tables: published(L, sc.view, o), rotate: +o.rotate_s || 10, source: t('scr.sourceLocal'), at: L.updated || st.at };
  }
  const sc = st.screen;
  if (!sc || !sc.live) return { kind: 'logo' };
  const o = sc.options || {};
  if (sc.view === 'message') return { kind: 'message', text: o.message || '' };
  if (!st.sess) return { kind: 'logo' };
  const pub = st.pub && st.pub.payload;
  const tb = pub ? published(pub, sc.view, o) : computed(sc.view, o);
  return { kind: 'tables', title: (pub && pub.title) || st.sess.name, tables: tb, rotate: +o.rotate_s || 10, message: o.message || '',
    source: pub ? t('scr.sourceExcel') : t('scr.sourceLive'), at: pub ? Date.parse(st.pub.published_at) || st.at : st.at };
}
function slidesOf(tb, per) {
  const out = [];
  tb.forEach(x => { const n = Math.max(1, Math.ceil(x.rows.length / per)); for (let p = 0; p < n; p++) out.push({ x, p, n }); });
  return out;
}

/* ---------- drawing ---------- */
function head(title, sub) {
  return `<header class="top">${logo('lg')}<div class="ttl"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    <div class="clock" id="clock">${hhmm(Date.now())}</div><i class="dot ${online ? 'on' : 'off'}" title="${esc(online ? t('scr.online') : t('scr.offline'))}"></i></header>`;
}
function foot(m) {
  const bits = [SET.clubName, m && m.source, m && m.at ? t('scr.updated', { time: hhmm(m.at, true) }) : '', online ? '' : t('scr.offline'), LOCAL ? '' : t('scr.screenId', { id: SCREEN })].filter(Boolean);
  return `<footer class="bot">${esc(bits.join(' · '))}</footer>`;
}
function draw() {
  if (phase === 'login') { root.innerHTML = loginView(); return; }
  if (phase === 'denied') { root.innerHTML = `<div class="center">${logo('big')}<p>${esc(t('scr.notScreen'))}</p><button id="out">${esc(t('scr.signOut'))}</button></div>`; return; }
  if (phase === 'setup') { root.innerHTML = `<div class="center">${logo('big')}<p>${esc(t('scr.notConfigured'))}</p></div>`; return; }
  const m = model();
  if (m.kind === 'logo' || (m.kind === 'tables' && !m.tables.length)) {
    root.innerHTML = `<div class="tv idle">${head(SET.clubName || SET.appName, '')}<main class="center">${logo('big')}<p class="muted">${esc(m.note || (phase === 'boot' ? t('scr.loading') : t('scr.idle')))}</p></main>${foot(m)}</div>`; return;
  }
  if (m.kind === 'message') {
    root.innerHTML = `<div class="tv">${head(SET.clubName || SET.appName, '')}<main class="center"><p class="msg">${esc(m.text)}</p></main>${foot(null)}</div>`; return;
  }
  const per = m.message ? ROWS - 1 : ROWS, S = slidesOf(m.tables, per); if (slide >= S.length) slide = 0;   // the banner takes one row
  const cur = S[slide], x = cur.x, rows = x.rows.slice(cur.p * per, (cur.p + 1) * per);
  const sub = [x.name, cur.n > 1 ? t('scr.page', { i: cur.p + 1, n: cur.n }) : ''].filter(Boolean).join(' · ');
  // Column kinds: '#' = position, numbers and times right-aligned, the first text column takes the free width (names)
  const num = c => typeof c === 'number' || /^[\d:.,\s+\-–]*$/.test(String(c));
  const kind = x.columns.map((c, i) => i === 0 && c === '#' ? 'pos' : x.rows.length && x.rows.every(r => num(r.c[i])) ? 'n' : 'txt');
  const nm = kind.indexOf('txt'); if (nm >= 0) kind[nm] = 'nm';
  root.innerHTML = `<div class="tv">${head(m.title, sub)}<main>
    ${m.message ? `<div class="banner">${esc(m.message)}</div>` : ''}
    <table><thead><tr>${x.columns.map((c, i) => `<th class="${kind[i]}">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr class="${r.fresh ? 'fresh' : ''}">${r.c.map((c, i) => `<td class="${kind[i] || ''}">${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td class="muted" colspan="${x.columns.length}">${esc(t('scr.noResults'))}</td></tr>`}</tbody></table></main>
    ${S.length > 1 ? `<div class="pager">${S.map((_, i) => `<i class="${i === slide ? 'on' : ''}"></i>`).join('')}</div>` : ''}${foot(m)}</div>`;
  root.dataset.rotate = String(m.rotate);
}
function loginView() {
  return `<form class="center login" id="login">${logo('big')}<h1>${esc(t('scr.title'))}</h1><p class="muted">${esc(t('scr.loginHelp', { id: SCREEN }))}</p>
    <input id="l-mail" type="email" autocomplete="username" placeholder="${esc(t('scr.email'))}" required value="${esc(LS.get('mail', ''))}">
    <input id="l-pass" type="password" autocomplete="current-password" placeholder="${esc(t('scr.password'))}" required>
    <button type="submit" ${busy ? 'disabled' : ''}>${esc(busy ? t('scr.wait') : t('scr.signIn'))}</button>${loginErr ? `<p class="err">${esc(loginErr)}</p>` : ''}</form>`;
}
// Redraw only when something visible changed (keeps the TV calm), and move through the pages
function tick() {
  const c = $('clock'); if (c) c.textContent = hhmm(Date.now());
  const rot = (+root.dataset.rotate || 10) * 1000;
  if (Date.now() - slideAt >= rot) { slide++; slideAt = Date.now(); lastSig = ''; }
  const sig = JSON.stringify([phase, online, slide, st.at, st.screen && st.screen.updated_at, st.pub && st.pub.seq, (st.evs || []).length, st.local && st.local.updated, Math.floor(Date.now() / 5000)]);
  if (sig !== lastSig) { lastSig = sig; draw(); }
}

/* ---------- local mode: live.json written by the competition PC ---------- */
async function pollLocal() {
  try {
    const res = await fetch(FILE + (FILE.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const j = await res.json(); online = true;
    if (JSON.stringify(j) !== JSON.stringify(st.local)) { st.local = j; st.at = Date.now(); }
  } catch (e) { online = false; }
  phase = 'run';
}

/* ---------- cloud mode: Supabase, read-only screen account ---------- */
let sb = null, chScreen = null, chData = null, dataFor = null, refreshing = false;
const isNet = e => !e || (!e.code && /fetch|network|load failed|timeout|abort/i.test(e.message || ''));
function keep() { LS.set('model', { screen: st.screen, sess: st.sess, riders: st.riders, evs: st.evs, pub: st.pub, at: st.at }); }
async function refresh() {
  if (refreshing) return; refreshing = true;
  try {
    const sr = await sb.from('screens').select('id,name,session_id,view,options,live,updated_at').eq('id', SCREEN).maybeSingle();
    if (sr.error) throw sr.error;
    st.screen = sr.data || null; online = true;
    const sid = st.screen && st.screen.live ? st.screen.session_id : null;
    if (!sid) { st.sess = null; st.evs = []; st.pub = null; subscribeData(null); }
    else {
      const [s, p] = await Promise.all([
        sb.from('sessions').select('id,name,date,kind,rider_ids,trial').eq('id', sid).maybeSingle(),
        sb.from('published_results').select('session_id,payload,seq,source,published_at').eq('session_id', sid).maybeSingle()
      ]);
      if (s.error) throw s.error;
      st.sess = s.data || null; st.pub = p.error ? null : p.data || null;
      if (st.sess && !st.pub) {
        let all = [], from = 0;
        for (;;) {
          const { data, error } = await sb.from('events').select('id,rider_id,type,ts,target,data').eq('session_id', sid).order('created_at').order('id').range(from, from + 999);
          if (error) throw error; all = all.concat(data); if (data.length < 1000) break; from += 1000;
        }
        st.evs = all.map(e => ({ ...e, ts: Number(e.ts) }));
        const need = [...new Set([...(st.sess.rider_ids || []), ...st.evs.map(e => e.rider_id)])].filter(id => !st.riders[id]);
        if (need.length || !Object.keys(st.riders).length) {
          const r = await sb.from('riders').select('id,name,category');
          if (!r.error) st.riders = Object.fromEntries(r.data.map(x => [x.id, { name: x.name, category: x.category || '' }]));
        }
      } else if (!st.sess) st.evs = [];
      subscribeData(sid);
    }
    st.at = Date.now(); keep();
  } catch (e) {
    online = false;
    if (!isNet(e) && /JWT|401|403/.test((e.message || '') + (e.code || ''))) { phase = 'login'; }
  } finally { refreshing = false; if (phase === 'boot') phase = 'run'; lastSig = ''; tick(); }
}
let soonT = null;
const soon = () => { clearTimeout(soonT); soonT = setTimeout(refresh, 400); };
function subscribeScreen() {
  if (chScreen) return;
  chScreen = sb.channel('screen-' + SCREEN)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'screens', filter: 'id=eq.' + SCREEN }, soon)
    .subscribe(s => { if (s === 'SUBSCRIBED') soon(); });
}
function subscribeData(sid) {
  if (dataFor === sid) return;
  if (chData) { sb.removeChannel(chData); chData = null; } dataFor = sid; if (!sid) return;
  chData = sb.channel('screen-data-' + sid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: 'session_id=eq.' + sid }, p => {
      const e = p.new; if (!e || st.pub || (st.evs || []).some(x => x.id === e.id)) return;
      st.evs.push({ id: e.id, rider_id: e.rider_id, type: e.type, ts: Number(e.ts), target: e.target, data: e.data || null });
      if (!st.riders[e.rider_id]) soon(); else { st.at = Date.now(); keep(); tick(); }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'published_results', filter: 'session_id=eq.' + sid }, soon)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sessions', filter: 'id=eq.' + sid }, soon)
    .subscribe();
}
async function signedIn(user) {
  const { data, error } = await sb.from('allowed_users').select('role').eq('user_id', user.id).maybeSingle();
  if (error) { online = !isNet(error); phase = 'run'; tick(); return; }   // offline at start-up: show what was kept
  if (!data || !['screen', 'admin'].includes(data.role)) { phase = 'denied'; lastSig = ''; tick(); return; }
  phase = 'run'; subscribeScreen(); refresh();
}
function loadScript(src) { return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => res(); document.head.appendChild(s); }); }
async function startCloud() {
  const ok = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(CFG.SUPABASE_URL || '') && (CFG.SUPABASE_KEY || '').length > 20;
  if (!ok) { phase = 'setup'; tick(); return; }
  if (!self.supabase) await loadScript(CDN);
  if (!self.supabase) { online = false; phase = 'run'; tick(); setTimeout(() => location.reload(), 60000); return; }   // library not reachable yet
  sb = self.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  if (Q.has('logout')) { try { await sb.auth.signOut(); } catch (e) {} history.replaceState(null, '', location.pathname + '?ecran=' + SCREEN); }
  const { data } = await sb.auth.getSession();
  if (data && data.session) signedIn(data.session.user); else { phase = navigator.onLine === false && st.screen ? 'run' : 'login'; lastSig = ''; tick(); }
  sb.auth.onAuthStateChange((ev, session) => setTimeout(() => {
    if (ev === 'SIGNED_IN' && session && phase !== 'run') signedIn(session.user);
    if (ev === 'SIGNED_OUT') { phase = 'login'; lastSig = ''; tick(); }
  }, 0));
  setInterval(() => { if (phase === 'run') refresh(); }, 30000);   // safety net if a realtime message is missed
  self.addEventListener('online', () => { if (phase === 'run') refresh(); });
  self.addEventListener('offline', () => { online = false; lastSig = ''; tick(); });
}

document.addEventListener('submit', async (/** @type {any} */ e) => {
  if (e.target.id !== 'login') return; e.preventDefault();
  const email = $('l-mail').value.trim().toLowerCase(), password = $('l-pass').value; LS.set('mail', email);
  busy = true; loginErr = ''; draw();
  try { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) loginErr = /invalid login/i.test(error.message) ? t('scr.wrong') : isNet(error) ? t('scr.offline') : error.message; }
  catch (err) { loginErr = t('scr.offline'); }
  busy = false; if (phase === 'login') draw();
});
document.addEventListener('click', (/** @type {any} */ e) => { if (e.target.id === 'out' && sb) sb.auth.signOut(); });
// Hide the mouse pointer; double-click for full screen
let idleT = null;
document.addEventListener('mousemove', () => { document.body.classList.remove('nocursor'); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add('nocursor'), 3000); });
document.addEventListener('dblclick', () => { try { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); } catch (e) {} });
// Keep the display awake
let wake = null;
async function awake() { try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { awake(); if (sb && phase === 'run') refresh(); } });

function boot() {
  setLang(); theme(); awake();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  setInterval(tick, 500);
  if (LOCAL) { pollLocal().then(tick); setInterval(pollLocal, 3000); } else startCloud();
  tick();
}
const missing = SET.languages.filter(c => !(self.CHRONO_LANGS || {})[c]);
if (missing.length) Promise.all(missing.map(c => loadScript('lang/' + encodeURIComponent(c) + '.js'))).then(boot); else boot();
self.__screen = { st, model, draw };   // for troubleshooting in the browser console
})();
