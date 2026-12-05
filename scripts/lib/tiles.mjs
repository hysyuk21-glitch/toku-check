// チラシ画像を重なり付きのタイルに切り分ける。
// 画像を丸ごと渡すとAI側で縮小されて小さな文字(内容量・条件)が読めないため。
import sharp from 'sharp';

export const TILE = 1400;     // タイル1枚の目安(px)。AI側で縮小されない長辺1568px以内
export const OVERLAP = 160;   // 隣のタイルとの重なり(px)
const MIN_WIDTH = 2400;       // これより小さい画像は拡大してから切る
const MAX_WIDTH = 3600;       // これより大きい画像は縮小してから切る(西友は4300px)

export function tileGrid(width, height, tile = TILE, overlap = OVERLAP) {
  const step = tile - overlap;
  const cols = Math.max(1, Math.ceil((width - overlap) / step));
  const rows = Math.max(1, Math.ceil((height - overlap) / step));
  const boxes = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const left = Math.min(c * step, Math.max(0, width - tile));
      const top = Math.min(r * step, Math.max(0, height - tile));
      boxes.push({ row: r + 1, col: c + 1, left, top, width: Math.min(tile, width), height: Math.min(tile, height) });
    }
  }
  return { cols, rows, boxes };
}

export async function makeTiles(buffer) {
  const meta = await sharp(buffer).metadata();
  let width = meta.width;
  if (width < MIN_WIDTH) width = MIN_WIDTH;
  if (width > MAX_WIDTH) width = MAX_WIDTH;
  const base = await sharp(buffer).resize({ width, kernel: 'lanczos3' }).jpeg({ quality: 90 }).toBuffer();
  const { height } = await sharp(base).metadata();
  const grid = tileGrid(width, height);
  const tiles = [];
  for (const b of grid.boxes) {
    const data = await sharp(base).extract({ left: b.left, top: b.top, width: b.width, height: b.height }).jpeg({ quality: 88 }).toBuffer();
    tiles.push({ row: b.row, col: b.col, data: data.toString('base64') });
  }
  return { width, height, cols: grid.cols, rows: grid.rows, tiles };
}
