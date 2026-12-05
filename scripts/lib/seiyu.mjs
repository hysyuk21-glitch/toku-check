// 西友の公式サイトからチラシ画像を取ってくる。
// https://www.seiyu.co.jp/flyer/chirashi/ にエリア別の大きな画像が載っていて、
// 画像ごとに対象店舗の一覧が書かれている。店名を含むブロックの画像を選ぶ。
import { getText } from './http.mjs';

const PAGE = 'https://www.seiyu.co.jp/flyer/chirashi/';

export function pickSeiyuImages(html, keyword) {
  const re = /(?:https:\/\/www\.seiyu\.co\.jp)?\/assets\/images\/flyer_week(\d{6})_([a-z]+)_(\d+)\.(?:jpe?g|png|webp)/g;
  const hits = [...html.matchAll(re)];
  const out = [];
  let prev = 0;
  for (const m of hits) {
    const block = html.slice(prev, m.index);
    prev = m.index + m[0].length;
    const url = m[0].startsWith('http') ? m[0] : `https://www.seiyu.co.jp${m[0]}`;
    const text = block.replace(/<[^>]*$/, '').replace(/<[^>]+>/g, ' ');
    // 「／行徳／」のように区切られた店名一覧の中に完全一致で含まれるか
    const names = text.split(/[／/\s、,]+/).map((s) => s.trim());
    if (names.includes(keyword) && !out.some((o) => o.image === url)) {
      out.push({ id: `seiyu-${m[1]}-${m[2]}-${m[3]}`, image: url, week: m[1], area: m[2] });
    }
  }
  return out;
}

export async function listSeiyuLeaflets(store) {
  const html = await getText(PAGE);
  const found = pickSeiyuImages(html, store.official.keyword);
  return found.map((f) => ({ ...f, url: PAGE, from: null, to: null }));
}
