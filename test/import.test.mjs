// import 모듈 시험(E4): 19판 사본·일반 HTML 2개를 가져와 장 수, 글자 보존율(원본에서 따로 잼), 살린 칸 눌림(frameLocator), 화면 픽셀 차이를 잰다
// 실행: HE_URL=http://127.0.0.1:48765/ node test/import.test.mjs  (원본은 이 파일이 띄우는 정적 서버 48766 에서 연다)
import { chromium, URL } from './pw.mjs';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const TEST = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(TEST, 'out', 'import');
const DECK = path.join(OUT, '19판-사본'), SAMPLES = ['소개페이지', '설문화면'].map(n => path.join(TEST, 'samples', n));
if (!fs.existsSync(DECK)) { console.log('import 묶음은 공개 저장소에 넣지 않은 75장짜리 시험용 발표 자료(test/out/import/19판-사본/index.html)로 돕니다. 그 자료가 없어 건너뜁니다.'); process.exit(0); }
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
const table = [];   // 측정표

// ---------- 원본을 여는 정적 서버(test 폴더를 그대로 내보냄) ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.otf': 'font/otf' };
const server = http.createServer((q, r) => {
  const p = path.join(TEST, decodeURIComponent(q.url.split(/[?#]/)[0]));
  if (!p.startsWith(TEST) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r);
});
await new Promise(ok => server.listen(48766, '127.0.0.1', ok));
const srcURL = dir => 'http://127.0.0.1:48766/' + path.relative(TEST, dir).split(path.sep).map(encodeURIComponent).join('/') + '/index.html';

// ---------- 브라우저: 편집기 1, 원본 1, 비교용 빈 쪽 1 ----------
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const orig = await browser.newPage({ viewport: { width: 1280, height: 864 } });
const cmp = await browser.newPage();
const errors = [], origErrors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
orig.on('pageerror', e => origErrors.push(e.message));
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
const wait = ms => page.waitForTimeout(ms);

// 글자 보존: 빈칸을 뺀 글자별 개수로 원본 글자가 결과에 몇 개 남았나
const counts = s => { const m = new Map(); for (const ch of s.replace(/\s+/g, '')) m.set(ch, (m.get(ch) || 0) + 1); return m; };
function kept(a, b) {
  const A = counts(a), B = counts(b); let all = 0, k = 0;
  A.forEach((n, ch) => { all += n; k += Math.min(n, B.get(ch) || 0); });
  return { all, k };
}
const pct = (k, all) => (all ? Math.round(k / all * 1000) / 10 : 100);

// 가져오기 창으로 폴더(또는 붙여 넣은 글)를 가져온다
async function importSrc({ dir, text, where = 'new', shot }) {
  await page.evaluate(() => { HE.lastImport = null; HE.run('import-html'); });
  await page.waitForSelector('.im-modal .im-drop');
  if (dir) await page.setInputFiles('input[data-im="dir"]', dir);
  else await page.fill('.im-paste', text);
  await page.check(`input[name="im-where"][value="${where}"]`);
  await page.click('.im-modal .modal-foot button.primary');
  await page.waitForFunction(() => HE.lastImport, null, { timeout: 600000 });
  await page.waitForSelector('.im-result');
  await wait(400);
  if (shot) await page.screenshot({ path: path.join(OUT, shot) });
  await page.click('.im-result .modal-foot button.primary');
  await wait(300);
  return page.evaluate(() => { const L = HE.lastImport; return { ...L, reports: L.reports.map(r => ({ i: r.i, mode: r.mode, why: r.why, live: r.live })) }; });
}

// 결과 장 하나의 글: 글상자·도형·표의 글 + 이 장에 뜬 HTML 묶음 틀 안의 보이는 글(살린 칸은 그 칸만, 통째 장은 그 장만)
async function resultText(i) {
  await page.evaluate(i => { HE.store.setCur(i); HE.store.setSel([]); }, i);
  const hasHTML = await page.evaluate(() => HE.store.slide().objects.some(o => o.type === 'html'));
  await wait(hasHTML ? 1500 : 200);
  let t = await page.evaluate(() => {
    const P = new DOMParser(), tx = h => P.parseFromString('<div>' + (h || '') + '</div>', 'text/html').body.textContent;
    return HE.store.slide().objects.map(o => o.type === 'table' ? o.table.rows.flat().map(c => tx(c.text)).join(' ') : o.type === 'html' ? '' : tx(o.text)).join(' ');
  });
  for (const f of page.frames()) {
    if (f === page.mainFrame() || f.url() !== 'about:srcdoc') continue;
    t += ' ' + await f.evaluate(() => (document.querySelector('[data-im-live]') || document.querySelector('[data-im-cur]') || document.body).innerText).catch(() => '');
  }
  return { t, hasHTML };
}

// 편집기의 지금 장을 1:1 로 찍는다(큰 창으로 잠깐 바꿈)
async function shotSlide() {
  await page.evaluate(() => HE.view.setZoom(1)); await wait(150);
  return (await page.locator('#stage .he-slide').screenshot()).toString('base64');
}
// 두 그림의 픽셀 차이 비율(어느 색 칸이든 40 넘게 다르면 다른 점)
async function diff(a, b) {
  return cmp.evaluate(async ([a, b]) => {
    const load = async s => createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob());
    const [A, B] = await Promise.all([load(a), load(b)]), w = 1280, h = 720;
    const px = bm => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(bm, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const x = px(A), y = px(B); let n = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) > 40 || Math.abs(x[i + 1] - y[i + 1]) > 40 || Math.abs(x[i + 2] - y[i + 2]) > 40) n++;
    return n / (w * h);
  }, [a, b]);
}

// ================= 1. 19판 사본(발표 덱) =================
const R = await importSrc({ dir: DECK, shot: '1_19판-가져오기-결과.png' });
await wait(800);
const deckN = await orig.goto(srcURL(DECK)).then(() => orig.evaluate(() => document.querySelectorAll('section.s').length));
ok('19판: 장 수가 원본과 같음', R.slides === deckN, R.slides + ' / ' + deckN);
ok('19판: 장 목록 그림도 모두 그려짐', await page.evaluate(() => document.querySelectorAll('#slides .thumb').length) === R.slides);
ok('19판: 못 찾은 자원 0', R.missing.length === 0, R.missing.join(','));
const modes = {}; R.reports.forEach(r => { modes[r.mode] = (modes[r.mode] || 0) + 1; });
console.log('19판 가져오기:', R.slides + '장', (R.ms / 1000).toFixed(1) + '초', '처리', JSON.stringify(modes), '살린 칸', R.liveParts, '객체', JSON.stringify(R.objects), '자체 보존', R.keepRate + '%');
// 문서 크기: 묶음 안의 같은 그림을 doc.assets 로 뺐는지(직전 문서 15.2M자, 묶음 39개 합계 14,188,707자)
const SZ = await page.evaluate(() => { const d = HE.store.doc, hs = d.slides.flatMap(s => s.objects).filter(o => o.type === 'html'), av = Object.values(d.assets || {});
  return { doc: JSON.stringify(d).length, n: hs.length, html: hs.reduce((s, o) => s + o.html.length, 0), max: Math.max(0, ...hs.map(o => o.html.length)), dataLeft: hs.reduce((s, o) => s + (o.html.match(/data:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*;base64,[A-Za-z0-9+/]{200,}/g) || []).length, 0),
    css: hs.reduce((s, o) => s + (o.html.match(/<style[\s\S]*?<\/style>/g) || []).join('').length, 0), js: hs.reduce((s, o) => s + (o.html.match(/<script[\s\S]*?<\/script>/g) || []).join('').length, 0), big: hs.reduce((m, o) => o.html.length > m.length ? o.html : m, ''), refs: hs.reduce((s, o) => s + (o.html.match(/asset:[A-Za-z0-9_-]+/g) || []).length, 0), assets: av.length, assetChars: av.reduce((s, v) => s + v.length, 0) }; });
fs.writeFileSync(path.join(OUT, '묶음-가장큰.html'), SZ.big);
console.log('19판 묶음 속 구성: style', SZ.css.toLocaleString() + '자 / script', SZ.js.toLocaleString() + '자 (묶음 39개 합계, 가장 큰 묶음은 test/out/import/묶음-가장큰.html)');
console.log('19판 문서 크기: 전체', SZ.doc.toLocaleString() + '자 / 묶음', SZ.n + '개 합계', SZ.html.toLocaleString() + '자(가장 큰 것 ' + SZ.max.toLocaleString() + ') / 자산', SZ.assets + '개', SZ.assetChars.toLocaleString() + '자 / 묶음 속 asset 참조', SZ.refs, '/ 남은 큰 data 그림', SZ.dataLeft);
ok('19판: 묶음 안의 큰 base64 data 주소를 모두 자산으로 뺌', SZ.dataLeft === 0 && SZ.refs > 0, SZ.dataLeft + '개 남음');
// SVG 그림: <use href="#id">·url(#id) 가 가리키는 정의가 그림 안에 있는지, 그려서 빈 그림이 아닌지
{
  const V = await page.evaluate(async () => {
    const d = HE.store.doc, svgs = Object.entries(d.assets).filter(([, v]) => v.startsWith('data:image/svg+xml') && !/foreignObject/.test(decodeURIComponent(v.split(',')[1] || '')));
    let uses = 0, dangling = 0, empty = 0; const bad = [];
    for (const [id, v] of svgs) {
      const t = decodeURIComponent(v.slice(v.indexOf(',') + 1)), x = new DOMParser().parseFromString(t, 'image/svg+xml');
      const refs = [...x.querySelectorAll('use')].map(u => (u.getAttribute('href') || u.getAttribute('xlink:href') || '').slice(1));
      uses += refs.length; const miss = refs.filter(r => !x.getElementById(r)); dangling += miss.length; if (miss.length) bad.push(miss[0]);
      const im = new Image(); im.src = v; await im.decode().catch(() => {});
      const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 64, 64);
      if (![...g.getImageData(0, 0, 64, 64).data].some((a, i) => i % 4 === 3 && a > 0)) empty++;
    }
    const o = d.slides.flatMap((s, i) => s.objects.map(o => ({ i, o }))).find(({ o }) => o.type === 'image' && /^asset:/.test(o.src) && /%3Cuse/i.test(d.assets[o.src.slice(6)] || ''));
    return { n: svgs.length, uses, dangling, empty, bad: bad.slice(0, 3), icon: o && { i: o.i, id: o.o.id } };
  });
  console.log('19판 SVG 그림(foreignObject 제외):', V.n + '개, use', V.uses + '개, 정의 없는 use', V.dangling, '/ 그려서 빈 그림', V.empty, V.bad.join(','));
  ok('19판 SVG: 정의 없는 <use> 0', V.dangling === 0 && V.uses > 0, V.dangling + '개 ' + V.bad.join(','));
  ok('19판 SVG: 그려서 빈 그림 0', V.empty === 0, V.empty + '개');
  if (V.icon) {
    await page.evaluate(i => { HE.store.setCur(i); HE.store.setSel([]); HE.view.setZoom(1); }, V.icon.i); await wait(400);
    const b = await page.locator(`#stage [data-id="${V.icon.id}"]`).boundingBox();
    if (b) await page.screenshot({ path: path.join(OUT, '5_SVG-아이콘.png'), clip: { x: Math.max(0, b.x - 80), y: Math.max(0, b.y - 40), width: b.width + 400, height: b.height + 80 } });
    console.log('아이콘 사진:', (V.icon.i + 1) + '장', b ? Math.round(b.width) + '×' + Math.round(b.height) : '상자 없음');
  }
}
// 내보내기 찍기(server.js shotOne)와 같은 방식으로 통째 장 묶음 하나를 빈 쪽에 띄워, 자산으로 뺀 style·script 가 살아나는지 본다
{
  const B = await page.evaluate(() => { const o = HE.store.doc.slides.flatMap(s => s.objects).find(o => o.type === 'html' && !o.clip); return o && { html: window.HERender.htmlAssets(o.html, HE.store.doc), w: o.srcW || o.w, h: o.srcH || o.h }; });
  const xp = await browser.newPage({ viewport: { width: Math.round(B.w), height: Math.round(B.h) } }), xe = [];
  xp.on('pageerror', e => xe.push(e.message));
  await xp.route('**/*', r => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()));
  await xp.setContent(B.html, { waitUntil: 'load', timeout: 15000 });
  const st = await xp.evaluate(() => ({ links: document.querySelectorAll('link[rel=stylesheet][href^="data:"]').length, scripts: document.querySelectorAll('script[src^="data:"]').length, sheets: [...document.styleSheets].filter(s => s.href && s.href.startsWith('data:') && s.cssRules.length).length }));
  await xp.screenshot({ path: path.join(OUT, '4_묶음-내보내기식-찍기.png') }); await xp.close();
  console.log('내보내기식 찍기: 자산 style', st.links + '개 중 읽힌 것', st.sheets, '/ 자산 script', st.scripts + '개 / 쪽 오류', xe.length, xe.slice(0, 2).join(' | '));
  ok('19판: 자산으로 뺀 style 이 내보내기식 찍기에서도 읽힘', st.links > 0 && st.sheets === st.links, st.sheets + '/' + st.links);
}

await page.setViewportSize({ width: 2200, height: 1300 });
let allC = 0, keptC = 0; const diffs = [], low = [];
for (let i = 0; i < deckN; i++) {
  await orig.goto(srcURL(DECK) + '?n=' + i + '#' + (i + 1));
  await orig.waitForFunction(() => document.querySelector('section.s.on'));
  await orig.evaluate(() => document.fonts.ready); await orig.waitForTimeout(150);
  const o = orig.locator('section.s.on'), ot = await o.innerText();
  const oShot = (await o.screenshot()).toString('base64');
  const { t } = await resultText(i);
  const kk = kept(ot, t); allC += kk.all; keptC += kk.k;
  if (pct(kk.k, kk.all) < 95) low.push((i + 1) + '장 ' + pct(kk.k, kk.all) + '%');
  const d = await diff(oShot, await shotSlide()); diffs.push(d);
  await page.evaluate(() => HE.view.setZoom('fit'));
}
const avg = diffs.reduce((s, x) => s + x, 0) / diffs.length, sorted = [...diffs].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
const worst = diffs.map((d, i) => [i + 1, d]).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([i, d]) => i + '장 ' + (d * 100).toFixed(1) + '%');
table.push(['19판 사본', deckN + '→' + R.slides, pct(keptC, allC) + '% (' + keptC + '/' + allC + ')', (avg * 100).toFixed(1) + '% / 중앙 ' + (med * 100).toFixed(1) + '%', (R.ms / 1000).toFixed(1) + '초']);
console.log('19판 장별 보존 95% 아래:', low.length ? low.join(', ') : '없음');
console.log('19판 픽셀 차이 큰 장:', worst.join(', '));
ok('19판: 원본에서 따로 잰 글자 보존 99% 이상', pct(keptC, allC) >= 99, pct(keptC, allC) + '%');
ok('19판: 픽셀 차이 평균 10% 이하', avg <= 0.10, (avg * 100).toFixed(1) + '%');
await page.setViewportSize({ width: 1440, height: 900 });

// 살린 칸 눌러 보기: 「객체로 바꾼」 장의 살린 칸 전부를 하나씩 고르고 「안에서 눌러 보기」를 켠 뒤, 칸 안 누를 것을 frameLocator 로 차례로 누른다
// 이미 골라져 있는 단추(첫 탭 등)는 눌러도 그대로이므로 처음 바뀌는 것을 찾는다. 장이 넘어가거나 틀이 다른 주소로 가면(장 이동·링크) 바뀐 것으로 치지 않고 틀을 새로 띄운다
// (살린 칸 밖은 visibility:hidden 이라 isVisible 로는 장 이동을 가릴 수 없다). 체크 칸은 속성(checked)만 바뀌므로 입력 칸 값도 함께 본다
async function openLive(i, id) {
  await page.evaluate(([i, id]) => { HE.store.setCur(i === 0 ? 1 : 0); HE.store.setCur(i); HE.store.setSel([id]); }, [i, id]); await wait(1500);
  await page.click('[data-im="live"]'); await wait(250);
  return page.evaluate(id => HE.view.objEl(id).classList.contains('im-live'), id);
}
async function probeLive(i, id) {
  const on = await openLive(i, id), fl = page.frameLocator(`#stage .he-slide > [data-id="${id}"] iframe`);
  const sig = () => fl.locator('body').evaluate(b => { const L = b.querySelector('[data-im-live]'); return L.innerHTML.length + '|' + L.innerText + '|' + [...L.querySelectorAll('*')].map(e => e.className).join(',') + '|' + [...L.querySelectorAll('input,select,textarea')].map(e => e.checked + ':' + e.value).join(','); });
  const cands = fl.locator('[data-im-live] :is(button, a, [onclick], [role="button"], [role="tab"], summary, label, input, select, .bt)');
  const n = await cands.count(); let hit = '', nav = 0;
  for (let k = 0; k < Math.min(n, 8) && !hit; k++) {
    const before = await sig(), tg = cands.nth(k);
    const txt = (await tg.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 24);
    await tg.click({ timeout: 3000 }).catch(() => {}); await wait(350);
    if (!await fl.locator('body').evaluate(b => location.href === 'about:srcdoc' && (!b.querySelector('[data-im-cur]') || getComputedStyle(b.querySelector('[data-im-cur]')).display !== 'none')).catch(() => false)) { nav++; await openLive(i, id); continue; }
    if (before !== await sig()) hit = txt || '(글 없는 단추)';
  }
  return { on, n, hit, nav };
}
const liveList = await page.evaluate(() => HE.store.doc.slides.flatMap((s, i) => s.objects.filter(o => o.type === 'html' && o.clip).map(o => ({ i, id: o.id }))));
let liveOn = 0, liveHit = 0; const liveMiss = [];
for (const L of liveList) {
  const r = await probeLive(L.i, L.id);
  if (r.on) liveOn++;
  if (r.hit) liveHit++; else liveMiss.push((L.i + 1) + '장(누를 것 ' + r.n + ', 장 이동 ' + r.nav + ')');
  if (L === liveList[0]) { await page.screenshot({ path: path.join(OUT, '2_19판-살린칸-눌러보기.png') }); console.log('첫 살린 칸:', (L.i + 1) + '장, 바뀐 단추 「' + r.hit + '」'); }
  await page.evaluate(() => HE.store.setSel([]));
}
console.log('19판 살린 칸(장 안 일부로 둔 것)', liveList.length + '곳: 눌러 보기 켜짐', liveOn, '/ 눌러서 칸 안이 바뀜', liveHit, liveMiss.length ? '/ 안 바뀜: ' + liveMiss.join(', ') : '');
table.push(['19판 살린 칸 눌림', liveList.length + '곳', '', '바뀜 ' + liveHit + '/' + liveList.length, '']);
ok('19판 살린 칸: 모두 눌러 보기 켜짐', liveOn === liveList.length && liveList.length > 0, liveOn + '/' + liveList.length);
ok('19판 살린 칸: 첫 칸이 눌러서 바뀜', liveList.length > 0 && !liveMiss.some(m => m.startsWith((liveList[0].i + 1) + '장(')), liveMiss.join(','));

// ================= 2. 일반 HTML 두 개 =================
for (const dir of SAMPLES) {
  const name = path.basename(dir);
  const S2 = await importSrc({ dir });
  await orig.setViewportSize({ width: 1280, height: 720 });
  await orig.goto(srcURL(dir)); await orig.evaluate(() => document.fonts.ready); await orig.waitForTimeout(200);
  const ot = await orig.locator('body').innerText();
  let t = ''; for (let i = 0; i < S2.slides; i++) t += ' ' + (await resultText(i)).t;
  const kk = kept(ot, t);
  await page.setViewportSize({ width: 2200, height: 1300 });
  await resultText(0);
  const d = await diff((await orig.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } })).toString('base64'), await shotSlide());
  await page.evaluate(() => HE.view.setZoom('fit')); await page.setViewportSize({ width: 1440, height: 900 });
  table.push([name, '페이지→' + S2.slides, pct(kk.k, kk.all) + '% (' + kk.k + '/' + kk.all + ')', '첫 장 ' + (d * 100).toFixed(1) + '%', (S2.ms / 1000).toFixed(1) + '초']);
  ok(name + ': 1장 이상', S2.slides >= 1);
  ok(name + ': 글자 보존 99% 이상', pct(kk.k, kk.all) >= 99, pct(kk.k, kk.all) + '%');
  ok(name + ': 못 찾은 자원 0', S2.missing.length === 0, S2.missing.join(','));
  console.log(name + ':', S2.slides + '장', '살린 칸', S2.liveParts, '객체', JSON.stringify(S2.objects));
}
// 설문화면: 「세부 보기」 단추가 살린 칸으로 남아 눌림
const sv = await page.evaluate(() => { for (let i = 0; i < HE.store.doc.slides.length; i++) { const o = HE.store.doc.slides[i].objects.find(o => o.type === 'html'); if (o) return { i, id: o.id }; } return null; });
ok('설문화면: 누르는 칸이 HTML 묶음으로 남음', !!sv);
if (sv) {
  await page.evaluate(sv => { HE.store.setCur(sv.i); HE.store.setSel([sv.id]); }, sv); await wait(1200);
  await page.click('[data-im="live"]'); await wait(300);
  const f2 = page.frameLocator(`#stage .he-slide > [data-id="${sv.id}"] iframe`);
  const vis = () => f2.locator('#detail').isVisible();
  const v0 = await vis(); await f2.locator('#more').click(); await wait(300);
  ok('설문화면: 「세부 보기」를 누르면 세부 목록이 열림', !v0 && await vis());
  await page.click('[data-im="live"]');
}

// ================= 3. 붙여 넣기 + 뒤에 붙이기 + 되돌리기 =================
const n0 = await page.evaluate(() => HE.store.doc.slides.length);
const P = await importSrc({ text: '<h1>붙여 넣은 제목</h1><p>붙여 넣은 글 한 줄</p>', where: 'append' });
ok('붙여 넣기: 뒤에 1장 붙음', await page.evaluate(() => HE.store.doc.slides.length) === n0 + 1 && P.slides === 1);
ok('붙여 넣기: 글이 글상자로', await page.evaluate(() => HE.store.slide().objects.some(o => o.type === 'text' && o.text.includes('붙여 넣은 제목'))));
await page.evaluate(() => HE.run('undo')); await wait(200);
ok('붙여 넣기: 되돌리기 한 번에 원래 장 수', await page.evaluate(() => HE.store.doc.slides.length) === n0);

// ================= 4. HTML 묶음 다루기(E2): 파일 칸·원본 크기로·안의 글 고치기·코드 고치기·객체로 풀기·끌어 놓기 =================
const E2 = []; let eid = '';
const ok2 = (name, c, why = '') => { E2.push((c ? '통과 ' : '실패 ') + name); ok(name, c, why); };
const SURVEY = path.join(SAMPLES[1], 'index.html');
// 한 장의 묶음들은 같은 원본 HTML 을 나눠 가지므로 id 로 찾는다
const eobj = () => page.evaluate(id => { for (const s of HE.store.doc.slides) { const o = s.objects.find(o => o.id === id); if (o) return o; } return null; }, eid);
async function e2Pick() {
  await page.evaluate(() => { HE.lastImport = null; HE.run('import-html'); }); await page.waitForSelector('.im-modal .im-drop');
  await page.setInputFiles('input[data-im="file"]', SURVEY); await page.check('input[name="im-where"][value="new"]');
  await page.click('.im-modal .modal-foot button.primary'); await page.waitForFunction(() => HE.lastImport, null, { timeout: 60000 });
  await page.waitForSelector('.im-result'); await page.click('.im-result .modal-foot button.primary'); await wait(300);
  // 왼쪽 위 상자(「만족한다고 답한 사람」·「세부 보기」)를 살린 묶음
  const o = await page.evaluate(() => { for (let i = 0; i < HE.store.doc.slides.length; i++) { const o = HE.store.doc.slides[i].objects.find(o => o.type === 'html' && o.clip && o.clip.y < 300 && o.clip.x < 600); if (o) return { i, ...o }; } return null; });
  ok2('파일 칸: 누르는 칸이 HTML 묶음으로 들어옴', !!o); if (!o) return false;
  eid = o.id; await page.evaluate(o => { HE.store.setCur(o.i); HE.store.setSel([o.id]); }, o); await wait(800);
  await page.evaluate(id => HE.store.commit('줄이기', d => { const x = HE.model.find(d.slides[HE.store.cur], id); x.w = 100; x.h = 50; }), eid);
  await page.click('[data-im="size"]'); await wait(200);
  const n = await eobj(), cw = Math.round(o.clip.w), ch = Math.round(o.clip.h);
  ok2('원본 크기로: ' + n.w + '×' + n.h + ' = ' + cw + '×' + ch, n.w === cw && n.h === ch);
  return true;
}
async function e2Edit() {
  await page.click('[data-im="text"]'); await page.waitForSelector('.im-edit iframe'); await wait(800);
  const ef = await (await page.$('.im-edit iframe')).contentFrame();
  const dm = await ef.evaluate(() => document.designMode);
  await ef.locator('h2', { hasText: '만족한다고' }).click(); await page.keyboard.press('End');
  await page.keyboard.type(' (고침)'); await wait(200);
  await page.click('.im-modal .modal-foot button.primary'); await wait(400);
  let h = (await eobj()).html;
  ok2('안의 글 고치기: designMode ' + dm + ', 친 글이 HTML 에 들어감', dm === 'on' && /만족한다고 답한 사람 \(고침\)/.test(h));
  ok2('안의 글 고치기: 스크립트 그대로(꺼 둔 표시 없음)', /addEventListener\('click'/.test(h) && !/x-im-off/.test(h));
  await page.click('[data-im="code"]'); await page.waitForSelector('textarea.im-code');
  await page.evaluate(() => { const t = document.querySelector('textarea.im-code'); t.value = t.value.replace('87%', '88%'); });
  await page.click('.im-modal .modal-foot button.primary'); await wait(400); h = (await eobj()).html;
  ok2('코드 고치기: 87% → 88%', /88%/.test(h) && !/>87%</.test(h));
}
async function e2Unwrap() {
  const before = await page.evaluate(() => HE.store.slide().objects.length);
  await page.click('[data-im="unwrap"]');
  await page.waitForFunction(id => !HE.store.slide().objects.some(x => x.id === id), eid, { timeout: 40000 }).catch(() => {});
  const a = await page.evaluate(id => { const a = HE.store.slide().objects; return { n: a.length, gone: !a.some(x => x.id === id), txt: a.filter(x => x.type !== 'html').map(x => x.text || '').join(' ') }; }, eid);
  ok2('객체로 풀기: 묶음 1개 → 객체 ' + (a.n - before + 1) + '개, 고친 글 남음', a.gone && a.n > before && /88%/.test(a.txt) && /\(고침\)/.test(a.txt), a.txt.slice(0, 120));
  await page.evaluate(() => HE.run('undo')); await wait(300);
  ok2('되돌리기 한 번에 묶음으로 돌아옴', !!(await eobj()));
}
// 끌어 놓기: 가져오기 창의 놓는 칸에 파일을 떨군다 + 뒤에 붙이기
async function e2Drop() {
  const m0 = await page.evaluate(() => HE.store.doc.slides.length);
  await page.evaluate(() => { HE.lastImport = null; HE.run('import-html'); }); await page.waitForSelector('.im-modal .im-drop');
  await page.evaluate(t => { const dt = new DataTransfer(); dt.items.add(new File([t], 'index.html', { type: 'text/html' })); document.querySelector('.im-drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, fs.readFileSync(SURVEY, 'utf8'));
  await wait(300); await page.check('input[name="im-where"][value="append"]');
  await page.click('.im-modal .modal-foot button.primary'); await page.waitForFunction(() => HE.lastImport, null, { timeout: 60000 });
  await page.waitForSelector('.im-result'); await page.screenshot({ path: path.join(OUT, '3_끌어놓기-결과창.png') });
  await page.click('.im-result .modal-foot button.primary'); await wait(300);
  const m1 = await page.evaluate(() => HE.store.doc.slides.length);
  ok2('끌어 놓기 + 뒤에 붙이기: 장 수 ' + m0 + ' → ' + m1, m1 === m0 + 1);
}
if (await e2Pick()) { await e2Edit(); await e2Unwrap(); }
await e2Drop();
console.log('HTML 묶음 다루기(E2):\n  ' + E2.join('\n  '));

ok('편집기 콘솔 오류 0', errors.length === 0, errors.slice(0, 5).join(' | '));
console.log('\n| 대상 | 장 수 | 글자 보존(원본에서 잼) | 픽셀 차이 | 걸린 시간 |\n|---|---|---|---|---|');
table.forEach(r => console.log('| ' + r.join(' | ') + ' |'));
console.log('원본 쪽 오류(참고):', origErrors.length);
console.log(`\n통과 ${pass}, 실패 ${fail}`);
await browser.close(); server.close();
process.exit(fail ? 1 : 0);
