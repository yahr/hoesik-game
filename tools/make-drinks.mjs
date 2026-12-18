// 잔 6가지 그림(docs/drinks.png)을 한 번 만든다. 캐릭터 건배 칸에 이 그림을 합성한다(사람마다 잔이 달라지지 않게).
// node tools/make-drinks.mjs <저장할 시트.jpg>  → 키는 .env GEMINI_API_KEY. 결과 확인은 tools/pack-drinks.py
import fs from 'node:fs';
const key = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.+)$/m)[1].trim();
const prompt = `Pixel art item sprites for a retro 2D Korean party game, late-1990s Korean MMORPG item icon quality: crisp hand-placed chunky pixels, 1-pixel dark outline, 3 to 4 shading steps, small glossy highlight. A 3x2 grid: six drink items, each centered in its own cell with a wide empty margin, all drawn at the same pixel scale and the same height, upright, seen from the front. Solid flat pure magenta background (#FF00FF) everywhere else, no grid lines, no text, no letters, no logos, no labels, no hands.
Row 1, left to right:
1. beer: a big chunky glass beer mug with a handle on the right (Korean 500cc "jokki"), golden yellow beer, thick white foam head spilling over the rim.
2. soju: a tiny clear shot glass of colorless soju, with a green glass Korean soju bottle with a white label standing right behind it and slightly taller. Read as one item.
3. somaek: a tall straight pint glass of pale golden soju-beer mix with white foam, a small shot glass visibly sunk inside it.
Row 2, left to right:
4. cola: a glass of very dark brown cola with ice cubes and a red-and-white straw, a plain red soda can standing right behind it.
5. cider: a glass of colorless transparent sparkling soda full of bubbles with a lemon slice on the rim, a plain bright green soda can standing right behind it.
6. water: a shiny silver stainless steel cup (Korean restaurant style) of clear water.`;
const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent', {
  method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '3:2' } } }),
});
const d = await r.json(), img = d.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData;
if (!img) { console.error(r.status, JSON.stringify(d).slice(0, 300)); process.exit(1) }
fs.writeFileSync(process.argv[2], Buffer.from(img.data, 'base64')); console.log('saved', process.argv[2]);
