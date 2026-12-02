// 문서 모델: 새 문서·장·객체 만들기, 찾기, 복제
export const SIZE = { w: 1280, h: 720 };

export const DEFAULT_THEME = {
  packId: '', name: '기본',
  colors: { bg: '#FFFFFF', bg_alt: '#F3F4F6', text: '#1F2328', text_muted: '#5B6470', accent: '#2457D6', accent2: '#E8743B', line: '#D5D9E0', text_on_dark: '#FFFFFF' },
  fonts: { heading: 'Pretendard', body: 'Pretendard' },
};

export function uid(p = 'o') { return p + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 7); }
export function clone(v) { return JSON.parse(JSON.stringify(v)); }

export function newSlide(objects = []) { return { id: uid('s'), bg: 'var:bg', objects, notes: '' }; }

export function newDoc(title = '새 발표') {
  const s = newSlide([
    newObj('text', { x: 120, y: 250, w: 1040, h: 110, text: '제목을 입력하세요', style: { font: 'var:heading', size: 64, weight: 700, color: 'var:text' } }),
    newObj('text', { x: 120, y: 380, w: 1040, h: 60, text: '부제목', style: { size: 30, color: 'var:text_muted' } }),
  ]);
  return { version: 1, title, size: { ...SIZE }, theme: clone(DEFAULT_THEME), slides: [s], assets: {} };
}

const BASE = {
  text: { w: 480, h: 80, text: '글을 입력하세요', style: { size: 28, color: 'var:text', font: 'var:body' } },
  shape: { w: 240, h: 160, shape: 'rect', text: '', style: { fill: 'var:accent', color: 'var:text_on_dark', size: 24, radius: 0 } },
  image: { w: 480, h: 320, src: '', fit: 'cover', style: {} },
  table: { w: 720, h: 240, style: { size: 20, stroke: 'var:line', strokeWidth: 1, headerFill: 'var:accent', headerColor: 'var:text_on_dark' } },
  group: { children: [] },
  html: { w: 640, h: 360, html: '' },
};

// type 에 맞는 기본값 위에 over 를 덮는다. style 은 합친다
export function newObj(type, over = {}) {
  const b = clone(BASE[type] || {});
  const o = { id: uid(), type, x: 100, y: 100, w: 200, h: 100, rot: 0, ...b, ...over };
  o.style = { ...(b.style || {}), ...(over.style || {}) };
  if (type === 'table' && !o.table) o.table = newTable(3, 3);
  return o;
}

export function newTable(rows, cols) {
  return {
    rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => ({ text: r === 0 ? '제목 ' + (c + 1) : '' }))),
    colW: Array(cols).fill(1), rowH: [],
  };
}

// 현재 장의 맨 위 객체 중 id 로 찾기
export function find(slide, id) { return (slide?.objects || []).find(o => o.id === id) || null; }

// 객체 복제(새 id, 그룹 안까지)
export function cloneObj(o) {
  const c = clone(o);
  (function re(x) { x.id = uid(); (x.children || []).forEach(re); })(c);
  return c;
}

// 문서 꼴 검사·보정(열기 때). 모자란 칸을 채운다
export function normalize(doc) {
  if (!doc || !Array.isArray(doc.slides)) throw new Error('편집기 문서가 아닙니다');
  doc.version = doc.version || 1;
  doc.size = doc.size || { ...SIZE };
  doc.theme = doc.theme || clone(DEFAULT_THEME);
  doc.theme.colors = { ...DEFAULT_THEME.colors, ...(doc.theme.colors || {}) };
  doc.theme.fonts = { ...DEFAULT_THEME.fonts, ...(doc.theme.fonts || {}) };
  doc.assets = doc.assets || {};
  if (!doc.slides.length) doc.slides.push(newSlide());
  doc.slides.forEach(s => { s.id = s.id || uid('s'); s.objects = s.objects || []; s.objects.forEach(o => { o.id = o.id || uid(); o.style = o.style || {}; }); });
  return doc;
}
