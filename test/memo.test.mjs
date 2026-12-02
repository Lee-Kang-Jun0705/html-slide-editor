// 고칠 점 메모: 장마다 적고·저장되고·딱지가 붙고·발표 화면엔 안 나오고, 바깥에서 고친 파일을 덮지 않는지
// HE_DOCS=test/out/memo 로 따로 띄운 서버(HE_URL)에서 돌린다
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { openEditor, chromium } from './pw.mjs';
const DOCS = process.env.HE_DOCS;
if (!DOCS || !process.env.HE_URL) { console.log('HE_DOCS·HE_URL 을 주고 따로 띄운 서버에서 돌리세요'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log('실패:', n, d); } };
const files = () => fs.readdirSync(DOCS).filter(f => /\.html$/.test(f)).sort();
for (const f of fs.readdirSync(DOCS).filter(f => /\.(html|md)$/.test(f))) fs.unlinkSync(path.join(DOCS, f));
const wait = ms => new Promise(r => setTimeout(r, ms));
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

const { browser, page, errors } = await openEditor();
await page.evaluate(() => { HE.store.commit('시험', d => { d.title = '메모시험'; }); HE.run('slide-new'); HE.run('slide-new'); HE.store.setCur(0); });
ok('메모 칸이 보임', await page.isVisible('#memo-bar .memo-all'));
// 1. 적으면 그 장에 들어감
await page.fill('#memo-bar .memo-all', '제목이 무슨 말인지 모르겠다');
await wait(900);
ok('1번 장에 메모 저장', await page.evaluate(() => HE.store.doc.slides[0].memo) === '제목이 무슨 말인지 모르겠다');
ok('메모 칸이 노랑', await page.evaluate(() => document.getElementById('memo-bar').classList.contains('has')));
await wait(300);
ok('장 목록 1번에 딱지', await page.evaluate(() => !!document.querySelector('.thumb[data-index="0"] .thumb-memo') && !document.querySelector('.thumb[data-index="1"] .thumb-memo')));
// 2. 장을 옮기면 칸이 그 장 것으로
await page.click('.thumb[data-index="2"]');
ok('3번 장 칸은 비어 있음', await page.inputValue('#memo-bar .memo-all') === '' && (await page.textContent('.memo-head b')).includes('3번'));
// 3. 적자마자 ⌘S → 기다리지 않아도 저장 파일에 들어감
await page.fill('#memo-bar .memo-all', '사례가 하나 더 있으면 좋겠다');
await page.keyboard.press(MOD + '+s');
await wait(800);
const name = await page.evaluate(() => HE.io.fileName);
const html = name ? fs.readFileSync(path.join(DOCS, name), 'utf8') : '';
ok('적자마자 저장해도 메모가 파일에', html.includes('사례가 하나 더 있으면 좋겠다') && html.includes('제목이 무슨 말인지'), name);
await page.click('.thumb[data-index="0"]');
ok('1번 장으로 돌아오면 메모가 다시 보임', await page.inputValue('#memo-bar .memo-all') === '제목이 무슨 말인지 모르겠다');
// 4. 다음 메모 장으로
await page.click('[data-cmd="memo-next"]');
ok('다음 메모 장은 3번', await page.evaluate(() => HE.store.cur) === 2);
// 5. 메모를 지우면 칸이 없어짐
await page.fill('#memo-bar .memo-all', ''); await page.click('.thumb[data-index="0"]'); await wait(200);
ok('지운 메모는 칸째 없어짐', await page.evaluate(() => !('memo' in HE.store.doc.slides[2])));
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[2].memo = '사례가 하나 더 있으면 좋겠다'; }));
await page.evaluate(() => HE.io.save());
// 6. 발표 화면(저장 파일을 그대로 열기)에는 메모 글이 안 보임
const view = await browser.newPage();
await view.goto(process.env.HE_URL + 'api/file?name=' + encodeURIComponent(name));
const shown = await view.evaluate(() => document.body.innerText);
ok('발표 화면에 메모 안 나옴', !shown.includes('제목이 무슨 말인지') && !shown.includes('사례가 하나 더'), shown.slice(0, 80));
await view.close();
// 7. 메모 읽기 도구
const out = execFileSync(process.env.HE_PYTHON || 'python3', ['tools/memo_list.py', path.join(DOCS, name)], { encoding: 'utf8' });
ok('memo_list 가 두 장을 뽑음', /메모 있는 장 2개/.test(out) && /== 1번 장/.test(out) && /== 3번 장/.test(out), out);
// 7-2. 빨간 표시: 끌어서 네모 → 번호 글 칸 → 글 적기. 그리는 동안 객체는 안 고름·안 움직임
await page.click('.thumb[data-index="0"]');
const scr = (x, y) => page.evaluate(([x, y]) => { const r = HE.view.overlay.getBoundingClientRect(); return [r.left + x * HE.view.scale, r.top + y * HE.view.scale]; }, [x, y]);
const before = await page.evaluate(() => JSON.stringify(HE.store.doc.slides[0].objects));
await page.click('[data-cmd="memo-mark"]');
let [ax, ay] = await scr(100, 230), [bx, by] = await scr(700, 380);
await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move((ax + bx) / 2, (ay + by) / 2); await page.mouse.move(bx, by); await page.mouse.up();
const m1 = await page.evaluate(() => HE.store.doc.slides[0].marks);
ok('끌어서 표시 하나', m1 && m1.length === 1 && Math.abs(m1[0].x - 100) <= 2 && Math.abs(m1[0].w - 600) <= 3, JSON.stringify(m1));
ok('그리는 동안 객체 안 고름·안 움직임', await page.evaluate(b => !HE.store.sel.length && JSON.stringify(HE.store.doc.slides[0].objects) === b, before));
ok('무대에 빨간 네모와 번호', await page.evaluate(() => { const b = document.querySelector('#memo-layer .mk-box'); return !!b && getComputedStyle(b).borderTopColor === 'rgb(229, 57, 53)' && b.textContent === '1'; }));
ok('새 표시 글 칸에 바로 커서', await page.evaluate(() => document.activeElement.closest('.mk-row') !== null));
await page.keyboard.type('제목이 무슨 말인지 모르겠다');
await page.click('[data-cmd="memo-mark"]'); [ax, ay] = await scr(900, 600);
await page.mouse.click(ax, ay);
const m2 = await page.evaluate(() => HE.store.doc.slides[0].marks);
ok('첫 표시 글 저장', m2[0].text === '제목이 무슨 말인지 모르겠다', JSON.stringify(m2));
ok('누르기만 하면 작은 네모 200×80', m2.length === 2 && m2[1].w === 200 && m2[1].h === 80, JSON.stringify(m2[1]));
await page.click('.mk-row[data-mark="' + m2[1].id + '"] .mk-del');
ok('× 로 표시 지우기', await page.evaluate(() => HE.store.doc.slides[0].marks.length === 1 && document.querySelectorAll('#memo-layer .mk-box').length === 1));
await page.click('[data-cmd="memo-mark"]'); await page.keyboard.press('Escape');
ok('Esc 로 그리기 그만', await page.evaluate(() => !document.getElementById('memo-layer').classList.contains('drawing')));
await page.click('[data-cmd="memo-hide"]');
ok('표시 숨기기', await page.evaluate(() => !document.querySelector('#memo-layer .mk-box')));
await page.click('[data-cmd="memo-hide"]');
await wait(300);
ok('딱지에 안 고친 수(장 메모+표시 2)', (await page.textContent('.thumb[data-index="0"] .thumb-memo')) === '메모 2');
const sv = await page.evaluate(() => HE.io.save());
const out2 = execFileSync(process.env.HE_PYTHON || 'python3', ['tools/memo_list.py', path.join(DOCS, sv.name)], { encoding: 'utf8' });
// 7-2b. 저장하면 옆에 <이름>.메모.md 가 생김(어떤 AI 든 읽고 고치도록)
const mdf = path.join(DOCS, sv.name.replace(/\.html$/, '.메모.md'));
const md = fs.existsSync(mdf) ? fs.readFileSync(mdf, 'utf8') : '';
ok('저장 때 메모 md 생김', sv.md === path.basename(mdf) && md.includes('## 고치는 방법') && md.includes('he-doc'), JSON.stringify(sv));
ok('메모 md 에 장 메모·표시·걸친 글', /### 1번 장 \(slides\[0\]/.test(md) && md.includes('장 메모: 제목이 무슨 말인지 모르겠다') && /빨간 표시 1 \(marks\[0\], 자리 x\d+/.test(md) && /걸친 글 `[^`]+` \(겹침/.test(md) && md.includes('### 3번 장'), md.slice(0, 1500));
ok('메모 md 의 새 판 이름은 번호 하나 위', md.includes('`' + (Number(sv.name.split('_')[0]) + 1) + '_메모시험.html`'), md.slice(0, 900));
ok('memo_list 가 표시 자리와 걸친 글을 보임', /\[1\] 자리 x(98|99|100|101|102) y(228|229|230|231|232)/.test(out2) && /메모: 제목이 무슨 말인지 모르겠다/.test(out2) && /걸친 글 .+ 겹침/.test(out2), out2);
const v2 = await browser.newPage(); await v2.goto(process.env.HE_URL + 'api/file?name=' + encodeURIComponent(sv.name)); await wait(500);
ok('발표 화면에 표시 글 안 나옴', !(await v2.evaluate(() => document.body.innerText)).includes('무슨 말인지') && !(await v2.$('.mk-box')));
await v2.close();
// 7-3. Claude 가 고친 내용을 적은 새 판 → 초록 네모·「Claude 가 고침」, 딱지 수에서 빠짐
const done = path.join(DOCS, '9_고침시험.html');
execFileSync(process.env.HE_PYTHON || 'python3', ['tools/memo_list.py', path.join(DOCS, sv.name), '--done', '1:1', '제목을 쉬운 말로 바꿈', '--out', done]);
let refused = false; try { execFileSync(process.env.HE_PYTHON || 'python3', ['tools/memo_list.py', path.join(DOCS, sv.name), '--done', '1:1', 'x', '--out', path.join(DOCS, sv.name)], { stdio: 'pipe' }); } catch { refused = true; }
ok('--done 은 원본 덮어쓰기 거부', refused);
const dmd = path.join(DOCS, '9_고침시험.메모.md');
ok('--done 새 판에도 메모 md, 고친 표시는 따로', fs.existsSync(dmd) && /## 이미 고친 표시[\s\S]*제목을 쉬운 말로 바꿈/.test(fs.readFileSync(dmd, 'utf8')));
await page.evaluate(() => HE.io.openServer('9_고침시험.html')); await wait(400);
ok('고친 표시는 초록 네모', await page.evaluate(() => !!document.querySelector('#memo-layer .mk-box.done') && document.querySelector('.mk-done')?.textContent === 'Claude 가 고침: 제목을 쉬운 말로 바꿈'));
await wait(300);
ok('딱지 수에서 고친 것 빠짐', (await page.textContent('.thumb[data-index="0"] .thumb-memo')) === '메모 1');
ok('고친 새 판의 다른 내용 그대로', await page.evaluate(() => HE.store.doc.slides[2].memo === '사례가 하나 더 있으면 좋겠다' && HE.store.doc.slides.length === 3));
fs.unlinkSync(done); fs.unlinkSync(dmd);
await page.evaluate(n => HE.io.openServer(n), sv.name); await wait(300);
// 8. 바깥에서 파일을 고친 뒤 편집기에서 저장 → 덮지 않고 묻는다
const f = path.join(DOCS, name);
await wait(50);
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('메모시험', '바깥에서고친제목'));
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[1].memo = '편집기에서 더 적음'; }));
const r = await page.evaluate(() => HE.io.save());
ok('바깥에서 바뀐 파일은 덮지 않음', r.conflict === true && fs.readFileSync(f, 'utf8').includes('바깥에서고친제목'), JSON.stringify(r));
ok('어떻게 할지 묻는 창', (await page.textContent('.modal h3').catch(() => '')).includes('편집기 밖에서 바뀌었습니다'));
await page.click('.modal-foot button:has-text("다시 열기")');
await wait(500);
ok('다시 열면 바깥에서 고친 내용', await page.evaluate(() => HE.store.doc.title) === '바깥에서고친제목');
ok('다시 연 뒤 저장은 그대로 덮어쓰기', (await page.evaluate(() => HE.io.save())).overwrote === true);
// 9. 고친 것이 없을 때 창으로 돌아오면 다시 열지 묻는다
await wait(50);
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('바깥에서고친제목', '두번째바깥수정'));
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await wait(500);
ok('창 복귀 때 바뀐 파일 알림', (await page.textContent('.modal h3').catch(() => '')).includes('편집기 밖에서 바뀌었습니다'));
await page.click('.modal-foot button:has-text("다시 열기")'); await wait(500);
ok('알림에서 다시 열기', await page.evaluate(() => HE.store.doc.title) === '두번째바깥수정');
// 10. 그래도 덮어쓰기
await wait(50);
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('두번째바깥수정', '세번째'));
await page.evaluate(() => HE.store.commit('시험', d => { d.title = '편집기가이김'; }));
await page.evaluate(() => HE.io.save());
await page.click('.modal-foot button:has-text("그래도 덮어쓰기")'); await wait(500);
ok('그래도 덮어쓰기', fs.readFileSync(f, 'utf8').includes('편집기가이김') && files().length === 1);
// 12. 표 위에 그린 표시도 고르고·옮기고·크기 바꾸고·지운다. 네모 안쪽을 누르면 아래 표가 그대로 골라진다
await page.click('.thumb[data-index="1"]');
await page.evaluate(() => HE.store.commit('시험', d => {
  d.slides[1].objects = [HE.model.newObj('table', { id: 'tb1', x: 200, y: 200, w: 720, h: 240 })];
  d.slides[1].marks = [{ id: 'mk1', x: 300, y: 240, w: 300, h: 120, text: '표 위 표시' }];
}));
await wait(200);
const tb0 = await page.evaluate(() => JSON.stringify(HE.store.doc.slides[1].objects));
const mk = () => page.evaluate(() => (HE.store.doc.slides[1].marks || []).find(m => m.id === 'mk1'));
const dragBy = async (x0, y0, x1, y1) => { const [p, q] = await scr(x0, y0), [r, s] = await scr(x1, y1); await page.mouse.move(p, q); await page.mouse.down(); await page.mouse.move((p + r) / 2, (q + s) / 2); await page.mouse.move(r, s); await page.mouse.up(); await wait(150); };
await dragBy(450, 240, 550, 300);  // 위쪽 테두리를 잡고 (+100, +60)
let a = await mk();
ok('표 위 표시를 테두리로 끌어 옮김', a && Math.abs(a.x - 400) <= 2 && Math.abs(a.y - 300) <= 2 && a.w === 300 && a.h === 120, JSON.stringify(a));
ok('옮긴 표시가 골라짐(× 단추 보임)', await page.evaluate(() => !!document.querySelector('#memo-layer .mk-box.sel .mk-x')));
ok('옮기는 동안 표는 그대로·안 골라짐', await page.evaluate(b => JSON.stringify(HE.store.doc.slides[1].objects) === b && !HE.store.sel.length, tb0));
await dragBy(a.x + a.w, a.y + a.h, a.x + a.w + 80, a.y + a.h + 40);  // 오른쪽 아래 손잡이
a = await mk();
ok('손잡이로 크기 바꿈', a && Math.abs(a.w - 380) <= 2 && Math.abs(a.h - 160) <= 2 && Math.abs(a.x - 400) <= 2, JSON.stringify(a));
await page.keyboard.press(MOD + '+z'); await wait(150);
ok('되돌리면 크기가 돌아옴', (await mk()).w === 300);
a = await mk(); { const [p, q] = await scr(a.x + a.w / 2, a.y + a.h / 2); await page.mouse.click(p, q); await wait(150); }
ok('네모 안쪽을 누르면 아래 표가 골라짐', await page.evaluate(() => HE.store.sel.includes('tb1')), await page.evaluate(() => JSON.stringify(HE.store.sel)));
ok('다른 곳을 누르면 표시 고름이 풀림', await page.evaluate(() => !document.querySelector('#memo-layer .mk-box.sel')));
{ const [p, q] = await scr(a.x + 60, a.y); await page.mouse.click(p, q); await wait(150); }
ok('테두리를 누르면 표시만 골라짐', await page.evaluate(() => !!document.querySelector('#memo-layer .mk-box.sel')));
await page.keyboard.press('Delete'); await wait(150);
ok('Delete 는 표시만 지우고 표는 남김', await page.evaluate(() => !HE.store.doc.slides[1].marks && HE.store.doc.slides[1].objects.length === 1));
await page.keyboard.press(MOD + '+z'); await wait(150);
{ const [p, q] = await scr(a.x + 60, a.y); await page.mouse.click(p, q); await wait(150); await page.click('#memo-layer .mk-box.sel .mk-x'); await wait(150); }
ok('× 단추로 표시 지움', await page.evaluate(() => !HE.store.doc.slides[1].marks && HE.store.doc.slides[1].objects.length === 1));
// 13. 겹친 표시: 테두리가 겹친 자리를 누르면 작은 표시가 잡히고, 이미 고른 표시는 겹친 자리에서도 그대로 잡힌다
await page.keyboard.press(MOD + '+z'); await wait(150);
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[1].marks = [{ id: 'sm', x: 47, y: 94, w: 623, h: 23, text: '작은 표시' }, { id: 'bg', x: 61, y: 99, w: 657, h: 68, text: '큰 표시' }]; }));
await wait(200);
const selId = () => page.evaluate(() => document.querySelector('#memo-layer .mk-box.sel')?.dataset.mark || null);
const ids = () => page.evaluate(() => (HE.store.doc.slides[1].marks || []).map(m => m.id + ':' + m.x + ',' + m.y).join(' '));
{ const [p, q] = await scr(300, 95); await page.mouse.click(p, q); await wait(150); }
ok('겹친 위 테두리를 누르면 작은 표시가 골라짐', (await selId()) === 'sm', String(await selId()));
{ const [p, q] = await scr(669, 105); await page.mouse.click(p, q); await wait(150); }
ok('겹친 오른쪽 테두리에서도 작은 표시', (await selId()) === 'sm', String(await selId()));
await page.keyboard.press('Delete'); await wait(150);
ok('Delete 는 고른 작은 표시만 지움', (await ids()) === 'bg:61,99', await ids());
await page.keyboard.press(MOD + '+z'); await wait(150);
{ const [p, q] = await scr(400, 167); await page.mouse.click(p, q); await wait(150); }
ok('겹치지 않은 아래 테두리로 큰 표시 고름', (await selId()) === 'bg', String(await selId()));
await dragBy(300, 99, 300, 139);  // 큰 표시를 고른 채 겹친 위 테두리를 끌면 큰 표시가 움직인다
ok('고른 표시는 겹친 자리에서도 그대로 잡힘', (await ids()) === 'sm:47,94 bg:61,139', await ids());
ok('고른 표시의 × 단추가 다른 표시에 덮이지 않음', await page.evaluate(() => { const x = document.querySelector('#memo-layer .mk-box.sel .mk-x'), r = x.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === x; }));
await page.evaluate(() => { HE.store.commit('시험', d => { d.slides.forEach(s => { delete s.memo; delete s.marks; }); }); });
const sv3 = await page.evaluate(() => HE.io.save());
ok('메모가 없으면 md 에 「남은 메모 없음」', fs.readFileSync(path.join(DOCS, sv3.md), 'utf8').includes('남은 메모 없음'), JSON.stringify(sv3));
ok('콘솔 오류 없음', !errors.filter(x => !/404|409/.test(x)).length, errors.join(' | '));
await page.screenshot({ path: 'test/out/memo-화면.png' });
await browser.close();
for (const x of fs.readdirSync(DOCS).filter(f => /\.(html|md)$/.test(f))) fs.unlinkSync(path.join(DOCS, x));
console.log(`memo ${pass}/${fail}`);
process.exit(fail ? 1 : 0);
