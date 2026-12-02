// 시험 묶음을 차례로 돌린다(맥·윈도우 공통). 묶음마다 문서 폴더와 포트를 따로 준 서버를 띄우고, 끝나면 끈다.
// 실행: node test/run-all.mjs [묶음 이름 ...]   파이썬 이름이 python3 가 아니면 HE_PYTHON=python 을 준다
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL = ['canvas', 'canvas-asset', 'slides', 'panels', 'media', 'packs', 'import', 'export', 'export-rows', 'export-svg',
  'import-save-export', 'save-overwrite', 'base-requests', 'win', 'memo', 'style'];
const names = process.argv.length > 2 ? process.argv.slice(2) : ALL;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitUp(url) {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(url + 'api/export-info')).ok) return true; } catch { /* 아직 안 떴다 */ }
    await sleep(200);
  }
  return false;
}

async function runOne(name, port) {
  const docs = path.join('test', 'out', name), url = `http://127.0.0.1:${port}/`;
  fs.mkdirSync(path.join(ROOT, docs), { recursive: true });
  const env = { ...process.env, PORT: String(port), HE_DOCS: docs, HE_URL: url, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' };
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: 'ignore' });
  try {
    if (!await waitUp(url)) return { name, code: 1, note: '서버가 뜨지 않음' };
    const test = spawn(process.execPath, [path.join('test', name + '.test.mjs')], { cwd: ROOT, env, stdio: 'inherit' });
    return { name, code: await new Promise(r => test.on('close', r)) };
  } finally { server.kill(); }
}

const results = [];
for (const [i, name] of names.entries()) {
  console.log(`\n=== ${name} ===`);
  results.push(await runOne(name, 48800 + i));
}
console.log('\n' + results.map(r => `${r.code === 0 ? '통과' : '실패'}  ${r.name}${r.note ? ' (' + r.note + ')' : ''}`).join('\n'));
process.exit(results.some(r => r.code !== 0) ? 1 : 0);
