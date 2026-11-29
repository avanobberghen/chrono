// Shared by the browser tests: a small web server for the app's files, the browser, and the checks.
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
let playwright;
try { playwright = require('playwright'); } catch (e) {
  console.error('Playwright is missing. Once: cd tests && npm install && npx playwright install chromium'); process.exit(1);
}
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(b); });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}
// CHROME_PATH: use an installed Chrome instead of Playwright's own Chromium
const launch = () => playwright.chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});
// SHOTS=1: save screenshots in tests/e2e/shots
async function shot(page, name, opt) { if (!process.env.SHOTS) return; fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true }); await page.screenshot(Object.assign({ path: path.join(__dirname, 'shots', name + '.png') }, opt)); }
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const done = () => { console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0); };
const FAKE = fs.readFileSync(path.join(__dirname, 'fake-supabase.js'), 'utf8');
module.exports = { ROOT, serve, launch, shot, ok, done, FAKE, wait: ms => new Promise(r => setTimeout(r, ms)) };
