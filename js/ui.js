/* Chrono app, ui.js: Pop-up sheets, rendering, messages (toast) and app updates.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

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
    <div class="field">${t('cat.label')}<input id="r-cat" value="${esc(r.category || '')}" list="cat-list" placeholder="${t('cat.placeholder')}" autocomplete="off"></div>
    <div class="field">${t('gender.label')}${genderSelect('r-gen', r.gender)}</div>${lists()}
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
  const open = new Set([...document.querySelectorAll('details[data-k][open]')].map((/** @type {HTMLDetailsElement} */ d) => d.dataset.k));   // keep opened details open across refreshes
  const W = usesShell(); document.body.classList.toggle('desk', W);
  app.innerHTML = (W ? shell(V[ui.view]()) : V[ui.view]()) + sheet();
  open.forEach(k => { const d = /** @type {HTMLDetailsElement} */ (document.querySelector(`details[data-k="${k}"]`)); if (d) d.open = true; });
  const tb = /** @type {HTMLElement} */ (document.querySelector('.tabs')), sel = /** @type {HTMLElement} */ (tb && tb.querySelector('[aria-selected="true"]'));   // keep the open tab visible
  if (sel) { if (sel.offsetLeft + sel.offsetWidth > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = sel.offsetLeft + sel.offsetWidth - tb.clientWidth; else if (sel.offsetLeft < tb.scrollLeft) tb.scrollLeft = sel.offsetLeft; }
  if (ui.view === 'session' && ui.tab === 'gpx') placeMap(cur());
  if (ui.view === 'session' && ui.tab === 'export') prepareExport(cur());
}
let toastT;
/** A short message at the bottom of the screen.
 * @param {string} msg @param {ToastBtn | ToastBtn[]} [btn] button(s) in the message @param {number} [ms] how long (0 = until closed) */
function toast(msg, btn, ms) {
  document.querySelectorAll('.toast').forEach(e => e.remove()); clearTimeout(toastT);
  const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status');
  d.innerHTML = '<span>' + esc(msg) + '</span>' + [].concat(btn || []).map(b => `<button data-act="${b.act}" ${b.id ? `data-id="${b.id}"` : ''} class="${b.cls || ''}">${esc(b.label)}</button>`).join(''); document.body.appendChild(d);
  if (ms !== 0) toastT = setTimeout(() => d.remove(), ms || (btn ? 7000 : 5000));
}
const undoBtn = () => ({ act: 'undo', label: t('common.undo') });
const tapTs = () => (downTs && now() - downTs < 1500) ? downTs : now();
/** @param {Session} s @param {string[]} ids */
const setRiders = (s, ids) => { s.rider_ids = ids; save('sessions'); queue({ k: 'upd', t: 'sessions', id: s.id, patch: { rider_ids: ids } }); };
// Removes the session's riders that match; their times stay in the results
function removeRiders(match) { const s = cur(), out = s.rider_ids.filter(id => { const r = db.riders.find(x => x.id === id); return r && match(r); }); if (!out.length) return;
  setRiders(s, s.rider_ids.filter(id => !out.includes(id))); if (db.pend[s.id]) { out.forEach(id => delete db.pend[s.id][id]); save('pend'); } toast(t('toast.ridersRemoved', { riders: nRiders(out.length), n: out.length })); }
/** @param {string} name @param {string} [grp] @param {string} [cat] @param {string} [gen] 'F', 'M' or '' @returns {Rider} */
const addRider = (name, grp, cat, gen) => { /** @type {Rider} */ const r = { id: uuid(), name, grp: grp || '', active: true }; if (cat) r.category = cat; if (gen && !noGenderCol) r.gender = gen; db.riders.push(r); save('riders'); queue({ k: 'ins', t: 'riders', row: r }); return r; };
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
