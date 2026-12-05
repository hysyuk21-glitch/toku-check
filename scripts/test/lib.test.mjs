import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { parseLeafletIds, parsePrintImage, parsePeriod, htmlToText } from '../lib/tokubai.mjs';
import { pickSeiyuImages } from '../lib/seiyu.mjs';
import { tileGrid, makeTiles } from '../lib/tiles.mjs';
import { priceInTax, parseSize, unitPrice, normalizeItems } from '../lib/normalize.mjs';
import { encryptJson, decryptJson } from '../lib/crypto.mjs';
import { updateHistory } from '../lib/history.mjs';

test('トクバイ: チラシIDを順番どおり重複なしで取り出す', () => {
  const html = '<a href="/%E3%83%9E/3523/leaflets/109777930">a</a><a href="/%E3%83%9E/3523/leaflets/109777827"></a><a href="/x/3523/leaflets/109777930"></a><a href="/x/9999/leaflets/1"></a>';
  assert.deepEqual(parseLeafletIds(html, '3523'), ['109777930', '109777827']);
});

test('トクバイ: 印刷ページから原寸画像URL', () => {
  const html = '<img src="https://image.tokubai.co.jp/images/bargain_office_leaflets/o=true/9921966.jpg?1796349347">';
  assert.equal(parsePrintImage(html), 'https://image.tokubai.co.jp/images/bargain_office_leaflets/o=true/9921966.jpg?1796349347');
  assert.equal(parsePrintImage('<img src="https://image.tokubai.co.jp/images/bargain_office_leaflets/w=240,h=240,c=true/1.jpg">'), null);
});

test('トクバイ: 期間の書き方いろいろ', () => {
  assert.deepEqual(parsePeriod('2026年12月5日〜7日までのチラシ'), { from: '2026-12-05', to: '2026-12-07' });
  assert.deepEqual(parsePeriod('2026年12月5日限り'), { from: '2026-12-05', to: '2026-12-05' });
  assert.deepEqual(parsePeriod('2026年11月30日〜12月31日まで'), { from: '2026-11-30', to: '2026-12-31' });
  assert.deepEqual(parsePeriod('2026年12月4日〜2027年1月5日まで'), { from: '2026-12-04', to: '2027-01-05' });
  assert.deepEqual(parsePeriod('2026年12月28日〜1月3日まで'), { from: '2026-12-28', to: '2027-01-03' });
  assert.equal(parsePeriod('期間なし'), null);
});

test('トクバイ: HTMLを文字にする', () => {
  assert.equal(htmlToText('<script>x</script><p>江戸菜&nbsp;<b>172円</b></p>'), '江戸菜 172円');
});

test('西友: 店名を含むブロックの画像だけ選ぶ', () => {
  const html = `<p>千葉</p><p>柏東／行徳／下総中山</p><a href="https://www.seiyu.co.jp/assets/images/flyer_week261204_kanto_01.jpg">a</a>
  <p>千葉</p><p>北習志野／新北習志野</p><a href="https://www.seiyu.co.jp/assets/images/flyer_week261204_kanto_02.jpg">b</a>
  <p>南行徳</p><a href="/assets/images/flyer_week261204_kanto_03.jpg">c</a>`;
  const got = pickSeiyuImages(html, '行徳');
  assert.equal(got.length, 1);
  assert.equal(got[0].image, 'https://www.seiyu.co.jp/assets/images/flyer_week261204_kanto_01.jpg');
});

test('タイル: 重なり付きで画像全体を覆う', () => {
  const g = tileGrid(2400, 3400, 1400, 160);
  assert.equal(g.cols, 2);
  assert.equal(g.rows, 3);
  const last = g.boxes[g.boxes.length - 1];
  assert.equal(last.left + last.width, 2400);
  assert.equal(last.top + last.height, 3400);
});

test('タイル: 小さい画像は拡大してから切る', async () => {
  const img = await sharp({ create: { width: 980, height: 690, channels: 3, background: '#ffcc00' } }).jpeg().toBuffer();
  const t = await makeTiles(img);
  assert.equal(t.width, 2400);
  assert.ok(t.tiles.length >= 2);
  const m = await sharp(Buffer.from(t.tiles[0].data, 'base64')).metadata();
  assert.ok(m.width <= 1568 && m.height <= 1568);
});

test('税込: 書かれていればそのまま、なければ本体から計算', () => {
  assert.deepEqual(priceInTax({ price_in_tax: 106.92 }), { price: 106.92, estimated: false });
  assert.deepEqual(priceInTax({ price_ex_tax: 298, category: '肉' }), { price: 321, estimated: true });
  assert.deepEqual(priceInTax({ price_ex_tax: 948, category: '酒' }), { price: 1042, estimated: true });
});

test('内容量と単価', () => {
  assert.equal(unitPrice(138, parseSize('100g当り')).value, 138);
  assert.deepEqual(unitPrice(107, parseSize('700ml')), { value: 15.3, label: '100mlあたり' });
  assert.deepEqual(unitPrice(591, parseSize('2L×6')), { value: 4.9, label: '100mlあたり' });
  assert.deepEqual(unitPrice(181, parseSize('150g×3')), { value: 40.2, label: '100gあたり' });
  assert.deepEqual(unitPrice(2400, parseSize('各5kg')), { value: 48, label: '100gあたり' });
  assert.deepEqual(unitPrice(272, parseSize('150組×5箱')), { value: 54.4, label: '1箱あたり' });
  assert.equal(parseSize(null), null);
});

test('整形: まとめ買い・割引率・期間・要確認', () => {
  const items = normalizeItems([
    { name: '生めろんぱん', group: 'パン', category: '菓子', price_ex_tax: 98, price_in_tax: 105, size: '1コ', multi_buy: { qty: 3, price_in_tax: 302 }, valid_from: '2026-12-05', valid_to: '2026-12-05', needs_review: false },
    { name: '黒毛和牛', group: '牛肉', category: '肉', discount_percent: 30, needs_review: true },
    { name: '告知だけ', group: 'x', category: 'その他', needs_review: false },
    { name: '天然水', group: '天然水 2L', category: '飲料', price_in_tax: 105, size: '2L', needs_review: false }
  ], { storeId: 'm', leafletId: '1', period: { from: '2026-12-05', to: '2026-12-07' }, source: 'tokubai' });
  assert.equal(items.length, 3);
  assert.deepEqual(items[0].multiBuy, { qty: 3, price: 302, each: 100.7 });
  assert.equal(items[1].needsReview, true);
  assert.equal(items[1].discountPercent, 30);
  assert.equal(items[2].from, '2026-12-05');
  assert.equal(items[2].to, '2026-12-07');
});

test('暗号化: 合言葉で戻せる・違う合言葉では戻せない', async () => {
  const box = await encryptJson({ a: 1, s: 'いちご' }, 'correct horse');
  assert.deepEqual(await decryptJson(box, 'correct horse'), { a: 1, s: 'いちご' });
  await assert.rejects(decryptJson(box, 'wrong pass'));
  await assert.rejects(encryptJson({}, 'short'));
});

test('記録: 同じ日・同じ店は安い方だけ、古い記録は消える', () => {
  const it = (price) => ({ group: 'いちご', storeId: 'm', price, unit: null, size: '1パック', name: 'いちご' });
  let h = updateHistory({ いちご: [{ date: '2026-01-01', storeId: 'm', value: 1, label: '1パック' }] }, [it(537), it(500)], '2026-12-05');
  assert.equal(h['いちご'].length, 1);
  assert.equal(h['いちご'][0].value, 500);
});
