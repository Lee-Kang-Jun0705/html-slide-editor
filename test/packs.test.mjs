// packs 모듈 시험: packs.json 전수(파이썬 재계산)·창 열기·올리기 미리 적용·누르기 적용과 되돌리기·장 꼴 6종·저장 글꼴·문서 테마 칸
import { chromium, URL } from './pw.mjs';
import { execFileSync } from 'child_process';
import fs from 'fs';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };
fs.mkdirSync('test/out/packs', { recursive: true });

// ---- 1. packs.json 전수 검사(파이썬으로 다시 계산) ----
const PY = `
import json,sys,os
d=json.load(open('web/data/packs.json',encoding='utf-8'))
def lum(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def cr(a,b):
    x,y=sorted([lum(a),lum(b)],reverse=True); return (x+0.05)/(y+0.05)
bad=[];keys=set()
for p in d['packs']:
    c=p['theme']['colors']; keys.add(tuple(sorted(c)))
    for a,b in (('text','bg'),('text','bg_alt'),('text_muted','bg'),('text_on_dark','accent')):
        if cr(c[a],c[b])<4.5: bad.append((p['id'],a,b,round(cr(c[a],c[b]),2)))
    # 미리보기 그림 폴더는 공개 저장소에 넣지 않는다. 폴더가 있을 때만 빠진 그림을 잡는다
    for u in ([p['previews']['cover']]+p['previews']['slides'] if os.path.isdir('web/data/previews') else []):
        if not os.path.exists('web/'+u): bad.append((p['id'],'미리보기없음',u))
print(json.dumps({'count':len(d['packs']),'keys':len(keys),'brand':sum(1 for p in d['packs'] if p['brand']),'bad':bad[:10],'nbad':len(bad),
 'media':{m:sum(1 for p in d['packs'] if p['medium']==m) for m in ('ppt','deck','web')}}))`;
const J = JSON.parse(execFileSync(process.env.HE_PYTHON || 'python3', ['-I', '-c', PY], { encoding: 'utf8' }));
ok('팩 100개', J.count === 100, J.count);
ok('색 8칸 꼴 하나', J.keys === 1);
ok('명암비 4.5 이상 전수', J.nbad === 0, JSON.stringify(J.bad));
ok('매체 수 ppt60/deck10/web30', J.media.ppt === 60 && J.media.deck === 10 && J.media.web === 30, JSON.stringify(J.media));
ok('브랜드 표시 15개', J.brand === 15, J.brand);

// ---- 2. 서버·브라우저 ----
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push('pageerror: ' + e.message));
await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.reload();
await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide') && HE.modules.packs !== undefined);
ok('packs 모듈 불러옴', await page.evaluate(() => HE.modules.packs === true), await page.evaluate(() => String(HE.modules.packs)));
await page.waitForFunction(() => HE.fonts.length > 5);
ok('글꼴 목록 채워짐', await page.evaluate(() => HE.fonts.includes('Pretendard') && HE.fonts.includes('Anton')));

const bg = () => page.evaluate(() => getComputedStyle(HE.view.slideEl).backgroundColor);
const themeJSON = () => page.evaluate(() => JSON.stringify(HE.store.doc.theme));

// ---- 3. 창 열기·거르기 ----
await page.click('#tabs button[data-tab="design"]');
await page.click('[data-cmd="design-open"]');
await page.waitForSelector('.pk-modal .pk-card');
ok('창 열림·카드 100개', await page.locator('.pk-card').count() === 100, await page.locator('.pk-card').count());
await page.click('.pk-chip[data-medium="ppt"]');
ok('PPT 거르기 60개', await page.locator('.pk-card').count() === 60);
await page.click('.pk-chip[data-medium="all"]');
await page.fill('.pk-search', 'anton');
const found = await page.locator('.pk-card').count();
await page.fill('.pk-search', '');
ok('검색 동작(전체보다 적고 0 초과 또는 0)', found < 100, found);
ok('브랜드 카드에 문구', await page.locator('.pk-card .pk-tag-brand').count() === 15 && /디자인 방식만 빌림/.test(await page.locator('.pk-tag-brand').first().textContent()));

// ---- 4. 올리기 미리 적용(문서 그대로) ----
const before = { bg: await bg(), theme: await themeJSON(), undo: await page.evaluate(() => HE.store.undoStack.length) };
const target = page.locator('.pk-card[data-id="deck-flap-board"]').first();
const tid = await page.evaluate(async () => (await (await fetch('data/packs.json')).json()).packs.find(p => p.theme.colors.bg.toLowerCase() !== '#ffffff').id);
const card = page.locator(`.pk-card[data-id="${tid}"]`);
await card.scrollIntoViewIfNeeded(); await card.hover();
const hoverBg = await bg();
ok('올리면 무대 배경 계산값이 바뀜', hoverBg !== before.bg, before.bg + ' → ' + hoverBg);
ok('올려도 doc.theme 그대로', await themeJSON() === before.theme);
ok('올려도 되돌리기 장부 그대로', await page.evaluate(() => HE.store.undoStack.length) === before.undo);
ok('장 목록 작은 그림도 바뀜', await page.evaluate(() => getComputedStyle(HE.view.list.querySelector('.he-slide')).backgroundColor) === hoverBg);
await page.mouse.move(5, 5);
ok('내리면 원래대로', await bg() === before.bg);

// ---- 5. 누르기 적용·되돌리기 ----
await card.hover(); await card.click();
ok('누르면 창 닫힘', await page.locator('.pk-modal').count() === 0);
ok('doc.theme 바뀜', await page.evaluate(id => HE.store.doc.theme.packId === id, tid));
ok('적용 뒤 배경 유지', await bg() === hoverBg);
ok('되돌리기 장부 +1', await page.evaluate(() => HE.store.undoStack.length) === before.undo + 1);
await page.evaluate(() => HE.run('undo'));
ok('되돌리면 원래 테마', await themeJSON() === before.theme && await bg() === before.bg);
// 취소
await page.click('[data-cmd="design-open"]'); await page.waitForSelector('.pk-card');
await page.locator(`.pk-card[data-id="${tid}"]`).hover();
await page.click('.modal-foot button');
ok('취소하면 원래대로', await themeJSON() === before.theme && await bg() === before.bg);

// ---- 6. 장 꼴 6종 ----
const n0 = await page.evaluate(() => HE.store.doc.slides.length);
for (const k of ['cover', 'title-body', 'two-col', 'big-numbers', 'photo-text', 'section']) await page.evaluate(k => HE.run('layout-' + k), k);
ok('장 6개 늘어남', await page.evaluate(() => HE.store.doc.slides.length) === n0 + 6);
const lay = await page.evaluate(() => {
  const bad = []; const sl = HE.store.doc.slides.slice(1);
  sl.forEach((s, i) => JSON.stringify(s).match(/"(color|fill|font)":"([^"]*)"/g)?.forEach(m => { const v = m.split('":"')[1].replace(/"$/, ''); if (!v.startsWith('var:')) bad.push(i + ':' + m); }));
  return { bad, counts: sl.map(s => s.objects.length), bg: sl[5].bg };
});
ok('장 꼴은 var: 변수만 사용', lay.bad.length === 0, lay.bad.join());
ok('구역 제목 배경 var:accent', lay.bg === 'var:accent');
ok('현재 장이 마지막 새 장', await page.evaluate(() => HE.store.cur) === n0 + 5);
await page.evaluate(() => HE.run('undo'));
ok('장 꼴도 되돌려짐', await page.evaluate(() => HE.store.doc.slides.length) === n0 + 5);

// ---- 7. 문서 테마 칸 ----
await page.evaluate(() => { HE.store.setSel([]); });
await page.waitForSelector('#props .pk-doc');
ok('문서 테마 칸 색 8개', await page.locator('#props .pk-doc input[type=color]').count() === 8);
await page.locator('#props .pk-doc input[data-key="accent"]').evaluate(e => { e.value = '#ff0066'; e.dispatchEvent(new Event('change', { bubbles: true })); });
ok('색 바꾸면 commit', await page.evaluate(() => HE.store.doc.theme.colors.accent === '#FF0066'));
await page.waitForSelector('#props .pk-doc select[data-key="heading"]');
await page.selectOption('#props .pk-doc select[data-key="heading"]', 'Anton');
ok('제목 글꼴 바뀜', await page.evaluate(() => HE.store.doc.theme.fonts.heading === 'Anton'));

// ---- 8. 저장 HTML 의 @font-face ----
const html = await page.evaluate(() => HE.io.build(HE.store.doc));
const faces = [...html.matchAll(/@font-face\{font-family:'([^']+)'/g)].map(m => m[1]);
ok("저장 HTML 에 Anton @font-face", faces.includes('Anton'), faces.join());
ok('Pretendard 도 들어감', faces.includes('Pretendard'));
ok('안 쓰는 글꼴은 빠짐', !faces.includes('Jua') && !faces.includes('Black Han Sans'), faces.join());
const sizes = {}; for (const f of new Set(faces)) { const m = html.match(new RegExp(`@font-face\\{font-family:'${f}';src:url\\(data:[^)]*\\)`, 'g')) || []; sizes[f] = Math.round(m.reduce((a, s) => a + s.length, 0) * 0.75 / 1024) + 'KB'; }
console.log('저장 파일 글꼴 크기(추정)', JSON.stringify(sizes), '전체', Math.round(html.length / 1024) + 'KB');

// ---- 9. 화면 사진 ----
await page.evaluate(() => { HE.store.setCur(0); });
await page.click('[data-cmd="design-open"]'); await page.waitForSelector('.pk-card');
await page.locator(`.pk-card[data-id="${tid}"]`).hover();
await page.waitForTimeout(500);
await page.screenshot({ path: 'test/out/packs/shot.png' });

console.log(`통과 ${pass} / 실패 ${fail}`);
console.log('콘솔 오류', errors.length, errors.slice(0, 5).join(' | '));
await browser.close();
process.exit(fail ? 1 : 0);
