// 取得先のサーバーに負担をかけないよう、1件ずつ間をあけて取りに行く。
const UA = 'tokubai-check/1.0 (personal use; 1 request every few seconds; once a day)';
const DELAY_MS = Number(process.env.FETCH_DELAY_MS || 2500);

let last = 0;
async function wait() {
  const gap = Date.now() - last;
  if (gap < DELAY_MS) await new Promise((r) => setTimeout(r, DELAY_MS - gap));
  last = Date.now();
}

async function get(url, as) {
  await wait();
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' } });
    if (res.ok) return as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : res.text();
    if (attempt === 2 || res.status < 500) throw new Error(`取得に失敗 ${res.status}: ${url}`);
    await new Promise((r) => setTimeout(r, 5000));
  }
}

export const getText = (url) => get(url, 'text');
export const getBuffer = (url) => get(url, 'buffer');
