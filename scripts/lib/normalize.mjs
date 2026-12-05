// 読み取った商品を、比べやすい形にそろえる(税込・単価・期間・重複除去)。
import { createHash } from 'node:crypto';

const TAX10 = new Set(['酒', '日用品', '医薬品・健康']);

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.replace(/,/g, ''))) ? Number(v.replace(/,/g, '')) : null));
const z2h = (s) => String(s || '').replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[ｇＧ]/g, 'g').replace(/[ｍＭ][ｌＬ]/g, 'ml').replace(/ℓ/g, 'L').replace(/[×xＸ✕]/g, '×');

// 税込価格をそろえる。税込が書かれていなければ本体価格から計算(推定)。
export function priceInTax(it) {
  const inTax = num(it.price_in_tax);
  if (inTax != null) return { price: inTax, estimated: false };
  const ex = num(it.price_ex_tax);
  if (ex == null) return { price: null, estimated: false };
  const rate = it.tax_rate || (TAX10.has(it.category) ? 10 : 8);
  return { price: Math.floor(ex * (100 + rate) / 100), estimated: true };
}

// 内容量を読み取る。{ kind:'g'|'ml'|'count', total, per100 }
export function parseSize(size) {
  const s = z2h(size);
  if (!s) return null;
  // 「100g当り」「100g当たり」= 100gあたりの価格
  const per = s.match(/(\d+(?:\.\d+)?)\s*(g|ml)\s*当/i);
  if (per) return { kind: per[2].toLowerCase(), total: Number(per[1]), perUnit: true };
  const vol = s.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|L|l)(?:\s*×\s*(\d+))?/);
  if (vol) {
    let total = Number(vol[1]);
    let unit = vol[2];
    if (unit === 'kg') { total *= 1000; unit = 'g'; }
    if (unit === 'L' || unit === 'l') { total *= 1000; unit = 'ml'; }
    if (vol[3]) total *= Number(vol[3]);
    const pack = s.match(/[(（](\d+)\s*(?:本|個|コ|缶|袋)入?[)）]/);
    if (!vol[3] && pack) total *= Number(pack[1]);
    return { kind: unit, total, perUnit: false };
  }
  const cnt = s.match(/×\s*(\d+)\s*(本|個|コ|袋|パック|缶|箱|ロール)/) || s.match(/(\d+)\s*(本|個|コ|枚|ロール|袋|パック|切|缶|食|カン|箱|錠|組)/);
  if (cnt) return { kind: 'count', total: Number(cnt[1]), unitName: cnt[2], perUnit: false };
  return null;
}

// 単価(100g・100mlあたり、または1個あたり)
export function unitPrice(price, size) {
  if (price == null || !size) return null;
  if (size.perUnit) return { value: price * (100 / size.total), label: `100${size.kind}あたり` };
  if (size.kind === 'g' || size.kind === 'ml') return { value: Math.round((price / size.total) * 1000) / 10, label: `100${size.kind}あたり` };
  if (size.kind === 'count' && size.total > 1) return { value: Math.round((price / size.total) * 10) / 10, label: `1${size.unitName}あたり` };
  return null;
}

const validDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

export function normalizeItems(raw, { storeId, leafletId, period, source }) {
  const out = [];
  for (const it of raw) {
    if (!it || !it.name) continue;
    const { price, estimated } = priceInTax(it);
    if (price == null && it.discount_percent == null) continue;
    const size = parseSize(it.size);
    let mb = null;
    if (it.multi_buy && it.multi_buy.qty > 1) {
      const p = priceInTax({ ...it, price_in_tax: it.multi_buy.price_in_tax, price_ex_tax: it.multi_buy.price_ex_tax });
      if (p.price != null) mb = { qty: it.multi_buy.qty, price: p.price, each: Math.round((p.price / it.multi_buy.qty) * 10) / 10 };
    }
    const from = validDate(it.valid_from) || period?.from || null;
    const to = validDate(it.valid_to) || period?.to || from;
    const item = {
      storeId, leafletId, source,
      name: String(it.name).trim(),
      maker: it.maker || null,
      origin: it.origin || null,
      size: it.size || null,
      group: (it.group || it.name).trim(),
      category: it.category || 'その他',
      price, priceExTax: num(it.price_ex_tax), taxEstimated: estimated,
      unit: unitPrice(mb ? mb.each : price, size),
      multiBuy: mb,
      discountPercent: num(it.discount_percent),
      from, to,
      condition: it.condition || null,
      needsReview: !!it.needs_review || price == null,
      reviewReason: it.review_reason || (price == null ? '価格が書かれていない' : null)
    };
    item.id = createHash('sha1').update([storeId, item.name, item.size, item.price, item.to].join('|')).digest('hex').slice(0, 12);
    out.push(item);
  }
  return dedupe(out);
}

// 同じ店・同じ商品名(空白や記号の違いは無視)・同じ価格・同じ最終日は1件にまとめる
export function dedupe(items) {
  const seen = new Map();
  const norm = (s) => String(s).replace(/[\s・/／()（）「」【】]/g, '');
  for (const it of items) {
    const key = [it.storeId, norm(it.name), it.price, it.to].join('|');
    const prev = seen.get(key);
    if (!prev || (prev.needsReview && !it.needsReview)) seen.set(key, it);
  }
  return [...seen.values()];
}
