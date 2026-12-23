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
  'about.html': 'about.html',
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
    // 共有済みのリンクでも、題名と画像が本サイトのものとして出る。
    assert.ok(html.includes(`<meta property="og:url" content="${TOOL_SITE}${target}">`));
    assert.ok(html.includes(`<meta property="og:image" content="${TOOL_SITE}assets/`));
  });
}

test('相場表は計算ツールの本サイトへ直接リンクし、転送ページを経由しない', () => {
  const html = read('market/index.html');
  const app = read('market/app.js');
  assert.doesNotMatch(html, /href="\.\.\/([\w-]+\.html[^"]*)?"/);
  assert.doesNotMatch(app, /\.\.\/[\w-]+\.html/);
  for (const target of ['', 'sell-compare.html', 'psa.html', 'oripa.html', 'portfolio.html', 'portfolio.html?import=market', 'about.html', 'privacy.html']) {
    assert.ok(html.includes(`href="${TOOL_SITE}${target}"`), target || 'トップ');
  }
});

test('ホーム画面に追加したアプリは、転送ページではなく相場表から始まる', () => {
  assert.equal(JSON.parse(read('manifest.webmanifest')).start_url, './market/');
});
