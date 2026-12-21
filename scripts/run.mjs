// 毎朝の取得: チラシを集めて → タイルに切って → Claude で読み取り → 整えて → 暗号化して保存
// 使い方: ANTHROPIC_API_KEY=... DATA_PASSPHRASE=... node scripts/run.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { getBuffer } from './lib/http.mjs';
import { listLeaflets } from './lib/tokubai.mjs';
import { listSeiyuLeaflets } from './lib/seiyu.mjs';
import { makeTiles } from './lib/tiles.mjs';
import { extractFromTiles, extractFromText } from './lib/extract.mjs';
import { normalizeItems, dedupe } from './lib/normalize.mjs';
import { updateHistory } from './lib/history.mjs';
import { encryptJson, decryptJson } from './lib/crypto.mjs';

const OUT = 'data/latest.enc.json';
const STATUS = 'data/status.json';
const MAX_TILES = Number(process.env.MAX_TILES_PER_RUN || 160);

const todayJst = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

async function loadPrevious(pass) {
  if (!existsSync(OUT)) return null;
  try { return await decryptJson(JSON.parse(await readFile(OUT, 'utf8')), pass); }
  catch (e) { console.warn('前回のデータを復号できませんでした(合言葉を変えた場合は記録がリセットされます):', e.message); return null; }
}

async function main() {
  const pass = process.env.DATA_PASSPHRASE;
  if (!pass) throw new Error('DATA_PASSPHRASE がありません(Actions の Repository secrets に登録してください)');
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY がありません(Actions の Repository secrets に登録してください)');
  const config = JSON.parse(await readFile('config.json', 'utf8'));
  const today = todayJst();
  const prev = await loadPrevious(pass);
  let tilesUsed = 0;
  const usage = { input_tokens: 0, output_tokens: 0 };
  const addUsage = (u) => { usage.input_tokens += u?.input_tokens || 0; usage.output_tokens += u?.output_tokens || 0; };

  const stores = [];
  let items = [];

  for (const store of config.stores) {
    const summary = { id: store.id, name: store.name, short: store.short || store.name, kind: store.kind, hours: store.hours || null, source: null, leaflets: [], textItems: 0, error: null };
    try {
      let leaflets = [];
      let shopText = '';
      if (store.source !== 'official' && store.tokubai) {
        const r = await listLeaflets(store, { today, maxLeaflets: config.maxLeafletsPerStore || 4 });
        leaflets = r.leaflets.map((l) => ({ ...l, from: l.from, to: l.to }));
        shopText = r.shopText;
        if (leaflets.length) summary.source = 'tokubai';
      }
      if (!leaflets.length && store.official?.type === 'seiyu' && store.source !== 'tokubai') {
        leaflets = await listSeiyuLeaflets(store);
        if (leaflets.length) summary.source = 'official';
      }
      if (!leaflets.length && !shopText) summary.error = 'チラシが見つかりませんでした';

      for (const lf of leaflets) {
        const buf = await getBuffer(lf.image);
        const tiled = await makeTiles(buf);
        if (tilesUsed + tiled.tiles.length > MAX_TILES) {
          summary.leaflets.push({ ...lf, itemCount: 0, skipped: '1回の上限(MAX_TILES_PER_RUN)に達したため未読み取り' });
          continue;
        }
        tilesUsed += tiled.tiles.length;
        console.log(`${store.name}: チラシ ${lf.id} を ${tiled.rows}×${tiled.cols} タイルで読み取り中`);
        const r = await extractFromTiles({ storeName: store.name, period: lf, today, tiled });
        addUsage(r.usage);
        const period = { from: lf.from || r.flyerPeriod?.from || null, to: lf.to || r.flyerPeriod?.to || null };
        const got = normalizeItems(r.items, { storeId: store.id, leafletId: lf.id, period, source: summary.source });
        items.push(...got);
        summary.leaflets.push({ id: lf.id, url: lf.url, image: lf.image, from: period.from, to: period.to, itemCount: got.length, reviewCount: got.filter((g) => g.needsReview).length });
      }

      if (config.useShopPageText && shopText) {
        const r = await extractFromText({ storeName: store.name, today, text: shopText });
        addUsage(r.usage);
        const got = normalizeItems(r.items, { storeId: store.id, leafletId: null, period: { from: today, to: today }, source: 'text' });
        summary.textItems = got.length;
        items.push(...got);
      }
    } catch (e) {
      console.error(`${store.name}:`, e.message);
      summary.error = e.message;
    }
    stores.push(summary);
  }

  items = dedupe(items).filter((it) => !it.to || it.to >= today);
  const history = updateHistory(prev?.history || {}, items, today);

  const data = {
    version: 1,
    generatedAt: new Date().toISOString(),
    today,
    area: config.area,
    stores,
    items,
    history
  };
  await mkdir('data', { recursive: true });
  await writeFile(OUT, JSON.stringify(await encryptJson(data, pass)));
  // 中身を含まない実行結果(エラーの確認用)
  await writeFile(STATUS, JSON.stringify({
    generatedAt: data.generatedAt, today, tilesUsed, usage,
    stores: stores.map((s) => ({ name: s.name, source: s.source, leaflets: s.leaflets.length, items: items.filter((i) => i.storeId === s.id).length, error: s.error }))
  }, null, 2));
  console.log(`完了: ${items.length}品 / タイル${tilesUsed}枚 / 入力${usage.input_tokens}・出力${usage.output_tokens}トークン`);
  if (stores.every((s) => s.error)) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
