/**
 * トレカ損益ラボ — 純粋計算エンジン（ES Module）
 * 2026年12月時点の手数料・送料・PSA日本支社料金に準拠。外部依存ゼロ・APIキー不要。
 */

export const DATA_VERIFIED_LABEL = '2026年12月';

/** 入力できる金額の上限（9億9,999万9,999円）。桁あふれで画面が崩れるのを防ぐ */
export const MAX_YEN = 999_999_999;

export const PLATFORM_PRESETS = [
  {
    id: 'mercari',
    name: 'メルカリ',
    feeRate: 0.10,
    withdrawalFee: 200,
    note: '販売手数料10%・振込200円（売れやすさ最大）',
  },
  {
    id: 'yahoo_flea',
    name: 'Yahoo!フリマ',
    feeRate: 0.05,
    withdrawalFee: 0,
    note: '販売手数料5%・PayPay/PayPay銀行振込0円（他行100円）',
  },
  {
    id: 'magi',
    name: 'magi',
    feeRate: 0.07,
    withdrawalFee: 200,
    note: '販売手数料7%・振込200円（トレカ専門・あんしん取引）',
  },
  {
    id: 'snkrdunk',
    name: 'スニダン',
    feeRate: 0.095,
    withdrawalFee: 200,
    // 20万円超は価格を区切りの額まで切り下げてから料率を掛ける。振込は3万円以上で300円
    feeModel: 'snkrdunk',
    withdrawalTiers: [
      { from: 0, fee: 200 },
      { from: 30000, fee: 300 },
    ],
    note: '販売手数料9.5%〜7.0%（会員ランク制）・振込200円（3万円以上300円）・真贋鑑定付き',
  },
  {
    id: 'yahoo_auction',
    name: 'Yahoo!オークション',
    feeRate: 0.10,
    withdrawalFee: 100,
    note: '落札手数料10%・振込100円（高額品・希少品向き）',
  },
  {
    id: 'rakuma',
    name: '楽天ラクマ',
    feeRate: 0.10,
    withdrawalFee: 210,
    note: '販売手数料10%〜4.5%（実績変動）・楽天銀行1万円以上無料',
  },
];

export const ITEM_TYPE_PRESETS = {
  box: {
    label: '未開封BOX',
    shippingCost: 520,
    packingCost: 120,
    shippingPreset: 'takkyubin_compact',
    // 12,000円出品は手数料1,200+送料520+梱包120=手取り10,160円 → 買取10,500円の逆転が一目で分かる定番例
    defaultFleaPrice: 12000,
    defaultBuybackPrice: 10500,
    exampleHint: '例：人気BOX（メルカリ12,000円 vs 買取10,500円）',
  },
  single: {
    label: 'シングル',
    shippingCost: 180,
    packingCost: 50,
    shippingPreset: 'yupacket_mini',
    defaultFleaPrice: 6000,
    defaultBuybackPrice: 4500,
    exampleHint: '例：SR/SARシングル（メルカリ6,000円 vs 買取4,500円）',
  },
  psa: {
    label: 'PSA鑑定品',
    shippingCost: 210,
    packingCost: 100,
    shippingPreset: 'nekopos',
    defaultFleaPrice: 28000,
    defaultBuybackPrice: 23000,
    exampleHint: '例：PSA10カード（メルカリ28,000円 vs 買取23,000円）',
  },
  bulk: {
    label: '複数BOX',
    shippingCost: 750,
    packingCost: 200,
    shippingPreset: 'takkyubin_60',
    defaultFleaPrice: 36000,
    defaultBuybackPrice: 32000,
    exampleHint: '例：未開封BOX×3箱（メルカリ36,000円 vs 買取32,000円）',
  },
};

export const SHIPPING_PRESETS = [
  { id: 'yupacket_mini', label: 'ゆうパケットポストmini（160円＋封筒20円＝180円）', shortLabel: 'ポストmini 180円', cost: 180 },
  { id: 'nekopos', label: 'ネコポス（210円・厚さ3cm以内）', shortLabel: 'ネコポス 210円', cost: 210 },
  { id: 'yupacket_post', label: 'ゆうパケットポスト（215円＋シール5円＝220円）', shortLabel: 'ポスト 220円', cost: 220 },
  { id: 'yupacket', label: 'ゆうパケット（230円・A4/厚さ3cm）', shortLabel: 'ゆうパケット 230円', cost: 230 },
  { id: 'takkyubin_compact', label: '宅急便コンパクト（450円＋専用BOX70円＝520円）', shortLabel: 'コンパクト 520円', cost: 520 },
  { id: 'yupacket_plus', label: 'ゆうパケットプラス（455円＋専用箱65円＝520円）', shortLabel: 'プラス 520円', cost: 520 },
  { id: 'eco_mercari', label: 'エコメルカリ便（730円・160サイズ/10kgまで・対象地域のみ）', shortLabel: 'エコメルカリ便 730円', cost: 730 },
  { id: 'takkyubin_60', label: '宅急便 60サイズ（750円）', shortLabel: '宅急便60 750円', cost: 750 },
  { id: 'takkyubin_80', label: '宅急便 80サイズ（850円）', shortLabel: '宅急便80 850円', cost: 850 },
  { id: 'custom', label: 'カスタム送料（直接入力）', shortLabel: 'カスタム送料', cost: null },
];

/**
 * PSA日本支社 サービスレベル（2026年12月2日改定後）
 * maxValue は申告価格（鑑定後の想定価値）の上限。
 */
export const PSA_PLAN_PRESETS = [
  {
    id: 'jp_value',
    label: 'バリュー 4,980円（8万円以下）',
    name: 'バリュー',
    fee: 4980,
    maxValue: 80000,
    eta: '約100営業日（約20週間）',
  },
  {
    id: 'jp_standard',
    label: 'スタンダード 9,980円（15万円以下）',
    name: 'スタンダード',
    fee: 9980,
    maxValue: 150000,
    eta: '約80営業日（約16週間）',
  },
  {
    id: 'jp_priority',
    label: 'プライオリティ 11,980円（25万円以下）',
    name: 'プライオリティ',
    fee: 11980,
    maxValue: 250000,
    eta: '約60営業日（約12週間）',
  },
  {
    id: 'jp_express',
    label: 'エクスプレス 29,980円（40万円以下）',
    name: 'エクスプレス',
    fee: 29980,
    maxValue: 400000,
    eta: '約25営業日（約5週間）',
  },
  {
    id: 'jp_bulk',
    label: 'バルク 3,980円（会員限定・15枚〜）',
    name: 'バルク',
    fee: 3980,
    maxValue: 80000,
    minCards: 15,
    membersOnly: true,
    eta: '約120営業日（約24週間）',
  },
  {
    id: 'proxy_est',
    label: '鑑定代行の目安 5,000円',
    name: '鑑定代行（目安）',
    fee: 5000,
    maxValue: 80000,
    eta: '業者により変動',
  },
  {
    id: 'custom',
    label: '鑑定料を直接入力',
    name: 'カスタム',
    fee: null,
    maxValue: null,
    eta: '—',
  },
];

/**
 * PSA10の想定価格が選択プランの申告上限を超えていないか確認し、超える場合は収まる最安プランを返す
 */
export function checkPsaPlanLimit(planId, expectedValue) {
  const plan = PSA_PLAN_PRESETS.find((p) => p.id === planId);
  const value = clampYen(expectedValue);
  if (!plan || plan.maxValue === null || value <= plan.maxValue) {
    return { isOver: false, maxValue: plan?.maxValue ?? null, suggestedPlan: null };
  }
  const suggestedPlan =
    PSA_PLAN_PRESETS.filter((p) => p.id.startsWith('jp_') && !p.membersOnly && p.maxValue >= value)
      .sort((x, y) => x.fee - y.fee)[0] || null;
  return { isOver: true, maxValue: plan.maxValue, suggestedPlan };
}

/** 相場データを読み込めないときに使う、BOX名の入力候補 */
export const POPULAR_POKECA_BOXES = [
  'ポケモンカード151',
  'テラスタルフェスex',
  'バトルパートナーズ',
  '熱風のアリーナ',
  'ロケット団の栄光',
  'ブラックボルト',
  'ホワイトフレア',
  'クレイバースト',
  'VSTARユニバース',
  'イーブイヒーローズ',
  'シャイニートレジャーex',
  '超電ブレイカー',
  '楽園ドラゴーナ',
  'ロストアビス',
  '蒼空ストリーム',
  '25th ANNIVERSARY COLLECTION',
];

function clampNumber(value, min = 0, max = Number.POSITIVE_INFINITY) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

function clampYen(value) {
  return Math.round(clampNumber(value, 0, MAX_YEN));
}

/** 浮動小数の誤差（1000×2.9% が 28.999… になる等）を除いてから1円未満を切り捨てる */
function floorYen(value) {
  return Math.floor(Number(value.toPrecision(13)));
}

/** スニダンの手数料計算の基準額。20万円超は10万円、100万円超は100万円、500万円超は500万円単位に切り下げ */
function snkrdunkFeeBase(price) {
  if (price <= 200000) return price;
  const unit = price <= 1000000 ? 100000 : price <= 5000000 ? 1000000 : 5000000;
  return Math.floor(price / unit) * unit;
}

/** 販売手数料（1円未満切り捨て） */
export function calcPlatformFee(price, feeRate, feeModel = 'flat') {
  const base = feeModel === 'snkrdunk' ? snkrdunkFeeBase(price) : price;
  return floorYen(base * feeRate);
}

/** 振込手数料。振込額で変わるサービスは amount（振込申請する額）で判定 */
export function getWithdrawalFee(platform, amount = 0) {
  if (!platform) return 0;
  const tiers = platform.withdrawalTiers;
  if (!tiers) return platform.withdrawalFee;
  return tiers.reduce((fee, tier) => (amount >= tier.from ? tier.fee : fee), tiers[0].fee);
}

/**
 * 切り捨て手数料を考慮した正確な損益分岐出品価格を求める
 * P - fee(P) - fixedCosts >= targetNet を満たす最小の P
 */
export function solveBreakEvenSellingPrice(targetNet, feeRate, fixedCosts = 0, feeModel = 'flat') {
  const rate = clampNumber(feeRate, 0, 0.99);
  const required = targetNet + fixedCosts;
  if (required <= 0) return 0;

  let price = Math.ceil(required / (1 - rate));
  while (price > 0 && price - 1 - calcPlatformFee(price - 1, rate) >= required) {
    price -= 1;
  }
  while (price - calcPlatformFee(price, rate) < required) {
    price += 1;
  }
  if (feeModel !== 'snkrdunk' || price <= 200000) return price;

  // 階段状の手数料：区切りの低い方から順に、条件を満たす最小価格を探す
  let base = 200000;
  while (base < MAX_YEN * 20) {
    const unit = base < 1000000 ? 100000 : base < 5000000 ? 1000000 : 5000000;
    const lowest = base === 200000 ? 200001 : base;
    const candidate = Math.max(lowest, required + floorYen(base * rate));
    if (candidate < base + unit) return candidate;
    base += unit;
  }
  return price;
}

/** 1サービス分の手取り内訳 */
function calcPlatformNet(price, platform, feeRate, sellingCosts, includeWithdrawalFee) {
  const fee = calcPlatformFee(price, feeRate, platform?.feeModel);
  const balance = price - fee;
  const withdrawalFee = includeWithdrawalFee ? getWithdrawalFee(platform, balance) : 0;
  return { fee, withdrawalFee, net: balance - sellingCosts - withdrawalFee };
}

/** 買取の手取りに並ぶ最低出品価格 */
function solvePlatformBreakEven(targetNet, platform, feeRate, sellingCosts, includeWithdrawalFee) {
  const withdrawalFee = includeWithdrawalFee
    ? getWithdrawalFee(platform, targetNet + sellingCosts + getWithdrawalFee(platform, 0))
    : 0;
  return solveBreakEvenSellingPrice(
    targetNet,
    feeRate,
    sellingCosts + withdrawalFee,
    platform?.feeModel
  );
}

/**
 * ツール1: フリマ vs 買取店 手取り・損益分岐点・値下げ交渉シミュレーター計算
 */
export function calculateSellComparison(input) {
  const fleaPrice = clampYen(input.fleaPrice);
  const platformFeeRate = clampNumber(input.platformFeeRate, 0, 0.95);
  const shippingCost = clampYen(input.shippingCost);
  const packingCost = clampYen(input.packingCost);
  const includeWithdrawalFee = Boolean(input.includeWithdrawalFee);
  // platformId があればそのサービス固有の計算（段階手数料・振込額別手数料）を使う
  const platform = PLATFORM_PRESETS.find((p) => p.id === input.platformId) || {
    withdrawalFee: clampYen(input.withdrawalFee ?? 200),
  };
  const buybackPrice = clampYen(input.buybackPrice);
  const buybackCost = clampYen(input.buybackCost);
  const purchaseCost = clampYen(input.purchaseCost);
  const effortCost = clampYen(input.effortCost);

  // 片方の価格だけ入力されているときは勝敗ではなく「いくらなら得か」を答える
  let mode = 'compare';
  if (fleaPrice === 0 && buybackPrice === 0) mode = 'empty';
  else if (fleaPrice === 0) mode = 'need_flea';
  else if (buybackPrice === 0) mode = 'need_buyback';

  const sellingCosts = shippingCost + packingCost;
  const selected = calcPlatformNet(
    fleaPrice,
    platform,
    platformFeeRate,
    sellingCosts,
    includeWithdrawalFee
  );
  const platformFee = selected.fee;
  const withdrawalFee = selected.withdrawalFee;
  const fleaTotalCost = platformFee + sellingCosts + withdrawalFee;
  const fleaNet = selected.net;
  const buybackNet = buybackPrice - buybackCost;

  const rawDiff = fleaNet - buybackNet;
  const effectiveFleaNet = fleaNet - effortCost;
  const effectiveDiff = effectiveFleaNet - buybackNet;

  let winner = 'tie';
  if (effectiveDiff > 0) {
    winner = 'flea';
  } else if (effectiveDiff < 0) {
    winner = 'buyback';
  }

  const isCloseCall = Math.abs(rawDiff) <= 300 && buybackPrice > 0 && fleaPrice > 0;

  // 損益分岐点（逆算）
  const breakEvenFleaPriceRaw = solvePlatformBreakEven(
    buybackNet,
    platform,
    platformFeeRate,
    sellingCosts,
    includeWithdrawalFee
  );
  const breakEvenFleaPriceWithEffort = solvePlatformBreakEven(
    buybackNet + effortCost,
    platform,
    platformFeeRate,
    sellingCosts,
    includeWithdrawalFee
  );
  const breakEvenBuybackPrice = Math.max(0, fleaNet + buybackCost);
  // あと何円まで値下げしても買取店に負けないか（マイナスなら既に負けている）
  const maxDiscount = fleaPrice - breakEvenFleaPriceRaw;

  // 仕入れ原価がある場合の純利益・ROI
  const hasPurchaseCost = purchaseCost > 0;
  const fleaProfit = hasPurchaseCost ? fleaNet - purchaseCost : null;
  const buybackProfit = hasPurchaseCost ? buybackNet - purchaseCost : null;
  const fleaRoi = hasPurchaseCost ? (fleaProfit / purchaseCost) * 100 : null;
  const buybackRoi = hasPurchaseCost ? (buybackProfit / purchaseCost) * 100 : null;

  // 値下げ交渉シミュレーション（現在出品額から段階値下げしたとき買取店に勝てるか）
  const dropSteps = fleaPrice >= 20000
    ? [0, 500, 1000, 2000, 3000]
    : fleaPrice >= 5000
      ? [0, 300, 500, 1000, 1500]
      : [0, 100, 200, 300, 500];

  const priceDropTable = dropSteps
    .map((drop) => Math.max(0, fleaPrice - drop))
    .filter((p, idx, arr) => idx === 0 || (p > 0 && p !== arr[idx - 1]))
    .map((price) => {
      const drop = fleaPrice - price;
      const { fee, net } = calcPlatformNet(
        price,
        platform,
        platformFeeRate,
        sellingCosts,
        includeWithdrawalFee
      );
      const diffVsBuyback = net - buybackNet;
      return {
        drop,
        price,
        fee,
        net,
        diffVsBuyback,
        beatsBuyback: diffVsBuyback > 0,
      };
    });

  // 全6フリマ・買取店 横断比較リスト
  const platformComparisons = PLATFORM_PRESETS.map((p) => {
    const { fee, withdrawalFee: wFee, net } = calcPlatformNet(
      fleaPrice,
      p,
      p.feeRate,
      sellingCosts,
      includeWithdrawalFee
    );
    const diffVsBuyback = net - buybackNet;
    const breakEven = solvePlatformBreakEven(
      buybackNet,
      p,
      p.feeRate,
      sellingCosts,
      includeWithdrawalFee
    );
    return {
      id: p.id,
      name: p.name,
      feeRate: p.feeRate,
      fee,
      withdrawalFee: wFee,
      net,
      diffVsBuyback,
      breakEven,
      isBuyback: false,
      note: p.note,
    };
  });

  platformComparisons.push({
    id: 'buyback',
    name: '買取店（店頭・宅配）',
    feeRate: 0,
    fee: buybackCost,
    withdrawalFee: 0,
    net: buybackNet,
    diffVsBuyback: 0,
    breakEven: breakEvenBuybackPrice,
    isBuyback: true,
    note: '即日現金化・値下げ交渉/発送トラブルなし',
  });

  platformComparisons.sort((a, b) => b.net - a.net);

  return {
    fleaPrice,
    platformFeeRate,
    platformFee,
    shippingCost,
    packingCost,
    includeWithdrawalFee,
    withdrawalFee,
    fleaTotalCost,
    fleaNet,
    buybackPrice,
    buybackCost,
    buybackNet,
    effortCost,
    effectiveFleaNet,
    rawDiff,
    effectiveDiff,
    mode,
    winner,
    isCloseCall,
    maxDiscount,
    breakEvenFleaPriceRaw,
    breakEvenFleaPriceWithEffort,
    breakEvenBuybackPrice,
    hasPurchaseCost,
    purchaseCost,
    fleaProfit,
    buybackProfit,
    fleaRoi,
    buybackRoi,
    priceDropTable,
    platformComparisons,
  };
}

/**
 * ツール2: PSA鑑定 損益分岐点＆期待値シミュレーター
 */
export function calculatePsaSimulation(input) {
  const rawCardCost = clampYen(input.rawCardCost);
  const gradingFeePerCard = clampYen(input.gradingFeePerCard);
  const cardCount = Math.max(1, Math.round(clampNumber(input.cardCount, 1, 500)));
  const totalShippingCost = clampYen(input.totalShippingCost);
  const sellFeeRate = clampNumber(input.sellFeeRate, 0, 0.95);
  const sellShippingPerCard = clampYen(input.sellShippingPerCard);

  const pricePsa10 = clampYen(input.pricePsa10);
  const pricePsa9 = clampYen(input.pricePsa9);
  const pricePsa8OrLower = clampYen(input.pricePsa8OrLower);

  const probPsa10 = clampNumber(input.probPsa10, 0, 100);
  const remaining = Math.max(0, 100 - probPsa10);
  const rawProb9 = input.probPsa9 !== undefined ? clampNumber(input.probPsa9, 0, remaining) : Math.round(remaining * 0.85);
  const probPsa9 = Math.min(rawProb9, remaining);
  const probPsa8OrLower = Math.max(0, 100 - probPsa10 - probPsa9);

  const shippingPerCard = Math.round(totalShippingCost / cardCount);
  const totalCostPerCard = rawCardCost + gradingFeePerCard + shippingPerCard;

  const netFromSale = (price) => price - calcPlatformFee(price, sellFeeRate) - sellShippingPerCard;

  const net10 = netFromSale(pricePsa10);
  const net9 = netFromSale(pricePsa9);
  const net8 = netFromSale(pricePsa8OrLower);

  const profit10 = net10 - totalCostPerCard;
  const profit9 = net9 - totalCostPerCard;
  const profit8 = net8 - totalCostPerCard;

  const roi10 = totalCostPerCard > 0 ? (profit10 / totalCostPerCard) * 100 : 0;
  const roi9 = totalCostPerCard > 0 ? (profit9 / totalCostPerCard) * 100 : 0;
  const roi8 = totalCostPerCard > 0 ? (profit8 / totalCostPerCard) * 100 : 0;

  const p10 = probPsa10 / 100;
  const p9 = probPsa9 / 100;
  const p8 = probPsa8OrLower / 100;

  const expectedNetPerCard = Math.round(p10 * net10 + p9 * net9 + p8 * net8);
  const expectedProfitPerCard = Math.round(p10 * profit10 + p9 * profit9 + p8 * profit8);
  // 送料の按分を丸める前の値で合計し、枚数が多いときの誤差をなくす
  const totalInvestment = (rawCardCost + gradingFeePerCard) * cardCount + totalShippingCost;
  const expectedTotalProfit = Math.round((p10 * net10 + p9 * net9 + p8 * net8) * cardCount) - totalInvestment;
  const expectedRoi = totalCostPerCard > 0 ? (expectedProfitPerCard / totalCostPerCard) * 100 : 0;

  // 素体価格が未入力（0円）のときは「送料だけ払って売る」計算にしない
  const rawSaleNet = Math.max(0, netFromSale(rawCardCost));
  const advantageOverRawSale = expectedNetPerCard - gradingFeePerCard - shippingPerCard - rawSaleNet;

  const breakEvenPsa10Price = solveBreakEvenSellingPrice(
    totalCostPerCard,
    sellFeeRate,
    sellShippingPerCard
  );

  const non10Share9 = remaining > 0 ? probPsa9 / remaining : 0.85;
  const non10Share8 = remaining > 0 ? probPsa8OrLower / remaining : 0.15;
  const non10ExpectedProfit = non10Share9 * profit9 + non10Share8 * profit8;

  let requiredPsa10Rate = null;
  if (non10ExpectedProfit >= 0) {
    requiredPsa10Rate = 0;
  } else if (profit10 > 0) {
    const ratio = -non10ExpectedProfit / (profit10 - non10ExpectedProfit);
    requiredPsa10Rate = Math.min(100, Math.max(0, ratio * 100));
  }

  const sensitivityRates = [40, 50, 60, 70, 80, 90];
  const sensitivityTable = sensitivityRates.map((rate) => {
    const r10 = rate / 100;
    const rNon10 = 1 - r10;
    const ev = Math.round(r10 * profit10 + rNon10 * non10ExpectedProfit);
    const totalEv =
      Math.round((r10 * net10 + rNon10 * (non10Share9 * net9 + non10Share8 * net8)) * cardCount) - totalInvestment;
    const roi = totalCostPerCard > 0 ? (ev / totalCostPerCard) * 100 : 0;
    return {
      psa10Rate: rate,
      expectedProfitPerCard: ev,
      expectedTotalProfit: totalEv,
      roi,
    };
  });

  // 利益率5%未満は、返却までの数か月の値動きで赤字に変わりやすいため注意扱いにする
  let verdict = 'submit';
  if (expectedProfitPerCard <= 0) verdict = 'skip';
  else if (expectedRoi < 5) verdict = 'caution';

  return {
    rawCardCost,
    gradingFeePerCard,
    cardCount,
    totalShippingCost,
    shippingPerCard,
    totalCostPerCard,
    totalInvestment,
    sellFeeRate,
    sellShippingPerCard,
    probPsa10,
    probPsa9,
    probPsa8OrLower,
    grades: {
      psa10: { price: pricePsa10, net: net10, profit: profit10, roi: roi10 },
      psa9: { price: pricePsa9, net: net9, profit: profit9, roi: roi9 },
      psa8: { price: pricePsa8OrLower, net: net8, profit: profit8, roi: roi8 },
    },
    expectedNetPerCard,
    expectedProfitPerCard,
    expectedTotalProfit,
    expectedRoi,
    advantageOverRawSale,
    breakEvenPsa10Price,
    requiredPsa10Rate,
    sensitivityTable,
    verdict,
  };
}

/**
 * 超幾何分布 P(X = 0): 総数N個中、当たりK個のくじを非復元でn回引いたときに1回も当たらない確率
 */
export function hypergeometricZeroProbability(totalN, successK, drawsN) {
  const N = Math.floor(totalN);
  const K = Math.floor(successK);
  const n = Math.floor(drawsN);

  if (N <= 0 || n <= 0 || K <= 0) return 1;
  if (K >= N) return 0;
  if (n > N - K) return 0;

  let prob = 1;
  for (let i = 0; i < n; i += 1) {
    prob *= (N - K - i) / (N - i);
  }
  return Math.max(0, Math.min(1, prob));
}

export const ORIPA_PRESETS = {
  mild: {
    label: '王道マイルド（1口1,000円 / 100口）',
    unitPrice: 1000,
    totalPacks: 100,
    drawCount: 5,
    missValue: 300,
    cashoutRate: 0.80,
    prizes: [
      { name: 'S賞（トップ当たり）', value: 25000, count: 1 },
      { name: 'A賞（大当たり）', value: 8000, count: 3 },
      { name: 'B賞（小当たり・アド）', value: 2000, count: 12 },
    ],
  },
  nibuichi: {
    label: 'ニブイチ系（1口3,000円 / 200口）',
    unitPrice: 3000,
    totalPacks: 200,
    drawCount: 3,
    missValue: 500,
    cashoutRate: 0.80,
    prizes: [
      { name: 'S賞（超高額PSA10）', value: 60000, count: 2 },
      { name: 'A賞（BOX / 人気SAR）', value: 12000, count: 8 },
      { name: 'ニブイチ還元枠', value: 3500, count: 90 },
    ],
  },
  highrisk: {
    label: '高額ハイリスク（1口10,000円 / 50口）',
    unitPrice: 10000,
    totalPacks: 50,
    drawCount: 2,
    missValue: 2000,
    cashoutRate: 0.78,
    prizes: [
      { name: 'S賞（超目玉カード）', value: 180000, count: 1 },
      { name: 'A賞（高額枠）', value: 45000, count: 3 },
      { name: 'B賞（アド確定枠）', value: 15000, count: 6 },
    ],
  },
};

/**
 * ツール3: オリパ 還元率・期待値・爆死確率シミュレーター
 */
export function calculateOripaSimulation(input) {
  const unitPrice = clampYen(input.unitPrice);
  const totalPacks = Math.round(clampNumber(input.totalPacks, 0, 1000000));
  if (unitPrice < 1 || totalPacks < 1) {
    return {
      isValid: false,
      errorTitle: unitPrice < 1 ? '1口価格を入力してください' : '総口数を入力してください',
      error: '1口価格と総口数は、どちらも1以上の数字が必要です。',
      unitPrice,
      totalPacks,
      drawCount: 0,
      totalPrizeCount: 0,
      missCount: 0,
    };
  }
  const requestedDraws = Math.max(1, Math.round(clampNumber(input.drawCount, 1)));
  const drawCount = Math.min(totalPacks, requestedDraws);
  const missValue = clampYen(input.missValue);
  const cashoutRate = clampNumber(input.cashoutRate ?? 1, 0.1, 1.0);

  const sanitizedPrizes = (Array.isArray(input.prizes) ? input.prizes : []).map((p, idx) => ({
    name: String(p.name || `当たり枠 ${idx + 1}`).trim(),
    value: clampYen(p.value),
    count: Math.round(clampNumber(p.count, 0, 1000000)),
  }));

  const totalPrizeCount = sanitizedPrizes.reduce((acc, p) => acc + p.count, 0);
  const missCount = totalPacks - totalPrizeCount;
  const isValid = missCount >= 0;

  if (!isValid) {
    return {
      isValid: false,
      errorTitle: '当たり本数が総口数を超えています',
      error: `当たり本数の合計（${totalPrizeCount.toLocaleString('ja-JP')}口）を、総口数（${totalPacks.toLocaleString('ja-JP')}口）以下に減らしてください。`,
      unitPrice,
      totalPacks,
      drawCount,
      totalPrizeCount,
      missCount,
    };
  }

  const prizeTotalValue = sanitizedPrizes.reduce((acc, p) => acc + p.value * p.count, 0);
  const totalPoolValue = prizeTotalValue + missValue * missCount;
  const totalCostPool = unitPrice * totalPacks;

  const evPerPack = totalPoolValue / totalPacks;
  const returnRate = (evPerPack / unitPrice) * 100;
  const expectedProfitPerPack = evPerPack - unitPrice;

  const cashoutEvPerPack = evPerPack * cashoutRate;
  const cashoutReturnRate = returnRate * cashoutRate;
  const cashoutExpectedProfitPerPack = cashoutEvPerPack - unitPrice;

  const adPrizeCount = sanitizedPrizes
    .filter((p) => p.value >= unitPrice)
    .reduce((acc, p) => acc + p.count, 0) + (missValue >= unitPrice ? missCount : 0);

  const cashoutAdCount = sanitizedPrizes
    .filter((p) => p.value * cashoutRate >= unitPrice)
    .reduce((acc, p) => acc + p.count, 0) + (missValue * cashoutRate >= unitPrice ? missCount : 0);

  const activePrizes = sanitizedPrizes.filter((p) => p.count > 0);
  const maxPrizeValue = activePrizes.length > 0 ? Math.max(...activePrizes.map((p) => p.value)) : 0;
  const topPrizeCount = activePrizes
    .filter((p) => p.value === maxPrizeValue && maxPrizeValue > missValue)
    .reduce((acc, p) => acc + p.count, 0);

  const probAtLeastOneAd = (1 - hypergeometricZeroProbability(totalPacks, adPrizeCount, drawCount)) * 100;
  const probAtLeastOneCashoutAd = (1 - hypergeometricZeroProbability(totalPacks, cashoutAdCount, drawCount)) * 100;
  const probAllMiss = hypergeometricZeroProbability(totalPacks, totalPrizeCount, drawCount) * 100;
  const probTopPrize = (1 - hypergeometricZeroProbability(totalPacks, topPrizeCount, drawCount)) * 100;

  const candidateDraws = Array.from(
    new Set([1, 3, 5, 10, 20, drawCount].filter((n) => n >= 1 && n <= totalPacks))
  ).sort((a, b) => a - b);

  const drawTable = candidateDraws.map((n) => ({
    draws: n,
    totalSpend: n * unitPrice,
    expectedReturn: Math.round(n * evPerPack),
    expectedCashout: Math.round(n * cashoutEvPerPack),
    probAtLeastOneAd: (1 - hypergeometricZeroProbability(totalPacks, adPrizeCount, n)) * 100,
    probAllMiss: hypergeometricZeroProbability(totalPacks, totalPrizeCount, n) * 100,
    probTopPrize: (1 - hypergeometricZeroProbability(totalPacks, topPrizeCount, n)) * 100,
    isCurrent: n === drawCount,
  }));

  let grade = 'C';
  let gradeLabel = '低めの還元率';
  if (returnRate >= 98) {
    grade = 'S';
    gradeLabel = 'かなり高い還元率';
  } else if (returnRate >= 85) {
    grade = 'A';
    gradeLabel = '高めの還元率';
  } else if (returnRate >= 70) {
    grade = 'B';
    gradeLabel = '中くらいの還元率';
  }

  return {
    isValid: true,
    unitPrice,
    totalPacks,
    drawCount,
    isDrawCountClamped: requestedDraws > totalPacks,
    totalSpend: unitPrice * drawCount,
    missValue,
    missCount,
    cashoutRate,
    prizes: sanitizedPrizes,
    totalPrizeCount,
    totalPoolValue,
    totalCostPool,
    evPerPack,
    returnRate,
    expectedProfitPerPack,
    expectedTotalProfit: Math.round(expectedProfitPerPack * drawCount),
    cashoutEvPerPack,
    cashoutReturnRate,
    cashoutExpectedProfitPerPack,
    cashoutExpectedTotalProfit: Math.round(cashoutExpectedProfitPerPack * drawCount),
    adPrizeCount,
    adRatePerPack: (adPrizeCount / totalPacks) * 100,
    topPrizeCount,
    maxPrizeValue,
    probAtLeastOneAd,
    probAtLeastOneCashoutAd,
    probAllMiss,
    probTopPrize,
    drawTable,
    grade,
    gradeLabel,
  };
}

/**
 * オリパ運試しガチャ（非復元サンプリング）
 */
export function simulateOripaDraws(simResult, count, rng = Math.random) {
  if (!simResult.isValid) return [];
  const draws = Math.min(count, simResult.totalPacks);

  const buckets = [
    ...simResult.prizes
      .filter((p) => p.count > 0)
      .map((p) => ({ name: p.name, value: p.value, remaining: p.count, isMiss: false })),
  ];
  if (simResult.missCount > 0) {
    buckets.push({
      name: 'ハズレ（最低保証）',
      value: simResult.missValue,
      remaining: simResult.missCount,
      isMiss: true,
    });
  }

  let remainingTotal = simResult.totalPacks;
  const results = [];

  for (let i = 0; i < draws; i += 1) {
    let pick = Math.floor(rng() * remainingTotal);
    let chosen = buckets[buckets.length - 1];
    for (const bucket of buckets) {
      if (bucket.remaining <= 0) continue;
      if (pick < bucket.remaining) {
        chosen = bucket;
        break;
      }
      pick -= bucket.remaining;
    }
    chosen.remaining -= 1;
    remainingTotal -= 1;
    results.push({
      drawNumber: i + 1,
      name: chosen.name,
      value: chosen.value,
      isMiss: chosen.isMiss,
      isAd: chosen.value >= simResult.unitPrice,
      isTop: !chosen.isMiss && chosen.value === simResult.maxPrizeValue,
      net: chosen.value - simResult.unitPrice,
    });
  }

  return results;
}

export const PORTFOLIO_CATEGORIES = {
  box: { label: '未開封BOX', defaultShipping: 520 },
  psa: { label: 'PSA鑑定品', defaultShipping: 210 },
  single: { label: 'シングルカード', defaultShipping: 180 },
  other: { label: 'その他グッズ', defaultShipping: 520 },
};

/** 「現在相場」に入れた金額の種類。買取価格はそのまま手取り、フリマ価格は手数料と送料を引いて手取りにする */
export const PRICE_BASIS_LABELS = { buyback: '買取', flea: 'フリマ' };

/**
 * ツール4: ポートフォリオ資産・含み損益・手取り換算計算
 */
export function calculatePortfolioSummary(items) {
  const safeItems = Array.isArray(items) ? items : [];
  let totalCost = 0;
  let totalMarketValue = 0;
  let totalEstimatedNet = 0;
  let totalQuantity = 0;

  const categoryTotals = {};
  for (const key of Object.keys(PORTFOLIO_CATEGORIES)) {
    categoryTotals[key] = { key, label: PORTFOLIO_CATEGORIES[key].label, marketValue: 0, cost: 0, count: 0 };
  }

  const enrichedItems = safeItems.map((item) => {
    const qty = Math.max(1, Math.round(clampNumber(item.quantity, 1, 9999)));
    const buyPrice = clampYen(item.buyPrice);
    const currentPrice = clampYen(item.currentPrice);
    const category = PORTFOLIO_CATEGORIES[item.category] ? item.category : 'box';

    const costBasis = qty * buyPrice;
    const marketValue = qty * currentPrice;
    const pnl = marketValue - costBasis;
    const roi = costBasis > 0 ? (pnl / costBasis) * 100 : 0;

    const priceBasis = item.priceBasis === 'buyback' ? 'buyback' : 'flea';
    const shippingPerUnit = PORTFOLIO_CATEGORIES[category].defaultShipping;
    // フリマ価格は1点ずつ売る前提で、手数料の切り捨ても1点ごとに計算する
    const estimatedNet =
      priceBasis === 'buyback'
        ? marketValue
        : Math.max(0, currentPrice - calcPlatformFee(currentPrice, 0.1) - shippingPerUnit) * qty;

    totalCost += costBasis;
    totalMarketValue += marketValue;
    totalEstimatedNet += estimatedNet;
    totalQuantity += qty;

    categoryTotals[category].marketValue += marketValue;
    categoryTotals[category].cost += costBasis;
    categoryTotals[category].count += qty;

    return {
      ...item,
      category,
      quantity: qty,
      buyPrice,
      currentPrice,
      costBasis,
      marketValue,
      pnl,
      roi,
      priceBasis,
      estimatedNet,
    };
  });

  const totalPnl = totalMarketValue - totalCost;
  const totalRoi = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;
  const netPnl = totalEstimatedNet - totalCost;

  const categoryBreakdown = Object.values(categoryTotals)
    .filter((c) => c.count > 0)
    .map((c) => ({
      ...c,
      share: totalMarketValue > 0 ? (c.marketValue / totalMarketValue) * 100 : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  return {
    items: enrichedItems,
    itemCount: enrichedItems.length,
    totalQuantity,
    totalCost,
    totalMarketValue,
    totalPnl,
    totalRoi,
    totalEstimatedNet,
    netPnl,
    categoryBreakdown,
  };
}

const CSV_FORMULA_START = /^[=+\-@\t\r]/;

/**
 * ポートフォリオCSV出力（Excel文字化け対策UTF-8 BOM対応用データ生成）
 */
export function portfolioToCsv(items) {
  const headers = ['商品名', 'カテゴリ', '状態', '数量', '購入単価', '現在相場', 'メモ', '相場の基準'];
  const escapeCell = (val) => {
    let str = String(val ?? '');
    // 「=」「@」等で始まる文字列をExcelが数式として実行しないよう、先頭に ' を付ける
    if (typeof val === 'string' && CSV_FORMULA_START.test(str)) str = `'${str}`;
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const rows = (items || []).map((item) => [
    item.name || '',
    PORTFOLIO_CATEGORIES[item.category]?.label || PORTFOLIO_CATEGORIES.box.label,
    item.condition || 'シュリンク有',
    Number(item.quantity ?? 1),
    Number(item.buyPrice ?? 0),
    Number(item.currentPrice ?? 0),
    item.note || '',
    PRICE_BASIS_LABELS[item.priceBasis] || PRICE_BASIS_LABELS.flea,
  ].map(escapeCell).join(','));

  return [headers.join(','), ...rows].join('\r\n');
}

/**
 * CSVファイルの文字コードを判定して文字列にする（UTF-8 / UTF-16 / Excel保存のShift_JIS）
 */
export function decodeCsvBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** 「¥5,800」「５８００円」「2箱」のような表記を数値にする。読めなければ null */
export function parseLooseNumber(value) {
  const text = String(value ?? '')
    .normalize('NFKC')
    .replace(/[¥\\円箱点個枚,\s]/g, '');
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function splitCsvRows(text) {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = !firstLine.includes(',') && firstLine.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
    cell = '';
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      endRow();
    } else {
      cell += ch;
    }
  }
  endRow();
  return rows;
}

// 自サイトの保有リストCSVと、相場ページの保有BOX CSVの両方の見出しに対応
const CSV_COLUMN_ALIASES = {
  name: ['商品名', 'BOX名', 'カード名', '名前'],
  category: ['カテゴリ'],
  condition: ['状態'],
  quantity: ['数量', '保有箱数', '個数', '枚数'],
  buyPrice: ['購入単価', '取得単価', '定価(単価)', '仕入れ値'],
  currentPrice: ['現在相場', '参考高値(単価)', '相場'],
  note: ['メモ', '備考'],
  priceBasis: ['相場の基準'],
};
const CSV_DEFAULT_ORDER = ['name', 'category', 'condition', 'quantity', 'buyPrice', 'currentPrice', 'note'];

const CATEGORY_ALIASES = {
  box: 'box',
  未開封BOX: 'box',
  psa: 'psa',
  PSA鑑定品: 'psa',
  single: 'single',
  シングルカード: 'single',
  シングル: 'single',
  other: 'other',
  その他グッズ: 'other',
  その他: 'other',
};

/**
 * ポートフォリオCSV読み込み（引用符・カンマ入り値・列の並び替え・見出しなしに対応）
 */
export function parsePortfolioCsv(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const rows = splitCsvRows(cleaned);
  if (rows.length === 0) return [];

  const header = rows[0].map((c) => c.normalize('NFKC').trim());
  const columns = {};
  for (const [key, aliases] of Object.entries(CSV_COLUMN_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) columns[key] = idx;
  }
  const hasHeader = columns.name !== undefined;
  if (!hasHeader) {
    // 見出しがなく、数量・価格の列も数字でないファイルは別物とみなして取り込まない
    const looksLikeItem = (cols) => cols.length >= 6 && [3, 4, 5].every((i) => parseLooseNumber(cols[i]) !== null);
    if (!rows.some(looksLikeItem)) return [];
    CSV_DEFAULT_ORDER.forEach((key, idx) => {
      columns[key] = idx;
    });
  }

  // 相場ページのCSV（参考高値）は買取価格
  const isBuybackPriceColumn = header[columns.currentPrice] === '参考高値(単価)';

  return (hasHeader ? rows.slice(1) : rows).map((cols, idx) => {
    const text = (key) => {
      const raw = String(cols[columns[key]] ?? '').trim();
      return raw.startsWith("'") && CSV_FORMULA_START.test(raw.slice(1)) ? raw.slice(1) : raw;
    };
    const number = (key) => parseLooseNumber(cols[columns[key]]) ?? 0;
    return {
      id: `imp_${Date.now()}_${idx}`,
      name: text('name') || `アイテム ${idx + 1}`,
      category: CATEGORY_ALIASES[text('category').normalize('NFKC')] || 'box',
      condition: text('condition') || 'シュリンク有',
      quantity: Math.max(1, Math.round(clampNumber(number('quantity'), 1, 9999))),
      buyPrice: clampYen(number('buyPrice')),
      currentPrice: clampYen(number('currentPrice')),
      note: text('note'),
      priceBasis: isBuybackPriceColumn || text('priceBasis').startsWith('買取') ? 'buyback' : 'flea',
    };
  });
}

/** 保有リストへ追加する。内容がまったく同じ行は二重登録になるため除く */
export function mergePortfolioItems(current, incoming) {
  const keyOf = (i) =>
    [i.name, i.category, i.condition, i.quantity, i.buyPrice, i.currentPrice, i.note || '', i.priceBasis || 'flea'].join('\u0000');
  const seen = new Set(current.map(keyOf));
  const added = incoming.filter((item) => !seen.has(keyOf(item)));
  return { items: [...added, ...current], added: added.length, skipped: incoming.length - added.length };
}
