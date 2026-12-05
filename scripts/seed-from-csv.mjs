// 12/5に試しに読み取ったCSVを、アプリで見られる暗号化データに変換する(初回の動作確認用)。
// 使い方: DATA_PASSPHRASE=あなたの合言葉 node scripts/seed-from-csv.mjs seed/2026-12-05.csv
// ※ seed/ フォルダは .gitignore に入っているので、CSV自体は公開されません。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { normalizeItems } from './lib/normalize.mjs';
import { updateHistory } from './lib/history.mjs';
import { encryptJson } from './lib/crypto.mjs';

const file = process.argv[2];
const pass = process.env.DATA_PASSPHRASE;
if (!file || !pass) { console.error('使い方: DATA_PASSPHRASE=合言葉 node scripts/seed-from-csv.mjs <CSV>'); process.exit(1); }

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const YEAR = 2026;
const iso = (m, d) => `${YEAR}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function period(text) {
  const m = text.match(/(\d{1,2})\/(\d{1,2})(?:\([^)]*\))?(?:\s*〜\s*(?:(\d{1,2})\/)?(\d{1,2}))?/);
  if (!m) return { from: null, to: null };
  const from = iso(m[1], m[2]);
  return { from, to: m[4] ? iso(m[3] || m[1], m[4]) : from };
}

const GROUPS = [
  ['いちご', 'いちご'], ['若鶏もも', '鶏もも肉'], ['若鶏モモ', '鶏もも肉'], ['みかん', 'みかん'], ['ヨーグルト', 'ヨーグルト'], ['ナチュレ', 'ヨーグルト'],
  ['牛乳', '牛乳'], ['天然水', '天然水 2L'], ['キャノーラ', 'キャノーラ油'], ['コカ・コーラ', '炭酸飲料'], ['サイダー', '炭酸飲料'], ['一番搾り', 'ビール'],
  ['ティシュー', 'ティッシュ'], ['シャウエッセン', 'ウインナー'], ['ウインナー', 'ウインナー'], ['カレー', 'カレールウ'], ['焼そば', '焼きそば'], ['米', '米 5kg'], ['ふさおとめ', '米 5kg']
];
const CAT = [['牛乳|ヨーグルト|ナチュレ|チーズ|プリン|R-1', '乳製品・卵'], ['いちご|みかん|果実', '果物'], ['かぼちゃ|豆苗|れんこん|まいたけ|エリンギ', '野菜'], ['牛|豚|鶏|ソーセージ|ウインナー|シャウ', '肉'], ['鮭|銀だら|サーモン|たこ|いか|まぐろ|あさり|明太子|しらす|かつお', '魚介'], ['にぎり|盛合せ|天重|コロッケ|チキン', '惣菜・弁当'], ['ヨーグルト|ナチュレ|牛乳|チーズ|プリン|R-1', '乳製品・卵'], ['豆腐|絹', '豆腐・練り物'], ['米|ふさおとめ|パン|焼そば|ラーメン|麺|超熟|どん兵衛', '米・パン・麺'], ['ビール|一番搾り|コロナ|スプマンテ', '酒'], ['水|サイダー|コーラ|ラテ|ブレンディ|cola|ラガーゼロ|マウントレーニア', '飲料'], ['ポテト|パイの実|ケーキ|ロール|団子|めろん|どーなつ|しょこら|まん', '菓子'], ['ティシュー|ボディシャンプー|ハミガキ|クレベリン', '日用品'], ['リポビタン', '医薬品・健康'], ['ピザ', '冷凍食品']];

const csv = parseCsv((await readFile(file, 'utf8')).replace(/^﻿/, ''));
const header = csv.shift();
const config = JSON.parse(readFileSync('config.json', 'utf8'));
const idByName = Object.fromEntries(config.stores.map((s) => [s.name, s.id]));
let items = [];
for (const r of csv.filter((r) => r.length >= 10)) {
  const [store, src, when, name, maker, size, ex, inTax, cond, review] = r;
  const p = period(when);
  const group = (GROUPS.find(([k]) => name.includes(k)) || [null, name.split(/[(（/]/)[0]])[1];
  const category = (CAT.find(([re]) => new RegExp(re).test(name)) || [null, 'その他'])[1];
  const mb = cond.match(/(\d+)(?:コ|点|本)で?\s*([\d,]+)円(?:\(税込([\d,.]+)円\))?/);
  const raw = {
    name, maker: maker === '—' ? null : maker, size: size === '—' ? null : size, group, category,
    price_ex_tax: ex ? Number(ex) : null, price_in_tax: inTax ? Number(inTax) : null,
    valid_from: p.from, valid_to: p.to, condition: cond || null,
    multi_buy: mb ? { qty: Number(mb[1]), price_ex_tax: Number(mb[2].replace(/,/g, '')), price_in_tax: mb[3] ? Number(mb[3].replace(/,/g, '')) : null } : null,
    discount_percent: /30%引/.test(cond) ? 30 : null,
    needs_review: review === '○', review_reason: review === '○' ? cond : null
  };
  items.push(...normalizeItems([raw], { storeId: idByName[store], leafletId: null, period: p, source: src.startsWith('公式') ? 'official' : 'tokubai' }));
}
const today = '2026-12-05';
const stores = config.stores.map((s) => {
  const mine = items.filter((i) => i.storeId === s.id);
  return { id: s.id, name: s.name, short: s.short, kind: s.kind, hours: s.hours || null, source: s.source === 'official' ? 'official' : 'tokubai', leaflets: [{ id: 'seed', url: null, image: null, from: null, to: null, itemCount: mine.length, reviewCount: mine.filter((m) => m.needsReview).length }], textItems: 0, error: null };
});
const data = { version: 1, generatedAt: new Date().toISOString(), today, area: config.area, stores, items, history: updateHistory({}, items, today), seed: true };
await mkdir('data', { recursive: true });
await writeFile('data/latest.enc.json', JSON.stringify(await encryptJson(data, pass)));
console.log(`${items.length}品を data/latest.enc.json に書き出しました(${header.length}列のCSVから)`);
