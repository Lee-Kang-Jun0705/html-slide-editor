// 19판 사본을 가져온 뒤 저장 파일로 열기·pptx 내보내기에서 자산으로 뺀 style·script·그림이 살아나는지(I7 확인)
import { openEditor } from './pw.mjs';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out', 'base'), DECK = path.join(HERE, 'out', 'import', '19판-사본');
if (!fs.existsSync(DECK)) { console.log('import-save-export 묶음은 공개 저장소에 넣지 않은 75장짜리 시험용 발표 자료(test/out/import/19판-사본/index.html)로 돕니다. 그 자료가 없어 건너뜁니다.'); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

const { browser, page, errors } = await openEditor();
await page.evaluate(() => { HE.lastImport = null; HE.run('import-html'); });
await page.waitForSelector('.im-modal .im-drop');
await page.setInputFiles('input[data-im="dir"]', DECK);
await page.check('input[name="im-where"][value="new"]');
await page.click('.im-modal .modal-foot button.primary');
await page.waitForFunction(() => HE.lastImport, null, { timeout: 600000 });
await page.waitForSelector('.im-result'); await page.click('.im-result .modal-foot button.primary');
const info = await page.evaluate(() => {
  const d = HE.store.doc, whole = [];
  d.slides.forEach((s, i) => { if (s.objects.some(o => o.type === 'html' && o.w >= d.size.w - 1 && o.h >= d.size.h - 1)) whole.push(i); });
  return { n: d.slides.length, whole, assets: Object.keys(d.assets).length };
});
console.log('가져옴:', info.n + '장, 통째 장', info.whole.length + '개, 자산', info.assets + '개');
ok('19판 75장', info.n === 75, info.n);

// 1) 저장 파일로 열기
const saved = await page.evaluate(() => HE.io.build(HE.store.doc));
const file = path.join(OUT, '19판-저장시험.html'); fs.writeFileSync(file, saved);
console.log('저장 파일 크기:', (fs.statSync(file).size / 1048576).toFixed(1) + 'MB');
const v = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const verr = []; v.on('pageerror', e => verr.push(e.message));
const pick = info.whole[0];
await v.goto('file://' + file + '#' + (pick + 1)); await v.waitForTimeout(2500);
const vs = await v.evaluate(i => {
  const fr = [...document.querySelectorAll('.he-page')][i].querySelector('iframe');
  const all = [...document.querySelectorAll('iframe')];
  return { frames: all.length, leftRefs: all.filter(f => /asset:[A-Za-z0-9_-]+/.test(f.getAttribute('srcdoc') || '')).length, has: !!fr };
}, pick);
ok('저장 파일: 묶음 안 asset 참조가 모두 바뀜', vs.frames > 0 && vs.leftRefs === 0, JSON.stringify(vs));
const inner = await v.evaluate(i => new Promise(res => {
  const f = [...document.querySelectorAll('.he-page')][i].querySelector('iframe');
  res({ w: f.getBoundingClientRect().width });
}), pick);
ok('저장 파일: 통째 장 틀이 보임', inner.w > 100, JSON.stringify(inner));
await v.screenshot({ path: path.join(OUT, '3_19판-저장파일-' + (pick + 1) + '장.png') });
ok('저장 파일 쪽 오류 0', verr.length === 0, verr.slice(0, 3).join(' | '));

// 2) pptx 내보내기: 묶음마다 그림이 들어가고, 통째 장 그림이 빈 흰 그림이 아닌지
const ex = await page.evaluate(async () => {
  const r = await fetch('/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fmt: 'pptx', doc: HE.store.doc, name: '19판-자산시험' }) });
  return r.ok ? r.json() : { err: r.status + ' ' + await r.text() };
});
ok('pptx 내보내기 성공', !ex.err, ex.err);
if (!ex.err) {
  console.log('내보내기 경고:', (ex.warnings || []).join(' / ') || '없음');
  const py = `import sys,io,json\nfrom pptx import Presentation\nfrom PIL import Image, ImageStat\np=Presentation(sys.argv[1]); i=int(sys.argv[2])\nbest=None\nfor sh in p.slides[i].shapes:\n    if sh.shape_type==13:\n        im=Image.open(io.BytesIO(sh.image.blob)).convert('L'); a=im.size[0]*im.size[1]\n        if not best or a>best[0]: best=(a,ImageStat.Stat(im).stddev[0],im.size)\nprint(json.dumps({'slides':len(p.slides),'pic':best}))`;
  const r = spawnSync(process.env.HE_PYTHON || 'python3', ['-c', py, ex.path, String(pick)], { encoding: 'utf8' });
  let j = null; try { j = JSON.parse(r.stdout); } catch { /* 아래에서 실패로 */ }
  ok('pptx 75장', j && j.slides === 75, r.stdout + r.stderr.slice(-200));
  ok('pptx 통째 장 그림에 내용이 있음(명암 편차 > 10)', j && j.pic && j.pic[1] > 10, JSON.stringify(j));
  console.log('pptx:', ex.path, JSON.stringify(j));
}
ok('편집기 콘솔 오류 0', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`통과 ${pass} / 실패 ${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
