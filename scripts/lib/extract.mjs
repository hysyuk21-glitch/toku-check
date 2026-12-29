// Claude API でチラシ(タイル画像)や店舗ページの文字から商品を読み取る。
// 出力は record_items ツールの形に固定して、JSONで受け取る。
const API = 'https://api.anthropic.com/v1/messages';
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const MAX_IMAGES_PER_CALL = 20;

export const CATEGORIES = ['野菜', '果物', '肉', '魚介', '惣菜・弁当', '乳製品・卵', '豆腐・練り物', '米・パン・麺', '調味料・加工食品', '冷凍食品', '菓子', '飲料', '酒', '日用品', '医薬品・健康', 'その他'];

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'チラシに書かれた商品名。味や種類の違いは「/」でまとめてよい' },
    maker: { type: ['string', 'null'], description: 'メーカー名' },
    origin: { type: ['string', 'null'], description: '産地(生鮮品)' },
    size: { type: ['string', 'null'], description: '内容量・単位をチラシの表記どおり。例 "100g当り" "150g×3" "1パック" "2L" "350ml×6"' },
    group: { type: 'string', description: '店をまたいで比べるための一般名。例 "いちご" "鶏もも肉" "牛乳" "キャノーラ油" "天然水 2L" "ヨーグルト" "トイレットペーパー"' },
    category: { type: 'string', enum: CATEGORIES },
    price_ex_tax: { type: ['number', 'null'], description: '本体価格(税抜)。書かれていなければnull' },
    price_in_tax: { type: ['number', 'null'], description: '税込価格。書かれていれば表記どおり(小数もそのまま)。なければnull' },
    tax_rate: { type: ['integer', 'null'], enum: [8, 10, null] },
    valid_from: { type: ['string', 'null'], description: 'この商品の価格が有効な最初の日 YYYY-MM-DD。区画の「12/5限り」「火曜限り」などの日付を優先' },
    valid_to: { type: ['string', 'null'], description: '有効な最後の日 YYYY-MM-DD' },
    condition: { type: ['string', 'null'], description: '「お1人様1点限り」「あさ10時から」「各」など条件や注記' },
    multi_buy: {
      type: ['object', 'null'],
      properties: { qty: { type: 'integer' }, price_in_tax: { type: ['number', 'null'] }, price_ex_tax: { type: ['number', 'null'] } },
      description: '「よりどり3コ280円」「2点で410円」などまとめ買い価格'
    },
    discount_percent: { type: ['number', 'null'], description: '「30%引」など割引率だけが書かれている場合' },
    needs_review: { type: 'boolean', description: '読み取りに自信がない、価格が書かれていない、量の対応が不明などのとき true' },
    review_reason: { type: ['string', 'null'] }
  },
  required: ['name', 'group', 'category', 'needs_review']
};

const TOOL = {
  name: 'record_items',
  description: 'チラシから読み取った商品をすべて記録する',
  input_schema: {
    type: 'object',
    properties: {
      flyer_period: {
        type: ['object', 'null'],
        properties: { from: { type: ['string', 'null'] }, to: { type: ['string', 'null'] } },
        description: 'チラシ全体の期間(書かれていれば)'
      },
      items: { type: 'array', items: ITEM_SCHEMA }
    },
    required: ['items']
  }
};

function instructions({ storeName, period, today, layout }) {
  return [
    `これは「${storeName}」のチラシです。今日は ${today} です。`,
    period?.from ? `掲載サイトに書かれた期間は ${period.from} 〜 ${period.to} ですが、チラシの中で区画ごとに日付(「12/5限り」「火曜日限り」など)が分かれていることがあるので、商品ごとに区画の日付を valid_from / valid_to に入れてください。` : 'チラシに書かれた期間と、区画ごとの日付を商品ごとに valid_from / valid_to に入れてください。',
    layout || '',
    '価格が付いている商品をすべて record_items で記録してください。',
    'ルール:',
    '- 1つの価格に複数の商品・味が並ぶとき(「各」)は1件にまとめ、name を「A/B」の形にする。',
    '- 本体価格と税込価格の両方があれば両方入れる。税込が小数(106.92円など)ならそのまま。',
    '- 同じ商品で1本の価格とケース価格など量が違うものは別の件にする。',
    '- 「よりどり3コ280円」「2点で410円」は multi_buy に入れ、1点の価格は price_* に入れる。',
    '- 価格がなく「30%引」だけのものは discount_percent に入れ、needs_review を true にする。',
    '- 読めない・自信がないときは推測で埋めず、needs_review を true にして理由を書く。',
    '- 広告・キャンペーンの告知だけで価格がないものは記録しない。'
  ].filter(Boolean).join('\n');
}

async function callClaude(content) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY がありません');
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 16000,
        // 新しいモデル(Sonnet 5.5 など)は tool_choice で特定のツールを強制できない(400になる)ため、
        // auto にして、system で record_items を必ず使うよう指示する。
        system: '読み取った結果は、文章で答えずに必ず record_items ツールを1回だけ呼んで記録してください。記録する商品がないときは items を空の配列にして呼んでください。',
        tools: [TOOL],
        tool_choice: { type: 'auto' },
        messages: [{ role: 'user', content }]
      })
    });
    if (res.ok) {
      const body = await res.json();
      const use = body.content.find((c) => c.type === 'tool_use' && c.name === 'record_items');
      if (!use) console.warn(`record_items が呼ばれませんでした(stop_reason: ${body.stop_reason})`);
      return { result: use?.input || { items: [] }, usage: body.usage };
    }
    const text = await res.text();
    if (attempt === 3 || (res.status < 500 && res.status !== 429)) throw new Error(`Claude API エラー ${res.status}: ${text.slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 15000 * attempt));
  }
}

// タイル画像から読み取る(20枚ずつ)
export async function extractFromTiles({ storeName, period, today, tiled }) {
  const items = [];
  let flyerPeriod = null;
  const usage = { input_tokens: 0, output_tokens: 0 };
  for (let i = 0; i < tiled.tiles.length; i += MAX_IMAGES_PER_CALL) {
    const batch = tiled.tiles.slice(i, i + MAX_IMAGES_PER_CALL);
    const layout = `画像は1枚のチラシを ${tiled.rows}行×${tiled.cols}列 のタイルに切ったものです(今回はそのうち${batch.length}枚)。隣どうしは少し重なっているので、重なり部分の商品は1回だけ記録してください。`;
    const content = [{ type: 'text', text: instructions({ storeName, period, today, layout }) }];
    for (const t of batch) {
      content.push({ type: 'text', text: `タイル 行${t.row} 列${t.col}` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: t.data } });
    }
    const { result, usage: u } = await callClaude(content);
    items.push(...(result.items || []));
    flyerPeriod = flyerPeriod || result.flyer_period || null;
    usage.input_tokens += u?.input_tokens || 0;
    usage.output_tokens += u?.output_tokens || 0;
  }
  return { items, flyerPeriod, usage };
}

// 店舗ページの文字(トクバイの「今日の掲載」など)から読み取る
export async function extractFromText({ storeName, today, text }) {
  const trimmed = text.slice(0, 30000);
  if (!/円/.test(trimmed)) return { items: [], usage: { input_tokens: 0, output_tokens: 0 } };
  const content = [{
    type: 'text',
    text: instructions({ storeName, today, period: null, layout: '以下はチラシ画像ではなく、店舗ページの文字です。この店の特売商品として価格付きで書かれているものだけを記録してください。近くの別の店の商品やおすすめ記事は無視してください。' }) + '\n\n----\n' + trimmed
  }];
  const { result, usage } = await callClaude(content);
  return { items: result.items || [], usage };
}
