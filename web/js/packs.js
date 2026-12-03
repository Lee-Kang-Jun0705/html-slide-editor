// packs 모듈: 디자인 팩 고르기(올리면 바로 미리 적용), 새 장 꼴, 문서 테마 칸, 팩 글꼴
// 명령: design-open · layout-cover · layout-title-body · layout-two-col · layout-big-numbers · layout-photo-text · layout-section
// 짜임: 맨 아래 install(ctx) 이 자료 불러오기(loadData)·글꼴 넣기(fontCSS)·팩 고르기 창(openPicker)·새 장 꼴(makeLayouts)·문서 테마 칸(docSection)을 엮는다
const COLOR_LABELS = [['bg', '배경'], ['bg_alt', '보조 배경'], ['text', '글자'], ['text_muted', '흐린 글자'], ['accent', '강조'], ['accent2', '강조 2'], ['line', '선'], ['text_on_dark', '진한 면 위 글자']];
const MEDIA = [['all', '전체'], ['ppt', 'PPT'], ['deck', 'HTML 덱'], ['web', '웹']];
const MEDIA_NAME = { ppt: 'PPT', deck: 'HTML 덱', web: '웹' };
const FONT_LIMIT = 30 * 1024 * 1024;  // 저장 파일에 넣는 글꼴 한 가족의 상한(바이트). 공식 파일을 줄이지 않고 넣으므로 가장 큰 Noto Serif KR(23MB)까지 넣는다

// 저장 파일에 넣을 파일: 바로 선 글자(normal)만. 가변 글꼴(굵기 범위)은 그 파일 하나, 굵기별 파일은 문서가 쓰는 굵기마다 가장 가까운 것
function embedFiles(f, weights) {
  const up = f.files.filter(x => (x.style || 'normal') === 'normal');
  const vf = up.find(x => typeof x.weight === 'string');
  if (vf || !up.length) return vf ? [vf] : [];
  return [...new Set(weights.map(w => up.reduce((a, b) => (Math.abs(b.weight - w) < Math.abs(a.weight - w) ? b : a))))];
}

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- 자료·글꼴 불러오기 ----------
function loadData(ctx, pk) {
  const link = h('link'); link.rel = 'stylesheet'; link.href = 'fonts/fonts.css'; document.head.appendChild(link);
  const getJSON = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  // 미리보기 그림 폴더가 없는 컴퓨터(공개 저장소)는 서버가 previews:false 를 준다. 그러면 그림 주소를 비워 없는 파일을 부르지 않는다
  return Promise.all([getJSON('data/packs.json'), getJSON('data/fonts.json'), getJSON('/api/export-info').catch(() => ({}))]).then(([p, f, info]) => {
    if (info.previews === false) p.packs.forEach(x => { x.previews = { cover: '', slides: [] }; });
    pk.DATA = p.packs; pk.FONTS = f;
    ctx.fonts.splice(0, ctx.fonts.length, ...f.families.map(x => x.name));
  }).catch(e => console.warn('[packs] 자료를 못 불러옴', e));
}

// ---------- 저장 파일에 글꼴 넣기(문서가 쓰는 글꼴만, base64) ----------
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
async function faceCSS(f, hay, files) {
  // 'Pretendard Variable' 은 문서(가져온 HTML 등)가 그 이름을 쓸 때만 넣는다. 늘 넣으면 같은 글꼴이 두 번 들어감
  const names = f.name === 'Pretendard' && hay.includes('Pretendard Variable') ? ['Pretendard', 'Pretendard Variable'] : [f.name];
  const out = [];
  for (const file of files) {
    const buf = await (await fetch('fonts/' + file.file)).arrayBuffer();
    const fmt = file.file.endsWith('.woff2') ? 'woff2' : 'truetype';
    const data = b64(buf);
    names.forEach(n => out.push(`@font-face{font-family:'${n}';src:url(data:font/${fmt === 'woff2' ? 'woff2' : 'ttf'};base64,${data}) format('${fmt}');font-weight:${file.weight};font-style:normal}`));
  }
  return out.join('\n');
}
async function fontCSS(pk, doc) {
  await pk.ready;
  if (!pk.FONTS) return '';
  const th = doc.theme || {};
  const hay = JSON.stringify(doc.slides || []) + ' ' + Object.values(th.fonts || {}).join(' ');
  const weights = [...new Set([400, 700, ...[...hay.matchAll(/(?:"weight"|font-weight):\s*"?(\d{3})/g)].map(m => +m[1])])];
  const out = [];
  for (const f of pk.FONTS.families) {
    if (f.name !== 'Pretendard' && !hay.includes(f.name)) continue;
    const files = embedFiles(f, weights), bytes = files.reduce((n, x) => n + x.bytes, 0);
    if (bytes > FONT_LIMIT) { out.push(`/* 글꼴 ${f.name}: ${Math.round(bytes / 1048576)}MB 로 상한을 넘어 이름만 둠 */`); continue; }
    out.push(await faceCSS(f, hay, files));
  }
  return out.join('\n');
}

// ---------- 미리 적용(문서는 그대로, 화면 변수만 임시로) ----------
const paint = (ctx, theme) => [ctx.view.slideEl, ...ctx.view.list.querySelectorAll('.he-slide')].filter(Boolean).forEach(el => ctx.R.applyTheme(el, theme));

// ---------- 디자인 팩 고르기 창 ----------
function showInfo(ctx, info, p) {
  info.textContent = '';
  if (!p) { info.append(h('div', 'pk-name', ctx.store.doc.theme.name || '기본'), h('div', 'pk-mood', '카드에 마우스를 올려 보세요')); return; }
  const t = p.theme, sw = h('div', 'pk-strip');
  Object.values(t.colors).forEach(c => { const s = h('span'); s.style.background = c; s.title = c; sw.appendChild(s); });
  info.append(h('div', 'pk-name', p.name), h('div', 'pk-kind', MEDIA_NAME[p.medium] + (p.brand ? ' · 기관·기업 양식' : '')), h('div', 'pk-mood', p.mood), sw,
    h('div', 'pk-fonts', '글꼴: ' + (p.fonts.length ? p.fonts.join(' · ') : 'Pretendard')));
  if (p.brand) info.appendChild(h('div', 'pk-brand', '디자인 방식만 빌림 — 실제 기업·기관 이름이 든 팩입니다. 그 이름이나 로고를 내 자료에 쓰지 마세요.'));
  if (p.adjusted && p.adjusted.length) info.appendChild(h('div', 'pk-fix', '글자색은 읽기 쉽도록 명암비 4.5 이상으로 보정했습니다.'));
  const th = h('div', 'pk-thumbs');
  p.previews.slides.forEach(u => { const i = h('img'); i.src = u; i.alt = ''; i.loading = 'lazy'; i.onerror = () => i.remove(); th.appendChild(i); });
  info.appendChild(th);
}
function makeCard(p, on) {
  const b = h('button', 'pk-card'); b.dataset.id = p.id; b.title = p.name + ' — ' + p.mood;
  const img = h('img'); img.alt = ''; img.loading = 'lazy';
  // 미리보기 그림(tools/render-previews.mjs 가 만듦)을 못 불러오면 팩의 바탕색·강조색으로 칸을 채운다
  const c = p.theme.colors, blank = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="${c.bg}"/><rect x="14" y="30" width="78" height="9" fill="${c.text}"/><rect x="14" y="46" width="48" height="5" fill="${c.accent}"/></svg>`)}`;
  img.onerror = () => { img.onerror = null; img.src = blank; };
  img.src = p.previews.cover || blank;
  const strip = h('div', 'pk-strip pk-mini');
  ['bg', 'bg_alt', 'text', 'accent', 'accent2'].forEach(k => { const s = h('span'); s.style.background = p.theme.colors[k]; strip.appendChild(s); });
  b.append(img, h('div', 'pk-cname', p.name), strip, h('span', 'pk-tag', MEDIA_NAME[p.medium]));
  if (p.brand) b.appendChild(h('span', 'pk-tag pk-tag-brand', '디자인 방식만 빌림'));
  b.addEventListener('mouseenter', () => on.over(p)); b.addEventListener('focus', () => on.over(p));
  b.addEventListener('mouseleave', () => on.over(null)); b.addEventListener('blur', () => on.over(null));
  b.onclick = () => on.pick(p);
  return b;
}
function openPicker(ctx, pk) {
  const S = ctx.store, R = ctx.R, M = ctx.model, DATA = pk.DATA;
  if (!DATA) { ctx.ui.toast('디자인 팩 자료를 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요'); return; }
  const st = { medium: 'all', q: '' };
  const wrap = h('div', 'pk-wrap'), side = h('div', 'pk-side'), main = h('div', 'pk-main');
  const prevBox = h('div', 'pk-prev'), info = h('div', 'pk-info');
  const prevEl = R.renderSlide(S.slide(), S.doc, null);
  prevEl.style.transformOrigin = '0 0'; prevEl.style.transform = 'scale(' + (400 / (S.doc.size?.w || 1280)) + ')';
  prevBox.style.height = Math.round(400 * (S.doc.size?.h || 720) / (S.doc.size?.w || 1280)) + 'px';
  prevBox.appendChild(prevEl);
  side.append(h('div', 'pk-side-title', '지금 장 미리보기'), prevBox, info);
  const bar = h('div', 'pk-bar'), chips = h('div', 'pk-chips'), search = h('input', 'pk-search');
  search.type = 'search'; search.placeholder = '이름·분위기로 찾기'; search.setAttribute('aria-label', '디자인 팩 찾기');
  const count = h('span', 'pk-count'), grid = h('div', 'pk-grid');
  MEDIA.forEach(([k, label]) => {
    const b = h('button', 'pk-chip' + (k === 'all' ? ' on' : ''), label); b.dataset.medium = k;
    b.onclick = () => { st.medium = k; chips.querySelectorAll('.pk-chip').forEach(x => x.classList.toggle('on', x === b)); draw(); };
    chips.appendChild(b);
  });
  search.oninput = () => { st.q = search.value.trim().toLowerCase(); draw(); };
  bar.append(chips, search, count);
  main.append(bar, grid, h('div', 'pk-note', '카드에 마우스를 올리면 지금 문서에 미리 적용됩니다. 누르면 적용되고, 되돌리기로 되돌릴 수 있습니다.'));
  wrap.append(side, main);
  const modal = ctx.ui.modal('디자인 팩 고르기', wrap, [{ label: '취소' }]);
  modal.el.classList.add('pk-modal');
  modal.onclose = () => paint(ctx, S.doc.theme);
  const on = {
    over(p) { const t = p ? p.theme : S.doc.theme; R.applyTheme(prevEl, t); paint(ctx, t); showInfo(ctx, info, p); },
    pick(p) {
      const theme = M.clone(p.theme);
      S.commit('디자인 팩: ' + p.name, d => { d.theme = theme; });
      modal.close();
      ctx.ui.toast(p.brand ? `「${p.name}」 적용 — 디자인 방식만 빌린 것입니다` : `「${p.name}」 적용`);
    },
  };
  function draw() {
    const list = DATA.filter(p => (st.medium === 'all' || p.medium === st.medium) && (!st.q || (p.name + ' ' + p.mood + ' ' + p.id).toLowerCase().includes(st.q)));
    grid.textContent = ''; list.forEach(p => grid.appendChild(makeCard(p, on)));
    count.textContent = list.length + '개';
  }
  draw(); showInfo(ctx, info, null);
}

// ---------- 새 장 꼴(색·글꼴은 var: 테마 변수만) ----------
function makeLayouts(M) {
  const T = (x, y, w, hh, text, style = {}) => M.newObj('text', { x, y, w, h: hh, text, style: { font: 'var:body', color: 'var:text', size: 28, ...style } });
  const B = (x, y, w, hh, fill, style = {}, text = '') => M.newObj('shape', { x, y, w, h: hh, shape: 'rect', text, style: { fill, radius: 0, ...style } });
  const title = () => T(80, 56, 1120, 90, '제목을 입력하세요', { font: 'var:heading', size: 44, weight: 700, valign: 'middle' });
  const rule = (x, y) => B(x, y, 96, 6, 'var:accent');
  const ul = items => '<ul>' + items.map(i => `<li>${i}</li>`).join('') + '</ul>';
  const H2 = (x, y, w, text) => T(x, y, w, 50, text, { font: 'var:heading', size: 30, weight: 700, color: 'var:accent' });
  function bigNumbers() {
    const cols = [80, 460, 840], col = ['var:accent', 'var:accent2', 'var:accent'];
    return [title(), ...cols.flatMap((x, i) => [
      B(x, 176, 360, 480, 'var:bg_alt', { radius: 12 }),
      T(x + 28, 214, 304, 130, '00', { font: 'var:heading', size: 96, weight: 700, color: col[i], valign: 'middle' }),
      T(x + 28, 360, 304, 50, '항목 이름', { size: 28, weight: 700 }),
      T(x + 28, 424, 304, 190, '숫자가 말하는 내용을 한두 줄로 적습니다', { size: 22, color: 'var:text_muted', lineHeight: 1.6 })])];
  }
  return {
    cover: ['표지', () => [
      B(0, 0, 28, 720, 'var:accent'),
      T(110, 200, 1000, 170, '발표 제목', { font: 'var:heading', size: 68, weight: 700, valign: 'bottom', lineHeight: 1.2 }),
      B(110, 392, 140, 8, 'var:accent'),
      T(110, 422, 1000, 60, '부제목을 입력하세요', { size: 30, color: 'var:text_muted' }),
      T(110, 620, 700, 40, '발표자 · 날짜', { size: 22, color: 'var:text_muted' })]],
    'title-body': ['제목+본문', () => [title(), rule(80, 154),
      T(80, 190, 1120, 460, ul(['첫째 내용을 적습니다', '둘째 내용을 적습니다', '셋째 내용을 적습니다']), { size: 30, lineHeight: 1.7 })]],
    'two-col': ['두 단', () => [title(),
      B(80, 176, 540, 480, 'var:bg_alt', { radius: 12 }), B(660, 176, 540, 480, 'var:bg_alt', { radius: 12 }),
      H2(110, 202, 480, '왼쪽 제목'), T(110, 268, 480, 360, ul(['내용을 적습니다', '내용을 적습니다']), { size: 24, lineHeight: 1.6 }),
      H2(690, 202, 480, '오른쪽 제목'), T(690, 268, 480, 360, ul(['내용을 적습니다', '내용을 적습니다']), { size: 24, lineHeight: 1.6 })]],
    'big-numbers': ['큰 숫자 3개', bigNumbers],
    'photo-text': ['사진+글', () => [
      B(0, 0, 640, 720, 'var:bg_alt', { color: 'var:text_muted', size: 26 }, '사진을 넣을 자리'),
      T(700, 140, 520, 170, '제목을 입력하세요', { font: 'var:heading', size: 44, weight: 700, valign: 'bottom', lineHeight: 1.25 }),
      rule(700, 330),
      T(700, 364, 520, 280, '사진을 설명하는 글을 적습니다', { size: 26, lineHeight: 1.7 })]],
    section: ['구역 제목', () => [
      T(100, 130, 600, 200, '01', { font: 'var:heading', size: 160, weight: 700, color: 'var:text_on_dark', valign: 'bottom' }),
      T(100, 350, 1080, 140, '구역 제목', { font: 'var:heading', size: 64, weight: 700, color: 'var:text_on_dark', lineHeight: 1.2 }),
      T(100, 500, 1080, 60, '이 구역에서 다룰 내용을 한 줄로', { size: 28, color: 'var:text_on_dark' })]],
  };
}

// ---------- 문서 테마 칸 ----------
function docSection(ctx, container) {
  const S = ctx.store;
  const th = S.doc.theme, box = h('div', 'pk-doc');
  const head = h('div', 'pk-doc-pack'); head.append(h('span', 'pk-doc-name', th.name || '기본'), ctx.ui.button({ cmd: 'design-open', label: '디자인 팩 고르기' }));
  box.appendChild(head);
  const grid = h('div', 'pk-doc-colors');
  COLOR_LABELS.forEach(([k, label]) => {
    const row = h('label', 'pk-doc-color'); row.appendChild(h('span', null, label));
    const inp = h('input'); inp.type = 'color'; inp.dataset.key = k; inp.value = String(th.colors[k] || '#000000').slice(0, 7).toLowerCase();
    inp.onchange = () => S.commit('테마 색: ' + label, d => { d.theme.colors[k] = inp.value.toUpperCase(); });
    row.appendChild(inp); grid.appendChild(row);
  });
  box.appendChild(grid);
  [['heading', '제목 글꼴'], ['body', '본문 글꼴']].forEach(([k, label]) => {
    const row = h('label', 'pk-doc-font'); row.appendChild(h('span', null, label));
    const sel = h('select'); sel.dataset.key = k;
    [...new Set([...ctx.fonts, th.fonts[k]].filter(Boolean))].forEach(n => { const o = h('option', null, n); o.value = n; sel.appendChild(o); });
    sel.value = th.fonts[k];
    sel.onchange = () => S.commit(label + ' 바꾸기', d => { d.theme.fonts[k] = sel.value; });
    row.appendChild(sel); box.appendChild(row);
  });
  container.appendChild(box);
}

export function install(ctx) {
  const S = ctx.store, M = ctx.model, pk = { DATA: null, FONTS: null, ready: null };
  ctx.fonts = ctx.fonts || ['Pretendard'];
  pk.ready = loadData(ctx, pk);
  ctx.saveCSS = ctx.saveCSS || [];
  ctx.saveCSS.push(doc => fontCSS(pk, doc));
  ctx.addCommand('design-open', () => openPicker(ctx, pk), { title: '디자인 팩 고르기' });
  const LAYOUTS = makeLayouts(M);
  function insertLayout(key) {
    const [label, build] = LAYOUTS[key];
    const slide = M.newSlide(build());
    if (key === 'section') slide.bg = 'var:accent';
    const at = S.cur + 1;
    S.commit('새 장: ' + label, d => { d.slides.splice(at, 0, slide); });
    S.setCur(at);
  }
  Object.entries(LAYOUTS).forEach(([key, [label]]) => ctx.addCommand('layout-' + key, () => insertLayout(key), { title: `「${label}」 꼴의 새 장을 지금 장 뒤에 넣기` }));
  ctx.propSections.doc = container => docSection(ctx, container);
  // ---------- 띠(리본) 단추 ----------
  ctx.ui.addButtons('design', '디자인', [{ cmd: 'design-open', label: '디자인 팩' }]);
  ctx.ui.addButtons('design', '새 장 꼴', Object.entries(LAYOUTS).map(([key, [label]]) => ({ cmd: 'layout-' + key, label })));
}
