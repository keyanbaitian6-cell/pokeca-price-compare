import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMarketItem,
  searchMarketItems,
  marketPriceFor,
  applyMarketPrices,
  holdingsToPortfolioItems,
} from '../js/market-data.js';

const items = [
  { id: 'a', name: 'ポケモンカード151', set_code: 'SV2a', high_yen: 30000, no_shrink_high_yen: 25000, msrp_yen: 5800 },
  { id: 'b', name: 'テラスタルフェスex', set_code: 'SV8a', high_yen: 14000, no_shrink_high_yen: null, msrp_yen: null },
];

test('BOX名の表記ゆれを吸収して照合する', () => {
  assert.equal(findMarketItem(items, '１５１ BOX').id, 'a');
  assert.equal(findMarketItem(items, 'てらすたるふぇすEX　シュリンク有り').id, 'b');
  assert.equal(findMarketItem(items, 'テラスタル'), null);
  assert.equal(findMarketItem(items, ''), null);
});

test('検索は名前の一部と型番で見つかる', () => {
  assert.deepEqual(searchMarketItems(items, 'フェス').map((i) => i.id), ['b']);
  assert.deepEqual(searchMarketItems(items, 'sv2A').map((i) => i.id), ['a']);
  assert.deepEqual(searchMarketItems(items, 'ない名前'), []);
});

test('シュリンク無しのBOXには、シュリンク無しの相場だけを使う', () => {
  assert.equal(marketPriceFor(items[0], 'シュリンク有'), 30000);
  assert.equal(marketPriceFor(items[0], 'シュリンク無'), 25000);
  assert.equal(marketPriceFor(items[1], 'シュリンクなし'), null);
});

test('相場の反映は未開封BOXだけを更新し、見つからない商品は元の金額を残す', () => {
  const holdings = [
    { name: '151', category: 'box', condition: 'シュリンク有', currentPrice: 1 },
    { name: '151', category: 'psa', condition: 'PSA10', currentPrice: 2 },
    { name: '存在しないBOX', category: 'box', condition: '', currentPrice: 3 },
  ];
  const res = applyMarketPrices(holdings, items);
  assert.deepEqual(res.items.map((i) => i.currentPrice), [30000, 2, 3]);
  assert.equal(res.updated, 1);
  assert.deepEqual(res.unmatched, ['存在しないBOX']);
  assert.equal(applyMarketPrices(res.items, items).updated, 0);
});

test('相場ページの箱数を保有リストに変換する', () => {
  const converted = holdingsToPortfolioItems({ a: 2, b: 0, none: 5 }, items);
  assert.equal(converted.length, 1);
  assert.equal(converted[0].quantity, 2);
  assert.equal(converted[0].priceBasis, 'buyback');
});
