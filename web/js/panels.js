// panels 모듈: 삽입(글상자·도형), 글 고치기, 홈 탭 글자·단락, 오른쪽 속성 칸, 색 고르기
// 명령: insert-text insert-rect insert-round insert-ellipse insert-line, fmt-bold fmt-italic fmt-underline fmt-size-up fmt-size-down
//       fmt-align fmt-valign fmt-list fmt-color fmt-hilite. 계약: docs/모듈-계약.md
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 60, 66, 72, 80, 88, 96];
const LINES = [1, 1.15, 1.4, 1.5, 2, 2.5, 3];
const THEME_KEYS = [['text', '글자'], ['bg', '바탕'], ['bg_alt', '바탕 2'], ['accent', '강조'], ['accent2', '강조 2'], ['text_muted', '흐린 글'], ['line', '선'], ['text_on_dark', '밝은 글']];
const FONTS = ['Pretendard', 'Noto Sans KR', 'Noto Serif KR', '나눔고딕', '맑은 고딕', 'Apple SD Gothic Neo', 'Arial', 'Georgia'];
const RECENT_KEY = 'he-recent-colors';
const ICON = {
  left: 'M3 5h14M3 9h9M3 13h14M3 17h9', center: 'M3 5h14M6 9h8M3 13h14M6 17h8', right: 'M3 5h14M8 9h9M3 13h14M8 17h9', justify: 'M3 5h14M3 9h14M3 13h14M3 17h14',
  top: 'M2 3h16M6 6h8v6H6z', middle: 'M2 3h16M2 17h16M6 7h8v6H6z', bottom: 'M2 17h16M6 8h8v6H6z',
};

const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svgIcon = d => `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = v => Math.round(v * 10) / 10;
const isField = el => !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);

// ---- 색 도우미 ----
function themeHex(ctx, v) { return typeof v === 'string' && v.startsWith('var:') ? (ctx.store.doc.theme.colors[v.slice(4)] || '') : (v || ''); }
function toHex(c) {
  c = String(c || '').trim();
  let m = c.match(/^#([0-9a-f]{3})$/i); if (m) return '#' + [...m[1]].map(x => x + x).join('');
  m = c.match(/^#([0-9a-f]{6})/i); if (m) return '#' + m[1];
  m = c.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  return m ? '#' + [1, 2, 3].map(i => (+m[i]).toString(16).padStart(2, '0')).join('') : '#000000';
}
function colorName(v) { const t = THEME_KEYS.find(k => 'var:' + k[0] === v); return t ? t[1] : String(v).toUpperCase(); }
function loadRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } }
function pushRecent(c) {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return;
  const l = loadRecent().filter(x => x.toLowerCase() !== c.toLowerCase()); l.unshift(c);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(l.slice(0, 8))); } catch (e) { /* 저장 못 해도 계속 */ }
}

// ---- 떠 있는 작은 창(색 고르기·크기 목록) ----
let pop = null;
function closePop() {
  if (!pop) return;
  pop.el.remove(); document.removeEventListener('mousedown', pop.away, true); document.removeEventListener('keydown', pop.esc, true); pop = null;
}
function openPop(anchor, el) {
  closePop(); el.classList.add('pn-pop'); document.body.appendChild(el);
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(4, Math.min(innerWidth - w - 4, r.left)) + 'px';
  el.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(4, r.top - h - 4) : r.bottom + 4) + 'px';
  const away = e => { if (!el.contains(e.target) && !anchor.contains(e.target)) closePop(); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
  document.addEventListener('mousedown', away, true); document.addEventListener('keydown', esc, true);
  pop = { el, away, esc };
}

// 색 고르기 칸. opt: {current, none(없음 단추 글), onPick(값)}. 값: 'var:accent' | '#rrggbb' | ''(없음)
function pickColor(ctx, anchor, opt) {
  const colors = ctx.store.doc.theme.colors, box = $('div', 'pn-colors');
  const done = v => { if (v && !v.startsWith('var:')) pushRecent(v); closePop(); opt.onPick(v); };
  const sw = (v, color, title) => {
    const b = $('button', 'pn-sw' + (opt.current === v ? ' on' : '')); b.dataset.v = v; b.title = title; b.style.background = color;
    b.onclick = () => done(v); return b;
  };
  box.appendChild($('div', 'pn-sub', '테마 색 (디자인을 바꾸면 따라 바뀜)'));
  const g = $('div', 'pn-grid'); THEME_KEYS.forEach(([k, name]) => g.appendChild(sw('var:' + k, colors[k], name))); box.appendChild(g);
  const rec = loadRecent();
  if (rec.length) { box.appendChild($('div', 'pn-sub', '최근 색')); const r = $('div', 'pn-grid'); rec.forEach(c => r.appendChild(sw(c, c, c))); box.appendChild(r); }
  const foot = $('div', 'pn-foot'), lab = $('label', 'pn-native', '직접 고르기 '), nat = $('input');
  nat.type = 'color'; nat.value = toHex(themeHex(ctx, opt.current)); nat.addEventListener('change', () => done(nat.value));
  lab.appendChild(nat); foot.appendChild(lab);
  if (opt.none != null) { const n = $('button', 'pn-none', opt.none); n.onclick = () => done(''); foot.appendChild(n); }
  box.appendChild(foot); openPop(anchor, box);
}

// ---- 글 HTML 도우미 ----
// 저장된 글에서 인라인 꾸밈(props)과 태그(tags)를 걷어낸다. 객체 전체에 값을 줄 때 안쪽 따로 꾸밈이 이기지 않게
function stripInline(R, html, props = [], tags = []) {
  const d = $('div'); d.appendChild(R.clean(html));
  d.querySelectorAll('*').forEach(e => { props.forEach(p => e.style.removeProperty(p)); if (!e.getAttribute('style')) e.removeAttribute('style'); });
  if (tags.length) d.querySelectorAll(tags.join()).forEach(e => e.replaceWith(...e.childNodes));
  return d.innerHTML;
}
function linesOf(d) {
  const lines = []; let cur = [];
  const flush = () => { if (cur.length) lines.push(cur); cur = []; };
  const walk = nodes => nodes.forEach(n => {
    const tag = n.nodeType === 1 ? n.tagName : '';
    if (/^(DIV|P|LI)$/.test(tag)) { flush(); lines.push([...n.childNodes]); } else if (/^(UL|OL)$/.test(tag)) { flush(); walk([...n.childNodes]); } else if (tag === 'BR') flush();
    else cur.push(n);
  });
  walk([...d.childNodes]); flush();
  return lines.length ? lines : [[]];
}
// 글 전체를 목록으로 바꾸거나(이미 같은 목록이면) 되돌린다
function toggleList(R, html, tag) {
  const d = $('div'); d.appendChild(R.clean(html));
  const kids = [...d.childNodes], same = kids.length === 1 && kids[0].tagName === tag.toUpperCase();
  const lines = linesOf(d); d.textContent = '';
  if (same) lines.forEach(l => { const b = $('div'); b.append(...l); d.appendChild(b); });
  else { const root = document.createElement(tag); lines.forEach(l => { const li = $('li'); li.append(...l); root.appendChild(li); }); d.appendChild(root); }
  return d.innerHTML;
}

const findObj = (ctx, id) => (ctx.store.slide()?.objects || []).find(o => o.id === id) || null;
const textual = o => !!o && (o.type === 'text' || (o.type === 'shape' && o.shape !== 'line'));

// ---- 글 고치기 ----
function editCore(ctx, P) {
  const S = ctx.store, R = ctx.R, E = { ed: null };
  E.needH = e => { const o = findObj(ctx, e.id); return e.type === 'text' && o ? Math.ceil(e.t.offsetHeight + 2 * (o.style.padding ?? 4) + 1) : 0; };
  E.grow = e => { const n = E.needH(e); if (n > e.host.offsetHeight) e.host.style.height = n + 'px'; };
  E.save = e => {
    const empty = e.t.textContent.trim() === '' && !e.t.querySelector('img');
    const html = empty ? '' : R.cleanHTML(e.t.innerHTML), need = E.needH(e);
    S.commit('글 고치기', d => {
      const o = (d.slides[S.cur]?.objects || []).find(x => x.id === e.id);
      if (o) { o.text = html; if (need > o.h) o.h = need; }
    });
  };
  // 끝내기: 글을 걸러 commit → ctx.editing 비움 → 다시 그림 → 'editing' 알림 (계약 4절)
  E.end = (commit = true) => {
    const e = E.ed; if (!e) return;
    E.ed = null; e.off.forEach(f => f());
    e.t.contentEditable = 'false'; e.host.classList.remove('pn-editing');
    if (commit) E.save(e);
    ctx.editing = null; ctx.view.render(); S.emit('editing', null);
  };
  E.start = (obj, el, opt = {}) => {
    if (E.ed) E.end(true);
    el = el || ctx.view.objEl(obj.id); if (!el) return;
    const t = el.querySelector('.he-text'); if (!t) return;
    S.setSel([obj.id]);
    const e = E.ed = { id: obj.id, type: obj.type, host: t.closest('.he-obj') || el, t, saved: null };
    ctx.editing = obj.id; prepare(t, e.host); editBind(P, E, e);
    t.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(t); if (!opt.all) r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); e.saved = r.cloneRange();
    S.emit('editing', obj.id); P.refresh();
  };
  return E;
}
function prepare(t, host) {
  t.contentEditable = 'true'; t.spellcheck = false;
  Object.assign(t.style, { userSelect: 'text', webkitUserSelect: 'text', pointerEvents: 'auto', cursor: 'text', minHeight: '1.4em', flexShrink: '0' });
  host.classList.add('pn-editing');
  if (!t.firstChild) t.appendChild(document.createElement('br'));
}
// 글 고치는 동안 걸어 두는 사건들. 끝나면 e.off 가 모두 떼어 낸다
function editBind(P, E, e) {
  const { t, host } = e, off = [];
  const on = (el, ev, fn, cap) => { el.addEventListener(ev, fn, cap); off.push(() => el.removeEventListener(ev, fn, cap)); };
  ['mousedown', 'pointerdown', 'click', 'dblclick'].forEach(ev => on(t, ev, x => x.stopPropagation()));
  on(t, 'keydown', x => { if (x.key === 'Escape') { x.preventDefault(); E.end(true); } else if (x.key === 'Tab') x.preventDefault(); });
  on(t, 'input', () => E.grow(e));
  on(t, 'paste', x => { x.preventDefault(); document.execCommand('insertText', false, (x.clipboardData || window.clipboardData).getData('text/plain')); });
  on(t, 'drop', x => x.preventDefault());
  on(document, 'mousedown', x => {
    if (host.contains(x.target) || (x.target.closest && x.target.closest('#ribbon, #tabs, #props, .pn-pop, .modal-back'))) return;
    E.end(true);
  }, true);
  on(document, 'selectionchange', () => {
    const s = getSelection(); if (!s.rangeCount) return;
    const r = s.getRangeAt(0);
    if (t.contains(r.commonAncestorContainer)) { e.saved = r.cloneRange(); P.refresh(); }
  });
  e.off = off;
}
function makeEditor(ctx, P) {
  const S = ctx.store, E = editCore(ctx, P);
  P.edit = () => E.ed; P.endEdit = E.end; P.startEdit = E.start; P.grow = () => E.ed && E.grow(E.ed);
  P.restoreSel = () => {
    const e = E.ed; if (!e) return false;
    const live = getSelection(), inT = live.rangeCount && e.t.contains(live.getRangeAt(0).commonAncestorContainer);
    if (inT && document.activeElement === e.t) { e.saved = live.getRangeAt(0).cloneRange(); return true; }  // 글 안에 선택이 살아 있으면 그대로 쓴다
    e.t.focus({ preventScroll: true });
    if (e.saved) { const s = getSelection(); s.removeAllRanges(); s.addRange(e.saved); }
    return true;
  };
  ctx.editors.text = (obj, el) => E.start(obj, el);
  ctx.editors.shape = (obj, el) => { if (obj.shape !== 'line') E.start(obj, el); };
  S.on('sel', () => { if (E.ed && !S.sel.includes(E.ed.id)) E.end(true); });
  S.on('cur', () => { if (E.ed) E.end(false); });
  S.on('doc', a => {
    const e = E.ed; if (!e) return;
    if (a && (a.loaded || a.history)) { E.end(false); return; }
    const o = findObj(ctx, e.id); if (o) { ctx.R.styleObj(e.host, o); E.grow(e); }
  });
}

// ---- 글자·단락 꾸미기 (고치는 중이면 고른 글자에, 아니면 고른 객체 전체에) ----
const KIND = {
  bold: { cmd: 'bold', label: '굵게', get: o => (o.style.weight || 400) >= 600, set: (o, on) => { o.style.weight = on ? 700 : 400; }, props: ['font-weight'], tags: ['B', 'STRONG'] },
  italic: { cmd: 'italic', label: '기울임', get: o => !!o.style.italic, set: (o, on) => { o.style.italic = on; }, props: ['font-style'], tags: ['I', 'EM'] },
  underline: { cmd: 'underline', label: '밑줄', get: o => !!o.style.underline, set: (o, on) => { o.style.underline = on; }, props: ['text-decoration', 'text-decoration-line'], tags: ['U'] },
};
const uni = (list, fn) => { const v = list.map(fn); return v.every(x => x === v[0]) ? v[0] : null; };
function objState(ts) {
  const o = ts[0]; if (!o) return {};
  const shape = o.type === 'shape';
  return {
    bold: ts.every(KIND.bold.get), italic: ts.every(KIND.italic.get), underline: ts.every(KIND.underline.get),
    size: uni(ts, x => x.style.size || 24), font: uni(ts, x => x.style.font || 'var:body'), color: uni(ts, x => x.style.color || (shape ? 'var:text_on_dark' : 'var:text')),
    align: uni(ts, x => x.style.align || (shape ? 'center' : 'left')), valign: uni(ts, x => x.style.valign || (shape ? 'middle' : 'top')), line: uni(ts, x => x.style.lineHeight || 1.4),
  };
}
// 고치는 중에는 커서(고른 글자) 자리의 실제 모양을 읽는다
function editState(e, base) {
  const n = e.saved ? e.saved.startContainer : e.t, el = n.nodeType === 3 ? n.parentElement : n;
  if (!el || !e.t.contains(el)) return base;
  const cs = getComputedStyle(el);
  let under = false;
  for (let x = el; x && x !== e.host.parentElement; x = x.parentElement) if (getComputedStyle(x).textDecorationLine.includes('underline')) under = true;
  return { ...base, bold: +cs.fontWeight >= 600, italic: cs.fontStyle === 'italic', underline: under, size: Math.round(parseFloat(cs.fontSize)), font: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim() };
}
function fmtBase(ctx, P) {
  const S = ctx.store, R = ctx.R, f = {};
  f.targets = () => S.sel.map(id => findObj(ctx, id)).filter(textual);
  f.can = () => !!(P.edit() || f.targets().length);
  // 고른 객체 전체에 적용. strip: 안쪽 따로 꾸밈을 걷을 속성·태그
  f.setObj = (label, fn, strip) => S.commit(label, d => (d.slides[S.cur]?.objects || []).forEach(o => {
    if (!S.sel.includes(o.id) || !textual(o)) return;
    fn(o); if (strip) o.text = stripInline(R, o.text || '', strip.props, strip.tags);
  }));
  // 고치는 중인 글에서 고른 부분에 적용(document.execCommand)
  f.inline = (cmd, val, css = true) => {
    if (!P.restoreSel()) return false;
    document.execCommand('styleWithCSS', false, css);
    return document.execCommand(cmd, false, val);
  };
  f.toggle = kind => {
    const k = KIND[kind], ts = f.targets();
    if (P.edit()) { f.inline(k.cmd, null, false); return; }
    if (!ts.length) return;
    const on = !ts.every(k.get);
    f.setObj(k.label, o => k.set(o, on), { props: k.props, tags: k.tags });
  };
  f.state = () => { const e = P.edit(), base = objState(e ? [findObj(ctx, e.id)].filter(Boolean) : f.targets()); return e ? editState(e, base) : base; };
  return f;
}
// 글꼴·크기
function fmtText(ctx, P, f) {
  const R = ctx.R;
  f.setSize = n => {
    n = clamp(Math.round(+n) || 0, 1, 400); if (!n) return;
    if (!P.edit()) { f.setObj('글자 크기', o => { o.style.size = n; }, { props: ['font-size'] }); return; }
    if (!f.inline('fontSize', '7')) return;
    P.edit().t.querySelectorAll('span, font').forEach(e => { if (e.style.fontSize === 'xxx-large' || e.getAttribute('size') === '7') { e.style.fontSize = n + 'px'; e.removeAttribute('size'); } });
    P.grow();
  };
  f.stepSize = dir => {
    const cur = f.state().size || 24;
    const next = dir > 0 ? SIZES.find(s => s > cur) : [...SIZES].reverse().find(s => s < cur);
    f.setSize(next || cur + 2 * dir);
  };
  f.setFont = v => {
    if (!P.edit()) { f.setObj('글꼴', o => { o.style.font = v; }, { props: ['font-family'] }); return; }
    if (!f.inline('fontName', 'hemark')) return;
    P.edit().t.querySelectorAll('[style*="hemark"], font[face="hemark"]').forEach(e => { e.removeAttribute('face'); e.style.fontFamily = R.font(v); });
    P.grow();
  };
}
// 색·형광·정렬·줄 간격·목록
function fmtPara(ctx, P, f) {
  const R = ctx.R, hex = v => toHex(themeHex(ctx, v));
  f.setColor = v => {
    if (!v) return;
    if (P.edit()) f.inline('foreColor', hex(v)); else f.setObj('글자색', o => { o.style.color = v; }, { props: ['color'] });
  };
  f.setHilite = v => {
    if (P.edit()) { f.inline('hiliteColor', v ? hex(v) : 'transparent'); return; }
    f.setObj('형광', o => {
      o.text = stripInline(R, o.text || '', ['background-color']);
      if (v) o.text = `<span style="background-color:${hex(v)}">${o.text}</span>`;
    });
  };
  f.setAlign = v => f.setObj('가로 맞춤', o => { o.style.align = v; });
  f.setValign = v => f.setObj('세로 맞춤', o => { o.style.valign = v; });
  f.setLine = v => f.setObj('줄 간격', o => { o.style.lineHeight = +v; });
  f.list = tag => {
    if (P.edit()) { f.inline(tag === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', null, false); return; }
    f.setObj(tag === 'ul' ? '글머리 기호' : '번호 목록', o => { o.text = toggleList(R, o.text || '', tag); });
  };
}
function makeFmt(ctx, P) { const f = fmtBase(ctx, P); fmtText(ctx, P, f); fmtPara(ctx, P, f); P.fmt = f; }

// ---- 삽입 ----
function makeInsert(ctx, P) {
  const S = ctx.store, M = ctx.model;
  const SPEC = {
    'insert-text': ['글상자', () => M.newObj('text', {})],
    'insert-rect': ['사각형', () => M.newObj('shape', { shape: 'rect' })],
    'insert-round': ['둥근 사각형', () => M.newObj('shape', { shape: 'rect', style: { radius: 28 } })],
    'insert-ellipse': ['원', () => M.newObj('shape', { shape: 'ellipse', w: 200, h: 200 })],
    'insert-line': ['선', () => { const o = M.newObj('shape', { shape: 'line', w: 320, h: 0, style: { stroke: 'var:text', strokeWidth: 4 } }); delete o.style.fill; return o; }],
  };
  function insert(cmd) {
    const o = SPEC[cmd][1](), sz = S.doc.size || { w: 1280, h: 720 };
    o.x = Math.round((sz.w - o.w) / 2); o.y = Math.round((sz.h - o.h) / 2);
    P.endEdit(true);
    S.commit(SPEC[cmd][0] + ' 넣기', d => d.slides[S.cur].objects.push(o));
    S.setSel([o.id]);
    if (cmd === 'insert-text') P.startEdit(o, ctx.view.objEl(o.id), { all: true });
  }
  Object.keys(SPEC).forEach(cmd => ctx.addCommand(cmd, () => insert(cmd), { title: SPEC[cmd][0] + ' 넣기' }));
  ctx.ui.addButtons('insert', '글', [{ cmd: 'insert-text', label: '글상자' }]);
  ctx.ui.addButtons('insert', '도형', [{ cmd: 'insert-rect', label: '사각형' }, { cmd: 'insert-round', label: '둥근 사각형' }, { cmd: 'insert-ellipse', label: '원' }, { cmd: 'insert-line', label: '선' }]);
}

// ---- 글꼴·크기·줄 간격 입력칸 (띠와 속성 칸이 함께 씀). reg: 값을 다시 맞추는 함수 등록 ----
function fontList(ctx) {
  const base = [['var:heading', '제목 글꼴 (테마)'], ['var:body', '본문 글꼴 (테마)']];
  const src = Array.isArray(ctx.fonts) && ctx.fonts.length ? ctx.fonts.map(x => (typeof x === 'string' ? [x, x] : [x.name || x.family || x.value, x.label || x.name || x.family || x.value])) : FONTS.map(x => [x, x]);
  return base.concat(src.filter(x => x[0]));
}
function setSelect(sel, v, label) {
  v = String(v == null ? '' : v);
  let opt = [...sel.options].find(o => o.value === v);
  if (!opt && v) { opt = $('option', null, label || v); opt.value = v; opt.dataset.tmp = '1'; sel.appendChild(opt); }
  sel.value = v;
}
function fontSelect(ctx, P, reg) {
  const s = $('select', 'pn-font'); s.title = '글꼴';
  const fill = () => { const cur = s.value; s.textContent = ''; fontList(ctx).forEach(([v, l]) => { const o = $('option', null, l); o.value = v; s.appendChild(o); }); if (cur) setSelect(s, cur); };
  fill(); s.addEventListener('mousedown', fill);
  s.addEventListener('change', () => P.fmt.setFont(s.value));
  reg(() => { const v = P.fmt.state().font; if (v != null) setSelect(s, v); else s.value = ''; });
  return s;
}
function sizeBox(P, reg) {
  const w = $('span', 'pn-sizebox'), i = $('input', 'pn-size'), b = $('button', null, '▾');
  i.type = 'text'; i.inputMode = 'numeric'; i.title = '글자 크기'; b.title = '크기 목록';
  i.addEventListener('change', () => { P.fmt.setSize(i.value); P.refresh(); });
  i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); i.dispatchEvent(new Event('change')); } });
  b.onclick = () => {
    const list = $('div', 'pn-sizes');
    SIZES.forEach(n => { const x = $('button', null, String(n)); x.onclick = () => { closePop(); P.fmt.setSize(n); }; list.appendChild(x); });
    openPop(b, list);
  };
  w.append(i, b);
  reg(() => { if (document.activeElement === i) return; const v = P.fmt.state().size; i.value = v == null ? '' : v; });
  return w;
}
function lineSelect(P, reg) {
  const s = $('select', 'pn-line'); s.title = '줄 간격';
  LINES.forEach(n => { const o = $('option', null, n.toFixed(2).replace(/0$/, '')); o.value = String(n); s.appendChild(o); });
  s.addEventListener('change', () => P.fmt.setLine(s.value));
  reg(() => { const v = P.fmt.state().line; if (v != null) setSelect(s, v); else s.value = ''; });
  return s;
}

// ---- 홈 탭 띠 ----
function ribbonCmds(ctx, P) {
  const F = P.fmt;
  const cmd = (name, run, opt) => ctx.addCommand(name, run, { when: F.can, ...opt });
  const live = fn => a => { if (!(a instanceof Event) || !isField(document.activeElement) || P.edit()) return fn(a); };  // 입력칸에 글을 치는 중의 단축키만 무시(단추·명령 실행은 통과)
  cmd('fmt-bold', live(() => F.toggle('bold')), { key: 'mod+b', inInput: true, title: '굵게 (⌘B)' });
  cmd('fmt-italic', live(() => F.toggle('italic')), { key: 'mod+i', inInput: true, title: '기울임 (⌘I)' });
  cmd('fmt-underline', live(() => F.toggle('underline')), { key: 'mod+u', inInput: true, title: '밑줄 (⌘U)' });
  cmd('fmt-size-up', () => F.stepSize(1), { title: '글자 크게' });
  cmd('fmt-size-down', () => F.stepSize(-1), { title: '글자 작게' });
  cmd('fmt-align', v => F.setAlign(v), { title: '가로 맞춤' });
  cmd('fmt-valign', v => F.setValign(v), { title: '세로 맞춤' });
  cmd('fmt-list', v => F.list(v), { title: '목록' });
  const anchor = n => document.querySelector(`#ribbon [data-cmd="${n}"]`);
  cmd('fmt-color', () => pickColor(ctx, anchor('fmt-color'), { current: F.state().color, onPick: v => F.setColor(v) }), { title: '글자색' });
  cmd('fmt-hilite', () => pickColor(ctx, anchor('fmt-hilite'), { onPick: v => F.setHilite(v), none: '형광 없음' }), { title: '형광(배경색)' });
}
function makeRibbon(ctx, P) {
  const S = ctx.store, ui = ctx.ui, F = P.fmt, syncs = [];
  const reg = fn => syncs.push(fn);
  ribbonCmds(ctx, P);
  const btn = (c, label, title, arg, html) => {
    const b = ui.button({ cmd: c, label, title }); if (arg) b.dataset.arg = arg; if (html) b.innerHTML = html; return b;
  };
  const icon = (c, arg, title) => { const b = btn(c, '', title, arg, svgIcon(ICON[arg])); b.classList.add('pn-ico'); return b; };
  ui.group('home', '글꼴').append(fontSelect(ctx, P, reg), sizeBox(P, reg), btn('fmt-size-up', '가↑', '글자 크게'), btn('fmt-size-down', '가↓', '글자 작게'));
  const bi = btn('fmt-bold', 'B', '굵게 (⌘B)'), it = btn('fmt-italic', 'I', '기울임 (⌘I)'), un = btn('fmt-underline', 'U', '밑줄 (⌘U)');
  bi.classList.add('pn-ico', 'pn-b'); it.classList.add('pn-ico', 'pn-i'); un.classList.add('pn-ico', 'pn-u');
  const col = btn('fmt-color', '', '글자색', null, '<span class="pn-glyph">가</span><i class="pn-bar"></i>');
  const hi = btn('fmt-hilite', '', '형광(배경색)', null, '<span class="pn-glyph pn-hl">가</span><i class="pn-bar pn-barhl"></i>');
  col.classList.add('pn-colbtn'); hi.classList.add('pn-colbtn');
  ui.group('home', '글자').append(bi, it, un, col, hi);
  const g3 = ui.group('home', '단락');
  g3.append(icon('fmt-align', 'left', '왼쪽 맞춤'), icon('fmt-align', 'center', '가운데 맞춤'), icon('fmt-align', 'right', '오른쪽 맞춤'), icon('fmt-align', 'justify', '양쪽 맞춤'));
  g3.append(icon('fmt-valign', 'top', '위쪽 맞춤'), icon('fmt-valign', 'middle', '세로 가운데'), icon('fmt-valign', 'bottom', '아래쪽 맞춤'));
  g3.append(lineSelect(P, reg), btn('fmt-list', '• 목록', '글머리 기호', 'ul'), btn('fmt-list', '1. 번호', '번호 목록', 'ol'));
  P.ribbonSync = () => ribbonSync(ctx, F, syncs);
  ['sel', 'doc', 'cur', 'editing'].forEach(ev => S.on(ev, () => P.ribbonSync()));
  P.ribbonSync();
}
// 단추 눌림 표시와 입력칸 값을 지금 상태에 맞춘다
function ribbonSync(ctx, F, syncs) {
  const st = F.state();
  const press = (sel, on) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', on ? 'true' : 'false'));
  press('[data-cmd="fmt-bold"]', st.bold); press('[data-cmd="fmt-italic"]', st.italic); press('[data-cmd="fmt-underline"]', st.underline);
  ['left', 'center', 'right', 'justify'].forEach(a => press(`[data-cmd="fmt-align"][data-arg="${a}"]`, st.align === a));
  ['top', 'middle', 'bottom'].forEach(a => press(`[data-cmd="fmt-valign"][data-arg="${a}"]`, st.valign === a));
  const c = ctx.R.col(st.color && st.color.startsWith('var:') ? themeHex(ctx, st.color) : st.color);
  document.querySelectorAll('.pn-bar:not(.pn-barhl)').forEach(b => { b.style.background = c || '#000'; });
  syncs.forEach(fn => fn());
}

// ---- 오른쪽 속성 칸 ----
const TYPE_NAME = { text: '글상자', shape: '도형', image: '그림', table: '표', group: '그룹', html: 'HTML 묶음' };
// K: 칸을 그리는 데 쓰는 도구 묶음(고른 객체, 값 칸 등록, 일괄 변경)
function propKit(ctx, P) {
  const S = ctx.store, K = { ctx, P, S, root: document.getElementById('props'), fields: [], lock: false };
  K.objs = () => S.sel.map(id => findObj(ctx, id)).filter(Boolean);
  K.uniform = (list, get) => { const v = list.map(o => get(o) ?? ''); return v.length && v.every(x => x === v[0]) ? v[0] : null; };
  K.reg = fn => K.fields.push(fn);
  K.setObjs = (label, fn) => S.commit(label, d => (d.slides[S.cur]?.objects || []).forEach(o => { if (S.sel.includes(o.id)) fn(o); }));
  K.setStyle = (label, fn) => K.setObjs(label, o => fn(o.style, o));
  K.row = (parent, label, ctrl) => { const r = $('div', 'pn-row'); r.append($('span', 'pn-lab', label), ctrl); parent.appendChild(r); return r; };
  K.section = title => { const s = $('section', 'pn-sec'); if (title) s.appendChild($('h4', null, title)); K.root.appendChild(s); return s; };
  return K;
}
// 숫자 칸: get(o) 값을 보이고, 바꾸면 set(값). 입력 중인 칸은 다시 쓰지 않는다
function numField(K, parent, label, key, get, set, opt = {}) {
  const i = $('input', 'pn-num'); i.type = 'number'; i.step = opt.step || 1; i.dataset.f = key;
  if (opt.min != null) i.min = opt.min; if (opt.max != null) i.max = opt.max;
  const sync = force => { if (!force && document.activeElement === i) return; const v = K.uniform(K.objs(), get); i.value = v == null ? '' : round1(+v); i.placeholder = v == null ? '여러 값' : ''; };
  i.addEventListener('change', () => { if (i.value !== '' && !isNaN(+i.value)) { set(+i.value); sync(true); } });
  K.reg(sync); sync(true); K.row(parent, label, i); return i;
}
function colorField(K, parent, label, key, get, set, none) {
  const b = $('button', 'pn-colorbtn'), sw = $('i', 'pn-swatch'), tx = $('span'); b.dataset.f = key; b.append(sw, tx);
  const sync = () => {
    const v = K.uniform(K.objs(), get);
    sw.style.background = v ? themeHex(K.ctx, v) : ''; sw.classList.toggle('none', !v);
    tx.textContent = v == null ? '여러 값' : v ? colorName(v) : (none || '없음');
  };
  b.onclick = () => pickColor(K.ctx, b, { current: K.uniform(K.objs(), get), none, onPick: v => set(v) });
  K.reg(sync); sync(); K.row(parent, label, b); return b;
}
function checkField(K, parent, label, key, get, set) {
  const c = $('input'); c.type = 'checkbox'; c.dataset.f = key;
  c.addEventListener('change', () => set(c.checked));
  const sync = () => { const l = K.objs(); c.checked = l.length > 0 && l.every(get); };
  K.reg(sync); sync(); K.row(parent, label, c); return c;
}
function commonSection(K) {
  const s = K.section('위치와 크기'), g = $('div', 'pn-grid2'); s.appendChild(g);
  const num = (label, key, get, set, opt) => numField(K, g, label, key, get, set, opt), setO = K.setObjs;
  num('X', 'x', o => o.x, v => setO('위치', o => { o.x = v; }));
  num('Y', 'y', o => o.y, v => setO('위치', o => { o.y = v; }));
  num('너비', 'w', o => o.w, v => setO('크기', o => { const r = o.w ? o.h / o.w : 1; o.w = Math.max(1, v); if (K.lock) o.h = round1(o.w * r); }), { min: 1 });
  num('높이', 'h', o => o.h, v => setO('크기', o => { const r = o.h ? o.w / o.h : 1; o.h = Math.max(o.shape === 'line' ? 0 : 1, v); if (K.lock) o.w = Math.max(1, round1(o.h * r)); }), { min: 0 });
  num('회전', 'rot', o => o.rot || 0, v => setO('회전', o => { o.rot = ((v % 360) + 360) % 360; }));
  num('투명도 %', 'opacity', o => (o.opacity == null ? 100 : Math.round(o.opacity * 100)), v => setO('투명도', o => { const p = clamp(v, 0, 100); if (p >= 100) delete o.opacity; else o.opacity = p / 100; }), { min: 0, max: 100 });
  const lk = $('label', 'pn-lock'), c = $('input'); c.type = 'checkbox'; c.checked = K.lock; c.dataset.f = 'lock';
  c.addEventListener('change', () => { K.lock = c.checked; });
  lk.append(c, ' 비율 고정'); s.appendChild(lk);
}
function lineSection(K) {
  const s = K.section('선'), st = K.setStyle;
  colorField(K, s, '선 색', 'stroke', o => o.style.stroke, v => st('선 색', y => { if (v) y.stroke = v; else delete y.stroke; }), '선 없음');
  numField(K, s, '두께', 'strokeWidth', o => o.style.strokeWidth ?? 3, v => st('선 두께', y => { y.strokeWidth = Math.max(0, v); }), { min: 0, max: 60 });
  checkField(K, s, '점선', 'dash', o => !!o.style.dash, v => st('점선', y => { y.dash = v; }));
}
function shapeSection(K, os) {
  const s = K.section('채우기와 테두리'), st = K.setStyle;
  colorField(K, s, '채우기색', 'fill', o => o.style.fill, v => st('채우기색', y => { if (v) y.fill = v; else delete y.fill; }), '채우기 없음');
  colorField(K, s, '테두리색', 'stroke', o => o.style.stroke, v => st('테두리색', y => { if (v) { y.stroke = v; if (!y.strokeWidth) y.strokeWidth = 2; } else delete y.stroke; }), '테두리 없음');
  numField(K, s, '두께', 'strokeWidth', o => o.style.strokeWidth || 0, v => st('테두리 두께', y => { y.strokeWidth = Math.max(0, v); if (v > 0 && !y.stroke) y.stroke = 'var:text'; }), { min: 0, max: 60 });
  checkField(K, s, '점선', 'dash', o => !!o.style.dash, v => st('점선', y => { y.dash = v; }));
  if (os.some(o => o.shape !== 'ellipse')) numField(K, s, '모서리 둥글기', 'radius', o => o.style.radius || 0, v => st('모서리', y => { y.radius = Math.max(0, v); }), { min: 0, max: 600 });
  numField(K, s, '그림자', 'shadow', o => o.style.shadow || 0, v => st('그림자', y => { y.shadow = Math.max(0, v); }), { min: 0, max: 80 });
  numField(K, s, '안쪽 여백', 'padding', o => o.style.padding ?? (o.type === 'shape' ? 12 : 4), v => st('안쪽 여백', y => { y.padding = Math.max(0, v); }), { min: 0, max: 200 });
}
function glyphSection(K) {
  const s = K.section('글자'), { ctx, P } = K, F = P.fmt;
  K.row(s, '글꼴', fontSelect(ctx, P, K.reg)); K.row(s, '크기', sizeBox(P, K.reg));
  colorField(K, s, '글자색', 'color', o => o.style.color || (o.type === 'shape' ? 'var:text_on_dark' : 'var:text'), v => F.setColor(v));
  const mk = (c, label, title, arg, cls, ico) => {
    const b = ctx.ui.button({ cmd: c, label, title }); if (arg) b.dataset.arg = arg; b.className = cls; if (ico) b.innerHTML = svgIcon(ICON[ico]); return b;
  };
  const group = (items) => { const r = $('div', 'pn-btns'); r.append(...items); return r; };
  K.row(s, '꾸밈', group([mk('fmt-bold', 'B', '굵게', null, 'pn-ico pn-b'), mk('fmt-italic', 'I', '기울임', null, 'pn-ico pn-i'), mk('fmt-underline', 'U', '밑줄', null, 'pn-ico pn-u')]));
  K.row(s, '가로 맞춤', group(['left', 'center', 'right', 'justify'].map(a => mk('fmt-align', '', a, a, 'pn-ico', a))));
  K.row(s, '세로 맞춤', group(['top', 'middle', 'bottom'].map(a => mk('fmt-valign', '', a, a, 'pn-ico', a))));
  K.row(s, '줄 간격', lineSelect(P, K.reg));
}
// 종류별 칸: 글상자·도형은 이 모듈이, 그 밖은 ctx.propSections[종류] 가 그린다
function kindSections(K, os) {
  const ts = os.filter(textual), lines = os.filter(o => o.type === 'shape' && o.shape === 'line'), seen = new Set();
  if (ts.length) { shapeSection(K, ts); glyphSection(K); }
  if (lines.length) lineSection(K);
  os.forEach(o => {
    const fn = K.ctx.propSections[o.type];
    if (o.type === 'text' || o.type === 'shape' || seen.has(o.type) || !fn) return;
    seen.add(o.type);
    try { fn(K.section(TYPE_NAME[o.type] || o.type), os.filter(x => x.type === o.type)); } catch (e) { console.error('[속성 칸]', o.type, e); }
  });
}
function emptyPanel(K) {
  const { ctx, S } = K; let any = false;
  for (const [k, arg] of [['slide', () => [S.slide()]], ['doc', () => [S.doc]]]) {
    const fn = ctx.propSections[k]; if (!fn) continue;
    any = true;
    try { fn(K.section(k === 'slide' ? '장' : '문서'), arg()); } catch (e) { console.error('[속성 칸]', k, e); }
  }
  if (!any) K.root.appendChild($('p', 'muted pn-hint', '고른 것이 없습니다. 장 안의 글상자·도형·그림을 누르면 여기서 모양을 고칠 수 있습니다.'));
}
function buildProps(K) {
  K.fields = []; K.root.textContent = '';
  const os = K.objs();
  if (!os.length) { emptyPanel(K); return; }
  const names = [...new Set(os.map(o => (o.shape === 'line' ? '선' : TYPE_NAME[o.type] || o.type)))].join('·');
  K.root.appendChild($('h3', 'pn-title', os.length > 1 ? `${os.length}개 고름 (${names})` : names));
  commonSection(K); kindSections(K, os);
  K.fields.forEach(fn => fn());  // 처음 그린 칸에도 지금 값을 채운다
}
function makeProps(ctx, P) {
  const K = propKit(ctx, P), S = ctx.store;
  let sig = '';
  const signature = () => S.cur + '|' + S.sel.join() + '|' + K.objs().map(o => o.type + (o.shape || '')).join();
  // 고른 것이 같으면 다시 만들지 않고 값만 맞춘다(입력 중인 칸의 초점을 지키려고)
  function refresh(force) {
    const s = signature(), inside = K.root.contains(document.activeElement);
    if (s !== sig || (force && !inside) || (!S.sel.length && !inside)) { sig = s; buildProps(K); } else K.fields.forEach(fn => fn());
  }
  P.panelSync = () => K.fields.forEach(fn => fn());
  ['sel', 'cur'].forEach(ev => S.on(ev, () => refresh(false)));
  S.on('doc', a => refresh(!!(a && (a.loaded || a.history))));
  S.on('live', () => P.panelSync());
  refresh(true);
}

export function install(ctx) {
  const P = { refresh() { P.ribbonSync(); P.panelSync(); }, ribbonSync() {}, panelSync() {}, grow() {} };
  ctx.pickColor = (anchor, opt) => pickColor(ctx, anchor, opt);
  makeEditor(ctx, P); makeFmt(ctx, P); makeInsert(ctx, P); makeRibbon(ctx, P); makeProps(ctx, P);
  // 띠·속성 칸 단추를 눌러도 글 고치던 자리(커서·고른 글자)가 풀리지 않게 한다
  document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('#ribbon button, #props button, .pn-pop button')) e.preventDefault(); }, true);
}
