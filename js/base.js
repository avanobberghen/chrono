/* Chrono: training stopwatch for coaches.
   How it works: every tap (start, split, lap, finish, undo) is appended as one row to the "events" log.
   Times are always recomputed from that log. Rows are never modified, so two phones that were offline
   cannot overwrite each other: each one simply sends its rows when the network comes back.

   base.js: Settings, local storage, translations, theme, small helpers and the screen state (ui).
   Everything else builds on this file.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used in the later ones. */
'use strict';

/* ---------- settings, connection and language ---------- */
/** @type {Partial<Window['CHRONO_CONFIG']>} */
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
/** Everything the phone keeps (local storage, key "chrono:<name>"), so the app works offline. @type {Store} */
const db = {
  me: L.get('me', null), riders: L.get('riders', []), sessions: L.get('sessions', []), events: L.get('events', {}),
  gpx: L.get('gpx', {}), outbox: L.get('outbox', []), failed: L.get('failed', []), offset: L.get('offset', 0),
  coaches: L.get('coaches', []), pend: L.get('pend', {}), live: L.get('live', {}), screens: L.get('screens', []), layouts: L.get('layouts', [])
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
/** @param {string} k key in lang/*.js @param {Record<string, any>} [p] values for {placeholders} @returns {string} */
function t(k, p) {
  p = p || {}; let v = DICT[k]; if (v == null) v = (LANGS.en || {})[k]; if (v == null) return k;
  if (typeof v === 'function') return String(v(p));
  if (typeof v === 'object') { let cat = 'other'; try { cat = new Intl.PluralRules(LOC).select(Number(p.n)); } catch (e) {} v = v[cat] != null ? v[cat] : v.other; }
  return String(v).replace(/\{(\w+)\}/g, (m, x) => p[x] != null ? p[x] : m);
}

/* ---------- theme (settings.js) ---------- */
/** Light, dark or auto (the phone's setting): chosen in the profile menu on this device, otherwise settings.js. */
const appMode = () => { const m = L.get('mode', null); return m === 'light' || m === 'dark' || m === 'auto' ? m : (SET.mode || 'auto'); };
function applyTheme() {
  const map = { bg: 'bg', surface: 'surface', line: 'line', ink: 'ink', muted: 'muted', accent: 'accent', accentInk: 'accent-ink', go: 'go', stop: 'stop', split: 'split', lap: 'lap', actInk: 'act-ink' };
  const ok = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$|^rgba?\([\d\s.,%]+\)$/i.test(v.trim());
  const vars = (pal, scheme) => Object.keys(map).filter(k => ok(pal[k])).map(k => '--' + map[k] + ':' + pal[k].trim() + ';').join('') + 'color-scheme:' + scheme + ';';
  const Lt = vars(SET.light || {}, 'light'), Dk = vars(SET.dark || {}, 'dark');
  const mode = appMode();
  const css = mode === 'dark' ? ':root{' + Dk + '}' : mode === 'light' ? ':root{' + Lt + '}' : ':root{' + Lt + '}@media (prefers-color-scheme:dark){:root{' + Dk + '}}';
  const st = /** @type {HTMLStyleElement} */ (document.getElementById && document.getElementById('theme')) || document.createElement('style');
  st.id = 'theme'; st.textContent = css; if (!st.parentNode) (document.head || document.documentElement).appendChild(st);
  const dark = mode === 'dark' || (mode !== 'light' && self.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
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
/** The element with this id. Typed `any`: most are form fields read with .value. @type {(id: string) => any} */
const $ = id => document.getElementById(id);

/* ---------- screen state ---------- */
const ui = { view: db.me ? 'home' : 'login', sid: null, tab: 'chrono', poste: L.get('poste', 'start'), sheet: null, adminTab: 'youth',
  multi: false, sel: [], showArch: false, det: {}, cat: '', exp: { analysis: true, map: true, track: true, runs: false }, pdf: null, loginMode: 'in', undo: null, confirmDel: false, busy: false, tzone: L.get('tzone', null), tedit: null, zdel: null };
const app = $('app');
/** @type {Run[]} */
let R = [];
/** @type {Record<string, number>} */
let ORPH = {};            // runs computed for the open session, taps received before their start
let netOK = navigator.onLine !== false, authed = false, pushing = false;
let holding = false, dirty = false, downTs = 0;

/** The open session. @returns {Session | undefined} */
const cur = () => db.sessions.find(s => s.id === ui.sid);
/** Category of a rider ('' if none). @param {string} id @returns {string} */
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
/** Name of a rider. @param {string} id @returns {string} */
const rname = id => { const r = db.riders.find(r => r.id === id); return r ? r.name : t('riders.unknown'); };
const isAdmin = () => db.me && db.me.role === 'admin';
