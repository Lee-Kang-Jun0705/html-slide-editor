// media 모듈 시험: 그림 넣기(실제 파일 선택·끌어놓기·붙여넣기)·자르기·표 넣기·병합/분할·행열 넣고 빼기·실제 키보드로 칸 고치기
import { chromium, URL } from './pw.mjs';
import { deflateSync } from 'zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', 'media');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

// 작은 png 를 직접 만든다(가로 w, 세로 h, 단색)
function makePng(w, h, [r, g, b]) {
  const crc = buf => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xFFFFFFFF; for (const v of buf) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const png1 = path.join(OUT, '시험그림1.png'), png2 = path.join(OUT, '시험그림2.png'), png3 = path.join(OUT, '시험그림3.png');
fs.writeFileSync(png1, makePng(400, 200, [220, 60, 60]));
fs.writeFileSync(png2, makePng(200, 400, [60, 120, 220]));
fs.writeFileSync(png3, makePng(3000, 1500, [60, 180, 90]));   // 2400 줄이기 시험용

const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [], miss = [];
page.on('response', r => { if (r.status() === 404) miss.push(r.url()); });
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));

const objs = () => page.evaluate(() => JSON.parse(JSON.stringify(HE.store.slide().objects)));
const run = (c, a) => page.evaluate(([c, a]) => HE.run(c, a), [c, a]);
const fresh = () => page.evaluate(() => { const d = HE.model.newDoc(); d.slides[0].objects = []; HE.store.load(d); HE.view.layout(); });
const tableObj = async () => (await objs()).find(o => o.type === 'table');
const undoN = () => page.evaluate(() => HE.store.undoStack.length);
const dims = o => `${o.table.rows.length}x${o.table.rows[0].length}`;
const wait = ms => page.waitForTimeout(ms);
// 그림 넣기 명령을 실행하고 실제 파일 고르기 창에 파일을 넣는다
const pick = async f => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.evaluate(() => HE.run('insert-image'))]); await c.setFiles(f); };

ok('media 모듈 불러옴', await page.evaluate(() => HE.modules.media === true), await page.evaluate(() => String(HE.modules.media)));
ok('명령 등록', await page.evaluate(() => ['insert-image', 'insert-table', 'crop-image', 'table-merge', 'table-split', 'table-row-above', 'table-row-below', 'table-col-left', 'table-col-right', 'table-row-del', 'table-col-del'].every(c => HE.commands[c])));
ok('편집기 등록(image·table)', await page.evaluate(() => typeof HE.editors.image === 'function' && typeof HE.editors.table === 'function'));
ok('속성 칸 등록(image·table)', await page.evaluate(() => typeof HE.propSections.image === 'function' && typeof HE.propSections.table === 'function'));

// ---- 1. 그림 넣기: 삽입 탭의 단추 → 실제 파일 고르기 창 ----
await fresh();
await page.click('#tabs button[data-tab="insert"]');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.rb-tab.on [data-cmd="insert-image"]')]);
await chooser.setFiles(png1);
await page.waitForFunction(() => HE.store.slide().objects.some(o => o.type === 'image'));
let I = (await objs()).find(o => o.type === 'image');
ok('그림 1개 들어감', !!I);
ok('src 가 asset:', /^asset:/.test(I?.src || ''), I?.src);
const assets = await page.evaluate(() => Object.fromEntries(Object.entries(HE.store.doc.assets).map(([k, v]) => [k, v.slice(0, 22)])));
ok('assets 에 dataURL 저장', Object.values(assets).length === 1 && /^data:image\//.test(Object.values(assets)[0]), JSON.stringify(assets));
ok('가로세로 비율 2:1 유지', I && Math.abs(I.w / I.h - 2) < 0.02, `${I?.w}x${I?.h}`);
ok('장 안에 들어옴', I && I.x >= 0 && I.y >= 0 && I.x + I.w <= 1280 && I.y + I.h <= 720, JSON.stringify([I?.x, I?.y, I?.w, I?.h]));
ok('넣은 그림이 골라짐', await page.evaluate(() => HE.store.sel.length === 1));
await wait(150);
ok('무대에 img 그려짐', await page.evaluate(() => { const i = document.querySelector('#stage .he-image img'); return !!i && i.naturalWidth > 0; }));
ok('되돌리기 1칸', await undoN() >= 1);
await run('undo');
ok('되돌리면 그림 사라짐', !(await objs()).some(o => o.type === 'image'));
await run('redo');
ok('다시 하면 그림 돌아옴', (await objs()).some(o => o.type === 'image'));

// ---- 2. 같은 그림은 같은 asset 번호 재사용, 다른 그림은 새 번호 ----
await pick(png1);
await page.waitForFunction(() => HE.store.slide().objects.filter(o => o.type === 'image').length === 2);
ok('같은 그림 asset 재사용', await page.evaluate(() => Object.keys(HE.store.doc.assets).length === 1));
await pick(png2);
await page.waitForFunction(() => HE.store.slide().objects.filter(o => o.type === 'image').length === 3);
ok('다른 그림은 새 asset', await page.evaluate(() => Object.keys(HE.store.doc.assets).length === 2));
const I3 = (await objs()).filter(o => o.type === 'image')[2];
ok('세로 그림 비율 1:2', Math.abs(I3.w / I3.h - 0.5) < 0.02, `${I3.w}x${I3.h}`);

// ---- 3. 큰 그림은 긴 쪽 2400 으로 줄임 ----
await fresh();
await pick(png3);
await page.waitForFunction(() => HE.store.slide().objects.some(o => o.type === 'image'));
const sz = await page.evaluate(async () => { const u = Object.values(HE.store.doc.assets)[0]; const im = new Image(); im.src = u; await im.decode(); return [im.naturalWidth, im.naturalHeight]; });
ok('3000x1500 → 2400x1200 으로 줄임', sz[0] === 2400 && sz[1] === 1200, JSON.stringify(sz));

// ---- 4. 끌어놓기·붙여넣기 ----
await fresh();
await page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 80; c.height = 40; c.getContext('2d').fillStyle = '#2a8'; c.getContext('2d').fillRect(0, 0, 80, 40);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], 'drop.png', { type: 'image/png' });
  const dt = new DataTransfer(); dt.items.add(file);
  const r = HE.view.wrap.getBoundingClientRect();
  HE.view.wrap.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: r.left + 200, clientY: r.top + 200, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => HE.store.slide().objects.some(o => o.type === 'image'), null, { timeout: 5000 }).catch(() => {});
ok('끌어놓기로 그림 들어감', (await objs()).some(o => o.type === 'image'));
await page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 60; c.height = 60; c.getContext('2d').fillRect(0, 0, 60, 60);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'p.png', { type: 'image/png' }));
  document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
await page.waitForFunction(() => HE.store.slide().objects.filter(o => o.type === 'image').length === 2, null, { timeout: 5000 }).catch(() => {});
ok('붙여넣기로 그림 들어감', (await objs()).filter(o => o.type === 'image').length === 2);

// ---- 5. 그림 속성: 맞춤·테두리·둥글기·그림자·원래 크기 ----
await fresh();
await page.evaluate(() => { const o = HE.model.newObj('image', { x: 100, y: 100, w: 400, h: 200, src: 'asset:t1' }); HE.store.doc.assets.t1 = 'data:image/png;base64,' + btoa(String.fromCharCode(...[])); HE.store.commit('시험', d => { d.slides[0].objects.push(o); }); HE.store.setSel([o.id]); });
await wait(100);
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.propSections.image(document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tmp-img-sec' })), [o]); });
ok('그림 속성 칸 맞춤 단추 3개', await page.evaluate(() => document.querySelectorAll('#tmp-img-sec [data-fit]').length === 3));
await page.evaluate(() => document.querySelector('#tmp-img-sec [data-fit="contain"]').click());
ok('맞추기 → fit=contain', (await objs())[0].fit === 'contain');
await page.evaluate(() => document.querySelector('#tmp-img-sec [data-fit="cover"]').click());
ok('채우기 → fit=cover', (await objs())[0].fit === 'cover');
await page.evaluate(() => document.getElementById('tmp-img-sec').remove());

// ---- 6. 그림 자르기: 직접 크기를 가진 실제 그림으로 ----
await fresh();
await pick(png1);
await page.waitForFunction(() => HE.store.slide().objects.some(o => o.type === 'image'));
const before = (await objs())[0];
await wait(200);
// 두 번 누르면 자르기 시작
const box = await page.evaluate(id => { const r = HE.view.objEl(id).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, before.id);
await page.mouse.dblclick(box[0], box[1]);
await wait(300);
ok('자르기 화면 열림', await page.evaluate(() => !!document.querySelector('#overlay .md-crop')));
ok('편집 중 표시(ctx.editing)', await page.evaluate(id => HE.editing === id, before.id));
// 위 손잡이를 아래로 끌어 윗부분 25% 자르기
const hn = await page.evaluate(() => { const r = document.querySelector('#overlay .md-h-n').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
const h = await page.evaluate(id => HE.view.objEl(id).getBoundingClientRect().height, before.id);
await page.mouse.move(hn[0], hn[1]); await page.mouse.down(); await page.mouse.move(hn[0], hn[1] + h * 0.25, { steps: 6 }); await page.mouse.up();
await page.keyboard.press('Enter');
await wait(250);
let C = (await objs())[0];
ok('자르기 값 저장(t≈0.25)', !!C.crop && Math.abs(C.crop.t - 0.25) < 0.04 && C.crop.l < 0.01 && C.crop.r < 0.01 && C.crop.b < 0.01, JSON.stringify(C.crop));
ok('자른 만큼 상자 높이 줄어듦', C.h < before.h * 0.8 && Math.abs(C.w - before.w) < 2, `h ${before.h}→${C.h}`);
ok('자르기 끝나면 편집 해제', await page.evaluate(() => HE.editing === null && !document.querySelector('#overlay .md-crop')));
await run('undo');
ok('자르기 되돌림', !(await objs())[0].crop || (await objs())[0].crop.t === 0);
await run('redo');
// Esc 는 취소
await page.evaluate(id => HE.run('crop-image'), before.id);
await wait(200);
await page.keyboard.press('Escape'); await wait(150);
ok('Esc 로 자르기 취소 후 값 유지', await page.evaluate(() => HE.editing === null) && Math.abs((await objs())[0].crop.t - 0.25) < 0.04);

// ---- 7. 표 넣기: 10x10 격자 ----
await fresh();
await page.click('.rb-tab.on [data-cmd="insert-table"]').catch(async () => { await page.click('#tabs button[data-tab="insert"]'); await page.click('.rb-tab.on [data-cmd="insert-table"]'); });
await page.waitForSelector('.md-grid');
ok('격자 칸 100개', await page.evaluate(() => document.querySelectorAll('.md-grid-cells i').length === 100));
await page.hover('.md-grid-cells i[data-r="3"][data-c="4"]');
ok('격자 글자 3 행 × 4 열', await page.evaluate(() => document.querySelector('.md-grid-label').textContent.includes('3 행 × 4 열')));
await page.click('.md-grid-cells i[data-r="3"][data-c="4"]');
let T = await tableObj();
ok('표 3x4 들어감', !!T && dims(T) === '3x4', T && dims(T));
ok('격자 닫힘', await page.evaluate(() => !document.querySelector('.md-grid')));
await run('insert-table', '10x10');
ok('명령으로 10x10', dims((await objs()).filter(o => o.type === 'table')[1]) === '10x10');
await run('insert-table', '20x20');
const T20 = (await objs()).filter(o => o.type === 'table')[2];
ok('최대 10x10 으로 제한', !T20 || dims(T20) === '10x10', T20 && dims(T20));

// ---- 8. 표 칸 고르기·2x2 병합 → 화면 확인 → 분할 ----
await fresh(); await run('insert-table', '4x4');
T = await tableObj();
await page.evaluate(id => { HE.store.setSel([id]); }, T.id); await wait(150);
const ptd = async (r, c) => page.evaluate(([r, c]) => { const t = document.querySelector(`#stage .he-table td[data-r="${r}"][data-c="${c}"]`).getBoundingClientRect(); return [t.left + t.width / 2, t.top + t.height / 2]; }, [r, c]);
let p = await ptd(0, 0); await page.mouse.click(p[0], p[1]); await wait(100);
ok('칸을 누르면 칸 고르기', await page.evaluate(() => !!document.querySelector('#overlay .md-cellhl')));
let q = await ptd(1, 1);
p = await ptd(0, 0);
await page.mouse.move(p[0], p[1]); await page.mouse.down(); await page.mouse.move(q[0], q[1], { steps: 5 }); await page.mouse.up(); await wait(100);
ok('끌어서 여러 칸 고름(강조 칸 있음)', await page.evaluate(() => document.querySelectorAll('#overlay .md-cellhl').length >= 1));
await run('table-merge'); await wait(150);
T = await tableObj();
ok('병합: 왼쪽 위 칸 rs=2 cs=2', T.table.rows[0][0].rs === 2 && T.table.rows[0][0].cs === 2, JSON.stringify([T.table.rows[0][0].rs, T.table.rows[0][0].cs]));
ok('병합: 나머지 3칸 hidden', T.table.rows[0][1].hidden && T.table.rows[1][0].hidden && T.table.rows[1][1].hidden);
ok('병합: 화면 td rowSpan/colSpan=2', await page.evaluate(() => { const td = document.querySelector('#stage .he-table td[data-r="0"][data-c="0"]'); return td && td.rowSpan === 2 && td.colSpan === 2; }));
ok('병합: 가려진 칸은 화면에 없음', await page.evaluate(() => !document.querySelector('#stage .he-table td[data-r="1"][data-c="1"]')));
await run('table-split'); await wait(150);
T = await tableObj();
ok('분할: rs/cs 1 로 돌아옴', !(T.table.rows[0][0].rs > 1) && !(T.table.rows[0][0].cs > 1) && !T.table.rows[0][1].hidden && !T.table.rows[1][1].hidden);
ok('분할: 화면 td 4개 다시', await page.evaluate(() => document.querySelectorAll('#stage .he-table td[data-r="1"][data-c="1"]').length === 1));
await run('undo'); await wait(100);
ok('분할 되돌리면 다시 병합', (await tableObj()).table.rows[0][0].rs === 2);

// ---- 9. 행·열 넣고 빼기 ----
await fresh(); await run('insert-table', '3x3');
T = await tableObj(); await page.evaluate(id => HE.store.setSel([id]), T.id); await wait(150);
p = await ptd(1, 1); await page.mouse.click(p[0], p[1]); await wait(100);
await run('table-row-below'); T = await tableObj();
ok('아래에 행 → 4x3', dims(T) === '4x3', dims(T));
await run('table-row-above'); T = await tableObj();
ok('위에 행 → 5x3', dims(T) === '5x3', dims(T));
await run('table-col-right'); T = await tableObj();
ok('오른쪽에 열 → 5x4', dims(T) === '5x4', dims(T));
await run('table-col-left'); T = await tableObj();
ok('왼쪽에 열 → 5x5', dims(T) === '5x5', dims(T));
ok('열 너비 칸 수 맞음', T.table.colW.length === 5 && (T.table.rowH.length === 0 || T.table.rowH.length === 5), `${T.table.colW.length}/${T.table.rowH.length}`);
await run('table-row-del'); T = await tableObj();
ok('행 빼기 → 4x5', dims(T) === '4x5', dims(T));
await run('table-col-del'); T = await tableObj();
ok('열 빼기 → 4x4', dims(T) === '4x4', dims(T));
ok('무대 td 개수 16', await page.evaluate(() => document.querySelectorAll('#stage .he-table td').length === 16));
await run('undo'); T = await tableObj();
ok('열 빼기 되돌리면 4x5', dims(T) === '4x5', dims(T));

// 병합이 걸린 행 빼기: 3x3 에서 (0,0)-(1,1) 병합 후 0행 지우면 병합이 줄어든다
await fresh(); await run('insert-table', '3x3');
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.store.setSel([o.id]); });
await wait(150);
p = await ptd(0, 0); q = await ptd(1, 1);
await page.mouse.click(p[0], p[1]); await page.mouse.move(p[0], p[1]); await page.mouse.down(); await page.mouse.move(q[0], q[1], { steps: 4 }); await page.mouse.up();
await run('table-merge');
await page.mouse.click(...(await ptd(1, 2))); await wait(80);   // 병합 바깥(1행 3열) 칸을 골라 그 행을 뺀다
await run('table-row-del'); T = await tableObj();
ok('병합 걸린 행 빼기: 2x3 이고 병합 rs 가 1 로 줄어듦(cs 는 2)', dims(T) === '2x3' && !(T.table.rows[0][0].rs > 1) && T.table.rows[0][0].cs === 2, dims(T) + JSON.stringify([T.table.rows[0][0].rs, T.table.rows[0][0].cs]));
await page.mouse.click(...(await ptd(0, 0))); await wait(80);
await run('table-row-del'); T = await tableObj();
ok('병합 칸이 있는 행도 빼짐 → 1x3', dims(T) === '1x3', dims(T));
await run('table-row-del');
ok('마지막 한 행은 못 뺌', dims(await tableObj()) === '1x3');

// ---- 10. 칸 고치기: 두 번 누르고 실제 키보드로 쓰고 Tab 으로 다음 칸 ----
await fresh(); await run('insert-table', '2x2');
T = await tableObj(); await page.evaluate(id => HE.store.setSel([id]), T.id); await wait(150);
p = await ptd(0, 0); await page.mouse.dblclick(p[0], p[1]); await wait(200);
ok('두 번 누르면 칸 글 고치기(편집 중)', await page.evaluate(id => HE.editing === id, T.id));
await page.keyboard.type('안녕'); await page.keyboard.press('Tab'); await wait(120);
await page.keyboard.type('둘째'); await wait(60);
await page.keyboard.press('Escape'); await wait(200);
T = await tableObj();
ok('첫 칸 글 저장', /안녕/.test(T.table.rows[0][0].text), T.table.rows[0][0].text);
ok('Tab 으로 다음 칸 글 저장', /둘째/.test(T.table.rows[0][1].text), T.table.rows[0][1].text);
ok('Esc 한 번은 칸 글 고치기만 끝(표 칸 고르기는 유지)', await page.evaluate(() => !document.querySelector('td.md-cell-edit')));
await page.keyboard.press('Escape'); await wait(100);
ok('Esc 한 번 더 누르면 표 편집 해제', await page.evaluate(() => HE.editing === null));

// ---- 11. 칸 서식·제목 줄·열 너비 ----
await page.evaluate(id => HE.store.setSel([id]), T.id); await wait(100);
await page.mouse.click(...(await ptd(1, 0))); await wait(80);
await run('table-fill', '#FFE08A'); await run('table-align', 'center'); await run('table-color', 'var:accent');
T = await tableObj();
ok('칸 채우기색', T.table.rows[1][0].style?.fill === '#FFE08A', JSON.stringify(T.table.rows[1][0].style));
ok('칸 가운데 맞춤', T.table.rows[1][0].style?.align === 'center');
ok('칸 글자색 var: 로 저장', T.table.rows[1][0].style?.color === 'var:accent');
const hf0 = !!T.style.headerFill;
await run('table-header'); T = await tableObj();
ok('제목 줄 켜고 끄기(바뀜)', !!T.style.headerFill !== hf0, JSON.stringify(T.style));
await run('table-header'); T = await tableObj();
ok('제목 줄 다시 누르면 원래대로', !!T.style.headerFill === hf0);
await run('table-equal-cols'); T = await tableObj();
ok('열 너비 똑같이', new Set(T.table.colW).size === 1);

// ---- 12. 표 속성 칸 ----
await page.evaluate(() => { const d = document.createElement('div'); d.id = 'tmp-tbl-sec'; document.body.appendChild(d); HE.propSections.table(d, [HE.store.slide().objects.find(o => o.type === 'table')]); });
ok('표 속성 칸에 단추 있음', await page.evaluate(() => document.querySelectorAll('#tmp-tbl-sec button').length > 3));
await page.evaluate(() => document.getElementById('tmp-tbl-sec').remove());

// ---- 13. 화면 사진 ----
await fresh();
await page.evaluate(() => { HE.run('insert-table', '4x4'); });
await wait(200);
await page.evaluate(() => { const o = HE.store.slide().objects[0]; HE.store.commit('시험 내용', d => { const t = d.slides[0].objects[0]; t.table.rows[0].forEach((c, i) => { c.text = ['항목', '1분기', '2분기', '3분기'][i]; }); t.table.rows[1][0].text = '매출'; t.table.rows[2][0].text = '비용'; t.table.rows[3][0].text = '이익'; }); });
await run('table-header');
await pick(png1);
await page.waitForFunction(() => HE.store.slide().objects.some(o => o.type === 'image'));
await page.evaluate(() => { HE.store.commit('자리', d => { const im = d.slides[0].objects.find(o => o.type === 'image'); im.x = 760; im.y = 90; im.w = 400; im.h = 200; const t = d.slides[0].objects.find(o => o.type === 'table'); t.x = 80; t.y = 200; }); });
await page.evaluate(() => { const t = HE.store.slide().objects.find(o => o.type === 'table'); HE.store.setSel([t.id]); });
await wait(300);
await page.mouse.click(...(await ptd(1, 1))); await wait(3000);   // 앞 알림이 사라질 때까지
await page.screenshot({ path: path.join(OUT, 'shot.png') });

const realErr = errors.filter(e => !/favicon|Failed to load resource/.test(e)), realMiss = miss.filter(u => !/favicon|\/js\/(import|export)\.js$/.test(u));   // import·export 모듈은 다른 일꾼이 만드는 중이라 파일이 없을 수 있다
console.log('콘솔 오류:', realErr.length, realErr.slice(0, 5).join(' | '), '/ 404(favicon 제외):', realMiss.length, realMiss.join(' '));
await browser.close();
const bad = fail + (realErr.length ? 1 : 0) + (realMiss.length ? 1 : 0);
console.log(`통과 ${pass} / 실패 ${bad}`);
process.exit(bad ? 1 : 0);
