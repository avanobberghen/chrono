// Checks on the files themselves: what index.html and screen.html load exists and is cached for offline use,
// and no two files of js/ declare the same name (they share one scope, so a second function would silently replace the first).
// Run: node --test tests/unit/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const scripts = html => [...read(html).matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
const own = () => { const m = read('sw.js').match(/const OWN = \[([\s\S]*?)\]/); return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]); };

test('every script of the app and of the screen exists and is cached by sw.js', () => {
  const cached = own();
  for (const html of ['index.html', 'screen.html']) {
    assert.ok(cached.includes(html), html + ' cached');
    for (const s of scripts(html)) {
      assert.ok(fs.existsSync(path.join(ROOT, s)), s + ' exists');
      assert.ok(cached.includes(s), s + ' (loaded by ' + html + ') is cached by sw.js');
    }
  }
  for (const f of cached) if (f !== './') assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' (cached by sw.js) exists');
});

test('every file of js/ is loaded by index.html, base.js first and boot.js last', () => {
  const loaded = scripts('index.html').filter(s => s.startsWith('js/'));
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f);
  assert.deepEqual([...loaded].sort(), files.sort());
  assert.equal(loaded[0], 'js/base.js'); assert.equal(loaded[loaded.length - 1], 'js/boot.js');
});

test('no name is declared twice at the top of the files of js/', () => {
  const seen = new Map();
  for (const f of scripts('index.html').filter(s => s.startsWith('js/'))) {
    for (const line of read(f).split('\n')) {
      const m = line.match(/^(?:async\s+)?function\s+([\w$]+)|^(?:const|let|var)\s+([\w$]+)/); if (!m) continue;
      const n = m[1] || m[2];
      assert.ok(!seen.has(n), `${n} declared in ${seen.get(n)} and again in ${f}`); seen.set(n, f);
    }
  }
  assert.ok(seen.size > 150, 'declarations found: ' + seen.size);
});
