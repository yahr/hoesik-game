import { DurableObject } from 'cloudflare:workers';
import Anthropic from '@anthropic-ai/sdk';
// 회식 게임 API (Cloudflare Worker). 화면은 GitHub Pages(docs/), 이 Worker 는 API 만 맡는다(로컬 wrangler dev 는 docs/ 도 같이 띄운다).
// 저장: D1(참가자 · 설정 · 횟수 기록), R2(캐릭터 atlas · 로고 · 유니폼 · 장소 배경). 사진 원본 · AI 원본 시트는 저장하지 않는다.
// 무료 요금제 CPU 10ms 안에 들도록 큰 그림은 풀지 않는다: AI 응답은 그대로 흘려보내고(폰이 잘라 atlas 만 올림), 그림은 R2 스트림으로 주고받는다.
import { PROMPT, VENUE_PROMPT } from '../../shared/prompts.mjs';

const MAX_TRY = 2;          // 한 명당 그림 최대 장수(처음 + 다시 그리기 1번)
const MAX_PLAYERS = 80;
const MAX_GENS_DAY = 300;   // ponytail: 하루 전체 상한. 장당 약 100원 → 최대 약 3만 원
const BUSY_MS = 120_000;    // 그리는 중 상태가 이보다 오래되면 실패로 본다(폰을 닫은 경우)
const DRINKS = ['beer', 'soju', 'somaek', 'cola', 'cider', 'water'];
const FACES = ['neutral', 'smile', 'beam', 'wink', 'cool', 'pretty', 'goofy', 'tipsy', 'shock', 'pout'];
const BLOBS = ['logo', 'uniform', 'bg'];
const BOMB_MS = [30_000, 60_000]; // 폭탄이 터지는 시간: 이 사이에서 무작위(서버만 안다)
const START_GRACE_MS = [12_000, 18_000]; // 첫 사람은 폰이 게임 시작을 알아챌 때까지(평소 10초 간격) 더 준다. 무작위라 '남은 넘김 시간'으로 시작 시각을 거꾸로 못 구한다
const GO_MS = 4_000;               // 눈치 · 달리기: 3 · 2 · 1 세고 시작
const SAME_MS = 800;               // 눈치 게임: 앞사람과 이 안에 누르면 '동시에 외침'
const RACE_GOAL = 80, RACE_MS = 30_000, RACE_TPS = 15; // 달리기: 80번 누르면 골인, 30초 제한, 초당 15번 넘게는 안 센다
const VOTE_MS = 15_000;            // 밸런스 게임: 고르는 시간
const HOLD_MS = 5_000;             // 한 사람이 들고 있을 수 있는 최대 시간. 이 안에 안 넘기면 그 자리에서 터진다

const json = (d, status = 200, headers = {}) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
const now = () => Date.now();
const enc = new TextEncoder();
function same(a, b) { // 길이가 같을 때만 상수 시간 비교
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = enc.encode(a), y = enc.encode(b);
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}
function b64(buf) { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) }
function imageType(u) { // 확장자 · 헤더 말고 파일 앞부분으로 확인
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'image/png';
  if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'image/jpeg';
  if (u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) return 'image/webp';
  return '';
}
const cleanMsg = v => String(v || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/g, '').trim().replace(/\s+/g, ' ').slice(0, 30);
const cleanNick = v => String(v || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, '').trim().replace(/\s+/g, ' ').slice(0, 10);

// ---- 횟수 제한(D1 hits 표) ----
async function count(env, k, ms) { return (await env.DB.prepare('SELECT COUNT(*) n FROM hits WHERE k=? AND t>?').bind(k, now() - ms).first()).n }
const hit = (env, k) => env.DB.prepare('INSERT INTO hits (k, t) VALUES (?, ?)').bind(k, now()).run();
async function limited(env, k, max, ms) { if (await count(env, k, ms) >= max) return true; await hit(env, k); return false }
async function pinCheck(env, ip, pin) {
  const k = 'pin:' + ip;
  if (await count(env, k, 600_000) >= 5) return json({ error: '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요' }, 429);
  if (env.MASTER_PIN && same(String(pin ?? ''), env.MASTER_PIN)) return null;
  await hit(env, k);
  return json({ error: '비밀번호가 달라요' }, 403);
}

// ---- AI(Gemini). 응답은 풀지 않고 그대로 돌려준다 ----
function gemini(env, parts, aspectRatio) {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_IMAGE_MODEL}:generateContent`, {
    method: 'POST', headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } } }),
  });
}
// 응답 앞부분(8KB)만 읽어 그림이 들었는지 본다. 3MB 를 다 풀면 무료 요금제 CPU 를 넘길 수 있어서
async function imageBody(r) {
  const [peek, body] = r.body.tee(), rd = peek.getReader(), dec = new TextDecoder();
  let head = '';
  while (head.length < 8192) { const { done, value } = await rd.read(); if (done) break; head += dec.decode(value, { stream: true }) }
  rd.cancel().catch(() => {});
  if (head.includes('"inlineData"')) return body;
  body.cancel().catch(() => {});
  console.warn('그림 없는 응답', head.slice(0, 300));
  return null;
}
const photoOf = v => /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(v || ''));

// ---- 회식 설정 ----
async function eventInfo(env, origin) {
  const kv = Object.fromEntries((await env.DB.prepare('SELECT k, v FROM kv').all()).results.map(r => [r.k, r.v]));
  const heads = Object.fromEntries(await Promise.all(BLOBS.map(async k => [k, await env.IMAGES.head('ev/' + k)])));
  const url = k => `${origin}/api/blob/${k}?v=${heads[k].customMetadata?.v || 0}`;
  return {
    company: kv.company ?? '유일정밀', title: kv.title ?? '2026 송년회', v: +(kv.ver || 0),
    round: kv.round || '1', // 참가자 모두 내보내기 때마다 바뀐다. 폰은 회식(round)마다 캐릭터를 한 번만 만든다
    // 로고: 올린 것 → 그 주소, '빼기' 한 것(빈 파일) → 없음, 아직 안 정함 → 기본 유일정밀 로고(Pages 의 파일)
    logo: heads.logo ? (heads.logo.size ? url('logo') : '') : 'yuilpc-logo.svg',
    uniform: heads.uniform ? url('uniform') : '', bg: heads.bg ? url('bg') : '',
  };
}
const bump = env => env.DB.prepare("INSERT INTO kv (k, v) VALUES ('ver', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(now())).run();

// ---- 게임(kv 'game' 한 줄 JSON) ----
// 폭탄: { type:'bomb', id, state:'run'|'boom'|'off', start, end(비밀), holder, from, at, passes, loser }
// 터지는 때는 따로 시계를 두지 않고, 누가 상태를 읽을 때 지났으면 그때 터뜨린다(폰들이 1초마다 읽는다)
const pick = a => a[crypto.getRandomValues(new Uint32Array(1))[0] % a.length];
async function readGame(env) { const r = await env.DB.prepare("SELECT v FROM kv WHERE k = 'game'").first(); return { raw: r?.v ?? null, g: r ? JSON.parse(r.v) : { state: 'off' } } }
const putGame = (env, g) => env.DB.prepare("INSERT INTO kv (k, v) VALUES ('game', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(g)).run();
// 읽은 값이 그대로일 때만 바꾼다(두 사람이 동시에 넘겨도 하나만 된다)
const swapGame = async (env, raw, g) => (await env.DB.prepare("UPDATE kv SET v = ? WHERE k = 'game' AND v = ?").bind(JSON.stringify(g), raw).run()).meta.changes === 1;
async function liveGame(env) {
  const { raw, g } = await readGame(env), t = now();
  if (g.state !== 'run') return g;
  let n = null;
  // 폭탄: 정한 시간이 되었거나, 5초 안에 안 넘겼으면 든 사람 손에서 터진다(먼저 온 쪽)
  if (g.type === 'bomb' && !(t < g.end && t < g.at + HOLD_MS)) n = { ...g, state: 'boom', loser: g.holder, losers: [g.holder], why: g.at + HOLD_MS < g.end ? 'hold' : 'time' };
  if ((g.type === 'race' || g.type === 'vote') && t >= g.end) n = await settle(env, g); // 시간이 다 됐다
  if (!n) return g;
  return (await swapGame(env, raw, n)) ? n : (await readGame(env)).g; // 다른 요청이 먼저 바꿨으면 그 값을 쓴다
}
const rnd32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd32() % (i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }; // 벌칙자가 여럿이면 파도타기 순서
const aliveOf = async (env, g) => { const ok = new Set(await okIds(env)); return g.players.filter(x => ok.has(x)) }; // 게임 중에 내보낸 사람은 뺀다
// 달리기 · 밸런스 결과. 참가자 값은 players(gid = 이번 판, gv = 누른 수 · 고른 쪽, gt = 골인 시각)에 있다(30명이 동시에 눌러도 서로 안 덮게)
async function settle(env, g) {
  const rows = (await env.DB.prepare('SELECT id, gv, gt FROM players WHERE gid = ?').bind(g.id).all()).results, by = new Map(rows.map(r => [r.id, r])), ids = await aliveOf(env, g);
  if (g.type === 'vote') {
    const a = ids.filter(x => by.get(x)?.gv === 1), b = ids.filter(x => by.get(x)?.gv === 2), none = ids.filter(x => !by.get(x)?.gv);
    // 서바이벌: 많은 쪽만 남는다(같으면 고른 사람 모두, 아무도 안 골랐으면 그대로). 한 명 이하가 남으면 그 판이 최종 → 포상
    const keep = a.length === b.length ? (a.length ? [...a, ...b] : ids) : a.length > b.length ? a : b, out = ids.filter(x => !keep.includes(x));
    const n = { ...g, alive: keep, out, tally: [a.length, b.length, none.length], round: g.round || 1 };
    return keep.length <= 1 ? { ...n, state: 'win', winners: keep } : { ...n, state: 'round' };
  }
  const prog = x => by.get(x)?.gv || 0, fin = ids.filter(x => by.get(x)?.gt).sort((p, q) => by.get(p).gt - by.get(q).gt), not = ids.filter(x => !by.get(x)?.gt);
  const low = not.length ? Math.min(...not.map(prog)) : 0;
  const losers = not.length ? not.filter(x => prog(x) === low) : fin.slice(-1); // 못 들어온 사람 중 가장 덜 간 사람, 모두 들어왔으면 마지막 골인
  return { ...g, state: 'boom', losers: shuffle(losers), why: not.length ? 'slow' : 'last', rank: fin };
}

// 내보내지 않는 것: 터지는 시각(end), 시작 시각(start), 받은 시각(at, 첫 사람은 시작 + 15초라 시작 시각이 드러난다).
// 대신 지금 든 사람이 넘겨야 할 때까지 남은 ms(left)만 준다
const pubGame = g => {
  const t = now();
  if (g.type !== 'bomb') { const { start, ...rest } = g; return { ...rest, wait: g.go ? Math.max(0, g.go - t) : 0, left: g.end ? Math.max(0, g.end - t) : 0, now: t } } // 눈치 · 달리기 · 밸런스는 숨길 시각이 없다
  const { end, start, at, ...rest } = g; return { ...rest, left: g.state === 'run' ? Math.max(0, at + (g.hold || HOLD_MS) - t) : 0, now: t };
};
async function playersOf(env) {
  const rows = (await env.DB.prepare('SELECT id, nick, drink, status, tries, v, bt, sizes, cell, px, py, msg, mt, emote, et, cup, gid, gv, gt FROM players ORDER BY at').all()).results;
  return rows.map(r => ({ ...r, sizes: r.sizes ? JSON.parse(r.sizes) : null, cell: r.cell ? JSON.parse(r.cell) : null }));
}
const stateOf = async env => ({ players: await playersOf(env), game: pubGame(await liveGame(env)), host: await hostOf(env), skip: await skipOf(env) });

// ---- 실시간 전달: 바뀐 상태를 열려 있는 회식장 화면 모두에 바로 보낸다(Durable Object + WebSocket, 쉬는 동안 잠듦) ----
// 요청 수: 화면 연결 1번 = 1건, 서버가 보내는 메시지는 세지 않는다. 바꾸는 요청마다 보내기 1건(DO)
export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')) } // 연결 유지 확인은 깨우지 않고 답한다
  async fetch(req) {
    if (req.headers.get('Upgrade') === 'websocket') {
      if (this.ctx.getWebSockets().length >= 300) return new Response('full', { status: 429 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.latest = await req.text(); // 달리기처럼 한꺼번에 많이 오면 0.12초마다 가장 새 것만 보낸다
    this.timer ||= setTimeout(() => { this.timer = null; for (const ws of this.ctx.getWebSockets()) try { ws.send(this.latest) } catch {} }, 120);
    return new Response('ok');
  }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code) } catch {} }
}
const room = env => env.ROOM.get(env.ROOM.idFromName('room'));
async function push(env, kind) {
  try { await room(env).fetch('https://room/push', { method: 'POST', body: JSON.stringify(kind === 'event' ? { t: 'event' } : { t: 'state', ...await stateOf(env) }) }) }
  catch (e) { console.warn('실시간 전달 실패', String(e).slice(0, 200)) } // 못 보내도 화면은 폴링으로 따라온다
}
// 성공하면 화면에 바로 알릴 요청: state = 참가자 · 게임이 바뀜, event = 회사 · 그림 설정이 바뀜
const PUSH = { '/api/skip': 'state', '/api/host': 'state', '/api/nunchi': 'state', '/api/race': 'state', '/api/vote': 'state', '/api/me': 'state', '/api/bomb': 'state', '/api/game': 'state', '/api/kick': 'state', '/api/reset': 'state', '/api/avatar': 'state', '/api/drink': 'state', '/api/setup': 'event' };
const pushKind = (p, method) => method === 'POST' && (PUSH[p] || (/^\/api\/blob\/(logo|uniform|bg)$/.test(p) ? 'event' : ''));

// 마스터(사회자) 캐릭터(kv 'host')는 게임 참가자에서 뺀다
// 마스터가 '게임에서 빼기'한 사람(kv 'skip', JSON 배열)도 뺀다
const okIds = async (env, not = '') => (await env.DB.prepare("SELECT id FROM players WHERE status = 'ok' AND id != ? AND id != COALESCE((SELECT v FROM kv WHERE k = 'host'), '') AND id NOT IN (SELECT value FROM json_each(COALESCE((SELECT v FROM kv WHERE k = 'skip'), '[]')))").bind(not).all()).results.map(r => r.id);
const skipOf = async env => { try { return JSON.parse((await env.DB.prepare("SELECT v FROM kv WHERE k = 'skip'").first())?.v || '[]') } catch { return [] } };
const hostOf = async env => (await env.DB.prepare("SELECT v FROM kv WHERE k = 'host'").first())?.v || '';

async function route(req, env, url, ip) {
  const p = url.pathname, POST = req.method === 'POST';
  let m;
  if (p === '/api/event') return json(await eventInfo(env, url.origin));
  if ((m = /^\/api\/blob\/(logo|uniform|bg)$/.exec(p)) && !POST) {
    const o = await env.IMAGES.get('ev/' + m[1]);
    return o && o.size ? new Response(o.body, { headers: { 'Content-Type': o.httpMetadata?.contentType || 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } }) : json({ error: 'none' }, 404);
  }
  if (p === '/api/players') return json(await playersOf(env), 200, { 'Cache-Control': 'no-store' });
  if (p === '/api/timeline' && !POST) return json((await env.DB.prepare('SELECT id, at, text, img FROM timeline ORDER BY at').all()).results, 200, { 'Cache-Control': 'no-store' });
  if ((m = /^\/api\/timeline\/(\d{1,9})\.jpg$/.exec(p))) {
    const o = await env.IMAGES.get('tl/' + m[1]);
    return o ? new Response(o.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } }) : json({ error: 'none' }, 404);
  }
  if (p === '/api/state') return json(await stateOf(env), 200, { 'Cache-Control': 'no-store' }); // 회식장 화면: 실시간 연결이 끊겼을 때 · 폭탄 게임 중에 읽는다
  if ((m = /^\/api\/atlas\/([\w-]{1,20})$/.exec(p))) {
    const o = await env.IMAGES.get('atlas/' + m[1]);
    return o ? new Response(o.body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } }) : json({ error: 'none' }, 404);
  }
  if (!POST) return json({ error: 'not found' }, 404);

  // ---- 마스터 ----
  if (p === '/api/login') { const b = await req.json(); return (await pinCheck(env, ip, b.pin)) || json({ ok: true }) }
  if (p === '/api/setup') {
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO kv (k, v) VALUES ('company', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(b.company || '').trim().slice(0, 30)),
      env.DB.prepare("INSERT INTO kv (k, v) VALUES ('title', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(b.title || '').trim().slice(0, 40)),
    ]);
    await bump(env); return json({ ok: true });
  }
  if ((m = /^\/api\/blob\/(logo|uniform|bg)$/.exec(p))) { // 본문 = 그림 바이트(PNG · JPEG · WebP, 3MB 이하). 빈 본문 = 빼기
    const bad = await pinCheck(env, ip, req.headers.get('X-Pin')); if (bad) return bad;
    const buf = await req.arrayBuffer(), k = 'ev/' + m[1];
    if (!buf.byteLength) { if (m[1] === 'logo') await env.IMAGES.put(k, new Uint8Array(0), { customMetadata: { v: String(now()) } }); else await env.IMAGES.delete(k) }
    else {
      const type = imageType(new Uint8Array(buf, 0, Math.min(12, buf.byteLength)));
      if (!type || buf.byteLength > 3_000_000) return json({ error: 'PNG · JPEG · WebP 그림만 올릴 수 있어요(3MB 이하)' }, 400);
      await env.IMAGES.put(k, buf, { httpMetadata: { contentType: type }, customMetadata: { v: String(now()) } });
    }
    await bump(env); return json({ ok: true });
  }
  if (p === '/api/venue') { // 장소 사진 → 도트 배경. AI 응답을 그대로 돌려주고, 마스터가 그림만 /api/blob/bg 로 올린다
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    const ph = photoOf(b.photo);
    if (!ph || ph[2].length > 3_000_000) return json({ error: '장소 사진을 다시 골라 주세요' }, 400);
    if (!env.GEMINI_API_KEY) return json({ error: 'AI 키가 아직 없어요' }, 503);
    if (await limited(env, 'venue', 10, 3_600_000) || await limited(env, 'gen', MAX_GENS_DAY, 86_400_000)) return json({ error: '배경 만들기 횟수를 다 썼어요. 잠시 뒤에 해 주세요' }, 429);
    const r = await gemini(env, [{ text: VENUE_PROMPT }, { inlineData: { mimeType: ph[1], data: ph[2] } }], '16:9');
    const body = r.ok && await imageBody(r);
    if (!body) return json({ error: '배경을 못 만들었어요. 다시 해 주세요' }, 502);
    return new Response(body, { headers: { 'Content-Type': 'application/json' } });
  }
  if (p === '/api/game') { // 마스터: 폭탄 게임 시작(bomb) · 끝내기(stop)
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    if (b.action === 'stop') { await putGame(env, { state: 'off' }); return json({ ok: true, game: { state: 'off' } }) }
    if (!['bomb', 'nunchi', 'race', 'vote', 'award'].includes(b.action)) return json({ error: '없는 게임이에요' }, 400);
    let ids = await okIds(env), round = 1;
    if (b.action === 'award' || b.next) { // 밸런스 서바이벌: 여기서 포상 결정 · 남은 사람끼리 다음 질문
      const cur = await liveGame(env);
      if (cur.type !== 'vote' || cur.state !== 'round') return json({ error: '이어 갈 밸런스 게임이 없어요' }, 409);
      const alive = cur.alive.filter(x => ids.includes(x));
      if (b.action === 'award' || alive.length < 2) { const g = { ...cur, state: 'win', winners: alive }; await putGame(env, g); return json({ ok: true, game: pubGame(g) }) }
      ids = alive; round = (cur.round || 1) + 1;
    }
    if (ids.length < 2) return json({ error: '두 명 이상 입장해야 시작할 수 있어요' }, 400);
    if (b.action !== 'bomb') {
      const t = now(), base = { type: b.action, id: rnd32(), state: 'run', start: t, players: ids };
      let g;
      if (b.action === 'nunchi') g = { ...base, go: t + GO_MS, said: [] };
      if (b.action === 'race') g = { ...base, go: t + GO_MS, end: t + GO_MS + RACE_MS, goal: RACE_GOAL };
      if (b.action === 'vote') {
        const q = [cleanMsg(b.a).slice(0, 20), cleanMsg(b.b).slice(0, 20)];
        if (!q[0] || !q[1]) return json({ error: '두 가지 보기를 적어 주세요' }, 400);
        g = { ...base, go: t + 1500, end: t + 1500 + VOTE_MS, q, round };
      }
      await putGame(env, g); return json({ ok: true, game: pubGame(g) });
    }
    const t = now(), g = { type: 'bomb', hold: HOLD_MS, id: crypto.getRandomValues(new Uint32Array(1))[0], /* 판 번호: 시작 시각을 쓰면 경과 시간이 드러난다 */ state: 'run', start: t, end: t + BOMB_MS[0] + crypto.getRandomValues(new Uint32Array(1))[0] % (BOMB_MS[1] - BOMB_MS[0] + 1), holder: pick(ids), from: '', at: t + START_GRACE_MS[0] + crypto.getRandomValues(new Uint32Array(1))[0] % (START_GRACE_MS[1] - START_GRACE_MS[0] + 1), passes: 0 };
    await putGame(env, g); return json({ ok: true, game: pubGame(g) });
  }
  if (p === '/api/tr') { // 화면 문구 번역(한국어 → 영어 · 크메르어 · 러시아어). D1 tr 표에 한 번 번역한 것은 다시 쓰고, 없는 것만 Claude 에게 묻는다
    const b = await req.json(), lang = { en: 'English', km: 'Khmer', ru: 'Russian' }[b.lang];
    const texts = [...new Set((Array.isArray(b.texts) ? b.texts : []).filter(t => typeof t === 'string' && t.length <= 160 && /[가-힣]/.test(t)))].slice(0, 40);
    if (!lang || !texts.length) return json({ ok: true, tr: {} });
    const q = '?,'.repeat(texts.length).slice(0, -1);
    const have = (await env.DB.prepare(`SELECT src, out FROM tr WHERE lang = ? AND src IN (${q})`).bind(b.lang, ...texts).all()).results;
    const tr = Object.fromEntries(have.map(r => [r.src, r.out])), miss = texts.filter(t => !(t in tr));
    if (!miss.length || !env.ANTHROPIC_API_KEY) return json({ ok: true, tr });
    // ponytail: 비용 상한 — IP당 분당 60번(회식장 와이파이는 여러 폰이 IP 하나), 표 전체 5000줄. 넘으면 번역 없이 한국어 그대로
    if (await limited(env, 'tr:' + ip, 60, 60_000) || (await env.DB.prepare('SELECT COUNT(*) n FROM tr').first()).n > 5000) return json({ ok: true, tr });
    try {
      const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
      const r = await client.beta.messages.create({
        model: 'claude-opus-5-5', max_tokens: 8000, output_config: { effort: 'low' },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        system: `You translate UI strings of a Korean company year-end party game (phones of factory workers) into ${lang}. Keep it short, friendly and natural for a phone button or label. Keep emoji, punctuation, line breaks and placeholders like {0} {1} exactly. Names after "님" are people's names: keep them. Reply with only a JSON array of strings, same order and length as the input.`,
        messages: [{ role: 'user', content: JSON.stringify(miss) }],
      });
      if (r.stop_reason === 'refusal') return json({ ok: true, tr });
      const text = r.content.filter(c => c.type === 'text').map(c => c.text).join('');
      const out = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
      if (Array.isArray(out) && out.length === miss.length) {
        const ins = miss.map((s, i) => typeof out[i] === 'string' && out[i] ? (tr[s] = out[i].slice(0, 400), env.DB.prepare('INSERT OR IGNORE INTO tr (lang, src, out) VALUES (?, ?, ?)').bind(b.lang, s, tr[s])) : null).filter(Boolean);
        if (ins.length) await env.DB.batch(ins);
      }
    } catch (e) { console.log('tr', e.message) }
    return json({ ok: true, tr });
  }
  if (p === '/api/timeline') { // 큰 화면(마스터)이 남기는 기록: ?k=중복막기&text=글, 본문 = 화면 캡처 JPEG(1.5MB 이하, 없어도 됨)
    const bad = await pinCheck(env, ip, req.headers.get('X-Pin')); if (bad) return bad;
    const k = (url.searchParams.get('k') || '').slice(0, 40), text = (url.searchParams.get('text') || '').replace(/[<>]/g, '').slice(0, 200);
    if (!k || !text) return json({ error: '기록할 내용이 없어요' }, 400);
    const buf = await req.arrayBuffer(), jpg = buf.byteLength > 0 && buf.byteLength <= 1_500_000 && new Uint8Array(buf, 0, 2).join() === '255,216';
    const row = await env.DB.prepare('INSERT OR IGNORE INTO timeline (k, at, text, img) VALUES (?, ?, ?, ?) RETURNING id').bind(k, now(), text, jpg ? 1 : 0).first();
    if (row && jpg) await env.IMAGES.put('tl/' + row.id, buf, { httpMetadata: { contentType: 'image/jpeg' } });
    return json({ ok: true, id: row?.id || null });
  }
  if (p === '/api/skip') { // 마스터: 한 사람을 게임에서 빼기(on) · 다시 넣기
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    const id = String(b.id || '').slice(0, 20), s = new Set(await skipOf(env)); b.on ? s.add(id) : s.delete(id);
    await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('skip', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify([...s].slice(-200))).run();
    return json({ ok: true, skip: [...s] });
  }
  if (p === '/api/host') { // 마스터: 참가자 한 명을 마스터(사회자) 캐릭터로 정하기(빈 id = 없음)
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    const id = String(b.id || '').slice(0, 20);
    await env.DB.batch([env.DB.prepare("INSERT INTO kv (k, v) VALUES ('host', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(id),
      env.DB.prepare("UPDATE players SET nick = '마스터' WHERE id = ?").bind(id)]); // 마스터 캐릭터는 이름도 '마스터'
    return json({ ok: true });
  }
  if (p === '/api/reset' || p === '/api/kick') {
    const b = await req.json(), bad = await pinCheck(env, ip, b.pin); if (bad) return bad;
    const ids = p === '/api/reset' ? (await env.DB.prepare('SELECT id FROM players').all()).results.map(r => r.id) : [String(b.id)];
    if (ids.length) await env.IMAGES.delete(ids.map(id => 'atlas/' + id));
    if (p === '/api/reset') await env.DB.batch([env.DB.prepare('DELETE FROM players'), env.DB.prepare('DELETE FROM hits WHERE t < ?').bind(now() - 86_400_000),
      env.DB.prepare("INSERT INTO kv (k, v) VALUES ('round', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(now())), env.DB.prepare("DELETE FROM kv WHERE k IN ('host', 'skip')")]);
    else await env.DB.prepare('DELETE FROM players WHERE id = ?').bind(String(b.id)).run();
    return json({ ok: true });
  }

  // ---- 참가자 ----
  if (p === '/api/draw') {
    const b = await req.json(), nick = cleanNick(b.nick), ph = photoOf(b.photo);
    if (!nick) return json({ error: '이름을 적어 주세요' }, 400);
    if (!ph || ph[2].length > 3_000_000) return json({ error: '셀카를 다시 찍어 주세요' }, 400);
    let pl = b.id ? await env.DB.prepare('SELECT * FROM players WHERE id = ?').bind(String(b.id)).first() : null;
    if (pl && !same(b.token, pl.token)) return json({ error: '내 캐릭터가 아니에요. 처음부터 다시 입장해 주세요' }, 403);
    if (pl && pl.status === 'busy' && now() - pl.bt < BUSY_MS) return json({ error: '아직 그리는 중이에요' }, 409);
    if (pl && pl.tries >= MAX_TRY) return json({ error: '다시 그리기는 한 번만 할 수 있어요' }, 429);
    if (!env.GEMINI_API_KEY) return json({ error: 'AI 키가 아직 없어요' }, 503);
    if (await limited(env, 'draw:' + ip, 4, 600_000)) return json({ error: '잠시 뒤에 다시 해 주세요' }, 429);
    if (!pl) {
      if ((await env.DB.prepare('SELECT COUNT(*) n FROM players').first()).n >= MAX_PLAYERS) return json({ error: '입장 인원이 꽉 찼어요' }, 429);
      const id = crypto.randomUUID().slice(0, 8), token = b64(crypto.getRandomValues(new Uint8Array(18))).replace(/[+/=]/g, c => ({ '+': '-', '/': '_', '=': '' }[c]));
      pl = { id, token, tries: 0, sizes: null };
      await env.DB.prepare("INSERT INTO players (id, token, nick, status, at) VALUES (?, ?, ?, 'busy', ?)").bind(id, token, nick, now()).run();
    }
    const who = { 'X-Id': pl.id, 'X-Token': pl.token, 'X-Left': String(MAX_TRY - pl.tries - 1) };
    if (await limited(env, 'gen', MAX_GENS_DAY, 86_400_000)) return json({ id: pl.id, token: pl.token, error: '오늘 캐릭터 그리기가 꽉 찼어요' }, 429);
    await env.DB.prepare("UPDATE players SET nick = ?, status = 'busy', tries = tries + 1, bt = ?, upload = 0 WHERE id = ?").bind(nick, now(), pl.id).run();
    const parts = [{ text: '' }, { inlineData: { mimeType: ph[1], data: ph[2] } }];
    const uni = await env.IMAGES.get('ev/uniform');
    if (uni) parts.push({ inlineData: { mimeType: uni.httpMetadata?.contentType || 'image/jpeg', data: b64(await uni.arrayBuffer()) } });
    parts[0].text = PROMPT(!!uni);
    const r = await gemini(env, parts, '5:4'); // 5x4 칸
    const back = pl.sizes ? 'ok' : 'fail';
    if (!r.ok) console.warn('캐릭터 실패', r.status, (await r.text()).slice(0, 200));
    const body = r.ok && await imageBody(r);
    if (!body) { // AI 가 그림을 안 줬으면 기회를 돌려준다(비용 상한 'gen' 은 그대로 센다)
      await env.DB.prepare('UPDATE players SET status = ?, tries = tries - 1 WHERE id = ?').bind(back, pl.id).run();
      return json({ id: pl.id, token: pl.token, error: '캐릭터를 못 그렸어요. 다시 해 봐요' }, 502);
    }
    // 그린 직후 한 번만 atlas 를 올릴 수 있다. 올리기 전까지 회식장에는 안 보인다
    await env.DB.prepare('UPDATE players SET status = ?, upload = 1 WHERE id = ?').bind(back, pl.id).run();
    return new Response(body, { headers: { 'Content-Type': 'application/json', ...who } });
  }
  if (p === '/api/avatar') { // 본문 = atlas PNG, X-Meta = {"sizes":[[w,h]×25],"cell":[w,h]}
    const id = url.searchParams.get('id') || '', pl = await env.DB.prepare('SELECT token, upload FROM players WHERE id = ?').bind(id).first();
    if (!pl || !same(req.headers.get('X-Token'), pl.token) || !pl.upload) return json({ error: '캐릭터를 올릴 수 없어요' }, 403);
    let meta; try { meta = JSON.parse(req.headers.get('X-Meta') || '') } catch { meta = {} }
    const okN = n => Number.isInteger(n) && n >= 0 && n <= 512;
    const sizes = Array.isArray(meta.sizes) && meta.sizes.length === 25 && meta.sizes.every(s => Array.isArray(s) && s.length === 2 && s.every(okN)) ? meta.sizes : null;
    const cell = Array.isArray(meta.cell) && meta.cell.length === 2 && meta.cell.every(n => okN(n) && n > 0) ? meta.cell : null;
    const buf = await req.arrayBuffer();
    if (!sizes || !cell || imageType(new Uint8Array(buf, 0, Math.min(12, buf.byteLength))) !== 'image/png' || buf.byteLength > 800_000) return json({ error: '캐릭터를 올리지 못했어요' }, 400);
    await env.IMAGES.put('atlas/' + id, buf, { httpMetadata: { contentType: 'image/png' } });
    await env.DB.prepare("UPDATE players SET sizes = ?, cell = ?, status = 'ok', v = ?, upload = 0 WHERE id = ?").bind(JSON.stringify(sizes), JSON.stringify(cell), now(), id).run();
    return json({ ok: true });
  }
  if (p === '/api/me') { // 참가자가 자기 캐릭터 옮기기(px, py: 바닥 안 0~1 비율) · 한마디 남기기(다음에 바꿀 때까지 유지)
    const b = await req.json(), id = String(b.id || ''), pl = await env.DB.prepare('SELECT token FROM players WHERE id = ?').bind(id).first();
    if (!pl || !same(b.token, pl.token)) return json({ error: '내 캐릭터가 아니에요' }, 403);
    if (await limited(env, 'me:' + id, 40, 60_000)) return json({ error: '조금 천천히 해 주세요' }, 429);
    const unit = v => typeof v === 'number' && v >= 0 && v <= 1;
    if (unit(b.px) && unit(b.py)) await env.DB.prepare('UPDATE players SET px = ?, py = ?, mt = ? WHERE id = ?').bind(b.px, b.py, now(), id).run();
    if (FACES.includes(b.emote) || b.emote === 'dance' || b.emote === 'cheers') await env.DB.prepare('UPDATE players SET emote = ?, et = ? WHERE id = ?').bind(b.emote, now(), id).run();
    if (typeof b.cup === 'boolean') await env.DB.prepare('UPDATE players SET cup = ? WHERE id = ?').bind(b.cup ? 1 : 0, id).run(); // 잔 들기(다시 누를 때까지)
    if (typeof b.msg === 'string') await env.DB.prepare('UPDATE players SET msg = ? WHERE id = ?').bind(cleanMsg(b.msg), id).run();
    return json({ ok: true });
  }
  if (p === '/api/bomb') { // 폭탄 든 사람이 넘기기: 나 말고 아무에게나
    const b = await req.json(), id = String(b.id || ''), pl = await env.DB.prepare('SELECT token FROM players WHERE id = ?').bind(id).first();
    if (!pl || !same(b.token, pl.token)) return json({ error: '내 캐릭터가 아니에요' }, 403);
    if (await limited(env, 'bomb:' + id, 30, 60_000)) return json({ error: '조금 천천히 넘겨요' }, 429);
    for (let i = 0; i < 3; i++) {
      const g0 = await liveGame(env), { raw, g } = await readGame(env);
      if (g0.state !== 'run' || g.state !== 'run') return json({ error: '게임이 끝났어요', game: pubGame(g0) }, 409);
      if (g.holder !== id) return json({ error: '폭탄이 이미 넘어갔어요', game: pubGame(g) }, 409);
      const ids = await okIds(env, id);
      if (!ids.length) return json({ error: '넘길 사람이 없어요', game: pubGame(g) }, 409);
      const n = { ...g, holder: pick(ids), from: id, at: now(), passes: g.passes + 1 };
      if (await swapGame(env, raw, n)) return json({ ok: true, game: pubGame(n) });
    }
    return json({ error: '한 번 더 눌러 주세요' }, 409);
  }
  if (p === '/api/nunchi' || p === '/api/race' || p === '/api/vote') { // 참가자: 눈치 게임 외치기 · 달리기 누른 수 · 밸런스 고르기
    const b = await req.json(), id = String(b.id || ''), pl = await env.DB.prepare('SELECT token, gid, gv, gt FROM players WHERE id = ?').bind(id).first();
    if (!pl || !same(b.token, pl.token)) return json({ error: '내 캐릭터가 아니에요' }, 403);
    if (await limited(env, p.slice(5) + ':' + id, p === '/api/race' ? 240 : 30, 60_000)) return json({ error: '조금 천천히 해 주세요' }, 429);
    const type = p.slice(5);
    for (let i = 0; i < 6; i++) {
      const g0 = await liveGame(env), { raw, g } = await readGame(env), t = now();
      if (g0.type !== type || g0.state !== 'run' || g.state !== 'run') return json({ error: '게임이 끝났어요', game: pubGame(g0) }, 409);
      if (t < g.go) return json({ error: '아직이에요! 시작 신호를 기다려요' }, 409);
      if (!g.players.includes(id)) return json({ error: '이번 판은 구경만 해요' }, 409);
      if (type === 'vote') {
        if (b.pick !== 1 && b.pick !== 2) return json({ error: '둘 중 하나를 골라요' }, 400);
        await env.DB.prepare('UPDATE players SET gid = ?, gv = ?, gt = ? WHERE id = ?').bind(g.id, b.pick, t, id).run(); // 끝나기 전엔 바꿔도 된다
        return json({ ok: true });
      }
      if (type === 'race') {
        const mine = pl.gid === g.id, prev = mine ? pl.gv || 0 : 0, cap = Math.floor((t - g.go) / 1000 * RACE_TPS) + 5; // 사람 손보다 빠른 수는 안 센다
        const gv = Math.max(prev, Math.min(g.goal, cap, Math.floor(Number(b.taps) || 0))), gt = mine && pl.gt ? pl.gt : gv >= g.goal ? t : null;
        await env.DB.prepare('UPDATE players SET gid = ?, gv = ?, gt = ? WHERE id = ?').bind(g.id, gv, gt, id).run();
        if (gt && !(mine && pl.gt)) { // 방금 골인: 한 명 빼고 다 들어왔으면 끝
          const ids = await aliveOf(env, g), fin = (await env.DB.prepare('SELECT COUNT(*) n FROM players WHERE gid = ? AND gt IS NOT NULL').bind(g.id).first()).n;
          if (fin >= ids.length - 1) { const cur = await readGame(env); if (cur.g.id === g.id && cur.g.state === 'run') await swapGame(env, cur.raw, await settle(env, cur.g)) }
        }
        return json({ ok: true, gv, done: !!gt });
      }
      // 눈치 게임: 앞사람과 0.8초 안에 누르면 둘 다(여럿이면 모두) 벌칙. 한 명만 남으면 그 사람이 벌칙
      if (g.said.some(s => s.ids.includes(id))) return json({ error: '이미 외쳤어요' }, 409);
      const said = g.said.map(s => ({ ...s, ids: [...s.ids] })), last = said.at(-1);
      let n;
      if (last && t - last.at < SAME_MS) { last.ids.push(id); n = { ...g, said, state: 'boom', losers: shuffle(last.ids), why: 'same' } }
      else {
        said.push({ n: (last?.n || 0) + 1, ids: [id], at: t });
        const rest = (await aliveOf(env, g)).filter(x => !said.some(s => s.ids.includes(x)));
        n = rest.length <= 1 ? { ...g, said, state: 'boom', losers: rest, why: 'last' } : { ...g, said };
      }
      if (await swapGame(env, raw, n)) return json({ ok: true, game: pubGame(n) });
    }
    return json({ error: '한 번 더 눌러 주세요' }, 409);
  }
  if (p === '/api/drink') {
    const b = await req.json(), pl = await env.DB.prepare('SELECT token FROM players WHERE id = ?').bind(String(b.id || '')).first();
    if (!pl || !same(b.token, pl.token) || !DRINKS.includes(b.drink)) return json({ error: '잔을 바꾸지 못했어요' }, 400);
    await env.DB.prepare('UPDATE players SET drink = ? WHERE id = ?').bind(b.drink, String(b.id)).run();
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), origin = req.headers.get('Origin');
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('not found', { status: 404 });
    // 허락한 화면 주소(GitHub Pages · 로컬)에서 온 요청만 받는다. 그림 GET 은 <img> 로 읽으니 Origin 이 없다
    const allowed = !origin || origin === url.origin || (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed && origin ? origin : url.origin, Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Content-Type, X-Token, X-Pin, X-Meta', 'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Expose-Headers': 'X-Id, X-Token, X-Left', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (!allowed) return json({ error: 'forbidden' }, 403, cors);
    if (url.pathname === '/api/live') return req.headers.get('Upgrade') === 'websocket' ? room(env).fetch(req) : json({ error: 'websocket only' }, 426, cors);
    let res;
    try { res = await route(req, env, url, req.headers.get('CF-Connecting-IP') || '?') }
    catch (e) { console.warn('API 오류', String(e).slice(0, 200)); res = json({ error: '요청을 읽지 못했어요' }, 400) }
    res = new Response(res.body, res);
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    const kind = res.ok && pushKind(url.pathname, req.method);
    if (kind) ctx.waitUntil(push(env, kind)); // 답은 먼저 보내고 알림은 뒤에서
    return res;
  },
};
