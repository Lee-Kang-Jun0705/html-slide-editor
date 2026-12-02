// canvas 모듈 시험: 실제 마우스·키보드로 고르기·이동·크기·회전·맞춤선·정렬·그룹·복사붙이기·되돌리기를 확인한다
import { chromium, URL } from './pw.mjs';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
const near = (a, b, t = 1.01) => Math.abs(a - b) <= t;

// 맥 쪽은 실제 크롬 맥 그대로(우회 없음), 윈도우 쪽은 아래 p2 에서 platform Win32·userAgentData 없음으로 흉내 낸다
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [], miss = [];
page.on('response', r => { if (r.status() === 404) miss.push(r.url().replace(/^https?:\/\/[^/]+/, '')); });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

// ---- 도우미 ----
const geo = () => page.evaluate(() => { const r = HE.view.overlay.getBoundingClientRect(); return { l: r.left, t: r.top, s: HE.view.scale }; });
let G = await geo();
const sx = x => G.l + x * G.s, sy = y => G.t + y * G.s;
async function setup(objs) {
  await page.evaluate(objs => {
    const d = HE.model.newDoc(); d.slides[0].objects = objs.map(o => HE.model.newObj(o.type || 'shape', o)); HE.store.load(d); HE.view.layout();
  }, objs);
  G = await geo();
}
const obj = id => page.evaluate(id => { const o = HE.store.slide().objects.find(x => x.id === id); return o ? JSON.parse(JSON.stringify(o)) : null; }, id);
const sel = () => page.evaluate(() => [...HE.store.sel]);
const ids = () => page.evaluate(() => HE.store.slide().objects.map(o => o.id));
const undoN = () => page.evaluate(() => HE.store.undoStack.length);
const handle = (hx, hy) => page.evaluate(([hx, hy]) => { const e = document.querySelector(`.cv-handle[data-hx="${hx}"][data-hy="${hy}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, [hx, hy]);
const rotHandle = () => page.evaluate(() => { const e = document.querySelector('.cv-rot'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const count = css => page.evaluate(css => document.querySelectorAll(css).length, css);
async function drag(x0, y0, x1, y1, { shift = false, alt = false, release = true } = {}) {
  // 크롬은 마우스 좌표의 소수점을 버리므로 시작점·이동량을 정수 픽셀로 맞춰 레이아웃 소수 오차에 흔들리지 않게 한다
  const X0 = Math.round(x0), Y0 = Math.round(y0), dx = Math.round(x1 - x0), dy = Math.round(y1 - y0);
  if (shift) await page.keyboard.down('Shift'); if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(X0, Y0); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(X0 + dx * i / 6, Y0 + dy * i / 6);
  if (release) await page.mouse.up();
  if (shift) await page.keyboard.up('Shift'); if (alt) await page.keyboard.up('Alt');
}
const click = async (x, y, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.click(x, y); for (const m of mods) await page.keyboard.up(m); };
const R = (id, x, y, w, h, extra = {}) => ({ id, type: 'shape', shape: 'rect', x, y, w, h, ...extra });

ok('isMac 이 실제 컴퓨터와 같음', await page.evaluate(m => HE.isMac === m, process.platform === 'darwin'));
ok('canvas 모듈 불러옴', await page.evaluate(() => HE.modules.canvas === true), await page.evaluate(() => String(HE.modules.canvas)));

// ---- 1. 고르기 ----
await setup([R('a', 100, 100, 200, 120), R('b', 400, 100, 200, 120), R('c', 700, 100, 200, 120), R('d', 150, 150, 200, 120),
  R('L', 100, 400, 200, 100, { locked: true }), R('H', 500, 500, 100, 100, { hidden: true }),
  { id: 'E', type: 'text', x: 700, y: 400, w: 300, h: 80, text: '글' }]);
await page.evaluate(() => { HE.editors.text = o => { window.__ed = o.id; }; });
await click(sx(110), sy(110)); ok('누르면 고름(a)', (await sel()).join() === 'a', await sel());
await click(sx(200), sy(200)); ok('겹친 곳은 맨 위(d)', (await sel()).join() === 'd', await sel());
await click(sx(450), sy(150), ['Shift']); ok('Shift 더하기', (await sel()).join() === 'd,b', await sel());
await click(sx(450), sy(150), ['Shift']); ok('Shift 빼기', (await sel()).join() === 'd', await sel());
await click(sx(450), sy(150), [MOD]); ok('⌘ 더하기', (await sel()).join() === 'd,b', await sel());
await click(sx(1200), sy(650)); ok('빈 곳 누르면 풀림', (await sel()).length === 0);
await click(sx(520), sy(520)); ok('숨긴 객체는 안 잡힘', (await sel()).length === 0);
await drag(sx(50), sy(50), sx(650), sy(300));
ok('상자로 여러 개 고르기(a,b,d)', (await sel()).sort().join() === 'a,b,d', await sel());
ok('상자 끝나면 상자 요소 사라짐', (await count('.cv-marquee')) === 0);
await page.keyboard.press('Escape'); ok('Esc 로 풀기', (await sel()).length === 0);
await drag(sx(50), sy(50), sx(650), sy(300), { shift: true, release: false });
ok('끄는 동안 상자 보임', (await count('.cv-marquee')) === 1); await page.mouse.up();
await click(sx(1200), sy(650));
await page.keyboard.press(MOD + '+a'); ok('⌘A 전체(숨김 제외 6개)', (await sel()).length === 6, await sel());
await click(sx(1200), sy(650));

// ---- 2. 이동·맞춤선·잠금 ----
await click(sx(1200), sy(650));
let n0 = await undoN();
await drag(sx(110), sy(110), sx(110) + 50 * G.s, sy(110) + 30 * G.s);   // a: 겹치지 않는 왼쪽 위
let a = await obj('a'); ok('끌어 이동 x', near(a.x, 150, 2.5) || a.x > 140, a.x); ok('끌어 이동 y', a.y > 120, a.y);
ok('이동은 되돌리기 한 칸', (await undoN()) === n0 + 1, (await undoN()) - n0);
await page.keyboard.press(MOD + '+z'); a = await obj('a'); ok('이동 되돌리기', a.x === 100 && a.y === 100, JSON.stringify([a.x, a.y]));
// 맞춤선: a 오른쪽(300) 을 b 왼쪽(400) 근처 98 만큼 → 정확히 x=200
await click(sx(110), sy(110));
await drag(sx(110), sy(110), sx(110) + 98 * G.s, sy(110), { release: false });
ok('끄는 동안 분홍 안내선', (await count('.cv-guide')) >= 1, await count('.cv-guide'));
await page.mouse.up(); a = await obj('a'); ok('맞춤선에 붙음(x=200)', a.x === 200, a.x);
ok('손 떼면 안내선 사라짐', (await count('.cv-guide')) === 0);
await page.keyboard.press(MOD + '+z');
// Shift 로 가로만
await click(sx(110), sy(110));
await drag(sx(110), sy(110), sx(110) + 40 * G.s, sy(110) + 25 * G.s, { shift: true }); a = await obj('a');
ok('Shift 로 한 방향만 이동', a.y === 100 && a.x > 100, JSON.stringify([a.x, a.y]));
await page.keyboard.press(MOD + '+z');
// 여러 개 함께 이동
await drag(sx(50), sy(50), sx(650), sy(300)); n0 = await undoN();
await drag(sx(450), sy(110), sx(450) + 20 * G.s, sy(110) + 20 * G.s, { alt: true });
const ab = [await obj('a'), await obj('b'), await obj('d')]; ok('여러 개 함께 이동', ab.every(o => o.x > 110 && o.y > 100) && ab[1].x - ab[0].x === 300, JSON.stringify(ab.map(o => [o.x, o.y])));
await page.keyboard.press(MOD + '+z');
// 잠금
await click(sx(150), sy(450)); await drag(sx(150), sy(450), sx(250), sy(500)); const L = await obj('L');
ok('잠긴 객체는 안 끌림', L.x === 100 && L.y === 400); ok('잠긴 객체도 고름', (await sel()).join() === 'L');
ok('잠긴 객체는 손잡이 없음', (await count('.cv-handle')) === 0);
// Esc 로 끌기 취소
await click(sx(110), sy(110)); n0 = await undoN();
await drag(sx(110), sy(110), sx(250), sy(160), { release: false }); await page.keyboard.press('Escape'); await page.mouse.up();
a = await obj('a'); ok('끌기 중 Esc 는 취소', a.x === 100 && a.y === 100 && (await undoN()) === n0, JSON.stringify([a.x, a.y]));

// ---- 3. 크기·회전 ----
await setup([R('r', 300, 200, 200, 100), R('o', 900, 500, 100, 100)]);
await click(sx(350), sy(250)); ok('손잡이 8개 + 회전 1개', (await count('.cv-handle')) === 9, await count('.cv-handle'));
let h = await handle(1, 0); await drag(h.x, h.y, h.x + 60 * G.s, h.y); let r = await obj('r');
ok('오른쪽 가운데 손잡이: 폭만 늘어남', near(r.w, 260, 1) && r.h === 100 && r.x === 300, JSON.stringify([r.x, r.w, r.h]));
await page.keyboard.press(MOD + '+z');
h = await handle(-1, -1); await drag(h.x, h.y, h.x + 20 * G.s, h.y + 10 * G.s); r = await obj('r');
ok('왼쪽 위 손잡이: 반대편 고정', near(r.x + r.w, 500, 0.6) && near(r.y + r.h, 300, 0.6) && r.w < 200, JSON.stringify(r));
await page.keyboard.press(MOD + '+z');
h = await handle(1, 1); await drag(h.x, h.y, h.x + 100 * G.s, h.y + 5 * G.s, { shift: true }); r = await obj('r');
ok('Shift 비율 고정', near(r.w / r.h, 2, 0.02), JSON.stringify([r.w, r.h]));
await page.keyboard.press(MOD + '+z');
h = await handle(1, 0); await drag(h.x, h.y, h.x + 40 * G.s, h.y, { alt: true }); r = await obj('r');
ok('Alt 가운데 기준', near(r.w, 280, 1) && near(r.x + r.w / 2, 400, 0.6), JSON.stringify(r));
await page.keyboard.press(MOD + '+z');
h = await handle(0, 1); await drag(h.x, h.y, h.x, h.y - 300 * G.s); r = await obj('r');
ok('아주 작게 줄여도 최소 크기', r.h >= 8 && r.h < 12, r.h);
await page.keyboard.press(MOD + '+z');
// 회전
const rh = await rotHandle(); const cx = sx(400), cy = sy(250);
await drag(rh.x, rh.y, cx + 150, cy); r = await obj('r');
ok('회전 손잡이로 90도', near(r.rot, 90, 1.5), r.rot);
await page.keyboard.press(MOD + '+z');
const rh2 = await rotHandle(); const ang = 37 * Math.PI / 180;
await drag(rh2.x, rh2.y, cx + 150 * Math.sin(ang), cy - 150 * Math.cos(ang), { shift: true }); r = await obj('r');
ok('Shift 회전은 15도 단위', r.rot % 15 === 0 && r.rot === 30 || r.rot === 45, r.rot);
// 돌아간 상태에서 크기 조절: 오른쪽 가운데는 회전한 방향의 폭
await page.keyboard.press(MOD + '+z');
await page.evaluate(() => HE.store.commit('회전 설정', d => { d.slides[0].objects[0].rot = 90; }));
h = await handle(1, 0); await drag(h.x, h.y, h.x, h.y + 40 * G.s); r = await obj('r');
ok('90도 돌아간 객체의 폭 조절', near(r.w, 240, 1) && r.h === 100, JSON.stringify([r.w, r.h]));
await page.keyboard.press(MOD + '+z'); await page.keyboard.press(MOD + '+z');

// ---- 4. 방향키 ----
await setup([R('a', 100, 100, 100, 100), R('b', 300, 300, 100, 100)]);
await click(sx(150), sy(150)); n0 = await undoN();
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
a = await obj('a'); ok('방향키 3번 = 3px', a.x === 103 && a.y === 100, a.x);
await page.keyboard.press('Shift+ArrowDown'); a = await obj('a'); ok('Shift+방향키 10px', a.y === 110, a.y);
await page.keyboard.press(MOD + '+z'); a = await obj('a');
ok('연속 방향키는 되돌리기 한 번에 묶임', a.x === 100 && a.y === 100, JSON.stringify([a.x, a.y, (await undoN()) - n0]));
await click(sx(350), sy(350)); await page.keyboard.press('ArrowLeft'); await page.keyboard.press(MOD + '+z');
ok('방향키 되돌리기 후 원위치', (await obj('b')).x === 300);

// ---- 5. 복사·붙여넣기·복제·삭제 ----
await click(sx(150), sy(150));
await page.keyboard.press(MOD + '+c'); await page.keyboard.press(MOD + '+v');
let list = await ids(); ok('키보드 복사·붙여넣기(+1개)', list.length === 3, list.join());
let pasted = await obj(list[2]); ok('붙인 것은 +20px 비껴', pasted && pasted.x === 120 && pasted.y === 120, JSON.stringify(pasted && [pasted.x, pasted.y]));
ok('붙인 것이 골라짐', (await sel()).join() === list[2]);
await page.keyboard.press(MOD + '+v'); list = await ids(); pasted = await obj(list[3]);
ok('다시 붙이면 +40px', list.length === 4 && pasted.x === 140, JSON.stringify(pasted && pasted.x));
await page.keyboard.press(MOD + '+x'); list = await ids(); ok('잘라내기', list.length === 3, list.join());
await page.evaluate(() => { HE.store.commit('장 추가', d => d.slides.push(HE.model.newSlide())); HE.store.setCur(1); });
await page.keyboard.press(MOD + '+v'); ok('다른 장에도 붙음', (await page.evaluate(() => HE.store.slide().objects.length)) === 1);
await page.evaluate(() => HE.store.setCur(0));
await click(sx(350), sy(350)); await page.keyboard.press(MOD + '+d'); list = await ids();
ok('⌘D 복제', list.length === 4 && (await obj(list[3])).x === 320, list.join());
await page.keyboard.press('Delete'); ok('Delete 삭제', (await ids()).length === 3);
await page.keyboard.press(MOD + '+z'); ok('삭제 되돌리기', (await ids()).length === 4);
await click(sx(350), sy(350)); await page.keyboard.press('Backspace'); ok('Backspace 삭제', (await ids()).length === 3);

// ---- 6. 순서 ----
await setup([R('a', 100, 100, 100, 100), R('b', 300, 100, 100, 100), R('c', 500, 100, 100, 100), R('d', 700, 100, 100, 100)]);
await page.evaluate(() => HE.store.setSel(['a'])); await page.evaluate(() => HE.run('bring-front')); ok('맨 앞으로', (await ids()).join() === 'b,c,d,a', await ids());
await page.evaluate(() => HE.run('send-backward')); ok('뒤로', (await ids()).join() === 'b,c,a,d', await ids());
await page.evaluate(() => HE.run('send-back')); ok('맨 뒤로', (await ids()).join() === 'a,b,c,d', await ids());
await page.evaluate(() => HE.run('bring-forward')); ok('앞으로', (await ids()).join() === 'b,a,c,d', await ids());
await page.evaluate(() => HE.store.setSel(['b', 'd'])); await page.evaluate(() => HE.run('send-back')); ok('여러 개 순서 유지', (await ids()).join() === 'b,d,a,c', await ids());

// ---- 7. 정렬·간격 ----
await setup([R('a', 100, 100, 100, 50), R('b', 400, 300, 200, 80), R('c', 900, 500, 100, 120)]);
const ALIGN = [['align-left', o => o.x === 100, '왼쪽 맞춤(묶음 기준)'], ['align-right', o => o.x + o.w === 1000, '오른쪽 맞춤'], ['align-center', o => o.x + o.w / 2 === 550, '가운데 맞춤'],
  ['align-top', o => o.y === 100, '위쪽 맞춤'], ['align-bottom', o => o.y + o.h === 620, '아래쪽 맞춤'], ['align-middle', o => o.y + o.h / 2 === 360, '중간 맞춤']];
for (const [cmd, test, name] of ALIGN) {
  await setup([R('a', 100, 100, 100, 50), R('b', 400, 300, 200, 80), R('c', 900, 500, 100, 120)]);
  await page.evaluate(cmd => { HE.store.setSel(['a', 'b', 'c']); HE.run(cmd); }, cmd);
  ok(name, (await Promise.all(['a', 'b', 'c'].map(obj))).every(test), JSON.stringify(await Promise.all(['a', 'b', 'c'].map(obj)).then(l => l.map(o => [o.x, o.y, o.w, o.h]))));
}
await setup([R('a', 100, 100, 100, 50), R('b', 300, 300, 200, 80), R('c', 900, 500, 100, 120)]);
await page.evaluate(() => { HE.store.setSel(['a', 'b', 'c']); HE.run('distribute-h'); });
{ const [p, q, s] = await Promise.all(['a', 'b', 'c'].map(obj)); ok('가로 간격 똑같이', near((q.x - (p.x + p.w)), (s.x - (q.x + q.w)), 0.02) && p.x === 100 && s.x === 900, JSON.stringify([p.x, q.x, s.x])); }
await page.evaluate(() => HE.run('distribute-v'));
{ const [p, q, s] = await Promise.all(['a', 'b', 'c'].map(obj)); ok('세로 간격 똑같이', near((q.y - (p.y + p.h)), (s.y - (q.y + q.h)), 0.02) && p.y === 100 && s.y === 500, JSON.stringify([p.y, q.y, s.y])); }
await page.evaluate(() => { HE.store.setSel(['b']); HE.run('align-center'); HE.run('align-middle'); });
{ const q = await obj('b'); ok('1개면 장 기준 가운데', q.x + q.w / 2 === 640 && q.y + q.h / 2 === 360, JSON.stringify([q.x, q.y])); }
await page.evaluate(() => HE.run('align-left')); ok('1개 왼쪽은 장 왼쪽 끝', (await obj('b')).x === 0);

// ---- 8. 그룹·해제·잠금 ----
await setup([R('a', 100, 100, 100, 100), R('x', 50, 50, 20, 20), R('b', 400, 200, 100, 100)]);
await click(sx(150), sy(150)); await click(sx(450), sy(250), ['Shift']); await page.keyboard.press(MOD + '+g');
list = await ids(); const g = await obj(list.find(i => i !== 'x'));
ok('⌘G 그룹 만들어짐', list.length === 2 && g.type === 'group' && g.children.length === 2, list.join());
ok('그룹 크기는 묶음 범위', g.x === 100 && g.y === 100 && g.w === 400 && g.h === 200, JSON.stringify([g.x, g.y, g.w, g.h]));
ok('안쪽 좌표는 그룹 기준 상대', g.children[0].x === 0 && g.children[0].y === 0 && g.children[1].x === 300 && g.children[1].y === 100);
ok('그룹이 골라짐', (await sel()).join() === g.id);
ok('그룹 화면에 그려짐', (await count('.he-group > .he-obj')) === 2);
await page.keyboard.press(MOD + '+Shift+g'); list = await ids();
ok('⇧⌘G 그룹 풀림', list.length === 3 && !(await Promise.all(list.map(obj))).some(o => o.type === 'group'), list.join());
{ const A = await obj('a'), B = await obj('b'); ok('풀면 장 좌표로 복구', A.x === 100 && A.y === 100 && B.x === 400 && B.y === 200, JSON.stringify([A.x, B.x])); }
ok('풀린 것들이 골라짐', (await sel()).sort().join() === 'a,b', await sel());
await page.keyboard.press(MOD + '+z'); ok('그룹 풀기 되돌리기', (await ids()).length === 2);
await page.evaluate(() => HE.store.setSel([HE.store.slide().objects.find(o => o.id !== 'x').id]));
await page.evaluate(() => HE.run('lock')); ok('잠그기', (await obj((await ids()).find(i => i !== 'x'))).locked === true);
await page.evaluate(() => HE.run('lock')); ok('잠금 풀기', !(await obj((await ids()).find(i => i !== 'x'))).locked);

// ---- 9. 두 번 누르기·글 고치는 중 ----
await setup([{ id: 'E', type: 'text', x: 300, y: 300, w: 300, h: 80, text: '글' }, R('a', 800, 100, 100, 100)]);
await page.evaluate(() => { window.__ed = null; HE.editors.text = o => { window.__ed = o.id; }; });
await page.mouse.dblclick(sx(400), sy(340)); ok('두 번 누르면 편집기 호출', (await page.evaluate(() => window.__ed)) === 'E');
await click(sx(850), sy(150));
await page.evaluate(() => { HE.editing = 'E'; HE.store.emit('editing', 'E'); });
ok('글 고치는 중에는 손잡이 숨김', (await count('.cv-handle')) === 0 && (await count('.cv-outline')) === 0);
await page.keyboard.press('ArrowRight'); ok('글 고치는 중에는 방향키 안 가로챔', (await obj('a')).x === 800);
await page.evaluate(() => { HE.editing = null; HE.store.emit('editing', null); });
ok('끝나면 손잡이 다시 보임', (await count('.cv-handle')) === 9);

// ---- 10. 사진 ----
await setup([R('r', 300, 200, 300, 160, { style: { fill: '#2457D6' } }), R('s', 800, 250, 200, 120, { rot: 20, style: { fill: '#E8743B' } }), R('t', 100, 500, 220, 100, { style: { fill: '#6A7280' } })]);
await click(sx(400), sy(250)); await click(sx(900), sy(300), ['Shift']);
await page.screenshot({ path: import.meta.dirname + '/out/canvas/shot.png' });
await click(sx(900), sy(300)); await page.screenshot({ path: import.meta.dirname + '/out/canvas/shot-rot.png' });

const real = errors.filter(e => !/favicon|Failed to load resource/.test(e));
console.log('404 로 못 불러온 것(다른 모듈이 아직 없음·favicon):', [...new Set(miss)].join(' '));
console.log('--- 맥 쪽 끝. 콘솔 오류', real.length, real.slice(0, 5).join(' | '));
await browser.close();

// ---- 11. 윈도우 흉내(Ctrl 단축키) ----
{
  const b2 = await chromium.launch(), p2 = await b2.newPage({ viewport: { width: 1440, height: 900 } });
  const errs2 = [];
  p2.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs2.push(m.text()); }); p2.on('pageerror', e => errs2.push(e.message));
  await p2.addInitScript(() => { Object.defineProperty(navigator, 'platform', { get: () => 'Win32' }); Object.defineProperty(navigator, 'userAgentData', { get: () => undefined }); });
  await p2.goto(URL); await p2.evaluate(() => localStorage.clear()); await p2.reload();
  await p2.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
  ok('윈도우 흉내: isMac=false', await p2.evaluate(() => HE.isMac === false));
  await p2.evaluate(() => { const d = HE.model.newDoc(); d.slides[0].objects = ['a', 'b'].map((id, i) => HE.model.newObj('shape', { id, x: 100 + i * 300, y: 100, w: 100, h: 100 })); HE.store.load(d); HE.view.layout(); });
  const g2 = await p2.evaluate(() => { const r = HE.view.overlay.getBoundingClientRect(); return { l: r.left, t: r.top, s: HE.view.scale }; });
  await p2.mouse.click(g2.l + 150 * g2.s, g2.t + 150 * g2.s);
  await p2.keyboard.press('Control+d'); ok('Ctrl+D 복제', (await p2.evaluate(() => HE.store.slide().objects.length)) === 3);
  await p2.mouse.click(g2.l + 150 * g2.s, g2.t + 150 * g2.s); await p2.keyboard.down('Shift'); await p2.mouse.click(g2.l + 450 * g2.s, g2.t + 150 * g2.s); await p2.keyboard.up('Shift');
  await p2.keyboard.press('Control+g'); ok('Ctrl+G 그룹', await p2.evaluate(() => HE.store.slide().objects.some(o => o.type === 'group')));
  await p2.keyboard.press('Control+Shift+g'); ok('Ctrl+Shift+G 그룹 풀기', await p2.evaluate(() => !HE.store.slide().objects.some(o => o.type === 'group')));
  await p2.keyboard.press('Control+z'); ok('Ctrl+Z 되돌리기', await p2.evaluate(() => HE.store.slide().objects.some(o => o.type === 'group')));
  ok('윈도우 쪽 콘솔 오류 0', errs2.length === 0, errs2.join('|'));
  await b2.close();
}
console.log(`통과 ${pass} / 실패 ${fail}   콘솔 오류 ${real.length}`);
process.exit(fail || real.length ? 1 : 0);
