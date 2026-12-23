/**
 * ツール4 V2: ポケカBOX・カード 資産ポートフォリオ コントローラー
 * - サマリー＋保有リストをファーストビューに配置
 * - 追加/編集フォームは「＋ アイテムを追加」ボタンで開閉（視認性最優先）
 * - スマホでも横スクロール不要のレスポンシブカード表示
 * - 未開封BOXは、日次の匿名相場（買取参考高値）にワンタップで更新できる
 */
import {
  POPULAR_POKECA_BOXES,
  PORTFOLIO_CATEGORIES,
  PRICE_BASIS_LABELS,
  calculatePortfolioSummary,
  portfolioToCsv,
  parsePortfolioCsv,
  decodeCsvBuffer,
  mergePortfolioItems,
} from './calculators.js';
import {
  initCommonChrome,
  formatYen,
  formatPercent,
  escapeHtml,
  renderContextualRecommendation,
  buildPageUrl,
  buildXShareUrl,
  copyTextWithToast,
  loadJsonState,
  scrollToEl,
  showToast,
} from './common.js';
import {
  MARKET_HOLDINGS_KEY,
  applyMarketPrices,
  findMarketItem,
  holdingsToPortfolioItems,
  loadMarketIndex,
  marketPriceFor,
} from './market-data.js';

initCommonChrome('portfolio');

const STORAGE_KEY = 'tcg_profit_lab_portfolio_v1';

const SAMPLE_ITEMS = [
  {
    id: 'sample_1',
    name: 'ポケモンカード151',
    category: 'box',
    condition: 'シュリンク有',
    quantity: 2,
    buyPrice: 5800,
    currentPrice: 18500,
    priceBasis: 'buyback',
    note: 'サンプル',
  },
  {
    id: 'sample_2',
    name: 'テラスタルフェスex',
    category: 'box',
    condition: 'シュリンク有',
    quantity: 3,
    buyPrice: 5500,
    currentPrice: 11200,
    priceBasis: 'buyback',
    note: 'サンプル',
  },
  {
    id: 'sample_3',
    name: 'ピカチュウex SAR',
    category: 'psa',
    condition: 'PSA10',
    quantity: 1,
    buyPrice: 36000,
    currentPrice: 52000,
    priceBasis: 'flea',
    note: 'サンプル',
  },
];

const el = {
  toggleFormBtn: document.getElementById('pfToggleFormBtn'),
  formPanel: document.getElementById('pfFormPanel'),
  formTitle: document.getElementById('pfFormTitle'),
  form: document.getElementById('portfolioForm'),
  editId: document.getElementById('pfEditId'),
  name: document.getElementById('pfName'),
  category: document.getElementById('pfCategory'),
  condition: document.getElementById('pfCondition'),
  quantity: document.getElementById('pfQuantity'),
  buyPrice: document.getElementById('pfBuyPrice'),
  currentPrice: document.getElementById('pfCurrentPrice'),
  priceBasis: document.getElementById('pfPriceBasis'),
  marketHint: document.getElementById('pfMarketHint'),
  note: document.getElementById('pfNote'),
  submitBtn: document.getElementById('pfSubmitBtn'),
  cancelEditBtn: document.getElementById('pfCancelEditBtn'),
  datalist: document.getElementById('popularBoxList'),

  refreshBtn: document.getElementById('pfRefreshMarketBtn'),
  notice: document.getElementById('pfNotice'),
  noticeText: document.getElementById('pfNoticeText'),
  noticeUndoBtn: document.getElementById('pfNoticeUndoBtn'),
  noticeCloseBtn: document.getElementById('pfNoticeCloseBtn'),
  sortSelect: document.getElementById('pfSortSelect'),
  loadSampleBtn: document.getElementById('pfLoadSampleBtn'),
  exportCsvBtn: document.getElementById('pfExportCsvBtn'),
  importCsvBtn: document.getElementById('pfImportCsvBtn'),
  importCsvInput: document.getElementById('pfImportCsvInput'),
  clearAllBtn: document.getElementById('pfClearAllBtn'),

  totalMarketVal: document.getElementById('pfTotalMarket'),
  totalCostVal: document.getElementById('pfTotalCost'),
  totalPnlVal: document.getElementById('pfTotalPnl'),
  totalPnlMeta: document.getElementById('pfTotalPnlMeta'),
  netVal: document.getElementById('pfFleaNet'),
  netMeta: document.getElementById('pfFleaNetMeta'),

  categoryBlock: document.getElementById('pfCategoryBlock'),
  categoryBar: document.getElementById('pfCategoryBar'),
  categoryLegend: document.getElementById('pfCategoryLegend'),
  listContainer: document.getElementById('pfTableContainer'),
  recContainer: document.getElementById('pfRecBox'),
  shareBtn: document.getElementById('pfShareBtn'),
  copyBtn: document.getElementById('pfCopyBtn'),
  copyToast: document.getElementById('pfCopyToast'),
};

function renderNameOptions(names) {
  if (el.datalist) el.datalist.innerHTML = names.map((n) => `<option value="${escapeHtml(n)}"></option>`).join('');
}

let items = loadItems();
let lastShareText = '';
let undoItems = null;

function loadItems() {
  const parsed = loadJsonState(STORAGE_KEY);
  return Array.isArray(parsed) ? parsed.filter((i) => i && typeof i === 'object') : [];
}

function saveItems() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

function showNotice(message, { canUndo = false } = {}) {
  el.noticeText.textContent = message;
  el.noticeUndoBtn.hidden = !canUndo;
  el.notice.hidden = false;
}

function hideNotice() {
  el.notice.hidden = true;
  undoItems = null;
}

/** リストを書き換える操作の共通処理。直前の状態を覚えておき「元に戻す」を出す */
function commitItems(nextItems, message, { canUndo = true } = {}) {
  undoItems = canUndo ? items : null;
  items = nextItems;
  const saved = saveItems();
  render();
  if (!saved) {
    showNotice('このブラウザに保存できませんでした。ページを閉じると消えるため、CSV出力で保存してください。');
  } else if (message) {
    showNotice(message, { canUndo });
  } else {
    hideNotice();
  }
}

const newItemId = () => `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

function openForm(isEdit = false) {
  if (el.formPanel) el.formPanel.hidden = false;
  if (el.formTitle) el.formTitle.textContent = isEdit ? 'アイテムを編集' : '新しいアイテムを追加';
  if (el.toggleFormBtn) el.toggleFormBtn.textContent = '入力フォームを閉じる';
}

function closeForm() {
  if (el.formPanel) el.formPanel.hidden = true;
  if (el.toggleFormBtn) el.toggleFormBtn.textContent = '＋ アイテムを追加';
}

function resetForm(hide = false) {
  el.editId.value = '';
  el.form.reset();
  el.quantity.value = '1';
  el.condition.value = 'シュリンク有';
  el.marketHint.textContent = '';
  el.submitBtn.textContent = '保有リストに追加';
  el.cancelEditBtn.hidden = true;
  if (hide) closeForm();
}

function startEdit(id) {
  const target = items.find((i) => i.id === id);
  if (!target) return;
  openForm(true);
  el.editId.value = target.id;
  el.name.value = target.name;
  el.category.value = target.category;
  el.condition.value = target.condition;
  el.quantity.value = String(target.quantity);
  el.buyPrice.value = String(target.buyPrice);
  el.currentPrice.value = String(target.currentPrice);
  el.priceBasis.value = target.priceBasis === 'buyback' ? 'buyback' : 'flea';
  el.marketHint.textContent = '';
  el.note.value = target.note || '';
  el.submitBtn.textContent = '変更を保存';
  el.cancelEditBtn.hidden = false;
  scrollToEl(el.formPanel, 'center');
  el.name.focus({ preventScroll: true });
}

/** 入力されたBOX名が相場にあれば、買取参考高値と定価を入れる（自分で入れた金額は書き換えない） */
async function fillFromMarket() {
  if (el.category.value !== 'box' || !el.name.value.trim()) return;
  let market;
  try {
    market = await loadMarketIndex();
  } catch {
    return;
  }
  const found = findMarketItem(market.items, el.name.value);
  if (!found) {
    el.marketHint.textContent = '';
    return;
  }
  const price = marketPriceFor(found, el.condition.value);
  if (price !== null && el.currentPrice.value === '') {
    el.currentPrice.value = String(price);
    el.priceBasis.value = 'buyback';
  }
  if (Number(found.msrp_yen) > 0 && el.buyPrice.value === '') el.buyPrice.value = String(found.msrp_yen);
  el.marketHint.textContent =
    price === null
      ? 'この状態（シュリンク無）の相場データはありません。金額を直接入力してください。'
      : `${market.asOfDate}時点の買取参考高値は${formatYen(price)}${found.msrp_yen ? `、定価は${formatYen(found.msrp_yen)}` : ''}です。`;
}

function render() {
  const summary = calculatePortfolioSummary(items);

  el.totalMarketVal.textContent = formatYen(summary.totalMarketValue);
  el.totalCostVal.textContent = `取得原価 ${formatYen(summary.totalCost)}（計${summary.totalQuantity.toLocaleString('ja-JP')}点）`;

  el.totalPnlVal.textContent = formatYen(summary.totalPnl, { signed: true });
  el.totalPnlVal.className = `kpi-value num ${summary.totalPnl > 0 ? 'is-positive' : summary.totalPnl < 0 ? 'is-negative' : ''}`;
  el.totalPnlMeta.textContent = `利回り ${formatPercent(summary.totalRoi, { signed: true })}`;

  el.netVal.textContent = formatYen(summary.totalEstimatedNet);
  el.netMeta.textContent = summary.itemCount > 0 ? `取得原価との差 ${formatYen(summary.netPnl, { signed: true })}` : '手数料・送料を引いた額';
  el.refreshBtn.hidden = !summary.items.some((i) => i.category === 'box');
  el.exportCsvBtn.disabled = summary.itemCount === 0;
  el.clearAllBtn.hidden = summary.itemCount === 0;
  el.loadSampleBtn.hidden = summary.itemCount > 0;
  el.shareBtn.hidden = summary.itemCount === 0;
  el.copyBtn.hidden = summary.itemCount === 0;

  el.categoryBlock.hidden = summary.categoryBreakdown.length === 0;
  el.categoryBar.innerHTML = summary.categoryBreakdown
    .map((c) => `<div class="cat-seg-${c.key}" style="width:${c.share.toFixed(2)}%"></div>`)
    .join('');
  el.categoryLegend.innerHTML = summary.categoryBreakdown
    .map(
      (c) => `<span><span class="legend-dot cat-seg-${c.key}"></span>${escapeHtml(c.label)} ${formatYen(c.marketValue)}（${c.share.toFixed(1)}%）</span>`
    )
    .join('');

  const sorted = [...summary.items];
  const sortMode = el.sortSelect.value;
  if (sortMode === 'pnl_desc') {
    sorted.sort((a, b) => b.pnl - a.pnl);
  } else if (sortMode === 'value_desc') {
    sorted.sort((a, b) => b.marketValue - a.marketValue);
  } else if (sortMode === 'roi_desc') {
    sorted.sort((a, b) => b.roi - a.roi);
  }

  if (sorted.length === 0) {
    el.listContainer.innerHTML = `
      <div class="empty-state">
        <p><strong>まだ保有アイテムがありません</strong></p>
        <p>「＋ アイテムを追加」から登録するか、相場ページで箱数を入れて取り込めます。データはこのブラウザの中だけに保存されます。</p>
        <a class="btn btn-secondary btn-sm" href="./market/?mode=holdings">相場ページで箱数を入れる</a>
      </div>
    `;
  } else {
    el.listContainer.innerHTML = `
      <div class="portfolio-cards">
        ${sorted
          .map((item) => {
            const catLabel = PORTFOLIO_CATEGORIES[item.category]?.label || 'BOX';
            const sellType = item.category === 'psa' ? 'psa' : item.category === 'single' ? 'single' : 'box';
            const compareParams = new URLSearchParams({ type: sellType, name: item.name });
            if (item.currentPrice > 0) compareParams.set(item.priceBasis === 'buyback' ? 'buyback' : 'flea', item.currentPrice);
            if (item.buyPrice > 0) compareParams.set('cost', item.buyPrice);
            const compareUrl = `./sell-compare.html?${compareParams}`;
            const pnlCls = item.pnl > 0 ? 'is-positive' : item.pnl < 0 ? 'is-negative' : '';
            return `
              <div class="pf-item-card">
                <div>
                  <div class="pf-item-name">${escapeHtml(item.name)}</div>
                  <div class="pf-item-tags">
                    <span class="badge badge-muted">${escapeHtml(catLabel)}</span>
                    <span class="kpi-meta">${escapeHtml(item.condition)} × ${item.quantity}点${item.note ? ` ／ ${escapeHtml(item.note)}` : ''}</span>
                  </div>
                  <div class="kpi-meta">取得 ${formatYen(item.buyPrice)} → 現在 ${formatYen(item.currentPrice)}（${PRICE_BASIS_LABELS[item.priceBasis]}価格${item.quantity > 1 ? `・計${formatYen(item.marketValue)}` : ''}）</div>
                </div>
                <div class="pf-item-nums">
                  <div class="pf-item-pnl ${pnlCls}">${formatYen(item.pnl, { signed: true })}</div>
                  <div class="kpi-meta">${item.costBasis > 0 ? `利回り ${formatPercent(item.roi, { signed: true })}` : '取得0円'}</div>
                </div>
                <div class="pf-item-actions">
                  <a class="btn btn-primary btn-sm" href="${compareUrl}">売却比較</a>
                  <button type="button" class="btn btn-secondary btn-sm" data-edit-item="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}を編集">編集</button>
                  <button type="button" class="btn btn-danger-outline btn-sm" data-delete-item="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}を削除">削除</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    el.listContainer.querySelectorAll('[data-edit-item]').forEach((btn) => {
      btn.addEventListener('click', () => startEdit(btn.dataset.editItem));
    });
    el.listContainer.querySelectorAll('[data-delete-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.deleteItem;
        const target = items.find((i) => i.id === id);
        if (el.editId.value === id) resetForm(true);
        commitItems(items.filter((i) => i.id !== id), `「${target?.name || 'アイテム'}」を削除しました。`);
        el.noticeUndoBtn.focus({ preventScroll: true });
      });
    });
  }

  const topItem = [...summary.items].sort((x, y) => y.pnl - x.pnl)[0];
  const isTakingProfit = topItem && topItem.pnl > 0;
  renderContextualRecommendation(el.recContainer, {
    category: isTakingProfit && topItem.priceBasis === 'buyback' ? 'buyback' : 'supplies',
    title: isTakingProfit ? '売り時を考えるときに' : 'BOXの価値を落とさない保管',
    lead: isTakingProfit
      ? `いま含み益がいちばん大きいのは「${topItem.name}」（${formatYen(topItem.pnl, { signed: true })}）です。`
      : '',
    fallbackTip: isTakingProfit
      ? '「売却比較」を押すと、フリマと買取店のどちらで売ると手取りが多いかを確認できます。相場の動きは相場ページの30日推移が参考になります。'
      : '未開封BOXは、シュリンクの破れ・角つぶれ・日焼けで査定が下がります。直射日光と湿気を避け、箱に重い物を載せずに保管しましょう。',
    links: [{ href: './market/', label: '未開封BOXの相場を見る' }],
  });

  lastShareText = `ポケカの保有リスト（計${summary.totalQuantity.toLocaleString('ja-JP')}点）\n評価額 ${formatYen(summary.totalMarketValue)}\n含み損益 ${formatYen(summary.totalPnl, { signed: true })}（利回り${formatPercent(summary.totalRoi, { signed: true })}）`;
  el.shareBtn.href = buildXShareUrl(lastShareText, buildPageUrl('portfolio.html'));
}

if (el.toggleFormBtn) {
  el.toggleFormBtn.addEventListener('click', () => {
    if (el.formPanel.hidden) {
      resetForm(false);
      openForm(false);
      el.name.focus();
    } else {
      resetForm(true);
    }
  });
}

el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const payload = {
    id: el.editId.value || newItemId(),
    name: el.name.value.trim(),
    category: el.category.value,
    condition: el.condition.value.trim() || (el.category.value === 'box' ? 'シュリンク有' : '—'),
    quantity: Math.max(1, Math.round(Number(el.quantity.value) || 1)),
    buyPrice: Math.max(0, Math.round(Number(el.buyPrice.value) || 0)),
    currentPrice: Math.max(0, Math.round(Number(el.currentPrice.value) || 0)),
    priceBasis: el.priceBasis.value === 'buyback' ? 'buyback' : 'flea',
    note: el.note.value.trim(),
  };
  if (!payload.name) return;

  const isEdit = Boolean(el.editId.value);
  const next = isEdit ? items.map((i) => (i.id === payload.id ? payload : i)) : [payload, ...items];
  resetForm(true);
  commitItems(next, `「${payload.name}」を${isEdit ? '更新' : '追加'}しました。`, { canUndo: isEdit });
});

// カテゴリに合わせて、状態の初期値と相場の種類を切り替える
const CONDITION_DEFAULTS = { box: 'シュリンク有', psa: 'PSA10', single: '美品', other: '' };
el.category.addEventListener('change', () => {
  if (Object.values(CONDITION_DEFAULTS).includes(el.condition.value.trim())) {
    el.condition.value = CONDITION_DEFAULTS[el.category.value] ?? '';
  }
  if (el.category.value === 'box') fillFromMarket();
  else el.marketHint.textContent = '';
});
el.name.addEventListener('change', fillFromMarket);
el.condition.addEventListener('change', fillFromMarket);

el.cancelEditBtn.addEventListener('click', () => resetForm(true));
el.sortSelect.addEventListener('change', render);

el.noticeCloseBtn.addEventListener('click', hideNotice);
el.noticeUndoBtn.addEventListener('click', () => {
  if (!undoItems) return;
  commitItems(undoItems, '元に戻しました。', { canUndo: false });
});

el.loadSampleBtn.addEventListener('click', () => {
  resetForm(true);
  commitItems(SAMPLE_ITEMS.map((s) => ({ ...s, id: newItemId() })), '例のデータを入れました。「全削除」でまとめて消せます。', {
    canUndo: false,
  });
});

el.refreshBtn.addEventListener('click', async () => {
  el.refreshBtn.disabled = true;
  try {
    const market = await loadMarketIndex();
    const result = applyMarketPrices(items, market.items);
    const unmatchedNote = result.unmatched.length
      ? `相場データが見つからない${result.unmatched.length}件（${result.unmatched.slice(0, 3).join('、')}${result.unmatched.length > 3 ? ' ほか' : ''}）は、そのままです。`
      : '';
    if (result.updated > 0) {
      commitItems(
        result.items,
        `未開封BOX ${result.updated}件を、${market.asOfDate}時点の買取参考高値に更新しました。${unmatchedNote}`
      );
    } else {
      showNotice(result.unchanged > 0 ? `すでに最新の相場です。${unmatchedNote}` : `更新できるBOXがありませんでした。${unmatchedNote}`);
    }
  } catch {
    showNotice('相場を読み込めませんでした。通信状況を確かめて、もう一度お試しください。');
  } finally {
    el.refreshBtn.disabled = false;
  }
});

el.exportCsvBtn.addEventListener('click', () => {
  const csv = `\uFEFF${portfolioToCsv(items)}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  a.download = `tcg-portfolio-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(el.copyToast, 'CSVを保存しました');
});

/** CSVや相場ページから読んだアイテムを、重複を除いて追加する */
function importItems(incoming, sourceLabel) {
  const merged = mergePortfolioItems(items, incoming);
  if (merged.added === 0) {
    showNotice(`${sourceLabel}の${incoming.length}件は、すべて登録済みでした。`);
    return;
  }
  commitItems(
    merged.items,
    `${sourceLabel}から${merged.added}件を追加しました。${merged.skipped > 0 ? `同じ内容の${merged.skipped}件は除きました。` : ''}`
  );
}

el.importCsvBtn.addEventListener('click', () => el.importCsvInput.click());
el.importCsvInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  let imported = [];
  try {
    imported = parsePortfolioCsv(decodeCsvBuffer(await file.arrayBuffer()));
  } catch {
    imported = [];
  }
  if (imported.length > 0) {
    importItems(imported.map((i) => ({ ...i, id: newItemId() })), 'CSV');
  } else {
    showNotice('読み込めるデータがありませんでした。1行目に「商品名・数量・購入単価・現在相場」などの見出しがあるCSVを選んでください。');
  }
  e.target.value = '';
});

el.clearAllBtn.addEventListener('click', () => {
  if (items.length === 0) return;
  if (!window.confirm(`登録済みの${items.length}件をすべて削除しますか？`)) return;
  resetForm(true);
  commitItems([], '保有リストをすべて削除しました。');
});

el.copyBtn.addEventListener('click', () => copyTextWithToast(`${lastShareText}\n${buildPageUrl('portfolio.html')}`, el.copyToast));

/** 相場ページの「BOX管理に取り込む」から来たときの処理 */
async function importFromMarketPage() {
  if (new URLSearchParams(window.location.search).get('import') !== 'market') return;
  window.history.replaceState(null, '', window.location.pathname);
  try {
    const market = await loadMarketIndex();
    const incoming = holdingsToPortfolioItems(loadJsonState(MARKET_HOLDINGS_KEY), market.items);
    if (incoming.length === 0) {
      showNotice('相場ページで入力した箱数が見つかりませんでした。');
      return;
    }
    // 同じBOXを取り込み直したときは、二重に足さず箱数と相場だけを新しくする
    const byName = new Map(incoming.map((i) => [i.name, i]));
    const isSameBox = (i) => i.category === 'box' && i.condition === 'シュリンク有' && byName.has(i.name);
    const updatedNames = new Set();
    const next = items.map((i) => {
      if (!isSameBox(i) || updatedNames.has(i.name)) return i;
      updatedNames.add(i.name);
      const source = byName.get(i.name);
      return { ...i, quantity: source.quantity, currentPrice: source.currentPrice, priceBasis: 'buyback' };
    });
    const added = incoming.filter((i) => !updatedNames.has(i.name)).map((i) => ({ ...i, id: newItemId() }));
    commitItems(
      [...added, ...next],
      `相場ページから取り込みました（追加${added.length}件・更新${updatedNames.size}件）。取得単価には定価を仮で入れています。`
    );
  } catch {
    showNotice('相場を読み込めなかったため、取り込めませんでした。もう一度お試しください。');
  }
}

/** 入力候補は相場データのBOX名を使う（読み込めないときは固定の候補） */
renderNameOptions(POPULAR_POKECA_BOXES);
loadMarketIndex()
  .then((market) => renderNameOptions(market.items.map((i) => i.name)))
  .catch(() => {});

render();
importFromMarketPage();
