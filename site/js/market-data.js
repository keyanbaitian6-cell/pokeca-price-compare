/**
 * トレカ損益ラボ — 日次の匿名相場インデックス（market/data/market_index.json）の読み取り専用ヘルパー
 *
 * 公開済みの匿名集計値（参考高値・中央値・掲載店数）だけを使い、店舗名や店舗別価格は扱わない。
 * JSON は毎日自動更新されるため、項目が欠けていても落ちないように読む。
 */

const DATA_URL = new URL('../market/data/market_index.json', import.meta.url);

/** 相場ページ（market/app.js）が保有BOX数を保存しているキー */
export const MARKET_HOLDINGS_KEY = 'pokeca_market_holdings_v1';

let cachedRequest = null;

/** 相場JSONを1回だけ取得する。失敗したら次の呼び出しで再試行できるようにする */
export function loadMarketIndex() {
  if (!cachedRequest) {
    cachedRequest = fetch(DATA_URL, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((payload) => ({
        asOfDate: String(payload.as_of_date || ''),
        summary: payload.summary || {},
        highlights: payload.highlights || {},
        items: (Array.isArray(payload.items) ? payload.items : []).filter(
          (item) => item && item.name && Number(item.high_yen) > 0
        ),
      }))
      .catch((err) => {
        cachedRequest = null;
        throw err;
      });
  }
  return cachedRequest;
}

/** 表記揺れ（全角半角・ひらがな・空白・「BOX」等）を除いた照合用の名前 */
export function normalizeBoxName(name) {
  const base = String(name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/é/g, 'e')
    .replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/[\s・×&!！?？「」『』【】()（）[\]／/,、。\-‐–—]/g, '');
  const stripped = base
    .replace(/^(ポケモンカードゲーム|ポケモンカード|強化拡張パック|拡張パック|ハイクラスパック)+(?=.)/, '')
    .replace(/^ポケモンgo/, 'pokemongo')
    .replace(/(未開封|シュリンク(有リ|有|付キ|付|アリ)?)/g, '')
    .replace(/(box|ボックス)$/, '');
  return stripped || base;
}

/** 商品名が一致する相場データを1件返す。あいまいなとき（部分一致が複数）は null */
export function findMarketItem(items, name) {
  const key = normalizeBoxName(name);
  if (!key) return null;
  return (
    items.find((item) => normalizeBoxName(item.name) === key || normalizeBoxName(item.id) === key) || null
  );
}

/** 検索語を含むBOXを返す（名前・型番）。前方一致を優先する */
export function searchMarketItems(items, query, limit = 8) {
  const key = normalizeBoxName(query);
  if (!key) return [];
  return items
    .map((item, order) => {
      const name = normalizeBoxName(item.name);
      const code = String(item.set_code || '').toLowerCase();
      let rank = -1;
      if (name === key || code === key) rank = 0;
      else if (name.startsWith(key) || code.startsWith(key)) rank = 1;
      else if (name.includes(key)) rank = 2;
      return { item, order, rank };
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** 状態に合った参考買取価格。シュリンク無の相場がなければ null */
export function marketPriceFor(item, condition = '') {
  if (/シュリンク(無|なし|ナシ)/.test(String(condition).normalize('NFKC'))) {
    return Number(item.no_shrink_high_yen) > 0 ? Number(item.no_shrink_high_yen) : null;
  }
  return Number(item.high_yen);
}

/** 保有リストの未開封BOXを、最新の買取参考高値に更新する */
export function applyMarketPrices(portfolioItems, marketItems) {
  let updated = 0;
  let unchanged = 0;
  const unmatched = [];
  const items = portfolioItems.map((item) => {
    if (item.category !== 'box') return item;
    const found = findMarketItem(marketItems, item.name);
    const price = found ? marketPriceFor(found, item.condition) : null;
    if (price === null) {
      unmatched.push(item.name);
      return item;
    }
    if (price === item.currentPrice && item.priceBasis === 'buyback') {
      unchanged += 1;
      return item;
    }
    updated += 1;
    return { ...item, currentPrice: price, priceBasis: 'buyback' };
  });
  return { items, updated, unchanged, unmatched };
}

/** 相場ページで入力した保有BOX数を、保有リストの形式に変換する */
export function holdingsToPortfolioItems(holdings, marketItems) {
  return Object.entries(holdings || {}).flatMap(([id, qty]) => {
    const item = marketItems.find((i) => i.id === id);
    const quantity = Math.floor(Number(qty) || 0);
    if (!item || quantity < 1) return [];
    return [
      {
        name: item.name,
        category: 'box',
        condition: 'シュリンク有',
        quantity: Math.min(9999, quantity),
        buyPrice: Number(item.msrp_yen) || 0,
        currentPrice: Number(item.high_yen),
        priceBasis: 'buyback',
        note: Number(item.msrp_yen) ? '取得単価は定価を仮入力' : '',
      },
    ];
  });
}
