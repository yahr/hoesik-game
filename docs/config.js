// API 주소. GitHub Pages 에서는 Cloudflare Worker, 로컬(wrangler dev)에서는 같은 주소라 비워 둔다.
window.API = location.hostname.endsWith('github.io') ? 'https://hoesik-game-api.jeonmukdae.workers.dev' : '';
