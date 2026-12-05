// 価格の記録(底値ノート用)。group(一般名)ごとに、日付・店ごとの最安を残す。
const KEEP_DAYS = 180;

export function updateHistory(history = {}, items, today) {
  const h = structuredClone(history);
  for (const it of items) {
    if (it.price == null) continue;
    const key = it.group;
    const value = it.unit ? it.unit.value : it.price;
    const label = it.unit ? it.unit.label : (it.size || '1点');
    h[key] ||= [];
    const same = h[key].find((r) => r.date === today && r.storeId === it.storeId && r.label === label);
    if (same) { if (value < same.value) Object.assign(same, { value, price: it.price, name: it.name }); }
    else h[key].push({ date: today, storeId: it.storeId, value, label, price: it.price, name: it.name });
  }
  const cutoff = new Date(Date.parse(today) - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(h)) {
    h[k] = h[k].filter((r) => r.date >= cutoff);
    if (!h[k].length) delete h[k];
  }
  return h;
}
