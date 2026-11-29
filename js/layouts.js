/* Chrono app, layouts.js: display layouts for the result screens (Admin > Live > Layouts).
   A layout cuts the screen into rows, each cut into columns; every cell is a zone that shows one thing,
   e.g. the ranking of the U15 girls. Sizes are relative weights (flex), changed by dragging the bars.
   Stored in the table layouts (supabase/update-1.15.sql); a screen uses one through screens.layout_id.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

const ZTYPES = ['ranking', 'last', 'message', 'logo'];
/** @returns {LayoutZone} */
const newZone = () => ({ type: 'ranking', category: '', gender: '', title: '' });
/** @returns {Layout} */
const newLayout = () => ({ id: null, name: '', orientation: 'landscape', kind: null, grid: { rows: [{ h: 1, cols: [{ w: 1, zone: newZone() }] }] } });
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

/** The grid drawn as boxes. @param {Layout} L @param {boolean} edit with selection and drag bars */
function gridHtml(L, edit) {
  const rows = L.grid.rows, [sr, sc] = ui.zs || [0, 0];
  return `<div class="lgrid o-${L.orientation}${edit ? ' edit' : ''}" ${edit ? 'id="lay-canvas"' : ''}>${rows.map((row, r) =>
    `${r && edit ? `<div class="hdl h" data-r="${r - 1}" title="${t('lay.drag')}"></div>` : ''}<div class="lrow" style="flex-grow:${row.h || 1}">${row.cols.map((col, c) =>
      `${c && edit ? `<div class="hdl v" data-r="${r}" data-c="${c - 1}" title="${t('lay.drag')}"></div>` : ''}<${edit ? 'button' : 'div'} class="lcell z-${col.zone.type}${edit && r === sr && c === sc ? ' sel' : ''}" style="flex-grow:${col.w || 1}"${edit ? ` data-act="zsel" data-r="${r}" data-c="${c}"` : ''}><b>${esc(zoneLabel(col.zone))}</b>${edit ? `<small>${t('lay.z.' + col.zone.type)}</small>` : ''}</${edit ? 'button' : 'div'}>`).join('')}</div>`).join('')}</div>`;
}

/** Admin > Live > Layouts: the list, or the editor when one is open. */
function layoutsView() {
  if (noScreens || noLayouts) return `<div class="hint lock on">${t('lay.needDb')}</div>`;
  if (ui.lay) return layoutEditor(ui.lay);
  const used = id => db.screens.filter(x => x.layout_id === id).map(x => x.name);
  const card = L => `<div class="zcard lay"><div class="zhead"><b class="grow">${esc(L.name)}<small>${t('lay.o.' + L.orientation)} · ${L.kind ? t('kind.' + L.kind) : t('lay.anyKind')}${used(L.id).length ? ' · ' + esc(t('lay.usedBy', { names: used(L.id).join(', ') })) : ''}</small></b></div>
    ${gridHtml(L, false)}
    <div class="tools"><button class="primary" data-act="layedit" data-id="${L.id}">${t('lay.edit')}</button><button class="ghost" data-act="laydup" data-id="${L.id}">${t('dup.button')}</button>
      <button class="ghost danger" data-act="laydel" data-id="${L.id}">${t(ui.layDel === L.id ? 'live.confirmDelete' : 'results.delete')}</button></div></div>`;
  return `<div class="note">${t('lay.help')}</div><div class="tools"><button class="primary" data-act="laynew">+ ${t('lay.new')}</button></div>
    <div class="lays">${db.layouts.map(card).join('') || `<div class="hint">${t('lay.none')}</div>`}</div>`;
}

/** @param {Layout} L */
function layoutEditor(L) {
  const [r, c] = ui.zs || [0, 0], row = L.grid.rows[r] || L.grid.rows[0], col = row.cols[c] || row.cols[0], z = col.zone;
  const cats = [...new Set(db.riders.map(x => x.category).filter(Boolean).concat(z.category ? [z.category] : []))].sort(byNat);
  const kinds = ['', ...KINDS];
  const ss = [...db.sessions].filter(s => !s.archived).sort((a, b) => a.date < b.date ? 1 : -1);
  return `<div class="led">
    <div class="ledtop">
      <label class="field grow">${t('lay.name')}<input id="lay-name" value="${esc(L.name)}" placeholder="${t('lay.namePh')}" autocomplete="off"></label>
      <div class="field">${t('lay.orientation')}<div class="seg">${['landscape', 'portrait'].map(o => `<button aria-pressed="${L.orientation === o}" data-act="layori" data-id="${o}">${t('lay.o.' + o)}</button>`).join('')}</div></div>
      <label class="field">${t('lay.kind')}<select id="lay-kind">${kinds.map(k => `<option value="${k}" ${(L.kind || '') === k ? 'selected' : ''}>${k ? t('kind.' + k) : t('lay.anyKind')}</option>`).join('')}</select></label>
    </div>
    <div class="ledmain">
      <div class="ledcanvas">${gridHtml(L, true)}<div class="note">${t('lay.canvasHelp')}</div></div>
      <div class="ledside">
        <div class="tools"><button class="ghost" data-act="zaddcol">${t('lay.addCol')}</button><button class="ghost" data-act="zaddrow">${t('lay.addRow')}</button>
          <button class="ghost" data-act="zeven">${t('lay.even')}</button><button class="ghost danger" data-act="zdelz" ${L.grid.rows.length === 1 && row.cols.length === 1 ? 'disabled' : ''}>${t('lay.delZone')}</button></div>
        <div class="note">${t('lay.sizes', { row: pcts(L.grid.rows, 'h')[r], col: pcts(row.cols, 'w')[c] })}</div>
        <h2>${t('lay.zone')}</h2>
        <label class="field">${t('lay.ztype')}<select id="z-type">${ZTYPES.map(k => `<option value="${k}" ${z.type === k ? 'selected' : ''}>${t('lay.z.' + k)}</option>`).join('')}</select></label>
        ${z.type === 'ranking' || z.type === 'last' ? `<div class="zrow"><label class="field">${t('cat.label')}<select id="z-cat"><option value="">${t('cat.all')}</option>${cats.map(k => `<option value="${esc(k)}" ${k === z.category ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label>
          <label class="field">${t('gender.label')}<select id="z-gen">${['', 'F', 'M'].map(g => `<option value="${g}" ${g === (z.gender || '') ? 'selected' : ''}>${g ? t('gender.' + g + 'pl') : t('gender.all')}</option>`).join('')}</select></label></div>` : ''}
        ${z.type === 'message' ? `<label class="field">${t('live.message')}<input id="z-msg" value="${esc(z.message || '')}" maxlength="140" placeholder="${t('live.messageHint')}"></label>` : ''}
        <label class="field">${t('lay.ztitle')}<input id="z-title" value="${esc(z.title || '')}" placeholder="${esc(zoneLabel({ ...z, title: '' }))}" autocomplete="off"></label>
        <div class="note">${t('lay.titleHelp')}</div>
      </div>
    </div>
    <div class="tools ledbar"><button class="primary" data-act="laysave">${t('common.save')}</button><button class="ghost" data-act="layclose">${t('common.cancel')}</button>
      ${L.id ? `<label class="field inline-f">${t('lay.previewWith')}<select id="lay-psid">${ss.map(s => `<option value="${s.id}">${esc(s.name)} · ${fDate(s.date)}</option>`).join('')}</select></label><button class="ghost" data-act="laypreview">${t('lay.preview')}</button>` : `<span class="note">${t('lay.saveToPreview')}</span>`}</div>
  </div>`;
}

/* ---------- editing (actions are merged into A in actions.js) ---------- */
/** The selected cell. */
function zsel() { const L = ui.lay, [r, c] = ui.zs || [0, 0]; const row = L.grid.rows[r]; return { L, r, c, row, col: row.cols[c] }; }
const LA = {
  laynew() { ui.lay = newLayout(); ui.lay.name = t('lay.untitled'); ui.zs = [0, 0]; },
  layedit(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = JSON.parse(JSON.stringify(L)); ui.zs = [0, 0]; },
  laydup(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = { ...JSON.parse(JSON.stringify(L)), id: null, name: t('dup.copyName', { name: L.name }) }; ui.zs = [0, 0]; },
  laydel(d) { if (ui.layDel !== d.id) { ui.layDel = d.id; return; } ui.layDel = null;
    return sb.from('layouts').delete().eq('id', d.id).then(async ({ error }) => { if (error) toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); await pullLayouts(); await pullScreens(); render(); }); },
  layclose() { ui.lay = null; },
  layori(d) { if (ui.lay) ui.lay.orientation = d.id === 'portrait' ? 'portrait' : 'landscape'; },
  zsel(d) { ui.zs = [+d.r, +d.c]; },
  zaddcol() { const { row, c, r } = zsel(); row.cols.splice(c + 1, 0, { w: row.cols[c].w || 1, zone: newZone() }); ui.zs = [r, c + 1]; },
  zaddrow() { const { L, r } = zsel(); L.grid.rows.splice(r + 1, 0, { h: L.grid.rows[r].h || 1, cols: [{ w: 1, zone: newZone() }] }); ui.zs = [r + 1, 0]; },
  zdelz() { const { L, row, r, c } = zsel(); if (L.grid.rows.length === 1 && row.cols.length === 1) return;
    row.cols.splice(c, 1); if (!row.cols.length) L.grid.rows.splice(r, 1);
    const nr = Math.min(r, L.grid.rows.length - 1); ui.zs = [nr, Math.min(row.cols.length ? c : 0, L.grid.rows[nr].cols.length - 1)]; },
  zeven() { const { L, row } = zsel(); row.cols.forEach(x => { x.w = 1; }); L.grid.rows.forEach(x => { x.h = 1; }); },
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
  if (!/^z-/.test(id)) return false;
  const { col } = zsel(), z = col.zone;
  if (id === 'z-type') { z.type = ZTYPES.includes(el.value) ? el.value : 'ranking'; }
  if (id === 'z-cat') z.category = el.value;
  if (id === 'z-gen') z.gender = el.value;
  if (id === 'z-msg') z.message = el.value.trim();
  if (id === 'z-title') z.title = el.value.trim();
  el.blur(); render(); return true;
}

/* Dragging a bar between two zones changes their sizes. The page is not redrawn while dragging. */
let drag = null;
document.addEventListener('pointerdown', (/** @type {any} */ e) => {
  const h = e.target.closest && e.target.closest('.hdl'); if (!h || !ui.lay) return;
  const cv = $('lay-canvas'), v = h.classList.contains('v'), r = +h.dataset.r, c = +h.dataset.c;
  const L = ui.lay, a = v ? L.grid.rows[r].cols[c] : L.grid.rows[r], b = v ? L.grid.rows[r].cols[c + 1] : L.grid.rows[r + 1], k = v ? 'w' : 'h';
  const ea = v ? h.previousElementSibling : h.previousElementSibling, eb = h.nextElementSibling;
  const box = v ? h.parentElement.getBoundingClientRect() : cv.getBoundingClientRect(), list = v ? L.grid.rows[r].cols : L.grid.rows;
  const total = list.reduce((s, x) => s + (x[k] || 1), 0);
  drag = { v, a, b, k, ea, eb, x0: e.clientX, y0: e.clientY, size: v ? box.width : box.height, total, wa: a[k] || 1, wb: b[k] || 1 };
  try { h.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
});
document.addEventListener('pointermove', (/** @type {any} */ e) => {
  if (!drag) return; const D = drag, d = ((D.v ? e.clientX - D.x0 : e.clientY - D.y0) / D.size) * D.total, sum = D.wa + D.wb, min = sum * 0.1;
  const na = Math.min(sum - min, Math.max(min, D.wa + d)); D.na = na; D.nb = sum - na;
  D.ea.style.flexGrow = String(D.na); D.eb.style.flexGrow = String(D.nb);
});
const endDrag = () => { if (!drag) return; const D = drag; drag = null; if (D.na != null) { D.a[D.k] = Math.round(D.na * 1000) / 1000; D.b[D.k] = Math.round(D.nb * 1000) / 1000; } render(); };
document.addEventListener('pointerup', endDrag); document.addEventListener('pointercancel', endDrag);
