// 저장: 연 파일은 덮어쓰고, 처음 저장·「새 판으로 저장」만 번호 붙은 새 파일이 되는지
// 사용자 문서/ 를 건드리지 않게 HE_DOCS=test/out/save-overwrite 로 띄운 서버(HE_URL)에서 돌린다
import fs from 'fs';
import path from 'path';
import { openEditor } from './pw.mjs';
const DOCS = process.env.HE_DOCS;
if (!DOCS || !process.env.HE_URL) { console.log('HE_DOCS·HE_URL 을 주고 따로 띄운 서버에서 돌리세요'); process.exit(2); }
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log('실패:', n, d); } };
const files = () => fs.readdirSync(DOCS).filter(f => /\.html$/.test(f)).sort();
const read = f => fs.readFileSync(path.join(DOCS, f), 'utf8');
for (const f of files()) fs.unlinkSync(path.join(DOCS, f));

const { browser, page, errors } = await openEditor();
const setText = t => page.evaluate(t => HE.store.commit('시험', d => { d.title = '덮어쓰기시험'; d.slides[0].objects[0].text = t; }), t);
const save = asNew => page.evaluate(a => HE.io.save(a), asNew);

// 1. 새 문서 첫 저장 → 번호 파일 하나
await setText('첫째 글');
const a = await save();
ok('첫 저장은 새 파일', !a.overwrote && files().length === 1, JSON.stringify(a));
// 2. 고쳐서 다시 저장 → 같은 파일에 덮어쓰기
await setText('둘째 글');
const b = await save();
ok('두 번째 저장은 덮어쓰기', b.overwrote && b.name === a.name && files().length === 1, JSON.stringify(b) + files());
ok('덮어쓴 파일 내용이 바뀜', read(a.name).includes('둘째 글') && !read(a.name).includes('첫째 글'));
ok('임시 파일이 남지 않음', !fs.readdirSync(DOCS).some(f => f.endsWith('.저장중')));
// 3. 새 판으로 저장 → 파일 하나 늘고, 그 뒤 저장은 새 판에 덮어쓰기
const c = await save(true);
ok('새 판으로 저장은 새 파일', !c.overwrote && c.name !== a.name && files().length === 2, JSON.stringify(c));
await setText('셋째 글');
const d = await save();
ok('새 판 뒤 저장은 새 판에 덮어쓰기', d.overwrote && d.name === c.name && files().length === 2 && read(a.name).includes('둘째 글'));
// 4. 새로고침(임시 보관 되살리기) 뒤에도 같은 파일에 덮어쓰기
await page.reload(); await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
ok('새로고침 뒤에도 묶인 파일 유지', await page.evaluate(() => HE.io.fileName) === c.name);
await setText('넷째 글');
const e = await save();
ok('새로고침 뒤 저장은 덮어쓰기', e.overwrote && e.name === c.name && files().length === 2);
// 5. 새 문서를 누르면 풀리고 첫 저장은 새 파일
await page.evaluate(() => { HE.store.dirty = false; HE.run('new'); });
ok('새 문서는 묶인 파일 없음', await page.evaluate(() => HE.io.fileName) === null);
await setText('다른 문서');
const f = await save();
ok('새 문서 첫 저장은 새 파일', !f.overwrote && files().length === 3);
// 6. 서버 문서를 열면 그 파일에 묶이고, 저장하면 그 파일에 덮어쓰기
await page.evaluate(n => HE.io.openServer(n), a.name);
ok('연 파일에 묶임', await page.evaluate(() => HE.io.fileName) === a.name);
await setText('연 뒤 고친 글');
const g = await save();
ok('연 파일에 덮어쓰기', g.overwrote && g.name === a.name && files().length === 3 && read(a.name).includes('연 뒤 고친 글'));
// 7. 묶인 파일이 지워졌으면 새 번호 파일로
fs.unlinkSync(path.join(DOCS, a.name));
const h = await save();
ok('지워진 파일이면 새 파일', !h.overwrote && h.name !== a.name && files().length === 3);
// 8. 서버는 문서 폴더 밖·html 아닌 이름에 덮어쓰지 않는다
const bad = await page.evaluate(async () => {
  const html = '<!DOCTYPE html><p>x</p>';
  const r1 = await fetch('/api/save', { method: 'POST', body: JSON.stringify({ name: '../server.js', overwrite: true, html }) }).then(r => r.json());
  const r2 = await fetch('/api/save', { method: 'POST', body: JSON.stringify({ name: '../../밖.html', overwrite: true, html }) }).then(r => r.json());
  return [r1, r2];
});
ok('폴더 밖은 덮어쓰지 않음', bad.every(r => !r.overwrote && path.dirname(r.path) === path.resolve(DOCS)) && fs.readFileSync('server.js', 'utf8').startsWith('// ') && !fs.existsSync(path.resolve(DOCS, '../../밖.html')), JSON.stringify(bad));
ok('콘솔 오류 없음', !errors.filter(x => !/404/.test(x)).length, errors.join(' | '));
await browser.close();
for (const f of files()) fs.unlinkSync(path.join(DOCS, f));
console.log(`save-overwrite ${pass}/${fail}`);
process.exit(fail ? 1 : 0);
