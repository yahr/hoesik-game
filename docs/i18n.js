// 다국어(한국어 · 영어 · 크메르어 · 러시아어): 화면의 한국어 문구를 서버(/api/tr → Claude, D1 캐시)로 번역해 바꿔 끼운다.
// 큰 화면(마스터)은 한국어 그대로. 숫자는 {0} 자리로 바꿔 번역하므로 "30 / 80걸음" 같은 문구도 한 번만 번역한다.
(() => {
  const LANGS = { ko: '한국어', en: 'English', km: 'ខ្មែរ', ru: 'Русский' };
  const q = new URLSearchParams(location.search), page = location.pathname.split('/').pop();
  if (!(/^join(\.html)?$/.test(page) || q.has('view'))) return; // 마스터 큰 화면은 번역하지 않는다
  let lang = localStorage.getItem('hoesik-lang') || 'ko';
  const API = window.API || '', HANGUL = /[가-힣]/;
  const cache = JSON.parse(localStorage.getItem('hoesik-tr-' + lang) || '{}'), want = new Set(), orig = new WeakMap(), done = new WeakMap();
  const norm = s => { const n = []; return [s.replace(/\d+/g, d => `{${n.push(d) - 1}}`), n] };
  const fill = (t, n) => t.replace(/\{(\d+)\}/g, (m, i) => n[i] ?? m);
  const tr = s => { if (lang === 'ko' || !HANGUL.test(s)) return s; const t = s.trim(), [k, n] = norm(t); if (k in cache) return s.replace(t, fill(cache[k], n)); if (!(Date.now() - (tried.get(k) || 0) < 15000)) { want.add(k); later() } return s };
  window.T = tr; // 다른 스크립트가 쓸 수 있게
  // 캔버스는 매 화면 T()를 부르므로 미루기(debounce)가 아니라 0.25초마다 한 번 보낸다. 실패한 문구는 15초 뒤에 다시
  let timer = 0; const tried = new Map();
  const later = () => { timer ||= setTimeout(() => { timer = 0; ask() }, 250) };
  async function ask() {
    const texts = [...want].filter(k => !(k in cache)).slice(0, 40); texts.forEach(k => { want.delete(k); tried.set(k, Date.now()) }); if (want.size) later(); if (!texts.length) return;
    try {
      const r = await fetch(API + '/api/tr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang, texts }) }).then(r => r.json());
      Object.assign(cache, r.tr || {}); localStorage.setItem('hoesik-tr-' + lang, JSON.stringify(cache)); walk(document.body);
    } catch {}
  }
  function node(n) {
    if (n.nodeType === 3) {
      const v = n.nodeValue; if (done.get(n) === v) return; // 우리가 바꿔 넣은 값
      if (lang === 'ko') { if (orig.has(n) && done.get(n) === v) n.nodeValue = orig.get(n); return }
      orig.set(n, v); const t = tr(v); if (t !== v) { done.set(n, t); n.nodeValue = t }
    } else if (n.nodeType === 1) {
      if (/^(SCRIPT|STYLE|CANVAS|TEXTAREA)$/.test(n.tagName) || n.closest?.('.notr')) return;
      if (n.placeholder && HANGUL.test(n.placeholder)) n.placeholder = tr(n.placeholder);
      for (const c of n.childNodes) node(c);
    }
  }
  const walk = r => r && node(r);
  new MutationObserver(ms => { if (lang === 'ko') return; for (const m of ms) m.type === 'characterData' ? node(m.target) : m.addedNodes.forEach(node) })
    .observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  for (const f of ['alert', 'confirm', 'prompt']) { const o = window[f].bind(window); window[f] = (m, ...a) => o(typeof m === 'string' ? tr(m) : m, ...a) }
  // 언어 고르기 단추(오른쪽 위)
  const pick = document.createElement('select'); pick.className = 'notr'; pick.setAttribute('aria-label', 'Language');
  pick.style.cssText = 'position:fixed;top:10px;right:10px;z-index:20;font:15px system-ui,sans-serif;padding:6px 8px;border-radius:10px;border:2px solid #5a4380;background:#1d1430;color:#fff';
  for (const [k, v] of Object.entries(LANGS)) pick.append(new Option('🌐 ' + v, k, false, k === lang));
  pick.onchange = () => { localStorage.setItem('hoesik-lang', pick.value); location.reload() };
  const start = () => { document.body.append(pick); if (lang !== 'ko') { document.documentElement.lang = lang; walk(document.body) } };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start();
})();
