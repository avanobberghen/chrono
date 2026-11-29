/* Chrono app, views.js: Screens of the app: sign-in, home, session, admin (with the Live tab), the Timing and Results tabs.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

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
    const [c, lab] = netLabel(), W = usesShell(), lst = W ? 'list cards' : 'list';
    if (W) return `<header class="page"><h1>${t('side.sessions')}<small>${esc([SET.clubName, t('side.count', { n: live.length })].filter(Boolean).join(' · '))}</small></h1><button class="primary" data-act="new">+ ${t('home.newSession')}</button></header>
    <h2>${t('home.upcoming')}</h2><ul class="${lst}">${up.map(card).join('') || `<li class="hint">${t('home.noUpcoming')}</li>`}</ul>
    <h2>${t('home.past')}</h2><ul class="${lst}">${past.map(card).join('') || `<li class="hint">${t('home.noPast')}</li>`}</ul>
    ${arch.length ? `<div class="tools"><button class="ghost" data-act="arch">${t(ui.showArch ? 'home.hideArchived' : 'home.showArchived', { n: arch.length })}</button></div>${ui.showArch ? `<ul class="${lst}">${arch.map(card).join('')}</ul>` : ''}` : ''}`;
    return `<header class="bar"><div class="brand">${logoImg('')}<h1>${esc(SET.appName)}<small>${esc([SET.clubName, db.me ? db.me.name : ''].filter(Boolean).join(' · '))}</small></h1></div>${profTop()}</header>
    <div class="tools"><button class="net ${c}" data-net data-act="sync"><i></i>${esc(lab)}</button></div>
    <h2>${t('home.upcoming')}</h2><ul class="list">${up.map(card).join('') || `<li class="hint">${t('home.noUpcoming')}</li>`}</ul>
    <h2>${t('home.past')}</h2><ul class="list">${past.map(card).join('') || `<li class="hint">${t('home.noPast')}</li>`}</ul>
    ${arch.length ? `<div class="tools"><button class="ghost" data-act="arch">${t(ui.showArch ? 'home.hideArchived' : 'home.showArchived', { n: arch.length })}</button></div>${ui.showArch ? `<ul class="list">${arch.map(card).join('')}</ul>` : ''}` : ''}
    <button class="fab" data-act="new" aria-label="${t('home.newSession')}">+</button>`;
  },
  session() {
    const s = cur(), P = postsOf(s), isTrial = kindOf(s) === 'trial';
    if (P.length && !P.some(([k]) => k === ui.poste)) ui.poste = P[0][0];   // the saved post is not offered for this type of session
    const T = [['chrono', isTrial ? t('post.trial') : t('tab.chrono')], ['results', t('tab.results')], ['analysis', t('tab.analysis')], ['gpx', t('tab.gpx')], ['export', t('tab.export')], ['setup', t('tab.setup')]], [c, lab] = netLabel();
    const top = usesShell() ? `<nav class="crumbs"><button class="linkish" data-act="home">${t('side.sessions')}</button><span>›</span><span>${esc(s.name)}</span></nav>`
      : `<header class="bar"><button class="back" data-act="home">‹ ${t('session.back')}</button><span style="flex:1"></span>
      <button class="net ${c}" data-net data-act="sync"><i></i>${esc(lab)}</button>${profTop()}</header>`;
    return `${top}
    <header class="bar" style="padding-top:0"><h1>${esc(s.name)}${kindTag(s)}${sealTag(s)}<small>${fDate(s.date)} · ${nRiders(s.rider_ids.length)}${s.archived ? ' · ' + t('session.archived') : ''}</small></h1></header>
    <div class="tabs" role="tablist">${T.map(([k, l]) => `<button role="tab" aria-selected="${ui.tab === k}" data-act="tab" data-id="${k}">${l}</button>`).join('')}</div>
    ${ui.tab === 'chrono' ? isTrial ? trialView(s) : `${locked(s) || sealed(s) || P.length < 2 ? '' : `<div class="label">${t('session.myPost')}</div><div class="seg">${P.map(([k, l]) => `<button aria-pressed="${ui.poste === k}" data-act="poste" data-id="${k}">${l}</button>`).join('')}</div>`}${ui.poste === 'trial' && !locked(s) && !sealed(s) ? trialView(s) : chrono(s)}` : ui.tab === 'setup' ? setupView(s) : ui.tab === 'results' ? results(s) : ui.tab === 'analysis' ? analysis(s) : ui.tab === 'export' ? exportView(s) : gpxView(s)}`;
  },
  admin() {
    const y = ui.adminTab === 'youth', lv = ui.adminTab === 'live', riders = db.riders.filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name, LOC));
    const W = usesShell(), sub = { youth: 'side.riders', coach: 'side.coaches', live: 'side.screens', layouts: 'side.layouts' }[ui.adminTab] || 'admin.title', lay = ui.adminTab === 'layouts';
    return `${W ? `<header class="page"><h1>${t(sub)}${ui.adminTab === 'live' || lay ? '' : `<small>${t('admin.subtitle')}</small>`}</h1></header>` : `<header class="bar"><button class="back" data-act="home">‹ ${t('session.back')}</button><span style="flex:1"></span>${profTop()}</header>
    <header class="bar" style="padding-top:0"><h1>${t('admin.title')}<small>${t('admin.subtitle')}</small></h1></header>`}
    <div class="tabs ${W ? 'hidden' : ''}" role="tablist"><button role="tab" aria-selected="${y}" data-act="atab" data-id="youth">${t('admin.ridersTab', { n: riders.length })}</button><button role="tab" aria-selected="${ui.adminTab === 'coach'}" data-act="atab" data-id="coach">${t('admin.coachesTab', { n: db.coaches.length })}</button><button role="tab" aria-selected="${lv}" data-act="atab" data-id="live">${t('side.screens')}</button><button role="tab" aria-selected="${lay}" data-act="atab" data-id="layouts">${t('side.layouts')}</button></div>
    ${lay ? layoutsView() : lv ? liveView() : y ? `<form class="inline" data-form="youth"><input id="new-youth" placeholder="${t('admin.fullName')}" autocomplete="off" required><input id="new-grp" placeholder="${t('admin.group')}" autocomplete="off" list="grp-list" style="flex:0 1 96px"><input id="new-cat" placeholder="${t('cat.label')}" autocomplete="off" list="cat-list" style="flex:0 1 84px">${genderSelect('new-gen', L.get('gen', ''))}<button class="primary" type="submit">${t('common.add')}</button></form>
      <div class="tools"><label class="ghost file">${t('admin.importCsv')}<input type="file" id="csv-youth" accept=".csv,text/csv,text/plain"></label><button class="ghost" data-act="ridercsv">${t('admin.exportCsv')}</button></div><div class="note">${t('admin.ridersCsvHelp')}</div>
      ${noCatCol ? `<div class="hint">${t('cat.dbMissing')}</div>` : noGenderCol ? `<div class="hint">${t('gender.needDb')}</div>` : ''}${lists()}
      <ul class="list">${riders.map(r => `<li class="line"><button class="grow linkrow" data-act="editrider" data-id="${r.id}">${esc(r.name)}<small>${esc([r.grp || t('admin.noGroup'), r.category, genderName(r.gender)].filter(Boolean).join(' · '))}</small></button><button data-act="delyouth" data-id="${r.id}">${t('common.remove')}</button></li>`).join('') || `<li class="hint">${t('admin.noRiders')}</li>`}</ul>`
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
  const { data, error } = await sb.from('screens').select('id,name,session_id,view,options,live,updated_at' + (noLayouts ? '' : ',orientation,layout_id')).order('id');
  if (error && error.code === '42703' && !noLayouts) { noLayouts = true; return pullScreens(); }   // update-1.15.sql not run yet
  if (error) { noScreens = /42P01|PGRST20[05]/.test(error.code || '') || /screens/.test(error.message || ''); if (isNetErr(error)) setNet(false); return; }
  noScreens = false; db.screens = data; save('screens');
}
const screenUrl = id => new URL('screen.html?ecran=' + encodeURIComponent(id), location.href).href;
/** Sizes offered for the results text of a screen, in %. */
const TEXT_SIZES = [70, 80, 90, 100, 115, 130, 150, 175, 200];
function liveView() {
  if (noScreens || noLiveCol) return `<div class="hint lock on">${t('live.needDb')}</div>`;
  const ss = [...db.sessions].sort((a, b) => a.date < b.date ? 1 : -1);
  const cats = [...new Set(db.riders.map(r => r.category).filter(Boolean))].sort(byNat);
  const sel = (id, opts) => `<select id="${id}">${opts}</select>`, opt = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${label}</option>`;
  // Settings on a grid: 3 columns on a computer, 2 on a phone; what applies without a layout comes last
  const card = sc => { const o = sc.options || {}, id = sc.id, opts = ss.filter(x => !x.archived || x.id === sc.session_id);
    const f = (label, html, cls) => `<label class="field${cls ? ' ' + cls : ''}">${label}${html}</label>`;
    return `<div class="zcard scr${sc.layout_id ? ' has-lay' : ''}"><div class="shead"><div class="grow"><b>${esc(sc.name)}</b><span class="tag ${sc.live ? 'onair' : ''}">${t(sc.live ? 'live.onAir' : 'live.offAir')}</span><small>${esc(id)} · ${t(`lay.o.${sc.orientation || 'landscape'}`)}</small></div>
      <div class="sact"><button class="${sc.live ? 'ghost' : 'primary'}" data-act="scrlive" data-id="${id}">${t(sc.live ? 'live.cut' : 'live.publish')}</button>${sc.live ? `<button class="primary" data-act="scrsave" data-id="${id}">${t('live.update')}</button>` : ''}</div></div>
    <div class="fgrid">
      ${f(t('live.session'), sel(`sc-${id}-sid`, opt('', t('live.noSession')) + opts.map(x => opt(x.id, `${esc(x.name)} · ${fDate(x.date)}${sealed(x) ? ' · ' + t('seal.tag') : ''}`, x.id === sc.session_id)).join('')), 's2')}
      ${f(t('lay.orientation'), sel(`sc-${id}-ori`, ['landscape', 'portrait'].map(x => opt(x, t('lay.o.' + x), (sc.orientation || 'landscape') === x)).join('')))}
      ${f(t('lay.layout'), sel(`sc-${id}-lay`, opt('', t('lay.noLayout')) + db.layouts.map(L => opt(L.id, `${esc(L.name)} · ${t('lay.o.' + L.orientation)}${L.kind ? ' · ' + t('kind.' + L.kind) : ''}`, L.id === sc.layout_id)).join('')), 's2')}
      ${f(t('live.turn'), sel(`sc-${id}-turn`, ['auto', 'none', 'right', 'left'].map(x => opt(x, t('live.turn.' + x), (o.turn || 'auto') === x)).join('')))}
      ${f(t('live.theme'), sel(`sc-${id}-theme`, ['dark', 'light'].map(x => opt(x, t('theme.' + x), (o.theme || 'dark') === x)).join('')))}
      ${f(t('live.text'), sel(`sc-${id}-text`, TEXT_SIZES.map(x => opt(String(x), x + ' %' + (x === 100 ? ' · ' + t('live.textNormal') : ''), (+o.text || 100) === x)).join('')))}
      ${f(`<span title="${esc(t('live.rotateHelp'))}">${t('live.rotate')}</span>`, `<input id="sc-${id}-rot" type="number" min="4" max="120" inputmode="numeric" value="${+o.rotate_s || 10}" aria-describedby="sc-${id}-roth">`)}
      ${bandPicker(id, o)}
      ${f(t('live.viewNoLayout'), sel(`sc-${id}-view`, VIEWS.map(v => opt(v, t('live.view.' + v), v === sc.view)).join('')), 'nolay')}
      ${f(t('cat.label'), sel(`sc-${id}-cat`, opt('', t('cat.all')) + [...new Set([...cats, o.category].filter(Boolean))].map(c => opt(c, esc(c), c === o.category)).join('')), 'nolay')}
      ${f(t('live.message'), `<input id="sc-${id}-msg" value="${esc(o.message || '')}" maxlength="140" placeholder="${t('live.messageHint')}">`, 'sm2 nolay')}
    </div>
    <div class="note" id="sc-${id}-roth">${t('live.rotateHelp')} ${t('live.textHelp')}</div>
    <div class="sfoot2"><a class="ghost navlink" href="${esc(screenUrl(id))}" target="_blank" rel="noopener">${t('live.open')}</a><button class="ghost" data-act="scrcopy" data-id="${id}">${t('live.copyLink')}</button>
      <span class="grow"></span><button class="ghost danger" data-act="scrdel" data-id="${id}">${t(ui.scrDel === id ? 'live.confirmDelete' : 'results.delete')}</button></div></div>`; };
  return `<div class="note">${t('live.help')}</div>
    <div class="scrs">${db.screens.map(card).join('') || `<div class="hint">${t('live.none')}</div>`}</div>
    <h2>${t('live.addTitle')}</h2>
    <form class="zcard addscr" data-form="screen">
      <label class="field">${t('live.screenId')}<input id="ns-id" placeholder="ecran1" pattern="[a-z0-9-]{1,32}" autocomplete="off" required></label>
      <label class="field">${t('live.screenName').replace(/ \(.*\)$/, '')}<input id="ns-name" placeholder="${esc(t('live.screenNamePh'))}" autocomplete="off" required></label>
      ${noLayouts ? '' : `<label class="field">${t('lay.orientation')}<select id="ns-ori">${['landscape', 'portrait'].map(x => `<option value="${x}">${t('lay.o.' + x)}</option>`).join('')}</select></label>`}
      <div class="field">${t('live.theme')}<div class="seg" role="radiogroup">${['dark', 'light'].map(x => `<button type="button" role="radio" aria-pressed="${(ui.nsTheme || 'dark') === x}" aria-checked="${(ui.nsTheme || 'dark') === x}" data-act="nstheme" data-id="${x}">${t('theme.' + x)}</button>`).join('')}</div></div>
      <button class="primary" type="submit">${t('common.add')}</button>
      <div class="note">${t('live.addHelp')}</div>
    </form>`;
}
/** Colour of the zone title bands of a screen: the club colour, or one of CORE.bands (shown in the shade of the screen's theme).
 *  Buttons, not a select, so the colours can be seen; the choice is kept in a hidden field read by screenForm.
 * @param {string} id @param {ScreenOptions} o */
function bandPicker(id, o) {
  const th = o.theme === 'light' ? 'light' : 'dark', cur = CORE.bands.some(b => b.id === o.band) ? o.band : '';
  const sw = (b, label) => `<button type="button" class="sw${b ? '' : ' club'}" role="radio" aria-pressed="${cur === (b ? b.id : '')}" aria-checked="${cur === (b ? b.id : '')}" title="${esc(label)}" aria-label="${esc(label)}"
    data-act="scband" data-id="${id}" data-band="${b ? b.id : ''}"${b ? ` data-dark="${b.dark}" data-light="${b.light}" style="--c:${b[th]}"` : ''}></button>`;
  return `<div class="field full">${t('live.band')}<input type="hidden" id="sc-${id}-band" value="${cur}">
    <div class="swatches" role="radiogroup" aria-label="${esc(t('live.band'))}">${sw(null, t('band.club'))}${CORE.bands.map(b => sw(b, t('band.' + b.id))).join('')}</div></div>`;
}
/** What the Live card of a screen says. @param {string} id @returns {Partial<ScreenRow>} */
function screenForm(id) {
  const v = k => { const el = $('sc-' + id + '-' + k); return el ? el.value : ''; };
  const rot = Math.min(120, Math.max(4, parseInt(v('rot'), 10) || 10)), o = { rotate_s: rot };
  if (v('cat')) o.category = v('cat'); if (v('msg').trim()) o.message = v('msg').trim();
  if (['none', 'right', 'left'].includes(v('turn'))) o.turn = v('turn');
  if (v('theme') === 'light') o.theme = 'light';
  if (CORE.bands.some(b => b.id === v('band'))) o.band = v('band');
  if (+v('text') && +v('text') !== 100) o.text = Math.min(300, Math.max(50, +v('text')));
  const f = { session_id: v('sid') || null, view: VIEWS.includes(v('view')) ? v('view') : 'general', options: o };
  if (!noLayouts && $('sc-' + id + '-ori')) { f.orientation = v('ori') === 'portrait' ? 'portrait' : 'landscape'; f.layout_id = v('lay') || null; }
  return f;
}
/** Why this screen setting cannot be used, or '' (layout made for another orientation or another type of session). @param {Partial<ScreenRow>} f */
function screenProblem(f) {
  const L = f.layout_id && db.layouts.find(x => x.id === f.layout_id); if (!L) return '';
  if (L.orientation !== f.orientation) return t('lay.wrongOrientation', { name: L.name, o: t('lay.o.' + L.orientation) });
  const s = f.session_id && db.sessions.find(x => x.id === f.session_id);
  if (s && L.kind && kindOf(s) && kindOf(s) !== L.kind) return t('lay.wrongKind', { name: L.name, kind: t('kind.' + L.kind) });
  return '';
}
/** @param {string} id @param {Partial<ScreenRow>} patch @param {string} [msg] */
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
/** @param {Session} s @returns {'course' | 'circuit' | 'trial' | null} */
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
