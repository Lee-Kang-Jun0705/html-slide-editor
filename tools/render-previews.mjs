// [파일 가이드] 디자인 팩 미리보기 그림 생성기: 100팩 × 5장(cover, s1~s4)을 편집기 자신으로 그려 web/data/previews/<팩 id>/ 에 webp 로 저장한다
// 쓰임: node tools/render-previews.mjs [--only 팩id,팩id] [--port 48761] [--chrome 경로]  (Node 22, 표준 모듈만. 설치할 꾸러미 없음)
// 짜임: 임시 서버(별도 포트)와 헤드리스 크롬을 띄우고 → web/preview.html?pack=&tpl= 을 열어 글꼴이 올라오면 → 400×225 로 찍어 webp 로 저장 → 모두 끈다
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web', 'data', 'previews');
const CHROME_DEFAULT = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// 파일 이름 → 새 장 꼴(packs.js 의 layout-<꼴>). 구역 제목은 강조색 바탕이라 팩 색이 가장 뚜렷이 드러난다
const SHOTS = [['cover', 'cover'], ['s1', 'title-body'], ['s2', 'two-col'], ['s3', 'big-numbers'], ['s4', 'section']];
const SRC_W = 1280, SRC_H = 720, OUT_W = 400, QUALITY = 72;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.error('[previews]', ...a);

function parseArgs(argv) {
  const a = { only: null, port: 48761, chrome: process.env.CHROME || CHROME_DEFAULT };
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--only') a.only = argv[i + 1].split(',');
    else if (argv[i] === '--port') a.port = Number(argv[i + 1]);
    else if (argv[i] === '--chrome') a.chrome = argv[i + 1];
    else throw new Error('모르는 옵션: ' + argv[i]);
  }
  return a;
}

async function waitHttp(url, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return r; } catch { /* 아직 안 뜸 */ }
    await sleep(150);
  }
  throw new Error('응답 없음: ' + url);
}

// DevTools 프로토콜 최소 클라이언트(Node 내장 WebSocket)
async function cdpConnect(wsUrl) {
  const ws = new WebSocket(wsUrl), pending = new Map();
  let id = 0;
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP 연결 실패')); });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data), p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  return { send, close: () => ws.close() };
}

async function startChrome(a, tmp) {
  const args = ['--headless=new', `--remote-debugging-port=${a.port + 100}`, `--user-data-dir=${path.join(tmp, 'chrome')}`,
    '--no-first-run', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb', `--window-size=${SRC_W},${SRC_H}`, 'about:blank'];
  const proc = spawn(a.chrome, args, { stdio: 'ignore' });
  await waitHttp(`http://127.0.0.1:${a.port + 100}/json/version`);
  const tabs = await (await fetch(`http://127.0.0.1:${a.port + 100}/json/list`)).json();
  const page = tabs.find(t => t.type === 'page');
  const cdp = await cdpConnect(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: SRC_W, height: SRC_H, deviceScaleFactor: 1, mobile: false });
  return { proc, cdp };
}

// 한 장: 열기 → __ready 대기 → 찍기. 글꼴이 없거나 오류면 던진다
async function shoot(cdp, base, pack, tpl) {
  await cdp.send('Page.navigate', { url: `${base}/preview.html?pack=${encodeURIComponent(pack)}&tpl=${tpl}` });
  const end = Date.now() + 60000;
  for (;;) {
    const r = await cdp.send('Runtime.evaluate', { expression: 'window.__ready ? JSON.stringify({e: window.__error || null, f: window.__missingFonts || []}) : null' });
    if (r.result.value) { const s = JSON.parse(r.result.value); if (s.e) throw new Error(s.e); if (s.f.length) log('글꼴 못 찾음(폴백으로 그려짐):', pack, tpl, s.f.join(',')); break; }
    if (Date.now() > end) throw new Error('시간 초과(__ready 안 켜짐)');
    await sleep(60);
  }
  const shot = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: QUALITY, clip: { x: 0, y: 0, width: SRC_W, height: SRC_H, scale: OUT_W / SRC_W } });
  return Buffer.from(shot.data, 'base64');
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const t0 = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'he-previews-'));
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, PORT: String(a.port), HE_DOCS: path.join(tmp, 'docs') } });
  let chrome = null, fail = 0, done = 0;
  try {
    const base = `http://127.0.0.1:${a.port}`;
    await waitHttp(base + '/data/packs.json');
    const packs = (await (await fetch(base + '/data/packs.json')).json()).packs.map(p => p.id).filter(id => !a.only || a.only.includes(id));
    chrome = await startChrome(a, tmp);
    for (const id of packs) {
      fs.mkdirSync(path.join(OUT, id), { recursive: true });
      for (const [name, tpl] of SHOTS) {
        try { fs.writeFileSync(path.join(OUT, id, name + '.webp'), await shoot(chrome.cdp, base, id, tpl)); done++; }
        catch (e) { fail++; log('실패', id, tpl, e.message); }
      }
    }
    log(`저장 ${done}장, 실패 ${fail}장, ${((Date.now() - t0) / 1000).toFixed(1)}초`);
  } finally {
    if (chrome) { chrome.cdp.close(); chrome.proc.kill(); }
    server.kill();
    await sleep(300);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exitCode = fail ? 1 : 0;
}

main().catch(e => { console.error('[previews] 중단:', e.message); process.exit(1); });
