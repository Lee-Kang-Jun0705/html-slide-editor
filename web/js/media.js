// media 모듈: 그림(넣기·끌어 놓기·붙여넣기·자르기·속성)과 표(넣기·칸 고르기·글 고치기·병합·행열)
// 다른 모듈(slides)이 그림 처리를 같이 쓰도록 ctx.media 에 processImage·putAsset·pickFiles 를 내놓는다
const MAX_SIDE = 2400;
const MIN_CROP = 12;
const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const r2 = n => Math.round(n * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isEditable = t => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

// ---------- 그림 자료 처리 ----------
function readDataURL(file) {
  return new Promise((ok, bad) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => bad(f.error); f.readAsDataURL(file); });
}
function loadImage(url) {
  return new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => bad(new Error('그림을 열 수 없습니다')); im.src = url; });
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + str.length.toString(36);
}
function hasAlpha(g, w, h) {
  const px = g.getImageData(0, 0, w, h).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] < 255) return true;
  return false;
}
// 파일 → {url, w, h}. 긴 변이 2400 을 넘으면 캔버스로 줄인다(투명이 있는 png 는 png, 나머지는 jpeg 0.9)
async function processImage(file) {
  const raw = await readDataURL(file);
  const im = await loadImage(raw);
  let w = im.naturalWidth || 800, h = im.naturalHeight || 600;
  if (/svg|gif/.test(file.type) || Math.max(w, h) <= MAX_SIDE) return { url: raw, w, h };
  const k = MAX_SIDE / Math.max(w, h);
  w = Math.round(w * k); h = Math.round(h * k);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); g.drawImage(im, 0, 0, w, h);
  const png = file.type !== 'image/jpeg' && hasAlpha(g, w, h);
  return { url: cv.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), w, h };
}
// 같은 그림은 같은 자료 번호를 다시 쓴다
function putAsset(d, url) {
  d.assets = d.assets || {};
  const base = 'img' + hash(url); let id = base, n = 0;
  while (d.assets[id] && d.assets[id] !== url) id = base + '_' + (++n);
  d.assets[id] = url;
  return id;
}
function pickFiles(onFiles, accept = 'image/*', multiple = true) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept; inp.multiple = multiple;
  inp.onchange = () => { if (inp.files.length) onFiles([...inp.files]); };
  inp.click();
}
const isImageFile = f => /^image\//.test(f.type);

export function install(ctx) {
  const S = ctx.store, R = ctx.R, M = ctx.model;
  ctx.media = { processImage, putAsset, pickFiles };
  installImages(ctx, S, R, M);
  installTables(ctx, S, R, M);
}

// ---------- 그림 ----------
function installImages(ctx, S, R, M) {
  const toast = m => ctx.ui.toast(m);
  const slideSize = () => S.doc.size || { w: 1280, h: 720 };
  const findAny = (d, id) => { for (const s of d.slides) { const o = s.objects.find(x => x.id === id); if (o) return o; } return null; };
  const selImage = () => { const s = S.slide(); const o = s && s.objects.find(x => S.sel.includes(x.id) && x.type === 'image'); return o || null; };
  const edit = (objs, label, fn) => {
    const ids = new Set(objs.map(o => o.id));
    S.commit(label, d => d.slides[S.cur].objects.forEach(o => { if (ids.has(o.id)) fn(o, d); }));
  };

  // 장 안에 들어오게 크기 맞춤(작은 그림은 긴 변 200 까지 키움)
  function fitSize(w, h) {
    const { w: W, h: H } = slideSize();
    let k = Math.min(1, W * 0.8 / w, H * 0.8 / h);
    if (Math.max(w, h) * k < 200) k = Math.min(W * 0.8 / w, H * 0.8 / h, 200 / Math.max(w, h));
    return { w: r2(w * k), h: r2(h * k) };
  }
  function placeImage(p, name, at, i) {
    const { w: W, h: H } = slideSize(), sz = fitSize(p.w, p.h);
    const cx = (at ? at.x : W / 2) + i * 24, cy = (at ? at.y : H / 2) + i * 24;
    const o = M.newObj('image', { x: r2(clamp(cx - sz.w / 2, 0, Math.max(0, W - sz.w))), y: r2(clamp(cy - sz.h / 2, 0, Math.max(0, H - sz.h))), w: sz.w, h: sz.h, fit: 'cover', srcW: p.w, srcH: p.h, alt: name.replace(/\.[^.]+$/, '') });
    S.commit('그림 넣기', d => { o.src = 'asset:' + putAsset(d, p.url); d.slides[S.cur].objects.push(o); });
    S.setSel([o.id]);
  }
  async function insertFiles(files, at) {
    const imgs = files.filter(isImageFile);
    for (const [i, f] of imgs.entries()) {
      try { placeImage(await processImage(f), f.name || '그림', at, i); }
      catch (e) { toast('그림을 읽지 못했습니다: ' + (f.name || '')); console.warn('[media]', e); }
    }
    return imgs.length > 0;
  }
  ctx.media.insertFiles = insertFiles;
  ctx.addCommand('insert-image', () => pickFiles(fs => insertFiles(fs)), { title: '그림 넣기' });

  // 끌어 놓기·붙여넣기(그림 파일이 든 것만 받는다. 글·객체 붙여넣기는 canvas 가 한다)
  const wrap = ctx.view.wrap, hasImgItem = dt => [...(dt.items || [])].some(it => it.kind === 'file' && /^image\//.test(it.type));
  wrap.addEventListener('dragover', e => { if (e.dataTransfer && hasImgItem(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  wrap.addEventListener('drop', e => {
    const files = [...(e.dataTransfer?.files || [])].filter(isImageFile);
    if (!files.length) return;
    e.preventDefault(); insertFiles(files, ctx.view.toSlide(e.clientX, e.clientY));
  });
  document.addEventListener('paste', e => {
    if (isEditable(e.target) || document.querySelector('.modal-back')) return;
    const files = [...(e.clipboardData?.files || [])].filter(isImageFile);
    if (files.length) { e.preventDefault(); insertFiles(files); }
  });

  // ---- 그림 크기·자르기 계산 ----
  async function natSize(o) {
    if (o.srcW && o.srcH) return { w: o.srcW, h: o.srcH };
    const im = await loadImage(R.assetURL(o.src, S.doc));
    return { w: im.naturalWidth || 1, h: im.naturalHeight || 1 };
  }
  // 상자 안 좌표에서 원본 전체 그림이 놓인 자리
  function imageRect(o, nat) {
    const c = o.crop;
    if (c && (c.l || c.t || c.r || c.b)) {
      const fw = 1 - (c.l || 0) - (c.r || 0), fh = 1 - (c.t || 0) - (c.b || 0);
      return { x: -(c.l || 0) / fw * o.w, y: -(c.t || 0) / fh * o.h, w: o.w / fw, h: o.h / fh };
    }
    const fit = o.fit || 'cover';
    if (fit === 'fill') return { x: 0, y: 0, w: o.w, h: o.h };
    const k = fit === 'contain' ? Math.min(o.w / nat.w, o.h / nat.h) : Math.max(o.w / nat.w, o.h / nat.h);
    return { x: (o.w - nat.w * k) / 2, y: (o.h - nat.h * k) / 2, w: nat.w * k, h: nat.h * k };
  }
  function intersect(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return { x, y, w: Math.max(1, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(1, Math.min(a.y + a.h, b.y + b.h) - y) };
  }
  // 자를 영역(rect, 상자 안 좌표)을 새 상자로 삼고 crop 비율을 적는다. 그림이 화면에서 움직이지 않게 상자 자리도 옮긴다
  function applyCropRect(o, rect, I) {
    const q = n => Math.round(clamp(n, 0, 1) * 10000) / 10000;
    const l = q((rect.x - I.x) / I.w), t = q((rect.y - I.y) / I.h);
    const r = q(1 - (rect.x + rect.w - I.x) / I.w), b = q(1 - (rect.y + rect.h - I.y) / I.h);
    const a = (o.rot || 0) * Math.PI / 180, dx0 = rect.x + rect.w / 2 - o.w / 2, dy0 = rect.y + rect.h / 2 - o.h / 2;
    const cx = o.x + o.w / 2 + dx0 * Math.cos(a) - dy0 * Math.sin(a), cy = o.y + o.h / 2 + dx0 * Math.sin(a) + dy0 * Math.cos(a);
    o.w = r2(rect.w); o.h = r2(rect.h); o.x = r2(cx - rect.w / 2); o.y = r2(cy - rect.h / 2);
    o.fit = 'fill';
    if (l || t || r || b) o.crop = { l, t, r, b }; else delete o.crop;
  }
  ctx.media.applyCropRect = applyCropRect;

  // ---- 자르기 편집기 ----
  let crop = null;
  const place = (el, r, s) => { el.style.left = r.x * s + 'px'; el.style.top = r.y * s + 'px'; el.style.width = r.w * s + 'px'; el.style.height = r.h * s + 'px'; };
  function buildCropUI(c) {
    const fr = $('div', 'md-crop'), dim = $('img', 'md-crop-dim'), rect = $('div', 'md-crop-rect'), bright = $('img');
    const hs = $('div', 'md-crop-hs'), tip = $('div', 'md-crop-tip', 'Enter 확인 · Esc 취소');
    dim.src = bright.src = c.url; dim.draggable = bright.draggable = false;
    rect.appendChild(bright);
    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].forEach(h => { const x = $('div', 'md-crop-h md-h-' + h); x.dataset.h = h; hs.appendChild(x); });
    hs.appendChild(tip);
    fr.append(dim, rect, hs); ctx.view.overlay.appendChild(fr);
    c.ui = { fr, dim, rect, bright, hs };
  }
  function layoutCrop() {
    const c = crop; if (!c || !c.ui) return;
    const s = ctx.view.scale, b = c.box, u = c.ui;
    Object.assign(u.fr.style, { left: b.x * s + 'px', top: b.y * s + 'px', width: b.w * s + 'px', height: b.h * s + 'px', transform: b.rot ? `rotate(${b.rot}deg)` : '' });
    place(u.dim, c.I, s); place(u.rect, c.rect, s); place(u.hs, c.rect, s);
    place(u.bright, { x: c.I.x - c.rect.x, y: c.I.y - c.rect.y, w: c.I.w, h: c.I.h }, s);
  }
  // 끌기 한 번 분량: 손잡이 이름과 시작 영역, 장 좌표 이동량 → 새 영역(원본 그림 안으로 제한)
  function dragRect(h, r, dx, dy, I) {
    const out = { ...r }, right = r.x + r.w, bottom = r.y + r.h;
    if (h === 'move') {
      out.x = clamp(r.x + dx, I.x, I.x + I.w - r.w); out.y = clamp(r.y + dy, I.y, I.y + I.h - r.h);
      return out;
    }
    if (h.includes('w')) { out.x = clamp(r.x + dx, I.x, right - MIN_CROP); out.w = right - out.x; }
    if (h.includes('e')) out.w = clamp(r.w + dx, MIN_CROP, I.x + I.w - r.x);
    if (h.includes('n')) { out.y = clamp(r.y + dy, I.y, bottom - MIN_CROP); out.h = bottom - out.y; }
    if (h.includes('s')) out.h = clamp(r.h + dy, MIN_CROP, I.y + I.h - r.y);
    return out;
  }
  function cropDown(e) {
    const c = crop, h = e.target.dataset.h || (e.target.closest('.md-crop-rect') ? 'move' : null);
    if (!c || !c.ui || !h || e.button) return;
    e.preventDefault(); e.stopPropagation();
    const a = -(c.box.rot || 0) * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), s = ctx.view.scale;
    const start = { x: e.clientX, y: e.clientY, r: { ...c.rect } };
    const mv = ev => {
      const sx = ev.clientX - start.x, sy = ev.clientY - start.y;   // 화면 이동량을 상자 방향으로 돌려 장 좌표로
      c.rect = dragRect(h, start.r, (sx * cos - sy * sin) / s, (sx * sin + sy * cos) / s, c.I);
      layoutCrop();
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }
  function endCrop(save) {
    const c = crop; if (!c || !c.ui) return; crop = null;
    window.removeEventListener('keydown', c.onKey, true); window.removeEventListener('pointerdown', c.onOut, true);
    c.offs.forEach(f => f()); c.ui.fr.remove();
    if (c.el) c.el.style.visibility = '';
    ctx.editing = null; S.emit('editing', null);
    const same = ['x', 'y', 'w', 'h'].every(k => Math.abs(c.rect[k] - c.init[k]) < 0.5);
    if (!save || same) return;
    S.commit('그림 자르기', d => { const o = findAny(d, c.id); if (o) applyCropRect(o, c.rect, c.I); });
  }
  async function startCrop(o, el) {
    if (crop || !o || o.type !== 'image') return;
    const url = R.assetURL(o.src, S.doc);
    if (!url) { toast('빈 그림은 자를 수 없습니다'); return; }
    crop = { id: o.id };   // 불러오는 동안 두 번 시작되지 않게 먼저 자리를 잡는다
    let nat; try { nat = await natSize(o); } catch (e) { crop = null; toast(e.message); return; }
    const I = imageRect(o, nat), rect = intersect({ x: 0, y: 0, w: o.w, h: o.h }, I);
    Object.assign(crop, { url, I, rect, init: { ...rect }, box: { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot || 0 }, el: el || ctx.view.objEl(o.id) });
    const c = crop;
    S.setSel([o.id]); ctx.editing = o.id; S.emit('editing', o.id);
    if (c.el) c.el.style.visibility = 'hidden';
    buildCropUI(c); layoutCrop();
    c.ui.fr.addEventListener('pointerdown', cropDown);
    c.onKey = ev => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); endCrop(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); endCrop(false); }
      else if (!/^(Shift|Control|Meta|Alt)$/.test(ev.key)) ev.preventDefault();
    };
    c.onOut = ev => { if (!c.ui.fr.contains(ev.target)) endCrop(true); };
    window.addEventListener('keydown', c.onKey, true); window.addEventListener('pointerdown', c.onOut, true);
    c.offs = [S.on('layout', layoutCrop), S.on('cur', () => endCrop(true))];
  }
  ctx.editors.image = (o, el) => startCrop(o, el);
  ctx.addCommand('crop-image', () => { const o = selImage(); if (o) startCrop(o, ctx.view.objEl(o.id)); }, { title: '그림 자르기(두 번 눌러도 됩니다)', when: () => !!selImage() });

  // ---- 그림 속성 칸 ----
  const numInput = (val, min, max, onChange) => {
    const i = $('input'); i.type = 'number'; i.min = min; i.max = max; i.value = val;
    i.onchange = () => onChange(clamp(parseFloat(i.value) || 0, min, max));
    return i;
  };
  const labeled = (text, el) => { const l = $('label', null, text); l.appendChild(el); return l; };
  async function originalSize(objs) {
    const sizes = await Promise.all(objs.map(natSize));
    edit(objs, '원래 크기', o => {
      const nat = sizes[objs.findIndex(x => x.id === o.id)], c = o.crop || {};
      const w = nat.w * (1 - (c.l || 0) - (c.r || 0)), h = nat.h * (1 - (c.t || 0) - (c.b || 0));
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      o.w = r2(w); o.h = r2(h); o.x = r2(cx - w / 2); o.y = r2(cy - h / 2);
    });
  }
  async function resetCrop(o) {
    const nat = await natSize(o), I = imageRect(o, nat);
    edit([o], '자르기 풀기', x => applyCropRect(x, { ...I }, I));
  }
  function replaceImage(objs) {
    pickFiles(async fs => {
      try {
        const p = await processImage(fs.find(isImageFile) || fs[0]);
        edit(objs, '그림 바꾸기', (o, d) => { o.src = 'asset:' + putAsset(d, p.url); o.srcW = p.w; o.srcH = p.h; delete o.crop; if (o.fit === 'fill') o.fit = 'cover'; });
      } catch (e) { toast('그림을 읽지 못했습니다'); }
    }, 'image/*', false);
  }
  function imageProps(box, objs) {
    const o = objs[0], st = o.style || {}, cropped = !!(o.crop && (o.crop.l || o.crop.t || o.crop.r || o.crop.b));
    const sec = $('div', 'md-sec'); box.appendChild(sec);
    sec.appendChild($('h4', null, '맞춤'));
    const fit = $('div', 'md-row'); sec.appendChild(fit);
    [['cover', '채우기', '상자를 꽉 채우고 넘치는 부분은 잘라 보입니다'], ['contain', '맞추기', '그림 전체가 상자 안에 들어옵니다'], ['fill', '늘리기', '상자 크기에 맞춰 늘립니다']].forEach(([v, l, tip]) => {
      const b = $('button', null, l); b.title = tip + '(자르기는 풀립니다)'; b.dataset.fit = v;
      b.setAttribute('aria-pressed', String(!cropped && (o.fit || 'cover') === v));
      b.onclick = () => edit(objs, '그림 맞춤', x => { x.fit = v; delete x.crop; });
      fit.appendChild(b);
    });
    const act = $('div', 'md-row'); sec.appendChild(act);
    const add = (t, fn, title) => { const b = $('button', null, t); if (title) b.title = title; b.onclick = fn; act.appendChild(b); return b; };
    add('그림 바꾸기', () => replaceImage(objs), '다른 그림 파일로 바꿉니다(크기·자리는 그대로)');
    add('자르기', () => startCrop(o, ctx.view.objEl(o.id)), '그림 위에서 두 번 눌러도 됩니다');
    if (cropped) add('자르기 풀기', () => resetCrop(o));
    add('원래 크기로', () => originalSize(objs), '그림 파일의 크기 그대로(가운데는 그대로)');
    sec.appendChild($('h4', null, '꾸미기'));
    const deco = $('div', 'md-row'); sec.appendChild(deco);
    const col = $('input'); col.type = 'color'; col.value = /^#[0-9a-f]{6}$/i.test(st.stroke || '') ? st.stroke : '#1F2328';
    col.onchange = () => edit(objs, '그림 테두리', x => { x.style = x.style || {}; x.style.stroke = col.value; if (!x.style.strokeWidth) x.style.strokeWidth = 2; });
    deco.append(labeled('테두리', col), numInput(st.strokeWidth || 0, 0, 40, v => edit(objs, '그림 테두리 굵기', x => { x.style = x.style || {}; x.style.strokeWidth = v; if (!x.style.stroke) x.style.stroke = col.value; })));
    const deco2 = $('div', 'md-row'); sec.appendChild(deco2);
    deco2.append(labeled('모서리', numInput(st.radius || 0, 0, 400, v => edit(objs, '그림 모서리', x => { x.style = x.style || {}; x.style.radius = v; }))));
    deco2.append(labeled('그림자', numInput(st.shadow || 0, 0, 80, v => edit(objs, '그림 그림자', x => { x.style = x.style || {}; x.style.shadow = v; }))));
  }
  ctx.propSections.image = imageProps;

  ctx.ui.addButtons('insert', '그림·표', [{ cmd: 'insert-image', label: '그림' }, { cmd: 'insert-table', label: '표' }, { cmd: 'crop-image', label: '그림 자르기' }]);
}

// ---------- 표 ----------
// 병합 구조 계산: 칸마다 어느 칸(왼쪽 위)에 속하는지
function owners(rows) {
  const R = rows.length, C = rows[0].length;
  const own = Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => [r, c]));
  rows.forEach((row, r) => row.forEach((cell, c) => {
    if (!cell || cell.hidden) return;
    for (let rr = r; rr < Math.min(R, r + (cell.rs || 1)); rr++) for (let cc = c; cc < Math.min(C, c + (cell.cs || 1)); cc++) own[rr][cc] = [r, c];
  }));
  return own;
}
// 고른 영역이 병합 칸을 반쯤 걸치면 그 칸 전체가 들어가게 넓힌다
function expand(rows, r1, c1, r2, c2) {
  const own = owners(rows); let again = true;
  while (again) {
    again = false;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
      const [mr, mc] = own[r][c], m = rows[mr][mc], er = mr + (m.rs || 1) - 1, ec = mc + (m.cs || 1) - 1;
      if (mr < r1) { r1 = mr; again = true; } if (mc < c1) { c1 = mc; again = true; }
      if (er > r2) { r2 = Math.min(er, rows.length - 1); again = true; } if (ec > c2) { c2 = Math.min(ec, rows[0].length - 1); again = true; }
    }
  }
  return { r1, c1, r2, c2 };
}
// 행↔열 바꿈(칸 객체는 그대로, rs↔cs 만 맞바꿈). 열 작업을 행 작업으로 풀어 쓰려고 쓴다
function flip(rows) {
  const R = rows.length, C = rows[0].length;
  const out = Array.from({ length: C }, (_, c) => Array.from({ length: R }, (_, r) => rows[r][c]));
  out.forEach(row => row.forEach(cell => { if (!cell) return; const a = cell.rs, b = cell.cs; delete cell.rs; delete cell.cs; if (b) cell.rs = b; if (a) cell.cs = a; }));
  return out;
}
function onCols(tb, fn) { const t = flip(tb.rows); fn(t); tb.rows = flip(t); }
function blankLike(ref) {
  const c = { text: '' };
  if (ref && !ref.hidden && ref.style) c.style = JSON.parse(JSON.stringify(ref.style));
  return c;
}
// k 번째 앞에 새 줄(행)을 넣는다. 병합 칸이 걸쳐 있으면 그 칸을 한 줄 늘리고 새 칸은 가린다
function insertRowAt(rows, k, refIdx) {
  const own = owners(rows), R = rows.length, C = rows[0].length, nr = [];
  for (let c = 0; c < C; c++) {
    if (k > 0 && k < R && own[k][c][0] < k) {
      nr.push({ text: '', hidden: true });
      const [mr, mc] = own[k][c]; if (mc === c) rows[mr][mc].rs = (rows[mr][mc].rs || 1) + 1;
    } else nr.push(blankLike(rows[clamp(refIdx, 0, R - 1)][c]));
  }
  rows.splice(k, 0, nr);
}
// del(줄 번호 집합)에 든 줄을 뺀다. 병합 칸은 남은 줄 수만큼 줄이고, 왼쪽 위 칸이 빠지면 다음 줄 칸이 이어받는다
function deleteRowsAt(rows, del) {
  const masters = [];
  rows.forEach((row, r) => row.forEach((cell, c) => { if (cell && !cell.hidden) masters.push([r, c, cell]); }));
  masters.forEach(([r, c, m]) => {
    const rem = [];
    for (let i = r; i < Math.min(rows.length, r + (m.rs || 1)); i++) if (!del.has(i)) rem.push(i);
    if (!rem.length) return;
    let t = m;
    if (del.has(r)) {
      t = rows[rem[0]][c]; t.text = m.text; t.hidden = false;
      if (m.style) t.style = m.style; else delete t.style;
      if (m.cs > 1) t.cs = m.cs; else delete t.cs;
    }
    if (rem.length > 1) t.rs = rem.length; else delete t.rs;
  });
  for (let i = rows.length - 1; i >= 0; i--) if (del.has(i)) rows.splice(i, 1);
}
function mergeCells(rows, s) {
  if (s.r1 === s.r2 && s.c1 === s.c2) return false;
  const parts = [];
  for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) {
    const cell = rows[r][c];
    if (cell.text && cell.text.trim()) parts.push(cell.text);
    if (r !== s.r1 || c !== s.c1) { cell.hidden = true; cell.text = ''; delete cell.rs; delete cell.cs; }
  }
  const m = rows[s.r1][s.c1];
  m.hidden = false; m.text = parts.join('<br>');
  const rs = s.r2 - s.r1 + 1, cs = s.c2 - s.c1 + 1;
  if (rs > 1) m.rs = rs; else delete m.rs;
  if (cs > 1) m.cs = cs; else delete m.cs;
  return true;
}
function splitCells(rows, s) {
  let n = 0;
  for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) {
    const m = rows[r][c];
    if (!m || m.hidden || !((m.rs || 1) > 1 || (m.cs || 1) > 1)) continue;
    for (let rr = r; rr < Math.min(rows.length, r + (m.rs || 1)); rr++) for (let cc = c; cc < Math.min(rows[0].length, c + (m.cs || 1)); cc++) { if (rr !== r || cc !== c) delete rows[rr][cc].hidden; }
    delete m.rs; delete m.cs; n++;
  }
  return n > 0;
}

function installTables(ctx, S, R, M) {
  const toast = m => ctx.ui.toast(m);
  let T = null;            // 표 편집 중 상태 {id, sel:{r1,c1,r2,c2}, anchor:[r,c], edit:{r,c,td,orig}, drag, hl}
  let lastPt = null;       // 마지막으로 누른 화면 자리(두 번 눌러 들어올 때 어느 칸인지 알려고)
  const tbl = () => { if (!T) return null; const s = S.slide(); return (s && s.objects.find(o => o.id === T.id && o.type === 'table')) || null; };
  const tableId = () => {
    const s = S.slide(); if (!s) return null;
    if (T && s.objects.some(o => o.id === T.id)) return T.id;
    const o = s.objects.find(x => S.sel.includes(x.id) && x.type === 'table');
    return o ? o.id : null;
  };
  const objEl = id => ctx.view.objEl(id);
  const inChrome = t => !!(t.closest && t.closest('#top, #props, #slides, #modal-root, .md-grid, .sl-menu'));

  // ---- 표 넣기 ----
  function insertTable(rows, cols) {
    const { w: W, h: H } = S.doc.size || { w: 1280, h: 720 };
    const w = clamp(cols * 170, 360, 1040), h = clamp(rows * 56, 120, 600);
    const o = M.newObj('table', { x: r2((W - w) / 2), y: r2((H - h) / 2), w, h, table: M.newTable(rows, cols) });
    S.commit('표 넣기', d => d.slides[S.cur].objects.push(o));
    S.setSel([o.id]);
  }
  let grid = null;
  function closeGrid() { if (!grid) return; grid.el.remove(); document.removeEventListener('pointerdown', grid.out, true); document.removeEventListener('keydown', grid.key, true); grid = null; }
  function openGrid(anchor) {
    closeGrid();
    const el = $('div', 'md-grid'), label = $('div', 'md-grid-label', '표 크기를 고르세요'), cells = $('div', 'md-grid-cells');
    for (let i = 0; i < 100; i++) { const c = $('i'); c.dataset.r = Math.floor(i / 10) + 1; c.dataset.c = (i % 10) + 1; cells.appendChild(c); }
    const mark = (r, c) => { [...cells.children].forEach(x => x.classList.toggle('on', +x.dataset.r <= r && +x.dataset.c <= c)); label.textContent = r && c ? `${r} 행 × ${c} 열` : '표 크기를 고르세요'; };
    cells.addEventListener('pointermove', e => { const i = e.target.closest('i'); if (i) mark(+i.dataset.r, +i.dataset.c); });
    cells.addEventListener('click', e => { const i = e.target.closest('i'); if (i) { const r = +i.dataset.r, c = +i.dataset.c; closeGrid(); insertTable(r, c); } });
    el.append(label, cells); document.body.appendChild(el);
    const a = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 100, bottom: 120 };
    el.style.left = Math.min(a.left, innerWidth - 230) + 'px'; el.style.top = (a.bottom + 4) + 'px';
    grid = { el, out: e => { if (!el.contains(e.target)) closeGrid(); }, key: e => { if (e.key === 'Escape') { e.stopPropagation(); closeGrid(); } } };
    document.addEventListener('pointerdown', grid.out, true); document.addEventListener('keydown', grid.key, true);
  }
  ctx.addCommand('insert-table', arg => {
    const m = typeof arg === 'string' && /^(\d+)x(\d+)$/.exec(arg);
    if (m) insertTable(clamp(+m[1], 1, 10), clamp(+m[2], 1, 10));
    else if (arg && arg.rows) insertTable(clamp(arg.rows, 1, 10), clamp(arg.cols, 1, 10));
    else openGrid(document.querySelector('#ribbon [data-cmd="insert-table"]'));
  }, { title: '표 넣기(행×열 고르기)' });

  // ---- 칸 고르기 표시 ----
  const tds = () => { const el = T && objEl(T.id); return el ? [...el.querySelectorAll('td')] : []; };
  const tdAt = (r, c) => tds().find(td => +td.dataset.r === r && +td.dataset.c === c) || null;
  const tdOfTarget = t => { const td = t.closest && t.closest('td'); return td && T && td.closest('.he-obj') === objEl(T.id) ? td : null; };
  function clearHL() { if (T && T.hl) { T.hl.remove(); T.hl = null; } }
  function drawHL() {
    clearHL(); if (!T || !T.sel) return;
    const ov = ctx.view.overlay, ob = ov.getBoundingClientRect(), layer = $('div', 'md-cells'), s = T.sel;
    tds().forEach(td => {
      const r = +td.dataset.r, c = +td.dataset.c;
      if (r < s.r1 || r > s.r2 || c < s.c1 || c > s.c2) return;
      const b = td.getBoundingClientRect(), h = $('div', 'md-cellhl');
      Object.assign(h.style, { left: b.left - ob.left + 'px', top: b.top - ob.top + 'px', width: b.width + 'px', height: b.height + 'px' });
      layer.appendChild(h);
    });
    ov.appendChild(layer); T.hl = layer;
  }
  function setRange(r1, c1, r2, c2) {
    const o = tbl(); if (!o) return;
    T.sel = expand(o.table.rows, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2));
    drawHL();
  }
  const ownerOf = (o, r, c) => { const own = owners(o.table.rows); return own[clamp(r, 0, own.length - 1)][clamp(c, 0, own[0].length - 1)]; };
  function selectCell(r, c) { const o = tbl(); if (!o) return; const [mr, mc] = ownerOf(o, r, c); T.anchor = [mr, mc]; setRange(mr, mc, mr, mc); }

  // ---- 칸 글 고치기 ----
  function endEdit(save) {
    const e = T && T.edit; if (!e) return; T.edit = null;
    e.td.removeEventListener('blur', e.onBlur); e.td.removeEventListener('keydown', e.onKey); e.td.removeEventListener('input', drawHL);
    e.td.contentEditable = 'false'; e.td.classList.remove('md-cell-edit');
    const html = R.cleanHTML(e.td.innerHTML), id = T.id;
    if (!save || html === R.cleanHTML(e.orig)) return;
    S.commit('칸 글 고치기', d => { const o = d.slides[S.cur].objects.find(x => x.id === id); const cell = o && o.table.rows[e.r] && o.table.rows[e.r][e.c]; if (cell) cell.text = html; });
  }
  function moveTo(r, c, dir) {
    const o = tbl(); if (!o) return;
    const rows = o.table.rows, R_ = rows.length, C_ = rows[0].length;
    let i = r * C_ + c;
    for (let n = 0; n < R_ * C_; n++) {
      i += dir;
      if (i < 0 || i >= R_ * C_) break;
      const cell = rows[Math.floor(i / C_)][i % C_];
      if (cell && !cell.hidden) { selectCell(Math.floor(i / C_), i % C_); startEdit(Math.floor(i / C_), i % C_); return; }
    }
    if (dir > 0) addLastRow(o);
  }
  // 마지막 칸에서 Tab 을 누르면 아래에 새 행을 넣고 첫 칸으로
  function addLastRow(o) {
    const k = o.table.rows.length;
    tblEdit('행 넣기', t => { insertRowAt(t.table.rows, k, k - 1); fixDims(t, 'row', k, true); });
    selectCell(k, 0); startEdit(k, 0);
  }
  function startEdit(r, c) {
    endEdit(true);
    const td = tdAt(r, c), o = tbl(); if (!td || !o) return;
    const cell = o.table.rows[r][c], e = { r, c, td, orig: cell.text || '' };
    e.onBlur = () => endEdit(true);
    e.onKey = ev => {
      if (ev.metaKey || ev.ctrlKey) { if (ev.key === 'Enter') { ev.preventDefault(); endEdit(true); } return; }
      ev.stopPropagation();
      if (ev.key === 'Tab') { ev.preventDefault(); endEdit(true); moveTo(r, c, ev.shiftKey ? -1 : 1); }
      else if (ev.key === 'Escape') { ev.preventDefault(); endEdit(true); }
    };
    T.edit = e; td.contentEditable = 'true'; td.classList.add('md-cell-edit');
    td.addEventListener('blur', e.onBlur); td.addEventListener('keydown', e.onKey); td.addEventListener('input', drawHL);
    td.focus();
    const rg = document.createRange(); rg.selectNodeContents(td); rg.collapse(false);
    const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg);
  }

  // ---- 표 편집 들어가기·나오기 ----
  function enterTable(o, edit = true) {
    exitTable();
    T = { id: o.id, sel: null, anchor: null, edit: null, drag: false, hl: null };
    ctx.editing = o.id; S.emit('editing', o.id);
    const hitEl = lastPt && document.elementFromPoint(lastPt.x, lastPt.y);
    const hit = hitEl && tdOfTarget(hitEl);
    if (hit) { selectCell(+hit.dataset.r, +hit.dataset.c); if (edit) startEdit(+hit.dataset.r, +hit.dataset.c); }
    else selectCell(0, 0);
  }
  function exitTable() {
    if (!T) return;
    endEdit(true); clearHL();
    T = null; ctx.editing = null; S.emit('editing', null);
  }
  ctx.editors.table = o => enterTable(o, true);
  S.on('doc', () => {
    if (!T || T.edit) return;
    if (!tbl()) { exitTable(); return; }
    const keep = ctx.editing; ctx.editing = null; ctx.view.render(); ctx.editing = keep;   // 칸 글·구조가 바뀌었으니 새로 그림
    drawHL();
  });
  S.on('sel', () => { if (T && !S.sel.includes(T.id)) exitTable(); });
  S.on('cur', () => exitTable());
  S.on('rendered', () => { if (T && !T.edit) drawHL(); });
  S.on('layout', () => drawHL());

  // 마우스: 칸 누르기·끌어서 여러 칸·두 번 누르면 글 고치기
  // 이미 하나만 골라 둔 표의 칸을 누르면 칸 고르기로 들어간다(처음 누른 표는 canvas 가 표 전체를 고른다)
  function tryEnterFromClick(e) {
    const td = e.target.closest && e.target.closest('td'), box = td && td.closest('.he-obj');
    const id = box && box.dataset.id, o = id && S.slide() && S.slide().objects.find(x => x.id === id);
    if (!o || o.type !== 'table' || S.sel.length !== 1 || S.sel[0] !== id || e.button) return;
    enterTable(o, false);
  }
  // 표 바깥 가장자리(화면 8px 안)는 칸 고르기가 아니라 표 옮기기 자리다(파워포인트처럼 테두리를 끌어 옮김)
  const EDGE = 8;
  function onTableEdge(e) {
    const td = e.target.closest && e.target.closest('td'), box = td && td.closest('.he-obj');
    if (!box) return null;
    const r = box.getBoundingClientRect();
    return Math.min(e.clientX - r.left, r.right - e.clientX, e.clientY - r.top, r.bottom - e.clientY) < EDGE ? box : null;
  }
  window.addEventListener('pointermove', e => {
    if (e.buttons) return;
    const td = e.target.closest && e.target.closest('td'), box = td && td.closest('.he-obj');
    if (box) td.style.cursor = onTableEdge(e) ? 'move' : '';
  });
  window.addEventListener('pointerdown', e => {
    lastPt = { x: e.clientX, y: e.clientY };
    if (!e.button && onTableEdge(e)) { exitTable(); return; }  // canvas 가 고르고 옮긴다
    if (!T) tryEnterFromClick(e);
    if (!T) return;
    const td = tdOfTarget(e.target);
    if (!td) { if (!inChrome(e.target)) exitTable(); return; }
    e.stopPropagation();
    if (T.edit && T.edit.td === td) return;      // 편집 중인 칸 안은 글자 커서 이동에 맡김
    e.preventDefault();
    endEdit(true);
    const t2 = tdAt(+td.dataset.r, +td.dataset.c) || td;
    T.drag = true; selectCell(+t2.dataset.r, +t2.dataset.c);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }, true);
  window.addEventListener('pointermove', e => {
    if (!T || !T.drag) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY), td = hit && tdOfTarget(hit);
    if (td && T.anchor) setRange(T.anchor[0], T.anchor[1], +td.dataset.r, +td.dataset.c);
  }, true);
  window.addEventListener('pointerup', () => { if (T) T.drag = false; }, true);
  ['mousedown', 'click'].forEach(ev => window.addEventListener(ev, e => { if (T && !T.edit && tdOfTarget(e.target)) e.stopPropagation(); }, true));
  window.addEventListener('dblclick', e => {
    lastPt = { x: e.clientX, y: e.clientY };
    const td = T && tdOfTarget(e.target); if (!td) return;
    e.stopPropagation(); e.preventDefault();
    startEdit(+td.dataset.r, +td.dataset.c);
  }, true);
  // 키보드(글 고치는 중이 아닐 때): 화살표 이동·Tab·Enter·Delete·Esc
  window.addEventListener('keydown', e => {
    if (!T || T.edit || !T.sel || document.querySelector('.modal-back') || isEditable(e.target)) return;
    const [r, c] = T.anchor || [T.sel.r1, T.sel.c1], o = tbl(); if (!o) return;
    const k = e.key;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const dr = { ArrowUp: -1, ArrowDown: 1 }[k] || 0, dc = { ArrowLeft: -1, ArrowRight: 1 }[k] || 0;
    if (dr || dc) {
      e.stopPropagation(); e.preventDefault();
      const R_ = o.table.rows.length, C_ = o.table.rows[0].length;
      const nr = clamp((dr > 0 ? T.sel.r2 : r) + dr, 0, R_ - 1), nc = clamp((dc > 0 ? T.sel.c2 : c) + dc, 0, C_ - 1);
      if (e.shiftKey) setRange(r, c, nr, nc); else selectCell(nr, nc);
    } else if (k === 'Tab') { e.stopPropagation(); e.preventDefault(); moveTo(r, c, e.shiftKey ? -1 : 1); }
    else if (k === 'Enter' || k === 'F2') { e.stopPropagation(); e.preventDefault(); startEdit(r, c); }
    else if (k === 'Escape') { e.stopPropagation(); e.preventDefault(); exitTable(); }
    else if (k === 'Delete' || k === 'Backspace') { e.stopPropagation(); e.preventDefault(); styleCells('칸 글 지우기', cell => { cell.text = ''; }); }
  }, true);

  // ---- 표 명령 ----
  // fn(o, sel) 이 글을 돌려주면 안내 알림으로 보이고 문서는 바뀐 만큼만 되돌리기에 남는다
  function tblEdit(label, fn) {
    const id = tableId();
    if (!id) { toast('표를 먼저 골라 주세요'); return false; }
    let msg = '';
    S.commit(label, d => {
      const o = d.slides[S.cur].objects.find(x => x.id === id);
      msg = o ? fn(o, T && T.id === id ? T.sel : null) || '' : '';
    });
    if (msg) toast(msg);
    return !msg;
  }
  const dimsOf = o => ({ R: o.table.rows.length, C: o.table.rows[0].length });
  const pad = (arr, n, v) => { while (arr.length < n) arr.push(v); return arr; };
  // 행·열을 넣거나 뺀 뒤 너비 비율·행 높이·표 크기를 맞춘다(axis: 'row'|'col', k: 자리, add: 넣었나)
  function fixDims(o, axis, k, add, n = 1) {
    const tb = o.table, { R: R_, C: C_ } = dimsOf(o), sz = S.doc.size || { w: 1280, h: 720 };
    if (axis === 'row') {
      const before = add ? R_ - n : R_ + n;
      if (tb.rowH && tb.rowH.length) { pad(tb.rowH, before, 0); if (add) tb.rowH.splice(k, 0, ...Array(n).fill(0)); else tb.rowH.splice(k, n); }
      const grown = o.h * R_ / before;
      o.h = r2(add ? Math.min(grown, Math.max(o.h, sz.h - o.y)) : grown);
    } else {
      const before = add ? C_ - n : C_ + n;
      pad(tb.colW = tb.colW || [], before, 1);
      if (add) { const avg = tb.colW.reduce((a, b) => a + b, 0) / before; tb.colW.splice(k, 0, ...Array(n).fill(avg)); } else tb.colW.splice(k, n);
      const grown = o.w * C_ / before;
      o.w = r2(add ? Math.min(grown, Math.max(o.w, sz.w - o.x)) : grown);
    }
  }
  const insertCmd = (axis, after) => () => tblEdit(axis === 'row' ? '행 넣기' : '열 넣기', (o, sel) => {
    const { R: R_, C: C_ } = dimsOf(o);
    const s = sel || { r1: after ? R_ - 1 : 0, r2: after ? R_ - 1 : 0, c1: after ? C_ - 1 : 0, c2: after ? C_ - 1 : 0 };
    if (axis === 'row') {
      const k = after ? s.r2 + 1 : s.r1;
      insertRowAt(o.table.rows, k, after ? k - 1 : k); fixDims(o, 'row', k, true);
      if (T) { T.sel = { r1: k, r2: k, c1: s.c1, c2: s.c1 }; T.anchor = [k, s.c1]; }   // 새 행의 같은 열 칸 하나를 고른다
    } else {
      const k = after ? s.c2 + 1 : s.c1;
      onCols(o.table, t => insertRowAt(t, k, after ? k - 1 : k)); fixDims(o, 'col', k, true);
      if (T) { T.sel = { c1: k, c2: k, r1: s.r1, r2: s.r1 }; T.anchor = [s.r1, k]; }
    }
  });
  const deleteCmd = axis => () => tblEdit(axis === 'row' ? '행 빼기' : '열 빼기', (o, sel) => {
    if (!sel) return '뺄 행·열의 칸을 먼저 눌러 주세요';
    const { R: R_, C: C_ } = dimsOf(o), row = axis === 'row';
    const a = row ? sel.r1 : sel.c1, b = row ? sel.r2 : sel.c2, n = b - a + 1;
    if (n >= (row ? R_ : C_)) return row ? '표에는 행이 하나 이상 있어야 합니다' : '표에는 열이 하나 이상 있어야 합니다';
    const del = new Set(Array.from({ length: n }, (_, i) => a + i));
    if (row) deleteRowsAt(o.table.rows, del); else onCols(o.table, t => deleteRowsAt(t, del));
    fixDims(o, axis, a, false, n);
    if (T) { const k = Math.min(a, (row ? R_ : C_) - n - 1); T.sel = row ? { r1: k, r2: k, c1: sel.c1, c2: sel.c1 } : { c1: k, c2: k, r1: sel.r1, r2: sel.r1 }; T.anchor = row ? [k, sel.c1] : [sel.r1, k]; }
  });
  const when = () => !!tableId();
  ctx.addCommand('table-merge', () => tblEdit('셀 병합', (o, sel) => {
    if (!sel || (sel.r1 === sel.r2 && sel.c1 === sel.c2)) return '합칠 칸을 두 개 이상 끌어서 골라 주세요';
    mergeCells(o.table.rows, sel);
  }), { title: '고른 칸을 하나로 합치기', when });
  ctx.addCommand('table-split', () => tblEdit('셀 분할', (o, sel) => {
    const s = sel || { r1: 0, c1: 0, r2: o.table.rows.length - 1, c2: o.table.rows[0].length - 1 };
    if (!splitCells(o.table.rows, s)) return '합쳐진 칸을 골라 주세요';
  }), { title: '합쳐진 칸을 다시 나누기', when });
  ctx.addCommand('table-row-above', insertCmd('row', false), { title: '고른 칸 위에 행 넣기', when });
  ctx.addCommand('table-row-below', insertCmd('row', true), { title: '고른 칸 아래에 행 넣기', when });
  ctx.addCommand('table-col-left', insertCmd('col', false), { title: '고른 칸 왼쪽에 열 넣기', when });
  ctx.addCommand('table-col-right', insertCmd('col', true), { title: '고른 칸 오른쪽에 열 넣기', when });
  ctx.addCommand('table-row-del', deleteCmd('row'), { title: '고른 칸의 행 빼기', when });
  ctx.addCommand('table-col-del', deleteCmd('col'), { title: '고른 칸의 열 빼기', when });
  ctx.addCommand('table-equal-cols', () => tblEdit('열 너비 똑같이', o => { o.table.colW = Array(dimsOf(o).C).fill(1); }), { title: '모든 열의 너비를 같게', when });
  ctx.addCommand('table-header', () => tblEdit('제목 줄', o => {
    o.style = o.style || {};
    if (o.style.headerFill) { o.style.headerFill = ''; o.style.headerColor = ''; } else { o.style.headerFill = 'var:accent'; o.style.headerColor = 'var:text_on_dark'; }
  }), { title: '첫 줄을 제목 줄로 켜고 끄기', when });
  // 고른 칸(없으면 표 전체)의 칸 서식
  function styleCells(label, fn) {
    return tblEdit(label, (o, sel) => {
      const s = sel || { r1: 0, c1: 0, r2: o.table.rows.length - 1, c2: o.table.rows[0].length - 1 };
      for (let r = s.r1; r <= s.r2; r++) for (let c = s.c1; c <= s.c2; c++) { const cell = o.table.rows[r][c]; if (cell && !cell.hidden) fn(cell); }
    });
  }
  const setStyle = (cell, k, v) => { cell.style = cell.style || {}; if (v) cell.style[k] = v; else delete cell.style[k]; };
  const colorArg = a => (typeof a === 'string' ? a : '');
  ctx.addCommand('table-fill', a => styleCells('칸 채우기색', cell => setStyle(cell, 'fill', colorArg(a))), { title: '칸 채우기색', when });
  ctx.addCommand('table-color', a => styleCells('칸 글자색', cell => setStyle(cell, 'color', colorArg(a))), { title: '칸 글자색', when });
  ctx.addCommand('table-align', a => {
    const h = ['left', 'center', 'right'].includes(a), v = ['top', 'middle', 'bottom'].includes(a);
    if (h || v) styleCells('칸 정렬', cell => setStyle(cell, h ? 'align' : 'valign', a));
  }, { title: '칸 정렬', when });

  ctx.ui.addButtons('insert', '표 편집', [
    { cmd: 'table-merge', label: '셀 병합' }, { cmd: 'table-split', label: '셀 분할' },
    { cmd: 'table-row-above', label: '위에 행' }, { cmd: 'table-row-below', label: '아래에 행' },
    { cmd: 'table-col-left', label: '왼쪽에 열' }, { cmd: 'table-col-right', label: '오른쪽에 열' },
    { cmd: 'table-row-del', label: '행 빼기' }, { cmd: 'table-col-del', label: '열 빼기' },
  ]);
  ctx.propSections.table = tableProps;

  // ---- 표 속성 칸 ----
  const cmdBtn = (label, cmd, arg, title) => { const b = $('button', null, label); b.dataset.cmd = cmd; if (arg != null) b.dataset.arg = arg; if (title) b.title = title; return b; };
  function swatches(cmd, names) {
    const row = $('div', 'md-row'), cols = S.doc.theme.colors;
    names.forEach(n => {
      const b = $('button', 'md-sw'); b.dataset.cmd = cmd; b.dataset.arg = n; b.title = n;
      b.style.background = n.startsWith('var:') ? cols[n.slice(4)] : n; row.appendChild(b);
    });
    const none = $('button', 'md-sw none'); none.dataset.cmd = cmd; none.dataset.arg = ''; none.title = '지우기'; row.appendChild(none);
    const pick = $('input'); pick.type = 'color'; pick.title = '직접 고르기'; pick.value = '#FFF3BF';
    pick.onchange = () => ctx.run(cmd, pick.value); row.appendChild(pick);
    return row;
  }
  function tableProps(box, objs) {
    const o = objs[0], sec = $('div', 'md-sec'); box.appendChild(sec);
    const row = (...els) => { const r = $('div', 'md-row'); r.append(...els); sec.appendChild(r); };
    sec.appendChild($('h4', null, '칸 합치기'));
    row(cmdBtn('셀 병합', 'table-merge', null, '표를 두 번 눌러 칸을 끌어 고른 뒤 누르세요'), cmdBtn('셀 분할', 'table-split'));
    sec.appendChild($('h4', null, '행·열'));
    row(cmdBtn('위에 행', 'table-row-above'), cmdBtn('아래에 행', 'table-row-below'), cmdBtn('행 빼기', 'table-row-del'));
    row(cmdBtn('왼쪽에 열', 'table-col-left'), cmdBtn('오른쪽에 열', 'table-col-right'), cmdBtn('열 빼기', 'table-col-del'));
    sec.appendChild($('h4', null, '칸 채우기색'));
    sec.appendChild(swatches('table-fill', ['var:bg_alt', 'var:accent', 'var:accent2', 'var:line', '#FFF3BF', '#DDF3E4']));
    sec.appendChild($('h4', null, '칸 글자색'));
    sec.appendChild(swatches('table-color', ['var:text', 'var:text_muted', 'var:accent', 'var:text_on_dark', '#C9372C']));
    sec.appendChild($('h4', null, '정렬'));
    row(cmdBtn('왼쪽', 'table-align', 'left'), cmdBtn('가운데', 'table-align', 'center'), cmdBtn('오른쪽', 'table-align', 'right'));
    row(cmdBtn('위', 'table-align', 'top'), cmdBtn('중간', 'table-align', 'middle'), cmdBtn('아래', 'table-align', 'bottom'));
    const hb = cmdBtn('제목 줄', 'table-header', null, '첫 줄을 제목 줄로 켜고 끕니다'); hb.setAttribute('aria-pressed', String(!!(o.style && o.style.headerFill)));
    row(hb, cmdBtn('열 너비 똑같이', 'table-equal-cols'));
  }
}
