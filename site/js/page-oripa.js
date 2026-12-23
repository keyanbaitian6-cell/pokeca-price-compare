/**
 * ツール3 V2: オリパ 還元率・期待値・爆死確率シミュレーター コントローラー
 */
import {
  ORIPA_PRESETS,
  calculateOripaSimulation,
  simulateOripaDraws,
} from './calculators.js';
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

initCommonChrome('oripa');

const STORAGE_KEY = 'tcg_profit_lab_oripa_v1';
const GACHA_HINT = '上の設定どおりの確率で、何が当たるかを試せます。';

const el = {
  presetButtons: document.querySelectorAll('[data-oripa-preset]'),
  unitPrice: document.getElementById('oripaUnitPrice'),
  totalPacks: document.getElementById('oripaTotalPacks'),
  drawCount: document.getElementById('oripaDrawCount'),
  missValue: document.getElementById('oripaMissValue'),
  cashoutRate: document.getElementById('oripaCashoutRate'),
  cashoutRateLabel: document.getElementById('oripaCashoutRateLabel'),
  prizeList: document.getElementById('oripaPrizeList'),
  addPrizeBtn: document.getElementById('addPrizeBtn'),
  drawNote: document.getElementById('oripaDrawNote'),
  missCountNote: document.getElementById('oripaMissCountNote'),
  settingsSummary: document.getElementById('oripaSettingsSummary'),

  verdictBox: document.getElementById('oripaVerdictBox'),
  verdictKicker: document.getElementById('oripaVerdictKicker'),
  verdictHeadline: document.getElementById('oripaVerdictHeadline'),
  verdictSub: document.getElementById('oripaVerdictSub'),

  returnRateVal: document.getElementById('oripaReturnRate'),
  cashoutReturnVal: document.getElementById('oripaCashoutReturn'),
  probAdVal: document.getElementById('oripaProbAd'),
  probAdMeta: document.getElementById('oripaProbAdMeta'),
  probAllMissVal: document.getElementById('oripaProbAllMiss'),
  probTopVal: document.getElementById('oripaProbTop'),
  evPerPackMeta: document.getElementById('oripaEvMeta'),

  drawTableBody: document.getElementById('oripaDrawTableBody'),
  gachaBtn1: document.getElementById('gachaDraw1Btn'),
  gachaBtn5: document.getElementById('gachaDraw5Btn'),
  gachaBtn10: document.getElementById('gachaDraw10Btn'),
  gachaSummary: document.getElementById('gachaSummary'),
  gachaResults: document.getElementById('gachaResults'),

  recContainer: document.getElementById('oripaRecBox'),
  shareBtn: document.getElementById('oripaShareBtn'),
  copyBtn: document.getElementById('oripaCopyBtn'),
  copyToast: document.getElementById('oripaCopyToast'),

  stickyBar: document.getElementById('oripaStickyBar'),
  stickyTitle: document.getElementById('oripaStickyTitle'),
  stickySub: document.getElementById('oripaStickySub'),
};

let prizes = [];
let currentSim = null;
let lastShareText = '';
let lastShareUrl = '';
let currentPreset = 'mild';

function renderPrizeInputs() {
  el.prizeList.innerHTML = prizes
    .map(
      (p, idx) => `
      <div class="prize-row" data-prize-idx="${idx}">
        <input type="text" class="input-control" data-field="name" value="${escapeHtml(p.name)}" placeholder="賞名" aria-label="賞名 ${idx + 1}">
        <div class="input-box">
          <input type="number" inputmode="numeric" class="input-control has-suffix" data-field="value" value="${p.value}" min="0" step="100" aria-label="評価額 ${idx + 1}">
          <span class="input-suffix">円</span>
        </div>
        <div class="input-box">
          <input type="number" inputmode="numeric" class="input-control has-suffix" data-field="count" value="${p.count}" min="0" step="1" aria-label="本数 ${idx + 1}">
          <span class="input-suffix">口</span>
        </div>
        <button type="button" class="btn btn-danger-outline" data-remove-prize="${idx}" aria-label="${escapeHtml(p.name || `当たり枠${idx + 1}`)}を削除">削除</button>
      </div>
    `
    )
    .join('');

  el.prizeList.querySelectorAll('input').forEach((input) => {
    input.addEventListener('input', (e) => {
      const row = e.target.closest('[data-prize-idx]');
      const idx = Number(row.dataset.prizeIdx);
      const field = e.target.dataset.field;
      if (field === 'name') {
        prizes[idx].name = e.target.value;
      } else {
        prizes[idx][field] = Math.max(0, Number(e.target.value) || 0);
      }
      markCustom();
      update();
    });
  });

  el.prizeList.querySelectorAll('[data-remove-prize]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.removePrize);
      prizes.splice(idx, 1);
      markCustom();
      renderPrizeInputs();
      update();
    });
  });
}

function setActivePreset(key) {
  currentPreset = key;
  el.presetButtons.forEach((b) => {
    const active = b.dataset.oripaPreset === key;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
}

/** 金額や本数を直したら、プリセット名の選択表示を外す */
function markCustom() {
  setActivePreset('');
}

function applySettings({ unitPrice, totalPacks, drawCount, missValue, cashoutPct, prizes: nextPrizes }) {
  el.unitPrice.value = String(unitPrice);
  el.totalPacks.value = String(totalPacks);
  el.drawCount.value = String(drawCount);
  el.missValue.value = String(missValue);
  el.cashoutRate.value = String(cashoutPct);
  prizes = nextPrizes.map((p) => ({ name: String(p.name || ''), value: Number(p.value) || 0, count: Number(p.count) || 0 }));
  renderPrizeInputs();
  resetGacha();
}

function resetGacha() {
  el.gachaResults.innerHTML = '';
  el.gachaSummary.textContent = GACHA_HINT;
}

function loadPreset(key) {
  const preset = ORIPA_PRESETS[key];
  if (!preset) return;
  setActivePreset(key);
  applySettings({ ...preset, cashoutPct: Math.round(preset.cashoutRate * 100) });
  update();
}

/** シェアURLの当たり枠「25000x1-8000x3」を読み取る */
function parsePrizeParam(text) {
  return String(text || '')
    .split('-')
    .map((part) => /^(\d{1,9})x(\d{1,7})$/.exec(part))
    .filter(Boolean)
    .slice(0, 20)
    .map((m, i) => ({ name: `当たり枠${i + 1}`, value: Number(m[1]), count: Number(m[2]) }));
}

function restoreInitialState() {
  const params = new URLSearchParams(window.location.search);
  if (params.has('price') && params.has('total')) {
    const num = (key, fallback) => Math.max(0, Number(params.get(key) ?? fallback) || 0);
    markCustom();
    applySettings({
      unitPrice: num('price', 1000),
      totalPacks: num('total', 100),
      drawCount: num('n', 5) || 1,
      missValue: num('miss', 0),
      cashoutPct: num('cash', 80) || 80,
      prizes: parsePrizeParam(params.get('pz')),
    });
    window.history.replaceState(null, '', window.location.pathname);
    return;
  }
  const saved = loadJsonState(STORAGE_KEY);
  if (saved && Array.isArray(saved.prizes)) {
    setActivePreset(saved.preset || '');
    applySettings(saved);
    return;
  }
  loadPreset('mild');
}

/** 計算できない入力のときは、前の結果を残さず、直し方だけを見せる */
function renderInvalid(sim) {
  el.missCountNote.textContent = sim.missCount < 0 ? sim.error : '';
  el.missCountNote.classList.add('is-error');
  el.verdictBox.className = 'verdict-card is-negative';
  el.verdictKicker.textContent = '入力を確認してください';
  el.verdictHeadline.textContent = sim.errorTitle;
  el.verdictSub.textContent = sim.error;
  [el.returnRateVal, el.cashoutReturnVal, el.probAdVal, el.probAllMissVal, el.probTopVal].forEach((node) => {
    node.textContent = '—';
    node.className = 'kpi-value num';
  });
  el.evPerPackMeta.textContent = '';
  if (el.probAdMeta) el.probAdMeta.textContent = '';
  el.stickyTitle.textContent = sim.errorTitle;
  el.stickySub.textContent = '';
}

function update() {
  const cashoutPct = Math.max(10, Math.min(100, Number(el.cashoutRate.value) || 80));
  el.cashoutRateLabel.textContent = `${cashoutPct}%`;

  const sim = calculateOripaSimulation({
    unitPrice: el.unitPrice.value,
    totalPacks: el.totalPacks.value,
    drawCount: el.drawCount.value,
    missValue: el.missValue.value,
    cashoutRate: cashoutPct / 100,
    prizes,
  });
  currentSim = sim;

  el.drawTableBody.closest('.section-block').hidden = !sim.isValid;
  [el.gachaBtn1, el.gachaBtn5, el.gachaBtn10, el.copyBtn].forEach((btn) => {
    btn.disabled = !sim.isValid;
  });
  el.shareBtn.hidden = !sim.isValid;
  if (el.drawNote) {
    el.drawNote.hidden = !sim.isDrawCountClamped;
    el.drawNote.textContent = sim.isDrawCountClamped
      ? `購入口数が総口数を超えているため、全${sim.totalPacks.toLocaleString('ja-JP')}口を買う場合で計算しています。`
      : '';
  }

  if (!sim.isValid) {
    resetGacha();
    renderInvalid(sim);
    return;
  }

  if (el.settingsSummary) {
    el.settingsSummary.textContent = `当たり${sim.totalPrizeCount.toLocaleString('ja-JP')}口・最低保証${formatYen(sim.missValue)}・現金化${cashoutPct}%`;
  }

  el.missCountNote.textContent = `ハズレは残りの${sim.missCount.toLocaleString('ja-JP')}口（${((sim.missCount / sim.totalPacks) * 100).toFixed(1)}%）で計算しています。`;
  el.missCountNote.classList.remove('is-error');

  // 結論は「売って現金にしたらいくら残るか」で示す
  const cashoutProfit = sim.cashoutExpectedTotalProfit;
  el.verdictBox.className = 'verdict-card';
  if (sim.cashoutReturnRate >= 100) el.verdictBox.classList.add('is-positive');
  else if (sim.cashoutReturnRate >= 70) el.verdictBox.classList.add('is-gold');
  else el.verdictBox.classList.add('is-negative');

  el.verdictKicker.textContent = `還元率 ${formatPercent(sim.returnRate)}（売って現金にすると ${formatPercent(sim.cashoutReturnRate)}）`;
  el.verdictHeadline.textContent = `${sim.drawCount.toLocaleString('ja-JP')}口買うと平均 ${formatYen(cashoutProfit, { signed: true })}`;
  el.verdictSub.textContent = `使うお金は${formatYen(sim.totalSpend)}。当たったカードをすべて売った場合の平均です。1口価格以上の当たりが1回以上出る確率は${formatPercent(sim.probAtLeastOneAd)}、全部ハズレ（爆死）は${formatPercent(sim.probAllMiss)}です。`;

  if (el.stickyTitle) {
    el.stickyTitle.textContent = `${sim.drawCount.toLocaleString('ja-JP')}口で平均 ${formatYen(cashoutProfit, { signed: true })}`;
  }
  if (el.stickySub) {
    el.stickySub.textContent = `還元率 ${formatPercent(sim.returnRate)} ／ 現金化 ${formatPercent(sim.cashoutReturnRate)} ／ 爆死 ${formatPercent(sim.probAllMiss)}`;
  }

  el.returnRateVal.textContent = formatPercent(sim.returnRate);
  el.returnRateVal.className = `kpi-value num ${sim.returnRate >= 90 ? 'is-positive' : sim.returnRate < 70 ? 'is-negative' : 'is-gold'}`;
  el.evPerPackMeta.textContent = `1口の期待値 ${formatYen(sim.evPerPack)}（現金化 ${formatYen(sim.cashoutEvPerPack)}）`;

  el.cashoutReturnVal.textContent = formatPercent(sim.cashoutReturnRate);
  el.cashoutReturnVal.className = `kpi-value num ${sim.cashoutReturnRate >= 100 ? 'is-positive' : sim.cashoutReturnRate < 70 ? 'is-negative' : 'is-gold'}`;
  el.probAdVal.textContent = formatPercent(sim.probAtLeastOneAd);
  el.probAdVal.className = 'kpi-value num is-positive';
  if (el.probAdMeta) el.probAdMeta.textContent = `売っても元が取れる当たり ${formatPercent(sim.probAtLeastOneCashoutAd)}`;
  el.probAllMissVal.textContent = formatPercent(sim.probAllMiss);
  el.probAllMissVal.className = `kpi-value num ${sim.probAllMiss >= 50 ? 'is-negative' : ''}`;
  el.probTopVal.textContent = formatPercent(sim.probTopPrize, { digits: 2 });
  el.probTopVal.className = 'kpi-value num is-gold';

  el.drawTableBody.innerHTML = sim.drawTable
    .map(
      (row) => `
      <tr class="${row.isCurrent ? 'is-current' : ''}">
        <td><strong>${row.draws}口</strong> ${row.isCurrent ? '<span class="badge badge-gold">選択中</span>' : ''}</td>
        <td class="num-cell">${formatYen(row.totalSpend)}</td>
        <td class="num-cell col-optional">${formatYen(row.expectedCashout)}</td>
        <td class="num-cell"><strong class="${row.probAtLeastOneAd >= 50 ? 'is-positive' : ''}">${formatPercent(row.probAtLeastOneAd)}</strong></td>
        <td class="num-cell"><strong class="${row.probAllMiss >= 50 ? 'is-negative' : ''}">${formatPercent(row.probAllMiss)}</strong></td>
        <td class="num-cell col-optional">${formatPercent(row.probTopPrize, { digits: 2 })}</td>
      </tr>
    `
    )
    .join('');

  renderContextualRecommendation(el.recContainer, {
    category: 'oripa',
    title: '引く前に確認したいこと',
    lead:
      cashoutProfit < 0
        ? `この設定では、${sim.drawCount.toLocaleString('ja-JP')}口につき平均${formatYen(Math.abs(cashoutProfit))}が、楽しむための費用になります。`
        : '',
    fallbackTip:
      '総口数・残り口数・最低保証が書かれていないオリパは、還元率を計算できません。3つとも確認できるものを選び、先に予算の上限を決めておきましょう。',
    links: [
      { href: './sell-compare.html?type=single', label: '当たったカードの売り先を比較' },
      { href: './market/', label: '同じ予算で買えるBOXの相場' },
    ],
  });

  lastShareText = `オリパの期待値を計算（1口${formatYen(sim.unitPrice)}・総${sim.totalPacks.toLocaleString('ja-JP')}口）\n還元率${formatPercent(sim.returnRate)}→売って現金にすると${formatPercent(sim.cashoutReturnRate)}\n${sim.drawCount}口で当たり1回以上${formatPercent(sim.probAtLeastOneAd)}／爆死${formatPercent(sim.probAllMiss)}`;
  lastShareUrl = buildPageUrl('oripa.html', {
    price: sim.unitPrice,
    total: sim.totalPacks,
    n: sim.drawCount,
    miss: sim.missValue,
    cash: cashoutPct,
    pz: sim.prizes.filter((p) => p.count > 0).map((p) => `${p.value}x${p.count}`).join('-'),
  });
  el.shareBtn.href = buildXShareUrl(lastShareText, lastShareUrl);

  saveJsonState(STORAGE_KEY, {
    preset: currentPreset,
    unitPrice: sim.unitPrice,
    totalPacks: sim.totalPacks,
    drawCount: sim.drawCount,
    missValue: sim.missValue,
    cashoutPct,
    prizes,
  });
}

function runGacha(count) {
  if (!currentSim || !currentSim.isValid) return;
  const draws = simulateOripaDraws(currentSim, count);
  const spend = draws.length * currentSim.unitPrice;
  const totalValue = draws.reduce((acc, d) => acc + d.value, 0);
  const diff = totalValue - spend;

  el.gachaSummary.innerHTML = `<strong>${draws.length}口の結果：</strong>${formatYen(spend)}使って ${formatYen(totalValue)}分が当たり（<strong class="${diff >= 0 ? 'is-positive' : 'is-negative'}">${formatYen(diff, { signed: true })}</strong>）`;

  el.gachaResults.innerHTML = draws
    .map((d) => {
      const cls = d.isTop ? 'is-top' : d.isAd ? 'is-ad' : '';
      const tag = d.isTop
        ? '<span class="badge badge-gold">大当たり</span>'
        : d.isAd
          ? '<span class="badge badge-brand">アド</span>'
          : `<span class="badge badge-muted">${d.isMiss ? 'ハズレ' : '小当たり'}</span>`;
      return `
        <div class="gacha-chip ${cls}">
          <span>#${d.drawNumber} ${escapeHtml(d.name)} ${tag}</span>
          <span class="num">${formatYen(d.value)}（${formatYen(d.net, { signed: true })}）</span>
        </div>
      `;
    })
    .join('');
}

el.presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => loadPreset(btn.dataset.oripaPreset));
});

el.addPrizeBtn.addEventListener('click', () => {
  prizes.push({ name: `当たり枠${prizes.length + 1}`, value: 1500, count: 5 });
  markCustom();
  renderPrizeInputs();
  update();
});

[el.unitPrice, el.totalPacks, el.missValue, el.cashoutRate].forEach((inp) =>
  inp.addEventListener('input', () => {
    markCustom();
    update();
  })
);
el.drawCount.addEventListener('input', update);

el.gachaBtn1.addEventListener('click', () => runGacha(1));
el.gachaBtn5.addEventListener('click', () => runGacha(5));
el.gachaBtn10.addEventListener('click', () => runGacha(10));
el.copyBtn.addEventListener('click', () => copyTextWithToast(`${lastShareText}\n${lastShareUrl}`, el.copyToast));

restoreInitialState();
update();

bindStickyMobileBar({
  targetEl: el.verdictBox,
  barEl: el.stickyBar,
  scrollToSelector: '#oripaVerdictBox',
});
