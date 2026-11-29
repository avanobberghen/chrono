// Browser test of the result screen (screen.html), with a simulated Supabase (fake-supabase.js). Run: node tests/e2e/screen.e2e.js
const fs = require('fs'), path = require('path'), seed = require('./seed');
const { ROOT, serve, launch, shot, ok, done, FAKE, wait } = require('./helpers');
(async () => {
  const { server, base: BASE } = await serve(), browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  await ctx.route(/supabase-js/, r => r.fulfill({ contentType: 'application/javascript', body: FAKE }));
  const now = Date.now(), S = seed(now);
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript(([tables, accounts]) => { const off = localStorage.getItem('fakeOffline') === '1'; self.FAKE = { tables, accounts, user: off ? { id: accounts['ecran@x.fr'].id } : null, offline: off }; }, [S.tables, S.accounts]);
  // 1. sign-in screen
  await page.goto(BASE + 'screen.html?ecran=ecran1'); await page.waitForSelector('#login');
  await shot(page, 's0-login'); ok(true, 'login form shown when signed out');
  await page.fill('#l-mail', 'ecran@x.fr'); await page.fill('#l-pass', 'bad'); await page.click('#login button'); await page.waitForSelector('.err');
  ok((await page.textContent('.err')).includes('incorrect'), 'wrong password message');
  await page.fill('#l-pass', 'pw'); await page.click('#login button');
  await page.waitForSelector('table'); await page.waitForTimeout(300);
  const rows = await page.$$eval('tbody tr', t => t.length); ok(rows === 12, 'general ranking: 12 rows on page 1 (got ' + rows + ')');
  ok((await page.textContent('.ttl small')).includes('1/2'), 'page indicator 1/2');
  const first = await page.$$eval('tbody tr:first-child td', t => t.map(x => x.textContent));
  await shot(page, 's1-general');
  // ranking matches core.js computed by hand
  const ranked = await page.evaluate(() => { const C = self.CHRONO_CORE, evs = self.FAKE.tables.events.filter(e => e.session_id === self.__screen.st.sess.id); return C.timedRank(C.runsOf(evs).runs).map(x => x.best); });
  ok(first[3] === await page.evaluate(ms => self.CHRONO_CORE.fmt(ms), ranked[0]), 'first row is the best time ' + first[3]);
  // text size of the screen (Admin > Live > Screens): bigger rows, fewer per page
  const fs0 = await page.$eval('tbody td', el => parseFloat(getComputedStyle(el).fontSize));
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { options: { text: 150 }, updated_at: new Date().toISOString() })); await page.waitForTimeout(1200);
  const fs1 = await page.$eval('tbody td', el => parseFloat(getComputedStyle(el).fontSize)), n1 = await page.$$eval('tbody tr', t => t.length);
  ok(Math.abs(fs1 / fs0 - 1.5) < 0.05 && n1 === 8, 'text at 150 %: ' + fs0 + ' → ' + fs1 + 'px, ' + n1 + ' rows');
  await shot(page, 's1b-text150');
  await page.keyboard.press('-'); await page.waitForTimeout(1200);
  ok(await page.$eval('tbody td', el => parseFloat(getComputedStyle(el).fontSize)) < fs1, 'the - key makes the text smaller on this device');
  await page.keyboard.press('0');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { options: {}, updated_at: new Date().toISOString() })); await page.waitForTimeout(1200);
  ok(await page.$eval('tbody td', el => parseFloat(getComputedStyle(el).fontSize)) === fs0, 'back to the normal size');
  // 2. new finish arrives in real time and is highlighted
  await page.evaluate(([T, r]) => { const n = Date.now(); self.FAKE.insert('events', { id: 'n-start', session_id: T, rider_id: r, type: 'start', ts: n - 50000, target: null, data: null, created_at: new Date().toISOString() });
    self.FAKE.insert('events', { id: 'n-fin', session_id: T, rider_id: r, type: 'finish', ts: n, target: null, data: null, created_at: new Date().toISOString() }); }, [S.T, S.riders[5].id]);
  await page.waitForTimeout(900);
  const fresh = await page.$$eval('tr.fresh td:nth-child(2)', t => t.map(x => x.textContent));
  ok(fresh.length === 1 && fresh[0] === S.riders[5].name, 'new best time shown first and highlighted: ' + fresh);
  ok((await page.$$eval('tbody tr:first-child td', t => t[1].textContent)) === S.riders[5].name, 'new leader on top');
  await shot(page, 's2-fresh');
  // 3. admin switches view: rotation by category, then latest finishes
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { view: 'rotation', options: { rotate_s: 4 }, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000);
  ok((await page.textContent('.ttl small')).startsWith('U11'), 'rotation starts with U11: ' + await page.textContent('.ttl small'));
  await shot(page, 's3-rotation-u11');
  await page.waitForTimeout(4300);
  ok((await page.textContent('.ttl small')).startsWith('U13'), 'rotation moves to U13 after 4 s');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { view: 'last', options: { message: 'Remise des prix à 16 h' }, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000);
  ok((await page.textContent('.ttl small')).includes('Dernières'), 'latest finishes view');
  ok((await page.textContent('.banner')).includes('16 h'), 'message banner');
  await shot(page, 's4-last');
  // 4. trial session
  await page.evaluate(K => self.FAKE.update('screens', 'ecran1', { session_id: K, view: 'general', options: {}, updated_at: new Date().toISOString() }), S.K);
  await page.waitForTimeout(1000);
  const th = await page.$$eval('th', t => t.map(x => x.textContent)); ok(th.includes('Points') && th.includes('Pén.'), 'trial columns ' + th.join('|'));
  const tr = await page.evaluate(() => { const C = self.CHRONO_CORE; return C.trialRank(self.__screen.st.evs, self.__screen.st.sess.rider_ids).map(x => x.pts); });
  const shown = await page.$$eval('tbody tr td:nth-child(4)', t => t.map(x => +x.textContent));
  ok(JSON.stringify(shown) === JSON.stringify(tr.slice(0, 12)), 'trial points match core.js: ' + shown.join(','));
  await shot(page, 's5-trial');
  // 5. ranking published by the competition PC replaces the computed one
  await page.evaluate(K => self.FAKE.insert('published_results', { session_id: K, seq: 3, source: 'excel', published_at: new Date().toISOString(), payload: { title: 'Trial du club — officiel', tables: [
    { name: 'U13', columns: ['#', 'Dossard', 'Nom', 'Club', 'Points', 'Pén.'], rows: [[1, 12, 'Léo Martin', 'CBC', 48, 2], [2, 7, 'Emma Bernard', 'VC Mulhouse', 45, 3]] },
    { name: 'U15', columns: ['#', 'Dossard', 'Nom', 'Club', 'Points', 'Pén.'], rows: [[1, 31, 'Hugo Petit', 'CBC', 52, 1]] }] } }), S.K);
  await page.waitForTimeout(1000);
  ok((await page.textContent('.ttl b')).includes('officiel'), 'published title');
  ok((await page.textContent('.info')).includes('classement officiel'), 'source shown: official ranking');
  await shot(page, 's6-published');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { view: 'category', options: { category: 'U15' }, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000);
  ok((await page.textContent('.ttl small')) === 'U15', 'published: one category');
  // 6. message only, then cut
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { view: 'message', options: { message: 'Pause déjeuner — reprise à 13 h 30' }, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000); ok((await page.textContent('.msg')).includes('13 h 30'), 'message view');
  await shot(page, 's7-message');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { live: false, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000); ok(await page.$('.tv.idle') !== null, 'cut: club logo');
  await shot(page, 's8-logo');
  // 7. network lost: last data kept, offline dot
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { live: true, view: 'general', session_id: self.FAKE.tables.sessions[0].id, options: {}, updated_at: new Date().toISOString() }));
  await page.waitForTimeout(1000);
  await page.evaluate(() => { self.FAKE.offline = true; dispatchEvent(new Event('offline')); });
  await page.waitForTimeout(800); ok(await page.$('.dot.off') !== null && (await page.$$('tbody tr')).length > 0, 'offline: ranking kept, red dot');
  // reload while offline: kept model shown
  await page.evaluate(() => localStorage.setItem('fakeOffline', '1')); await page.reload(); await page.waitForTimeout(1500);
  ok((await page.$$('tbody tr')).length > 0 && await page.$('.dot.off') !== null, 'reload offline: kept ranking shown');
  await shot(page, 's9-offline');
  // 8. portrait screen
  await page.evaluate(() => { localStorage.removeItem('fakeOffline'); }); await page.setViewportSize({ width: 720, height: 1280 }); await page.waitForTimeout(600);
  await shot(page, 's10-portrait');
  ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), 'portrait: no overflow');
  await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(300);
  ok(await page.evaluate(() => { const m = document.querySelector('main'), tb = document.querySelector('table'); return tb.getBoundingClientRect().bottom <= m.getBoundingClientRect().bottom + 1; }), 'landscape: 12 rows fit');
  // 8b. display layout on a portrait screen, shown on a landscape output: turned by a quarter turn
  await page.evaluate(() => { self.FAKE.offline = false; dispatchEvent(new Event('online')); });   // network back: the screen reconnects
  await page.evaluate(([L, T]) => self.FAKE.update('screens', 'ecran1', { layout_id: L, orientation: 'portrait', session_id: T, live: true, updated_at: new Date().toISOString() }), [S.LAYOUT, S.T]);
  await page.waitForSelector('.zn', { timeout: 5000 }); await wait(1200);
  ok((await page.$$('.zn')).length === 5, 'layout: 5 zones');
  ok(/rotate\(90deg\)/.test(await page.evaluate(() => document.getElementById('scr').style.transform)), 'portrait screen on a landscape output is turned');
  const titles = await page.$$eval('.zh b', t => t.map(x => x.textContent));
  ok(titles.includes('U11 · Garçons') && titles.includes('U11 · Filles') && titles.includes('U13'), 'zone titles ' + titles.join(' | '));
  const boys = new Set(S.riders.filter(r => r.category === 'U11' && r.gender === 'M').map(r => r.name));
  const z0 = await page.$$eval('.zn[data-k="0-0-0"] tbody td.nm', t => t.map(x => x.textContent));
  ok(z0.length > 0 && z0.every(n => boys.has(n)), 'U11 boys zone shows only U11 boys (' + z0.length + ' rows)');
  ok((await page.textContent('.zn[data-k="0-1-0"]')).includes('Pas encore'), 'U11 girls zone: no result yet');
  ok((await page.textContent('.zn[data-k="2-0-0"]')).includes('16 h') && (await page.$('.zn[data-k="1-1-0"] .zclock')) !== null, 'message zone and logo zone');
  const over = await page.evaluate(() => [...document.querySelectorAll('.zn .zb')].filter(b => b.scrollHeight > b.clientHeight + 2).map(b => b.parentElement.dataset.k + ':' + b.scrollHeight + '>' + b.clientHeight)); ok(!over.length, 'every zone fits its rows (paged) ' + over);
  await shot(page, 's12-layout-portrait');
  ok(await page.evaluate(() => document.body.classList.contains('tv-dark')), 'dark theme by default');
  ok(await page.$$eval('.zn[data-k="0-0-0"] .medal', m => m.length === 3 && m[0].classList.contains('m1') && m[0].textContent === '1'), 'positions 1 to 3 shown as medals');
  await page.evaluate(() => { self.FAKE.tables.layouts.forEach(l => { l.grid.band = 'green'; }); self.FAKE.update('screens', 'ecran1', { options: { theme: 'light' }, updated_at: new Date().toISOString() }); }); await wait(1200);
  ok(await page.evaluate(() => document.body.classList.contains('tv-light') && getComputedStyle(document.body).backgroundColor === 'rgb(220, 227, 236)'), 'light theme chosen in Admin');
  ok(await page.$eval('.zn .zh', el => getComputedStyle(el).backgroundColor) === 'rgb(23, 99, 58)', 'green title bands, light shade');
  await shot(page, 's13-layout-light');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { options: {}, updated_at: new Date().toISOString() })); await wait(1200);
  await page.evaluate(() => { self.FAKE.tables.riders.forEach(r => { r.g0 = r.gender; r.gender = ''; }); self.FAKE.update('screens', 'ecran1', { updated_at: new Date().toISOString() }); });
  await wait(1200); ok((await page.textContent('.zn[data-k="0-0-0"]')).includes('genre renseigné'), 'zone empty because riders have no gender: the screen says so');
  await page.evaluate(() => { self.FAKE.tables.riders.forEach(r => { r.gender = r.g0; }); self.FAKE.update('screens', 'ecran1', { updated_at: new Date().toISOString() }); }); await wait(1200);
  // columns cut into zones (2 on the left, 1 + logo on the right), heights fitted to the content, a colour per zone
  await page.evaluate(L => self.FAKE.update('layouts', L, { grid: { rows: [{ h: 1, cols: [
    { w: 1, stack: [{ h: 1, zone: { type: 'ranking', category: 'U11', gender: 'M', band: 'red' } }, { h: 1, zone: { type: 'ranking', category: 'U11', gender: 'F' } }, { h: 1, zone: { type: 'ranking', category: 'U13', gender: '' } }] },
    { w: 1, stack: [{ h: 2, zone: { type: 'ranking', category: 'U13', gender: 'F' } }, { h: 1, zone: { type: 'logo' } }] }] }] }, updated_at: new Date().toISOString() }), S.LAYOUT);
  await wait(1200);
  const hz = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.zn')].map(el => [el.dataset.k, Math.round(el.getBoundingClientRect().width)])));   // turned page: height on screen = width
  ok(Object.keys(hz).length === 5 && hz['0-0-1'] < hz['0-0-0'] && hz['0-0-1'] < hz['0-0-2'], 'zones stacked in columns; the empty one shrinks ' + JSON.stringify(hz));
  const over2 = await page.evaluate(() => [...document.querySelectorAll('.zn .zb')].filter(b => b.scrollHeight > b.clientHeight + 2).map(b => b.parentElement.dataset.k + ':' + b.scrollHeight + '>' + b.clientHeight).join(' ')); ok(!over2, over2 + ' ' + 'fitted zones show their rows without overflow');
  ok(await page.$eval('.zn[data-k="0-0-0"] .zh', el => getComputedStyle(el).backgroundColor) === 'rgb(180, 38, 32)' && await page.$eval('.zn[data-k="0-0-2"] .zh', el => getComputedStyle(el).backgroundColor) !== 'rgb(180, 38, 32)', 'title colour chosen per zone');
  await shot(page, 's13b-layout-stacks');
  await page.evaluate(L => self.FAKE.update('layouts', L, { grid: { rows: [{ h: 1, cols: [{ w: 1, zone: { type: 'last', category: 'U13', gender: 'F', title: 'Arrivées filles' } }] }] }, updated_at: new Date().toISOString() }), S.LAYOUT);
  await wait(1200); ok((await page.$$('.zn')).length === 1 && (await page.textContent('.zh b')) === 'Arrivées filles', 'layout changed in Admin: screen follows');
  await page.evaluate(() => self.FAKE.update('screens', 'ecran1', { layout_id: null, orientation: 'landscape', updated_at: new Date().toISOString() }));
  await wait(1200); ok((await page.$$('.zn')).length === 0 && (await page.evaluate(() => document.getElementById('scr').style.transform)) === '', 'layout removed: simple display, not turned');
  // preview of a layout by an admin
  const pv = await ctx.newPage(); await pv.addInitScript(([tables, accounts]) => { self.FAKE = { tables, accounts, user: { id: accounts['admin@x.fr'].id, email: 'admin@x.fr' } }; }, [S.tables, S.accounts]);
  await pv.goto(BASE + 'screen.html?preview=' + S.LAYOUT + '&session=' + S.T); await pv.waitForSelector('.zn', { timeout: 5000 });
  ok((await pv.$$('.zn')).length === 5 && (await pv.textContent('.info')).includes('aperçu'), 'admin preview of a layout');
  // portrait monitor (turned in the system settings) with a window that is not full screen: nothing is turned
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, screen: { width: 1080, height: 1920 }, locale: 'fr-FR' });
  await ctx2.route(/supabase-js/, r => r.fulfill({ contentType: 'application/javascript', body: FAKE }));
  const tables2 = JSON.parse(JSON.stringify(S.tables)); Object.assign(tables2.screens[0], { layout_id: S.LAYOUT, orientation: 'portrait', session_id: S.T, live: true });
  const pm = await ctx2.newPage(); await pm.addInitScript(([tables, accounts]) => { self.FAKE = { tables, accounts, user: { id: accounts['ecran@x.fr'].id } }; }, [tables2, S.accounts]);
  await pm.goto(BASE + 'screen.html?ecran=ecran1'); await pm.waitForSelector('.zn', { timeout: 5000 });
  ok((await pm.evaluate(() => document.getElementById('scr').style.transform)) === '', 'portrait monitor, window not full screen: not turned');
  await pm.evaluate(() => self.FAKE.update('screens', 'ecran1', { options: { turn: 'left' }, updated_at: new Date().toISOString() })); await wait(1200);
  ok(/rotate\(-90deg\)/.test(await pm.evaluate(() => document.getElementById('scr').style.transform)), 'rotation set to a quarter turn left in Admin');
  await pm.evaluate(() => self.FAKE.update('screens', 'ecran1', { options: { turn: 'none' }, updated_at: new Date().toISOString() })); await wait(1200);
  ok((await pm.evaluate(() => document.getElementById('scr').style.transform)) === '', 'rotation set to never');
  // 9. account that is not a screen
  const p2 = await ctx.newPage(); await p2.addInitScript(([tables, accounts]) => { self.FAKE = { tables, accounts, user: { id: accounts['coach@x.fr'].id, email: 'coach@x.fr' } }; }, [S.tables, S.accounts]);
  await p2.goto(BASE + 'screen.html?ecran=ecran1'); await p2.waitForTimeout(800); ok((await p2.textContent('body')).includes("n'est pas un compte écran"), 'coach account refused on a screen');
  // 10. local mode (competition PC, no internet)
  fs.writeFileSync(path.join(ROOT, 'live.json'), JSON.stringify({ title: 'Trial — PC local', updated: Date.now(), screen: { view: 'general', rotate_s: 8 }, tables: [{ name: 'U11', columns: ['#', 'Nom', 'Points'], rows: [[1, 'Tom', 30], [2, 'Lina', 28]] }] }));
  const p3 = await ctx.newPage(); const e3 = []; p3.on('pageerror', e => e3.push(e.message));
  let cdn = 0; await p3.route(/supabase-js/, r => { cdn++; r.abort(); });
  await p3.goto(BASE + 'screen.html?source=local'); await p3.waitForSelector('table');
  ok((await p3.textContent('.info')).includes('PC de compétition') && cdn === 0, 'local mode: live.json shown, no Supabase loaded');
  await shot(p3, 's11-local');
  fs.writeFileSync(path.join(ROOT, 'live.json'), JSON.stringify({ title: 'Trial — PC local', updated: Date.now(), layout: { name: 'x', orientation: 'landscape', grid: { rows: [{ h: 1, cols: [{ w: 1, zone: { type: 'ranking', category: 'U11' } }, { w: 1, zone: { type: 'ranking', title: 'U13 F' } }] }] } },
    tables: [{ name: 'U11', columns: ['#', 'Nom', 'Points'], rows: [[1, 'Tom', 30]] }, { name: 'U13 F', columns: ['#', 'Nom', 'Points'], rows: [[1, 'Lina', 28], [2, 'Zoé', 20]] }] }));
  await p3.waitForTimeout(3500);
  ok((await p3.$$('.zn')).length === 2 && (await p3.textContent('.zn[data-k="0-1-0"]')).includes('Zoé'), 'local mode with a layout: tables matched by category and title');
  fs.unlinkSync(path.join(ROOT, 'live.json')); await p3.waitForTimeout(3500); ok(await p3.$('.dot.off') !== null && await p3.$('table') !== null, 'local mode: file gone → offline, last ranking kept');
  ok(!errs.length && !e3.length, 'no page errors ' + JSON.stringify(errs.concat(e3)).slice(0, 300));
  await browser.close(); server.close(); done();
})().catch(e => { console.error(e); process.exit(1); });
