// AI 그림 프롬프트(Worker 와 점검 스크립트가 같이 쓴다). 캐릭터 시트 칸 순서는 docs/sprite.js 의 CELLS 와 같다.
export const OWN_CLOTHES = "Dress the character in the clothes visible in the photo, simplified into this pixel style but keeping each item's type and colors: if only the face is visible, design a smart-casual office outfit that suits them.";
// 회식 설정에 유니폼 사진이 있으면: 얼굴 · 머리만 셀카를 따르고 몸은 모두 같은 유니폼
export const UNIFORM = "The SECOND attached image is the company uniform. Use only the garments from it (top, logo, collar, and implied matching trousers); ignore any person, face, hands, held objects, flowers or background in that image. Take ONLY the face, hairstyle, hair color and glasses from the person photo; ignore the clothes in the person photo completely. Every full-body cell must wear exactly this uniform: same garments, cut, colors, stripes and logo placement, simplified into this pixel style, with simple shoes that match it. Face close-ups show the uniform collar and shoulders.";
// 한 번 호출로 몸 15칸(8방향 + 춤 + 잔 6가지 건배) + 얼굴 10칸을 받는다(크레딧 절약). 칸 순서는 docs/sprite.js 의 CELLS 와 같다.
export const PROMPT = (uniform) => `Pixel art character sheet for a retro 2D party game. A 5x5 grid (5 columns, 5 rows) of twenty-five equal square cells, the SAME character in every cell (identical face, hair, outfit, colors, proportions). Each drawing is centered in its cell with a clear empty magenta margin of at least one tenth of the cell on every side, so that no drawing touches or overlaps the drawing above, below or beside it (feet never touch the head in the row below). Exactly five drawings in every row, twenty-five in total, in the order listed below.

Art style: late-1990s Korean 2D MMORPG sprite quality, cute and lovable. Chibi proportions about 2.5 to 3 heads tall with a big head (adults closer to 3). Crisp hand-placed pixels, 1-pixel dark outline around the whole figure, 4 to 5 shading steps per color, hair strand clusters with highlights.

The attached photo shows the person this character is based on. Match their face shape, hairstyle, hair color, glasses and other distinctive features so coworkers can recognize them. Keep their apparent age and gender clearly readable: an adult must look like an adult of about the same age (adult facial proportions, and mature details such as smile lines, facial hair, gray or thinning hair when the photo shows them), never turned into a child unless the photo shows a child; a woman stays a woman and a man stays a man, with hairstyle and features to match. ${uniform ? UNIFORM : OWN_CLOTHES} Do not copy the photo background, other people or props.

Grid layout, read left to right: Row 1 = south, south-east, east, north-east, north. Row 2 = north-west, west, south-west, dance, beer. Row 3 = soju, somaek, cola, cider, water. Row 4 = neutral, smile, beaming, wink, cool. Row 5 = pretty, goofy, tipsy, shocked, pouting. Every one of these 25 appears exactly once; never skip, repeat or swap a cell.

Rows 1, 2 and 3: FULL BODY, the entire body from the top of the head to the soles of the shoes, never cropped, figure about 80% of the cell height, all at the same size and standing on the same baseline. Cells 1 to 8 are an 8-direction walking set like a classic RPG sprite sheet: mid-stride walking pose, friendly smile where the face is visible.
Cell 1 south: facing the viewer (front view).
Cell 2 south-east: turned diagonally toward the viewer's lower right (front three-quarter view, facing right).
Cell 3 east: side view facing the RIGHT edge of the image.
Cell 4 north-east: turned diagonally away from the viewer toward the upper right (back three-quarter view, facing right), we see mostly the back of the head and back of the body; the eyes and glasses are NOT visible, only a sliver of cheek and one ear.
Cell 5 north: back view, facing away from the viewer, only the back of the head and body visible.
Cell 6 north-west: turned diagonally away from the viewer toward the upper left (back three-quarter view, facing left): mirror of cell 4, mostly the back of the head and body, eyes and glasses NOT visible.
Cell 7 west: side view facing the LEFT edge of the image.
Cell 8 south-west: turned diagonally toward the viewer's lower left (front three-quarter view, facing left).
Cell 9 dance: facing the viewer, dancing happily with one arm up and one knee lifted.
Cells 10 to 15 are the same cheers pose (Korean "geonbae", clinking glasses at a company dinner): the SAME character as every other cell, with the same human head, face, hair and outfit, facing the viewer, raising a drink high in one hand, big happy grin. Never turn the character into bread, food or an object. Only the drink changes: SIX DIFFERENT drinks, exactly one cell each, in exactly this order (beer, soju, somaek, cola, cider, water). Never draw the same drink twice and never skip one. Each drink must be clearly recognizable:
Each drink must be instantly recognizable at small pixel size, so every one has its own shape, color and a matching container in the OTHER hand (no brand names, no text, no logos):
Cell 10 beer: raising a big chunky glass beer mug with a handle (Korean 500cc "jokki"), full of golden yellow beer with a thick white foam head spilling over. Other hand: empty, giving a thumbs up.
Cell 11 soju: raising a TINY clear shot glass (much smaller than the hand) of clear soju. Other hand: holding a green glass Korean soju bottle with a white label. The green bottle is the key sign of soju.
Cell 12 somaek: raising a tall straight glass of pale golden soju-beer mix with white foam, and a small shot glass visibly sunk inside the tall glass (a "bomb" drink). Other hand: holding a small green soju bottle and a brown beer bottle together.
Cell 13 cola: raising a glass of very dark brown, almost black cola with ice cubes and a straw. Other hand: holding a RED soda can.
Cell 14 cider (Korean lemon-lime soda): raising a glass of clear sparkling soda full of rising bubbles, with a lemon slice. Other hand: holding a bright GREEN soda can.
Cell 15 water: raising a shiny silver STAINLESS STEEL cup (the kind used at Korean restaurants) of water. Other hand: holding a clear plastic water bottle with a light blue cap.

Rows 4 and 5: FACE CLOSE-UPS, head and shoulders only, facing the viewer. The whole head including all hair and the shoulders must fit INSIDE the cell with clear magenta margin on every side: the head fills about 55% of the cell height and nothing touches the cell edges.
Cell 16 neutral: expressionless blank face, mouth a flat line.
Cell 17 smile: gentle closed-mouth smile.
Cell 18 beaming: huge bright open-mouth smile, eyes curved into happy arcs.
Cell 19 wink: playful wink with one eye closed, nose scrunched, cheeky grin.
Cell 20 cool: confident cool look, slight smirk, one eyebrow raised, charismatic.
Cell 21 pretty: sweet adorable expression, big sparkling eyes, soft blush, finger V sign next to the cheek.
Cell 22 goofy: hilarious bizarre funny face, crossed eyes, tongue sticking out, one cheek puffed.
Cell 23 tipsy: flushed red cheeks, dreamy half-closed eyes, happy tipsy grin, a tiny bubble floating.
Cell 24 shocked: comically surprised, eyes wide open, mouth a big round O, small sweat drop.
Cell 25 pouting: playfully sulking, cheeks puffed, lips pushed out, eyes looking sideways (cute, not sad).

Background: one flat solid pure magenta color #FF00FF filling every cell, no floor, no shadows, no gradient, no grid lines, no borders.
No text, no letters, no numbers, no watermark.`;

// 회식 장소 사진 → 도트 배경(16:9). 화풍은 14주년 LOVE RUN 배경(art/jobs.json style)과 같다. 로고 · 글자는 그리지 않는다(현수막은 화면이 진짜 로고로 얹는다)
export const VENUE_PROMPT = `Turn the attached photo of a real restaurant or party venue into a pixel art game background for a company dinner party game. Keep the same place recognizable: same kind of room, wall and floor colors and materials, lighting mood, furniture style and decorations.

Art direction: high-detail 16-bit pixel art with the craft of late-1990s Korean 2D MMORPG field maps and illustrations: warm, cozy, festive mood, rich color, soft cinematic lighting drawn in pixels (rim light, glow, dithering), crisp hand-placed square pixels on a clearly visible grid, no anti-aliasing, no blur, no smooth gradients.

Composition (very important): front view from slightly above, like a 2D RPG room. The upper 42% of the image is the back wall of the venue. Keep a large plain empty area at the upper center of the back wall, about half the image width, with no objects, windows, menus or decorations on it, because a banner will be hung there later. The lower 55% is an open, clear floor where many small characters will stand and walk: keep tables and chairs only near the left and right edges, nothing in the middle of the floor.

No people at all. Absolutely no text, letters, numbers, logos, signs with writing, menus with writing, watermarks, UI or frame borders.`;

