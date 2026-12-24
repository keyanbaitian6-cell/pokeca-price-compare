/**
 * 画面の通しテスト（Playwright / Chromium）。手元で `npm run test:e2e` を実行する。
 * CIには入れていない（利用分数を抑えるため）。公開前に手元で流す。
 * 本番と同じ /pokeca-price-compare/ の下で配信し、外部への通信はすべて止める。
 * 計算ツール（tcg-profit-lab）は代わりの空ページを返し、開いたURLだけを確かめる。計算の画面はそちらの test/e2e.mjs で試す。
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARKET_HOLDINGS_KEY, findMarketItem } from '../js/market-data.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const SITE = fileURLToPath(new URL('../', import.meta.url));
const PREFIX = '/pokeca-price-compare/';
const TOOL_SITE = 'https://keyanbaitian6-cell.github.io/tcg-profit-lab/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  let path = decodeURIComponent(pathname);
  try {
    if (!path.startsWith(PREFIX) || path.includes('..')) throw new Error('not found');
    path = path.slice(PREFIX.length);
    if (path === '' || path.endsWith('/')) path += 'index.html';
    const body = await readFile(SITE + path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': TYPES['.html'] }).end(await readFile(`${SITE}404.html`));
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}${PREFIX}`;
const browser = await chromium.launch();

const market = JSON.parse(await readFile(`${SITE}market/data/market_index.json`, 'utf8'));
const PC = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

/** 新しいブラウザ環境でページを開き、画面のエラーが0件であることまで確かめる */
async function withPage(path, options, fn) {
  const { viewport = PHONE, storage = {}, blockMarket = false, javaScriptEnabled = true } = options;
  const isMobile = viewport.width < 900;
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, locale: 'ja-JP', acceptDownloads: true, javaScriptEnabled });
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route((url) => url.hostname !== '127.0.0.1', (route) =>
      route.request().resourceType() === 'stylesheet' ? route.fulfill({ contentType: 'text/css', body: '' }) : route.abort()
    );
    await context.route(`${TOOL_SITE}**`, (route) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>tool</title>' })
    );
    if (blockMarket) await context.route('**/market_index.json', (route) => route.fulfill({ status: 500, body: '' }));
    await context.addInitScript((entries) => {
      if (window.sessionStorage.getItem('seeded')) return;
      window.sessionStorage.setItem('seeded', '1');
      for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, JSON.stringify(value));
    }, storage);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !(blockMarket && /status of 500/.test(msg.text()))) errors.push(msg.text());
    });
    page.on('dialog', (dialog) => dialog.accept());
    const response = await page.goto(base + path, { waitUntil: 'load' });
    await fn(page, response, context);
    if (response.status() === 200) assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

const cases = [];
const check = (name, fn) => cases.push({ name, fn });

const PAGES = ['market/'];
for (const path of PAGES) {
  for (const width of [320, 360, 390, 768, 1280]) {
    check(`${path || 'トップ'} 幅${width}: 横にはみ出さず、タブが5つ並ぶ`, () =>
      withPage(path, { viewport: { width, height: 800 } }, async (page, response) => {
        assert.equal(response.status(), 200);
        await page.waitForFunction(() => /\d件/.test(document.getElementById('resultCount').textContent));
        const layout = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          tables: [...document.querySelectorAll('.table-wrap')].filter((t) => t.scrollWidth > t.clientWidth + 1).length,
          tabs: document.querySelectorAll('.tool-tab-link').length,
          active: document.querySelectorAll('.tool-tab-link[aria-current="page"]').length,
          smallInputs: [...document.querySelectorAll('input, select')].filter(
            (el) => el.offsetParent && !['checkbox', 'range', 'file'].includes(el.type) && parseFloat(getComputedStyle(el).fontSize) < 16
          ).map((el) => el.id || el.className),
        }));
        assert.equal(layout.page, 0, `横に${layout.page}pxはみ出している`);
        assert.equal(layout.tables, 0, '表が横スクロールになっている');
        assert.equal(layout.tabs, 5);
        assert.equal(layout.active, 1);
        if (width < 900) assert.deepEqual(layout.smallInputs, [], '16px未満の入力欄がある');
      })
    );
  }
}

check('存在しないURLは404ページになり、そこからトップへ戻れる', () =>
  withPage('no/such/page.html', {}, async (page, response) => {
    assert.equal(response.status(), 404);
    await page.getByRole('link', { name: 'トップページへ' }).click();
    await page.waitForURL(TOOL_SITE);
  }));

check('本文へのスキップリンクがキーボードで使える', () =>
  withPage('market/', { viewport: PC }, async (page) => {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip-link');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#main$/);
  }));

check('旧ページは、値とハッシュを保って本サイトへ移る', async () => {
  for (const path of ['', 'sell-compare.html', 'psa.html', 'oripa.html', 'portfolio.html', 'about.html', 'privacy.html']) {
    await withPage(`${path}?type=box&name=${encodeURIComponent('テラスタルフェスex')}#main`, {}, async (page) => {
      await page.waitForURL(`${TOOL_SITE}${path}?type=box&name=${encodeURIComponent('テラスタルフェスex')}#main`);
    });
  }
});

check('JavaScriptが無効でも、旧ページから本サイトへ移る', () =>
  withPage('psa.html', { javaScriptEnabled: false }, async (page) => {
    await page.waitForURL(`${TOOL_SITE}psa.html`);
  }));

for (const viewport of [PHONE, PC]) {
  check(`相場 幅${viewport.width}: 検索 → 詳細 → 本サイトの売却比較へ、BOX名と買取額を渡す`, () =>
    withPage('market/', { viewport }, async (page) => {
      const target = findMarketItem(market.items, 'テラスタルフェスex');
      await page.locator('#searchInput').fill('てらすたるふぇす');
      const name = page.locator('.box-name-btn:visible').first();
      await name.click();
      assert.ok(await page.locator('#detailModal').isVisible());
      assert.equal(await page.locator('#detailTitle').textContent(), target.name);
      const amazon = page.locator('#detailAmazon');
      assert.ok(await amazon.locator('.pr-tag').isVisible());
      assert.match(await amazon.textContent(), /出品価格を見る。売れた価格とは違います[\s\S]*Amazon のアソシエイトとして/);
      const priceLink = new URL(await amazon.locator('a').getAttribute('href'));
      assert.equal(priceLink.searchParams.get('k'), `ポケモンカードゲーム ${target.name} BOX`);
      assert.equal(await amazon.locator('a').getAttribute('rel'), 'sponsored nofollow noopener');
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('#detailModal').isHidden());
      assert.ok(await name.evaluate((el) => el === document.activeElement), '閉じたあと元のボタンに戻る');
      await name.click();
      await page.locator('#detailSellCompareLink').click();
      await page.waitForURL(`${TOOL_SITE}sell-compare.html?**`);
      const params = new URL(page.url()).searchParams;
      assert.equal(params.get('name'), target.name);
      assert.equal(Number(params.get('buyback')), target.high_yen);
    }));
}

check('相場: 広告にはPR表記と表示文があり、本サイトへのリンクも残る', () =>
  withPage('market/', {}, async (page) => {
    const box = page.locator('#marketRecBox');
    await box.locator('.kit-item').first().waitFor();
    assert.ok(await page.locator('#prDisclosureBar').isVisible());
    assert.ok(await box.locator('.pr-tag').isVisible());
    assert.match(await box.textContent(), /複数の店の条件を確かめましょう[\s\S]*Amazon のアソシエイトとして/);
    const hrefs = await box.locator('.kit-item').evaluateAll((els) => els.map((a) => a.href));
    assert.equal(hrefs.length, 3);
    for (const href of hrefs) assert.match(href, /^https:\/\/www\.amazon\.co\.jp\/.*[?&]tag=[a-z0-9-]+-22$/);
    assert.equal(await box.locator(`.rec-links a[href^="${TOOL_SITE}"]`).count(), 2);
  }));

check('相場: 見つからない検索は案内を出し、続きを見るで件数が増える', () =>
  withPage('market/', {}, async (page) => {
    await page.locator('.box-card').first().waitFor();
    const before = await page.locator('.box-card').count();
    await page.locator('#showMoreBtn').click();
    assert.ok((await page.locator('.box-card').count()) > before);
    await page.locator('#searchInput').fill('存在しない名前xyz');
    assert.ok(await page.locator('#mobileCards .empty-state').isVisible());
  }));

check('相場で入れた箱数が保存され、BOX管理の取り込みへ進める', () =>
  withPage('market/', {}, async (page) => {
    await page.locator('.box-card').first().waitFor();
    await page.locator('#togglePortfolioBtn').click();
    await page.locator('#mobileCards [data-qty-delta="1"]').first().click();
    await page.locator('#mobileCards [data-qty-delta="1"]').first().click();
    assert.match(await page.locator('#dockQty').textContent(), /2/);
    const held = await page.evaluate((key) => Object.values(JSON.parse(localStorage.getItem(key))), MARKET_HOLDINGS_KEY);
    assert.deepEqual(held, [2]);
    await page.getByRole('link', { name: 'BOX管理に取り込む' }).click();
    await page.waitForURL(`${TOOL_SITE}portfolio.html?import=market`);
  }));

check('相場データを読めない日は、読み込めないと知らせる', () =>
  withPage('market/', { blockMarket: true }, async (page) => {
    await page.waitForFunction(() => /読み込めませんでした/.test(document.getElementById('mobileCards').textContent));
    // 値動きの欄に「読込中」を残さない
    assert.ok(await page.locator('#moversSection').isHidden());
  }));

for (const viewport of [PHONE, PC]) {
  check(`相場データが遅れて届いても、検索欄と一覧が大きくずれない（幅${viewport.width}px）`, async () => {
    const context = await browser.newContext({ viewport, isMobile: viewport.width < 900, locale: 'ja-JP' });
    try {
      await context.route((url) => url.hostname !== '127.0.0.1', (route) => route.abort());
      await context.route('**/market_index.json', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
      });
      await context.addInitScript(() => {
        window.shift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.shift += entry.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      const page = await context.newPage();
      await page.goto(`${base}market/`);
      await page.waitForFunction(() => !document.getElementById('main').classList.contains('is-loading'));
      await page.waitForTimeout(300);
      const shift = await page.evaluate(() => window.shift);
      assert.ok(shift < 0.1, `ずれの量 ${shift.toFixed(3)}`);
    } finally {
      await context.close();
    }
  });
}

check('公開中の相場データで、BOX名が別の商品に一致しない', async () => {
  for (const item of market.items) assert.equal(findMarketItem(market.items, item.name).id, item.id, item.name);
});

let failed = 0;
const queue = [...cases];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await next.fn();
      } catch (err) {
        failed += 1;
        console.log(`✗ ${next.name}\n    ${String(err.message).split('\n').slice(0, 6).join('\n    ')}`);
      }
    }
  })
);
await browser.close();
server.close();
console.log(`${cases.length - failed}/${cases.length} 件 成功`);
process.exit(failed ? 1 : 0);
