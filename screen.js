/* Chrono result screen, for a TV, a projector or a Raspberry Pi in kiosk mode.
   screen.html?ecran=ecran1            follows the row "ecran1" of the screens table, chosen in Admin > Live.
   screen.html?source=local            reads live.json next to the page (served by the competition PC), no internet needed.
   screen.html?source=local&file=x.json  another file.     screen.html?logout   signs the screen out.
   screen.html?preview=<layout id>&session=<session id>   preview of a display layout (admins, from Admin > Live > Layouts).
   &theme=light | dark   colours for this device (otherwise: the screen's theme in Admin > Live > Screens).
   &text=130   size of the results text in % (otherwise: the screen's setting in Admin > Live > Screens, by default 100).
               On a computer, the + and - keys make it bigger or smaller on this device only (0 goes back).
   &rotate=left | right | none | auto   how to turn the page (otherwise: the screen's setting in Admin > Live > Screens, by default auto).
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
const PREVIEW = Q.get('preview'), PSESSION = Q.get('session');
const LOCAL = Q.get('source') === 'local', FILE = (Q.get('file') || 'live.json').replace(/[^\w.\-\/]/g, '');
const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.97.0';
const ROWS = 12;            // rows per page at the normal text size: the layout is sized in vh so that 12 rows always fit (fewer with bigger text)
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

/** Dark or light, chosen per screen in Admin > Live > Screens (&theme= in the link wins). Colours come from
 *  screen.html (strong contrast, for screens outdoors); the club's accent colour comes from settings.js. */
let themeNow = '';
function screenTheme() {
  const q = Q.get('theme'); if (q === 'light' || q === 'dark') return q;
  const o = (LOCAL ? (st.local && st.local.screen) : st.screen && st.screen.options) || {};
  return o.theme === 'light' ? 'light' : 'dark';
}
function theme() {
  const want = screenTheme(); if (want === themeNow) return; themeNow = want;
  const p = (want === 'light' ? SET.light : SET.dark) || {}, ok = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim());
  const map = { accent: 'accent', accentInk: 'accent-ink', go: 'go', stop: 'stop', split: 'split' };
  const css = Object.keys(map).filter(k => ok(p[k])).map(k => '--' + map[k] + ':' + p[k].trim()).join(';');
  let el = document.getElementById('tv-theme'); if (!el) { el = document.createElement('style'); el.id = 'tv-theme'; document.head.appendChild(el); }
  el.textContent = 'body{' + css + '}';
  document.body.classList.toggle('tv-light', want === 'light'); document.body.classList.toggle('tv-dark', want !== 'light');
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', want === 'light' ? '#DCE3EC' : '#03060C');
  document.title = t('scr.title') + ' · ' + (SET.clubName || SET.appName);
  lastSig = '';
}
const logo = cls => SET.logo ? `<img class="${cls}" src="${esc(String(SET.logo))}" alt="">` : '';

/* ---------- state ---------- */
// screen: the row of the screens table; sess, riders, evs: the session on air; pub: ranking published by the competition PC
const st = Object.assign({ screen: null, sess: null, riders: {}, evs: [], pub: null, local: null, layout: null, at: 0 }, PREVIEW ? {} : LS.get('model', {}));
let online = true, phase = 'boot', slide = 0, slideAt = Date.now(), lastSig = '', loginErr = '', busy = false;

/* ---------- what to show: a list of tables, each cut into pages of ROWS rows ---------- */
const rname = id => (st.riders[id] || {}).name || t('scr.unknown');
const rcat = id => (st.riders[id] || {}).category || '';
const rgen = id => (st.riders[id] || {}).gender || '';
/** Riders of the session on air (in its list or with a tap). */
const sessIds = () => [...new Set([...((st.sess || {}).rider_ids || []), ...(st.evs || []).filter(e => e.type !== 'void').map(e => e.rider_id)])];
const isTrialSess = () => (st.sess && st.sess.kind === 'trial') || CORE.trialsOf(st.evs || []).length > 0;
/** Ranking table of some riders. compact: fewer columns, for a narrow zone. @param {string} name @param {string[]} list @param {boolean} [compact] */
function rankTable(name, list, compact) {
  const evs = st.evs || [], nowMs = Date.now();
  if (isTrialSess()) {
    const rows = CORE.trialRank(evs, list).map((x, i) => ({ c: compact ? [i + 1, rname(x.r), x.pts, x.pen] : [i + 1, rname(x.r), rcat(x.r), x.pts, x.pen, mmss(x.ms), x.n], fresh: x.ps.some(p => nowMs - p.ts < FRESH_MS) }));
    return { name, columns: compact ? ['#', t('scr.name'), t('scr.points'), t('scr.pen')] : ['#', t('scr.name'), t('scr.cat'), t('scr.points'), t('scr.pen'), t('scr.time'), t('scr.passages')], rows };
  }
  const runs = CORE.runsOf(evs).runs;
  const rows = CORE.timedRank(runs, list).map((x, i) => ({ c: compact ? [i + 1, rname(x.r), CORE.fmt(x.best)] : [i + 1, rname(x.r), rcat(x.r), CORE.fmt(x.best), x.n, CORE.fmt(x.last)], fresh: nowMs - x.lastEnd < FRESH_MS }));
  return { name, columns: compact ? ['#', t('scr.name'), t('scr.best')] : ['#', t('scr.name'), t('scr.cat'), t('scr.best'), t('scr.runs'), t('scr.last')], rows };
}
/** Latest finishes (or trial passages) of some riders, newest first. @param {string} name @param {string[]} list @param {boolean} [compact] @param {number} [max] */
function lastTable(name, list, compact, max) {
  const evs = st.evs || [], nowMs = Date.now(), keep = new Set(list), n = max || ROWS - 1, s = st.sess || {};
  if (isTrialSess()) {
    const zn = id => { const z = ((s.trial || {}).zones || []).find(x => x.id === id); return z ? z.name : ''; };
    const ps = CORE.trialsOf(evs).filter(p => keep.has(p.riderId)).slice(-n).reverse();
    return { name, columns: compact ? [t('scr.name'), t('scr.points'), t('scr.pen')] : [t('scr.name'), t('scr.cat'), t('scr.zone'), t('scr.points'), t('scr.pen'), t('scr.time')],
      rows: ps.map(p => ({ c: compact ? [rname(p.riderId), p.pts, p.pen] : [rname(p.riderId), rcat(p.riderId), p.zn || zn(p.z), p.pts, p.pen, mmss(p.ms || 0)], fresh: nowMs - p.ts < FRESH_MS })) };
  }
  const runs = CORE.runsOf(evs).runs, rank = new Map(CORE.timedRank(runs, list).map((x, i) => [x.r, i + 1]));
  const done = runs.filter(x => x.end != null && keep.has(x.riderId)).sort((a, b) => b.end - a.end).slice(0, n);
  return { name, columns: compact ? [t('scr.name'), t('scr.time')] : [t('scr.name'), t('scr.cat'), t('scr.time'), t('scr.rank'), t('scr.at')],
    rows: done.map(x => ({ c: compact ? [rname(x.riderId), CORE.fmt(x.end - x.start)] : [rname(x.riderId), rcat(x.riderId), CORE.fmt(x.end - x.start), rank.get(x.riderId) || '', hhmm(x.end, true)], fresh: nowMs - x.end < FRESH_MS })) };
}
function computed(view, o) {
  const ids = sessIds(), cats = [...new Set(ids.map(rcat).filter(Boolean))].sort(byNat);
  if (view === 'last') return [lastTable(isTrialSess() ? t('scr.lastPassages') : t('scr.lastFinishes'), ids)];
  if (view === 'category' && o.category) return [rankTable(o.category, ids.filter(r => rcat(r) === o.category))];
  if (view === 'rotation' && cats.length) return cats.map(c => rankTable(c, ids.filter(r => rcat(r) === c)));
  return [rankTable(t('scr.general'), ids)];
}
/* ---------- display layouts: zones, each with its own ranking ---------- */
/** Title of a zone (same as in the app's layout editor). @param {LayoutZone} z */
function zoneLabel(z) {
  if (z.title) return z.title;
  if (z.type === 'message') return '';
  if (z.type === 'logo') return '';
  const who = [z.category, z.gender ? t('gender.' + z.gender + 'pl') : ''].filter(Boolean).join(' · ');
  return z.type === 'last' ? (who ? t('lay.lastOf', { who }) : t('scr.lastFinishes')) : (who || t('scr.general'));
}
/** The table a zone shows: computed from the taps, or taken from the published ranking (by title or category). @param {LayoutZone} z @param {boolean} compact */
function zoneTable(z, compact) {
  const pub = LOCAL ? st.local : st.pub && st.pub.payload, title = zoneLabel(z);
  if (pub) {
    const all = published(pub, 'general', {}), want = [z.title, [z.category, z.gender ? t('gender.' + z.gender + 'pl') : ''].filter(Boolean).join(' '), z.category].filter(Boolean).map(x => String(x).toLowerCase());
    const m = all.find(x => want.includes(x.name.toLowerCase())) || (!want.length ? all[0] : null);
    return m ? { ...m, name: title } : { name: title, columns: [''], rows: [], missing: true };
  }
  const all = sessIds(), ids = all.filter(r => (!z.category || rcat(r) === z.category) && (!z.gender || rgen(r) === z.gender));
  const x = z.type === 'last' ? lastTable(title, ids, compact, 30) : rankTable(title, ids, compact);
  if (!x.rows.length) {   // nothing to show: say why when it is the riders' details that are missing
    const noGen = z.gender ? all.filter(r => (!z.category || rcat(r) === z.category) && !rgen(r)).length : 0;
    const noCat = z.category ? all.filter(r => !rcat(r)).length : 0;
    if (noGen) x.hint = t('scr.noGender', { n: noGen }); else if (noCat) x.hint = t('scr.noCategory', { n: noCat });
  }
  return x;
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
    if (L.layout && L.layout.grid) return { kind: 'layout', layout: L.layout, title: L.title || '', rotate: +o.rotate_s || 10, source: t('scr.sourceLocal'), at: L.updated || st.at };
    if (sc.view === 'message') return { kind: 'message', text: o.message || '' };
    return { kind: 'tables', title: L.title || '', tables: published(L, sc.view, o), rotate: +o.rotate_s || 10, source: t('scr.sourceLocal'), at: L.updated || st.at };
  }
  const sc = st.screen;
  if (!sc || !sc.live) return { kind: 'logo' };
  const o = sc.options || {}, pub = st.pub && st.pub.payload;
  if (sc.layout_id && st.layout && st.layout.grid && (st.sess || PREVIEW)) return { kind: 'layout', layout: st.layout, title: (pub && pub.title) || (st.sess ? st.sess.name : st.layout.name), rotate: +o.rotate_s || 10,
    source: PREVIEW ? t('scr.preview') : pub ? t('scr.sourceExcel') : t('scr.sourceLive'), at: pub ? Date.parse(st.pub.published_at) || st.at : st.at };
  if (sc.view === 'message') return { kind: 'message', text: o.message || '' };
  if (!st.sess) return { kind: 'logo' };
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
/** The band at the top: logo, title, status line (club, source, last update, screen), time. */
function head(title, sub, m) {
  return `<header class="top">${logo('lg')}<div class="ttl"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${info(m)}
    <div class="clock" id="clock">${hhmm(Date.now())}</div><i class="dot ${online ? 'on' : 'off'}" title="${esc(online ? t('scr.online') : t('scr.offline'))}"></i></header>`;
}
function info(m) {
  const bits = [SET.clubName, m && m.source, m && m.at ? t('scr.updated', { time: hhmm(m.at, true) }) : '', online ? '' : t('scr.offline'), LOCAL ? '' : t('scr.screenId', { id: SCREEN })].filter(Boolean);
  return `<div class="info">${esc(bits.join(' · '))}</div>`;
}
function draw() {
  if (phase === 'login') { root.innerHTML = loginView(); return; }
  if (phase === 'denied') { root.innerHTML = `<div class="center">${logo('big')}<p>${esc(t('scr.notScreen'))}</p><button id="out">${esc(t('scr.signOut'))}</button></div>`; return; }
  if (phase === 'setup') { root.innerHTML = `<div class="center">${logo('big')}<p>${esc(t('scr.notConfigured'))}</p></div>`; return; }
  const m = model();
  if (m.kind === 'logo' || (m.kind === 'tables' && !m.tables.length)) {
    root.innerHTML = `<div class="tv idle">${head(SET.clubName || SET.appName, '', m)}<main class="center">${logo('big')}<p class="muted">${esc(m.note || (phase === 'boot' ? t('scr.loading') : t('scr.idle')))}</p></main></div>`; return;
  }
  if (m.kind === 'message') {
    root.innerHTML = `<div class="tv">${head(SET.clubName || SET.appName, '', null)}<main class="center"><p class="msg">${esc(m.text)}</p></main></div>`; return;
  }
  if (m.kind === 'layout') { drawLayout(m); return; }
  const fit1 = Math.max(3, Math.floor(ROWS / textScale() + 0.01)), per = m.message ? fit1 - 1 : fit1, S = slidesOf(m.tables, per); if (slide >= S.length) slide = 0;   // the banner takes one row
  const cur = S[slide], x = cur.x, rows = x.rows.slice(cur.p * per, (cur.p + 1) * per);
  const sub = [x.name, cur.n > 1 ? t('scr.page', { i: cur.p + 1, n: cur.n }) : ''].filter(Boolean).join(' · ');
  root.innerHTML = `<div class="tv">${head(m.title, sub, m)}<main>
    ${m.message ? `<div class="banner">${esc(m.message)}</div>` : ''}
    ${tableHtml(x, rows)}</main>
    ${S.length > 1 ? `<div class="pager">${S.map((_, i) => `<i class="${i === slide ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>`;
  root.dataset.rotate = String(m.rotate);
}
/** Positions 1, 2 and 3 in a gold, silver or bronze circle. */
const medal = c => { const m = /^\s*([123])\.?\s*$/.exec(String(c)); return m ? `<span class="medal m${m[1]}">${m[1]}</span>` : esc(c); };
/** A ranking table. Column kinds: '#' = position, numbers and times right-aligned, the first text column takes the free width (names). */
function tableHtml(x, rows) {
  const num = c => typeof c === 'number' || /^[\d:.,\s+\-–]*$/.test(String(c));
  const kind = x.columns.map((c, i) => i === 0 && c === '#' ? 'pos' : x.rows.length && x.rows.every(r => num(r.c[i])) ? 'n' : 'txt');
  const nm = kind.indexOf('txt'); if (nm >= 0) kind[nm] = 'nm';
  return `<table><thead><tr>${x.columns.map((c, i) => `<th class="${kind[i]}">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr class="${r.fresh ? 'fresh' : ''}">${r.c.map((c, i) => `<td class="${kind[i] || ''}">${kind[i] === 'pos' ? medal(c) : esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td class="muted" colspan="${x.columns.length}">${esc(x.missing ? t('scr.noTable', { name: x.name }) : t('scr.noResults'))}${x.hint ? `<small class="hint">${esc(x.hint)}</small>` : ''}</td></tr>`}</tbody></table>`;
}
// Pages of each zone: rows that fit (measured after drawing) and the page shown
/** @type {Record<string, { cap: number, page: number }>} */
const zst = {};
/** The zones of a column, top to bottom (a column saved before 1.20 has a single zone). @param {any} col @returns {{ h: number, zone: any }[]} */
const stackOf = col => col.stack && col.stack.length ? col.stack : [{ h: 1, zone: col.zone || {} }];
/** Heights in pixels when the layout fits the heights to the content ('r0' for a row, '0-1-2' for a zone). @type {Record<string, number>} */
let fitPx = {};
/** Shares a length between items: each gets what it needs if that is less than its share (by weight),
    the others share the rest; what nobody needs is spread by weight. @param {number} total @param {{ w: number, need: number }[]} items */
function fill(total, items) {
  const out = items.map(() => 0); let left = Math.max(0, total), open = items.map((_, i) => i);
  while (open.length) {
    const W = open.reduce((a, i) => a + items[i].w, 0), small = open.filter(i => items[i].need <= left * items[i].w / W);
    if (!small.length) { open.forEach(i => { out[i] = left * items[i].w / W; }); return out; }
    small.forEach(i => { out[i] = items[i].need; left -= items[i].need; }); open = open.filter(i => !small.includes(i));
  }
  const W = items.reduce((a, x) => a + x.w, 0); items.forEach((x, i) => { out[i] += left * x.w / W; });
  return out;
}
/** A display layout: rows, cut into columns, each with its zones from top to bottom.
    depth: 0 for a new drawing, 1 and 2 when drawn again with the heights fitted, 3 with the rows per page measured. */
function drawLayout(m, depth = 0) {
  const g = m.layout.grid || {}, rows = g.rows || [], fit = g.fit !== false, light = screenTheme() === 'light';
  const P = fit ? fitPx : {}, size = (key, w) => P[key] != null ? `flex:0 0 ${Math.floor(P[key])}px` : `flex-grow:${w}`;
  const zone = (z, k, wfrac) => {
    if (z.type === 'message') return `<div class="zn zm" data-k="${k}">${z.title ? `<div class="zh"><b>${esc(z.title)}</b></div>` : ''}<div class="zmsg">${esc(z.message || '')}</div></div>`;
    if (z.type === 'logo') return `<div class="zn zl" data-k="${k}">${logo('zlg')}<div class="zclock" data-clock>${hhmm(Date.now())}</div>${z.title ? `<div class="zsub">${esc(z.title)}</div>` : ''}</div>`;
    const x = zoneTable(z, wfrac * contentW() / textScale() < 1100), S = zst[k] = zst[k] || { cap: 6, page: 0 }, n = Math.max(1, Math.ceil(x.rows.length / S.cap));
    if (S.page >= n) S.page = 0;
    const b = CORE.bands.find(y => y.id === (z.band || g.band));   // colour of the title, chosen per zone in the layout
    return `<div class="zn" data-k="${k}" data-n="${x.rows.length}"${b ? ` style="--band:${light ? b.light : b.dark};--band-ink:#FFFFFF"` : ''}><div class="zh"><b>${esc(x.name)}</b>${n > 1 ? `<small>${t('scr.page', { i: S.page + 1, n })}</small>` : ''}</div>
      <div class="zb">${tableHtml(x, x.rows.slice(S.page * S.cap, (S.page + 1) * S.cap))}</div></div>`;
  };
  root.innerHTML = `<div class="tv">${head(m.title, '', m)}<main class="zones">${rows.map((row, r) => { const sw = row.cols.reduce((a, c) => a + (c.w || 1), 0);
    return `<div class="zr" style="${size('r' + r, row.h || 1)}">${row.cols.map((c, ci) => `<div class="zc" style="flex-grow:${c.w || 1}">${stackOf(c).map((it, k) =>
      `<div class="zs" style="${size(r + '-' + ci + '-' + k, it.h || 1)}">${zone(it.zone || {}, r + '-' + ci + '-' + k, (c.w || 1) / sw)}</div>`).join('')}</div>`).join('')}</div>`; }).join('')}</main></div>`;
  root.dataset.rotate = String(m.rotate);
  // Heights fitted to the content: what each ranking needs (all its rows), measured on the drawn page.
  // A logo or a message keeps the size it has in the layout. Then rows, and the zones of each column, share the height.
  if (fit && depth < 2) {   // measured again once on the fitted page (a hint under an empty ranking can take two lines)
    const main = /** @type {HTMLElement} */ (root.querySelector('.zones')), gap = parseFloat(getComputedStyle(main).rowGap) || 0;
    const need = /** @type {Record<string, number>} */ ({});
    root.querySelectorAll('.zn[data-k]').forEach((/** @type {HTMLElement} */ el) => {
      const body = /** @type {HTMLElement} */ (el.querySelector('.zb')), tb = body && body.querySelector('tbody'), th = body && /** @type {HTMLElement} */ (body.querySelector('thead'));
      if (!body || !tb || !tb.children.length) return;
      const table = /** @type {HTMLElement} */ (body.querySelector('table')), hd = th ? th.offsetHeight : 0, per = (table.offsetHeight - hd) / tb.children.length;
      const all = Math.max(1, +el.dataset.n || 0), shown = tb.children.length;   // when every row is shown, the drawn table is the exact need
      need[el.dataset.k] = el.offsetHeight - body.clientHeight + Math.max(shown >= all ? table.offsetHeight : 0, hd + all * per) + per * 0.3;
    });
    const H = main.clientHeight - gap * Math.max(0, rows.length - 1), hw = rows.reduce((a, x) => a + (x.h || 1), 0);
    const design = (r, c, k) => { const st = stackOf(rows[r].cols[c]), rh = H * (rows[r].h || 1) / hw - gap * (st.length - 1);   // size as drawn in the layout
      return rh * (st[k].h || 1) / st.reduce((a, x) => a + (x.h || 1), 0); };
    const zneed = (r, c, k) => { const key = r + '-' + c + '-' + k; return need[key] != null ? need[key] : design(r, c, k); };
    const rowNeed = rows.map((row, r) => Math.max(...row.cols.map((c, ci) => stackOf(c).reduce((a, _, k) => a + zneed(r, ci, k), 0) + gap * (stackOf(c).length - 1))));
    const rpx = fill(H, rows.map((row, r) => ({ w: row.h || 1, need: rowNeed[r] }))), next = /** @type {Record<string, number>} */ ({});
    rows.forEach((row, r) => { next['r' + r] = rpx[r];
      row.cols.forEach((c, ci) => { const st = stackOf(c), px = fill(rpx[r] - gap * (st.length - 1), st.map((it, k) => ({ w: it.h || 1, need: zneed(r, ci, k) })));
        px.forEach((v, k) => { next[r + '-' + ci + '-' + k] = v; }); }); });
    const moved = Object.keys(next).some(key => Math.abs((fitPx[key] ?? -99) - next[key]) > 2);
    fitPx = next;
    if (moved) { drawLayout(m, depth + 1); return; }
  }
  // How many rows fit in each zone: measured on the drawn page, then drawn again if it changed
  let changed = false;
  root.querySelectorAll('.zn[data-k]').forEach((/** @type {HTMLElement} */ el) => {
    const S = zst[el.dataset.k], body = /** @type {HTMLElement} */ (el.querySelector('.zb')); if (!S || !body) return;
    const tb = /** @type {HTMLElement} */ (body.querySelector('tbody')), th = /** @type {HTMLElement} */ (body.querySelector('thead')), n = tb ? tb.children.length : 0;
    if (!n) return;
    const table = /** @type {HTMLElement} */ (body.querySelector('table')), head = th ? th.offsetHeight : 0, per = (table.offsetHeight - head) / n;
    let cap = Math.max(1, Math.floor((body.clientHeight - head) / per));
    if (table.offsetHeight > body.clientHeight) cap = Math.max(1, Math.min(cap, n - Math.ceil((table.offsetHeight - body.clientHeight) / per)));   // spacing above and below the table
    if (cap !== S.cap && per > 0) { S.cap = cap; changed = true; }
  });
  if (changed && depth < 3) drawLayout(m, 3);
}
function loginView() {
  return `<form class="center login" id="login">${logo('big')}<h1>${esc(t('scr.title'))}</h1><p class="muted">${esc(t('scr.loginHelp', { id: SCREEN }))}</p>
    <input id="l-mail" type="email" autocomplete="username" placeholder="${esc(t('scr.email'))}" required value="${esc(LS.get('mail', ''))}">
    <input id="l-pass" type="password" autocomplete="current-password" placeholder="${esc(t('scr.password'))}" required>
    <button type="submit" ${busy ? 'disabled' : ''}>${esc(busy ? t('scr.wait') : t('scr.signIn'))}</button>${loginErr ? `<p class="err">${esc(loginErr)}</p>` : ''}</form>`;
}
/* ---------- size and orientation ----------
   Sizes in screen.html are in var(--u) (1 % of the height of the page) and var(--w) (1 % of its width).
   A portrait screen shown on a landscape output (a TV turned on its side) is drawn turned by a quarter turn. */
let fitKey = '';
/** Width of the drawn page in pixels (turned or not). */
const contentW = () => parseFloat(root.style.width) || innerWidth;
function wantOrientation() {
  if (LOCAL) { const L = st.local || {}; return (L.screen && L.screen.orientation) || (L.layout && L.layout.orientation) || null; }
  if (PREVIEW) return st.layout ? st.layout.orientation : null;
  return (st.screen && st.screen.orientation) || null;
}
/** How to turn the page: 'auto', 'none', 'right' (clockwise) or 'left'. Set per screen in Admin > Live > Screens; &rotate= in the link wins. */
function turnSetting() {
  const q = Q.get('rotate'); if (q === 'left' || q === 'right' || q === 'none' || q === 'auto') return q;
  const o = (LOCAL ? (st.local && st.local.screen) : st.screen && st.screen.options) || {};
  return ['none', 'right', 'left'].includes(o.turn) ? o.turn : 'auto';
}
/** The display itself is upright (portrait), as the system reports it: a monitor turned in the system settings counts as portrait. */
const displayPortrait = () => { if (screen.width && screen.height && screen.width !== screen.height) return screen.height > screen.width;
  try { return /portrait/.test(screen.orientation.type); } catch (e) { return false; } };
/** Size of the results text, as a factor (1 = normal): &text= in the link, else the screen's setting,
    times what was chosen with the + and - keys on this device. */
function textScale() {
  const q = parseFloat(Q.get('text') || ''), o = (LOCAL ? (st.local && st.local.screen) : st.screen && st.screen.options) || {};
  const pc = q > 0 ? q : +o.text > 0 ? +o.text : 100;
  return Math.min(3, Math.max(0.5, pc / 100 * (+LS.get('textKey', 1) || 1)));
}
self.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
  if (e.target && /** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('input,textarea,select')) return;
  const k = +LS.get('textKey', 1) || 1, n = e.key === '+' || e.key === '=' ? k * 1.1 : e.key === '-' ? k / 1.1 : e.key === '0' ? 1 : null;
  if (n == null) return; LS.set('textKey', Math.round(Math.min(3, Math.max(0.4, n)) * 100) / 100); fit(); tick();
});
function fit() {
  // Turn only when the display sends a picture of the other shape than the screen's orientation
  // (e.g. a TV on its side fed a landscape picture). The window's own shape does not count: a window
  // that is not full screen on an upright monitor is drawn as it is.
  const W = innerWidth, H = innerHeight, want = wantOrientation(), how = turnSetting();
  const turn = how === 'right' || how === 'left' || (how === 'auto' && !!want && (want === 'portrait') !== displayPortrait());
  const cw = turn ? H : W, ch = turn ? W : H, sc = textScale(), key = [cw, ch, turn, how, sc].join('x');
  if (key === fitKey) return; fitKey = key;
  const s = root.style; s.width = cw + 'px'; s.height = ch + 'px';
  s.setProperty('--u', ch / 100 + 'px'); s.setProperty('--w', cw / 100 + 'px'); s.setProperty('--f', ch / 100 * sc + 'px');
  const left = how === 'left';
  s.transformOrigin = 'top left';
  s.transform = turn ? (left ? 'rotate(-90deg) translateX(-100%)' : 'rotate(90deg) translateY(-100%)') : '';
  root.classList.toggle('tall', ch > cw);
  lastSig = ''; Object.values(zst).forEach(z => { z.page = 0; });
}
self.addEventListener('resize', () => { fit(); tick(); });
// Redraw only when something visible changed (keeps the TV calm), and move through the pages
/** @type {string | null | undefined} */
let shownUpd;
function tick() {
  const c = $('clock'); if (c) c.textContent = hhmm(Date.now());
  root.querySelectorAll('[data-clock]').forEach(el => { el.textContent = hhmm(Date.now()); });
  fit(); theme();
  const upd = (st.screen && st.screen.updated_at) || null;   // the screen was changed in Admin > Live: start again from the first page
  if (upd !== shownUpd) { if (shownUpd !== undefined) { slide = 0; slideAt = Date.now(); Object.values(zst).forEach(z => { z.page = 0; }); } shownUpd = upd; }
  const rot = (+root.dataset.rotate || 10) * 1000;
  if (Date.now() - slideAt >= rot) { slide++; slideAt = Date.now(); lastSig = ''; Object.values(zst).forEach(z => { z.page++; }); }
  const sig = JSON.stringify([phase, online, slide, st.at, st.screen && st.screen.updated_at, st.pub && st.pub.seq, (st.evs || []).length, st.local && st.local.updated, st.layout && st.layout.updated_at, fitKey, Math.floor(Date.now() / 5000)]);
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
let sb = null, chScreen = null, chData = null, dataFor = null, refreshing = false, noLay = false, noGen = false;
const isNet = e => !e || (!e.code && /fetch|network|load failed|timeout|abort/i.test(e.message || ''));
function keep() { if (!PREVIEW) LS.set('model', { screen: st.screen, sess: st.sess, riders: st.riders, evs: st.evs, pub: st.pub, layout: st.layout, at: st.at }); }
async function refresh() {
  if (refreshing) return; refreshing = true;
  try {
    if (PREVIEW) st.screen = { id: 'preview', name: '', live: true, session_id: PSESSION || null, layout_id: PREVIEW, view: 'general', options: {} };
    else {
      const sr = await sb.from('screens').select('id,name,session_id,view,options,live,updated_at' + (noLay ? '' : ',orientation,layout_id')).eq('id', SCREEN).maybeSingle();
      if (sr.error && sr.error.code === '42703' && !noLay) { noLay = true; refreshing = false; return refresh(); }   // database before update-1.15.sql
      if (sr.error) throw sr.error;
      st.screen = sr.data || null;
    }
    online = true;
    const lid = st.screen && st.screen.live && st.screen.layout_id;
    if (lid) { const l = await sb.from('layouts').select('id,name,orientation,kind,grid,updated_at').eq('id', lid).maybeSingle(); if (l.error) throw l.error; st.layout = l.data || null; }
    else st.layout = null;
    const sid = st.screen && st.screen.live ? st.screen.session_id : null;
    if (!sid) { st.sess = null; st.evs = []; st.pub = null; subscribeData(null, lid || null); }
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
        {   // riders' names, categories and genders: read again each time (they change in Admin)
          let r = await sb.from('riders').select('id,name,category' + (noGen ? '' : ',gender'));
          if (r.error && r.error.code === '42703' && !noGen) { noGen = true; r = await sb.from('riders').select('id,name,category'); }
          if (!r.error) st.riders = Object.fromEntries(r.data.map(x => [x.id, { name: x.name, category: x.category || '', gender: x.gender || '' }]));
        }
      } else if (!st.sess) st.evs = [];
      subscribeData(sid, lid || null);
    }
    st.at = Date.now(); keep();
    if (!PREVIEW) subscribeScreen();   // also after a start without network, when the realtime channel could not be opened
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
/** Realtime for the session on air (taps, published ranking) and the screen's layout. @param {string | null} sid @param {string | null} lid */
function subscribeData(sid, lid) {
  const key = sid + '|' + lid; if (dataFor === key) return;
  if (chData) { sb.removeChannel(chData); chData = null; } dataFor = key; if (!sid && !lid) return;
  chData = sb.channel('screen-data-' + key);
  if (lid) chData.on('postgres_changes', { event: '*', schema: 'public', table: 'layouts', filter: 'id=eq.' + lid }, soon);
  if (!sid) { chData.subscribe(); return; }
  chData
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
  phase = 'run'; if (!PREVIEW) subscribeScreen(); refresh();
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
