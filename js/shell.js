/* Chrono app, shell.js: the computer layout. On a wide screen the page sits next to a side menu: the app's name
   and logo at the top left, the sessions and, for admins, the administration, and the profile (sign-out,
   language, version) at the bottom left.
   Phones and narrow windows keep the one-column layout: nothing here is used there.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

const WIDE = '(min-width: 960px)';
/** True on a computer-sized window: the side menu layout is used. */
const wide = () => !!(self.matchMedia && matchMedia(WIDE).matches);
const SHELL_VIEWS = ['home', 'session', 'admin'];
const usesShell = () => wide() && !!db.me && SHELL_VIEWS.includes(ui.view);

/** Two letters for the profile button. @param {string} n */
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
// Line icons (24×24, drawn with the text colour)
const ICONS = {
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
  riders: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.4 3.5 5.2"/>',
  coaches: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c1-4 3.9-6 7.5-6s6.5 2 7.5 6"/><path d="m15.5 4 1.5 1.5L20 2.5"/>',
  live: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><circle cx="12" cy="10.5" r="2.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>'
};
const icon = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

/** The profile menu: account, (on a phone) the administration, language, update, version, sign-out.
 * @param {boolean} withAdmin add the administration pages (phone: there is no side menu) @returns {string} */
function profMenu(withAdmin) {
  const me = db.me, langs = SET.languages.filter(k => LANGS[k]);
  const go = (id, ico, label) => `<button class="pline" role="menuitem" data-act="go" data-id="${id}">${icon(ico)}${label}</button>`;
  return `<div class="pmenu" role="menu">
      <div class="phead"><b>${esc(me.name)}</b><small>${esc(me.email)} · ${t(me.role === 'admin' ? 'role.admin' : 'role.coach')}</small></div>
      ${withAdmin && isAdmin() ? `<div class="pgroup">${t('side.admin')}</div>${go('youth', 'riders', t('side.riders'))}${go('coach', 'coaches', t('side.coaches'))}<div class="pgroup">${t('side.live')}</div>${go('live', 'live', t('side.screens'))}${go('layouts', 'grid', t('side.layouts'))}<div class="psep"></div>` : ''}
      <label class="pline">${t('theme.label')}<select id="theme-pick">${['auto', 'light', 'dark'].map(k => `<option value="${k}" ${appMode() === k ? 'selected' : ''}>${t('theme.' + k)}</option>`).join('')}</select></label>
      ${langs.length > 1 ? `<label class="pline">${t('footer.language')}<select id="lang-pick">${langs.map(k => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${esc(LANGS[k]._name || k)}</option>`).join('')}</select></label>` : ''}
      <button class="pline" role="menuitem" data-act="checkupdate">${icon('refresh')}${t('footer.checkUpdate')}</button>
      ${VERSION ? `<div class="pline muted">${t('footer.version', { v: esc(VERSION) })}</div>` : ''}
      <button class="pline danger" role="menuitem" data-act="logout">${icon('logout')}${t('home.signOut')}</button></div>`;
}
/** Phone layout: the round profile button at the top right of the page, with its menu. */
const profTop = () => db.me ? `<div class="pwrap top"><button class="prof mini" data-act="prof" aria-haspopup="menu" aria-expanded="${!!ui.prof}" aria-label="${esc(t('side.profile', { name: db.me.name }))}"><span class="ava">${esc(initials(db.me.name))}</span></button>${ui.prof ? profMenu(true) : ''}</div>` : '';

/** The page with the side menu around it. @param {string} page the view's HTML */
function shell(page) {
  const me = db.me, td = today(), [c, lab] = netLabel();
  const soon = db.sessions.filter(s => !s.archived && s.date >= td).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : byNat(a.name, b.name)).slice(0, 6);
  const on = (v, tab) => ui.view === v && (!tab || ui.adminTab === tab) ? ' on' : '';
  const item = (act, id, ico, label, cls, extra) => `<button class="nav${cls}" data-act="${act}" data-id="${id}"${cls.includes('on') ? ' aria-current="page"' : ''}>${icon(ico)}<span>${label}</span>${extra || ''}</button>`;
  const menu = ui.prof ? profMenu(false) : '';
  const onAir = db.screens.filter(x => x.live).length;
  return `<div class="shell"><aside class="side" aria-label="${t('side.menu')}">
    <button class="sbrand" data-act="go" data-id="home">${logoImg('')}<span><b>${esc(SET.appName)}</b><small>${esc(SET.clubName)}</small></span></button>
    <button class="primary newbtn" data-act="new">${icon('plus')}${t('home.newSession')}</button>
    <nav class="snav">
      ${item('go', 'home', 'list', t('side.sessions'), on('home'))}
      ${soon.map(s => `<button class="nav sub${ui.view === 'session' && ui.sid === s.id ? ' on' : ''}" data-act="open" data-id="${s.id}"><span>${esc(s.name)}</span><small>${s.date === td ? t('home.todayTag') : fDate(s.date)}</small></button>`).join('')}
      ${ui.view === 'session' && cur() && !soon.some(s => s.id === ui.sid) ? `<button class="nav sub on" aria-current="page"><span>${esc(cur().name)}</span><small>${fDate(cur().date)}</small></button>` : ''}
      ${isAdmin() ? `<div class="navh">${t('side.admin')}</div>
      ${item('go', 'youth', 'riders', t('side.riders'), on('admin', 'youth'), `<em>${db.riders.filter(r => r.active !== false).length}</em>`)}
      ${item('go', 'coach', 'coaches', t('side.coaches'), on('admin', 'coach'), `<em>${db.coaches.length || ''}</em>`)}
      <div class="navh">${t('side.live')}</div>
      ${item('go', 'live', 'live', t('side.screens'), on('admin', 'live'), onAir ? `<em class="onair" title="${esc(t('live.onAir'))}">${onAir}</em>` : '')}
      ${item('go', 'layouts', 'grid', t('side.layouts'), on('admin', 'layouts'))}` : ''}
    </nav>
    <div class="sfoot"><button class="net ${c}" data-net data-act="sync"><i></i>${esc(lab)}</button>
      <div class="pwrap">${menu}<button class="prof" data-act="prof" aria-haspopup="menu" aria-expanded="${!!ui.prof}"><span class="ava">${esc(initials(me.name))}</span><span class="pwho"><b>${esc(me.name)}</b><small>${t(me.role === 'admin' ? 'role.admin' : 'role.coach')}</small></span>${icon('chevron')}</button></div></div>
  </aside><main class="main v-${ui.view}">${page}</main></div>`;
}
