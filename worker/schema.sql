-- 회식 게임 D1. 그림은 R2(hoesik-game-images): atlas/<id>, ev/logo · ev/uniform · ev/bg
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, token TEXT NOT NULL, nick TEXT NOT NULL, drink TEXT NOT NULL DEFAULT 'beer',
  status TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, v INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
  bt INTEGER NOT NULL DEFAULT 0, upload INTEGER NOT NULL DEFAULT 0, sizes TEXT, cell TEXT,
  px REAL, py REAL, msg TEXT, mt INTEGER NOT NULL DEFAULT 0, -- 참가자가 옮긴 자리(0~1) · 한마디
  emote TEXT, et INTEGER NOT NULL DEFAULT 0, -- 참가자가 누른 표정과 시각
  cup INTEGER NOT NULL DEFAULT 0, -- 참가자가 잔을 들고 있는지(1)
  gid INTEGER, gv INTEGER, gt INTEGER -- 지금 게임(판 번호)에서 내 값: 달리기 누른 수 · 밸런스 고른 쪽, 골인 · 고른 시각
);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS hits (k TEXT NOT NULL, t INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hits_k ON hits (k, t);
CREATE TABLE IF NOT EXISTS tr (lang TEXT NOT NULL, src TEXT NOT NULL, out TEXT NOT NULL, PRIMARY KEY (lang, src)); -- 화면 문구 번역 캐시(Claude)
CREATE TABLE IF NOT EXISTS timeline (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT UNIQUE NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, img INTEGER NOT NULL DEFAULT 0); -- 회식 타임라인(캡처는 R2 tl/<id>)
