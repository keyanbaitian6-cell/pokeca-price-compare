// 公開ページの共通ルール（リンク切れ・SEO情報・PR表記・古い料金の残り）を確認する
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { PSA_PLAN_PRESETS } from '../js/calculators.js';

const BASE = 'https://keyanbaitian6-cell.github.io/pokeca-price-compare/';
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const TOOL_PAGES = {
  'index.html': '',
  'sell-compare.html': 'sell-compare.html',
  'market/index.html': 'market/',
  'psa.html': 'psa.html',
  'oripa.html': 'oripa.html',
  'portfolio.html': 'portfolio.html',
};
const PAGES = { ...TOOL_PAGES, 'about.html': 'about.html', 'privacy.html': 'privacy.html' };

const attr = (html, pattern) => html.match(pattern)?.[1];
const plain = (html) =>
  html.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replace(/\s+/g, '');

for (const [file, path] of Object.entries(PAGES)) {
  const html = read(file);

  test(`${file}: 検索とSNS向けの情報がそろっている`, () => {
    const title = attr(html, /<title>([^<]+)<\/title>/);
    const description = attr(html, /<meta name="description" content="([^"]+)"/);
    assert.ok(title && title.length <= 45, `title ${title?.length}文字`);
    assert.ok(description && description.length >= 50 && description.length <= 140, `description ${description?.length}文字`);
    assert.equal(attr(html, /<link rel="canonical" href="([^"]+)"/), BASE + path);
    assert.equal(attr(html, /<meta property="og:url" content="([^"]+)"/), BASE + path);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(html, /<html lang="ja">/);

    const image = attr(html, /<meta property="og:image" content="([^"]+)"/);
    assert.ok(image.startsWith(BASE));
    const local = new URL(image.slice(BASE.length), root);
    assert.ok(existsSync(local), image);
    assert.ok(statSync(local).size < 200_000, `${image} が重すぎる`);
  });

  test(`${file}: サイト内のリンクと読み込むファイルが存在する`, () => {
    const body = html.replace(/<!--[\s\S]*?-->/g, '');
    for (const [, url] of body.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:|data:)/.test(url)) continue;
      const [target, hash] = url.split('#');
      if (target === '') {
        assert.ok(!hash || body.includes(`id="${hash}"`), `${file} → #${hash}`);
        continue;
      }
      const resolved = new URL(target.split('?')[0], new URL(file, root));
      const found = resolved.pathname.endsWith('/') ? new URL('index.html', resolved) : resolved;
      assert.ok(existsSync(found), `${file} → ${url}`);
    }
  });

  test(`${file}: idが重複せず、label と aria の参照先がある`, () => {
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
    for (const [, refs] of html.matchAll(/\s(?:for|aria-controls|aria-labelledby|aria-describedby)="([^"]+)"/g)) {
      for (const ref of refs.split(' ')) assert.ok(ids.includes(ref), `${ref} がない`);
    }
  });

  test(`${file}: PR表記の置き場所と、運営者情報・プライバシーへのリンクがある`, () => {
    assert.match(html, /id="prDisclosureBar"/);
    assert.match(html, /href="[^"]*privacy\.html"/);
    assert.match(html, /href="[^"]*about\.html"/);
    assert.match(html, /data-contact-link/);
  });

  test(`${file}: 改定前の料金や日付が残っていない`, () => {
    assert.doesNotMatch(html, /2026年11月|5,980円|5980|楽天ROOM/);
  });
}

for (const file of Object.keys(TOOL_PAGES)) {
  test(`${file}: 構造化データが画面のFAQと一致する`, () => {
    const html = read(file);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const nodes = blocks.flatMap((b) => b['@graph'] || (Array.isArray(b) ? b : [b]));
    assert.ok(nodes.some((n) => n['@type'] === 'WebApplication'));
    const faq = nodes.find((n) => n['@type'] === 'FAQPage');
    assert.ok(faq);
    const visible = [...html.matchAll(/<details class="faq-item"[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
    assert.deepEqual(
      faq.mainEntity.map((q) => [plain(q.name), plain(q.acceptedAnswer.text)]),
      visible.map(([, q, a]) => [plain(q), plain(a)])
    );
  });
}

test('PSAページの料金表が、計算に使う料金と一致する', () => {
  const html = read('psa.html');
  for (const plan of PSA_PLAN_PRESETS.filter((p) => p.id.startsWith('jp_'))) {
    const row = html.match(new RegExp(`<th scope="row">${plan.name}[\\s\\S]*?</tr>`))?.[0];
    assert.ok(row, plan.name);
    assert.ok(row.includes(`${plan.fee.toLocaleString('ja-JP')}円`), `${plan.name} 鑑定料`);
    assert.ok(row.includes(`${plan.maxValue / 10000}万円`), `${plan.name} 申告価格`);
    assert.ok(row.includes(plan.eta.match(/\d+営業日/)[0]), `${plan.name} 納期`);
  }
});

test('sitemap.xml が公開ページと一致する', () => {
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs.sort(), Object.values(PAGES).map((p) => BASE + p).sort());
  assert.match(read('robots.txt'), /Sitemap: https:\/\/keyanbaitian6-cell\.github\.io\/pokeca-price-compare\/sitemap\.xml/);
});

test('404ページは、どの階層のURLで開いても崩れない絶対パスを使う', () => {
  const html = read('404.html');
  assert.match(html, /<meta name="robots" content="noindex">/);
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.ok(url.startsWith('/pokeca-price-compare/'), url);
    const path = url.slice('/pokeca-price-compare/'.length);
    assert.ok(existsSync(new URL(path === '' || path.endsWith('/') ? `${path}index.html` : path, root)), url);
  }
});
