// 화면(docs/*.html) 안 <script type="module"> 문법 점검: node tools/check-html.mjs  (배포 전에 돌린다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../docs/', import.meta.url));
let bad = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
  const src = fs.readFileSync(dir + f, 'utf8');
  for (const [i, m] of [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].entries()) {
    const tmp = path.join(os.tmpdir(), `check-${f}-${i}.mjs`); fs.writeFileSync(tmp, m[1]);
    try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); console.log('ok', f) }
    catch (e) { bad++; console.error('문법 오류', f, String(e.stderr).split('\n').slice(0, 4).join('\n')) }
  }
}
process.exit(bad ? 1 : 0);
