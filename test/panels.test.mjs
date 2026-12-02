// panels 모듈 시험: 도형 넣기·글 고치기(실제 키보드)·일부 글자 꾸미기·객체 전체 꾸미기·속성 칸 숫자·테마 색 견본
import { chromium, URL } from './pw.mjs';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [], miss = [];
page.on('response', r => { if (r.status() === 404) miss.push(r.url().replace(/^https?:\/\/[^/]+/, '')); });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.addInitScript(() => { Object.defineProperty(navigator, 'userAgentData', { get: () => undefined }); });
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));

const objs = () => page.evaluate(() => JSON.parse(JSON.stringify(HE.store.slide().objects)));
const byId = id => page.evaluate(id => { const o = HE.store.slide().objects.find(x => x.id === id); return o ? JSON.parse(JSON.stringify(o)) : null; }, id);
const run = (cmd, arg) => page.evaluate(([c, a]) => HE.run(c, a), [cmd, arg]);
const setup = list => page.evaluate(list => {
  const d = HE.model.newDoc(); d.slides[0].objects = list.map(o => HE.model.newObj(o.type, o)); HE.store.load(d); HE.view.layout();
}, list);
const undoN = () => page.evaluate(() => HE.store.undoStack.length);
const press = k => page.keyboard.press(k);
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

ok('panels 모듈 불러옴', await page.evaluate(() => HE.modules.panels === true), await page.evaluate(() => String(HE.modules.panels)));
ok('글 고치기 등록(text·shape)', await page.evaluate(() => typeof HE.editors.text === 'function' && typeof HE.editors.shape === 'function'));

// ---- 1. 도형 5종 넣기 ----
await setup([]);
for (const c of ['insert-rect', 'insert-round', 'insert-ellipse', 'insert-line']) await run(c);
let L = await objs();
ok('도형 4종 들어감', L.length === 4, String(L.length));
ok('사각형 shape=rect', L[0]?.shape === 'rect');
ok('둥근 사각형 radius 28', L[1]?.style?.radius === 28);
ok('원 w==h', L[2]?.shape === 'ellipse' && L[2].w === L[2].h);
ok('선 shape=line h=0', L[3]?.shape === 'line' && L[3].h === 0);
ok('장 가운데(사각형)', Math.abs(L[0].x + L[0].w / 2 - 640) <= 1 && Math.abs(L[0].y + L[0].h / 2 - 360) <= 1, JSON.stringify([L[0].x, L[0].y, L[0].w, L[0].h]));
ok('넣은 것이 골라짐', await page.evaluate(() => HE.store.sel.length === 1 && HE.store.sel[0] === HE.store.slide().objects.at(-1).id));
ok('선은 글 고치기 안 함', await page.evaluate(() => { HE.editors.shape(HE.store.slide().objects.at(-1), null); return HE.editing === null; }));

// ---- 2. 글상자 넣기 → 바로 글 고치기 → 실제 키보드 입력 → commit → 되돌리기 ----
await setup([]);
await run('insert-text');
ok('글상자 넣고 바로 고치는 중', await page.evaluate(() => !!HE.editing && document.activeElement?.classList.contains('he-text')));
const tid = await page.evaluate(() => HE.editing);
await page.keyboard.type('안녕하세요 ABC');
await press('Escape');
let t = await byId(tid);
ok('Esc 로 끝나고 글이 저장됨', t && /안녕하세요 ABC/.test(t.text || ''), JSON.stringify(t?.text));
ok('끝나면 editing 비움', await page.evaluate(() => HE.editing === null));
const n1 = await undoN();
await page.evaluate(() => HE.store.undo());
t = await byId(tid);
ok('되돌리면 입력 전 글로', t && !/안녕하세요/.test(t.text || ''), JSON.stringify(t?.text));
await page.evaluate(() => HE.store.redo());
t = await byId(tid);
ok('다시 하면 글 돌아옴', t && /안녕하세요 ABC/.test(t.text || ''));

// ---- 3. 두 번 누르기로 고치기 시작 → 바깥 누르기로 끝 → 일부 글자만 굵게 ----
await setup([{ id: 'T1', type: 'text', x: 200, y: 200, w: 500, h: 100, text: 'ABCDEF' }, { id: 'T2', type: 'text', x: 200, y: 400, w: 400, h: 80, text: '둘째' }]);
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.store.setSel([o.id]); HE.editors.text(o, HE.view.objEl(o.id)); });
ok('고치는 중 ctx.editing=T1', await page.evaluate(() => HE.editing === 'T1'));
await page.keyboard.press(MOD + '+a');
await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Home');
await page.keyboard.down('Shift'); for (let i = 0; i < 3; i++) await press('ArrowRight'); await page.keyboard.up('Shift');
await press(MOD + '+b');
await press('Escape');
t = await byId('T1');
ok('앞 세 글자만 굵게', /<(b|strong)>ABC<\/(b|strong)>DEF/.test(t.text || ''), JSON.stringify(t.text));
ok('객체 전체 굵기는 그대로', !(t.style.weight >= 600));

// 일부 글자 색(테마 해석값 hex)·크기
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.editors.text(o, HE.view.objEl(o.id)); });
await page.keyboard.press(MOD + '+a');
await run('fmt-size-up');
await press('Escape');
t = await byId('T1');
ok('고치는 중 글자 크게 → 인라인 font-size px', /font-size:\s*\d+px/.test(t.text || ''), JSON.stringify(t.text));

// 바깥 누르기로 끝
await page.evaluate(() => { const o = HE.store.slide().objects[1]; HE.editors.text(o, HE.view.objEl(o.id)); });
await page.keyboard.type('X');
const sb = await page.evaluate(() => { const r = document.querySelector('#stage .he-slide').getBoundingClientRect(); return { x: r.left + 8, y: r.bottom - 8 }; });
await page.mouse.click(sb.x, sb.y);
ok('바깥 누르면 끝남', await page.evaluate(() => HE.editing === null));
ok('바깥 누른 글 저장', /X/.test((await byId('T2')).text || ''), JSON.stringify((await byId('T2')).text));

// ---- 4. 객체 전체 크기·색·굵게 (여러 개 동시) ----
await setup([{ id: 'A', type: 'text', x: 100, y: 100, w: 300, h: 80, text: '가' }, { id: 'B', type: 'shape', shape: 'rect', x: 500, y: 100, w: 300, h: 80, text: '나' }]);
await page.evaluate(() => HE.store.setSel(['A', 'B']));
await page.fill('.pn-size', '40'); await page.dispatchEvent('.pn-size', 'change');
let A = await byId('A'), B = await byId('B');
ok('여러 개 크기 40 동시 적용', A.style.size === 40 && B.style.size === 40, JSON.stringify([A.style.size, B.style.size]));
await run('fmt-bold');
A = await byId('A'); B = await byId('B');
ok('굵게 동시 적용', A.style.weight === 700 && B.style.weight === 700, JSON.stringify([A.style, B.style]));
await run('fmt-bold');
A = await byId('A');
ok('굵게 다시 누르면 해제', !(A.style.weight >= 600));
await run('fmt-align', 'right'); await run('fmt-valign', 'bottom');
A = await byId('A'); ok('가로·세로 맞춤', A.style.align === 'right' && A.style.valign === 'bottom');

// ---- 5. 테마 색 견본: 'var:' 로 저장 ----
await page.evaluate(() => HE.store.setSel(['B']));
await page.click('.pn-colorbtn[data-f="fill"]');
const swn = await page.evaluate(() => document.querySelectorAll('.pn-pop .pn-sw[data-v^="var:"]').length);
ok('테마 색 견본 8개', swn === 8, String(swn));
await page.click('.pn-pop .pn-sw[data-v="var:accent"]');
B = await byId('B');
ok('테마 색 고르면 var:accent 저장', B.style.fill === 'var:accent', String(B.style.fill));
await page.click('.pn-colorbtn[data-f="stroke"]');
await page.click('.pn-pop .pn-sw[data-v="var:accent2"]');
B = await byId('B'); ok('테두리색 var:accent2', B.style.stroke === 'var:accent2', String(B.style.stroke));
await page.click('.pn-colorbtn[data-f="fill"]');
await page.evaluate(() => { const i = document.querySelector('.pn-pop input[type=color]'); i.value = '#12ab34'; i.dispatchEvent(new Event('change', { bubbles: true })); });
B = await byId('B'); ok('직접 고른 색 #hex', B.style.fill === '#12ab34', String(B.style.fill));
ok('최근 색 기억', await page.evaluate(() => (localStorage.getItem('he-recent-colors') || '').includes('#12ab34')));

// ---- 6. 속성 칸 숫자 입력 ----
await page.evaluate(() => HE.store.setSel(['A']));
await page.fill('#props input[data-f="x"]', '321'); await page.dispatchEvent('#props input[data-f="x"]', 'change');
A = await byId('A'); ok('속성 칸 x=321', A.x === 321, String(A.x));
await page.fill('#props input[data-f="rot"]', '45'); await page.dispatchEvent('#props input[data-f="rot"]', 'change');
A = await byId('A'); ok('회전 45', A.rot === 45);
await page.fill('#props input[data-f="opacity"]', '50'); await page.dispatchEvent('#props input[data-f="opacity"]', 'change');
A = await byId('A'); ok('투명도 50% → 0.5', A.opacity === 0.5, String(A.opacity));
const before = await undoN();
await page.check('#props input[data-f="lock"]');
await page.fill('#props input[data-f="w"]', '600'); await page.dispatchEvent('#props input[data-f="w"]', 'change');
A = await byId('A'); ok('비율 고정: 너비 600 → 높이 160', A.w === 600 && Math.round(A.h) === 160, JSON.stringify([A.w, A.h]));
ok('속성 입력이 되돌리기 칸이 됨', (await undoN()) > before);
await page.evaluate(() => HE.store.setSel([]));
ok('고른 것 없으면 안내문', await page.evaluate(() => /고른 것이 없습니다|장|문서/.test(document.getElementById('props').textContent)));
await page.evaluate(() => HE.store.setSel(['A', 'B']));
ok('여러 개면 제목에 개수', await page.evaluate(() => /2개/.test(document.querySelector('#props .pn-title')?.textContent || '')));

// ---- 6b. 실제 두 번 누르기와 단축키 ----
await setup([{ id: 'D', type: 'text', x: 300, y: 300, w: 400, h: 80, text: '두번' }]);
const gp = await page.evaluate(() => { const r = HE.view.overlay.getBoundingClientRect(); return { l: r.left, t: r.top, s: HE.view.scale }; });
await page.mouse.dblclick(gp.l + 500 * gp.s, gp.t + 340 * gp.s);
ok('두 번 누르면 글 고치기 시작', await page.evaluate(() => HE.editing === 'D'));
await page.keyboard.type('!');
await press('Escape');
ok('두 번 눌러 고친 글 저장', /!/.test((await byId('D')).text || ''), JSON.stringify((await byId('D')).text));
await page.evaluate(() => HE.store.setSel(['D']));
await press(MOD + '+b');
ok('고른 객체에 ⌘B', (await byId('D')).style.weight === 700);
await press(MOD + '+i'); await press(MOD + '+u');
ok('⌘I·⌘U', (await byId('D')).style.italic === true && (await byId('D')).style.underline === true);

// ---- 6c. 속성 칸 첫 그림에 값이 채워짐 ----
await setup([{ id: 'V', type: 'shape', shape: 'rect', x: 100, y: 100, w: 300, h: 100, text: '값', style: { size: 36, lineHeight: 1.6 } }]);
await page.evaluate(() => HE.store.setSel(['V']));
ok('속성 칸 크기 36', await page.evaluate(() => document.querySelector('#props .pn-size').value) === '36');
ok('속성 칸 줄 간격 1.6', await page.evaluate(() => document.querySelector('#props .pn-line').value) === '1.6');

// ---- 7. 화면 사진 ----
await setup([{ id: 'S1', type: 'text', x: 120, y: 120, w: 520, h: 120, text: '제목 글상자 <b>굵게</b>', style: { size: 44 } },
  { id: 'S2', type: 'shape', shape: 'rect', x: 120, y: 320, w: 360, h: 200, text: '도형 안 글', style: { fill: 'var:accent', radius: 24 } }]);
await page.evaluate(() => HE.store.setSel(['S2']));
await page.waitForTimeout(200);
await page.screenshot({ path: 'test/out/panels/shot.png' });

console.log(`통과 ${pass} / 실패 ${fail}`);
console.log('콘솔 오류', errors.length, errors.slice(0, 5).join(' | '), '/ 404:', [...new Set(miss)].join(', '));
await browser.close();
process.exit(fail ? 1 : 0);
