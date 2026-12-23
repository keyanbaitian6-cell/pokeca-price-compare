import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const TOOL_SITE = 'https://keyanbaitian6-cell.github.io/tcg-profit-lab/';
const MOVED = {
  'index.html': '',
  'sell-compare.html': 'sell-compare.html',
  'psa.html': 'psa.html',
  'oripa.html': 'oripa.html',
  'portfolio.html': 'portfolio.html',
  'privacy.html': 'privacy.html',
};

for (const [file, target] of Object.entries(MOVED)) {
  test(`${file} は値を保って本サイトへ移動する`, () => {
    const html = read(file);
    const script = html.match(/<script>([^<]+)<\/script>/)[1];
    let moved = '';
    const location = { search: '?type=box&name=151', hash: '#x', replace: (url) => { moved = url; } };
    new Function('location', script)(location);
    assert.equal(moved, `${TOOL_SITE}${target}?type=box&name=151#x`);
    assert.ok(html.includes(`<link rel="canonical" href="${TOOL_SITE}${target}">`));
    // JavaScript が動く画面では、値の無い転送と競合させない。
    assert.match(html, /<noscript><meta http-equiv="refresh" content="0; url=[^"]+"><\/noscript>/);
  });
}

test('相場表は計算ツールの本サイトへ直接リンクし、転送ページを経由しない', () => {
  const html = read('market/index.html');
  const app = read('market/app.js');
  assert.doesNotMatch(html, /href="\.\.\/[\w-]+\.html"/);
  assert.doesNotMatch(app, /\.\.\/sell-compare\.html/);
  assert.ok(html.includes(`href="${TOOL_SITE}sell-compare.html"`));
});

test('サイトマップは転送ページを載せない', () => {
  const urls = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls, ['https://keyanbaitian6-cell.github.io/pokeca-price-compare/market/']);
});
