// 윈도우 크롬 흉내 시험(F3): 윈도우로 보이게 한 브라우저에서 Ctrl 표시·Ctrl 단축키, 그리고
// 설치 글꼴이 아니라 편집기 폴더의 웹 글꼴로 그려지는지(CDP getPlatformFontsForNode 의 isCustomFont)를 본다.
// 맥에는 같은 글꼴이 ~/Library/Fonts 에 깔려 있으므로, isCustomFont 가 거짓이면 설치 글꼴에 기댄 것이다.
import { chromium, URL } from './pw.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA });
await context.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'Win32' });
  Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: 'Windows', mobile: false, brands: [] }) });
});
const page = await context.newPage();
const errors = [], miss = [], outside = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('response', r => { if (r.status() >= 400 && !/favicon/.test(r.url())) miss.push(r.status() + ' ' + r.url()); });
page.on('request', r => { const u = r.url(); if (!u.startsWith(URL) && !/^(data|blob):/.test(u)) outside.push(u); });

await page.goto(URL);
await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));

// ---- 1. 윈도우로 알아보고 Ctrl 로 표시 ----
ok('윈도우로 알아봄(isMac 거짓)', await page.evaluate(() => HE.isMac === false));
const macMarks = await page.evaluate(() => {
  const bad = [];
  document.querySelectorAll('[title], [aria-label]').forEach(el => {
    for (const a of ['title', 'aria-label']) { const v = el.getAttribute(a); if (v && /[⌘⌥]/.test(v)) bad.push(v); }
  });
  if (/[⌘⌥]/.test(document.body.innerText)) bad.push('본문 글자');
  return bad;
});
ok('화면에 ⌘·⌥ 표시 없음', macMarks.length === 0, JSON.stringify(macMarks.slice(0, 5)));
const ctrlTips = await page.evaluate(() => [...document.querySelectorAll('[title]')].filter(e => /Ctrl\+/.test(e.title)).length);
ok('Ctrl+ 표시가 있는 단추가 있음', ctrlTips > 0, String(ctrlTips));

// ---- 2. Ctrl 단축키는 되고 ⌘(Meta)는 안 됨 ----
const count = () => page.evaluate(() => HE.store.slide().objects.length);
await page.evaluate(() => { document.activeElement?.blur?.(); HE.store.setSel([HE.store.slide().objects[0].id]); });
const n0 = await count();
await page.keyboard.press('Meta+d'); await page.waitForTimeout(150);
ok('⌘D 는 윈도우에서 복제 안 함', await count() === n0, `${n0} → ${await count()}`);
await page.keyboard.press('Control+d'); await page.waitForTimeout(150);
ok('Ctrl+D 복제', await count() === n0 + 1, `${n0} → ${await count()}`);
await page.keyboard.press('Control+z'); await page.waitForTimeout(150);
ok('Ctrl+Z 되돌리기', await count() === n0, String(await count()));
await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(150);
ok('Ctrl+Shift+Z 다시 하기', await count() === n0 + 1, String(await count()));
await page.keyboard.press('Control+a'); await page.waitForTimeout(100);
ok('Ctrl+A 모두 고르기', await page.evaluate(() => HE.store.sel.length === HE.store.slide().objects.filter(o => !o.hidden).length));

// ---- 3. 팩 글꼴 41종이 웹 글꼴로 그려짐 ----
const fams = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'web', 'data', 'fonts.json'), 'utf8')).families.map(f => f.name);
await page.evaluate(names => {
  const d = HE.model.newDoc();
  d.slides[0].objects = names.map((n, i) => HE.model.newObj('text', { x: 20 + (i % 4) * 310, y: 10 + Math.floor(i / 4) * 64, w: 300, h: 60, text: 'Ag 한글 가나 ' + n, style: { font: n, size: 22, weight: 400 } }));
  HE.store.load(d); HE.view.layout();
}, fams);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(800);
await page.screenshot({ path: path.join(HERE, 'out', 'win-fonts.png') });
const cdp = await context.newCDPSession(page);
await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
const ids = await page.evaluate(() => HE.store.slide().objects.map(o => o.id));
const bad = [];
for (let i = 0; i < ids.length; i++) {
  const sel = `#stage .he-slide > [data-id="${ids[i]}"]`;
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel + ', ' + sel + ' *' });
  const used = [];
  for (const nid of nodeIds) {
    try { const r = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: nid }); used.push(...r.fonts); } catch { /* 글자 없는 칸 */ }
  }
  const sys = used.filter(f => !f.isCustomFont && f.glyphCount > 0), web = used.filter(f => f.isCustomFont && f.glyphCount > 0);
  if (!web.length || sys.length) bad.push(`${fams[i]}: 웹 ${web.map(f => f.familyName).join('/')} · 설치 ${sys.map(f => f.familyName + '(' + f.glyphCount + ')').join('/')}`);
}
ok(`팩 글꼴 ${fams.length}종 모두 웹 글꼴로 그림(설치 글꼴 0)`, bad.length === 0, '\n  ' + bad.join('\n  '));

// ---- 4. 디자인 고르기 창 미리보기 그림이 편집기 폴더에서 옴 ----
await page.evaluate(() => HE.run('design-open'));
await page.waitForSelector('.pk-modal .pk-card', { timeout: 5000 }).catch(() => {});
await page.evaluate(async () => { for (const c of document.querySelectorAll('.pk-modal .pk-card')) { c.scrollIntoView(); await new Promise(r => setTimeout(r, 15)); } });
await page.waitForTimeout(1000);
const imgs = await page.evaluate(() => [...document.querySelectorAll('.pk-modal .pk-card img')].map(i => ({ src: i.src, ok: i.complete && i.naturalWidth > 0 })));
ok('미리보기 그림 100장 이상', imgs.length >= 100, String(imgs.length));
ok('미리보기 그림 모두 열림', imgs.every(i => i.ok), JSON.stringify(imgs.filter(i => !i.ok).slice(0, 3)));
// 미리보기 그림 폴더는 공개 저장소에 넣지 않는다. 폴더가 없으면 팩 색으로 채운 칸(data:)이 나와야 한다
const own = fs.existsSync(path.join(HERE, '..', 'web', 'data', 'previews')) ? URL : 'data:image/svg+xml';
ok('미리보기 그림이 편집기 안에서 옴(서버 경로 또는 색 칸)', imgs.every(i => i.src.startsWith(own)), JSON.stringify(imgs.filter(i => !i.src.startsWith(own)).slice(0, 3)).slice(0, 300));
await page.screenshot({ path: path.join(HERE, 'out', 'win-packs.png') });

ok('편집기 밖 주소 요청 없음', outside.length === 0, JSON.stringify(outside.slice(0, 5)));
ok('4xx·5xx 응답 없음', miss.length === 0, JSON.stringify(miss.slice(0, 5)));
ok('콘솔 오류 없음', errors.length === 0, JSON.stringify(errors.slice(0, 5)));
console.log(`통과 ${pass} / 실패 ${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
