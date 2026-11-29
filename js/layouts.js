/* Chrono app, layouts.js: display layouts for the result screens (Admin > Live > Layouts).
   A layout cuts the screen into rows, each cut into columns, and each column into zones stacked from top to bottom
   (col.stack). A zone shows one thing, e.g. the ranking of the U15 girls. Sizes are relative weights (flex),
   changed by dragging the bars. With grid.fit (on unless turned off), the screen gives each zone the height its
   ranking needs: a zone with few riders shrinks, and one with many pages grows.
   Stored in the table layouts (supabase/update-1.15.sql); a screen uses one through screens.layout_id.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

const ZTYPES = ['ranking', 'last', 'message', 'logo'];
/** @returns {LayoutZone} */
const newZone = () => ({ type: 'ranking', category: '', gender: '', title: '' });
/** @returns {LayoutCol} */
const newCol = (w = 1) => ({ w, stack: [{ h: 1, zone: newZone() }] });
/** @returns {Layout} */
const newLayout = () => ({ id: null, name: '', orientation: 'landscape', kind: null, grid: { rows: [{ h: 1, cols: [newCol()] }] } });
/** The zones of a column, top to bottom (a column saved before 1.20 has a single zone in col.zone). @param {LayoutCol} col */
const stackOf = col => col.stack && col.stack.length ? col.stack : [{ h: 1, zone: col.zone || newZone() }];
/** Puts every column of a layout being edited in the stack form. @param {Layout} L */
function normLayout(L) {
  const band = L.grid.band; delete L.grid.band;   // 1.19 had one colour for the whole layout: each zone takes it
  L.grid.rows.forEach(row => row.cols.forEach(col => { col.stack = stackOf(col).map(x => ({ h: x.h || 1, zone: band && !x.zone.band ? { ...x.zone, band } : x.zone })); delete col.zone; }));
  return L;
}
/** Colour of a zone's title band (CORE.bands), or null for the club colour. @param {LayoutZone} z @param {Layout} [L] */
const bandOf = (z, L) => CORE.bands.find(b => b.id === (z.band || (L && L.grid.band))) || null;
let noLayouts = false;   // database not updated for layouts yet (update-1.15.sql)

async function pullLayouts() {
  if (!sb || !authed) return;
  const { data, error } = await sb.from('layouts').select('id,name,orientation,kind,grid,updated_at').order('name');
  if (error) { noLayouts = /42P01|PGRST20[05]/.test(error.code || '') || /layouts/.test(error.message || ''); return; }
  noLayouts = false; db.layouts = data; save('layouts');
}

/** What a zone shows, in a few words (also the default title on the screen). @param {LayoutZone} z */
function zoneLabel(z) {
  if (z.type === 'message') return z.title || t('lay.z.message');
  if (z.type === 'logo') return z.title || t('lay.z.logo');
  if (z.title) return z.title;
  const who = [z.category, z.gender ? t('gender.' + z.gender + 'pl') : ''].filter(Boolean).join(' · ');
  return z.type === 'last' ? (who ? t('lay.lastOf', { who }) : t('scr.lastFinishes')) : (who || t('scr.general'));
}
/** Relative sizes in %, for the editor. @param {{ h?: number, w?: number }[]} list @param {'h' | 'w'} k */
const pcts = (list, k) => { const s = list.reduce((a, x) => a + (x[k] || 1), 0); return list.map(x => Math.round((x[k] || 1) / s * 100)); };
/** Same zone? (row, column, place in the column) @param {number[]} a @param {number[]} b */
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** The grid drawn as boxes. @param {Layout} L @param {boolean} edit with selection and drag bars */
function gridHtml(L, edit) {
  const rows = L.grid.rows, on = edit ? zsels() : [];
  const bar = (cls, a) => edit ? `<div class="hdl ${cls}" ${a} title="${t('lay.drag')}"></div>` : '';
  const cell = (it, r, c, k) => { const z = it.zone, tag = edit ? 'button' : 'div', band = z.type === 'ranking' || z.type === 'last' ? bandOf(z, L) : null;
    return `<${tag} class="lcell z-${z.type}${on.some(x => same(x, [r, c, k])) ? ' sel' : ''}" style="flex-grow:${it.h || 1}${band ? ';--band:' + band.dark : ''}"${edit ? ` data-act="zsel" data-r="${r}" data-c="${c}" data-k="${k}"` : ''}><b>${esc(zoneLabel(z))}</b>${edit ? `<small>${t('lay.z.' + z.type)}</small>` : ''}</${tag}>`; };
  return `<div class="lgrid o-${L.orientation}${edit ? ' edit' : ''}" ${edit ? 'id="lay-canvas"' : ''}>${rows.map((row, r) =>
    `${r ? bar('h', `data-r="${r - 1}"`) : ''}<div class="lrow" data-r="${r}" style="flex-grow:${row.h || 1}">${row.cols.map((col, c) =>
      `${c ? bar('v', `data-r="${r}" data-c="${c - 1}"`) : ''}<div class="lcol" data-r="${r}" data-c="${c}" style="flex-grow:${col.w || 1}">${stackOf(col).map((it, k) =>
        `${k ? bar('s', `data-r="${r}" data-c="${c}" data-k="${k - 1}"`) : ''}${cell(it, r, c, k)}`).join('')}</div>`).join('')}</div>`).join('')}</div>`;
}

/** Colour of the title of the chosen zone(s): the club colour, or one of CORE.bands. Each swatch shows its two shades
    (dark screens on the left, light screens on the right), since the theme is chosen per screen. @param {LayoutZone} z */
function bandPicker(z) {
  const cur = bandOf(z) ? z.band : '';
  const sw = (b, label) => { const on = String(cur === (b ? b.id : ''));
    return `<button type="button" class="sw${b ? '' : ' club'}" role="radio" aria-pressed="${on}" aria-checked="${on}" title="${esc(label)}" aria-label="${esc(label)}" data-act="layband" data-id="${b ? b.id : ''}"${b ? ` style="--c:${b.dark};--c2:${b.light}"` : ''}></button>`; };
  return `<div class="field">${t('lay.band')}<div class="swatches" role="radiogroup" aria-label="${esc(t('lay.band'))}">${sw(null, t('band.club'))}${CORE.bands.map(b => sw(b, t('band.' + b.id))).join('')}</div></div>`;
}
/** Admin > Live > Layouts: the list, or the editor when one is open. */
function layoutsView() {
  if (noScreens || noLayouts) return `<div class="hint lock on">${t('lay.needDb')}</div>`;
  if (ui.lay) return layoutEditor(ui.lay);
  const used = id => db.screens.filter(x => x.layout_id === id).map(x => x.name);
  // One card per layout: name, what it is for and which screens use it, the zones, then the actions
  const card = L => { const u = used(L.id);
    return `<div class="zcard lay"><div class="lhead"><b>${esc(L.name)}</b>
      <div class="lmeta"><span class="tag">${t('lay.o.' + L.orientation)}</span><span class="tag">${L.kind ? t('kind.' + L.kind) : t('lay.anyKind')}</span>${L.grid.fit === false ? '' : `<span class="tag">${t('lay.fitTag')}</span>`}</div>
      ${u.length ? `<small>${esc(t('lay.usedBy', { names: u.join(', ') }))}</small>` : ''}</div>
    ${gridHtml(L, false)}
    <div class="ltools"><button class="primary" data-act="layedit" data-id="${L.id}">${t('lay.edit')}</button><button class="ghost" data-act="laydup" data-id="${L.id}">${t('dup.button')}</button>
      <span class="grow"></span><button class="ghost danger" data-act="laydel" data-id="${L.id}">${t(ui.layDel === L.id ? 'live.confirmDelete' : 'results.delete')}</button></div></div>`; };
  return `<div class="note">${t('lay.help')}</div><div class="tools"><button class="primary" data-act="laynew">+ ${t('lay.new')}</button></div>
    <div class="lays">${db.layouts.map(card).join('') || `<div class="hint">${t('lay.none')}</div>`}</div>`;
}

/** @param {Layout} L */
function layoutEditor(L) {
  const { r, c, k, row, col, it } = zsel(), z = it.zone, st = col.stack;
  const many = zsels().length, all = countZones(L);
  const cats = [...new Set(db.riders.map(x => x.category).filter(Boolean).concat(z.category ? [z.category] : []))].sort(byNat);
  const kinds = ['', ...KINDS];
  const ss = [...db.sessions].filter(s => !s.archived).sort((a, b) => a.date < b.date ? 1 : -1);
  const num = (id, label, v, off) => `<label class="field">${label}<input id="${id}" type="number" min="5" max="95" inputmode="numeric" value="${v}" ${off ? 'disabled' : ''}></label>`;
  return `<div class="led">
    <div class="ledtop">
      <label class="field grow">${t('lay.name')}<input id="lay-name" value="${esc(L.name)}" placeholder="${t('lay.namePh')}" autocomplete="off"></label>
      <div class="field">${t('lay.orientation')}<div class="seg">${['landscape', 'portrait'].map(o => `<button aria-pressed="${L.orientation === o}" data-act="layori" data-id="${o}">${t('lay.o.' + o)}</button>`).join('')}</div></div>
      <label class="field">${t('lay.kind')}<select id="lay-kind">${kinds.map(k => `<option value="${k}" ${(L.kind || '') === k ? 'selected' : ''}>${k ? t('kind.' + k) : t('lay.anyKind')}</option>`).join('')}</select></label>
    </div>
    <div class="ledopts"><label class="check"><input type="checkbox" id="lay-fit" ${L.grid.fit === false ? '' : 'checked'}><span><b>${t('lay.fit')}</b><small>${t('lay.fitHelp')}</small></span></label></div>
    <div class="ledmain">
      <div class="ledcanvas">${gridHtml(L, true)}<div class="note">${t('lay.canvasHelp')}</div></div>
      <div class="ledside">
        <div class="tools"><button class="ghost" data-act="zaddcol">${t('lay.addCol')}</button><button class="ghost" data-act="zaddbelow">${t('lay.addBelow')}</button><button class="ghost" data-act="zaddrow">${t('lay.addRow')}</button>
          <button class="ghost" data-act="zeven">${t('lay.even')}</button><button class="ghost danger" data-act="zdelz" ${many >= all ? 'disabled' : ''}>${t(many > 1 ? 'lay.delZones' : 'lay.delZone', { n: many })}</button></div>
        <div class="note">${t('lay.addHelp')}</div>
        <h2>${many > 1 ? t('lay.zonesN', { n: many }) : t('lay.zone')}${many > 1 ? ` <button class="linkish" data-act="zone1">${t('lay.selOne')}</button>` : ''}</h2>
        <div class="zrow">${num('z-w', t('lay.width'), pcts(row.cols, 'w')[c], row.cols.length < 2)}${num('z-h', t('lay.height'), pcts(L.grid.rows, 'h')[r], L.grid.rows.length < 2)}</div>
        ${st.length > 1 ? `<div class="zrow">${num('z-s', t('lay.heightInCol'), pcts(st, 'h')[k], false)}<span></span></div>` : ''}
        ${many > 1 ? `<div class="note">${t('lay.manyHelp')}</div>` : ''}
        <label class="field">${t('lay.ztype')}<select id="z-type">${ZTYPES.map(x => `<option value="${x}" ${z.type === x ? 'selected' : ''}>${t('lay.z.' + x)}</option>`).join('')}</select></label>
        ${z.type === 'ranking' || z.type === 'last' ? bandPicker(z) : ''}
        ${z.type === 'ranking' || z.type === 'last' ? `<div class="zrow"><label class="field">${t('cat.label')}<select id="z-cat"><option value="">${t('cat.all')}</option>${cats.map(x => `<option value="${esc(x)}" ${x === z.category ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="field">${t('gender.label')}<select id="z-gen">${['', 'F', 'M'].map(g => `<option value="${g}" ${g === (z.gender || '') ? 'selected' : ''}>${g ? t('gender.' + g + 'pl') : t('gender.all')}</option>`).join('')}</select></label></div>` : ''}
        ${z.type === 'message' && many < 2 ? `<label class="field">${t('live.message')}<input id="z-msg" value="${esc(z.message || '')}" maxlength="140" placeholder="${t('live.messageHint')}"></label>` : ''}
        ${many > 1 ? '' : `<label class="field">${t('lay.ztitle')}<input id="z-title" value="${esc(z.title || '')}" placeholder="${esc(zoneLabel({ ...z, title: '' }))}" autocomplete="off"></label>
        <div class="note">${t('lay.titleHelp')}</div>`}
      </div>
    </div>
    <div class="tools ledbar"><button class="primary" data-act="laysave">${t('common.save')}</button><button class="ghost" data-act="layclose">${t('common.cancel')}</button>
      ${L.id ? `<label class="field inline-f">${t('lay.previewWith')}<select id="lay-psid">${ss.map(s => `<option value="${s.id}">${esc(s.name)} · ${fDate(s.date)}</option>`).join('')}</select></label><button class="ghost" data-act="laypreview">${t('lay.preview')}</button>` : `<span class="note">${t('lay.saveToPreview')}</span>`}</div>
  </div>`;
}

/* ---------- editing (actions are merged into A in actions.js) ---------- */
/** @param {Layout} L */
const countZones = L => L.grid.rows.reduce((a, row) => a + row.cols.reduce((b, col) => b + stackOf(col).length, 0), 0);
/** Is there such a zone? @param {number[]} at */
const zoneAt = ([r, c, k]) => { const L = ui.lay, row = L && L.grid.rows[r], col = row && row.cols[c]; return !!(col && col.stack[k]); };
/** The selected zone (the one clicked last). */
function zsel() {
  const L = ui.lay; if (!zoneAt(ui.zs || [])) ui.zs = [0, 0, 0];
  const [r, c, k] = ui.zs, row = L.grid.rows[r], col = row.cols[c]; return { L, r, c, k, row, col, it: col.stack[k] };
}
/** Every chosen zone as [row, column, place in the column], the one clicked last first. Ctrl (or ⌘ on a Mac) + click chooses several. @returns {number[][]} */
function zsels() {
  const p = ui.zs || [0, 0, 0];
  return [p, ...(ui.zm || []).filter(x => !same(x, p))].filter(zoneAt);
}
/** Shares of a list of sizes (they add up to 1). @param {number[]} ws */
const shares = ws => { const s = ws.reduce((a, x) => a + x, 0); return ws.map(x => x / s); };
/** Sizes after giving some items the shares wanted; the other items share what is left, keeping their proportions.
    null when it cannot be done (nothing left to give or take). @param {number[]} ws @param {Record<number, number>} want */
function withShares(ws, want) {
  const idx = Object.keys(want).map(Number), rest = ws.map((_, i) => i).filter(i => !(i in want));
  idx.forEach(i => { want[i] = Math.min(0.95, Math.max(0.03, want[i])); });
  const sum = idx.reduce((a, i) => a + want[i], 0); if (!rest.length || sum > 0.97) return null;
  const O = rest.reduce((a, i) => a + ws[i], 0), n = ws.length;
  return ws.map((w, i) => Math.round((i in want ? want[i] : (1 - sum) * w / O) * n * 1000) / 1000);
}
/** Gives the items listed in idx the share s of a list. @param {{ h?: number, w?: number }[]} list @param {'h' | 'w'} key @param {number[]} idx @param {number} s */
function giveShare(list, key, idx, s) {
  const want = /** @type {Record<number, number>} */ ({}); idx.forEach(i => { want[i] = s; });
  const ws = withShares(list.map(x => x[key] || 1), want); if (ws) list.forEach((x, i) => { x[key] = ws[i]; });
}
/** Same size for every chosen zone: width in % of the row ('w'), height of the row in % of the screen ('h'),
    or height in % of the column ('s'). @param {'w' | 'h' | 's'} k @param {number} pc */
function setSize(k, pc) {
  const L = ui.lay, s = Math.min(95, Math.max(5, pc)) / 100, sel = zsels();
  if (k === 'h') { giveShare(L.grid.rows, 'h', [...new Set(sel.map(x => x[0]))], s); return; }
  if (k === 'w') { L.grid.rows.forEach((row, r) => { const cs = [...new Set(sel.filter(x => x[0] === r).map(x => x[1]))]; if (cs.length) giveShare(row.cols, 'w', cs, s); }); return; }
  L.grid.rows.forEach((row, r) => row.cols.forEach((col, c) => { const ks = sel.filter(x => x[0] === r && x[1] === c).map(x => x[2]); if (ks.length) giveShare(col.stack, 'h', ks, s); }));
}
const pick = at => { ui.zs = at; ui.zm = []; };
const LA = {
  laynew() { ui.lay = newLayout(); ui.lay.name = t('lay.untitled'); pick([0, 0, 0]); },
  layedit(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = normLayout(JSON.parse(JSON.stringify(L))); pick([0, 0, 0]); },
  laydup(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = normLayout({ ...JSON.parse(JSON.stringify(L)), id: null, name: t('dup.copyName', { name: L.name }) }); pick([0, 0, 0]); },
  laydel(d) { if (ui.layDel !== d.id) { ui.layDel = d.id; return; } ui.layDel = null;
    return sb.from('layouts').delete().eq('id', d.id).then(async ({ error }) => { if (error) toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); await pullLayouts(); await pullScreens(); render(); }); },
  layclose() { ui.lay = null; },
  layori(d) { if (ui.lay) ui.lay.orientation = d.id === 'portrait' ? 'portrait' : 'landscape'; },
  zsel(d, e) { const at = [+d.r, +d.c, +d.k || 0];
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) {   // add the zone to the choice, or take it out
      const cur = zsels(), has = cur.some(x => same(x, at));
      if (has && cur.length > 1) { const left = cur.filter(x => !same(x, at)); ui.zs = left[0]; ui.zm = left; }
      else if (!has) { ui.zm = cur.concat([at]); ui.zs = at; }
      return;
    }
    pick(at); },
  zone1() { ui.zm = []; },
  layband(d) { if (!ui.lay) return; const ok = CORE.bands.some(b => b.id === d.id);   // for every chosen zone
    zsels().forEach(([r, c, k]) => { const z = ui.lay.grid.rows[r].cols[c].stack[k].zone; if (ok) z.band = d.id; else delete z.band; }); },
  // + Column: a new column to the right, the height of the row. + Zone below: splits the column. + Row: a new row across the screen.
  zaddcol() { const { row, r, c, col } = zsel(); row.cols.splice(c + 1, 0, newCol(col.w || 1)); pick([r, c + 1, 0]); },
  zaddbelow() { const { r, c, k, col } = zsel(); col.stack.splice(k + 1, 0, { h: col.stack[k].h || 1, zone: newZone() }); pick([r, c, k + 1]); },
  zaddrow() { const { L, r } = zsel(); L.grid.rows.splice(r + 1, 0, { h: L.grid.rows[r].h || 1, cols: [newCol()] }); pick([r + 1, 0, 0]); },
  zdelz() { const L = ui.lay, sel = zsels(); if (sel.length >= countZones(L)) return;
    const [r, c, k] = ui.zs;
    sel.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]).forEach(([rr, cc, kk]) => { const row = L.grid.rows[rr], col = row.cols[cc];
      col.stack.splice(kk, 1); if (!col.stack.length) row.cols.splice(cc, 1); if (!row.cols.length) L.grid.rows.splice(rr, 1); });
    const nr = Math.min(r, L.grid.rows.length - 1), nc = Math.min(c, L.grid.rows[nr].cols.length - 1);
    pick([nr, nc, Math.min(k, L.grid.rows[nr].cols[nc].stack.length - 1)]); },
  zeven() { ui.lay.grid.rows.forEach(row => { row.h = 1; row.cols.forEach(col => { col.w = 1; col.stack.forEach(x => { x.h = 1; }); }); }); },
  laypreview() { const L = ui.lay, sid = $('lay-psid') && $('lay-psid').value; if (!L || !L.id || !sid) return;
    window.open(new URL('screen.html?preview=' + encodeURIComponent(L.id) + '&session=' + encodeURIComponent(sid), location.href).href, '_blank', 'noopener'); },
  laysave() {
    const L = ui.lay; if (!L) return; const name = ($('lay-name') ? $('lay-name').value : L.name).trim();
    if (!name) { toast(t('lay.needName')); return; } L.name = name;
    const row = { name: L.name, orientation: L.orientation, kind: L.kind || null, grid: L.grid }, isNew = !L.id; if (isNew) L.id = uuid();
    const q = isNew ? sb.from('layouts').insert({ id: L.id, ...row }) : sb.from('layouts').update(row).eq('id', L.id);
    return q.then(async ({ error }) => {
      if (error) { if (isNew) L.id = null; toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); return; }
      await pullLayouts(); ui.lay = null; render(); toast(t('lay.saved', { name: L.name }));
    });
  }
};
/** A field of the editor changed. @param {any} el @returns {boolean} true if it was one of the editor's fields */
function layoutChange(el) {
  const L = ui.lay; if (!L) return false; const id = el.id;
  if (id === 'lay-name') { L.name = el.value; return true; }
  if (id === 'lay-kind') { L.kind = el.value || null; return true; }
  if (id === 'lay-fit') { if (el.checked) delete L.grid.fit; else L.grid.fit = false; render(); return true; }
  if (!/^z-/.test(id)) return false;
  const z = zsel().it.zone, each = fn => zsels().forEach(([r, c, k]) => fn(L.grid.rows[r].cols[c].stack[k].zone));
  if (id === 'z-w' || id === 'z-h' || id === 'z-s') { const n = parseFloat(el.value); if (n > 0) setSize(/** @type {'w' | 'h' | 's'} */ (id.slice(2)), n); }
  if (id === 'z-type') { const v = ZTYPES.includes(el.value) ? el.value : 'ranking'; each(x => { x.type = v; }); }
  if (id === 'z-cat') each(x => { x.category = el.value; });
  if (id === 'z-gen') each(x => { x.gender = el.value; });
  if (id === 'z-msg') z.message = el.value.trim();
  if (id === 'z-title') z.title = el.value.trim();
  el.blur(); render(); return true;
}

// On a Mac, Ctrl + click opens the context menu instead of clicking: it chooses several zones too
document.addEventListener('contextmenu', (/** @type {any} */ e) => {
  const el = e.ctrlKey && e.target.closest && e.target.closest('#lay-canvas [data-act="zsel"]'); if (!el || !ui.lay) return;
  e.preventDefault(); LA.zsel(el.dataset, { ctrlKey: true }); render();
});

/* Dragging a bar changes the sizes of the two things on either side: two columns of a row (v), two rows (h),
   or two zones of a column (s). The page is not redrawn while dragging.
   When several zones are chosen and the bar touches one of them, the other chosen zones change in proportion:
   e.g. the left column of every row gets wider together. */
let drag = null;
/** Sizes of the layout: rows (H), columns of each row (W), zones of each column (S). @param {Layout} L */
const sizesOf = L => ({ H: L.grid.rows.map(x => x.h || 1), W: L.grid.rows.map(x => x.cols.map(y => y.w || 1)), S: L.grid.rows.map(x => x.cols.map(y => y.stack.map(z => z.h || 1))) });
document.addEventListener('pointerdown', (/** @type {any} */ e) => {
  const h = e.target.closest && e.target.closest('.hdl'); if (!h || !ui.lay) return;
  const cv = $('lay-canvas'), kind = h.classList.contains('v') ? 'v' : h.classList.contains('s') ? 's' : 'h', r = +h.dataset.r, c = +h.dataset.c, k = +h.dataset.k;
  const box = (kind === 'h' ? cv : h.parentElement).getBoundingClientRect(), sel = zsels(), z0 = sizesOf(ui.lay);
  // the chosen column, row or zone on either side of the bar, if any: the other chosen ones follow it
  let lead = null;
  if (sel.length > 1) {
    const has = f => sel.some(f);
    if (kind === 'v') lead = has(x => x[0] === r && x[1] === c) ? c : has(x => x[0] === r && x[1] === c + 1) ? c + 1 : null;
    else if (kind === 'h') lead = has(x => x[0] === r) ? r : has(x => x[0] === r + 1) ? r + 1 : null;
    else lead = has(x => same(x, [r, c, k])) ? k : has(x => same(x, [r, c, k + 1])) ? k + 1 : null;
  }
  drag = { kind, r, c, k, cv, x0: e.clientX, y0: e.clientY, size: kind === 'v' ? box.width : box.height, z0, sel, lead, now: z0 };
  try { h.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
});
document.addEventListener('pointermove', (/** @type {any} */ e) => {
  if (!drag) return; const D = drag, z0 = D.z0;
  const list = D.kind === 'v' ? z0.W[D.r] : D.kind === 's' ? z0.S[D.r][D.c] : z0.H, i = D.kind === 'v' ? D.c : D.kind === 's' ? D.k : D.r;
  const total = list.reduce((a, x) => a + x, 0), d = ((D.kind === 'v' ? e.clientX - D.x0 : e.clientY - D.y0) / D.size) * total;
  const sum = list[i] + list[i + 1], min = sum * 0.1, na = Math.min(sum - min, Math.max(min, list[i] + d)), moved = list.slice(); moved[i] = na; moved[i + 1] = sum - na;
  const H = D.kind === 'h' ? moved : z0.H.slice(), W = z0.W.map(x => x.slice()), S = z0.S.map(x => x.map(y => y.slice()));
  if (D.kind === 'v') W[D.r] = moved; if (D.kind === 's') S[D.r][D.c] = moved;
  if (D.lead != null) {
    const f = shares(moved)[D.lead] / shares(list)[D.lead], fol = (ws, idx) => { const sh = shares(ws), want = /** @type {Record<number, number>} */ ({}); idx.forEach(j => { want[j] = sh[j] * f; }); return withShares(ws, want); };
    if (D.kind === 'v') [...new Set(D.sel.map(x => x[0]))].filter(r => r !== D.r).forEach(r => { const ws = fol(z0.W[r], [...new Set(D.sel.filter(x => x[0] === r).map(x => x[1]))]); if (ws) W[r] = ws; });
    else if (D.kind === 's') { const keys = [...new Set(D.sel.map(x => x[0] + ',' + x[1]))].filter(q => q !== D.r + ',' + D.c);
      keys.forEach(q => { const [r, c] = q.split(',').map(Number), ws = fol(z0.S[r][c], D.sel.filter(x => x[0] === r && x[1] === c).map(x => x[2])); if (ws) S[r][c] = ws; }); }
    else { const sh = shares(H), rest = [...new Set(D.sel.map(x => x[0]))].filter(r => r !== D.r && r !== D.r + 1);
      if (rest.length) { const want = { [D.r]: sh[D.r], [D.r + 1]: sh[D.r + 1] }; rest.forEach(r => { want[r] = shares(z0.H)[r] * f; });
        const ws = withShares(z0.H, want); if (ws) H.splice(0, H.length, ...ws); } }
  }
  D.now = { H, W, S };
  D.cv.querySelectorAll('.lrow').forEach((/** @type {HTMLElement} */ el) => { el.style.flexGrow = String(H[+el.dataset.r]); });
  D.cv.querySelectorAll('.lcol').forEach((/** @type {HTMLElement} */ el) => { el.style.flexGrow = String(W[+el.dataset.r][+el.dataset.c]); });
  D.cv.querySelectorAll('.lcell').forEach((/** @type {HTMLElement} */ el) => { el.style.flexGrow = String(S[+el.dataset.r][+el.dataset.c][+el.dataset.k]); });
});
const endDrag = () => { if (!drag) return; const D = drag; drag = null; const L = ui.lay; if (!L) return;
  const rd = x => Math.round(x * 1000) / 1000, N = D.now;
  L.grid.rows.forEach((row, r) => { row.h = rd(N.H[r]); row.cols.forEach((col, c) => { col.w = rd(N.W[r][c]); col.stack.forEach((x, k) => { x.h = rd(N.S[r][c][k]); }); }); }); render(); };
document.addEventListener('pointerup', endDrag); document.addEventListener('pointercancel', endDrag);
