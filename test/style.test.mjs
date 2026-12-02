// 고친 기록: 저장 때 직전 판과 견줘 사용자가 고친 것(글·줄바꿈·모양)을 <이름>.고친기록.md 에 쌓는지
// HE_DOCS=test/out/style 로 따로 띄운 서버(HE_URL)에서 돌린다
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { openEditor } from './pw.mjs';
const DOCS = process.env.HE_DOCS;
if (!DOCS || !process.env.HE_URL) { console.log('HE_DOCS·HE_URL 을 주고 따로 띄운 서버에서 돌리세요'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log('실패:', n, d); } };
const clean = () => { for (const f of fs.readdirSync(DOCS).filter(f => /\.(html|md)$/.test(f))) fs.unlinkSync(path.join(DOCS, f)); };
const LOG = path.join(DOCS, '기록시험.고친기록.md');
const log = () => fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';
const todo = () => execFileSync(process.env.HE_PYTHON || 'python3', ['tools/style_log.py', 'todo', DOCS], { encoding: 'utf8' });
clean();

const { browser, page, errors } = await openEditor();
await page.evaluate(() => HE.store.commit('시험', d => { d.title = '기록시험'; }));
// 1. 첫 저장은 견줄 판이 없으니 기록 없음
const s1 = await page.evaluate(() => HE.io.save());
ok('첫 저장은 기록 없음', !s1.log && !fs.existsSync(LOG), JSON.stringify(s1));
// 2. 덮어쓰기: 제목 글과 줄바꿈, 글자 크기를 고침
await page.evaluate(() => HE.store.commit('시험', d => { const o = d.slides[0].objects[0]; o.text = '첫 줄\n둘째 줄'; o.style.size = 48; }));
const s2 = await page.evaluate(() => HE.io.save());
const t2 = log();
ok('덮어쓰기 저장에 기록이 생김', s2.overwrote && s2.log === '기록시험.고친기록.md', JSON.stringify(s2));
ok('글 전후가 남음', t2.includes('제목을 입력하세요') && t2.includes('첫 줄⏎둘째 줄'), t2);
ok('글자 크기 64→48 이 남음', /64/.test(t2) && /48/.test(t2), t2);
ok('정리: 아직 1개', /정리 안 된 기록 1개/.test(todo()), todo());
// 3. 메모·빨간 표시만 바꾸면 기록하지 않음
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[0].memo = '메모만 적음'; d.slides[0].marks = [{ id: 'm1', x: 10, y: 10, w: 50, h: 50, text: '표시' }]; }));
await page.evaluate(() => HE.io.save());
ok('메모만 바꾸면 기록 없음', log() === t2);
// 4. 새 판으로 저장: 묶여 있던 1_ 판과 견줌
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[0].objects[1].text = '부제목을 고침'; }));
const s4 = await page.evaluate(() => HE.io.save(true));
const t4 = log();
ok('새 판 저장은 2_ 파일', /^2_/.test(s4.name), s4.name);
ok('새 판 저장에도 기록', s4.log === '기록시험.고친기록.md' && t4.includes('부제목을 고침') && t4.includes('→ ' + s4.name), t4.slice(-400));
ok('정리: 아직 2개', /정리 안 된 기록 2개/.test(todo()), todo());
// 5. 정리하면 todo 에서 빠짐
fs.writeFileSync(LOG, log().replace('\n정리: 아직\n', '\n정리: 함 (2026-12-02, E1)\n'));
ok('정리한 기록은 todo 에서 빠짐', /정리 안 된 기록 1개/.test(todo()), todo());
// 5-2. 표 칸 정렬만 바꿔도(글은 그대로) 기록에 남음. 같은 바꿈은 한 줄로 묶임
await page.evaluate(() => HE.store.commit('시험', d => { d.slides[0].objects.push(HE.model.newObj('table', { id: 'tbx', x: 100, y: 300, w: 600, h: 200 })); }));
await page.evaluate(() => HE.io.save());
await page.evaluate(() => HE.store.commit('시험', d => { const o = d.slides[0].objects.find(x => x.id === 'tbx'); o.table.rows.forEach(r => { r[0].style = { ...(r[0].style || {}), align: 'center' }; }); o.table.colW = [2, 1, 1]; }));
await page.evaluate(() => HE.io.save());
const t5 = log();
ok('표 칸 정렬 바꿈이 기록에 남음', /표 칸 모양 바뀜 `tbx` \(3칸: 1행 1열, 2행 1열, 3행 1열\): 가로 정렬 .* → center/.test(t5), t5.slice(-600));
ok('표 열 너비 바꿈이 기록에 남음', /표 열 너비 바뀜 `tbx`/.test(t5), t5.slice(-300));
// 6. 메모 md 안내 맨 앞에 스타일 파일과 고친 기록
const memo = fs.readFileSync(path.join(DOCS, s4.md), 'utf8');
ok('메모 md 가 스타일 파일·고친 기록을 먼저 읽게 함', memo.includes('내-스타일.md') && memo.includes('기록시험.고친기록.md'), memo.slice(0, 600));
ok('콘솔 오류 없음', !errors.length, errors.join(' | '));
await browser.close();
clean();
console.log(`style ${pass}/${fail}`);
process.exit(fail ? 1 : 0);
