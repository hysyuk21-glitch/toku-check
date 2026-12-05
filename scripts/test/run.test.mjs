// 取得〜保存の流れを、ネットとClaude APIをまねた偽物で通しで確かめる
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { decryptJson } from '../lib/crypto.mjs';

test('通しの流れ: チラシ取得 → 読み取り → 暗号化して保存', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tc-'));
  await writeFile(join(dir, 'config.json'), JSON.stringify({
    area: { name: 'テスト駅' }, maxLeafletsPerStore: 2, useShopPageText: true,
    stores: [
      { id: 'm', name: 'マルエツ テスト店', short: 'マルエツ', kind: 'super', source: 'auto', tokubai: { chain: 'マルエツ', shopId: '3523' } },
      { id: 's', name: '西友 行徳店', short: '西友', kind: 'super', source: 'official', official: { type: 'seiyu', keyword: '行徳' } }
    ]
  }));
  const img = await sharp({ create: { width: 1000, height: 700, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  let apiCalls = 0;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    url = String(url); calls.push(url);
    const html = (s) => new Response(s, { status: 200 });
    if (url.includes('api.anthropic.com')) {
      apiCalls++;
      const body = JSON.parse(opts.body);
      const isText = !body.messages[0].content.some((c) => c.type === 'image');
      const items = isText
        ? [{ name: '江戸菜', group: '江戸菜', category: '野菜', price_ex_tax: 159, price_in_tax: 172, size: '1袋', needs_review: false }]
        : [
            { name: 'いちご', group: 'いちご', category: '果物', price_ex_tax: 498, price_in_tax: 537, size: '1パック', valid_from: '2099-12-05', valid_to: '2099-12-05', needs_review: false },
            { name: 'いちご', group: 'いちご', category: '果物', price_ex_tax: 498, price_in_tax: 537, size: '1パック', valid_from: '2099-12-05', valid_to: '2099-12-05', needs_review: false },
            { name: '黒毛和牛', group: '牛肉', category: '肉', discount_percent: 30, needs_review: true, review_reason: '価格なし' }
          ];
      return new Response(JSON.stringify({ content: [{ type: 'tool_use', name: 'record_items', input: { items } }], usage: { input_tokens: 1000, output_tokens: 200 } }), { status: 200 });
    }
    if (url.includes('/leaflets/') && url.endsWith('/print')) return html('<img src="https://image.tokubai.co.jp/images/bargain_office_leaflets/o=true/1.jpg?1">');
    if (url.includes('/leaflets/111')) return html('<img alt="2099年12月5日〜7日までのチラシ">');
    if (url.includes('/leaflets/222')) return html('<img alt="2000年1月1日〜2日までのチラシ">'); // 終わったチラシ
    if (url.includes('tokubai.co.jp/') && url.includes('3523')) return html('<a href="/x/3523/leaflets/111"></a><a href="/x/3523/leaflets/222"></a><p>今日の掲載 江戸菜 本体159円 税込172円</p>');
    if (url.includes('seiyu.co.jp/flyer')) return html('<p>柏東／行徳</p><a href="https://www.seiyu.co.jp/assets/images/flyer_week991204_kanto_01.jpg">a</a>');
    if (url.endsWith('.jpg') || url.includes('.jpg?')) return new Response(img, { status: 200 });
    return new Response('not found', { status: 404 });
  };
  process.env.ANTHROPIC_API_KEY = 'test';
  process.env.DATA_PASSPHRASE = 'test-passphrase';
  process.env.FETCH_DELAY_MS = '0';
  const cwd = process.cwd();
  const runUrl = pathToFileURL(join(cwd, 'scripts/run.mjs')).href;
  process.chdir(dir);
  const origExit = process.exit;
  let exitCode = null;
  process.exit = (c) => { exitCode = c; };
  try {
    await import(runUrl);
    // main() は非同期なので、出力ができるまで待つ
    for (let i = 0; i < 100; i++) {
      try { await readFile(join(dir, 'data/status.json')); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
  } finally { process.chdir(cwd); process.exit = origExit; }
  assert.equal(exitCode, null);
  const data = await decryptJson(JSON.parse(await readFile(join(dir, 'data/latest.enc.json'), 'utf8')), 'test-passphrase');
  const m = data.stores.find((s) => s.id === 'm');
  const s = data.stores.find((s) => s.id === 's');
  assert.equal(m.source, 'tokubai');
  assert.equal(m.leaflets.length, 1, '終わったチラシは除く');
  assert.equal(s.source, 'official');
  assert.equal(m.textItems, 1);
  const strawberries = data.items.filter((i) => i.storeId === 'm' && i.name === 'いちご');
  assert.equal(strawberries.length, 1, '重複はまとめる');
  assert.ok(data.items.some((i) => i.needsReview && i.discountPercent === 30));
  assert.ok(data.history['いちご']);
  assert.ok(apiCalls >= 3);
  assert.ok(!calls.some((u) => u.includes('/leaflets/222/print')), '終わったチラシの画像は取りに行かない');
});
