# 회식 게임

QR로 입장 → 셀카 → AI가 픽셀 캐릭터 시트(5×5: 8방향 · 춤 · 잔 6가지 건배 · 표정 10)를 그림 → 마스터 화면 회식장에 입장.

## 주소

- 마스터: https://yahr.github.io/hoesik-game/ (비밀번호는 Worker 비밀값 `MASTER_PIN`)
- 참가: QR이 가리키는 `join.html`
- API: https://hoesik-game-api.jeonmukdae.workers.dev (Cloudflare Worker + D1 + R2, 무료 범위)

## 로컬 실행

```bash
cd worker && npx wrangler d1 execute hoesik-game-db --local --file schema.sql && npx wrangler dev
```

http://localhost:8787 에서 화면과 API가 같이 뜬다. 비밀값은 `worker/.dev.vars`(git에 올리지 않음)에 `GEMINI_API_KEY`, `MASTER_PIN`.

## 배포

```bash
cd worker && npx wrangler deploy
```

비밀값: `npx wrangler secret put GEMINI_API_KEY`, `npx wrangler secret put MASTER_PIN`. 화면(`docs/`)은 main 에 올리면 GitHub Pages가 연다.

## 구성

| 파일 | 내용 |
|---|---|
| `docs/index.html` | 마스터: 비밀번호, 회식 설정(회사 · 제목 · 로고 · 유니폼 · 장소 사진→도트 배경), 회식장, QR, 다 같이 건배, 캐릭터 눌러 내보내기 |
| `docs/join.html` | 참가: 닉네임 · 셀카 → 캐릭터, 내 잔 고르기, 다시 그리기 1번 |
| `docs/sprite.js` | 시트 자르기(덩어리 찾기 → 25칸), atlas 묶기 |
| `worker/src/index.js` | API(Cloudflare Worker). D1에 참가자 · 설정, R2에 캐릭터 atlas · 로고 · 유니폼 · 배경 |
| `shared/prompts.mjs` | AI 그림 프롬프트(캐릭터 시트 · 장소 배경) |
| `tools/check-sheet.mjs` | 시트 자르기 점검 |
| `tools/check-html.mjs` | 화면 스크립트 문법 점검(배포 전에) |
| `tools/make-drinks.mjs` | 잔 6가지 그림(`docs/drinks.png`)을 한 번 만들 때 |

## 비용 · 보안

- AI 그림 1장 약 100원. 1인 최대 2장, IP당 10분 4장, 하루 전체 300장 상한(약 3만 원).
- 한 브라우저는 회식마다 캐릭터를 한 번만 만든다(다시 그리기 1번 포함). 마스터가 '참가자 모두 내보내기'를 하면 풀린다. 시크릿 창 · 다른 브라우저로 오면 막지 못하고, IP 제한이 남는다.
- 사진 원본 · AI 원본 시트는 저장하지 않음. 서버에는 폰이 자른 작은 atlas만.
- 참가자 토큰(본인 폰만), 비밀번호 5번 틀리면 10분 잠금, 로고 · 유니폼은 PNG · JPEG · WebP만(파일 앞부분으로 확인, SVG 안 받음).
- API는 Pages 주소에서 온 요청만 받는다(`ALLOWED_ORIGINS`). AI 키는 Worker 비밀값에만 있다.
