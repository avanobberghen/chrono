// Browser test of the app (index.html): Live tab, locking, special accounts, with a simulated Supabase (fake-supabase.js). Run: node tests/e2e/app.e2e.js
const fs = require('fs'), path = require('path'), seed = require('./seed');
const { ROOT, serve, launch, shot, ok, done, FAKE, wait } = require('./helpers');
(async () => {
  const { server, base: BASE } = await serve(), browser = await launch();
  const now = Date.now(), S = seed(now), errs = [];
  async function open(email, opts = {}) {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 420, height: 900 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', serviceWorkers: 'block' });
    await ctx.route(/supabase-js/, r => r.fulfill({ contentType: 'application/javascript', body: FAKE }));
    const tables = JSON.parse(JSON.stringify(S.tables)); if (opts.mutate) opts.mutate(tables);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.addInitScript(([tables, accounts, email, ls, rules]) => {
      if (!self.FAKE) self.FAKE = { tables, accounts, user: email ? { id: accounts[email].id, email } : null };
      if (ls && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); Object.entries(ls).forEach(([k, v]) => localStorage.setItem('chrono:' + k, JSON.stringify(v))); }
      if (rules) self.FAKE.rules = { 'events:upsert': q => q.rows.some(r => (self.FAKE.tables.sessions.find(s => s.id === r.session_id) || {}).locked) ? { code: '42501', message: 'new row violates row-level security policy for table "events"' } : null };
    }, [tables, S.accounts, email, opts.ls || null, !!opts.rules]);
    await page.goto(BASE + 'index.html'); return page;
  }
  const F = (p, f) => p.evaluate(f);
  // ---------- admin: Live tab ----------
  const a = await open('admin@x.fr');
  await a.waitForSelector('.fab'); await a.click('[data-act="prof"]');
  ok((await a.$$('.pmenu [data-act="go"]')).length === 4 && (await a.$('.pmenu [data-act="logout"]')) !== null, 'phone: profile menu with the administration and sign-out');
  await shot(a, 'a0-phone-profile');
  await a.click('body', { position: { x: 30, y: 600 } }); await wait(100); ok((await a.$('.pmenu')) === null, 'phone: a tap outside closes the profile menu');
  await a.click('[data-act="prof"]'); await a.click('.pmenu [data-act="go"][data-id="coach"]'); await wait(200);
  ok((await a.$('.tabs [aria-selected="true"][data-id="coach"]')) !== null && (await a.$('.pmenu')) === null, 'phone: admin page from the profile menu');
  await a.click('[data-act="atab"][data-id="live"]');
  await a.waitForSelector('.zcard.scr'); await shot(a, 'a1-live', { fullPage: true });
  ok(await a.$eval('#sc-ecran1-sid', e => e.value) === S.T, 'Live tab shows the screen with its session');
  await a.selectOption('#sc-ecran1-view', 'rotation'); await a.fill('#sc-ecran1-rot', '6'); await a.fill('#sc-ecran1-msg', 'Podium à 16 h');
  await a.click('[data-act="scrsave"][data-id="ecran1"]'); await wait(400);
  let sc = await F(a, () => self.FAKE.tables.screens[0]);
  ok(sc.view === 'rotation' && sc.options.rotate_s === 6 && sc.options.message === 'Podium à 16 h' && sc.live, 'update saved: ' + JSON.stringify(sc.options));
  await a.click('[data-act="scrlive"][data-id="ecran1"]'); await wait(400);
  ok((await F(a, () => self.FAKE.tables.screens[0].live)) === false, 'cut the screen');
  ok((await a.textContent('.zcard.scr .tag')) === 'Logo', 'tag shows Logo');
  await a.selectOption('#sc-ecran1-sid', S.K); await a.selectOption('#sc-ecran1-view', 'general');
  await a.click('[data-act="scrlive"][data-id="ecran1"]'); await wait(400);
  sc = await F(a, () => self.FAKE.tables.screens[0]); ok(sc.live && sc.session_id === S.K && sc.view === 'general', 'put trial session on air');
  await a.fill('#ns-id', 'Bad id'); await a.fill('#ns-name', 'X'); await a.click('form[data-form="screen"] button[type="submit"]');
  await wait(200); ok((await F(a, () => self.FAKE.tables.screens.length)) === 1, 'invalid id refused');
  await a.fill('#ns-id', 'ecran2'); await a.fill('#ns-name', 'Vidéoprojecteur'); await a.click('form[data-form="screen"] button[type="submit"]'); await wait(400);
  ok((await a.$$('.zcard.scr')).length === 2, 'screen added');
  await a.click('[data-act="scrdel"][data-id="ecran2"]'); await wait(100);
  ok((await a.textContent('[data-act="scrdel"][data-id="ecran2"]')).includes('Confirmer'), 'delete asks confirmation');
  await a.click('[data-act="scrdel"][data-id="ecran2"]'); await wait(400);
  ok((await F(a, () => self.FAKE.tables.screens.length)) === 1, 'screen deleted');
  await shot(a, 'a2-live-after', { fullPage: true });
  // ---------- admin: lock a session ----------
  await a.click('[data-act="home"]'); await a.click(`[data-act="open"][data-id="${S.T}"]`); await a.click('[data-act="tab"][data-id="setup"]');
  await a.waitForSelector('[data-act="seal"]'); await a.click('[data-act="seal"]'); await wait(500);
  ok((await F(a, () => self.FAKE.tables.sessions[0].locked)) === true, 'lock saved in the database');
  ok((await a.textContent('h1')).includes('Verrouillée'), 'locked tag in the header');
  await shot(a, 'a3-setup-locked', { fullPage: true });
  await a.click('[data-act="tab"][data-id="chrono"]');
  ok((await a.$$('.act.go')).length === 0 && (await a.textContent('.hint.lock')).includes('verrouillée'), 'no Start buttons, banner shown');
  await shot(a, 'a4-chrono-locked');
  await a.click(`[data-act="tab"][data-id="results"]`); ok((await a.$$('[data-act="runedit"]')).length === 0, 'results not editable while locked');
  await a.click('[data-act="tab"][data-id="setup"]'); await a.click('[data-act="seal"]'); await wait(500);
  ok((await F(a, () => self.FAKE.tables.sessions[0].locked)) === false, 'unlock saved');
  await a.click('[data-act="tab"][data-id="chrono"]'); ok((await a.$$('.act.go')).length > 0, 'Start buttons back after unlock');
  // ---------- coach: normal taps still work ----------
  const c = await open('coach@x.fr');
  await c.waitForSelector('.fab'); await c.click('[data-act="prof"]');
  ok((await c.$$('.pmenu [data-act="go"]')).length === 0 && (await c.$('.pmenu [data-act="logout"]')) !== null, 'coach: profile menu without administration');
  await c.click('[data-act="prof"]');
  await c.click(`[data-act="open"][data-id="${S.T}"]`); await c.waitForSelector('.act.go');
  const n0 = await F(c, () => self.FAKE.tables.events.length);
  await c.click('.act.go'); await wait(600);
  ok((await F(c, () => self.FAKE.tables.events.length)) === n0 + 1, 'coach tap reaches the database');
  await c.click('[data-act="tab"][data-id="setup"]'); ok(!(await c.$('[data-act="seal"]')), 'coach has no lock button');
  // lock arrives from the admin while the coach is in the session
  await F(c, () => { self.FAKE.update('sessions', self.FAKE.tables.sessions[0].id, { locked: true }); }); await wait(1200);
  await c.click('[data-act="tab"][data-id="chrono"]');
  ok((await c.$$('.act.go')).length === 0, 'coach sees the lock in real time (no Start)');
  // ---------- coach offline taps refused after a lock ----------
  const ev = { id: 'off-1', session_id: S.T, rider_id: S.riders[0].id, type: 'start', ts: now - 1000, target: null };
  const c2 = await open('coach@x.fr', { rules: true, mutate: t => { t.sessions[0].locked = true; },
    ls: { me: { id: S.accounts['coach@x.fr'].id, email: 'coach@x.fr', name: 'Coach', role: 'coach' }, outbox: [{ k: 'ins', t: 'events', row: ev }], events: { [S.T]: [ev] }, sessions: S.tables.sessions.map(s => ({ ...s, locked: false })) } });
  await c2.waitForSelector('.fab'); await wait(1500);
  const st = await F(c2, () => ({ out: JSON.parse(localStorage.getItem('chrono:outbox')).length, failed: JSON.parse(localStorage.getItem('chrono:failed') || '[]').length, ev: (JSON.parse(localStorage.getItem('chrono:events'))[self.FAKE.tables.sessions[0].id] || []).some(e => e.id === 'off-1') }));
  ok(st.out === 0 && st.failed === 1 && !st.ev, 'refused tap set aside, queue not blocked: ' + JSON.stringify(st));
  ok(!(await c2.textContent('body')).includes('expirée'), 'no false "session expired"');
  const toast = await c2.$('.toast'); ok(toast && (await toast.textContent()).includes('refusé'), 'coach told the tap was refused');
  await shot(c2, 'a5-refused');
  // ---------- every tab of a timed and a trial session opens without error ----------
  const e0 = errs.length;
  for (const sid of [S.T, S.K]) {
    await a.click('[data-act="home"]'); await a.click(`[data-act="open"][data-id="${sid}"]`);
    for (const tab of ['chrono', 'results', 'analysis', 'gpx', 'export', 'setup']) {
      await a.click(`[data-act="tab"][data-id="${tab}"]`); await wait(tab === 'export' ? 1500 : 250);
      ok((await a.textContent('#app')).length > 200 && errs.length === e0, `${sid === S.T ? 'timed' : 'trial'} session, tab ${tab}`);
      if (process.env.SHOTS && tab === 'export' && sid === S.T && await F(a, () => !!self.__chrono.ui.pdf)) require('fs').writeFileSync(require('path').join(__dirname, 'shots', 'export-timed.pdf'), Buffer.from(await F(a, () => Array.from(self.__chrono.ui.pdf.bytes))));   // to look at
    }
  }
  ok(await F(a, () => !!self.__chrono.ui.pdf), 'PDF prepared in the Export tab');
  await shot(a, 'a6-export', { fullPage: true });
  // judging a trial passage: start, gates, finish → one 'trial' row in the database
  await a.click('[data-act="tab"][data-id="chrono"]'); await wait(200);
  const nT = await F(a, () => self.FAKE.tables.events.filter(e => e.type === 'trial').length);
  await a.evaluate(() => { const A = self.__chrono.A, ui = self.__chrono.ui, r = self.__chrono.db.sessions.find(s => s.id === ui.sid).rider_ids[0];
    A.topen({ id: r }); A.tgo({ id: r }); self.__chrono.render(); });
  await wait(200);
  const gap = await a.evaluate(() => { const p = document.querySelector('.pen .act[data-d="1"]'), s = document.querySelector('.act.stop[data-act="tstop"]'); return p && s ? s.getBoundingClientRect().top - p.getBoundingClientRect().bottom : -1; });
  ok(gap >= 40, 'Stop is well apart from the penalty button (' + Math.round(gap) + ' px)');
  await shot(a, 'a3b-trial-judging');
  await a.evaluate(() => { const A = self.__chrono.A, ui = self.__chrono.ui, r = self.__chrono.db.sessions.find(s => s.id === ui.sid).rider_ids[0];
    A.tstop({ id: r }); A.tgate({ id: r, i: '0' }); A.tfin({ id: r }); self.__chrono.render(); });
  await wait(700);
  ok(!(await a.$('.toast')), 'no pop-up after saving a passage');
  ok((await F(a, () => self.FAKE.tables.events.filter(e => e.type === 'trial').length)) === nT + 1, 'trial passage judged and saved');
  ok(errs.length === e0, 'no error while judging');
  // ---------- computer layout: side menu and profile ----------
  ok(!(await a.$('.side')), 'phone width: no side menu');
  const d = await open('admin@x.fr', { viewport: { width: 1366, height: 800 } });
  await d.waitForSelector('.side'); await wait(300);
  ok(await d.$('.fab') === null && await d.$('.list.cards') !== null, 'computer: side menu, sessions as cards, no round + button');
  ok((await d.$$('.side [data-act="open"]')).length === 2, 'side menu lists the sessions of today and later');
  await d.click('.side [data-act="open"]'); await wait(200);
  ok((await d.textContent('.crumbs')).includes('Sessions') && (await d.$('.side .nav.sub.on')) !== null, 'session opened from the side menu, highlighted, breadcrumb');
  await d.click('[data-act="go"][data-id="coach"]'); await wait(300);
  ok((await d.textContent('.page h1')).startsWith('Encadrants') && (await d.$('.tabs.hidden')) !== null, 'admin page from the side menu, no tabs');
  await d.click('[data-act="go"][data-id="live"]'); await wait(300); ok((await d.$$('.zcard.scr')).length === 1, 'Live page from the side menu');
  await d.click('[data-act="prof"]'); await wait(100); ok((await d.$('.pmenu')) !== null, 'profile menu opens');
  await d.click('[data-act="prof"]'); await wait(100); ok((await d.$('.pmenu')) === null, 'profile menu closes');
  await d.click('[data-act="prof"]'); await d.selectOption('#lang-pick', 'en'); await wait(200);
  ok((await d.textContent('.side')).includes('Riders') && (await d.$('.pmenu')) === null, 'language changed from the profile menu');
  await d.click('[data-act="prof"]'); await d.selectOption('#lang-pick', 'fr'); await wait(200);
  const bg = () => d.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await d.click('[data-act="prof"]'); await d.selectOption('#theme-pick', 'dark'); await wait(200); const darkBg = await bg();
  await d.click('[data-act="prof"]'); await d.selectOption('#theme-pick', 'light'); await wait(200); const lightBg = await bg();
  ok(darkBg !== lightBg && (await F(d, () => localStorage.getItem('chrono:mode'))) === '"light"', 'app theme chosen in the profile menu: ' + darkBg + ' → ' + lightBg);
  await d.click('[data-act="prof"]'); await d.selectOption('#theme-pick', 'auto'); await wait(200);
  await d.click('.side [data-act="new"]'); await wait(150); ok((await d.$('.veil .sheet')) !== null, 'new session window from the side menu');
  await d.click('[data-act="close"]');
  await d.setViewportSize({ width: 700, height: 900 }); await wait(300); ok(!(await d.$('.side')) && (await d.$('.back')) !== null && (await d.$('.tabs:not(.hidden)')) !== null, 'narrow window: phone layout again');
  await d.setViewportSize({ width: 1366, height: 800 }); await wait(300); ok(!!(await d.$('.side')), 'wide again: side menu back');
  await shot(d, 'a7-desktop');
  // ---------- riders' gender ----------
  await d.click('[data-act="go"][data-id="youth"]'); await wait(200);
  await d.fill('#new-youth', 'Alice Test'); await d.fill('#new-cat', 'U15'); await d.selectOption('#new-gen', 'F'); await d.click('form[data-form="youth"] button'); await wait(500);
  ok((await F(d, () => (self.FAKE.tables.riders.find(r => r.name === 'Alice Test') || {}).gender)) === 'F', 'new rider saved with her gender');
  await d.click('.linkrow >> text=Léo Martin'); await d.selectOption('#r-gen', 'M'); await d.click('form[data-form="rider"] button[type="submit"]'); await wait(400);
  ok((await F(d, () => self.FAKE.tables.riders.find(r => r.name === 'Léo Martin').gender)) === 'M', 'gender changed in the rider sheet');
  // ---------- display layouts: editor ----------
  await d.click('[data-act="go"][data-id="layouts"]'); await wait(300);
  ok((await d.$$('.zcard.lay')).length === 1, 'Layouts page lists the saved layout');
  await shot(d, 'a7b-layouts');
  await d.click('[data-act="laynew"]'); await wait(200);
  await d.fill('#lay-name', 'Test U11'); await d.dispatchEvent('#lay-name', 'change');
  await d.click('[data-act="zaddcol"]'); await wait(100);
  ok((await d.$$('#lay-canvas .lcell')).length === 2 && (await d.$('#lay-canvas .lcell.sel[data-c="1"]')) !== null, 'column added, new zone selected');
  await d.selectOption('#z-cat', 'U11'); await wait(100); await d.selectOption('#z-gen', 'F'); await wait(100);
  ok((await d.textContent('#lay-canvas .lcell.sel b')) === 'U11 · Filles', 'zone shows U11 girls');
  await d.click('[data-act="zaddrow"]'); await wait(100); await d.selectOption('#z-type', 'message'); await wait(100); await d.fill('#z-msg', 'Bravo à tous'); await d.dispatchEvent('#z-msg', 'change'); await wait(100);
  ok((await d.$$('#lay-canvas .lrow')).length === 2, 'row added');
  const bar = await d.$('#lay-canvas .hdl.v'), bb = await bar.boundingBox();
  await d.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await d.mouse.down(); await d.mouse.move(bb.x + bb.width / 2 + 120, bb.y + bb.height / 2, { steps: 5 }); await d.mouse.up(); await wait(200);
  const ws = await F(d, () => self.__chrono.ui.lay.grid.rows[0].cols.map(c => c.w)); ok(ws[0] > ws[1], 'dragging the bar resizes the columns ' + JSON.stringify(ws));
  // several zones: Ctrl + click, same width, then a drag moves them together
  await d.click('#lay-canvas .lcell[data-r="1"][data-c="0"]'); await d.click('[data-act="zaddcol"]'); await wait(100);
  await d.click('#lay-canvas .lcell[data-r="1"][data-c="0"]'); await d.click('#lay-canvas .lcell[data-r="0"][data-c="0"]', { modifiers: ['Control'] }); await wait(100);
  ok((await d.$$('#lay-canvas .lcell.sel')).length === 2 && (await d.textContent('.ledside h2')).includes('2 zones'), 'Ctrl + click chooses two zones');
  await d.fill('#z-w', '70'); await d.dispatchEvent('#z-w', 'change'); await wait(100);
  const share = rows => rows.map(r => r.cols[0].w / r.cols.reduce((a, c) => a + c.w, 0));
  let sh = share(await F(d, () => self.__chrono.ui.lay.grid.rows)); ok(sh.every(x => Math.abs(x - 0.7) < 0.01), 'both chosen zones at 70 % of their row ' + JSON.stringify(sh));
  const bar0 = await d.$('#lay-canvas .lrow[data-r="0"] .hdl.v'), b0 = await bar0.boundingBox();
  await d.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2); await d.mouse.down(); await d.mouse.move(b0.x + b0.width / 2 - 150, b0.y + b0.height / 2, { steps: 5 }); await d.mouse.up(); await wait(200);
  sh = share(await F(d, () => self.__chrono.ui.lay.grid.rows)); ok(sh[0] < 0.65 && Math.abs(sh[0] - sh[1]) < 0.01, 'dragging one bar resizes the other chosen zone in proportion ' + JSON.stringify(sh));
  await d.selectOption('#z-gen', 'M'); await wait(100);
  ok((await F(d, () => self.__chrono.ui.lay.grid.rows.map(r => r.cols[0].stack[0].zone.gender))).every(g => g === 'M'), 'a field applies to every chosen zone');
  await d.selectOption('#z-gen', ''); await wait(100);
  await d.click('#lay-canvas .lcell[data-r="0"][data-c="0"]', { modifiers: ['Control'] }); await wait(100);
  ok((await d.$$('#lay-canvas .lcell.sel')).length === 1, 'Ctrl + click again takes the zone out of the choice');
  await d.click('[data-act="layori"][data-id="portrait"]'); await d.selectOption('#lay-kind', 'trial'); await wait(100);
  await d.click('#lay-canvas .lcell[data-r="0"][data-c="1"]'); await wait(100);
  await d.click('[data-act="layband"][data-id="violet"]'); await wait(100);
  ok((await d.$$('[data-act="layband"][aria-pressed="true"]')).length === 1 && (await d.inputValue('#lay-name')) === 'Test U11', 'title colour chosen for the zone');
  await d.click('[data-act="zaddbelow"]'); await wait(100);
  ok((await d.$$('#lay-canvas .lcol[data-r="0"][data-c="1"] .lcell')).length === 2 && (await d.$('#lay-canvas .lcell.sel[data-r="0"][data-c="1"][data-k="1"]')) !== null, 'zone below: the column now has 2 zones');
  ok((await d.$$('#lay-canvas .lcol[data-r="0"][data-c="0"] .lcell')).length === 1, 'the next column keeps its single zone');
  await d.click('#lay-fit'); await wait(100); ok((await F(d, () => self.__chrono.ui.lay.grid.fit)) === false, 'fitting the heights can be turned off'); await d.click('#lay-fit'); await wait(100);
  await shot(d, 'a8b-layout-stack');
  await shot(d, 'a8-layout-editor');
  await d.click('[data-act="laysave"]'); await wait(500);
  const saved = await F(d, () => self.FAKE.tables.layouts.find(l => l.name === 'Test U11'));
  ok(saved && saved.orientation === 'portrait' && saved.kind === 'trial' && saved.grid.rows.length === 2 && saved.grid.rows[0].cols[1].stack[0].zone.category === 'U11' && saved.grid.rows[0].cols[1].stack[0].zone.gender === 'F' && saved.grid.rows[0].cols[1].stack[0].zone.band === 'violet' && saved.grid.rows[0].cols[1].stack.length === 2 && saved.grid.rows[1].cols[0].stack[0].zone.message === 'Bravo à tous' && saved.grid.fit === undefined, 'layout saved with its zones');
  ok((await d.$$('.zcard.lay')).length === 2, 'back to the list after saving');
  // ---------- screens: orientation and layout ----------
  await d.click('[data-act="go"][data-id="live"]'); await wait(300);
  await d.selectOption('#sc-ecran1-lay', S.LAYOUT); await d.selectOption('#sc-ecran1-ori', 'landscape'); await d.click('[data-act="scrsave"][data-id="ecran1"]'); await wait(300);
  ok((await F(d, () => self.FAKE.tables.screens[0].layout_id)) !== S.LAYOUT && (await d.textContent('.toast')).toLowerCase().includes('vertical'), 'portrait layout refused on a landscape screen');
  await d.selectOption('#sc-ecran1-ori', 'portrait'); await d.selectOption('#sc-ecran1-turn', 'left');
  await d.click('[data-act="scrsave"][data-id="ecran1"]'); await wait(400);
  ok((await F(d, () => self.FAKE.tables.screens[0].options.turn)) === 'left', 'picture rotation saved with the screen');
  ok(await d.$eval('#sc-ecran1-view', el => el.offsetParent === null) && await d.$eval('#sc-ecran1-msg', el => el.offsetParent === null) && await d.$eval('#sc-ecran1-rot', el => el.offsetParent !== null), 'with a layout: simple display settings hidden, page change kept');
  const scr1 = await F(d, () => self.FAKE.tables.screens[0]); ok(scr1.layout_id === S.LAYOUT && scr1.orientation === 'portrait', 'screen gets the layout and the portrait orientation');
  const lid = saved.id; await d.selectOption('#sc-ecran1-lay', lid); await d.selectOption('#sc-ecran1-sid', S.T); await d.click('[data-act="scrsave"][data-id="ecran1"]'); await wait(300);
  ok((await d.textContent('.toast')).includes('Trial'), 'trial layout refused for a timed session');
  await d.fill('#ns-id', 'ecran3'); await d.fill('#ns-name', 'TV verticale'); await d.selectOption('#ns-ori', 'portrait'); await d.click('[data-act="nstheme"][data-id="light"]'); await d.click('form[data-form="screen"] button[type="submit"]'); await wait(400);
  ok((await F(d, () => ((self.FAKE.tables.screens.find(x => x.id === 'ecran3') || {}).options || {}).theme)) === 'light', 'new screen created with the light theme');
  ok((await F(d, () => (self.FAKE.tables.screens.find(x => x.id === 'ecran3') || {}).orientation)) === 'portrait', 'new screen created in portrait');
  await shot(d, 'a9-screens');
  await d.click('[data-act="prof"]'); await d.click('.pmenu [data-act="logout"]'); await wait(300);
  ok((await d.$('form.login')) !== null && !(await d.$('.side')), 'sign-out from the profile menu');
  // ---------- screen and sync accounts in the app ----------
  const sc1 = await open('ecran@x.fr'); await sc1.waitForURL(/screen\.html/, { timeout: 5000 }).catch(() => {}); ok(/screen\.html/.test(sc1.url()), 'screen account is sent to screen.html');
  const sy = await open('sync@x.fr'); await wait(1000); ok((await sy.textContent('body')).includes("agent du PC"), 'sync account refused in the app');
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs).slice(0, 400));
  await browser.close(); server.close(); done();
})().catch(e => { console.error(e); process.exit(1); });
