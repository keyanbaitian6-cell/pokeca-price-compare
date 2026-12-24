// 公開ページの共通ルール（リンク切れ・SEO情報・PR表記・古い料金の残り）を確認する
// 計算ツールのページは tcg-profit-lab へ移した。同じ確認はそちらで行い、転送は redirects.test.js で確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { AMAZON_TRACKING_ID, getAmazonBoxPrice, getAmazonKit, hasActiveAffiliateLinks } from '../js/monetization.js';

const BASE = 'https://keyanbaitian6-cell.github.io/pokeca-price-compare/';
const TOOL_SITE_URL = 'https://keyanbaitian6-cell.github.io/tcg-profit-lab/';
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const TOOL_PAGES = { 'market/index.html': 'market/' };
const PAGES = { ...TOOL_PAGES };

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
    // 広告があるときは、JavaScriptの読み込みを待たずに見えるよう、最初から出しておく
    assert.match(html, /<aside id="prDisclosureBar"[^>]*>/);
    if (hasActiveAffiliateLinks()) assert.doesNotMatch(html, /<aside id="prDisclosureBar"[^>]*\shidden/);
    assert.match(html, /アフィリエイト広告を含み、文章の作成にAIを使っています/);
    assert.match(html, /href="[^"]*privacy\.html"/);
    assert.match(html, /href="[^"]*about\.html"/);
    assert.match(html, /data-contact-link/);
  });

  test(`${file}: 文字の表示に外部のフォントを読み込まない`, () => {
    assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/);
    assert.match(html, /<link rel="preload" href="\.\.\/assets\/fonts\/[^"]+\.woff2" as="font"/);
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

test('Amazonのリンクは、トラッキングIDとアイコンがそろい、価格や評価を書いていない', { skip: AMAZON_TRACKING_ID === '' }, () => {
  assert.match(AMAZON_TRACKING_ID, /^[a-z0-9-]+-22$/);
  const icons = read('assets/kit-icons.svg');
  const links = [...getAmazonKit(), getAmazonBoxPrice('メガブレイブ')];
  assert.equal(links.length, 4);
  for (const { name, note, icon, url } of links) {
    const { origin, searchParams } = new URL(url);
    assert.equal(origin, 'https://www.amazon.co.jp', name);
    assert.deepEqual(searchParams.getAll('tag'), [AMAZON_TRACKING_ID], name);
    assert.ok(icons.includes(`<symbol id="${icon}"`), name);
    assert.doesNotMatch(note, /円|★|星|レビュー|口コミ|最安|人気|No\.?1|おすすめ/, name);
  }
  const keyword = (name) => new URL(getAmazonBoxPrice(name).url).searchParams.get('k');
  assert.equal(keyword('メガブレイブ'), 'ポケモンカードゲーム メガブレイブ BOX');
  assert.equal(keyword('ポケモンカード151'), 'ポケモンカード151 BOX');
  assert.equal(getAmazonBoxPrice(''), null);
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
    if (url.startsWith(TOOL_SITE_URL)) continue;
    assert.ok(url.startsWith('/pokeca-price-compare/'), url);
    const path = url.slice('/pokeca-price-compare/'.length);
    assert.ok(existsSync(new URL(path === '' || path.endsWith('/') ? `${path}index.html` : path, root)), url);
  }
});
