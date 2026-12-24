/**
 * トレカ損益ラボ — 収益化・広告・運営設定ファイル
 * ============================================================
 * 【収益化の始め方（APIキー・課金一切不要）】
 * 1. A8.net / もしもアフィリエイト / afb / Amazonアソシエイトに登録し、
 *    提携した案件のURLを下の AFFILIATE_OFFERS の `url` に貼り付けてください。
 * 2. `url` を設定した項目だけ自動でボタンが表示され、景品表示法（ステマ規制）対応の
 *    「PR（広告）」表記も自動で有効化されます。
 * 3. Amazonの用品リンクは、下の AMAZON_TRACKING_ID と AMAZON_SUPPLIES で管理します。
 * 4. Google AdSense 審査通過後は ADSENSE_CONFIG.enabled を true にして
 *    clientId と各 slotId を入力するだけで広告枠が表示されます。
 *
 * 詳しい手順はリポジトリ直下の MONETIZATION_GUIDE.md を参照してください。
 */

export const SITE_CONFIG = {
  siteName: 'トレカ損益ラボ',
  siteTagline: 'ポケカ・トレカ売却＆投資の無料計算ツール集',
  siteUrl: 'https://keyanbaitian6-cell.github.io/pokeca-price-compare',
  operatorName: 'トレカ損益ラボ運営',
  xHandle: '', // 例: '@your_x_handle'（設定するとフッターとシェア文に反映）
  contactUrl: '', // 例: 'https://forms.gle/xxxxx'（GoogleフォームやXプロフィールURL）
  lastUpdated: '2026-12-23',
};

export const ADSENSE_CONFIG = {
  enabled: false, // 審査通過後に true へ変更
  clientId: '', // 例: 'ca-pub-1234567890123456'
  slots: {
    topBanner: '',
    midContent: '',
    bottomBanner: '',
  },
};

/**
 * Amazonアソシエイトのトラッキング ID
 * - 空にすると、相場ページのAmazonのリンクとPR表記はすべて消える
 * - このサイトのURLを、アソシエイト・セントラルの「ウェブサイトとモバイルアプリの一覧」に
 *   登録してから公開する（登録していないサイトには掲載できない）
 */
export const AMAZON_TRACKING_ID = 'pokeadd-22';

/** 商品ページへのリンク */
const amazonProduct = (asin) => `https://www.amazon.co.jp/dp/${asin}/ref=nosim?tag=${AMAZON_TRACKING_ID}`;
/** 検索結果へのリンク。商品の入れ替わりや在庫切れがあっても、リンク切れにならない */
const amazonSearch = (keyword) => `https://www.amazon.co.jp/s?k=${encodeURIComponent(keyword)}&tag=${AMAZON_TRACKING_ID}`;

/** 相場表の下に出す、BOXの保管と発送に使う用品。価格・レビュー・星の数は載せない */
const AMAZON_SUPPLIES = [
  { name: '未開封BOX用ケース', icon: 'box', note: '売るまでの保管に。拡張パックなどのBOX用', url: amazonProduct('B0BS226SYW') },
  { name: 'トレカドライボックス', icon: 'dry', note: '湿度計と、くり返し使える乾燥剤つき', url: amazonSearch('ナカバヤシ トレカドライボックス 27L TKB-27L') },
  { name: '緩衝材（プチプチ）', icon: 'bubble', note: '送るときに、角とシュリンクを守る', url: amazonSearch('プチプチ 緩衝材 ロール 幅30cm') },
];

export function getAmazonKit() {
  return AMAZON_TRACKING_ID ? AMAZON_SUPPLIES : [];
}

/** 選んだBOXの、Amazonでの出品価格を確かめるリンク */
export function getAmazonBoxPrice(boxName) {
  const name = String(boxName || '').trim();
  if (!AMAZON_TRACKING_ID || !name) return null;
  const prefix = /ポケモンカード|カードゲーム/.test(name) ? '' : 'ポケモンカードゲーム ';
  const suffix = /BOX|ボックス/.test(name) ? '' : ' BOX';
  return {
    name: `${name}の出品価格`,
    icon: 'tag',
    note: '売値の参考に。売れた価格ではありません',
    url: amazonSearch(`${prefix}${name}${suffix}`),
  };
}

/**
 * 文脈連動アフィリエイト案件設定
 * ユーザーの計算結果（「買取店が得」「フリマが得」「PSA提出が得」等）に応じて
 * 最も成約率の高いカテゴリのカードを自動表示します。
 *
 * url が空文字（''）の間はアフィリエイトリンクを出さず、クリーンな実用ガイドのみ表示します。
 * A8.net の広告コードは、<a> の href を url に、<img> の src を pixelUrl に貼ります。
 * 広告コードはサイトごとに発行されるため、本サイト（tcg-profit-lab）のものを使い回しません。
 */
export const AFFILIATE_OFFERS = {
  buyback: [
    {
      title: 'トレカ専門の宅配買取でまとめて現金化',
      badge: '宅配で完結',
      description: '出品や値下げ交渉をせずに売れます。BOXや高額シングルを箱に詰めて送ると、査定を受けられます。送料・返送料の条件は、申し込む前に確かめてください。',
      ctaText: '宅配買取の査定をチェック',
      url: '', // ← A8.net / もしも等のトレカ宅配買取（トレトク・カイトリワールド等）のリンクを貼る
      provider: 'A8.net / もしもアフィリエイト等',
    },
    {
      title: 'まとめ売り・ノーマルカード込みの一括買取',
      badge: 'まとめ売り向き',
      description: 'フリマで1枚ずつ売ると送料負けするカードや余剰サプライも、専門買取なら一括で整理できます。',
      ctaText: '買取キャンペーンを見る',
      url: '', // ← 2つ目の買取ASPリンク
      provider: 'ASP案件枠',
    },
  ],

  supplies: [
    {
      title: 'フリマ発送トラブル防止・梱包スターターセット',
      badge: '評価アップ',
      description: '折れ・濡れ対策の硬質ローダー、OPP袋、プチプチ封筒。まとめて買うと、1回あたりの梱包費を抑えられます。',
      ctaText: '定番の梱包資材を見る',
      url: '', // ← Amazonアソシエイト / Yahoo!ショッピング等のアフィリエイトリンク
      provider: 'Amazonアソシエイト等',
    },
    {
      title: '未開封BOX専用 UVカット保護ローダー',
      badge: 'シュリンク保護',
      description: '角のつぶれやシュリンクの破れは、査定が下がる原因になります。長く保管するときや、発送前の保護に使う専用ケースです。',
      ctaText: 'BOX保護ローダーを探す',
      url: '', // ← Amazonアソシエイト等のリンク
      provider: 'Amazonアソシエイト等',
    },
  ],

  psa: [
    {
      title: 'PSA提出の必須アイテム（カードセーバー1＋スリーブ）',
      badge: '提出規格対応',
      description: 'PSAへの提出で使う、セミリジッドホルダー（カードセーバー1）と透明スリーブ。まとめて買うと、1枚あたりの費用を抑えられます。',
      ctaText: 'PSA提出用サプライを見る',
      url: '', // ← Amazonアソシエイト等のリンク
      provider: 'Amazonアソシエイト等',
    },
    {
      title: 'PSA鑑定代行・梱包サポートサービス',
      badge: '初心者でも安心',
      description: '英語での申請手続きや保険手配が不安な場合は、国内の鑑定代行サービスを比較検討するのも一手です。',
      ctaText: '鑑定代行プランを確認する',
      url: '', // ← 鑑定代行 / トレカ系ASPリンク
      provider: 'ASP案件枠',
    },
  ],

  oripa: [
    {
      title: '還元率・総口数が明記されたオンラインオリパを比較',
      badge: '透明性重視',
      description: 'オリパを引くなら「総口数・残り口数・最低保証」が明示されている大手サイトを選ぶのが鉄則です。',
      ctaText: '大手オンラインオリパを見る',
      url: '', // ← オンラインオリパ系高単価ASPリンク（DOPA / Clove / 日本トレカセンター等）
      provider: '高単価ASP案件枠',
    },
    {
      title: '引き当てた高額カードをすぐ現金化したい場合',
      badge: '出口戦略',
      description: '当たったカードは、買取とフリマの手取りを比べてから売ると、売り急ぎの損を避けられます。',
      ctaText: '宅配買取の相場を見る',
      url: '', // ← トレカ買取ASPリンク
      provider: 'ASP案件枠',
    },
  ],
};

/**
 * 設定済みの有効なアフィリエイト案件が存在するか判定（ステマ規制のPR表記自動制御に使用）
 */
export function hasActiveAffiliateLinks() {
  return Boolean(AMAZON_TRACKING_ID) || Object.keys(AFFILIATE_OFFERS).some((category) => getActiveOffers(category).length > 0);
}

/**
 * 指定カテゴリの有効な案件を取得
 */
export function getActiveOffers(category) {
  const list = AFFILIATE_OFFERS[category] || [];
  return list.filter((offer) => typeof offer.url === 'string' && offer.url.trim().startsWith('http'));
}

/** 計測用 1x1 画像の URL。https のみ許可し、未設定・不正な値は空文字を返す */
export function getTrackingPixelUrl(offer) {
  const raw = offer && typeof offer.pixelUrl === 'string' ? offer.pixelUrl.trim() : '';
  return raw.startsWith('https://') ? raw : '';
}
