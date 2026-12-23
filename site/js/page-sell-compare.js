/**
 * ツール1 V2: フリマ vs 買取店 手取り最大比較コントローラー
 * - ファーストビュー2入力で即判定＋モバイル下部スティッキー結果バー
 * - 片方の価格だけでも「いくらなら得か」を表示
 * - 日次の匿名BOX相場から、買取の参考額をワンタップで呼び出し
 * - 詳細設定アコーディオン（送料・梱包・振込手数料・仕入れ値・手間コスト）
 * - 全6フリマ＋買取店 ランキングカード＆値下げ交渉シミュレーター
 * - 入力値のブラウザ自動記憶（localStorage）＆相場ページ・保有リスト・シェアURLからの引き継ぎ
 */
import {
  ITEM_TYPE_PRESETS,
  PLATFORM_PRESETS,
  SHIPPING_PRESETS,
  calculateSellComparison,
} from './calculators.js';
import {
  initCommonChrome,
  bindStickyMobileBar,
  formatYen,
  formatPercent,
  formatRate,
  escapeHtml,
  renderContextualRecommendation,
  buildPageUrl,
  buildXShareUrl,
  copyTextWithToast,
  scrollToEl,
  saveJsonState,
  loadJsonState,
} from './common.js';
import { loadMarketIndex, findMarketItem, searchMarketItems } from './market-data.js';

const STORAGE_KEY = 'tcg_profit_lab_sell_v2';

/** 0円・未入力は空欄にする（0を消してから打つ手間をなくす） */
const yenFieldValue = (value) => {
  const n = Math.round(Number(value) || 0);
  return n > 0 ? String(n) : '';
};

const formatShortDate = (isoDate) => {
  const [, month, day] = String(isoDate).split('-').map(Number);
  return month && day ? `${month}/${day}` : '';
};

export function initSellComparePage(activePageId = 'home') {
  initCommonChrome(activePageId);

  const el = {
    presetButtons: document.querySelectorAll('[data-item-preset]'),
    stepButtons: document.querySelectorAll('[data-step-target]'),
    resetBtn: document.getElementById('sellResetBtn'),

    boxSearchField: document.getElementById('boxSearchField'),
    boxSearch: document.getElementById('boxSearch'),
    boxList: document.getElementById('boxSearchList'),
    boxStatus: document.getElementById('boxSearchStatus'),
    marketContext: document.getElementById('marketContext'),
    marketPulse: document.getElementById('marketPulseBody'),

    itemName: document.getElementById('sellItemName'),
    fleaPrice: document.getElementById('fleaPrice'),
    buybackPrice: document.getElementById('buybackPrice'),

    settingsSummary: document.getElementById('sellSettingsSummary'),
    platformSelect: document.getElementById('platformSelect'),
    feeRate: document.getElementById('feeRate'),
    shippingPreset: document.getElementById('shippingPreset'),
    shippingCost: document.getElementById('shippingCost'),
    packingCost: document.getElementById('packingCost'),
    includeWithdrawalFee: document.getElementById('includeWithdrawalFee'),
    buybackCost: document.getElementById('buybackCost'),
    purchaseCost: document.getElementById('purchaseCost'),
    effortCost: document.getElementById('effortCost'),
    effortCostLabel: document.getElementById('effortCostLabel'),

    verdictCard: document.getElementById('verdictBox'),
    verdictKicker: document.getElementById('verdictKicker'),
    verdictBadge: document.getElementById('verdictBadge'),
    verdictHeadline: document.getElementById('verdictHeadline'),
    verdictSub: document.getElementById('verdictSub'),

    fleaNetValue: document.getElementById('fleaNetValue'),
    fleaNetMeta: document.getElementById('fleaNetMeta'),
    buybackNetValue: document.getElementById('buybackNetValue'),
    buybackNetMeta: document.getElementById('buybackNetMeta'),

    barGroup: document.querySelector('.bar-group'),
    barFleaAmount: document.getElementById('barFleaAmount'),
    barFleaNet: document.getElementById('barFleaNet'),
    barFleaCost: document.getElementById('barFleaCost'),
    barBuybackAmount: document.getElementById('barBuybackAmount'),
    barBuybackNet: document.getElementById('barBuybackNet'),
    barBuybackCost: document.getElementById('barBuybackCost'),

    breakevenList: document.getElementById('breakevenList'),
    profitSection: document.getElementById('profitSection'),
    profitFlea: document.getElementById('profitFlea'),
    profitBuyback: document.getElementById('profitBuyback'),

    rankList: document.getElementById('platformRankList'),
    priceDropBody: document.getElementById('priceDropTableBody'),
    priceDropLimit: document.getElementById('priceDropLimit'),
    recContainer: document.getElementById('sellRecBox'),
    shareBtn: document.getElementById('sellShareBtn'),
    copyBtn: document.getElementById('sellCopyBtn'),
    copyToast: document.getElementById('sellCopyToast'),

    stickyBar: document.getElementById('stickyVerdictBar'),
    stickyTitle: document.getElementById('stickyVerdictTitle'),
    stickySub: document.getElementById('stickyVerdictSub'),
  };

  if (!el.fleaPrice) return;

  el.platformSelect.innerHTML =
    PLATFORM_PRESETS.map(
      (p) => `<option value="${p.id}">${escapeHtml(p.name)}（${formatRate(p.feeRate)}%）</option>`
    ).join('') + '<option value="custom">カスタム手数料率</option>';

  el.shippingPreset.innerHTML = SHIPPING_PRESETS.map(
    (s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`
  ).join('');

  let currentItemPreset = 'box';
  // 初期値やプリセットの「例の金額」を表示しているあいだは true
  let isExample = false;

  function applyItemPreset(presetKey, overwritePrices = true) {
    const preset = ITEM_TYPE_PRESETS[presetKey];
    if (!preset) return;
    currentItemPreset = presetKey;
    el.presetButtons.forEach((btn) => {
      const active = btn.dataset.itemPreset === presetKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (el.boxSearchField) el.boxSearchField.hidden = presetKey !== 'box';
    el.shippingPreset.value = preset.shippingPreset;
    el.shippingCost.value = String(preset.shippingCost);
    el.packingCost.value = String(preset.packingCost);
    if (overwritePrices) {
      el.fleaPrice.value = String(preset.defaultFleaPrice);
      el.buybackPrice.value = String(preset.defaultBuybackPrice);
      isExample = true;
    }
  }

  function setPlatform(id) {
    const found = PLATFORM_PRESETS.find((p) => p.id === id);
    el.platformSelect.value = found ? id : 'custom';
    if (found) el.feeRate.value = formatRate(found.feeRate);
  }

  function getSelectedPlatform() {
    return PLATFORM_PRESETS.find((p) => p.id === el.platformSelect.value) || null;
  }

  function restoreFromQuery(params) {
    const qType = params.get('type');
    applyItemPreset(ITEM_TYPE_PRESETS[qType] ? qType : 'box', !params.has('flea') && !params.has('buyback'));
    if (el.itemName) el.itemName.value = (params.get('name') || '').slice(0, 60);
    if (params.has('flea') || params.has('buyback')) {
      el.fleaPrice.value = yenFieldValue(params.get('flea'));
      el.buybackPrice.value = yenFieldValue(params.get('buyback'));
    }
    if (el.purchaseCost) el.purchaseCost.value = yenFieldValue(params.get('cost'));
    setPlatform('mercari');
    if (PLATFORM_PRESETS.some((p) => p.id === params.get('pf'))) setPlatform(params.get('pf'));
    if (params.has('ship')) {
      el.shippingCost.value = String(Math.max(0, Number(params.get('ship')) || 0));
      const preset = SHIPPING_PRESETS.find((p) => p.id === el.shippingPreset.value);
      if (preset?.cost !== Number(el.shippingCost.value)) el.shippingPreset.value = 'custom';
    }
    if (params.has('pack')) el.packingCost.value = String(Math.max(0, Number(params.get('pack')) || 0));
  }

  /** @returns {{fromQuery: boolean}} */
  function restoreInitialState() {
    const params = new URLSearchParams(window.location.search);
    if (params.has('flea') || params.has('buyback') || params.has('type')) {
      restoreFromQuery(params);
      // 再読み込みしたとき、あとから直した金額がURLの値に戻らないようにする
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
      return { fromQuery: true };
    }

    const saved = loadJsonState(STORAGE_KEY);
    if (saved && typeof saved === 'object') {
      applyItemPreset(ITEM_TYPE_PRESETS[saved.itemPreset] ? saved.itemPreset : 'box', false);
      isExample = Boolean(saved.isExample);
      el.fleaPrice.value = yenFieldValue(saved.fleaPrice ?? 12000);
      el.buybackPrice.value = yenFieldValue(saved.buybackPrice ?? 10500);
      // 料率・送料は、選択肢から選んだものなら保存時の値ではなく最新の値を使う
      if (saved.platformId === 'custom') {
        el.platformSelect.value = 'custom';
        el.feeRate.value = String(saved.feeRate ?? 10);
      } else {
        setPlatform(PLATFORM_PRESETS.some((p) => p.id === saved.platformId) ? saved.platformId : 'mercari');
      }
      const shipping = SHIPPING_PRESETS.find((p) => p.id === saved.shippingPreset);
      el.shippingPreset.value = shipping ? shipping.id : 'takkyubin_compact';
      el.shippingCost.value = String(
        shipping && shipping.cost !== null ? shipping.cost : saved.shippingCost ?? 520
      );
      el.packingCost.value = String(saved.packingCost ?? 120);
      if (el.includeWithdrawalFee) el.includeWithdrawalFee.checked = Boolean(saved.includeWithdrawalFee);
      el.buybackCost.value = yenFieldValue(saved.buybackCost);
      if (el.purchaseCost) el.purchaseCost.value = yenFieldValue(saved.purchaseCost);
      el.effortCost.value = String(saved.effortCost ?? 0);
      if (el.itemName) el.itemName.value = saved.itemName || '';
      return { fromQuery: false };
    }

    applyItemPreset('box', true);
    setPlatform('mercari');
    return { fromQuery: false };
  }

  let lastSummaryText = '';
  let lastShareUrl = '';

  function persistState() {
    saveJsonState(STORAGE_KEY, {
      itemPreset: currentItemPreset,
      isExample,
      fleaPrice: Number(el.fleaPrice.value) || 0,
      buybackPrice: Number(el.buybackPrice.value) || 0,
      platformId: el.platformSelect.value,
      feeRate: Number(el.feeRate.value) || 0,
      shippingPreset: el.shippingPreset.value,
      shippingCost: Number(el.shippingCost.value) || 0,
      packingCost: Number(el.packingCost.value) || 0,
      includeWithdrawalFee: el.includeWithdrawalFee ? el.includeWithdrawalFee.checked : false,
      buybackCost: Number(el.buybackCost.value) || 0,
      purchaseCost: el.purchaseCost ? Number(el.purchaseCost.value) || 0 : 0,
      effortCost: Number(el.effortCost.value) || 0,
      itemName: el.itemName ? el.itemName.value : '',
    });
  }

  function update() {
    const selectedPlatform = getSelectedPlatform();
    const platformName = selectedPlatform ? selectedPlatform.name : 'フリマ';
    const feeRatePct = Math.max(0, Math.min(95, Number(el.feeRate.value) || 0));
    const includeWithdrawal = el.includeWithdrawalFee ? el.includeWithdrawalFee.checked : false;
    const effort = Number(el.effortCost.value) || 0;

    if (el.effortCostLabel) {
      el.effortCostLabel.textContent = effort > 0 ? `${formatYen(effort)}` : '0円（考慮しない）';
    }

    const res = calculateSellComparison({
      fleaPrice: el.fleaPrice.value,
      platformId: selectedPlatform ? selectedPlatform.id : null,
      platformFeeRate: selectedPlatform ? selectedPlatform.feeRate : feeRatePct / 100,
      shippingCost: el.shippingCost.value,
      packingCost: el.packingCost.value,
      includeWithdrawalFee: includeWithdrawal,
      withdrawalFee: 200,
      buybackPrice: el.buybackPrice.value,
      buybackCost: el.buybackCost.value,
      purchaseCost: el.purchaseCost ? el.purchaseCost.value : 0,
      effortCost: effort,
    });

    // 詳細アコーディオンの1行サマリー更新
    if (el.settingsSummary) {
      const shipObj = SHIPPING_PRESETS.find((s) => s.id === el.shippingPreset.value);
      const shipText = shipObj && shipObj.cost !== null ? shipObj.shortLabel : `送料${formatYen(res.shippingCost)}`;
      const parts = [
        `${platformName}${feeRatePct}%`,
        shipText,
        `梱包${res.packingCost}円`,
      ];
      if (includeWithdrawal) parts.push(`振込${res.withdrawalFee}円`);
      if (effort > 0) parts.push(`手間${effort}円`);
      el.settingsSummary.textContent = parts.join('・');
    }

    // 結論バナー更新
    const isCompare = res.mode === 'compare';
    el.verdictCard.className = 'verdict-card';
    let shortStickyHeadline = '';
    if (res.mode === 'empty') {
      el.verdictKicker.textContent = '金額を入力して比較';
      el.verdictHeadline.textContent = '価格を入れるとすぐ判定します';
      el.verdictSub.textContent = 'フリマ価格か買取店の査定額、どちらか片方だけでも「いくらなら得か」が分かります。';
      shortStickyHeadline = '価格を入力してください';
    } else if (res.mode === 'need_flea') {
      el.verdictCard.classList.add('is-gold');
      el.verdictKicker.textContent = '売り先の分かれ目';
      el.verdictHeadline.textContent = `${platformName}で ${formatYen(res.breakEvenFleaPriceRaw)} より高く売れるならフリマ`;
      el.verdictSub.textContent = `それ以下なら買取店（手取り${formatYen(res.buybackNet)}）が有利です。フリマの「売り切れ」価格を入れると差額まで判定します。`;
      shortStickyHeadline = `分かれ目は ${formatYen(res.breakEvenFleaPriceRaw)}`;
    } else if (res.mode === 'need_buyback') {
      el.verdictCard.classList.add('is-gold');
      el.verdictKicker.textContent = '売り先の分かれ目';
      el.verdictHeadline.textContent = `買取査定が ${formatYen(res.breakEvenBuybackPrice)} を超えるなら買取店`;
      el.verdictSub.textContent = `${platformName}で売ったときの手取りは${formatYen(res.fleaNet)}です。査定額を入れると差額まで判定します。`;
      shortStickyHeadline = `分かれ目は査定 ${formatYen(res.breakEvenBuybackPrice)}`;
    } else if (res.winner === 'flea') {
      el.verdictCard.classList.add('is-flea');
      el.verdictKicker.textContent = res.isCloseCall ? '僅差でフリマ優位' : 'おすすめ売却先';
      el.verdictHeadline.textContent = `${platformName}の方が ${formatYen(Math.abs(res.rawDiff))} お得`;
      el.verdictSub.textContent =
        effort > 0
          ? `手間換算 ${formatYen(effort)} を引いても実質 ${formatYen(res.effectiveDiff, { signed: true })} プラス。`
          : res.isCloseCall
            ? '差は300円以内です。発送や値下げ対応の手間を省くなら買取店も有力です。'
            : `コスト計 ${formatYen(res.fleaTotalCost)} を引いても買取査定を上回ります。`;
      shortStickyHeadline = `${platformName}が ${formatYen(Math.abs(res.rawDiff))} お得`;
    } else if (res.winner === 'buyback') {
      el.verdictCard.classList.add('is-buyback');
      el.verdictKicker.textContent = 'おすすめ売却先';
      if (res.rawDiff < 0) {
        el.verdictHeadline.textContent = `買取店の方が ${formatYen(Math.abs(res.rawDiff))} お得`;
        el.verdictSub.textContent = `${platformName}は手数料・送料で ${formatYen(res.fleaTotalCost)} 引かれるため、買取査定の方が手取りが多くなります。`;
        shortStickyHeadline = `買取店が ${formatYen(Math.abs(res.rawDiff))} お得`;
      } else {
        el.verdictHeadline.textContent = `手間込みなら買取店が ${formatYen(Math.abs(res.effectiveDiff))} お得`;
        el.verdictSub.textContent = `手取り差は ${formatYen(res.rawDiff)} ですが、出品の手間（${formatYen(effort)}）を考えると買取店が合理的です。`;
        shortStickyHeadline = `手間込みで買取店が有利`;
      }
    } else {
      el.verdictKicker.textContent = '手取りは同額';
      el.verdictHeadline.textContent = `${platformName}と買取店は同額`;
      el.verdictSub.textContent = '同額なら、発送や値下げ対応の手間がない買取店がスムーズです。';
      shortStickyHeadline = 'フリマと買取は同額';
    }

    if (el.verdictBadge) {
      el.verdictBadge.hidden = !(isExample && isCompare);
      el.verdictBadge.className = 'badge badge-example';
      el.verdictBadge.textContent = '例の金額で計算中';
    }

    // スティッキーモバイルバー更新
    if (el.stickyTitle) el.stickyTitle.textContent = shortStickyHeadline;
    if (el.stickySub) {
      el.stickySub.textContent = isCompare
        ? `手取り：${platformName} ${formatYen(res.fleaNet)} ／ 買取 ${formatYen(res.buybackNet)}`
        : 'もう片方の価格を入れると差額を判定';
    }

    // KPIカード更新
    const hasFlea = res.fleaPrice > 0;
    const hasBuyback = res.buybackPrice > 0;
    el.fleaNetValue.textContent = hasFlea ? formatYen(res.fleaNet) : '—';
    el.fleaNetValue.className = `kpi-value num ${isCompare && res.fleaNet >= res.buybackNet ? 'is-positive' : ''}`;
    const wNote = res.withdrawalFee > 0 ? `＋振込${res.withdrawalFee}円` : '';
    el.fleaNetMeta.textContent = hasFlea
      ? `手数料${formatYen(res.platformFee)}＋送料・梱包${formatYen(res.shippingCost + res.packingCost)}${wNote}を差引`
      : 'フリマ価格が未入力';

    el.buybackNetValue.textContent = hasBuyback ? formatYen(res.buybackNet) : '—';
    el.buybackNetValue.className = `kpi-value num ${isCompare && res.buybackNet > res.fleaNet ? 'is-gold' : ''}`;
    el.buybackNetMeta.textContent = !hasBuyback
      ? '査定額が未入力'
      : res.buybackCost > 0
        ? `査定${formatYen(res.buybackPrice)} − 諸費用${formatYen(res.buybackCost)}`
        : '査定額がそのまま手取り';

    // 比較バー更新
    const maxScale = Math.max(res.fleaPrice, res.buybackPrice, 1);
    const fleaNetPct = Math.max(0, (Math.max(0, res.fleaNet) / maxScale) * 100);
    const fleaCostPct = Math.max(0, (res.fleaTotalCost / maxScale) * 100);
    const buyNetPct = Math.max(0, (Math.max(0, res.buybackNet) / maxScale) * 100);
    const buyCostPct = Math.max(0, (res.buybackCost / maxScale) * 100);

    if (el.barGroup) el.barGroup.hidden = !isCompare;
    el.barFleaAmount.textContent = `${formatYen(res.fleaNet)} / 出品 ${formatYen(res.fleaPrice)}`;
    el.barFleaNet.style.width = `${Math.min(100, fleaNetPct)}%`;
    el.barFleaCost.style.width = `${Math.min(100 - Math.min(100, fleaNetPct), fleaCostPct)}%`;

    el.barBuybackAmount.textContent = `${formatYen(res.buybackNet)} / 査定 ${formatYen(res.buybackPrice)}`;
    el.barBuybackNet.style.width = `${Math.min(100, buyNetPct)}%`;
    el.barBuybackCost.style.width = `${Math.min(100 - Math.min(100, buyNetPct), buyCostPct)}%`;

    // 損益分岐点逆算
    const breakevenLines = [];
    if (hasBuyback) {
      breakevenLines.push(
        `買取査定 ${formatYen(res.buybackPrice)} と同じ手取りになる${escapeHtml(platformName)}の価格は <strong>${formatYen(res.breakEvenFleaPriceRaw)}</strong>`
      );
    }
    if (hasFlea) {
      breakevenLines.push(
        `${escapeHtml(platformName)} ${formatYen(res.fleaPrice)} と同じ手取りになる買取査定は <strong>${formatYen(res.breakEvenBuybackPrice)}</strong>`
      );
    }
    el.breakevenList.innerHTML = breakevenLines.map((line) => `<li>${line}</li>`).join('');
    el.breakevenList.parentElement.hidden = breakevenLines.length === 0;

    // 仕入れ原価がある場合の純利益・ROI
    if (el.profitSection) {
      const showProfit = res.hasPurchaseCost && isCompare;
      el.profitSection.hidden = !showProfit;
      if (showProfit) {
        el.profitFlea.textContent = `${formatYen(res.fleaProfit, { signed: true })}（${formatPercent(res.fleaRoi, { signed: true })}）`;
        el.profitFlea.className = `kpi-value num ${res.fleaProfit >= 0 ? 'is-positive' : 'is-negative'}`;
        el.profitBuyback.textContent = `${formatYen(res.buybackProfit, { signed: true })}（${formatPercent(res.buybackRoi, { signed: true })}）`;
        el.profitBuyback.className = `kpi-value num ${res.buybackProfit >= 0 ? 'is-positive' : 'is-negative'}`;
      }
    }

    // 6フリマ＋買取店 ランキングカード（スマホでも横スクロール不要）
    if (el.rankList) {
      const topNet = res.platformComparisons[0]?.net ?? 0;
      el.rankList.innerHTML = hasFlea
        ? res.platformComparisons
            .filter((row) => !row.isBuyback || hasBuyback)
            .map((row, idx) => {
              const isTop = row.net === topNet && topNet > 0;
              const detail = row.isBuyback
                ? row.fee > 0
                  ? `諸費用 ${formatYen(row.fee)}`
                  : '手数料なし・値下げ対応や発送トラブルなし'
                : `手数料${formatRate(row.feeRate)}%（${formatYen(row.fee)}）${row.withdrawalFee > 0 ? `＋振込${row.withdrawalFee}円` : ''}${hasBuyback ? `<br>買取と並ぶ売値 ${formatYen(row.breakEven)}` : ''}`;
              const diffText = row.isBuyback
                ? '比較の基準'
                : hasBuyback
                  ? `買取比 ${formatYen(row.diffVsBuyback, { signed: true })}`
                  : '';
              const diffCls = row.isBuyback
                ? 'is-gold'
                : row.diffVsBuyback > 0
                  ? 'is-positive'
                  : row.diffVsBuyback < 0
                    ? 'is-negative'
                    : '';

              return `
            <li class="rank-card ${isTop ? 'is-top' : ''} ${row.isBuyback ? 'is-buyback' : ''}">
              <div class="rank-left">
                <div class="rank-name-row">
                  <span class="rank-num">${idx + 1}</span>
                  <span class="rank-name">${escapeHtml(row.name)}</span>
                  ${isTop ? '<span class="badge badge-brand">手取り最多</span>' : ''}
                </div>
                <div class="rank-detail">${detail}</div>
              </div>
              <div class="rank-right">
                <div class="rank-net">${formatYen(row.net)}</div>
                <div class="rank-diff ${diffCls}">${diffText}</div>
              </div>
            </li>
          `;
            })
            .join('')
        : '<li class="rank-empty">フリマ価格を入れると、6つのフリマと買取店の手取りを順位で比べられます。</li>';
    }

    // 値下げ交渉シミュレーター
    if (el.priceDropLimit) {
      let limitText;
      if (!isCompare) {
        limitText = 'フリマ価格と買取査定額の両方を入れると、値下げできる限界を表示します。';
      } else if (res.maxDiscount > 0) {
        limitText = `値下げは <strong>${formatYen(res.maxDiscount)}まで</strong>。${formatYen(res.breakEvenFleaPriceRaw)}を下回ると、買取店に売る方が得になります。`;
      } else if (res.rawDiff === 0) {
        limitText = '今の価格で買取店と同じ手取りです。1円でも値下げすると買取店が有利になります。';
      } else {
        limitText = `今の価格ですでに買取店が有利です。フリマで得をするには <strong>${formatYen(res.breakEvenFleaPriceRaw)}以上</strong> で売る必要があります。`;
      }
      el.priceDropLimit.innerHTML = limitText;
    }
    if (el.priceDropBody) {
      el.priceDropBody.closest('.table-wrap').hidden = !isCompare;
      el.priceDropBody.innerHTML = res.priceDropTable
        .map((row) => {
          const status =
            row.diffVsBuyback > 0
              ? { badge: 'badge-brand', label: 'フリマ有利', row: '', text: 'is-positive' }
              : row.diffVsBuyback < 0
                ? { badge: 'badge-danger', label: '買取店有利', row: 'is-loss', text: 'is-negative' }
                : { badge: 'badge-muted', label: '同額', row: '', text: '' };
          return `
            <tr class="${status.row}">
              <td>${row.drop === 0 ? '値下げなし' : `-${row.drop.toLocaleString('ja-JP')}円`}</td>
              <td class="num-cell">${formatYen(row.price)}</td>
              <td class="num-cell">${formatYen(row.net)}</td>
              <td class="num-cell"><strong class="${status.text}">${formatYen(row.diffVsBuyback, { signed: true })}</strong></td>
              <td class="col-optional"><span class="badge ${status.badge}">${status.label}</span></td>
            </tr>
          `;
        })
        .join('');
    }

    // 文脈連動おすすめ枠
    const marketLink = { href: './market/', label: '未開封BOXの買取相場を見る' };
    const portfolioLink = { href: './portfolio.html', label: '保有BOXをまとめて管理' };
    const isBoxType = currentItemPreset === 'box' || currentItemPreset === 'bulk';
    if (res.mode === 'need_flea' || (isCompare && (res.winner === 'buyback' || res.isCloseCall))) {
      renderContextualRecommendation(el.recContainer, {
        category: 'buyback',
        title: '買取店で少しでも高く売るには',
        lead:
          isCompare && res.rawDiff < 0
            ? `この条件では、買取店の方が手取りで${formatYen(Math.abs(res.rawDiff))}多く残ります。`
            : '手間をかけずに売り切るなら、買取店が候補になります。',
        fallbackTip:
          '同じ未開封BOXでも、店によって査定額に1割以上の差がつくことがあります。1店で決めず、相場の上限を確かめてから査定に出しましょう。',
        links: isBoxType ? [marketLink, portfolioLink] : [{ href: './psa.html', label: 'PSA鑑定に出す場合の損益を見る' }],
      });
    } else {
      renderContextualRecommendation(el.recContainer, {
        category: 'supplies',
        title: 'フリマの手取りをさらに残すには',
        lead:
          isCompare && res.winner === 'flea'
            ? `この条件では、${platformName}の方が手取りで${formatYen(res.rawDiff)}多く残ります。折れや潰れの返品を防ぐと、この差を守れます。`
            : '',
        fallbackTip:
          '手数料の低いYahoo!フリマ（5%）やmagi（7%）でも出品すると、メルカリ（10%）より手取りが増えます。値下げ相談が来たら、下の「値下げの限界」を確認してから返事をしましょう。',
        links: isBoxType ? [marketLink] : [{ href: './psa.html', label: 'PSA鑑定に出す場合の損益を見る' }],
      });
    }

    const itemLabel = el.itemName && el.itemName.value.trim() ? `${el.itemName.value.trim()}：` : '';
    if (isCompare) {
      const winnerText =
        res.winner === 'flea'
          ? `${platformName}が${formatYen(Math.abs(res.rawDiff))}お得`
          : res.winner === 'buyback'
            ? `買取店が${res.rawDiff < 0 ? '' : '手間込みで'}${formatYen(Math.abs(res.rawDiff < 0 ? res.rawDiff : res.effectiveDiff))}お得`
            : '同額';
      lastSummaryText = `${itemLabel}売るなら${winnerText}！\n・${platformName}${formatYen(res.fleaPrice)}→手取り${formatYen(res.fleaNet)}\n・買取${formatYen(res.buybackPrice)}→手取り${formatYen(res.buybackNet)}\n分かれ目は${platformName}${formatYen(res.breakEvenFleaPriceRaw)}`;
    } else if (res.mode === 'empty') {
      lastSummaryText = 'ポケカはフリマと買取店のどっちで売ると得？手取りを無料で比較できます';
    } else {
      lastSummaryText = `${itemLabel}${el.verdictHeadline.textContent}`;
    }
    lastShareUrl = buildPageUrl(activePageId === 'home' ? '' : 'sell-compare.html', res.mode === 'empty' ? {} : {
      type: currentItemPreset,
      name: el.itemName ? el.itemName.value.trim() : '',
      flea: res.fleaPrice || '',
      buyback: res.buybackPrice || '',
      pf: selectedPlatform ? selectedPlatform.id : '',
      ship: res.shippingCost,
      pack: res.packingCost,
    });

    if (el.shareBtn) {
      el.shareBtn.href = buildXShareUrl(lastSummaryText, lastShareUrl);
    }

    persistState();
  }

  /* ---------- 日次の匿名BOX相場との連携 ---------- */

  function showMarketContext(item, asOfDate) {
    if (!el.marketContext) return;
    if (!item) {
      el.marketContext.hidden = true;
      return;
    }
    const date = formatShortDate(asOfDate);
    const usesMsrp = Number(item.msrp_yen) > 0 && Number(el.purchaseCost?.value) === item.msrp_yen;
    el.marketContext.innerHTML = `
      <div class="market-context-main">
        <strong>${escapeHtml(item.name)}</strong> の買取参考額は <strong>${formatYen(item.high_yen)}</strong>
        <span class="market-context-sub">${item.store_count >= 2 ? `${item.store_count}店の最高値・中央値 ${formatYen(item.median_yen)}` : '1店のみの掲載'}${date ? `・${date}更新` : ''}・シュリンク有${usesMsrp ? `・仕入れ原価は定価${formatYen(item.msrp_yen)}で計算` : ''}</span>
      </div>
      <a class="market-context-link" href="./market/?box=${encodeURIComponent(item.name)}">30日の推移</a>
    `;
    el.marketContext.hidden = false;
  }

  function pickMarketBox(item, asOfDate) {
    applyItemPreset('box', false);
    isExample = false;
    el.buybackPrice.value = yenFieldValue(item.high_yen);
    el.fleaPrice.value = '';
    if (el.purchaseCost) el.purchaseCost.value = '';
    if (el.itemName) el.itemName.value = item.name;
    if (el.boxSearch) el.boxSearch.value = item.name;
    showMarketContext(item, asOfDate);
    update();
  }

  /** 商品名が相場データにあれば、買取額の補完と相場カードの表示を行う */
  async function syncMarketContext({ fillBuyback }) {
    const name = el.itemName ? el.itemName.value.trim() : '';
    if (!name || currentItemPreset !== 'box') return;
    try {
      const market = await loadMarketIndex();
      const item = findMarketItem(market.items, name);
      if (!item) return;
      if (fillBuyback && el.buybackPrice.value === '') {
        el.buybackPrice.value = yenFieldValue(item.high_yen);
        update();
      }
      showMarketContext(item, market.asOfDate);
    } catch {
      // 相場が読めなくても、計算はそのまま使える
    }
  }

  function initBoxSearch() {
    if (!el.boxSearch || !el.boxList) return;
    let market = null;
    let matches = [];
    let activeIndex = -1;

    const close = () => {
      el.boxList.hidden = true;
      activeIndex = -1;
      el.boxSearch.setAttribute('aria-expanded', 'false');
      el.boxSearch.removeAttribute('aria-activedescendant');
    };

    const highlight = (index) => {
      activeIndex = index;
      [...el.boxList.children].forEach((li, i) => {
        li.setAttribute('aria-selected', String(i === index));
        if (i === index) {
          el.boxSearch.setAttribute('aria-activedescendant', li.id);
          li.scrollIntoView({ block: 'nearest' });
        }
      });
    };

    const choose = (item) => {
      close();
      pickMarketBox(item, market.asOfDate);
      el.boxStatus.textContent = `${item.name}の買取参考額をセットしました`;
      el.boxSearch.blur();
    };

    const render = async () => {
      const query = el.boxSearch.value.trim();
      if (!market) {
        el.boxStatus.textContent = '相場を読み込んでいます…';
        try {
          market = await loadMarketIndex();
          el.boxStatus.textContent = '';
        } catch {
          el.boxStatus.textContent = '相場を読み込めませんでした。査定額を直接入力してください。';
          return;
        }
      }
      if (document.activeElement !== el.boxSearch) return;
      // 未入力のときは、新しい順に候補を出す
      matches = query ? searchMarketItems(market.items, el.boxSearch.value) : market.items.slice(0, 8);
      if (matches.length === 0) {
        close();
        el.boxStatus.textContent = '一致するBOXがありません。査定額を直接入力してください。';
        return;
      }
      el.boxStatus.textContent = '';
      el.boxList.innerHTML = matches
        .map(
          (item, i) => `
        <li id="boxOption${i}" role="option" aria-selected="false" data-index="${i}">
          <span>${escapeHtml(item.name)}</span><span class="num">${formatYen(item.high_yen)}</span>
        </li>`
        )
        .join('');
      el.boxList.hidden = false;
      el.boxSearch.setAttribute('aria-expanded', 'true');
      activeIndex = -1;
    };

    el.boxSearch.addEventListener('focus', () => {
      el.boxSearch.select();
      render();
    });
    el.boxSearch.addEventListener('input', render);
    el.boxSearch.addEventListener('blur', () => setTimeout(close, 150));
    el.boxSearch.addEventListener('keydown', (e) => {
      if (e.isComposing || el.boxList.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        highlight((activeIndex + step + matches.length) % matches.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        choose(matches[Math.max(0, activeIndex)]);
      } else if (e.key === 'Escape') {
        close();
      }
    });
    // blur より先に選択を確定させる
    el.boxList.addEventListener('mousedown', (e) => e.preventDefault());
    el.boxList.addEventListener('click', (e) => {
      const li = e.target.closest('[data-index]');
      if (li) choose(matches[Number(li.dataset.index)]);
    });
  }

  async function initMarketPulse() {
    if (!el.marketPulse) return;
    try {
      const market = await loadMarketIndex();
      const toChips = (movers) =>
        (movers || [])
          .map((mover) => ({ mover, item: findMarketItem(market.items, mover.product_name) }))
          .filter(({ item }) => item)
          .slice(0, 3)
          .map(
            ({ mover, item }) => `
            <button type="button" class="pulse-chip" data-pulse-id="${escapeHtml(item.id)}">
              <span>${escapeHtml(item.name)}</span>
              <span class="num ${mover.diff_yen >= 0 ? 'is-positive' : 'is-negative'}">${formatYen(mover.diff_yen, { signed: true })}</span>
            </button>`
          )
          .join('');
      const up = toChips(market.highlights.week_gainers);
      const down = toChips(market.highlights.week_losers);
      const date = formatShortDate(market.asOfDate);
      if (!up && !down) return;
      el.marketPulse.innerHTML = `
        <p class="pulse-lead">${date ? `${date}時点。` : ''}7日前と比べた買取参考額の動きです。BOXを押すと、上の計算に買取額が入ります。</p>
        ${up ? `<div class="pulse-row"><span class="pulse-label">値上がり</span><div class="pulse-chips">${up}</div></div>` : ''}
        ${down ? `<div class="pulse-row"><span class="pulse-label">値下がり</span><div class="pulse-chips">${down}</div></div>` : ''}
      `;
      el.marketPulse.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-pulse-id]');
        const item = chip && market.items.find((i) => i.id === chip.dataset.pulseId);
        if (!item) return;
        pickMarketBox(item, market.asOfDate);
        scrollToEl(el.verdictCard, 'center');
      });
    } catch {
      // 読み込めないときは、HTMLに書いてある案内文とリンクをそのまま残す
    }
  }

  // イベントバインド
  el.presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      applyItemPreset(btn.dataset.itemPreset, true);
      if (el.itemName) el.itemName.value = '';
      if (el.boxSearch) el.boxSearch.value = '';
      showMarketContext(null);
      update();
    });
  });

  el.stepButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.stepTarget);
      if (!target) return;
      const delta = Number(btn.dataset.stepDelta) || 0;
      const next = Math.max(0, (Number(target.value) || 0) + delta);
      target.value = yenFieldValue(next);
      isExample = false;
      update();
    });
  });

  if (el.resetBtn) {
    el.resetBtn.addEventListener('click', () => {
      applyItemPreset('box', true);
      setPlatform('mercari');
      if (el.includeWithdrawalFee) el.includeWithdrawalFee.checked = false;
      el.buybackCost.value = '';
      if (el.purchaseCost) el.purchaseCost.value = '';
      el.effortCost.value = '0';
      if (el.itemName) el.itemName.value = '';
      if (el.boxSearch) el.boxSearch.value = '';
      showMarketContext(null);
      update();
    });
  }

  el.platformSelect.addEventListener('change', () => {
    if (getSelectedPlatform()) setPlatform(el.platformSelect.value);
    update();
  });

  el.feeRate.addEventListener('input', () => {
    el.platformSelect.value = 'custom';
    update();
  });

  el.shippingPreset.addEventListener('change', () => {
    const found = SHIPPING_PRESETS.find((s) => s.id === el.shippingPreset.value);
    if (found && found.cost !== null) {
      el.shippingCost.value = String(found.cost);
    }
    update();
  });

  el.shippingCost.addEventListener('input', () => {
    el.shippingPreset.value = 'custom';
    update();
  });

  [el.fleaPrice, el.buybackPrice].forEach((input) =>
    input.addEventListener('input', () => {
      isExample = false;
    })
  );

  [
    el.itemName,
    el.fleaPrice,
    el.packingCost,
    el.buybackPrice,
    el.buybackCost,
    el.purchaseCost,
    el.effortCost,
  ]
    .filter(Boolean)
    .forEach((input) => input.addEventListener('input', update));

  if (el.includeWithdrawalFee) {
    el.includeWithdrawalFee.addEventListener('change', update);
  }

  if (el.copyBtn) {
    el.copyBtn.addEventListener('click', () => copyTextWithToast(`${lastSummaryText}\n${lastShareUrl}`, el.copyToast));
  }

  const { fromQuery } = restoreInitialState();
  update();
  syncMarketContext({ fillBuyback: fromQuery });
  initBoxSearch();
  initMarketPulse();

  bindStickyMobileBar({
    targetEl: el.verdictCard,
    barEl: el.stickyBar,
    scrollToSelector: '#verdictBox',
  });
}
