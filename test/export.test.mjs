// export 모듈 시험: 파일 탭 단추 4개, 편집기 장 화면 PNG(1280x720) 저장, pptx·docx·hwpx·pdf 내보내기(서버), 인쇄 창 방식, 오류 창
// 실행: PORT=48766 HE_DOCS=test/out/export node server.js 를 띄운 뒤 HE_URL=http://127.0.0.1:48766/ node test/export.test.mjs
import { chromium, URL } from './pw.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out', 'export'), SCREENS = path.join(OUT, 'screens');
fs.mkdirSync(SCREENS, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
const doc = JSON.parse(fs.readFileSync(path.join(HERE, 'samples', 'export-sample.json'), 'utf8'));
const ORIGIN = new globalThis.URL(URL).origin;

const browser = await chromium.launch();
const bctx = await browser.newContext({ viewport: { width: 1900, height: 1100 } });
const page = await bctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

async function openDoc() {
  await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
  await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
  await page.evaluate(d => { HE.store.load(d); HE.view.layout(); }, doc);
  await page.waitForTimeout(500);
}
const png = buf => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

await openDoc();
ok('export 모듈 불러옴', await page.evaluate(() => HE.modules.export === true), await page.evaluate(() => String(HE.modules.export)));
ok('명령 4개', await page.evaluate(() => ['pptx', 'docx', 'hwpx', 'pdf'].every(f => !!HE.commands['export-' + f])));
await page.evaluate(() => HE.ui.showTab('file'));
const labels = await page.$$eval('.rb-tab[data-tab="file"] [data-cmd^="export-"]', bs => bs.map(b => b.textContent));
ok('파일 탭 내보내기 단추 4개', labels.join(',') === 'PPT,워드,한글,PDF', labels.join(','));
ok('「내보내기」 묶음 이름', await page.$$eval('.rb-tab[data-tab="file"] .rb-label', ls => ls.some(l => l.textContent === '내보내기')));

// 편집기 화면 장별 PNG(측정 기준 그림)
await page.evaluate(() => HE.view.setZoom(1));
const n = doc.slides.length;
for (let i = 0; i < n; i++) {
  await page.evaluate(k => HE.store.setCur(k), i); await page.waitForTimeout(700);
  const box = await page.locator('#stage .he-slide').first().boundingBox();   // 소수 좌표로 1px 어긋나지 않게 1280x720 으로 자른다
  const buf = await page.screenshot({ path: path.join(SCREENS, `editor-${i + 1}.png`), clip: { x: Math.round(box.x), y: Math.round(box.y), width: 1280, height: 720 } });
  const s = png(buf);
  ok(`편집기 ${i + 1}장 화면 1280x720`, s.w === 1280 && s.h === 720, `${s.w}x${s.h}`);
}

// 서버가 만드는 형식 4가지
const MAGIC = { pptx: 'PK', docx: 'PK', hwpx: 'PK', pdf: '%PDF' };
const saved = {};
for (const fmt of ['pptx', 'docx', 'hwpx', 'pdf']) {
  await page.evaluate(f => HE.run('export-' + f), fmt);
  const link = await page.waitForSelector('.modal .ex-link', { timeout: 60000 }).catch(() => null);
  ok(`${fmt} 완료 창`, !!link);
  if (!link) { saved[fmt] = null; continue; }
  const href = await link.getAttribute('href'), name = await page.textContent('.modal .ex-name');
  const r = await page.request.get(ORIGIN + href), body = await r.body();
  ok(`${fmt} 내려받기 200·크기`, r.status() === 200 && body.length > 1000, `${r.status()} ${body.length}`);
  ok(`${fmt} 파일 머리`, body.subarray(0, MAGIC[fmt].length).toString('latin1') === MAGIC[fmt]);
  ok(`${fmt} 번호 붙은 이름`, /^\d+_.+\./.test(name) && name.endsWith('.' + fmt), name);
  const warns = await page.$$eval('.modal .ex-warns li', ls => ls.map(l => l.textContent));
  console.log(`${fmt}: ${name} ${body.length}B 경고 ${warns.length}건`);
  saved[fmt] = { name, size: body.length, warns: warns.length };
  await page.click('.modal-foot button');
  ok(`${fmt} 창 닫힘`, (await page.$('.modal-back')) === null);
}
fs.writeFileSync(path.join(OUT, 'export-test-saved.json'), JSON.stringify(saved, null, 2));

// 인쇄 창 방식(서버에 Playwright 가 없다고 알릴 때)
await page.route('**/api/export-info', r => r.fulfill({ json: { python: true, playwright: false } }));
await openDoc();
await page.evaluate(() => HE.ui.showTab('file'));
const [popup] = await Promise.all([bctx.waitForEvent('page', { timeout: 10000 }), page.click('.rb-tab[data-tab="file"] [data-cmd="export-pdf"]')]);
await popup.waitForFunction(() => document.querySelectorAll('.he-page').length > 0, null, { timeout: 15000 }).catch(() => {});
const pages = await popup.evaluate(() => document.querySelectorAll('.he-page').length);
ok('인쇄 창에 장 수만큼 쪽', pages === n, String(pages));
ok('인쇄 쪽 크기 @page 1280x720', (await popup.content()).includes('@page{size:1280px 720px;margin:0}'));
await popup.close();
await page.unroute('**/api/export-info');

// 서버 오류 안내 창
await page.route('**/api/export', r => r.fulfill({ status: 500, json: { error: '파이썬 꾸러미가 없습니다. 시험용 안내' } }));
await page.evaluate(() => HE.run('export-pptx'));
const err = await page.waitForSelector('.modal .ex-err', { timeout: 5000 }).catch(() => null);
ok('오류 창 안내 글', !!err && (await err.textContent()).includes('파이썬 꾸러미가 없습니다'));
await page.click('.modal-foot button'); await page.unroute('**/api/export');
ok('오류 뒤 다시 누를 수 있음', await page.evaluate(async () => { HE.ui.toast(''); return typeof HE.commands['export-pptx'].run === 'function'; }));

const realErr = errors.filter(e => !/favicon|Failed to load resource|\[내보내기\] pptx Error: 파이썬 꾸러미가 없습니다. 시험용 안내/.test(e));   // 오류 창 시험이 일부러 낸 한 건은 뺀다
console.log('콘솔 오류:', realErr.length, realErr.slice(0, 5).join(' | '));
await browser.close();
const bad = fail + (realErr.length ? 1 : 0);
console.log(`통과 ${pass} / 실패 ${bad}`);
process.exit(bad ? 1 : 0);
