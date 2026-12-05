// くふう トクバイからチラシ画像と期間を取ってくる。
// 店舗ページ:  https://tokubai.co.jp/<チェーン名>/<店舗ID>
// チラシ:      https://tokubai.co.jp/<チェーン名>/<店舗ID>/leaflets/<チラシID>
// 印刷用:      https://tokubai.co.jp/<店舗ID>/leaflets/<チラシID>/print  (原寸画像が1枚だけ載っている)
import { getText } from './http.mjs';

const BASE = 'https://tokubai.co.jp';

export function storeUrl(store) {
  return `${BASE}/${encodeURIComponent(store.tokubai.chain)}/${store.tokubai.shopId}`;
}

// 店舗ページのHTMLから、この店のチラシIDを出てきた順に重複なしで取り出す
export function parseLeafletIds(html, shopId) {
  const re = new RegExp(`/${shopId}/leaflets/(\\d+)`, 'g');
  const ids = [];
  for (const m of html.matchAll(re)) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}

// 印刷用ページのHTMLから原寸画像のURLを取り出す
export function parsePrintImage(html) {
  const m = html.replace(/&amp;/g, '&').match(/https:\/\/image\.tokubai\.co\.jp\/images\/bargain_office_leaflets\/o=true\/\d+\.(?:jpe?g|png|webp)(?:\?[^"'\s<>]*)?/);
  return m ? m[0] : null;
}

const pad = (n) => String(n).padStart(2, '0');

// 「2026年12月5日〜7日まで」「2026年12月5日限り」「2026年11月30日〜12月31日まで」「2026年12月4日〜2027年1月5日まで」
export function parsePeriod(text) {
  const m = text.match(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s*[〜~～-]\s*(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日)?\s*(?:まで|限り)/);
  if (!m) return null;
  const [, y1, mo1, d1, y2, mo2, d2] = m;
  const from = `${y1}-${pad(mo1)}-${pad(d1)}`;
  if (!d2) return { from, to: from };
  const toYear = y2 || (mo2 && Number(mo2) < Number(mo1) ? Number(y1) + 1 : y1);
  const to = `${toYear}-${pad(mo2 || mo1)}-${pad(d2)}`;
  return { from, to };
}

// HTMLから文字だけを取り出す(AIに渡す用)
export function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

// 店のチラシ一覧(期間と画像URL)を返す。終わったチラシは除く。
export async function listLeaflets(store, { today, maxLeaflets = 4 }) {
  const shopHtml = await getText(storeUrl(store));
  const ids = parseLeafletIds(shopHtml, store.tokubai.shopId);
  const leaflets = [];
  for (const id of ids) {
    if (leaflets.length >= maxLeaflets) break;
    const pageUrl = `${storeUrl(store)}/leaflets/${id}`;
    const page = await getText(pageUrl);
    const period = parsePeriod(page);
    if (period && period.to < today) continue;
    const print = await getText(`${BASE}/${store.tokubai.shopId}/leaflets/${id}/print`);
    const image = parsePrintImage(print);
    if (!image) continue;
    leaflets.push({ id, url: pageUrl, image, from: period?.from || null, to: period?.to || null });
  }
  return { leaflets, shopText: htmlToText(shopHtml) };
}
