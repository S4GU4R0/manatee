import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const sw = read('sw.js');
const cached = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*]/, ']'));

test('the service worker sits next to index.html so it covers the whole app', () => {
  assert.ok(existsSync(new URL('sw.js', root)));
  assert.ok(!existsSync(new URL('src/sw.js', root)));
  assert.match(read('src/app.js'), /register\('\.\/sw\.js'\)/);
});

test('every file the page needs is cached for offline use, and exists', () => {
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:href|src)="([^"#?]+)"/g)].map((m) => m[1]);
  const imports = readdirSync(new URL('src/', root))
    .filter((f) => f.endsWith('.js'))
    .flatMap((f) => [...read(`src/${f}`).matchAll(/from '\.\/([^']+)'/g)].map((m) => `src/${m[1]}`));
  for (const ref of new Set([...refs, ...imports])) {
    assert.ok(cached.includes(ref), `${ref} is not in the offline cache list`);
  }
  for (const f of cached) if (f !== './') assert.ok(existsSync(new URL(f, root)), `${f} is listed but missing`);
});

test('nothing is loaded from another site', () => {
  const files = ['index.html', 'src/styles.css', 'vendor/pico/pico.min.css', ...readdirSync(new URL('src/', root)).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`)];
  for (const f of files) {
    const text = read(f).replace(/https?:\/\/www\.w3\.org\/2000\/svg/g, '');
    assert.ok(!/(?:src|href|url\()\s*=?\s*["']?https?:/i.test(text), `${f} loads something from the network`);
    assert.ok(!/@import/.test(text), `${f} imports another stylesheet`);
  }
});

test('paths are relative, so the app also works from a sub-folder', () => {
  assert.ok(cached.every((f) => !f.startsWith('/')));
  const html = read('index.html');
  assert.ok(![...html.matchAll(/(?:href|src)="([^"]+)"/g)].some((m) => m[1].startsWith('/')));
});
