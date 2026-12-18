// 시트 자르기 점검: node tools/check-sheet.mjs <시트.rgba> <폭> <높이> [기대 덩어리 수]
// .rgba 는 RGBA 원시 바이트(예: python3 -c "from PIL import Image; open('s.rgba','wb').write(Image.open('s.jpg').convert('RGBA').tobytes())")
import fs from 'node:fs';
import assert from 'node:assert';
import { findSprites, mapSprites } from '../docs/sprite.js';
const [file, W, H, expect] = process.argv.slice(2);
const rects = findSprites(new Uint8ClampedArray(fs.readFileSync(file)), +W, +H);
console.log(JSON.stringify(rects));
console.error('덩어리', rects.length, '→', mapSprites(rects) ? '25칸 매핑 OK' : '칸 자르기로 대신');
if (expect) assert.equal(rects.length, +expect);
