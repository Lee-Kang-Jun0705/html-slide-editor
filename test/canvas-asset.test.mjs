// canvas: 다른 문서로 붙여 넣을 때 그림·묶음·그룹 자식의 자산(asset:ID)이 따라가는지
import { openEditor } from './pw.mjs';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC';
const PNG2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else { fail++; console.log('실패:', n, d); } };
const { browser, page, errors } = await openEditor();

// 도우미: 문서 하나를 만들어 올리고 객체 전부 고른 뒤 복사 → 새 빈 문서로 바꿔 붙이기
const run = (setup) => page.evaluate(({ setup, PNG, PNG2 }) => {
  const M = HE.model, S = HE.store, d = M.newDoc();
  d.assets = { a1: PNG, h1: PNG2 };
  d.slides[0].objects.push(...setup.map(o => { const { type, ...r } = o; const x = M.newObj(type, r); if (o.src) x.src = o.src; return x; }));
  S.load(d); S.setSel(d.slides[0].objects.map(o => o.id)); HE.run('copy');
  S.load(M.newDoc()); HE.run('paste');
  const nd = S.doc;
  return { assets: Object.keys(nd.assets || {}).sort(), n: nd.slides[S.cur].objects.length };
}, { setup, PNG, PNG2 });

// 1. 그림
let r = await run([{ type: 'image', x: 100, y: 100, w: 200, h: 200, fit: 'cover', srcW: 8, srcH: 8, src: 'asset:a1' }]);
ok('그림: 새 문서에 자산이 따라옴', r.assets.join() === 'a1', JSON.stringify(r));
const len = await page.evaluate(() => { const o = HE.store.slide().objects.at(-1), i = document.querySelector('[data-id="' + o.id + '"] img'); return i ? (i.getAttribute('src') || '').length : -1; });
ok('그림: 화면에 실제 그림이 그려짐(빈칸 아님)', len > 20, len);

// 2. 묶음(html) 안의 asset:ID
r = await run([{ type: 'html', x: 50, y: 50, w: 400, h: 200, html: '<img src="asset:h1"><p>안녕</p>' }]);
ok('묶음: html 안 asset:ID 자산이 따라옴', r.assets.join() === 'h1', JSON.stringify(r));

// 3. 그룹 안 자식 + 안 쓰는 자산은 안 따라옴
r = await run([{ type: 'group', x: 10, y: 10, w: 300, h: 300, children: [{ id: 'c1', type: 'image', x: 0, y: 0, w: 100, h: 100, src: 'asset:a1' }] }]);
ok('그룹 자식 그림 자산이 따라옴, 안 쓰는 h1 은 안 따라옴', r.assets.join() === 'a1', JSON.stringify(r));

// 4. 같은 문서 안에서 붙이기는 지금처럼, 자산 중복·변경 없음
const same = await page.evaluate(({ PNG }) => {
  const M = HE.model, S = HE.store, d = M.newDoc(); d.assets = { a1: PNG };
  const o = M.newObj('image', { x: 100, y: 100, w: 100, h: 100 }); o.src = 'asset:a1'; d.slides[0].objects.push(o);
  S.load(d); const n0 = S.slide().objects.length; S.setSel([o.id]); HE.run('copy'); HE.run('paste');
  return { n: S.slide().objects.length - n0, assets: Object.keys(S.doc.assets), same: S.doc.assets.a1 === PNG };
}, { PNG });
ok('같은 문서 붙이기: 객체 1개 늘고, 자산 그대로 1개', same.n === 1 && same.assets.join() === 'a1' && same.same, JSON.stringify(same));

// 5. 새 문서에 같은 ID 가 이미 있으면 덮어쓰지 않음
const keep = await page.evaluate(({ PNG, PNG2 }) => {
  const M = HE.model, S = HE.store, d = M.newDoc(); d.assets = { a1: PNG };
  const o = M.newObj('image', { x: 1, y: 1, w: 50, h: 50 }); o.src = 'asset:a1'; d.slides[0].objects.push(o);
  S.load(d); S.setSel([o.id]); HE.run('copy');
  const d2 = M.newDoc(); d2.assets = { a1: PNG2 }; S.load(d2); HE.run('paste');
  return S.doc.assets.a1 === PNG2;
}, { PNG, PNG2 });
ok('문서에 이미 있는 ID 는 덮어쓰지 않음', keep);

// 6. 붙인 뒤 되돌리기·다시 하기에도 자산이 남음
const undo = await page.evaluate(({ PNG }) => {
  const M = HE.model, S = HE.store, d = M.newDoc(); d.assets = { a1: PNG };
  const o = M.newObj('image', { x: 1, y: 1, w: 50, h: 50 }); o.src = 'asset:a1'; d.slides[0].objects.push(o);
  S.load(d); S.setSel([o.id]); HE.run('copy'); S.load(M.newDoc()); const n0 = S.slide().objects.length; HE.run('paste');
  HE.run('undo'); const a = Object.keys(S.doc.assets).join(); HE.run('redo');
  return { a, b: Object.keys(S.doc.assets).join(), n: S.slide().objects.length - n0 };
}, { PNG });
ok('붙인 뒤 되돌리기·다시 하기에도 자산 유지', undo.a === 'a1' && undo.b === 'a1' && undo.n === 1, JSON.stringify(undo));

const real = errors.filter(e => !/favicon|Failed to load resource/.test(e));
console.log(`통과 ${pass} / 실패 ${fail}   콘솔 오류 ${real.length}`);
await browser.close();
process.exit(fail || real.length ? 1 : 0);
