import test from 'node:test';
import assert from 'node:assert/strict';
import {
  solveBreakEvenSellingPrice,
  calculateSellComparison,
  calculatePsaSimulation,
  hypergeometricZeroProbability,
  calculateOripaSimulation,
  simulateOripaDraws,
  calculatePortfolioSummary,
  portfolioToCsv,
  parsePortfolioCsv,
  ORIPA_PRESETS,
  PSA_PLAN_PRESETS,
  PLATFORM_PRESETS,
  MAX_YEN,
  calcPlatformFee,
  getWithdrawalFee,
  checkPsaPlanLimit,
  decodeCsvBuffer,
  parseLooseNumber,
  mergePortfolioItems,
} from '../js/calculators.js';

test('solveBreakEvenSellingPrice accounts for floored platform fees accurately', () => {
  const price = solveBreakEvenSellingPrice(10000, 0.10, 640);
  const net = price - Math.floor(price * 0.10) - 640;
  const prevNet = (price - 1) - Math.floor((price - 1) * 0.10) - 640;

  assert.ok(net >= 10000, `expected net ${net} >= 10000`);
  assert.ok(prevNet < 10000, `expected prevNet ${prevNet} < 10000`);
});

test('calculateSellComparison identifies flea vs buyback winner, cross-platform table, and withdrawal fee', () => {
  const res = calculateSellComparison({
    fleaPrice: 12000,
    platformFeeRate: 0.10,
    shippingCost: 520,
    packingCost: 120,
    buybackPrice: 10500,
    buybackCost: 0,
    purchaseCost: 5400,
    effortCost: 0,
    includeWithdrawalFee: false,
  });

  // 12000 - 1200 - 520 - 120 = 10160 < 10500 -> buyback wins by 340
  assert.equal(res.platformFee, 1200);
  assert.equal(res.fleaNet, 10160);
  assert.equal(res.buybackNet, 10500);
  assert.equal(res.rawDiff, -340);
  assert.equal(res.winner, 'buyback');
  assert.equal(res.buybackProfit, 5100);
  assert.equal(res.fleaProfit, 4760);

  // Yahoo!フリマ (5% = 600円 -> 10760) beats buyback (10500)
  assert.equal(res.platformComparisons[0].id, 'yahoo_flea');
  assert.equal(res.platformComparisons[0].net, 10760);
  assert.equal(res.platformComparisons.length, 7); // 6 flea + buyback

  // With withdrawal fee enabled (Mercari 200円 -> 9960)
  const withWithdrawal = calculateSellComparison({
    fleaPrice: 12000,
    platformFeeRate: 0.10,
    shippingCost: 520,
    packingCost: 120,
    buybackPrice: 10500,
    includeWithdrawalFee: true,
    withdrawalFee: 200,
  });
  assert.equal(withWithdrawal.withdrawalFee, 200);
  assert.equal(withWithdrawal.fleaNet, 9960);
});

test('calculateSellComparison produces accurate price-drop negotiation table', () => {
  const res = calculateSellComparison({
    fleaPrice: 14000,
    platformFeeRate: 0.10,
    shippingCost: 520,
    packingCost: 120,
    buybackPrice: 11200,
  });

  // 14,000 -> net 11,960 (beats 11,200); 13,000 (-1000) -> net 11,060 (loses to 11,200)
  assert.ok(res.priceDropTable.length >= 4);
  assert.equal(res.priceDropTable[0].drop, 0);
  assert.equal(res.priceDropTable[0].beatsBuyback, true);
  const drop1000 = res.priceDropTable.find((r) => r.drop === 1000);
  assert.ok(drop1000);
  assert.equal(drop1000.net, 11060);
  assert.equal(drop1000.beatsBuyback, false);
});

test('calculateSellComparison respects effortCost in effective winner calculation', () => {
  const res = calculateSellComparison({
    fleaPrice: 13000,
    platformFeeRate: 0.10,
    shippingCost: 520,
    packingCost: 120,
    buybackPrice: 10800,
    buybackCost: 0,
    effortCost: 500,
  });

  assert.equal(res.rawDiff, 260);
  assert.equal(res.effectiveDiff, -240);
  assert.equal(res.winner, 'buyback');
  assert.equal(res.isCloseCall, true);
});

test('calculatePsaSimulation uses 2026 PSA Japan plans and computes EV + required PSA10 rate', () => {
  assert.equal(PSA_PLAN_PRESETS[0].fee, 4980); // 2026-12-02 改定後のバリュー

  const res = calculatePsaSimulation({
    rawCardCost: 12000,
    gradingFeePerCard: 5980,
    cardCount: 5,
    totalShippingCost: 2500,
    sellFeeRate: 0.10,
    sellShippingPerCard: 210,
    pricePsa10: 34000,
    pricePsa9: 13000,
    pricePsa8OrLower: 8000,
    probPsa10: 70,
  });

  // shippingPerCard = 500, totalCost = 18480
  assert.equal(res.shippingPerCard, 500);
  assert.equal(res.totalCostPerCard, 18480);
  // net10 = 34000 - 3400 - 210 = 30390 -> profit10 = +11910
  assert.equal(res.grades.psa10.profit, 11910);
  assert.ok(res.expectedProfitPerCard > 0);
  assert.equal(res.verdict, 'submit');
  assert.ok(res.requiredPsa10Rate > 30 && res.requiredPsa10Rate < 60);
  assert.equal(res.sensitivityTable.length, 6);
});

test('hypergeometricZeroProbability computes exact without-replacement probabilities', () => {
  const p = hypergeometricZeroProbability(10, 2, 2);
  assert.ok(Math.abs(p - 56 / 90) < 1e-12);
  assert.equal(hypergeometricZeroProbability(10, 3, 8), 0);

  const large = hypergeometricZeroProbability(100000, 1000, 10);
  assert.ok(Number.isFinite(large) && large > 0.9 && large < 0.91);
});

test('calculateOripaSimulation validates prize overflow and computes EV + cashout EV', () => {
  const invalid = calculateOripaSimulation({
    unitPrice: 1000,
    totalPacks: 10,
    drawCount: 1,
    missValue: 200,
    prizes: [{ name: 'S賞', value: 5000, count: 12 }],
  });
  assert.equal(invalid.isValid, false);

  const valid = calculateOripaSimulation(ORIPA_PRESETS.mild);
  assert.equal(valid.isValid, true);
  assert.equal(valid.missCount, 84);
  assert.equal(valid.totalPoolValue, 98200);
  assert.ok(Math.abs(valid.returnRate - 98.2) < 1e-9);
  assert.ok(Math.abs(valid.cashoutReturnRate - 98.2 * 0.8) < 1e-9);
  assert.equal(valid.adPrizeCount, 16);
  assert.equal(valid.grade, 'S');
});

test('simulateOripaDraws performs valid without-replacement sampling', () => {
  const sim = calculateOripaSimulation({
    unitPrice: 1000,
    totalPacks: 5,
    drawCount: 5,
    missValue: 100,
    prizes: [{ name: 'S賞', value: 5000, count: 1 }],
  });
  const draws = simulateOripaDraws(sim, 5, () => 0.42);
  assert.equal(draws.length, 5);
  assert.equal(draws.filter((d) => d.isTop).length, 1);
});

test('portfolio summary and CSV round-trip preserve Japanese values and quotes', () => {
  const items = [
    {
      id: '1',
      name: 'ポケモンカード151, 初版',
      category: 'box',
      condition: 'シュリンク有',
      quantity: 2,
      buyPrice: 5800,
      currentPrice: 18500,
      note: 'ポケセン産 "保管用"',
    },
    {
      id: '2',
      name: 'ピカチュウex SAR PSA10',
      category: 'psa',
      condition: 'PSA10',
      quantity: 1,
      buyPrice: 40000,
      currentPrice: 52000,
      note: '',
    },
  ];

  const summary = calculatePortfolioSummary(items);
  assert.equal(summary.totalQuantity, 3);
  assert.equal(summary.totalCost, 51600);
  assert.equal(summary.totalMarketValue, 89000);
  assert.equal(summary.totalPnl, 37400);

  const csv = portfolioToCsv(items);
  const parsed = parsePortfolioCsv(`\uFEFF${csv}`);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'ポケモンカード151, 初版');
  assert.equal(parsed[0].note, 'ポケセン産 "保管用"');
});

const platform = (id) => PLATFORM_PRESETS.find((p) => p.id === id);

test('スニダンの手数料は20万円を超えると段階の基準額で計算する', () => {
  const { feeRate, feeModel } = platform('snkrdunk');
  assert.equal(feeModel, 'snkrdunk');
  assert.equal(calcPlatformFee(12000, feeRate, feeModel), 1140);
  assert.equal(calcPlatformFee(200000, feeRate, feeModel), 19000);
  // 25万円は20万円、155万円は100万円、620万円は500万円を基準にする
  assert.equal(calcPlatformFee(250000, 0.095, feeModel), 19000);
  assert.equal(calcPlatformFee(1550000, 0.095, feeModel), 95000);
  assert.equal(calcPlatformFee(6200000, 0.095, feeModel), 475000);
});

test('販売手数料は小数の誤差に影響されず1円未満を切り捨てる', () => {
  assert.equal(calcPlatformFee(1000, 0.029), 29); // 1000*0.029 は 28.999… になる
  assert.equal(calcPlatformFee(999, 0.1), 99);
  assert.equal(calcPlatformFee(0, 0.1), 0);
});

test('振込手数料は振込額の段階に合わせて変わる', () => {
  assert.equal(getWithdrawalFee(platform('mercari'), 5000), 200);
  assert.equal(getWithdrawalFee(platform('snkrdunk'), 29999), 200);
  assert.equal(getWithdrawalFee(platform('snkrdunk'), 30000), 300);
  assert.equal(getWithdrawalFee(null, 30000), 0);
});

test('損益分岐の売値は、全サービスで条件を満たす最小の金額になる', () => {
  for (const p of PLATFORM_PRESETS) {
    for (const target of [1, 980, 10500, 179000, 181500, 250000, 905000, 1400000, 5200000]) {
      const price = solveBreakEvenSellingPrice(target, p.feeRate, 640, p.feeModel);
      const net = (v) => v - calcPlatformFee(v, p.feeRate, p.feeModel) - 640;
      assert.ok(net(price) >= target, `${p.id} ${target}: ${price} で足りない`);
      assert.ok(net(price - 1) < target, `${p.id} ${target}: ${price - 1} でも足りる`);
    }
  }
});

test('売却比較は未入力・負の値・極端な金額でも壊れない', () => {
  const base = { platformId: 'mercari', platformFeeRate: 0.1, shippingCost: 520, packingCost: 120 };
  assert.equal(calculateSellComparison({ ...base }).mode, 'empty');
  assert.equal(calculateSellComparison({ ...base, buybackPrice: 10000 }).mode, 'need_flea');
  assert.equal(calculateSellComparison({ ...base, fleaPrice: 10000 }).mode, 'need_buyback');
  assert.equal(calculateSellComparison({ ...base, fleaPrice: -500, buybackPrice: 'abc' }).mode, 'empty');

  const huge = calculateSellComparison({ ...base, fleaPrice: 1e15, buybackPrice: 1e15, effortCost: 1e15 });
  assert.equal(huge.fleaPrice, MAX_YEN);
  for (const row of huge.platformComparisons) {
    assert.ok(Number.isSafeInteger(row.net) && Number.isSafeInteger(row.breakEven), row.id);
  }
});

test('値下げ限界まで下げても買取店に負けず、あと1円下げると負ける', () => {
  const input = { platformId: 'mercari', platformFeeRate: 0.1, shippingCost: 520, packingCost: 120, buybackPrice: 10500 };
  const res = calculateSellComparison({ ...input, fleaPrice: 14000 });
  assert.equal(res.maxDiscount, 14000 - 12377);
  assert.equal(calculateSellComparison({ ...input, fleaPrice: 12377 }).rawDiff, 0);
  assert.ok(calculateSellComparison({ ...input, fleaPrice: 12376 }).rawDiff < 0);
});

test('PSAの申告上限を超えると、収まる一番安いプランを返す', () => {
  assert.equal(checkPsaPlanLimit('jp_value', 80000).isOver, false);
  const over = checkPsaPlanLimit('jp_value', 80001);
  assert.equal(over.isOver, true);
  assert.equal(over.suggestedPlan.id, 'jp_standard');
  assert.equal(checkPsaPlanLimit('jp_value', 260000).suggestedPlan.id, 'jp_express');
  assert.equal(checkPsaPlanLimit('jp_value', 500000).suggestedPlan, null);
  assert.equal(checkPsaPlanLimit('custom', 500000).isOver, false);
});

test('PSAの判定は、赤字・利益率5%未満・それ以上の3段階になる', () => {
  const run = (pricePsa10) => calculatePsaSimulation({
    rawCardCost: 10000, gradingFeePerCard: 4980, cardCount: 3, totalShippingCost: 1000,
    sellFeeRate: 0, sellShippingPerCard: 0, pricePsa10, pricePsa9: 0, pricePsa8OrLower: 0, probPsa10: 100,
  });
  assert.equal(run(15313).verdict, 'skip'); // 総額は 15,313円
  assert.equal(run(15400).verdict, 'caution');
  assert.equal(run(17000).verdict, 'submit');
  // 送料1,000円を3枚で割った端数が、合計に影響しない
  assert.equal(run(17000).expectedTotalProfit, 17000 * 3 - (14980 * 3 + 1000));
});

test('オリパは0円・0口をエラーにし、購入口数を総口数までに抑える', () => {
  const base = { unitPrice: 1000, totalPacks: 10, drawCount: 1, missValue: 100, prizes: [] };
  assert.equal(calculateOripaSimulation({ ...base, unitPrice: 0 }).isValid, false);
  assert.equal(calculateOripaSimulation({ ...base, totalPacks: 0 }).isValid, false);
  const clamped = calculateOripaSimulation({ ...base, drawCount: 50 });
  assert.equal(clamped.drawCount, 10);
  assert.equal(clamped.isDrawCountClamped, true);
  assert.equal(clamped.probAllMiss, 100);
  assert.deepEqual(simulateOripaDraws(calculateOripaSimulation({ ...base, unitPrice: 0 }), 5), []);
});

test('買取価格で登録したBOXは手数料を引かず、フリマ価格は引いて手取りにする', () => {
  const box = { name: 'A', category: 'box', quantity: 2, buyPrice: 5000, currentPrice: 9000 };
  assert.equal(calculatePortfolioSummary([{ ...box, priceBasis: 'buyback' }]).totalEstimatedNet, 18000);
  assert.equal(calculatePortfolioSummary([{ ...box, priceBasis: 'flea' }]).totalEstimatedNet, 15160);
  assert.equal(calculatePortfolioSummary([box]).totalEstimatedNet, 15160);
  assert.equal(calculatePortfolioSummary([]).totalRoi, 0);
});

test('金額の表記ゆれを数値として読む', () => {
  assert.equal(parseLooseNumber('¥5,800'), 5800);
  assert.equal(parseLooseNumber('５８００円'), 5800);
  assert.equal(parseLooseNumber('2箱'), 2);
  assert.equal(parseLooseNumber(''), null);
  assert.equal(parseLooseNumber('不明'), null);
});

test('CSVは数式として実行される文字を無害化し、読み込むと元に戻る', () => {
  const items = [{ name: '=HYPERLINK("http://example.com")', category: 'other', condition: '-', quantity: 1, buyPrice: 100, currentPrice: 200, note: '改行\nあり', priceBasis: 'buyback' }];
  const csv = portfolioToCsv(items);
  assert.ok(csv.includes("'=HYPERLINK"));
  const [parsed] = parsePortfolioCsv(csv);
  assert.equal(parsed.name, items[0].name);
  assert.equal(parsed.note, items[0].note);
  assert.equal(parsed.priceBasis, 'buyback');
});

test('Shift_JISのCSVと、相場ページから出力したCSVを読み込める', () => {
  // 「商品名,数量\r\nイーブイ,2」を Shift_JIS で保存したもの
  const sjis = Uint8Array.from(Buffer.from('8fa4956996bc2c9094 97ca0d0a834381 5b837583432c32'.replaceAll(' ', ''), 'hex'));
  const [fromExcel] = parsePortfolioCsv(decodeCsvBuffer(sjis.buffer));
  assert.equal(fromExcel.name, 'イーブイ');
  assert.equal(fromExcel.quantity, 2);

  const [fromMarket] = parsePortfolioCsv('BOX名,保有箱数,定価(単価),参考高値(単価)\n"151","3","¥5,800","¥30,000"');
  assert.equal(fromMarket.quantity, 3);
  assert.equal(fromMarket.currentPrice, 30000);
  assert.equal(fromMarket.priceBasis, 'buyback');

  assert.deepEqual(parsePortfolioCsv(''), []);
  assert.deepEqual(parsePortfolioCsv('これは,別の,ファイル\nです,よ,ね'), []);
});

test('同じCSVを2回読み込んでも、保有リストは増えない', () => {
  const items = [{ name: 'A', category: 'box', condition: 'シュリンク有', quantity: 1, buyPrice: 1, currentPrice: 2, note: '', priceBasis: 'flea' }];
  const once = mergePortfolioItems([], items);
  const twice = mergePortfolioItems(once.items, items);
  assert.equal(once.items.length, 1);
  assert.equal(twice.items.length, 1);
});
