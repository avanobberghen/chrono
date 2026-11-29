/* Chrono app, analysis.js: The Analysis tab: every run on one time axis, progress, sectors, laps and speeds.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- Analysis ---------- */
// Small SVG helpers. Colours come from the theme; one hue per chart, identity is carried by row labels.
function sparkSvg(vals, bestI, w, h) {
  if (vals.length < 2) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), span = (hi - lo) || 1, X = i => 4 + i * (w - 8) / (vals.length - 1), Y = v => 4 + (v - lo) / span * (h - 8);  // faster = higher
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${vals.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>${vals.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${i === bestI ? 4 : 2.5}" fill="${i === bestI ? 'var(--accent)' : 'var(--surface)'}" stroke="var(--accent)" stroke-width="1.5"><title>${t('analysis.runN', { i: i + 1 })} : ${fmt(v)}</title></circle>`).join('')}</svg>`;
}
function analysis(s) {
  const chips = catChips(s), finAll = R.filter(x => x.end != null), fin = finAll.filter(x => inCat(x.riderId)), tri = trialAnalysis(s);
  if (!fin.length) return `${chips}${tri || `<div class="hint">${t('analysis.none')}</div>`}`;
  const C = course(s.id), riders = [...new Set(fin.map(x => x.riderId))];
  const byRider = r => fin.filter(x => x.riderId === r).sort((a, b) => a.start - b.start);
  const bestOf = r => Math.min(...byRider(r).map(x => x.end - x.start));
  riders.sort((a, b) => bestOf(a) - bestOf(b));
  const top = bestOf(riders[0]), allT = fin.map(x => x.end - x.start), bests = riders.map(bestOf);
  const tile = (l, v, sub) => `<div class="kpi"><span>${l}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
  const bestRun = byRider(riders[0]).find(x => x.end - x.start === top), bestSpeed = C ? kmh(runDist(bestRun, C), top) : null;
  let h = chips + (tri ? tri + `<h2>${t('tab.chrono')}</h2>` : '') + `<div class="kpis k4">${tile(t('analysis.runs'), fin.length, nRiders(riders.length))}${tile(t('analysis.sessionBest'), fmt(top), esc(rname(riders[0])))}${tile(t('analysis.medianBest'), fmt(med(bests)), t('analysis.medianBestSub'))}${bestSpeed ? tile(t('analysis.topSpeed'), num(bestSpeed, 1) + ' km/h', t('analysis.onBestRun')) : tile(t('analysis.spread'), '+' + num((Math.max(...bests) - top) / 1000, 2) + ' s', t('analysis.spreadSub'))}</div>`;

  // 1. Every run on one time axis
  const lo = Math.min(...allT), hi = Math.max(...allT), pad = Math.max(500, (hi - lo) * .06), a0 = lo - pad, a1 = hi + pad, W = 320, LX = 92, RW = W - LX - 8, rowH = 24;
  const X = v => (LX + (v - a0) / (a1 - a0) * RW).toFixed(1), ticks = [0, 1, 2, 3].map(i => a0 + (a1 - a0) * (i + .5) / 4);
  const H = riders.length * rowH + 22;
  h += `<h2>${t('analysis.everyRun')}</h2><div class="note">${t('analysis.everyRunHelp')}</div><div class="plot"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('analysis.everyRun')}">
    ${ticks.map(v => `<line x1="${X(v)}" y1="0" x2="${X(v)}" y2="${H - 18}" stroke="var(--line)"/><text x="${X(v)}" y="${H - 5}" text-anchor="middle">${fmt(v, 1)}</text>`).join('')}
    ${riders.map((r, i) => { const y = i * rowH + 12, rs = byRider(r), b = bestOf(r), avg = rs.reduce((a, x) => a + x.end - x.start, 0) / rs.length;
      return `<text x="${LX - 6}" y="${y + 4}" text-anchor="end" class="rl">${esc(rname(r).slice(0, 14))}</text><line x1="${LX}" y1="${y}" x2="${W - 8}" y2="${y}" stroke="var(--line)" stroke-dasharray="2 3"/>
      ${rs.length > 1 ? `<line x1="${X(avg)}" y1="${y - 7}" x2="${X(avg)}" y2="${y + 7}" stroke="var(--muted)" stroke-width="2"><title>${t('results.avg')} ${fmt(avg)}</title></line>` : ''}
      ${rs.map((x, k) => { const v = x.end - x.start, isB = v === b; return `<circle cx="${X(v)}" cy="${y}" r="${isB ? 5 : 4}" fill="${isB ? 'var(--accent)' : 'var(--surface)'}" stroke="var(--accent)" stroke-width="2"><title>${esc(rname(r))} · ${t('analysis.runN', { i: k + 1 })} : ${fmt(v)}</title></circle>`; }).join('')}`; }).join('')}
  </svg></div>`;

  // 2. Gap to the session best
  const gapMax = Math.max(...bests) - top || 1;
  h += `<h2>${t('analysis.gap')}</h2><ul class="bars">${riders.map(r => { const g = bestOf(r) - top, d = C ? runDist(byRider(r).find(x => x.end - x.start === bestOf(r)), C) : null;
    return `<li><span class="bn">${esc(rname(r))}</span><span class="bt"><i style="width:${g ? Math.max(2, g / gapMax * 100).toFixed(1) : 0}%"></i></span><span class="bv">${g ? '+' + num(g / 1000, 2) + ' s' : t('analysis.leader')}${d ? `<small>${num(kmh(d, bestOf(r)), 1)} km/h</small>` : ''}</span></li>`; }).join('')}</ul>`;

  // 3. Progress during the session
  const multi = riders.filter(r => byRider(r).length > 1);
  if (multi.length) h += `<h2>${t('analysis.progress')}</h2><div class="note">${t('analysis.progressHelp')}</div><div class="scroll"><table class="atable"><thead><tr><th>${t('csv.name')}</th><th>${t('analysis.trend')}</th><th>${t('analysis.firstToLast')}</th><th>${t('analysis.consistency')}</th></tr></thead><tbody>${multi.map(r => {
    const v = byRider(r).map(x => x.end - x.start), d = v[v.length - 1] - v[0], m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
    return `<tr><td>${esc(rname(r))}</td><td>${sparkSvg(v, v.indexOf(Math.min(...v)), 96, 28)}</td><td class="${d < 0 ? 'better' : d > 0 ? 'worse' : ''}">${d < 0 ? '▲ ' : d > 0 ? '▼ ' : ''}${d > 0 ? '+' : d < 0 ? '−' : ''}${num(Math.abs(d) / 1000, 2)} s</td><td>±${num(sd / 1000, 2)} s</td></tr>`; }).join('')}</tbody></table></div>`;

  // 4. Sectors (when splits were taken)
  const nS = Math.max(0, ...fin.filter(x => !x.laps.length).map(x => x.splits.length));
  if (nS) {
    const keys = [...Array(nS + 1).keys()].map(i => [i ? 'split' + i : 'start', i < nS ? 'split' + (i + 1) : 'finish']);
    const secOf = (x, i) => { const b = i ? x.splits[i - 1] : x.start, e = i < nS ? x.splits[i] : x.end; return b != null && e != null && (i < nS ? x.splits.length > i : x.splits.length === nS) ? e - b : null; };
    const bestSec = r => keys.map((_, i) => { const v = byRider(r).filter(x => !x.laps.length).map(x => secOf(x, i)).filter(v => v != null); return v.length ? Math.min(...v) : null; });
    const table = riders.map(r => ({ r, sec: bestSec(r) })), colBest = keys.map((_, i) => table.map(x => x.sec[i]).filter(v => v != null).sort((a, b) => a - b));
    const shade = (v, i) => { if (v == null) return ''; const rk = colBest[i].indexOf(v); return rk === 0 ? 's1' : rk === 1 ? 's2' : rk === 2 ? 's3' : ''; };
    h += `<h2>${t('analysis.sectors')}</h2><div class="note">${t('analysis.sectorsHelp')}</div><div class="scroll"><table class="atable sec"><thead><tr><th>${t('csv.name')}</th>${keys.map(([a, b]) => `<th>${esc(gateShort(a))}→${esc(gateShort(b))}${C && C.seg[segKey(a, b)] ? `<small>${metres(C.seg[segKey(a, b)])}</small>` : ''}</th>`).join('')}<th>${t('analysis.ideal')}</th><th>${t('analysis.gain')}</th></tr></thead><tbody>${table.map(({ r, sec }) => {
      const ideal = sec.every(v => v != null) ? sec.reduce((a, b) => a + b, 0) : null, gain = ideal != null ? bestOf(r) - ideal : null;
      return `<tr><td>${esc(rname(r))}</td>${sec.map((v, i) => { const dist = C && C.seg[segKey(keys[i][0], keys[i][1])]; return `<td class="${shade(v, i)}">${v != null ? fmt(v) : '–'}${v != null && dist ? `<small>${num(kmh(dist, v), 1)} km/h</small>` : ''}</td>`; }).join('')}<td>${ideal != null ? fmt(ideal) : '–'}</td><td>${gain > 0 ? '−' + num(gain / 1000, 2) + ' s' : gain === 0 ? '0' : '–'}</td></tr>`; }).join('')}</tbody></table></div>`;
  }

  // 5. Laps (circuit)
  const lapRiders = riders.filter(r => byRider(r).some(x => x.laps.length));
  if (lapRiders.length) h += `<h2>${t('analysis.laps')}</h2><table class="atable"><thead><tr><th>${t('csv.name')}</th><th>${t('analysis.lapTimes')}</th><th>${t('analysis.bestLap')}</th><th>${t('results.avg')}</th></tr></thead><tbody>${lapRiders.map(r => {
    const L2 = byRider(r).flatMap(x => [...x.laps, x.end].map((v, j, arr) => v - (j ? arr[j - 1] : x.start))), b = Math.min(...L2), avg = L2.reduce((a, c) => a + c, 0) / L2.length;
    return `<tr><td>${esc(rname(r))}</td><td>${sparkSvg(L2, L2.indexOf(b), 96, 28)}</td><td>${fmt(b)}${C && C.lap ? `<small>${num(kmh(C.lap, b), 1)} km/h</small>` : ''}</td><td>${fmt(avg)}</td></tr>`; }).join('')}</tbody></table>`;

  // 6. Comparison between categories (age classes)
  const cats = ui.cat ? [] : catsOf(finAll.map(x => x.riderId));
  if (cats.length > 1) {
    const rows = cats.map(c => { const rs = [...new Set(finAll.filter(x => rcat(x.riderId) === c).map(x => x.riderId))], b = rs.map(r => Math.min(...finAll.filter(x => x.riderId === r).map(x => x.end - x.start))).sort((a, b) => a - b);
      return { c, n: rs.length, best: b[0], who: rs.find(r => Math.min(...finAll.filter(x => x.riderId === r).map(x => x.end - x.start)) === b[0]), med: med(b) }; });
    const hasNone = finAll.some(x => !rcat(x.riderId));
    h += `<h2>${t('analysis.byCategory')}</h2><div class="note">${t('analysis.byCategoryHelp')}</div><table class="atable"><thead><tr><th>${t('cat.label')}</th><th>${t('analysis.ridersCol')}</th><th>${t('results.best')}</th><th>${t('analysis.medianBest')}</th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.c)}</td><td>${x.n}</td><td>${fmt(x.best)}<small>${esc(rname(x.who))}</small></td><td>${fmt(x.med)}${C && C.total ? `<small>${num(kmh(C.total, x.med), 1)} km/h</small>` : ''}</td></tr>`).join('')}</tbody></table>${hasNone ? `<div class="note">${t('cat.someMissing')}</div>` : ''}`;
  }

  h += `<div class="note">${t('analysis.basedOn', { runs: nRuns(fin.length) })}${C ? ' ' + t('analysis.speedFrom') : ' ' + t('analysis.speedHint')}</div>`;
  return h;
}
