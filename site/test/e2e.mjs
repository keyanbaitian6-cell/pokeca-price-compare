/**
 * 画面の通しテスト（Playwright / Chromium）。手元で `npm run test:e2e` を実行する。
 * CIには入れていない（利用分数を抑えるため）。公開前に手元で流す。
 * 本番と同じ /pokeca-price-compare/ の下で配信し、外部への通信はすべて止める。
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMarketItem } from '../js/market-data.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const SITE = fileURLToPath(new URL('../', import.meta.url));
const PREFIX = '/pokeca-price-compare/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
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
const toNumber = (text) => Number(String(text).replace(/[^\d.-]/g, ''));

/** 新しいブラウザ環境でページを開き、画面のエラーが0件であることまで確かめる */
async function withPage(path, options, fn) {
  const { viewport = PHONE, storage = {}, blockMarket = false } = options;
  const isMobile = viewport.width < 900;
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, locale: 'ja-JP', acceptDownloads: true });
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route((url) => url.hostname !== '127.0.0.1', (route) =>
      route.request().resourceType() === 'stylesheet' ? route.fulfill({ contentType: 'text/css', body: '' }) : route.abort()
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

const PAGES = ['', 'sell-compare.html', 'market/', 'psa.html', 'oripa.html', 'portfolio.html', 'about.html', 'privacy.html'];
for (const path of PAGES) {
  for (const width of [320, 360, 390, 768, 1280]) {
    check(`${path || 'トップ'} 幅${width}: 横にはみ出さず、タブが5つ並ぶ`, () =>
      withPage(path, { viewport: { width, height: 800 } }, async (page, response) => {
        assert.equal(response.status(), 200);
        if (path === 'market/') await page.waitForFunction(() => /\d件/.test(document.getElementById('resultCount').textContent));
        else await page.waitForTimeout(250);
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
        assert.equal(layout.active, ['about.html', 'privacy.html'].includes(path) ? 0 : 1);
        if (width < 900) assert.deepEqual(layout.smallInputs, [], '16px未満の入力欄がある');
      })
    );
  }
}

check('存在しないURLは404ページになり、そこからトップへ戻れる', () =>
  withPage('no/such/page.html', {}, async (page, response) => {
    assert.equal(response.status(), 404);
    await page.getByRole('link', { name: 'トップページへ' }).click();
    await page.waitForURL(base);
  }));

check('本文へのスキップリンクがキーボードで使える', () =>
  withPage('psa.html', { viewport: PC }, async (page) => {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'skip-link');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#main$/);
  }));

check('売却比較: 初めは例と分かり、金額を入れると結論が変わる', () =>
  withPage('', {}, async (page) => {
    assert.ok(await page.locator('#verdictBadge').isVisible());
    assert.match(await page.locator('#verdictHeadline').textContent(), /買取店の方が 340円/);
    await page.locator('#fleaPrice').fill('14000');
    assert.match(await page.locator('#verdictHeadline').textContent(), /1,460円/);
    assert.ok(await page.locator('#verdictBadge').isHidden());
    assert.match(await page.locator('#priceDropLimit').textContent(), /1,623円/);
    await page.reload();
    assert.equal(await page.locator('#fleaPrice').inputValue(), '14000');
  }));

check('売却比較: 空欄・0・超高額でも、案内か数字が正しく出る', () =>
  withPage('sell-compare.html', {}, async (page) => {
    await page.locator('#fleaPrice').fill('');
    assert.doesNotMatch(await page.locator('#verdictBox').textContent(), /NaN|undefined|Infinity/);
    await page.locator('#buybackPrice').fill('');
    await page.locator('#fleaPrice').fill('0');
    assert.doesNotMatch(await page.locator('main').textContent(), /NaN|undefined|Infinity/);
    await page.locator('#fleaPrice').fill('99999999999999');
    await page.locator('#buybackPrice').fill('99999999999999');
    assert.doesNotMatch(await page.locator('main').textContent(), /NaN|undefined|Infinity|e\+/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  }));

check('売却比較: BOX名を選ぶと、その日の買取相場が入る', () =>
  withPage('', {}, async (page) => {
    const target = findMarketItem(market.items, 'テラスタルフェスex');
    await page.locator('#boxSearch').fill('テラスタルフェス');
    await page.locator('#boxSearchList li').first().waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(toNumber(await page.locator('#buybackPrice').inputValue()), target.high_yen);
    assert.ok(await page.locator('#marketContext').isVisible());
    await page.locator('[data-item-preset="psa"]').click();
    assert.ok(await page.locator('#boxSearchField').isHidden());
  }));

check('売却比較: 共有リンクを開くと同じ結果になる', () =>
  withPage('', {}, async (page, _response, context) => {
    await page.locator('#fleaPrice').fill('23456');
    await page.locator('#buybackPrice').fill('19800');
    const headline = await page.locator('#verdictHeadline').textContent();
    await page.locator('#sellCopyBtn').click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const link = copied.match(/https?:\/\/\S+/)[0];
    const other = await context.newPage();
    await other.goto(link.replace(/^https?:\/\/[^/]+\/pokeca-price-compare\//, base));
    assert.equal(await other.locator('#verdictHeadline').textContent(), headline);
    const intent = new URL(await page.locator('#sellShareBtn').getAttribute('href'));
    assert.ok(intent.hostname.endsWith('x.com') || intent.hostname.endsWith('twitter.com'));
  }));

check('更新前に保存された入力は残り、料金だけ最新になる', async () => {
  await withPage('', { storage: { tcg_profit_lab_sell_v2: { itemPreset: 'box', fleaPrice: 20000, buybackPrice: 15000, platformId: 'mercari', feeRate: 12, shippingPreset: 'takkyubin_compact', shippingCost: 999, packingCost: 120 } } }, async (page) => {
    assert.equal(await page.locator('#fleaPrice').inputValue(), '20000');
    assert.equal(await page.locator('#feeRate').inputValue(), '10');
    assert.equal(await page.locator('#shippingCost').inputValue(), '520');
  });
  await withPage('psa.html', { storage: { tcg_profit_lab_psa_v2: { planId: 'jp_value', rawCardCost: 7000, pricePsa10: 30000, gradingFee: 5980, cardCount: 3, totalShippingCost: 2500, sellFeeRate: 10, sellShipping: 210, pricePsa9: 9000, pricePsa8: 5000, probPsa10: 60 } } }, async (page) => {
    assert.equal(await page.locator('#rawCardCost').inputValue(), '7000');
    assert.equal(await page.locator('#gradingFee').inputValue(), '4980');
  });
});

check('PSA: 申告上限を超えると警告し、押すとプランが切り替わる', () =>
  withPage('psa.html', {}, async (page) => {
    await page.locator('#pricePsa10').fill('120000');
    await page.locator('#psaPlanAlert [data-switch-plan]').click();
    assert.equal(await page.locator('#psaPlanSelect').inputValue(), 'jp_standard');
    assert.equal(await page.locator('#gradingFee').inputValue(), '9980');
    assert.ok(await page.locator('#psaPlanAlert').isHidden());
    await page.locator('#pricePsa10').fill('');
    assert.doesNotMatch(await page.locator('main').textContent(), /NaN|undefined|Infinity/);
  }));

check('オリパ: 当たりの入れすぎと0円をエラーにし、直すと結果が戻る', () =>
  withPage('oripa.html', {}, async (page) => {
    await page.locator('#oripaTotalPacks').fill('5');
    assert.match(await page.locator('#oripaVerdictHeadline').textContent(), /総口数を超えています/);
    assert.ok(await page.locator('#gachaDraw10Btn').isDisabled());
    await page.locator('#oripaTotalPacks').fill('100');
    await page.locator('#oripaUnitPrice').fill('0');
    assert.match(await page.locator('#oripaVerdictHeadline').textContent(), /1口価格/);
    await page.locator('#oripaUnitPrice').fill('1000');
    assert.match(await page.locator('#oripaReturnRate').textContent(), /98\.2%/);
    await page.locator('#gachaDraw10Btn').click();
    assert.ok((await page.locator('#gachaResults > *').count()) >= 10);
    assert.doesNotMatch(await page.locator('main').textContent(), /NaN|undefined|Infinity/);
  }));

check('BOX管理: 追加・保存・削除・元に戻すができ、名前のタグは実行されない', () =>
  withPage('portfolio.html', {}, async (page) => {
    await page.locator('#pfToggleFormBtn').click();
    await page.locator('#pfName').fill('<img src=x onerror=alert(1)>');
    await page.locator('#pfQuantity').fill('2');
    await page.locator('#pfBuyPrice').fill('5000');
    await page.locator('#pfCurrentPrice').fill('9000');
    await page.locator('#pfPriceBasis').selectOption('flea');
    await page.locator('#pfSubmitBtn').click();
    assert.equal(await page.locator('.pf-item-name').textContent(), '<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('#pfTableContainer img').count(), 0);
    assert.equal(await page.locator('#pfTotalMarket').textContent(), '18,000円');
    assert.equal(await page.locator('#pfFleaNet').textContent(), '15,160円');
    await page.reload();
    assert.equal(await page.locator('.pf-item-card').count(), 1);
    await page.locator('[data-delete-item]').click();
    assert.equal(await page.locator('.pf-item-card').count(), 0);
    await page.locator('#pfNoticeUndoBtn').click();
    assert.equal(await page.locator('.pf-item-card').count(), 1);
  }));

check('BOX管理: 出力したCSVをそのまま読み込める', () =>
  withPage('portfolio.html', { viewport: PC }, async (page) => {
    await page.locator('#pfLoadSampleBtn').click();
    assert.equal(await page.locator('.pf-item-card').count(), 3);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#pfExportCsvBtn').click()]);
    const file = await download.path();
    await page.locator('#pfClearAllBtn').click();
    assert.equal(await page.locator('.pf-item-card').count(), 0);
    await page.locator('#pfImportCsvInput').setInputFiles({ name: 'box.csv', mimeType: 'text/csv', buffer: await readFile(file) });
    await page.locator('.pf-item-card').first().waitFor();
    assert.equal(await page.locator('.pf-item-card').count(), 3);
  }));

for (const viewport of [PHONE, PC]) {
  check(`相場 幅${viewport.width}: 検索 → 詳細 → 売却比較まで進める`, () =>
    withPage('market/', { viewport }, async (page) => {
      const target = findMarketItem(market.items, 'テラスタルフェスex');
      await page.locator('#searchInput').fill('てらすたるふぇす');
      const name = page.locator('.box-name-btn:visible').first();
      await name.click();
      assert.ok(await page.locator('#detailModal').isVisible());
      assert.equal(await page.locator('#detailTitle').textContent(), target.name);
      await page.keyboard.press('Escape');
      assert.ok(await page.locator('#detailModal').isHidden());
      assert.ok(await name.evaluate((el) => el === document.activeElement), '閉じたあと元のボタンに戻る');
      await name.click();
      await page.locator('#detailSellCompareLink').click();
      await page.waitForFunction((yen) => Number(document.getElementById('buybackPrice')?.value) === yen, target.high_yen);
    }));
}

check('相場: 見つからない検索は案内を出し、続きを見るで件数が増える', () =>
  withPage('market/', {}, async (page) => {
    await page.locator('.box-card').first().waitFor();
    const before = await page.locator('.box-card').count();
    await page.locator('#showMoreBtn').click();
    assert.ok((await page.locator('.box-card').count()) > before);
    await page.locator('#searchInput').fill('存在しない名前xyz');
    assert.ok(await page.locator('#mobileCards .empty-state').isVisible());
  }));

check('相場で入れた箱数を、BOX管理に取り込める', () =>
  withPage('market/', {}, async (page) => {
    await page.locator('.box-card').first().waitFor();
    await page.locator('#togglePortfolioBtn').click();
    await page.locator('#mobileCards [data-qty-delta="1"]').first().click();
    await page.locator('#mobileCards [data-qty-delta="1"]').first().click();
    assert.match(await page.locator('#dockQty').textContent(), /2/);
    await page.getByRole('link', { name: 'BOX管理に取り込む' }).click();
    await page.locator('.pf-item-card').first().waitFor();
    assert.equal(await page.locator('.pf-item-card').count(), 1);
    assert.ok(!page.url().includes('import=market'));
  }));

check('相場データを読めない日でも、計算ツールは動く', async () => {
  await withPage('', { blockMarket: true }, async (page) => {
    await page.locator('#fleaPrice').fill('14000');
    assert.match(await page.locator('#verdictHeadline').textContent(), /1,460円/);
  });
  await withPage('market/', { blockMarket: true }, async (page) => {
    await page.waitForFunction(() => /読み込めませんでした/.test(document.getElementById('mobileCards').textContent));
  });
});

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
