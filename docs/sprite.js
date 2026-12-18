// AI가 그린 캐릭터 시트(5x5 요청) → 프레임 25장(투명 배경, 픽셀 축소). 키잉은 전먹대 assets/sprite.js 에서 가져왔다.
// 시트 바탕은 마젠타(#FF00FF). AI가 칸을 안 지키고(한 줄에 6명) 진한 보라 칸 선을 긋기도 해서,
// 정해진 칸으로 자르지 않고 그림 덩어리를 줄 → 칸 순서로 찾는다(findSprites). 못 찾으면 5x5 칸으로 자른다.
// AI 시트는 5x4(SHEET 순서, shared/prompts.mjs PROMPT 와 같다): 1~2줄 전신(8방향 + 춤 + 건배), 3~4줄 얼굴.
// 건배 칸은 손에 초록 표시를 쥐고 있고, 그 자리에 미리 만든 잔 그림(drinks.png)을 합성해 잔 6가지 프레임을 만든다.
// atlas(서버에 올리는 그림)는 예전과 같은 25장(CELLS 순서, 5x5)이라 마스터 화면 · 서버는 그대로다.
export const COLS = 5, ROWS = 5, SROWS = 4;
export const CELLS = [
  ['s', '정면'], ['se', '오른쪽 앞'], ['e', '오른쪽'], ['ne', '오른쪽 뒤'], ['n', '뒷모습'],
  ['nw', '왼쪽 뒤'], ['w', '왼쪽'], ['sw', '왼쪽 앞'], ['dance', '춤'], ['beer', '맥주'],
  ['soju', '소주'], ['somaek', '소맥'], ['cola', '콜라'], ['cider', '사이다'], ['water', '물'],
  ['neutral', '무표정'], ['smile', '미소'], ['beam', '환한 웃음'], ['wink', '찡긋'], ['cool', '멋짐'],
  ['pretty', '예쁨'], ['goofy', '엽기'], ['tipsy', '알딸딸'], ['shock', '깜짝'], ['pout', '삐침'],
];
export const DIRS = ['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'];
export const DRINKS = ['beer', 'soju', 'somaek', 'cola', 'cider', 'water'];
export const BODY = [...DIRS, 'dance', ...DRINKS];
export const FACES = ['neutral', 'smile', 'beam', 'wink', 'cool', 'pretty', 'goofy', 'tipsy', 'shock', 'pout'];
export const SHEET = [...DIRS, 'dance', 'cheers', ...FACES];
// drinks.png: DRINKS 순서로 한 줄, 칸 [38,47], 바닥 맞춤(tools/make-drinks.mjs 로 한 번 만든 그림)
const DRINK_CELL = [38, 47], DRINK_SIZES = [[34, 43], [26, 47], [25, 43], [38, 45], [38, 43], [28, 34]];
/** 화면 이동 방향(dx, dy; y 는 아래가 +) → 8방향 칸. 아래로 걸으면 정면, 위로 걸으면 뒷모습 */
export function dirFrame(dx, dy) { return ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'][((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8] }

// ponytail: AI 가 순수 마젠타 대신 진한 자홍(165~195, 68~90, 140~155)으로 칠할 때가 있어 비율로 잡는다. 보라 · 분홍 옷은 덩어리 찾기에서 배경으로 보일 수 있음
const isMag = (r, g, b) => { const m = Math.min(r, b); return m > 60 && g < m * 0.62 && Math.abs(r - b) < 90 }; // 초록이 빨강 · 파랑보다 확실히 낮으면 자홍
// ponytail: 진한 보라 칸 선(약 90,0,90)도 바탕으로 본다. 옷이 아주 진한 자주색이면 같이 지워질 수 있다
const isBg = (r, g, b) => isMag(r, g, b) || (r - g > 45 && b - g > 45 && Math.abs(r - b) < 50 && g < 70);
const isPure = (r, g, b) => r >= 200 && b >= 200 && g <= 70;

function keyOut(px, w, h) {
  const bg = new Uint8Array(w * h), q = [];
  const mag = i => isBg(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  for (const i of edge) if (!bg[i] && mag(i)) { bg[i] = 1; q.push(i) }
  while (q.length) {
    const i = q.pop(), x = i % w;
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (n >= 0 && n < w * h && !bg[n] && mag(n)) { bg[n] = 1; q.push(n) }
  }
  for (let i = 0; i < w * h; i++) if (bg[i] || isPure(px[i * 4], px[i * 4 + 1], px[i * 4 + 2])) px[i * 4 + 3] = 0;
  const lab = new Int32Array(w * h).fill(-1), comps = [];
  for (let s = 0; s < w * h; s++) {
    if (lab[s] >= 0 || !px[s * 4 + 3]) continue;
    const id = comps.length, st = [s], cells = [];
    let edgeHit = false;
    lab[s] = id;
    while (st.length) {
      const i = st.pop(), x = i % w, y = (i / w) | 0;
      cells.push(i);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edgeHit = true;
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (n >= 0 && lab[n] < 0 && px[n * 4 + 3]) { lab[n] = id; st.push(n) }
    }
    comps.push({ cells, edgeHit });
  }
  const big = comps.reduce((m, c) => (c.cells.length > (m?.cells.length || 0) ? c : m), null);
  for (const c of comps) if (c !== big && c.edgeHit) for (const i of c.cells) px[i * 4 + 3] = 0;
}

/** 시트의 한 사각형 → 키잉 · 여백 자르기 · scale 배 픽셀 축소한 프레임 {w,h,data} */
export function cropFrame(px, W, x0, y0, w, h, scale) {
  const cell = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) cell.set(px.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4), y * w * 4);
  keyOut(cell, w, h);
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cell[(y * w + x) * 4 + 3]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y }
  if (bx1 < 0) return { w: 1, h: 1, data: new Uint8ClampedArray(4) };
  const fw = Math.ceil((bx1 - bx0 + 1) / scale), fh = Math.ceil((by1 - by0 + 1) / scale), data = new Uint8ClampedArray(fw * fh * 4);
  for (let fy = 0; fy < fh; fy++) for (let fx = 0; fx < fw; fx++) {
    let n = 0, sr = 0, sg = 0, sb = 0;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const x = bx0 + fx * scale + dx, y = by0 + fy * scale + dy;
      if (x > bx1 || y > by1) continue;
      const i = (y * w + x) * 4;
      if (cell[i + 3]) { n++; sr += cell[i]; sg += cell[i + 1]; sb += cell[i + 2] }
    }
    if (n * 2 >= scale * scale) data.set([sr / n, sg / n, sb / n, 255], (fy * fw + fx) * 4);
  }
  return { w: fw, h: fh, data };
}

/** 그림 덩어리 사각형을 읽는 순서로 찾는다: 빈 가로줄로 줄을 나누고, 줄 안에서 빈 세로줄로 칸을 나눈다.
 *  좁은 조각(따로 떨어진 잔 · 땀방울 · 거품)은 가까운 옆 칸에 붙인다. 돌려줌: [{x0,y0,x1,y1}] */
export function findSprites(px, W, H) {
  const fg = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) fg[i] = isBg(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) ? 0 : 1;
  const runs = (n, has) => { const out = []; let s = -1; for (let i = 0; i <= n; i++) { const h = i < n && has(i); if (h && s < 0) s = i; if (!h && s >= 0) { out.push([s, i]); s = -1 } } return out };
  const bands = runs(H, y => { let n = 0; for (let x = 0; x < W; x++) n += fg[y * W + x]; return n > 2 }).filter(([a, b]) => b - a > H * 0.04);
  const rects = [];
  for (const [y0, y1] of bands) {
    let segs = runs(W, x => { let n = 0; for (let y = y0; y < y1; y++) n += fg[y * W + x]; return n > 1 }).filter(([a, b]) => b - a > 6); // 칸 선 조각(4~5px)은 버린다
    for (;;) { // 좁은 조각 붙이기
      if (segs.length < 2) break;
      const ws = segs.map(([a, b]) => b - a).sort((a, b) => a - b), med = ws[Math.floor(ws.length * 0.75)];
      const i = segs.findIndex(([a, b]) => b - a < med * 0.45);
      if (i < 0) break;
      const L = i > 0 ? segs[i][0] - segs[i - 1][1] : Infinity, R = i < segs.length - 1 ? segs[i + 1][0] - segs[i][1] : Infinity;
      const j = L <= R ? i - 1 : i + 1, [a, b] = [Math.min(i, j), Math.max(i, j)];
      segs.splice(a, 2, [segs[a][0], segs[b][1]]);
    }
    for (const [x0, x1] of segs) {
      let t = y1, u = y0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (fg[y * W + x]) { if (y < t) t = y; if (y > u) u = y }
      rects.push({ x0, y0: t, x1, y1: u + 1 });
    }
  }
  return rects;
}

/** 찾은 사각형 → SHEET 순서. 뒤 10개는 얼굴, 그 앞은 몸.
 *  몸이 10개보다 많으면(AI가 한 칸 더 그림) 앞에서 방향 8 · 춤, 맨 뒤에서 건배를 고른다 */
export function mapSprites(rects) {
  if (rects.length < 20) return null;
  const faces = rects.slice(-10), body = rects.slice(0, -10);
  return [...body.slice(0, 9), body[body.length - 1], ...faces];
}

/** RGBA 시트 → 프레임 20장(SHEET 순서) */
export function sheetFrames(px, W, H, scale = 3) {
  const rects = mapSprites(findSprites(px, W, H));
  if (rects) return rects.map(r => cropFrame(px, W, r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, scale));
  const out = []; // 덩어리를 못 찾으면 5x4 칸으로 자른다
  for (let r = 0; r < SROWS; r++) for (let c = 0; c < COLS; c++) {
    const pad = Math.round((W / COLS) * 0.015), x0 = Math.round((c * W) / COLS) + pad, y0 = Math.round((r * H) / SROWS) + pad;
    out.push(cropFrame(px, W, x0, y0, Math.round(((c + 1) * W) / COLS) - pad - x0, Math.round(((r + 1) * H) / SROWS) - pad - y0, scale));
  }
  return out;
}

/** 건배 프레임에서 초록 표시(손에 쥔 자리)를 찾아 지운다. 돌려줌: {x,y,w,h} 또는 null */
function takeMarker(f) {
  const d = f.data; let x0 = f.w, y0 = f.h, x1 = -1, y1 = -1;
  const green = i => d[i + 3] && d[i + 1] > 140 && d[i + 1] - Math.max(d[i], d[i + 2]) > 70;
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (green((y * f.w + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0 || (x1 - x0 + 1) * (y1 - y0 + 1) < 6) return null;
  for (let y = Math.max(0, y0 - 1); y <= Math.min(f.h - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(f.w - 1, x1 + 1); x++) {
    const i = (y * f.w + x) * 4; if (d[i + 3] && d[i + 1] > d[i] + 30 && d[i + 1] > d[i + 2] + 30) d[i + 3] = 0; // 가장자리 섞인 초록까지
  }
  // AI 가 표시에 그린 검은 테두리: 지운 자리 바로 옆의 어두운 픽셀을 두 겹까지 지운다
  for (let pass = 0; pass < 2; pass++) {
    const kill = [];
    for (let y = Math.max(0, y0 - 3); y <= Math.min(f.h - 1, y1 + 3); y++) for (let x = Math.max(0, x0 - 3); x <= Math.min(f.w - 1, x1 + 3); x++) {
      const i = (y * f.w + x) * 4; if (!d[i + 3] || d[i] + d[i + 1] + d[i + 2] > 210) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const X = x + a, Y = y + b; return X >= x0 && X <= x1 && Y >= y0 && Y <= y1 && !d[(Y * f.w + X) * 4 + 3] });
      if (nb) kill.push(i);
    }
    for (const i of kill) d[i + 3] = 0;
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** 건배 프레임 + 잔 그림 → 잔을 든 프레임. 잔을 먼저 그리고 캐릭터를 위에 얹어 손가락이 잔 앞에 오게 한다 */
function withDrink(f, M, drinks, i) {
  const [dw, dh] = DRINK_SIZES[i], sx = i * DRINK_CELL[0], sy = DRINK_CELL[1] - dh;
  const k = Math.min(Math.max(M ? M.h * 1.25 : 0, f.h * 0.26), f.h * 0.42) / 43; // 맥주잔 키를 표시 키에 맞춘다
  const w = Math.max(1, Math.round(dw * k)), h = Math.max(1, Math.round(dh * k));
  const x = Math.round((M ? M.x + M.w / 2 : f.w * 0.2) - w / 2), y = Math.round((M ? M.y + M.h : f.h * 0.45) - h); // 표시 바닥 = 잔 바닥
  const X0 = Math.min(0, x), Y0 = Math.min(0, y), c = document.createElement('canvas');
  c.width = Math.max(f.w, x + w) - X0; c.height = Math.max(f.h, y + h) - Y0;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  g.drawImage(drinks, sx, sy, dw, dh, x - X0, y - Y0, w, h); g.drawImage(f.canvas, -X0, -Y0);
  return { canvas: c, w: c.width, h: c.height };
}
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src });

/** 시트 주소 → { s: {canvas,w,h}, ..., pout } 25장(CELLS). 시트 크기와 관계없이 픽셀 크기가 비슷하도록 scale 을 고른다 */
export async function loadFrames(src) {
  const [img, drinks] = await Promise.all([loadImg(src), loadImg(new URL('./drinks.png', import.meta.url).href)]);
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const scale = Math.max(1, Math.round(cv.width / COLS / 70)); // 1024px 폭 시트 → 3
  const fr = sheetFrames(g.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, scale);
  const out = {};
  SHEET.forEach((k, i) => {
    const f = fr[i], M = k === 'cheers' ? takeMarker(f) : null, c = document.createElement('canvas'); c.width = f.w; c.height = f.h;
    c.getContext('2d').putImageData(new ImageData(f.data, f.w, f.h), 0, 0);
    out[k] = { canvas: c, w: f.w, h: f.h, M };
  });
  DRINKS.forEach((k, i) => { out[k] = withDrink(out.cheers, out.cheers.M, drinks, i) });
  return out;
}

/** 프레임 25장 → 한 장짜리 atlas(5x5, 칸 크기 = 가장 큰 프레임). 서버에는 이것만 올린다(수십 KB) */
export function packAtlas(frames) {
  const list = CELLS.map(([k]) => frames[k]);
  const cw = Math.max(...list.map(f => f.w)), ch = Math.max(...list.map(f => f.h));
  const c = document.createElement('canvas'); c.width = cw * COLS; c.height = ch * ROWS;
  const g = c.getContext('2d');
  list.forEach((f, i) => g.drawImage(f.canvas, (i % COLS) * cw, ((i / COLS) | 0) * ch));
  return { atlas: c.toDataURL('image/png'), sizes: list.map(f => [f.w, f.h]), cell: [cw, ch] };
}

/** atlas 이미지 + sizes + cell → { s: {img, sx, sy, w, h}, ... } (drawImage 9인자로 그린다) */
export function atlasFrames(img, sizes, [cw, ch]) {
  return Object.fromEntries(CELLS.map(([k], i) => [k, { img, sx: (i % COLS) * cw, sy: ((i / COLS) | 0) * ch, w: sizes[i][0], h: sizes[i][1] }]));
}
