/* Chrono app, pdf.js: PDF export: a small PDF writer, the session report and the Export tab.
   The app's files are plain scripts loaded in order by index.html (see README, "Files"): they share one scope,
   so a name declared in an earlier file can be used here. */
'use strict';

/* ---------- PDF export ----------
   A small PDF writer (A4, Helvetica, lines, circles, one JPEG logo), so the export works offline
   without any library. Text is encoded in WinAnsi (Western European characters). */
// Character widths (1/1000 em) of Helvetica and Helvetica-Bold for codes 32–255 (WinAnsi), from Adobe's AFM files.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,556,556,556,222,556,333,1000,556,556,333,1000,667,333,1000,556,611,556,556,222,222,333,333,350,556,1000,333,1000,500,333,944,556,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,556,556,333,556,537,278,333,556,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
const HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,556,556,556,278,556,500,1000,556,556,333,1000,667,333,1000,556,611,556,556,278,278,500,500,350,556,1000,333,1000,556,333,944,556,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,556,556,333,611,556,278,333,556,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
const CP1252 = { 0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017D: 142, 0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155, 0x0153: 156, 0x017E: 158, 0x0178: 159, 0x2212: 45, 0x2192: 150, 0x202F: 32 };
const winAnsi = str => { const out = []; for (const ch of String(str)) { const u = ch.codePointAt(0); out.push(u < 128 ? u : (u >= 160 && u <= 255) ? u : CP1252[u] || 63); } return out; };
function makePdf(title) {
  const W = 595.28, A4 = 841.89, pages = [], images = [], f = v => (+v).toFixed(2);
  let ops = null;
  const rgb = hex => { let h = String(hex || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); };
  const P = {
    W, H: A4, A4, pages,   // H: height used to place content (larger while laying out one tall page)
    wrap(i, pre, post) { pages[i].unshift(pre); pages[i].push(post); },
    page() { ops = []; pages.push(ops); },
    goto(i) { ops = pages[i]; },
    width(s, size, bold) { const T = bold ? HELVB : HELV; return winAnsi(s).reduce((a, c) => a + (c >= 32 ? T[c - 32] : 556), 0) * size / 1000; },
    fit(s, size, bold, max) { s = String(s); if (P.width(s, size, bold) <= max) return s; while (s.length > 1 && P.width(s + '…', size, bold) > max) s = s.slice(0, -1); return s + '…'; },
    text(x, y, s, o) {
      o = o || {}; const size = o.size || 10, bold = !!o.bold; s = String(s); if (o.max) s = P.fit(s, size, bold, o.max);
      const w = P.width(s, size, bold), xx = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(o.color || '#14202E')} rg ${f(xx)} ${f(P.H - y)} Td <${winAnsi(s).map(c => c.toString(16).padStart(2, '0')).join('')}> Tj ET`);
      return w;
    },
    rect(x, y, w, h, o) { o = o || {}; ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || .5) + ' w ' : ''}${f(x)} ${f(P.H - y - h)} ${f(w)} ${f(h)} re ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); },
    line(x1, y1, x2, y2, o) { o = o || {}; ops.push(`q ${rgb(o.color || '#999999')} RG ${f(o.lw || .5)} w ${o.dash ? '[' + o.dash.join(' ') + '] 0 d ' : ''}${f(x1)} ${f(P.H - y1)} m ${f(x2)} ${f(P.H - y2)} l S Q`); },
    circle(x, y, r, o) {
      o = o || {}; const k = .5523 * r, c = P.H - y;
      ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || 1) + ' w ' : ''}${f(x + r)} ${f(c)} m ${f(x + r)} ${f(c + k)} ${f(x + k)} ${f(c + r)} ${f(x)} ${f(c + r)} c ${f(x - k)} ${f(c + r)} ${f(x - r)} ${f(c + k)} ${f(x - r)} ${f(c)} c ${f(x - r)} ${f(c - k)} ${f(x - k)} ${f(c - r)} ${f(x)} ${f(c - r)} c ${f(x + k)} ${f(c - r)} ${f(x + r)} ${f(c - k)} ${f(x + r)} ${f(c)} c ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`);
    },
    poly(pts, o) { o = o || {}; ops.push(`q ${o.fill ? rgb(o.fill) + ' rg ' : ''}${o.stroke ? rgb(o.stroke) + ' RG ' + f(o.lw || 1) + ' w 1 j ' : ''}${pts.map((p, i) => f(p[0]) + ' ' + f(P.H - p[1]) + (i ? ' l' : ' m')).join(' ')}${o.close ? ' h' : ''} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'} Q`); },
    image(img, x, y, w, h) { let i = images.indexOf(img); if (i < 0) i = images.push(img) - 1; ops.push(`q ${f(w)} 0 0 ${f(h)} ${f(x)} ${f(P.H - y - h)} cm /Im${i} Do Q`); },
    build() {
      const enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
      const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
      const obj = (n, body) => { offs[n] = len; put(n + ' 0 obj\n'); body(); put('\nendobj\n'); };
      const first = 5 + images.length, info = first + pages.length * 2;
      put('%PDF-1.4\n');
      obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
      obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => (first + i * 2) + ' 0 R').join(' ')}] >>`));
      obj(3, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
      obj(4, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
      images.forEach((im, i) => obj(5 + i, () => { put(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`); put(im.bytes); put('\nendstream'); }));
      const xo = images.map((_, i) => `/Im${i} ${5 + i} 0 R`).join(' ');
      pages.forEach((p, i) => {
        obj(first + i * 2, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(A4)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo ? ' /XObject << ' + xo + ' >>' : ''} >> /Contents ${first + i * 2 + 1} 0 R >>`));
        obj(first + i * 2 + 1, () => { const b = enc.encode(p.join('\n')); put(`<< /Length ${b.length} >>\nstream\n`); put(b); put('\nendstream'); });
      });
      const u16 = s => '<FEFF' + [...String(s)].map(c => { const u = c.codePointAt(0); return u > 0xFFFF ? '' : u.toString(16).padStart(4, '0'); }).join('') + '>';
      obj(info, () => put(`<< /Title ${u16(title)} /Producer ${u16(SET.appName)} >>`));
      const xref = len, n = info + 1;
      put(`xref\n0 ${n}\n0000000000 65535 f \n` + Array.from({ length: n - 1 }, (_, i) => String(offs[i + 1]).padStart(10, '0') + ' 00000 n \n').join(''));
      put(`trailer\n<< /Size ${n} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      const out = new Uint8Array(len); let o = 0; chunks.forEach(c => { out.set(c, o); o += c.length; }); return out;
    }
  };
  return P;
}
// The logo as a JPEG on a white background, for the PDF header.
let logoJpeg = null;
function loadLogo() {
  if (logoJpeg) return logoJpeg;
  logoJpeg = new Promise(res => {
    if (!SET.logo || typeof Image === 'undefined') return res(null);
    const img = new Image();
    img.onload = () => { try { const k = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k)), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
      cv.toBlob(b => b ? b.arrayBuffer().then(a => res({ bytes: new Uint8Array(a), w, h })) : res(null), 'image/jpeg', .92); } catch (e) { res(null); } };
    img.onerror = () => res(null); img.src = SET.logo;
  });
  return logoJpeg;
}

const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min'; };
/* Map picture for the PDF: map tiles (when the network allows) with the tracks and course points
   drawn on top, as one JPEG. Without network the tracks are drawn on a plain background. */
function mapImage(tracks, C, W, H, mg) {
  return new Promise(resolve => {
    const pts = tracks.flatMap(tk => trackStats(tk.pts).xy).concat(C ? C.gates.map(g => [g.lat, g.lon]) : []); if (!pts.length) return resolve(null);
    const X = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z, Y = (lat, z) => { const sn = Math.sin(lat * RAD); return (.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * 256 * 2 ** z; };
    const la = pts.map(p => p[0]), lo = pts.map(p => p[1]), la0 = Math.min(...la), la1 = Math.max(...la), lo0 = Math.min(...lo), lo1 = Math.max(...lo);
    // Largest tile zoom where the track fits, then a scale between 1 and 2 so it fills the frame (fill = share of the frame used)
    const fw = W - 2 * mg, fh = H - 2 * mg; let z = Math.min(17, MAP.maxZoom || 17);
    while (z > 1 && (X(lo1, z) - X(lo0, z) > fw || Y(la0, z) - Y(la1, z) > fh)) z--;
    const bw = X(lo1, z) - X(lo0, z), bh = Y(la0, z) - Y(la1, z), k = Math.max(1, Math.min(1.98, bw ? fw / bw : 2, bh ? fh / bh : 2));
    const PX = lon => X(lon, z) * k, PY = lat => Y(lat, z) * k, TS = 256 * k;
    const ox = (PX(lo0) + PX(lo1)) / 2 - W / 2, oy = (PY(la0) + PY(la1)) / 2 - H / 2;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d');
    cx.fillStyle = '#EEF2F6'; cx.fillRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), pal = Object.assign({ accent: '#2A5684', muted: '#55687F', go: '#16794A', stop: '#C33A2F', split: '#8A6A00' }, SET.light || {});
    const overlay = () => {
      tracks.forEach(tk => { const ref = tk.ref || (C && C.refs.includes(tk.riderId)); cx.beginPath(); trackStats(tk.pts).xy.forEach((p, i) => { const px = PX(p[1]) - ox, py = PY(p[0]) - oy; i ? cx.lineTo(px, py) : cx.moveTo(px, py); });
        cx.lineJoin = 'round'; cx.lineCap = 'round'; cx.strokeStyle = '#FFFFFF'; cx.lineWidth = ref ? 9 : 7; cx.globalAlpha = .85; cx.stroke(); cx.globalAlpha = 1; cx.strokeStyle = ref ? pal.accent : pal.muted; cx.lineWidth = ref ? 5 : 3.5; cx.stroke(); });
      if (C) C.gates.forEach(g => { const px = PX(g.lon) - ox, py = PY(g.lat) - oy, lab = gateShort(g.key);
        cx.beginPath(); cx.arc(px, py, 13, 0, 7); cx.fillStyle = g.key === 'start' ? pal.go : g.key === 'finish' ? pal.stop : pal.split; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#FFFFFF'; cx.stroke();
        cx.font = 'bold 24px Helvetica, Arial, sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 6; cx.strokeStyle = '#FFFFFF'; cx.strokeText(lab, px, py - 22); cx.fillStyle = '#14202E'; cx.fillText(lab, px, py - 22); });
    };
    const finish = tiles => { overlay(); try { cv.toBlob(b => b ? b.arrayBuffer().then(a => resolve({ bytes: new Uint8Array(a), w: W, h: H, tiles })) : resolve(null), 'image/jpeg', .86); } catch (e) { resolve(null); } };
    if (!MAP.tiles || navigator.onLine === false) return finish(false);
    const jobs = [], n = 2 ** z;
    for (let tx = Math.floor(ox / TS); tx <= Math.floor((ox + W) / TS); tx++) for (let ty = Math.floor(oy / TS); ty <= Math.floor((oy + H) / TS); ty++) {
      if (ty < 0 || ty >= n) continue;
      const url = MAP.tiles.replace('{z}', z).replace('{x}', ((tx % n) + n) % n).replace('{y}', ty).replace('{s}', 'a').replace('{r}', '');
      jobs.push(new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous'; const tm = setTimeout(() => ok(null), 8000);
        im.onload = () => { clearTimeout(tm); ok({ im, x: tx * TS - ox, y: ty * TS - oy }); }; im.onerror = () => { clearTimeout(tm); ok(null); }; im.src = url; }));
    }
    Promise.all(jobs).then(list => {
      const got = list.filter(Boolean); got.forEach(tl => cx.drawImage(tl.im, Math.floor(tl.x), Math.floor(tl.y), Math.ceil(TS) + 1, Math.ceil(TS) + 1));
      if (got.length) { cx.fillStyle = 'rgba(255,255,255,.18)'; cx.fillRect(0, 0, W, H); }
      try { cx.getImageData(0, 0, 1, 1); } catch (e) { cx.fillStyle = '#EEF2F6'; cx.fillRect(0, 0, W, H); return finish(false); }   // tiles without CORS: plain background
      finish(got.length > 0);
    });
  });
}

// Session report: everything is computed from the same runs as the Results and Analysis tabs.
// It is first laid out on one tall page and shrunk to fit A4; a very large group (text would get
// too small) is laid out again over several pages instead.
async function buildReport(s, opt) {
  const logo = await loadLogo(), C = course(s.id), pal = Object.assign({ accent: '#2A5684', go: '#16794A', stop: '#C33A2F' }, SET.light || {});
  const INK = '#14202E', MUTED = '#5B6B80', LINE = '#D5DEE8', ZEBRA = '#F3F6FA', ACC = pal.accent;
  const fin = R.filter(x => x.end != null && inCat(x.riderId)), byRider = r => fin.filter(x => x.riderId === r).sort((a, b) => a.start - b.start);
  const bestOf = r => Math.min(...byRider(r).map(x => x.end - x.start));
  const riders = [...new Set(fin.map(x => x.riderId))].sort((a, b) => bestOf(a) - bestOf(b));
  const dnfRuns = R.filter(x => x.dnf != null && inCat(x.riderId)), dnfOf = r => dnfRuns.filter(x => x.riderId === r).length, dnfOnly = [...new Set(dnfRuns.map(x => x.riderId))].filter(r => !riders.includes(r));
  const tracks = tracksOf(s.id).filter(tk => tk.pts.length > 1);
  // Visual block of the two map columns: on the left the course map (3/4) above its elevation profile (1/4),
  // on the right the whole activity over the same height.
  const seg = C ? courseSegment(s.id, C) : null, COLW = (595.28 - 2 * 36 - 14) / 2, VIS = 190, CMH = Math.round(VIS * .75), PRH = VIS - CMH - 4, CM = Math.round(1000 * 28.35 / COLW);
  const courseImg = opt.map && seg ? await mapImage([{ pts: seg.pts, riderId: seg.riderId, ref: true }], C, 1000, Math.round(1000 * CMH / COLW), CM) : null;
  const allImg = opt.map && tracks.length ? await mapImage(tracks, C, 1000, Math.round(1000 * (seg ? VIS : CMH) / COLW), CM) : null;
  // CM: 1 cm (28.35 pt) expressed in image pixels
  const title = s.name + ' · ' + fDate(s.date) + (ui.cat ? ' · ' + ui.cat : '');
  const sec = v => num(v / 1000, 2) + ' s', M = 36, FOOT = 40;

  const draw = (P, single) => {
    const CW = P.W - 2 * M, BOTTOM = single ? Infinity : P.A4 - FOOT - 8; let y = M;
    const newPage = () => { P.page(); y = M; };
    let inSide = false;
    const room = h => { if (inSide) return false; if (y + h > BOTTOM) { newPage(); return true; } return false; };
    const heading = (txt, x, w, sub) => { x = x == null ? M : x; w = w || CW; y += 9; P.text(x, y + 7, txt.toUpperCase(), { size: 7.5, bold: true, color: ACC }); if (sub) P.text(x + w, y + 7, sub, { size: 6.5, color: MUTED, align: 'right', max: w - P.width(txt.toUpperCase(), 7.5, true) - 12 }); y += 10; P.line(x, y, x + w, y, { color: ACC, lw: .8 }); y += 3; };
    // Compact table; columns without w share the remaining width. Breaks across pages only in full width.
    const table = (cols, rows, o) => {
      o = o || {}; const x0 = o.x == null ? M : o.x, TW = o.w || CW, rh = o.sub ? 19 : 12.5, free = cols.filter(c => !c.w), fixed = cols.reduce((a, c) => a + (c.w || 0), 0);
      free.forEach(c => { c.w = (TW - fixed) / free.length; });
      // Header labels wrap onto two lines
      const wrap2 = (txt, w) => { const words = String(txt).split(' '); let l1 = ''; while (words.length && P.width((l1 ? l1 + ' ' : '') + words[0], 6.8, true) <= w) l1 += (l1 ? ' ' : '') + words.shift(); if (!l1) l1 = words.shift() || ''; return [l1, words.join(' ')]; };
      const HH = 20, head = () => { P.rect(x0, y, TW, HH, { fill: ZEBRA }); let x = x0; cols.forEach(c => { const [l1, l2] = wrap2(c.label, c.w - 5), tx = c.align === 'right' ? x + c.w - 3 : x + 3;
        if (l2) { P.text(tx, y + 8.2, l1, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); P.text(tx, y + 16.2, l2, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); }
        else P.text(tx, y + 12.4, l1, { size: 6.8, bold: true, color: MUTED, align: c.align, max: c.w - 4 }); x += c.w; }); y += HH; };
      if (o.x == null) room(rh * 3); head();
      rows.forEach((r, i) => {
        if (o.x == null && room(rh)) head();
        if (o.highlight && o.highlight(i)) P.rect(x0, y, TW, rh, { fill: '#EAF1FA' });
        let x = x0; cols.forEach((c, j) => { const v = r[j], tx = c.align === 'right' ? x + c.w - 3 : x + 3;
          if (v != null && v !== '') P.text(tx, y + 9, v, { size: 8, bold: c.bold || (o.boldCell && o.boldCell(i, j)), color: (o.color && o.color(i, j)) || (c.muted ? MUTED : INK), align: c.align, max: c.w - 4 });
          const sub = o.sub && o.sub(i, j); if (sub) P.text(tx, y + 16, sub, { size: 6, color: MUTED, align: c.align, max: c.w - 4 }); x += c.w; });
        y += rh; P.line(x0, y, x0 + TW, y, { color: LINE, lw: .35 });
      });
      y += 2;
    };
    // Two blocks side by side (single page), or one under the other (several pages)
    const side = (leftW, left, right, est) => {
      // Over several pages too: move to a new page first if the block doesn't fit, then lay out both columns
      if (!single) { room(est); inSide = true; }
      const y0 = y; left(M, leftW); const y1 = y; y = y0; right(M + leftW + 14, CW - leftW - 14); y = Math.max(y, y1); inSide = false;
    };

    newPage();
    // Header
    let tx = M;
    if (logo) { const h = 40, w = h * logo.w / logo.h; P.image(logo, M, y, w, h); tx = M + w + 12; }
    P.text(tx, y + 15, s.name, { size: 15, bold: true, max: M + CW - tx });
    P.text(tx, y + 28, [SET.clubName, fDate(s.date), ui.cat ? t('cat.label') + ' ' + ui.cat : ''].filter(Boolean).join(' · '), { size: 8.5, color: MUTED, max: M + CW - tx });
    if (C) P.text(tx, y + 39, [C.total ? t('gpx.courseLength') + ' ' + metres(C.total) : '', C.lap ? t('gpx.lapLength') + ' ' + metres(C.lap) : ''].filter(Boolean).join(' · '), { size: 8, color: MUTED, max: M + CW - tx });
    y += 48;
    // Trial: ranking, and the trial analysis when the analysis is ticked
    if (trialStats(s)) {
      const c = { P, y, M, CW, INK, MUTED, LINE, ACC, single,
        heading: (txt, yy, sub, x, w) => { y = yy; heading(txt, x, w, sub); return y; }, table: (cols, rows, yy, o) => { y = yy; table(cols, rows, o); return y; }, room: (h, yy) => { y = yy; room(h); return y; } };
      y = trialPdf(s, opt, c) + 6;
      if (!fin.length) return y;
    }
    if (!fin.length) { P.text(M, y + 10, t('analysis.none'), { size: 9, color: MUTED, max: CW }); return y + 20; }

    // Summary
    const top = bestOf(riders[0]), bests = riders.map(bestOf), bestRun = byRider(riders[0]).find(x => x.end - x.start === top), bestSpeed = C ? kmh(runDist(bestRun, C), top) : null;
    const tiles = [[t('analysis.runs'), String(fin.length), nRiders(riders.length)], [t('analysis.sessionBest'), fmt(top), rname(riders[0])], [t('analysis.medianBest'), fmt(med(bests)), t('analysis.medianBestSub')],
      bestSpeed ? [t('analysis.topSpeed'), num(bestSpeed, 1) + ' km/h', t('analysis.onBestRun')] : [t('analysis.spread'), '+' + sec(Math.max(...bests) - top), t('analysis.spreadSub')]];
    const tw = (CW - 18) / 4; tiles.forEach((tl, i) => { const x = M + i * (tw + 6); P.rect(x, y, tw, 36, { stroke: LINE, lw: .7 }); P.text(x + 6, y + 10, tl[0], { size: 6.6, color: MUTED, max: tw - 10 }); P.text(x + 6, y + 23, tl[1], { size: 12, bold: true, max: tw - 10 }); P.text(x + 6, y + 32, tl[2], { size: 6.6, color: MUTED, max: tw - 10 }); });
    y += 40;

    // Ranking
    const cats = catsOf(riders), showCat = cats.length > 0, catRank = showCat && !ui.cat, speed = C && (C.total || C.lap);
    /** @type {PdfCol[]} */
    const rc = [{ label: '#', w: 18, align: 'right', bold: true }, { label: t('csv.name'), bold: true }];
    if (showCat) rc.push({ label: t('cat.short'), w: 38, muted: true });
    if (catRank) rc.push({ label: t('export.catRank'), w: 36, align: 'right' });
    rc.push({ label: t('export.runsShort'), w: 34, align: 'right' });
    if (dnfRuns.length) rc.push({ label: t('btn.dnf'), w: 26, align: 'right' });
    rc.push({ label: t('results.best'), w: 46, align: 'right', bold: true }, { label: t('results.avg'), w: 46, align: 'right' }, { label: t('export.slowest'), w: 46, align: 'right', muted: true }, { label: t('export.gap'), w: 46, align: 'right' });
    if (speed) rc.push({ label: t('export.kmh'), w: 40, align: 'right' });
    heading(t('export.ranking'), null, null, ui.cat ? t('export.rankingCat', { cat: ui.cat }) : catRank ? t('export.rankingHelp') : '');
    table(rc, riders.map((r, i) => {
      const v = byRider(r).map(x => x.end - x.start), b = Math.min(...v), row = [String(i + 1), rname(r)];
      if (showCat) row.push(rcat(r));
      if (catRank) row.push(rcat(r) ? String(riders.filter(x => rcat(x) === rcat(r)).indexOf(r) + 1) : '');
      row.push(String(v.length));
      if (dnfRuns.length) row.push(dnfOf(r) ? String(dnfOf(r)) : '');
      row.push(fmt(b), fmt(v.reduce((a, c) => a + c, 0) / v.length), fmt(Math.max(...v)), i ? '+' + sec(b - top) : '');
      if (speed) { const d = runDist(byRider(r).find(x => x.end - x.start === b), C); row.push(d ? num(kmh(d, b), 1) : ''); }
      return row;
    }).concat(dnfOnly.map(r => { const row = ['–', rname(r)]; if (showCat) row.push(rcat(r)); if (catRank) row.push(''); row.push('0', String(dnfOf(r)), t('btn.dnf')); return row; })), { highlight: i => i === 0 });

    // Two maps side by side: the timed course (with its profile) on the left, the whole activity on the right
    const gpsTable = (x, w) => {
      heading(t('export.trackData'), x, w);
      table([{ label: t('export.totalDistance'), align: 'right' }, { label: t('export.totalDuration'), align: 'right' }, { label: t('gpx.climb'), align: 'right' }],
        tracks.map(tk => { const st = trackStats(tk.pts); return [metres(st.dist), st.dur ? fmtDur(st.dur) : '–', Math.round(st.up) + ' m']; }), { x: single || inSide ? x : null, w });
    };
    const mapBox = (img, x, w) => { const h = w * img.h / img.w; if (!single) room(h + 8); P.image(img, x, y, w, h); P.rect(x, y, w, h, { stroke: LINE, lw: .5 }); if (img.tiles) P.text(x + w - 3, y + h - 3, '© OpenStreetMap contributors', { size: 5, color: MUTED, align: 'right' }); y += h + 4; };
    const profilePdf = (x, w, h) => {
      if (!seg || !seg.ele) return;
      if (!single) room(h + 6);
      const L = 30, B = 9, T = 8, ys = seg.prof.map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), span = Math.max(hi - lo, 5), base = lo - (span - (hi - lo)) / 2;
      const X = dd => x + L + dd / seg.dist * (w - L - 4), Y = v => y + T + (1 - (v - base) / span) * (h - T - B);
      seg.gates.forEach(g => { P.line(X(g.d), y + T - 3, X(g.d), y + h - B, { color: LINE, lw: .5, dash: [2, 2] }); P.text(X(g.d), y + T - 4, gateShort(g.key), { size: 6, bold: true, color: MUTED, align: 'center' }); });
      const line = seg.prof.map(p => [X(p[0]), Y(p[1])]);
      P.poly([[X(0), y + h - B], ...line, [X(seg.dist), y + h - B]], { fill: '#DCE7F3', close: true }); P.poly(line, { stroke: ACC, lw: 1.3 });
      P.line(x + L, y + T - 3, x + L, y + h - B, { color: MUTED, lw: .6 }); P.line(x + L, y + h - B, x + w - 2, y + h - B, { color: MUTED, lw: .6 });
      P.text(x + L - 3, Y(hi) + 2, Math.round(hi) + ' m', { size: 6, color: MUTED, align: 'right' }); P.text(x + L - 3, Y(lo) + 2, Math.round(lo) + ' m', { size: 6, color: MUTED, align: 'right' });
      P.text(x + L, y + h - 2, '0', { size: 6, color: MUTED }); P.text(x + w - 2, y + h - 2, metres(C.total || C.lap || seg.dist), { size: 6, color: MUTED, align: 'right' }); P.text(x + (L + w) / 2, y + h - 2, t('course.axis'), { size: 6, color: MUTED, align: 'center' });
      y += h;
    };
    const left = (x, w) => {
      heading(t('course.title'), x, w);
      if (!seg) { P.text(x, y + 8, t('export.mapNoCourse'), { size: 7, color: MUTED, max: w }); y += 22; return; }
      if (courseImg) mapBox(courseImg, x, w);
      profilePdf(x, w, PRH); y += 4;
      const lines = [[t('course.length'), C.total ? metres(C.total) : C.lap ? metres(C.lap) + ' (' + t('course.lap') + ')' : metres(seg.dist)], ...(seg.ele ? [[t('gpx.climb'), Math.round(seg.up) + ' m'], [t('gpx.descent'), Math.round(seg.down) + ' m']] : []),
        ...Object.keys(C.seg).filter(k => k !== 'total').map(k => { const [a, b] = k.split('>'); return [gateLabel(a) + ' – ' + gateLabel(b), metres(C.seg[k])]; })];
      lines.forEach(([l, v]) => { P.text(x, y + 8, l, { size: 7.5, color: MUTED, max: w - 60 }); P.text(x + w, y + 8, v, { size: 7.5, bold: true, align: 'right' }); y += 10.5; });
      P.text(x, y + 7, t('export.mapLegend'), { size: 6.3, color: MUTED, max: w }); y += 10;
    };
    const right = (x, w) => {
      heading(t('course.activity'), x, w);
      if (allImg) mapBox(allImg, x, w);
      if (opt.track) { y -= 6; gpsTable(x, w); }
    };
    if (opt.map && tracks.length) side((CW - 14) / 2, left, right, 24 + VIS + 4 + (4 + (C ? Object.keys(C.seg).length : 0)) * 10.5 + 14);
    else if (opt.track && tracks.length) gpsTable(M, CW);

    if (opt.analysis) {
      // Every run on one time axis (with the category comparison next to it)
      const allT = fin.map(x => x.end - x.start), lo = Math.min(...allT), hi = Math.max(...allT), pad = Math.max(500, (hi - lo) * .06), a0 = lo - pad, a1 = hi + pad;
      const catsAll = ui.cat ? [] : catsOf(riders);
      const chart = (x, w) => {
        // names on the left edge of the block, the time axis right after the longest name
        const NW = Math.min(92, Math.max(...riders.map(r => P.width(rname(r), 7.5, false))) + 8), LX = x + NW, RW = w - NW - 4, X = v => LX + (v - a0) / (a1 - a0) * RW, rowH = 11, ticks = [0, 1, 2, 3].map(i => a0 + (a1 - a0) * (i + .5) / 4);
        heading(t('analysis.everyRun'), x, w, t('export.everyRunShort'));
        let top0 = y;
        const axis = () => { ticks.forEach(v => { P.line(X(v), top0, X(v), y, { color: LINE, lw: .35 }); P.text(X(v), y + 8, fmt(v, 1), { size: 6.5, color: MUTED, align: 'center' }); }); y += 11; };
        if (!single) room(Math.min(riders.length * rowH + 30, 400));
        riders.forEach(r => {
          if (!single && y + rowH + 12 > BOTTOM) { axis(); newPage(); top0 = y; }
          const cy = y + 5.5, rs = byRider(r), b = bestOf(r), avg = rs.reduce((a, q) => a + q.end - q.start, 0) / rs.length;
          P.text(x, cy + 2.6, rname(r), { size: 7.5, max: NW - 6 });
          P.line(LX, cy, LX + RW, cy, { color: LINE, lw: .35, dash: [1, 2] });
          if (rs.length > 1) P.line(X(avg), cy - 4, X(avg), cy + 4, { color: MUTED, lw: 1.2 });
          rs.forEach(q => { const v = q.end - q.start; if (v === b) P.circle(X(v), cy, 3, { fill: ACC }); else P.circle(X(v), cy, 2.5, { fill: '#FFFFFF', stroke: ACC, lw: 1 }); });
          y += rowH;
        });
        axis();
      };
      const catTable = (x, w) => { heading(t('analysis.byCategory'), x, w); table([{ label: t('cat.label'), bold: true }, { label: t('analysis.ridersCol'), w: 34, align: 'right' }, { label: t('results.best'), w: 44, align: 'right', bold: true }, { label: t('export.typical'), w: 44, align: 'right' }],
        catsAll.map(c => { const rs = riders.filter(r => rcat(r) === c), b = rs.map(bestOf); return [c, String(rs.length), fmt(b[0]), fmt(med(b))]; }), { x: single || inSide ? x : null, w }); };
      if (catsAll.length > 1) side((CW - 14) / 2, chart, catTable); else chart(M, CW);   // same columns as the maps above

      // Per rider: progress during the session, best sectors, ideal time
      const nS = Math.max(0, ...fin.filter(x => !x.laps.length).map(x => x.splits.length)), multi = riders.some(r => byRider(r).length > 1);
      if (nS || multi) {
        const keys = [...Array(nS + 1).keys()].map(i => [i ? 'split' + i : 'start', i < nS ? 'split' + (i + 1) : 'finish']);
        const secOf = (x, i) => { const b = i ? x.splits[i - 1] : x.start, e = i < nS ? x.splits[i] : x.end; return b != null && e != null && (i < nS ? x.splits.length > i : x.splits.length === nS) ? e - b : null; };
        const tab = riders.map(r => ({ r, v: byRider(r).map(x => x.end - x.start), sec: nS ? keys.map((_, i) => { const v = byRider(r).filter(x => !x.laps.length).map(x => secOf(x, i)).filter(v => v != null); return v.length ? Math.min(...v) : null; }) : [] }));
        const colBest = keys.map((_, i) => Math.min(...tab.map(x => x.sec[i]).filter(v => v != null)));
        /** @type {PdfCol[]} */
        const cols = [{ label: t('csv.name'), bold: true }];
        if (multi) cols.push({ label: t('analysis.firstToLast'), w: 58, align: 'right' }, { label: t('analysis.consistency'), w: 52, align: 'right' });
        if (nS) cols.push(...keys.map(([a, b]) => ({ label: gateShort(a) + '–' + gateShort(b) + (C && C.seg[segKey(a, b)] ? ' ' + metres(C.seg[segKey(a, b)]) : ''), w: Math.min(62, (CW - 260) / keys.length), align: 'right' })), { label: t('analysis.ideal'), w: 46, align: 'right' }, { label: t('analysis.gain'), w: 44, align: 'right' });
        heading(t('export.perRider'));
        table(cols, tab.map(({ r, v, sec: sv }) => {
          const row = [rname(r)];
          if (multi) { if (v.length > 1) { const d = v[v.length - 1] - v[0], m = v.reduce((a, b) => a + b, 0) / v.length; row.push((d > 0 ? '+' : d < 0 ? '-' : '') + sec(Math.abs(d)), '± ' + sec(Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length))); } else row.push('–', '–'); }
          if (nS) { const ideal = sv.every(x => x != null) ? sv.reduce((a, b) => a + b, 0) : null, g = ideal != null ? bestOf(r) - ideal : null; row.push(...sv.map(x => x != null ? fmt(x) : '–'), ideal != null ? fmt(ideal) : '–', g > 0 ? '-' + sec(g) : g === 0 ? '0' : '–'); }
          return row;
        }), { boldCell: (i, j) => { const k = j - 1 - (multi ? 2 : 0); return nS && k >= 0 && k < keys.length && tab[i].sec[k] === colBest[k]; } });
        [multi ? t('export.legendConsistency') : '', nS ? t('export.legendSectors') : ''].filter(Boolean).forEach(l => {   // legend, wrapped to the page width
          const words = l.split(' '); let line = '';
          words.forEach(w => { if (line && P.width(line + ' ' + w, 6.5, false) > CW) { P.text(M, y + 7, line, { size: 6.5, color: MUTED }); y += 8.5; line = w; } else line = line ? line + ' ' + w : w; });
          if (line) { P.text(M, y + 7, line, { size: 6.5, color: MUTED }); y += 9; } });
      }

      // Laps (circuit)
      const lapR = riders.filter(r => byRider(r).some(x => x.laps.length));
      if (lapR.length) {
        heading(t('analysis.laps'));
        table([{ label: t('csv.name'), bold: true }, { label: t('export.lapsN'), w: 44, align: 'right' }, { label: t('analysis.bestLap'), w: 58, align: 'right', bold: true }, { label: t('results.avg'), w: 58, align: 'right' }, ...(C && C.lap ? [{ label: 'km/h', w: 40, align: 'right' }] : [])],
          lapR.map(r => { const L2 = byRider(r).flatMap(x => [...x.laps, x.end].map((v, j, arr) => v - (j ? arr[j - 1] : x.start))), b = Math.min(...L2); return [rname(r), String(L2.length), fmt(b), fmt(L2.reduce((a, c) => a + c, 0) / L2.length), ...(C && C.lap ? [num(kmh(C.lap, b), 1)] : [])]; }));
      }
    }

    // Every run, in order: one column per run (in blocks of 8 runs when there are more)
    if (opt.runs) {
      const all = riders.concat(dnfOnly).map(r => ({ r, rs: fin.concat(dnfRuns).filter(x => x.riderId === r).sort((a, c) => a.start - c.start), b: riders.includes(r) ? bestOf(r) : null }));
      const nMax = Math.max(...all.map(x => x.rs.length)), PER = 8, withSub = all.some(x => x.rs.some(v => v.splits.length || v.laps.length));
      for (let c0 = 0; c0 < nMax; c0 += PER) {
        const n = Math.min(PER, nMax - c0), cw = Math.min(62, (CW - 120) / n);
        heading(t('export.allRuns') + (nMax > PER ? ' (' + (c0 + 1) + '–' + (c0 + n) + ')' : ''), null, null, t('export.allRunsHelp'));
        const cell = (x, k) => x.rs[c0 + k];
        table([{ label: t('csv.name'), bold: true }, ...Array.from({ length: n }, (_, k) => ({ label: t('export.runN', { i: c0 + k + 1 }), w: cw, align: 'right' }))],
          all.map(x => [rname(x.r), ...Array.from({ length: n }, (_, k) => { const v = cell(x, k); return !v ? '' : v.dnf != null ? t('btn.dnf') : fmt(v.end - v.start); })]),
          { boldCell: (i, j) => { const v = j && cell(all[i], j - 1); return !!v && v.dnf == null && v.end - v.start === all[i].b; },
            color: (i, j) => { const v = j && cell(all[i], j - 1); return !v ? null : v.dnf != null ? pal.stop : v.end - v.start === all[i].b ? ACC : null; },
            sub: withSub ? (i, j) => { const v = j && cell(all[i], j - 1); if (!v || v.dnf != null) return ''; return v.splits.length ? v.splits.map(sp => fmt(sp - v.start)).join(' · ') : v.laps.length ? t('results.lapsCount', { n: v.laps.length + 1 }) : ''; } : null });
      }
    }
    y += 4; P.text(M, y + 7, t('analysis.basedOn', { runs: nRuns(fin.length) }) + (C ? ' ' + t('analysis.speedFrom') : ''), { size: 6.5, color: MUTED, max: CW }); y += 10;
    return y;
  };

  // One page if the content still reads well when shrunk to A4, otherwise several pages.
  let P = makePdf(title); P.H = 6000;
  const end = draw(P, true), avail = P.A4 - FOOT - 8 - M, k = Math.min(1, avail / (end - M));
  if (k >= .72) {
    const CW = P.W - 2 * M, dx = M * (1 - k) + CW * (1 - k) / 2, dy = P.A4 - M - k * (P.H - M);
    P.wrap(0, `q ${k.toFixed(4)} 0 0 ${k.toFixed(4)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm`, 'Q'); P.H = P.A4;
  } else { P = makePdf(title); draw(P, false); }
  // Footer on every page
  const stamp = new Date().toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }), CW = P.W - 2 * M;
  P.pages.forEach((_, i) => { P.goto(i); P.line(M, P.A4 - 30, M + CW, P.A4 - 30, { color: LINE, lw: .5 }); P.text(M, P.A4 - 19, [SET.clubName, SET.appName].filter(Boolean).join(' · '), { size: 7, color: MUTED }); P.text(P.W / 2, P.A4 - 19, t('export.generated', { date: stamp }), { size: 7, color: MUTED, align: 'center' }); if (P.pages.length > 1) P.text(M + CW, P.A4 - 19, t('export.page', { i: i + 1, n: P.pages.length }), { size: 7, color: MUTED, align: 'right' }); });
  const slug = (s.date + '-' + s.name + (ui.cat ? '-' + ui.cat : '')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return { bytes: P.build(), name: slug + '.pdf', pages: P.pages.length };
}

/* Export tab. The PDF is prepared as soon as the tab opens and again after each change, so that
   "Share" can hand it to the phone straight away (phones only allow sharing right after a tap). */
// Everything the PDF shows: when any of it changes, the PDF is prepared again
const expSig = s => [s.id, s.name, s.date, s.rider_ids.join(','), ui.cat, JSON.stringify(ui.exp), LANG, (db.events[s.id] || []).length, tracksOf(s.id).map(tk => tk.id + tk.riderId + tk.pts.length).join(','), db.riders.map(r => r.id + r.name + (r.category || '') + (r.active === false ? '-' : '')).join(',')].join('|');
function exportView(s) {
  const fin = R.filter(x => x.end != null && inCat(x.riderId)), nS = Math.max(0, ...fin.map(x => x.splits.length)), cats = catsOf(fin.map(x => x.riderId));
  const o = ui.exp, ready = ui.pdf && ui.pdf.sig === expSig(s), hasTracks = tracksOf(s.id).length > 0;
  const box = (k, label, show) => show ? `<label class="check"><input type="checkbox" data-opt="${k}" ${o[k] ? 'checked' : ''}> ${label}</label>` : '';
  const canShare = !!(navigator.canShare && self.File);
  return `${catChips(s)}<div class="hint">${t('export.intro')}</div>
    <div class="checks"><label class="check"><input type="checkbox" checked disabled> ${t('export.ranking')}</label>${box('analysis', t('export.optAnalysis'), true)}${box('map', t('export.optMap'), hasTracks)}${box('track', t('export.optTrack'), hasTracks)}${box('runs', t('export.allRuns'), true)}</div>
    ${hasTracks ? '' : `<div class="note">${t('export.noTrack')}</div>`}
    <div class="tools">${canShare ? `<button class="primary" data-act="pdfshare" ${ready ? '' : 'disabled'}>${ready ? t('export.share') : t('export.preparing')}</button>` : ''}<button class="${canShare ? 'ghost' : 'primary'}" data-act="pdfdown" ${ready ? '' : 'disabled'}>${ready ? t('export.download') : t('export.preparing')}</button></div>
    ${ready ? `<div class="note">${esc(ui.pdf.name)} · ${t('export.pages', { n: ui.pdf.pages })} · ${num(ui.pdf.bytes.length / 1024, 0)} ko</div>` : ''}
    <div class="note">${t('export.privacy')}</div>
    <h2>${t('export.data')}</h2><div class="tools"><button class="ghost" data-act="csv">${t('results.exportCsv')}</button><button class="ghost" data-act="copy">${t('results.copy')}</button></div>`;
}
let pdfBusy = '';
function prepareExport(s) {
  const sig = expSig(s); if ((ui.pdf && ui.pdf.sig === sig) || pdfBusy === sig) return;
  pdfBusy = sig;
  buildReport(s, ui.exp).then(r => { pdfBusy = ''; if (expSig(s) === sig) { ui.pdf = Object.assign(r, { sig }); if (ui.view === 'session' && ui.tab === 'export') render(true); } })
    .catch(e => { pdfBusy = ''; console.error(e); toast(t('export.failed')); });
}
function saveBlob(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
