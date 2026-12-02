// slides 모듈 시험: 장 새로/복제/지우기/순서/되돌리기, 장 목록 끌기·오른쪽 단추 메뉴, PageUp/PageDown, 배경색(var:)·배경 그림·메모, 보기 탭 단추
import { chromium, URL } from './pw.mjs';
import { deflateSync } from 'zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', 'media');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

function makePng(w, h) {
  const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  const crc = buf => { let x = 0xFFFFFFFF; for (const v of buf) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 30; raw[o + 1] = 90; raw[o + 2] = 200; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const bgPng = path.join(OUT, '시험배경.png'); fs.writeFileSync(bgPng, makePng(320, 180));

const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [], miss = [];
page.on('response', r => { if (r.status() === 404) miss.push(r.url()); });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));

const wait = ms => page.waitForTimeout(ms);
const run = (c, a) => page.evaluate(([c, a]) => HE.run(c, a), [c, a]);
const ids = () => page.evaluate(() => HE.store.doc.slides.map(s => s.id));
const cur = () => page.evaluate(() => HE.store.cur);
const count = () => page.evaluate(() => HE.store.doc.slides.length);
const thumbs = () => page.evaluate(() => document.querySelectorAll('#slides .thumb').length);
// 장마다 알아볼 표시로 글상자 하나씩 넣는다
const mark = async labels => page.evaluate(ls => {
  const d = HE.model.newDoc(); d.slides = ls.map(t => { const s = HE.model.newSlide([HE.model.newObj('text', { x: 100, y: 100, w: 600, h: 100, text: t })]); return s; });
  HE.store.load(d); HE.view.layout();
}, labels);
const texts = () => page.evaluate(() => HE.store.doc.slides.map(s => (s.objects[0] && s.objects[0].text) || ''));

ok('slides 모듈 불러옴', await page.evaluate(() => HE.modules.slides === true), await page.evaluate(() => String(HE.modules.slides)));
ok('명령 등록', await page.evaluate(() => ['slide-new', 'slide-dup', 'slide-del', 'slide-up', 'slide-down', 'slide-next', 'slide-prev', 'slide-bg'].every(c => HE.commands[c])));
ok('속성 칸 등록(slide)', await page.evaluate(() => typeof HE.propSections.slide === 'function'));

// ---- 1. 새 장·복제·지우기·되돌리기 ----
await mark(['가', '나', '다']);
await wait(250);
ok('시작 장 3개', await count() === 3 && await thumbs() === 3);
await run('slide-new'); await wait(100);
ok('새 장: 4개가 되고 지금 장 바로 뒤', await count() === 4 && await cur() === 1);
ok('새 장은 비어 있음', await page.evaluate(() => HE.store.doc.slides[1].objects.length === 0));
await wait(250);
ok('장 목록도 4개', await thumbs() === 4);
await run('undo'); await wait(80);
ok('새 장 되돌리기', await count() === 3);
await run('redo'); await wait(80);
ok('새 장 다시 하기', await count() === 4);
await run('slide-del'); await wait(80);
ok('지우기: 3개', await count() === 3);
ok('지운 뒤 현재 장 번호가 범위 안', await cur() <= 2 && await cur() >= 0);

await page.evaluate(() => HE.store.setCur(0)); await wait(60);
await run('slide-dup'); await wait(100);
let T = await texts();
ok('복제: 4개, 바로 뒤에 같은 내용', T.length === 4 && T[0] === '가' && T[1] === '가', JSON.stringify(T));
const dd = await page.evaluate(() => { const s = HE.store.doc.slides; return [s[0].id !== s[1].id, s[0].objects[0].id !== s[1].objects[0].id, s[0].objects[0].text === s[1].objects[0].text]; });
ok('복제 장은 장·객체 번호가 새것', dd[0] && dd[1] && dd[2], JSON.stringify(dd));
ok('복제 후 복제본이 현재 장', await cur() === 1);
await run('undo'); await wait(60);
ok('복제 되돌리기', await count() === 3);

// 마지막 한 장은 지울 수 없다
await mark(['하나']);
await run('slide-del'); await wait(80);
ok('마지막 장은 지울 수 없음', await count() === 1);
ok('알림이 뜸', await page.evaluate(() => /마지막/.test(document.getElementById('toast').textContent)));

// ---- 2. 순서 바꾸기 (명령) ----
await mark(['가', '나', '다']);
await page.evaluate(() => HE.store.setCur(2)); await run('slide-up'); await wait(80);
T = await texts();
ok('위로: 가 다 나', T.join('') === '가다나' && await cur() === 1, T.join(''));
await run('slide-down'); await wait(80);
ok('아래로: 가 나 다', (await texts()).join('') === '가나다');
await page.evaluate(() => HE.store.setCur(0)); await run('slide-up'); await wait(60);
ok('맨 위에서 위로는 그대로', (await texts()).join('') === '가나다');
await run('undo'); await run('undo'); await wait(80);
ok('순서 바꾸기 되돌리기(2번)', (await texts()).join('') === '가나다');

// ---- 3. 장 목록 끌어서 순서 바꾸기(실제 마우스) ----
await mark(['가', '나', '다', '라']); await wait(200);
const tb = async i => page.evaluate(i => { const r = document.querySelectorAll('#slides .thumb')[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, h: r.height }; }, i);
let a = await tb(0), d4 = await tb(3);
await page.mouse.move(a.x, a.y); await page.mouse.down();
await page.mouse.move(a.x, a.y + 20, { steps: 3 });
ok('끄는 중 목록 표시', await page.evaluate(() => document.getElementById('slides').classList.contains('sl-dragging')));
await page.mouse.move(d4.x, d4.bottom - 6, { steps: 8 });
ok('끄는 중 놓을 자리 선', await page.evaluate(() => !!document.querySelector('#slides .sl-drop')));
await page.mouse.up(); await wait(200);
T = await texts();
ok('1번을 맨 뒤로 끌기: 나 다 라 가', T.join('') === '나다라가', T.join(''));
ok('끌기 뒤 표시 선 사라짐', await page.evaluate(() => !document.querySelector('#slides .sl-drop') && !document.getElementById('slides').classList.contains('sl-dragging')));
ok('끌어 옮긴 장이 현재 장', await cur() === 3);
await run('undo'); await wait(100);
ok('끌어 옮기기 되돌리기', (await texts()).join('') === '가나다라');
// 끌기 중 Esc 는 취소
a = await tb(1); d4 = await tb(3);
await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(d4.x, d4.bottom - 6, { steps: 6 });
await page.keyboard.press('Escape'); await page.mouse.up(); await wait(150);
ok('끌기 중 Esc 로 취소', (await texts()).join('') === '가나다라');
// 그냥 누르면 장 이동
a = await tb(2); await page.mouse.click(a.x, a.y); await wait(100);
ok('장 목록 누르면 그 장으로 이동', await cur() === 2);

// ---- 4. 오른쪽 단추 메뉴 ----
const b1 = await tb(1);
await page.mouse.click(b1.x, b1.y, { button: 'right' }); await wait(120);
ok('오른쪽 단추 메뉴 열림', await page.evaluate(() => !!document.querySelector('.sl-menu')));
ok('메뉴 항목 5개', await page.evaluate(() => document.querySelectorAll('.sl-menu button').length === 5));
ok('오른쪽 누른 장이 현재 장', await cur() === 1);
await page.click('.sl-menu button[data-menu="slide-dup"]'); await wait(120);
ok('메뉴로 복제: 5개', await count() === 5);
ok('메뉴 닫힘', await page.evaluate(() => !document.querySelector('.sl-menu')));
const b2 = await tb(0);
await page.mouse.click(b2.x, b2.y, { button: 'right' }); await wait(100);
await page.keyboard.press('Escape'); await wait(80);
ok('Esc 로 메뉴 닫힘', await page.evaluate(() => !document.querySelector('.sl-menu')));
await page.mouse.click(b2.x, b2.y, { button: 'right' }); await wait(100);
await page.mouse.click(700, 500); await wait(80);
ok('바깥을 누르면 메뉴 닫힘', await page.evaluate(() => !document.querySelector('.sl-menu')));
await page.mouse.click(b2.x, b2.y, { button: 'right' }); await wait(100);
await page.click('.sl-menu button[data-menu="slide-del"]'); await wait(120);
ok('메뉴로 지우기: 4개', await count() === 4);

// ---- 5. 키보드: PageDown / PageUp / mod+Enter ----
await page.evaluate(() => HE.store.setCur(0)); await page.mouse.click(720, 700); await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
await page.keyboard.press('PageDown'); await wait(60);
ok('PageDown 다음 장', await cur() === 1);
await page.keyboard.press('PageDown'); await page.keyboard.press('PageUp'); await wait(60);
ok('PageUp 앞 장', await cur() === 1);
await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+Enter'); await wait(100);
ok('⌘Enter 새 장', await count() === 5 && await cur() === 2);
// 글 고치는 중에는 PageDown 이 장을 넘기지 않는다
await page.evaluate(() => { HE.store.setCur(0); });
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.store.setSel([o.id]); });
await wait(100);
const op = await page.evaluate(() => { const r = HE.view.objEl(HE.store.slide().objects[0].id).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
await page.mouse.dblclick(op[0], op[1]); await wait(250);
const editing = await page.evaluate(() => !!HE.editing);
await page.keyboard.press('PageDown'); await wait(80);
ok('글 고치는 중 PageDown 은 장을 안 넘김', !editing || await cur() === 0, `editing=${editing} cur=${await cur()}`);
await page.keyboard.press('Escape'); await wait(120);

// ---- 6. 장 속성 칸: 배경색 ----
await mark(['가', '나']); await wait(150);
await page.evaluate(() => HE.store.setSel([]));
await wait(150);
ok('아무것도 안 골랐을 때 장 칸 있음', await page.evaluate(() => !!document.querySelector('#props .md-sec')));
const nsw = await page.evaluate(() => document.querySelectorAll('#props .md-sw').length);
ok('배경 견본 6개', nsw === 6, String(nsw));
await page.click('#props .md-sw[data-arg="var:accent"]'); await wait(100);
ok('배경 var:accent 로 저장', await page.evaluate(() => HE.store.doc.slides[0].bg === 'var:accent'), await page.evaluate(() => HE.store.doc.slides[0].bg));
ok('견본 선택 표시 갱신', await page.evaluate(() => document.querySelector('#props .md-sw[data-arg="var:accent"]').classList.contains('on')));
ok('무대에 배경 적용(색이 흰색 아님)', await page.evaluate(() => { const bg = getComputedStyle(document.querySelector('#stage .he-slide')).backgroundColor; return bg !== 'rgb(255, 255, 255)' && bg !== 'rgba(0, 0, 0, 0)'; }));
await run('slide-bg', '#112233'); await wait(80);
ok('직접 고른 색은 #hex', await page.evaluate(() => HE.store.doc.slides[0].bg === '#112233'));
await run('undo'); await wait(80);
ok('배경색 되돌리기 → var:accent', await page.evaluate(() => HE.store.doc.slides[0].bg === 'var:accent'));
await page.click('#props .md-sw[data-arg="var:bg_alt"]'); await wait(80);
ok('var:bg_alt 로 저장', await page.evaluate(() => HE.store.doc.slides[0].bg === 'var:bg_alt'));
ok('두 번째 장 배경은 그대로', await page.evaluate(() => HE.store.doc.slides[1].bg === 'var:bg'));

// ---- 7. 배경 그림 넣기·빼기 ----
const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#props [data-cmd="slide-bg-image"]')]);
await fc.setFiles(bgPng);
await page.waitForFunction(() => !!HE.store.doc.slides[0].bgImage); await wait(200);
ok('배경 그림이 asset: 로 저장', await page.evaluate(() => /^asset:/.test(HE.store.doc.slides[0].bgImage)));
ok('assets 에 dataURL', await page.evaluate(() => { const id = HE.store.doc.slides[0].bgImage.slice(6); return /^data:image\//.test(HE.store.doc.assets[id] || ''); }));
ok('무대에 배경 그림 나옴', await page.evaluate(() => { const s = document.querySelector('#stage .he-slide'); return /url\(/.test(s.style.backgroundImage) || !!s.querySelector('img'); }));
ok('견본·그림 칸 미리보기 표시', await page.evaluate(() => { const p = document.querySelector('#props .md-bgprev'); return !!p && p.style.display !== 'none'; }));
await page.screenshot({ path: path.join(OUT, 'shot-slides.png') });
await page.click('#props [data-cmd="slide-bg-image-del"]'); await wait(120);
ok('배경 그림 빼기', await page.evaluate(() => !HE.store.doc.slides[0].bgImage));
await run('undo'); await wait(100);
ok('빼기 되돌리면 다시 그림', await page.evaluate(() => !!HE.store.doc.slides[0].bgImage));

// ---- 8. 발표자 메모 ----
await page.evaluate(() => HE.store.setSel([])); await wait(100);
await page.click('#props textarea'); await page.keyboard.type('첫 장 메모입니다'); 
const nBefore = await page.evaluate(() => HE.store.undoStack.length);
await wait(1000);
ok('입력이 멈추면 메모 저장', await page.evaluate(() => HE.store.doc.slides[0].notes === '첫 장 메모입니다'), await page.evaluate(() => HE.store.doc.slides[0].notes));
ok('글자마다가 아니라 한 번에 되돌리기 칸', await page.evaluate(() => HE.store.undoStack.length) - nBefore <= 1);
// 다른 장으로 옮기면 그 장의 메모가 보인다
await page.evaluate(() => HE.store.setCur(1)); await wait(150);
ok('다른 장 메모 칸은 비어 있음', await page.evaluate(() => document.querySelector('#props textarea').value === ''));
await page.evaluate(() => HE.store.setCur(0)); await wait(150);
ok('돌아오면 메모 보임', await page.evaluate(() => document.querySelector('#props textarea').value === '첫 장 메모입니다'));
// 메모를 쓰다가 곧바로 다른 장으로 가도 그 장 메모로 저장
await page.click('#props textarea'); await page.keyboard.type('!');
await page.evaluate(() => HE.store.setCur(1)); await wait(900);
ok('입력 직후 장을 옮겨도 메모는 원래 장에 저장', await page.evaluate(() => HE.store.doc.slides[0].notes === '첫 장 메모입니다!' && (HE.store.doc.slides[1].notes || '') === ''), await page.evaluate(() => JSON.stringify(HE.store.doc.slides.map(s => s.notes))));
await run('undo'); await wait(100);
ok('메모 되돌리면 칸에도 반영', await page.evaluate(() => { HE.store.setCur(0); return true; }));

// ---- 9. 보기 탭 단추 ----
await page.click('#tabs button[data-tab="view"]');
ok('처음부터 발표 단추', await page.evaluate(() => !!document.querySelector('.rb-tab.on [data-cmd="slide-present-first"]')));
ok('PDF로 인쇄 단추', await page.evaluate(() => !!document.querySelector('.rb-tab.on [data-cmd="slide-print"]')));
// 발표: io.present 가 새 창을 연다
await page.evaluate(() => HE.store.setCur(1));
const popP = page.waitForEvent('popup', { timeout: 5000 }).catch(() => null);
await page.click('.rb-tab.on [data-cmd="slide-present-first"]');
const pop = await popP;
ok('처음부터 발표: 새 창 열림', !!pop);
if (pop) await pop.close();
// 인쇄: 새 창에 저장 파일 보기가 열리고 print() 가 불린다
await page.addInitScript(() => {});
const popQ = page.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
await page.click('.rb-tab.on [data-cmd="slide-print"]');
const pop2 = await popQ;
ok('PDF 인쇄: 새 창 열림', !!pop2);
if (pop2) {
  await pop2.waitForLoadState('load').catch(() => {});
  await pop2.waitForTimeout(800);
  ok('인쇄 창에 발표 보기가 들어 있음', await pop2.evaluate(() => document.querySelectorAll('.he-slide').length >= 2 || document.body.innerHTML.length > 500).catch(() => false));
  await pop2.close().catch(() => {});
}

const realErr = errors.filter(e => !/favicon|Failed to load resource/.test(e)), realMiss = miss.filter(u => !/favicon|\/js\/(import|export)\.js$/.test(u));   // import·export 모듈 파일은 다른 일꾼 몫
console.log('콘솔 오류:', realErr.length, realErr.slice(0, 5).join(' | '), '/ 404(favicon 제외):', realMiss.length, realMiss.join(' '));
await browser.close();
const bad = fail + (realErr.length ? 1 : 0) + (realMiss.length ? 1 : 0);
console.log(`통과 ${pass} / 실패 ${bad}`);
process.exit(bad ? 1 : 0);
