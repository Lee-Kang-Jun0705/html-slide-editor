// 바탕 요청(docs/요청-import.md) 시험: 묶음 asset:ID, 묶음 틀 권한, 표 가로줄만, 목록의 묶음 자리 표시, 저장 파일에서도 asset 바꿔 넣기
import { openEditor } from './pw.mjs';
import fs from 'fs';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out', 'base');
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
// 8×8 빨간 점 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC';

const { browser, page, errors } = await openEditor();
await page.evaluate(png => {
  const M = HE.model, d = M.newDoc();
  const html = '<body style="margin:0"><img id="p" src="asset:dot1" width="80" height="80"><p>asset:없는ID</p></body>';
  const tb = M.newObj('table', { x: 100, y: 420, w: 600, h: 200 });
  tb.style.border = 'rows'; tb.style.strokeWidth = 2;
  d.slides = [M.newSlide([M.newObj('html', { x: 100, y: 80, w: 400, h: 300, html }), tb])];
  d.assets = { dot1: png };
  HE.store.load(d); HE.view.layout();
}, PNG);
await page.waitForTimeout(600);

const f = await page.$('#stage iframe');
const attrs = await f.evaluate(el => ({ sb: el.getAttribute('sandbox'), allow: el.getAttribute('allow'), src: el.getAttribute('srcdoc') }));
ok('틀 권한 allow-forms', /\ballow-scripts\b/.test(attrs.sb) && /\ballow-forms\b/.test(attrs.sb), attrs.sb);
ok('틀 권한 clipboard-write', attrs.allow === 'clipboard-write', attrs.allow);
ok('asset:dot1 → data URL', attrs.src.includes('src="data:image/png') && !attrs.src.includes('asset:dot1'));
ok('없는 ID 는 그대로', attrs.src.includes('asset:없는ID'));
const fr = await f.contentFrame();
await fr.waitForFunction(() => document.getElementById('p') && document.getElementById('p').complete);
ok('묶음 안 그림이 실제로 읽힘', await fr.evaluate(() => document.getElementById('p').naturalWidth === 8));

const bd = await page.evaluate(() => {
  const td = document.querySelector('#stage .he-table td'), cs = getComputedStyle(td);
  return { l: cs.borderLeftWidth, r: cs.borderRightWidth, t: cs.borderTopWidth, b: cs.borderBottomWidth };
});
ok('표 가로줄만: 위·아래 2px', bd.t === '2px' && bd.b === '2px', JSON.stringify(bd));
ok('표 가로줄만: 왼·오른 0', bd.l === '0px' && bd.r === '0px', JSON.stringify(bd));

const th = await page.evaluate(() => ({ ph: document.querySelectorAll('#slides .thumb-html').length, ifr: document.querySelectorAll('#slides iframe').length, txt: document.querySelector('#slides .thumb-html')?.textContent }));
ok('목록 자리 표시 1개·틀 0개', th.ph === 1 && th.ifr === 0 && th.txt === 'HTML 묶음', JSON.stringify(th));
await page.screenshot({ path: path.join(OUT, '1_묶음-표-목록.png') });

// 저장 파일(보기 전용)에서도 asset 이 바뀌어 들어가는지
const saved = await page.evaluate(async () => HE.io.build(HE.store.doc));
const file = path.join(OUT, '저장시험.html'); fs.writeFileSync(file, saved);
const v = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const verr = []; v.on('pageerror', e => verr.push(e.message));
await v.goto('file://' + file); await v.waitForTimeout(800);
const vsrc = await v.evaluate(() => document.querySelector('iframe')?.getAttribute('srcdoc') || '');
ok('저장 파일 묶음에도 data URL', vsrc.includes('src="data:image/png') && !vsrc.includes('asset:dot1'));
ok('저장 파일 오류 0', verr.length === 0, verr.join(' | '));
await v.screenshot({ path: path.join(OUT, '2_저장파일.png') });

// 내보내기(pptx): 서버가 묶음을 찍을 때도 asset 이 바뀌어 들어가 그림 왼쪽 위가 빨강이어야 한다
const ex = await page.evaluate(async () => {
  const r = await fetch('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fmt: 'pptx', doc: HE.store.doc, name: '바탕요청시험' }) });
  return r.ok ? r.json() : { err: r.status + ' ' + await r.text() };
});
ok('pptx 내보내기 성공', !ex.err, ex.err);
if (!ex.err) {
  const py = `import sys,io\nfrom pptx import Presentation\nfrom PIL import Image\np=Presentation(sys.argv[1])\nfor sh in p.slides[0].shapes:\n    if sh.shape_type==13:\n        im=Image.open(io.BytesIO(sh.image.blob)).convert('RGB'); print(im.getpixel((20,20))); break`;
  const r = spawnSync(process.env.HE_PYTHON || 'python3', ['-c', py, ex.path], { encoding: 'utf8' });
  const m = /\((\d+), (\d+), (\d+)\)/.exec(r.stdout || '');
  ok('pptx 묶음 그림에 자산 그림(빨강)', m && +m[1] > 200 && +m[2] < 60 && +m[3] < 60, (r.stdout || '') + (r.stderr || '').slice(-200));
  fs.writeFileSync(path.join(OUT, '내보낸파일.txt'), ex.path + '\n');
}

ok('편집기 콘솔 오류 0', errors.length === 0, errors.join(' | '));
console.log(`통과 ${pass} / 실패 ${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
