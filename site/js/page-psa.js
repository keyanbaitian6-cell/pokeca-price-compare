/**
 * ツール2 V2: PSA鑑定 損益分岐点＆期待値シミュレーター（2026年12月2日改定の料金に対応）
 */
import { PSA_PLAN_PRESETS, calculatePsaSimulation, checkPsaPlanLimit } from './calculators.js';
import {
  initCommonChrome,
  bindStickyMobileBar,
  formatYen,
  formatPercent,
  escapeHtml,
  renderContextualRecommendation,
  buildPageUrl,
  buildXShareUrl,
  copyTextWithToast,
  saveJsonState,
  loadJsonState,
} from './common.js';

initCommonChrome('psa');

const STORAGE_KEY = 'tcg_profit_lab_psa_v2';

const el = {
  planSelect: document.getElementById('psaPlanSelect'),
  rawCardCost: document.getElementById('rawCardCost'),
  pricePsa10: document.getElementById('pricePsa10'),
  settingsSummary: document.getElementById('psaSettingsSummary'),
  planAlert: document.getElementById('psaPlanAlert'),
  planEtaNote: document.getElementById('psaPlanEtaNote'),
  gradingFee: document.getElementById('gradingFee'),
  cardCount: document.getElementById('cardCount'),
  totalShippingCost: document.getElementById('totalShippingCost'),
  sellFeeRate: document.getElementById('psaSellFeeRate'),
  sellShipping: document.getElementById('psaSellShipping'),
  pricePsa9: document.getElementById('pricePsa9'),
  pricePsa8: document.getElementById('pricePsa8'),
  probPsa10: document.getElementById('probPsa10'),
  probPsa10Label: document.getElementById('probPsa10Label'),
  probBreakdownLabel: document.getElementById('probBreakdownLabel'),

  verdictBox: document.getElementById('psaVerdictBox'),
  verdictKicker: document.getElementById('psaVerdictKicker'),
  verdictBadge: document.getElementById('psaVerdictBadge'),
  verdictHeadline: document.getElementById('psaVerdictHeadline'),
  verdictSub: document.getElementById('psaVerdictSub'),

  totalCostPerCard: document.getElementById('psaTotalCost'),
  totalCostMeta: document.getElementById('psaTotalCostMeta'),
  breakEven10: document.getElementById('psaBreakEven10'),
  requiredRate: document.getElementById('psaRequiredRate'),
  expectedTotalProfit: document.getElementById('psaExpectedTotalProfit'),

  grade10Profit: document.getElementById('grade10Profit'),
  grade10Meta: document.getElementById('grade10Meta'),
  grade9Profit: document.getElementById('grade9Profit'),
  grade9Meta: document.getElementById('grade9Meta'),
  grade8Profit: document.getElementById('grade8Profit'),
  grade8Meta: document.getElementById('grade8Meta'),

  sensitivityBody: document.getElementById('psaSensitivityBody'),
  recContainer: document.getElementById('psaRecBox'),
  shareBtn: document.getElementById('psaShareBtn'),
  copyBtn: document.getElementById('psaCopyBtn'),
  copyToast: document.getElementById('psaCopyToast'),

  stickyBar: document.getElementById('psaStickyBar'),
  stickyTitle: document.getElementById('psaStickyTitle'),
  stickySub: document.getElementById('psaStickySub'),
};

el.planSelect.innerHTML = PSA_PLAN_PRESETS.map(
  (p) => `<option value="${p.id}">${escapeHtml(p.label)}</option>`
).join('');

// 初期表示の「例の金額」を見せているあいだは true
let isExample = true;
let lastShareText = '';
let lastShareUrl = '';

const getPlan = () => PSA_PLAN_PRESETS.find((p) => p.id === el.planSelect.value);

function setPlan(planId, customFee) {
  const plan = PSA_PLAN_PRESETS.find((p) => p.id === planId) || PSA_PLAN_PRESETS[0];
  el.planSelect.value = plan.id;
  // 選択肢にあるプランは、保存時の金額ではなく常に最新の料金を使う
  el.gradingFee.value = String(plan.fee ?? customFee ?? el.gradingFee.value);
}

/** 保存データとシェアURLの両方から、分かる項目だけを画面に戻す */
function applyInputs(values) {
  const fields = {
    rawCardCost: el.rawCardCost,
    pricePsa10: el.pricePsa10,
    cardCount: el.cardCount,
    totalShippingCost: el.totalShippingCost,
    sellFeeRate: el.sellFeeRate,
    sellShipping: el.sellShipping,
    pricePsa9: el.pricePsa9,
    pricePsa8: el.pricePsa8,
    probPsa10: el.probPsa10,
  };
  for (const [key, input] of Object.entries(fields)) {
    const n = Number(values[key]);
    if (values[key] === null || values[key] === undefined || values[key] === '' || !Number.isFinite(n)) continue;
    const isMainPrice = input === el.rawCardCost || input === el.pricePsa10;
    input.value = isMainPrice && n === 0 ? '' : String(Math.max(0, n));
  }
  setPlan(values.planId, values.gradingFee);
}

function restoreInitialState() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('raw') || params.has('p10')) {
    applyInputs({
      rawCardCost: params.get('raw'),
      pricePsa10: params.get('p10') ?? 0,
      pricePsa9: params.get('p9'),
      pricePsa8: params.get('p8'),
      planId: params.get('plan'),
      gradingFee: params.get('fee'),
      cardCount: params.get('n'),
      totalShippingCost: params.get('ship'),
      sellFeeRate: params.get('rate'),
      sellShipping: params.get('sship'),
      probPsa10: params.get('prob'),
    });
    isExample = false;
    window.history.replaceState(null, '', window.location.pathname);
    return;
  }
  const saved = loadJsonState(STORAGE_KEY);
  if (saved && typeof saved === 'object') {
    applyInputs(saved);
    isExample = Boolean(saved.isExample);
    return;
  }
  setPlan('jp_value');
}

/** 申告価格の上限超えや提出条件を、選んだプランのすぐ下で知らせる */
function renderPlanAlert(plan, pricePsa10, cardCount) {
  if (!el.planAlert) return;
  const limit = checkPsaPlanLimit(plan?.id, pricePsa10);
  let html = '';
  if (limit.isOver) {
    html = `${escapeHtml(plan.name)}で申告できるのは${formatYen(limit.maxValue)}までです。PSA10の売却予想が${formatYen(pricePsa10)}なので、`;
    html += limit.suggestedPlan
      ? `${escapeHtml(limit.suggestedPlan.name)}以上のプランが必要です。
         <button type="button" class="btn btn-secondary btn-sm" data-switch-plan="${limit.suggestedPlan.id}">${escapeHtml(limit.suggestedPlan.name)}（${formatYen(limit.suggestedPlan.fee)}）で計算</button>`
      : 'PSA公式サイトで上位プランの料金を確認し、詳細設定の「鑑定料/枚」に直接入力してください。';
  } else if (plan?.minCards && cardCount < plan.minCards) {
    html = `${escapeHtml(plan.name)}は、1回に${plan.minCards}枚以上の提出と有料会員（PSA Collectors Club）への加入が条件です。年会費は計算に含めていません。`;
  }
  if (el.planAlert.innerHTML !== html) el.planAlert.innerHTML = html;
  el.planAlert.hidden = !html;
}

function update() {
  const plan = getPlan();
  if (el.planEtaNote) {
    el.planEtaNote.textContent = plan && plan.eta !== '—' ? `納期の目安：${plan.eta}` : '';
  }

  const res = calculatePsaSimulation({
    rawCardCost: el.rawCardCost.value,
    gradingFeePerCard: el.gradingFee.value,
    cardCount: el.cardCount.value,
    totalShippingCost: el.totalShippingCost.value,
    sellFeeRate: (Number(el.sellFeeRate.value) || 0) / 100,
    sellShippingPerCard: el.sellShipping.value,
    pricePsa10: el.pricePsa10.value,
    pricePsa9: el.pricePsa9.value,
    pricePsa8OrLower: el.pricePsa8.value,
    probPsa10: el.probPsa10.value,
  });
  const pricePsa10 = res.grades.psa10.price;
  const hasPsa10Price = pricePsa10 > 0;
  renderPlanAlert(plan, pricePsa10, res.cardCount);

  if (el.settingsSummary) {
    el.settingsSummary.textContent = `${res.cardCount}枚提出・送料${formatYen(res.shippingPerCard)}/枚・PSA10率${res.probPsa10}%・売却手数料${Number(el.sellFeeRate.value) || 0}%`;
  }

  el.probPsa10Label.textContent = `${res.probPsa10}%`;
  el.probBreakdownLabel.textContent = `内訳：PSA10 ${res.probPsa10}% ／ PSA9 ${res.probPsa9}% ／ PSA8以下 ${res.probPsa8OrLower}%`;

  const signedExpected = formatYen(res.expectedProfitPerCard, { signed: true });
  el.verdictBox.className = 'verdict-card';
  if (!hasPsa10Price) {
    el.verdictBox.classList.add('is-gold');
    el.verdictKicker.textContent = '損益の分かれ目';
    el.verdictHeadline.textContent = `PSA10が ${formatYen(res.breakEvenPsa10Price)} 以上で売れれば黒字`;
    el.verdictSub.textContent = 'PSA10の売却予想を入れると、取得率を踏まえた期待損益まで判定します。';
  } else if (res.verdict === 'submit') {
    el.verdictBox.classList.add('is-positive');
    el.verdictKicker.textContent = '鑑定に出す価値あり';
    el.verdictHeadline.textContent = `1枚あたりの期待利益 ${signedExpected}`;
    el.verdictSub.textContent = `素体のまま売るより1枚あたり${formatYen(res.advantageOverRawSale)}多く残る見込みです。${res.cardCount}枚の合計では${formatYen(res.expectedTotalProfit, { signed: true })}。`;
  } else if (res.verdict === 'caution') {
    el.verdictBox.classList.add('is-gold');
    el.verdictKicker.textContent = '利益は薄め';
    el.verdictHeadline.textContent = `1枚あたりの期待利益 ${signedExpected}`;
    el.verdictSub.textContent = `利益率は${formatPercent(res.expectedRoi)}です。返却までの数か月で相場が少し下がるだけで赤字になるため、状態の良い1枚に絞るのが安全です。`;
  } else {
    el.verdictBox.classList.add('is-negative');
    el.verdictKicker.textContent = '鑑定に出すと赤字の見込み';
    el.verdictHeadline.textContent = `1枚あたりの期待損益 ${signedExpected}`;
    const reason =
      res.requiredPsa10Rate === null
        ? `PSA10を取っても赤字です。黒字にするにはPSA10が${formatYen(res.breakEvenPsa10Price)}以上で売れる必要があります。`
        : `黒字にするにはPSA10率${formatPercent(res.requiredPsa10Rate)}以上が必要です。`;
    el.verdictSub.textContent =
      res.advantageOverRawSale > 0
        ? `${reason}手元のカードを手放すだけなら、素体で売るより${formatYen(res.advantageOverRawSale)}多く残ります。`
        : `${reason}素体のまま売る方が${formatYen(Math.abs(res.advantageOverRawSale))}多く残ります。`;
  }
  if (el.verdictBadge) el.verdictBadge.hidden = !isExample;

  const requiredRateText =
    res.requiredPsa10Rate === null
      ? '黒字にならない'
      : res.requiredPsa10Rate === 0
        ? '0%でも黒字'
        : `${formatPercent(res.requiredPsa10Rate)}以上`;
  if (el.stickyTitle) {
    el.stickyTitle.textContent = hasPsa10Price
      ? `PSA期待損益 ${signedExpected}/枚`
      : `PSA10が${formatYen(res.breakEvenPsa10Price)}以上で黒字`;
  }
  if (el.stickySub) {
    el.stickySub.textContent = hasPsa10Price
      ? `PSA10の損益分岐 ${formatYen(res.breakEvenPsa10Price)} ／ 必要なPSA10率 ${requiredRateText}`
      : 'PSA10の売却予想を入れてください';
  }

  el.totalCostPerCard.textContent = formatYen(res.totalCostPerCard);
  el.totalCostMeta.textContent = `素体${formatYen(res.rawCardCost)}＋鑑定${formatYen(res.gradingFeePerCard)}＋送料${formatYen(res.shippingPerCard)}`;

  el.breakEven10.textContent = formatYen(res.breakEvenPsa10Price);
  el.requiredRate.textContent = hasPsa10Price ? requiredRateText : '—';

  el.expectedTotalProfit.textContent = hasPsa10Price ? formatYen(res.expectedTotalProfit, { signed: true }) : '—';
  el.expectedTotalProfit.className = `kpi-value num ${!hasPsa10Price ? '' : res.expectedTotalProfit >= 0 ? 'is-positive' : 'is-negative'}`;

  const applyGrade = (valEl, metaEl, g) => {
    if (g.price === 0) {
      valEl.textContent = '—';
      valEl.className = 'kpi-value num';
      metaEl.textContent = '売却予想が未入力';
      return;
    }
    valEl.textContent = formatYen(g.profit, { signed: true });
    valEl.className = `kpi-value num ${g.profit > 0 ? 'is-positive' : g.profit < 0 ? 'is-negative' : ''}`;
    metaEl.textContent = `手取り ${formatYen(g.net)}`;
  };
  applyGrade(el.grade10Profit, el.grade10Meta, res.grades.psa10);
  applyGrade(el.grade9Profit, el.grade9Meta, res.grades.psa9);
  applyGrade(el.grade8Profit, el.grade8Meta, res.grades.psa8);

  el.sensitivityBody.closest('.section-block').hidden = !hasPsa10Price;
  el.sensitivityBody.innerHTML = res.sensitivityTable
    .map((row) => {
      const isCurrent = row.psa10Rate === res.probPsa10;
      const cls = row.expectedProfitPerCard >= 0 ? 'is-positive' : 'is-negative';
      return `
        <tr class="${isCurrent ? 'is-current' : ''}">
          <td><strong>${row.psa10Rate}%</strong> ${isCurrent ? '<span class="badge badge-gold">現在</span>' : ''}</td>
          <td class="num-cell"><strong class="${cls}">${formatYen(row.expectedProfitPerCard, { signed: true })}</strong></td>
          <td class="num-cell">${formatYen(row.expectedTotalProfit, { signed: true })}</td>
          <td class="num-cell col-optional">${formatPercent(row.roi, { signed: true })}</td>
        </tr>
      `;
    })
    .join('');

  const rawSaleLink = {
    href: `./sell-compare.html?type=single&flea=${res.rawCardCost}`,
    label: '素体のまま売る場合の手取り',
  };
  if (hasPsa10Price && res.verdict === 'skip') {
    renderContextualRecommendation(el.recContainer, {
      category: 'buyback',
      title: '鑑定に出さず、そのまま売る場合',
      lead: `この条件では、鑑定に出すと1枚あたり${formatYen(Math.abs(res.expectedProfitPerCard))}の赤字になる見込みです。`,
      fallbackTip: `鑑定料と送料で1枚あたり${formatYen(res.gradingFeePerCard + res.shippingPerCard)}かかります。素体とPSA10の価格差が小さいカードは、そのままフリマや買取店で売る方が早く確実です。`,
      links: res.rawCardCost > 0 ? [rawSaleLink] : [],
    });
  } else {
    renderContextualRecommendation(el.recContainer, {
      category: 'psa',
      title: '提出の失敗とコストを減らす準備',
      fallbackTip:
        '提出するカードは、透明スリーブに入れてからセミリジッドホルダー（カードセーバー1など）に入れます。まとめて出すと、1枚あたりの送料は下がりやすくなります。',
      links: [
        ...(hasPsa10Price
          ? [{ href: `./sell-compare.html?type=psa&flea=${pricePsa10}`, label: 'PSA10をどこで売るか比較' }]
          : []),
        ...(res.rawCardCost > 0 ? [rawSaleLink] : []),
      ],
    });
  }

  lastShareText = hasPsa10Price
    ? `PSA鑑定の損益：素体${formatYen(res.rawCardCost)}→PSA10 ${formatYen(pricePsa10)}（取得率${res.probPsa10}%想定）\n1枚あたりの期待損益 ${signedExpected}\n黒字に必要なPSA10率は${requiredRateText}`
    : `素体${formatYen(res.rawCardCost)}のカードをPSA鑑定に出すなら、PSA10が${formatYen(res.breakEvenPsa10Price)}以上で売れれば黒字`;
  lastShareUrl = buildPageUrl('psa.html', {
    plan: el.planSelect.value,
    fee: el.planSelect.value === 'custom' ? res.gradingFeePerCard : '',
    raw: res.rawCardCost,
    p10: pricePsa10 || '',
    p9: res.grades.psa9.price,
    p8: res.grades.psa8.price,
    prob: res.probPsa10,
    n: res.cardCount,
    ship: res.totalShippingCost,
    rate: Number(el.sellFeeRate.value) || 0,
    sship: res.sellShippingPerCard,
  });
  el.shareBtn.href = buildXShareUrl(lastShareText, lastShareUrl);

  saveJsonState(STORAGE_KEY, {
    isExample,
    planId: el.planSelect.value,
    rawCardCost: Number(el.rawCardCost.value) || 0,
    pricePsa10: Number(el.pricePsa10.value) || 0,
    gradingFee: Number(el.gradingFee.value) || 0,
    cardCount: Number(el.cardCount.value) || 1,
    totalShippingCost: Number(el.totalShippingCost.value) || 0,
    sellFeeRate: Number(el.sellFeeRate.value) || 0,
    sellShipping: Number(el.sellShipping.value) || 0,
    pricePsa9: Number(el.pricePsa9.value) || 0,
    pricePsa8: Number(el.pricePsa8.value) || 0,
    probPsa10: Number(el.probPsa10.value),
  });
}

el.planSelect.addEventListener('change', () => {
  setPlan(el.planSelect.value);
  update();
});

el.planAlert?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-switch-plan]');
  if (!btn) return;
  setPlan(btn.dataset.switchPlan);
  update();
  el.planSelect.focus();
});

[el.rawCardCost, el.pricePsa10].forEach((input) =>
  input.addEventListener('input', () => {
    isExample = false;
  })
);

el.gradingFee.addEventListener('input', () => {
  el.planSelect.value = 'custom';
  update();
});

[
  el.rawCardCost,
  el.cardCount,
  el.totalShippingCost,
  el.sellFeeRate,
  el.sellShipping,
  el.pricePsa10,
  el.pricePsa9,
  el.pricePsa8,
  el.probPsa10,
].forEach((input) => input.addEventListener('input', update));

el.copyBtn.addEventListener('click', () => copyTextWithToast(`${lastShareText}\n${lastShareUrl}`, el.copyToast));

restoreInitialState();
update();

bindStickyMobileBar({
  targetEl: el.verdictBox,
  barEl: el.stickyBar,
  scrollToSelector: '#psaVerdictBox',
});
