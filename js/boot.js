/* Chrono app, boot.js: Start-up: loads the language files listed in settings.js, then shows the app. Loaded last.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- start-up: load the language files listed in settings.js, then show the app ---------- */
function loadScript(src) { return new Promise(res => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => res(); document.head.appendChild(s); }); }
function boot() {
  LANGS = self.CHRONO_LANGS || {};
  setLang(pickLang()); applyTheme();
  setInterval(() => { const n = now(); document.querySelectorAll('[data-start]').forEach((/** @type {HTMLElement} */ el) => { el.textContent = fmt(n - +el.dataset.start, 1); }); }, 70);
  setInterval(() => { if (document.visibilityState !== 'visible' || !authed) return; push(); if (ui.view === 'session') pullEvents(ui.sid); }, 8000);
  setInterval(() => { if (document.visibilityState === 'visible' && authed) pull(); }, 60000);
  setInterval(syncClock, 600000);
  setInterval(trialTick, 250);
  if (self.matchMedia) { const mq = matchMedia(WIDE); const re = () => render(); if (mq.addEventListener) mq.addEventListener('change', re); else if (mq.addListener) mq.addListener(re); }
  render(); initAuth(); initUpdates();
}
const missing = SET.languages.filter(c => !(self.CHRONO_LANGS || {})[c]);
if (missing.length) Promise.all(missing.map(c => loadScript('lang/' + encodeURIComponent(c) + '.js'))).then(boot); else boot();
self.__chrono = { db, ui, A, F, runsOf, render, push, pull, t, parseFit, parseGpx, course, detectRuns, tracksOf, trialsOf, trialRank };   // handy for troubleshooting in the browser console
