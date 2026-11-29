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
  const rows = L.grid.rows, on = edit ? zsels() : [];
  const band = CORE.bands.find(b => b.id === L.grid.band);
  return `<div class="lgrid o-${L.orientation}${edit ? ' edit' : ''}" ${edit ? 'id="lay-canvas"' : ''}${band ? ` style="--band:${band.dark}"` : ''}>${rows.map((row, r) =>
    `${r && edit ? `<div class="hdl h" data-r="${r - 1}" title="${t('lay.drag')}"></div>` : ''}<div class="lrow" data-r="${r}" style="flex-grow:${row.h || 1}">${row.cols.map((col, c) =>
      `${c && edit ? `<div class="hdl v" data-r="${r}" data-c="${c - 1}" title="${t('lay.drag')}"></div>` : ''}<${edit ? 'button' : 'div'} class="lcell z-${col.zone.type}${on.some(([a, b]) => a === r && b === c) ? ' sel' : ''}" style="flex-grow:${col.w || 1}"${edit ? ` data-act="zsel" data-r="${r}" data-c="${c}"` : ''}><b>${esc(zoneLabel(col.zone))}</b>${edit ? `<small>${t('lay.z.' + col.zone.type)}</small>` : ''}</${edit ? 'button' : 'div'}>`).join('')}</div>`).join('')}</div>`;
}

/** Colour of the zone titles: the club colour, or one of CORE.bands. Each swatch shows its two shades
    (dark screens on the left, light screens on the right), since the theme is chosen per screen. @param {Layout} L */
function bandPicker(L) {
  const cur = CORE.bands.some(b => b.id === L.grid.band) ? L.grid.band : '';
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
      <div class="lmeta"><span class="tag">${t('lay.o.' + L.orientation)}</span><span class="tag">${L.kind ? t('kind.' + L.kind) : t('lay.anyKind')}</span></div>
      ${u.length ? `<small>${esc(t('lay.usedBy', { names: u.join(', ') }))}</small>` : ''}</div>
    ${gridHtml(L, false)}
    <div class="ltools"><button class="primary" data-act="layedit" data-id="${L.id}">${t('lay.edit')}</button><button class="ghost" data-act="laydup" data-id="${L.id}">${t('dup.button')}</button>
      <span class="grow"></span><button class="ghost danger" data-act="laydel" data-id="${L.id}">${t(ui.layDel === L.id ? 'live.confirmDelete' : 'results.delete')}</button></div></div>`; };
  return `<div class="note">${t('lay.help')}</div><div class="tools"><button class="primary" data-act="laynew">+ ${t('lay.new')}</button></div>
    <div class="lays">${db.layouts.map(card).join('') || `<div class="hint">${t('lay.none')}</div>`}</div>`;
}

/** @param {Layout} L */
function layoutEditor(L) {
  const [r, c] = ui.zs || [0, 0], row = L.grid.rows[r] || L.grid.rows[0], col = row.cols[c] || row.cols[0], z = col.zone;
  const many = zsels().length, all = L.grid.rows.reduce((a, x) => a + x.cols.length, 0);
  const cats = [...new Set(db.riders.map(x => x.category).filter(Boolean).concat(z.category ? [z.category] : []))].sort(byNat);
  const kinds = ['', ...KINDS];
  const ss = [...db.sessions].filter(s => !s.archived).sort((a, b) => a.date < b.date ? 1 : -1);
  return `<div class="led">
    <div class="ledtop">
      <label class="field grow">${t('lay.name')}<input id="lay-name" value="${esc(L.name)}" placeholder="${t('lay.namePh')}" autocomplete="off"></label>
      <div class="field">${t('lay.orientation')}<div class="seg">${['landscape', 'portrait'].map(o => `<button aria-pressed="${L.orientation === o}" data-act="layori" data-id="${o}">${t('lay.o.' + o)}</button>`).join('')}</div></div>
      <label class="field">${t('lay.kind')}<select id="lay-kind">${kinds.map(k => `<option value="${k}" ${(L.kind || '') === k ? 'selected' : ''}>${k ? t('kind.' + k) : t('lay.anyKind')}</option>`).join('')}</select></label>
    </div>
    ${bandPicker(L)}
    <div class="ledmain">
      <div class="ledcanvas">${gridHtml(L, true)}<div class="note">${t('lay.canvasHelp')}</div></div>
      <div class="ledside">
        <div class="tools"><button class="ghost" data-act="zaddcol">${t('lay.addCol')}</button><button class="ghost" data-act="zaddrow">${t('lay.addRow')}</button>
          <button class="ghost" data-act="zeven">${t('lay.even')}</button><button class="ghost danger" data-act="zdelz" ${many >= all ? 'disabled' : ''}>${t(many > 1 ? 'lay.delZones' : 'lay.delZone', { n: many })}</button></div>
        <h2>${many > 1 ? t('lay.zonesN', { n: many }) : t('lay.zone')}${many > 1 ? ` <button class="linkish" data-act="zone1">${t('lay.selOne')}</button>` : ''}</h2>
        <div class="zrow"><label class="field">${t('lay.width')}<input id="z-w" type="number" min="5" max="95" inputmode="numeric" value="${pcts(row.cols, 'w')[c]}" ${row.cols.length < 2 ? 'disabled' : ''}></label>
          <label class="field">${t('lay.height')}<input id="z-h" type="number" min="5" max="95" inputmode="numeric" value="${pcts(L.grid.rows, 'h')[r]}" ${L.grid.rows.length < 2 ? 'disabled' : ''}></label></div>
        ${many > 1 ? `<div class="note">${t('lay.manyHelp')}</div>` : ''}
        <label class="field">${t('lay.ztype')}<select id="z-type">${ZTYPES.map(k => `<option value="${k}" ${z.type === k ? 'selected' : ''}>${t('lay.z.' + k)}</option>`).join('')}</select></label>
        ${z.type === 'ranking' || z.type === 'last' ? `<div class="zrow"><label class="field">${t('cat.label')}<select id="z-cat"><option value="">${t('cat.all')}</option>${cats.map(k => `<option value="${esc(k)}" ${k === z.category ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label>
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
/** The selected cell (the one clicked last). */
function zsel() { const L = ui.lay, [r, c] = ui.zs || [0, 0]; const row = L.grid.rows[r]; return { L, r, c, row, col: row.cols[c] }; }
/** Every chosen zone as [row, column], the one clicked last first. Ctrl (or ⌘ on a Mac) + click chooses several. @returns {number[][]} */
function zsels() {
  const L = ui.lay, p = ui.zs || [0, 0], ok = ([r, c]) => !!(L && L.grid.rows[r] && L.grid.rows[r].cols[c]);
  return [p, ...(ui.zm || []).filter(([r, c]) => r !== p[0] || c !== p[1])].filter(ok);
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
/** Same width (in % of their row) or height (in % of the screen) for every chosen zone. @param {'w' | 'h'} k @param {number} pc */
function setSize(k, pc) {
  const L = ui.lay, s = Math.min(95, Math.max(5, pc)) / 100, sel = zsels();
  if (k === 'h') {
    const rs = [...new Set(sel.map(x => x[0]))], want = /** @type {Record<number, number>} */ ({}); rs.forEach(r => { want[r] = s; });
    const ws = withShares(L.grid.rows.map(x => x.h || 1), want); if (ws) L.grid.rows.forEach((x, i) => { x.h = ws[i]; });
    return;
  }
  L.grid.rows.forEach((row, r) => { const cs = sel.filter(x => x[0] === r).map(x => x[1]); if (!cs.length) return; const want = /** @type {Record<number, number>} */ ({}); cs.forEach(c => { want[c] = s; });
    const ws = withShares(row.cols.map(x => x.w || 1), want); if (ws) row.cols.forEach((x, i) => { x.w = ws[i]; }); });
}
const LA = {
  laynew() { ui.lay = newLayout(); ui.lay.name = t('lay.untitled'); ui.zs = [0, 0]; ui.zm = []; },
  layedit(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = JSON.parse(JSON.stringify(L)); ui.zs = [0, 0]; ui.zm = []; },
  laydup(d) { const L = db.layouts.find(x => x.id === d.id); if (!L) return; ui.lay = { ...JSON.parse(JSON.stringify(L)), id: null, name: t('dup.copyName', { name: L.name }) }; ui.zs = [0, 0]; ui.zm = []; },
  laydel(d) { if (ui.layDel !== d.id) { ui.layDel = d.id; return; } ui.layDel = null;
    return sb.from('layouts').delete().eq('id', d.id).then(async ({ error }) => { if (error) toast(isNetErr(error) ? t('toast.retryLater') : t('toast.refused', { msg: error.message })); await pullLayouts(); await pullScreens(); render(); }); },
  layclose() { ui.lay = null; },
  layori(d) { if (ui.lay) ui.lay.orientation = d.id === 'portrait' ? 'portrait' : 'landscape'; },
  zsel(d, e) { const at = [+d.r, +d.c];
    if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) {   // add the zone to the choice, or take it out
      const cur = zsels(), has = cur.some(([r, c]) => r === at[0] && c === at[1]);
      if (has && cur.length > 1) { const left = cur.filter(([r, c]) => r !== at[0] || c !== at[1]); ui.zs = left[0]; ui.zm = left; }
      else if (!has) { ui.zm = cur.concat([at]); ui.zs = at; }
      return;
    }
    ui.zs = at; ui.zm = []; },
  zone1() { ui.zm = []; },
  layband(d) { if (!ui.lay) return; if (CORE.bands.some(b => b.id === d.id)) ui.lay.grid.band = d.id; else delete ui.lay.grid.band; },
  zaddcol() { const { row, c, r } = zsel(); row.cols.splice(c + 1, 0, { w: row.cols[c].w || 1, zone: newZone() }); ui.zs = [r, c + 1]; ui.zm = []; },
  zaddrow() { const { L, r } = zsel(); L.grid.rows.splice(r + 1, 0, { h: L.grid.rows[r].h || 1, cols: [{ w: 1, zone: newZone() }] }); ui.zs = [r + 1, 0]; ui.zm = []; },
  zdelz() { const L = ui.lay, sel = zsels(), all = L.grid.rows.reduce((a, x) => a + x.cols.length, 0); if (sel.length >= all) return;
    const [r, c] = ui.zs || [0, 0];
    sel.sort((a, b) => b[0] - a[0] || b[1] - a[1]).forEach(([rr, cc]) => { const row = L.grid.rows[rr]; row.cols.splice(cc, 1); if (!row.cols.length) L.grid.rows.splice(rr, 1); });
    const nr = Math.min(r, L.grid.rows.length - 1); ui.zs = [nr, Math.min(c, L.grid.rows[nr].cols.length - 1)]; ui.zm = []; },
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
  const { col } = zsel(), z = col.zone, each = fn => zsels().forEach(([r, c]) => fn(L.grid.rows[r].cols[c].zone));
  if (id === 'z-w' || id === 'z-h') { const n = parseFloat(el.value); if (n > 0) setSize(id === 'z-w' ? 'w' : 'h', n); }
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

/* Dragging a bar between two zones changes their sizes. The page is not redrawn while dragging.
   When several zones are chosen and the bar touches one of them, the other chosen zones change in proportion:
   e.g. the left column of every row gets wider together. */
let drag = null;
document.addEventListener('pointerdown', (/** @type {any} */ e) => {
  const h = e.target.closest && e.target.closest('.hdl'); if (!h || !ui.lay) return;
  const cv = $('lay-canvas'), v = h.classList.contains('v'), r = +h.dataset.r, c = +h.dataset.c, L = ui.lay;
  const box = v ? h.parentElement.getBoundingClientRect() : cv.getBoundingClientRect();
  const sel = zsels(), isOn = (rr, cc) => sel.some(([a, b]) => a === rr && b === cc);
  const H0 = L.grid.rows.map(x => x.h || 1), W0 = L.grid.rows.map(x => x.cols.map(y => y.w || 1));
  // the chosen zone (or row) on either side of the bar, if any: the others follow it
  let lead = null;
  if (sel.length > 1) {
    if (v) lead = isOn(r, c) ? c : isOn(r, c + 1) ? c + 1 : null;
    else { const rs = new Set(sel.map(x => x[0])); lead = rs.has(r) ? r : rs.has(r + 1) ? r + 1 : null; }
  }
  drag = { v, r, c, cv, x0: e.clientX, y0: e.clientY, size: v ? box.width : box.height, H0, W0, sel, lead, H: H0, W: W0 };
  try { h.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
});
document.addEventListener('pointermove', (/** @type {any} */ e) => {
  if (!drag) return; const D = drag, list = D.v ? D.W0[D.r] : D.H0, i = D.v ? D.c : D.r, total = list.reduce((a, x) => a + x, 0);
  const d = ((D.v ? e.clientX - D.x0 : e.clientY - D.y0) / D.size) * total, sum = list[i] + list[i + 1], min = sum * 0.1;
  const na = Math.min(sum - min, Math.max(min, list[i] + d)), moved = list.slice(); moved[i] = na; moved[i + 1] = sum - na;
  const H = D.v ? D.H0.slice() : moved, W = D.W0.map((x, r) => D.v && r === D.r ? moved : x.slice());
  if (D.lead != null) {
    const f = shares(moved)[D.lead] / shares(list)[D.lead];
    if (D.v) [...new Set(D.sel.map(x => x[0]))].filter(r => r !== D.r).forEach(r => {
      const sh = shares(D.W0[r]), want = /** @type {Record<number, number>} */ ({}); D.sel.filter(x => x[0] === r).forEach(([, c]) => { want[c] = sh[c] * f; });
      const ws = withShares(D.W0[r], want); if (ws) W[r] = ws; });
    else { const sh = shares(H), rest = [...new Set(D.sel.map(x => x[0]))].filter(r => r !== D.r && r !== D.r + 1);
      if (rest.length) { const want = { [D.r]: sh[D.r], [D.r + 1]: sh[D.r + 1] }; rest.forEach(r => { want[r] = shares(D.H0)[r] * f; });
        const ws = withShares(D.H0, want); if (ws) H.splice(0, H.length, ...ws); } }
  }
  D.H = H; D.W = W;
  D.cv.querySelectorAll('.lrow').forEach((/** @type {HTMLElement} */ el) => { const r = +el.dataset.r; el.style.flexGrow = String(H[r]);
    el.querySelectorAll('.lcell').forEach((/** @type {HTMLElement} */ x) => { x.style.flexGrow = String(W[r][+x.dataset.c]); }); });
});
const endDrag = () => { if (!drag) return; const D = drag; drag = null; const L = ui.lay; if (!L) return;
  const rd = x => Math.round(x * 1000) / 1000;
  L.grid.rows.forEach((row, r) => { row.h = rd(D.H[r]); row.cols.forEach((col, c) => { col.w = rd(D.W[r][c]); }); }); render(); };
document.addEventListener('pointerup', endDrag); document.addEventListener('pointercancel', endDrag);
