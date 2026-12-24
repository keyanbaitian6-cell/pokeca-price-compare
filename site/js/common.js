/**
 * トレカ損益ラボ — 共通UI・スティッキー結果バー・収益化レンダラー
 */
import {
  SITE_CONFIG,
  ADSENSE_CONFIG,
  hasActiveAffiliateLinks,
  getActiveOffers,
  getTrackingPixelUrl,
} from './monetization.js';
import { MAX_YEN } from './calculators.js';

export function formatYen(value, { signed = false } = {}) {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n).toLocaleString('ja-JP');
  if (n < 0) return `-${abs}円`;
  if (signed && n > 0) return `+${abs}円`;
  return `${abs}円`;
}

export function formatPercent(value, { signed = false, digits = 1 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const fixed = Math.abs(n).toFixed(digits);
  if (n < 0) return `-${fixed}%`;
  if (signed && n > 0) return `+${fixed}%`;
  return `${fixed}%`;
}

/** 0.07 → "7"、0.095 → "9.5"（7.000000000000001 のような誤差を出さない） */
export function formatRate(rate) {
  return String(Number((Number(rate) * 100).toFixed(2)));
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 共通ヘッダー・ツールタブ・PR表記・フッター・問い合わせ先・AdSense制御を初期化
 */
export function initCommonChrome(activePageId) {
  const prBar = document.getElementById('prDisclosureBar');
  if (prBar) {
    prBar.hidden = !hasActiveAffiliateLinks();
  }

  document.querySelectorAll('.tool-tab-link, .site-nav .nav-link').forEach((link) => {
    const isMatch =
      link.dataset.page === activePageId ||
      (activePageId === 'sell-compare' && link.dataset.page === 'home');
    if (isMatch) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });

  document.querySelectorAll('[data-site-operator]').forEach((el) => {
    el.textContent = SITE_CONFIG.operatorName;
  });
  document.querySelectorAll('[data-site-updated]').forEach((el) => {
    el.textContent = SITE_CONFIG.lastUpdated;
  });
  document.querySelectorAll('[data-x-link]').forEach((el) => {
    if (SITE_CONFIG.xHandle) {
      const cleanHandle = SITE_CONFIG.xHandle.replace(/^@/, '');
      el.href = `https://x.com/${cleanHandle}`;
      el.textContent = `X（@${cleanHandle}）`;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  });

  document.querySelectorAll('[data-x-row]').forEach((el) => {
    el.hidden = !SITE_CONFIG.xHandle;
  });

  document.querySelectorAll('[data-contact-link]').forEach((el) => {
    if (SITE_CONFIG.contactUrl) el.href = SITE_CONFIG.contactUrl;
  });

  initNumberInputs();
  initAccordions();
  initAdSenseSlots();
}

/** 詳細設定は、入力欄の下に余白があるPCでだけ最初から開く */
function initAccordions() {
  if (!window.matchMedia('(min-width: 901px)').matches) return;
  document.querySelectorAll('.settings-accordion[data-open-on-desktop]').forEach((el) => {
    el.open = true;
  });
}

function numberInputError(input) {
  if (input.validity.badInput) return '数字で入力してください';
  if (input.value === '') return '';
  const value = Number(input.value);
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? MAX_YEN : Number(input.max);
  if (value < min) return min > 0 ? `${min}以上で入力してください` : 'マイナスは入力できません';
  if (value > max) return `上限は${max.toLocaleString('ja-JP')}です`;
  return '';
}

/**
 * 数値入力の共通ふるまい
 * - 大きい入力欄は、タップしたら全選択（消してから打ち直す手間をなくす）
 * - ホイール操作で値が勝手に変わるのを防ぐ
 * - マイナスや上限超えは、理由を入力欄のすぐ下に表示する
 */
function initNumberInputs() {
  document.addEventListener('focusin', (e) => {
    if (e.target.matches?.('input[type="number"]')) e.target.select();
  });
  document.addEventListener(
    'wheel',
    (e) => {
      if (e.target === document.activeElement && e.target.matches?.('input[type="number"]')) e.target.blur();
    },
    { passive: true }
  );
  document.addEventListener('input', (e) => {
    const input = e.target;
    if (!input.matches?.('input[type="number"]')) return;
    const box = input.closest('.input-box');
    if (!box) return;
    const message = numberInputError(input);
    let note = box.nextElementSibling?.classList.contains('field-error') ? box.nextElementSibling : null;
    if (!message) {
      note?.remove();
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      return;
    }
    if (!note) {
      note = document.createElement('p');
      note.className = 'field-error';
      note.id = `${input.id || `num-${Math.random().toString(36).slice(2, 8)}`}-error`;
      box.after(note);
    }
    note.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', note.id);
  });
}

/**
 * モバイル用スティッキーボトム結果バー（判定カードが画面外にスクロールされた時だけ自動出現）
 */
export function bindStickyMobileBar({ targetEl, barEl, scrollToSelector }) {
  if (!targetEl || !barEl || typeof IntersectionObserver === 'undefined') return;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      barEl.classList.toggle('is-visible', !entry.isIntersecting);
      if (jumpBtn) jumpBtn.textContent = entry.boundingClientRect.top > 0 ? '結果へ ↓' : '結果へ ↑';
    },
    { threshold: 0.15 }
  );
  const jumpBtn = barEl.querySelector('[data-sticky-jump]');
  observer.observe(targetEl);

  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => {
      const dest = scrollToSelector ? document.querySelector(scrollToSelector) : targetEl;
      if (dest) {
        scrollToEl(dest);
      }
    });
  }
}

/** 動きを減らす設定の人には、アニメーションなしで移動する */
export function scrollToEl(el, block = 'start') {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block });
}

function initAdSenseSlots() {
  const slots = document.querySelectorAll('[data-ad-slot]');
  if (!ADSENSE_CONFIG.enabled || !ADSENSE_CONFIG.clientId) {
    slots.forEach((slot) => {
      slot.hidden = true;
    });
    return;
  }

  if (!document.querySelector('script[data-adsense-loader]')) {
    const script = document.createElement('script');
    script.async = true;
    script.dataset.adsenseLoader = 'true';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADSENSE_CONFIG.clientId)}`;
    script.crossOrigin = 'anonymous';
    document.head.appendChild(script);
  }

  slots.forEach((slotEl) => {
    const slotKey = slotEl.dataset.adSlot;
    const slotId = ADSENSE_CONFIG.slots[slotKey];
    if (!slotId) {
      slotEl.hidden = true;
      return;
    }
    slotEl.hidden = false;
    slotEl.innerHTML = `
      <div class="ad-label">スポンサーリンク</div>
      <ins class="adsbygoogle"
           style="display:block"
           data-ad-client="${escapeHtml(ADSENSE_CONFIG.clientId)}"
           data-ad-slot="${escapeHtml(slotId)}"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
    `;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // AdSense script still loading
    }
  });
}

const AD_LINK_ATTRS = 'target="_blank" rel="sponsored nofollow noopener"';
const KIT_ICONS_URL = new URL('../assets/kit-icons.svg', import.meta.url).pathname;
const AMAZON_DISCLOSURE = `Amazon のアソシエイトとして、${SITE_CONFIG.operatorName}は適格販売により収入を得ています。`;

/** Amazonの用品1件。行のどこを押しても商品を開ける */
function kitItemHtml({ name, note, icon, url }) {
  return `
    <li>
      <a class="kit-item" href="${escapeHtml(url)}" ${AD_LINK_ATTRS}>
        <svg class="kit-icon" aria-hidden="true"><use href="${KIT_ICONS_URL}#${escapeHtml(icon)}"></use></svg>
        <span class="kit-body"><span class="kit-name">${escapeHtml(name)}</span><span class="kit-note">${escapeHtml(note)}</span></span>
        <span class="kit-cta">Amazon<span class="kit-cta-verb">で見る</span><span aria-hidden="true"> ↗</span></span>
      </a>
    </li>`;
}

/** 買取サービスなど、ASPの案件1件 */
function offerHtml(offer) {
  const pixelUrl = getTrackingPixelUrl(offer);
  return `
      <div class="rec-item">
        <div class="rec-item-body">
          <h4>${escapeHtml(offer.title)} <span class="badge badge-gold">${escapeHtml(offer.badge)}</span></h4>
          <p>${escapeHtml(offer.description)}</p>
        </div>
        <a class="btn btn-primary btn-sm" href="${escapeHtml(offer.url)}" ${AD_LINK_ATTRS}>
          ${escapeHtml(offer.ctaText)}<span aria-hidden="true"> ↗</span>
        </a>${pixelUrl ? `<img class="aff-pixel" src="${escapeHtml(pixelUrl)}" width="1" height="1" alt="" border="0">` : ''}
      </div>`;
}

/**
 * 計算結果に応じた文脈連動おすすめ枠
 * - category：買取サービスなどの案件
 * - kit：Amazonの用品（getAmazonKit などの結果）。案件より控えめな、1行ずつの一覧で出す
 * - fallbackTip：案件がないときに出す実用ヒント
 * - 広告が1つでもあれば「PR・広告」、Amazonの用品があればアソシエイトの表示文を出す
 */
export function renderContextualRecommendation(
  container,
  { category = '', kit = [], kitTitle = '', title, lead = '', fallbackTip = '', links = [] }
) {
  if (!container) return;
  const offers = getActiveOffers(category);
  const supplies = kit.filter(Boolean);
  const html = `
      <div class="rec-head">
        <h3 class="rec-title">${escapeHtml(title)}</h3>
        ${offers.length || supplies.length ? '<span class="pr-tag">PR・広告</span>' : ''}
      </div>
      ${lead ? `<p class="rec-tip rec-lead">${escapeHtml(lead)}</p>` : ''}
      ${!offers.length && fallbackTip ? `<p class="rec-tip">${escapeHtml(fallbackTip)}</p>` : ''}
      ${offers.length ? `<div class="rec-list">${offers.map(offerHtml).join('')}</div>` : ''}
      ${
        supplies.length
          ? `${kitTitle ? `<p class="kit-title">${escapeHtml(kitTitle)}</p>` : ''}<ul class="kit-list">${supplies.map(kitItemHtml).join('')}</ul>
      <p class="kit-disclosure">${escapeHtml(AMAZON_DISCLOSURE)}</p>`
          : ''
      }
      ${
        links.length
          ? `<div class="rec-links">${links
              .map((l) => `<a class="btn btn-secondary btn-sm" href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`)
              .join('')}</div>`
          : ''
      }
    `;
  // 入力のたびに作り直すと、押そうとしたボタンが消えるため、内容が変わったときだけ描き直す
  if (container._recHtml !== html) {
    container._recHtml = html;
    container.innerHTML = html;
  }
}

/** 計算条件つきの公開URL。開いた人にも同じ計算結果が表示される */
export function buildPageUrl(pagePath = '', params = {}) {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  ).toString();
  return `${SITE_CONFIG.siteUrl.replace(/\/$/, '')}/${pagePath.replace(/^\//, '')}${query ? `?${query}` : ''}`;
}

/** Xの文字数の数え方（全角2・半角1）で、上限に収まるよう末尾を省略する */
export function trimForX(text, limit) {
  let width = 0;
  let out = '';
  for (const ch of text) {
    width += ch.codePointAt(0) <= 0x10ff ? 1 : 2;
    if (width > limit) return `${out.slice(0, -1)}…`;
    out += ch;
  }
  return out;
}

export function buildXShareUrl(text, url) {
  const suffix = `${SITE_CONFIG.xHandle ? `\n@${SITE_CONFIG.xHandle.replace(/^@/, '')}` : ''}\n#ポケカ #トレカ損益ラボ`;
  // 上限280から、URL（23）・改行・タグの分を除いた幅に本文を収める
  const body = trimForX(text, 280 - 24 - suffix.length * 2);
  const params = new URLSearchParams({ text: `${body}${suffix}`, url });
  return `https://x.com/intent/post?${params.toString()}`;
}

function copyWithTextarea(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}

export async function copyTextWithToast(text, toastEl) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    // アプリ内ブラウザ等でクリップボードAPIが拒否された場合の予備
    ok = copyWithTextarea(text);
  }
  showToast(toastEl, ok ? 'コピーしました' : 'コピーできませんでした');
  return ok;
}

export function showToast(toastEl, message, duration = 4000) {
  if (!toastEl) return;
  toastEl.textContent = message;
  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(() => {
    toastEl.textContent = '';
  }, duration);
}

export function saveJsonState(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export function loadJsonState(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
