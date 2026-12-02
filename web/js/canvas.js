// canvas 모듈: 객체 고르기·이동·크기·회전·맞춤선, 순서·정렬·그룹·잠금, 복사·붙여넣기·복제·삭제
// 계약: 모든 문서 변경은 store.commit 또는 begin/live/end 를 거친다. 손잡이는 #overlay 에 화면 좌표로 그린다
let ctx, S, view, wrap, ov;  // install 에서 채운다
const MIN = 8, THRESH = 3, SNAP_PX = 5, PASTE_OFFSET = 20, MARK = '[he-objects]';
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const rad = d => d * Math.PI / 180;
const r2 = v => Math.round(v * 100) / 100;
const modKey = e => ctx.isMac ? e.metaKey : e.ctrlKey;
const slideObjs = () => S.slide()?.objects || [];
const byId = id => slideObjs().find(o => o.id === id) || null;
const selObjs = () => S.sel.map(byId).filter(Boolean);
const movable = () => selObjs().filter(o => !o.locked);
const clone = v => JSON.parse(JSON.stringify(v));

// ---------- 기하 ----------
function corners(o) {
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2, a = rad(o.rot || 0), c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const lx = i * o.w / 2, ly = j * o.h / 2;
    return { x: cx + lx * c - ly * s, y: cy + lx * s + ly * c };
  });
}
function aabb(o) {
  if (!o.rot) return { l: o.x, t: o.y, r: o.x + o.w, b: o.y + o.h };
  const p = corners(o), xs = p.map(q => q.x), ys = p.map(q => q.y);
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
}
function union(list) {
  const bs = list.map(aabb);
  return { l: Math.min(...bs.map(b => b.l)), t: Math.min(...bs.map(b => b.t)), r: Math.max(...bs.map(b => b.r)), b: Math.max(...bs.map(b => b.b)) };
}
// 장 좌표 점 → 객체 안쪽 좌표(회전을 푼 값)
function toLocal(o, p) {
  const a = -rad(o.rot || 0), c = Math.cos(a), s = Math.sin(a), dx = p.x - (o.x + o.w / 2), dy = p.y - (o.y + o.h / 2);
  return { x: dx * c - dy * s + o.w / 2, y: dx * s + dy * c + o.h / 2 };
}
function distSeg(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, len = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}
function hitObj(o, p) {
  const l = toLocal(o, p), pad = 5 / view.scale;
  if (o.type === 'shape' && o.shape === 'line') {
    const a = { x: 0, y: o.flip ? o.h : 0 }, b = { x: o.w, y: o.flip ? 0 : o.h };
    return distSeg(l, a, b) <= Math.max(pad, (o.style?.strokeWidth || 3) / 2 + pad / 2);
  }
  const gx = Math.max(0, (2 * pad - o.w) / 2), gy = Math.max(0, (2 * pad - o.h) / 2);  // 얇은 객체는 잡기 쉽게 키움
  return l.x >= -gx && l.x <= o.w + gx && l.y >= -gy && l.y <= o.h + gy;
}
// 맨 위(나중에 그린) 객체부터 찾는다. 숨긴 객체는 건너뜀
function hitAt(p) {
  const list = slideObjs();
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].hidden && hitObj(list[i], p)) return list[i];
  return null;
}

// ---------- 덧층(손잡이·테두리) ----------
function clearUI() { ov.querySelectorAll('.cv-ui').forEach(n => n.remove()); }
function boxEl(x, y, w, h, rot, cls) {
  const d = document.createElement('div'), sc = view.scale;
  d.className = 'cv-ui ' + cls;
  d.style.left = x * sc + 'px'; d.style.top = y * sc + 'px'; d.style.width = w * sc + 'px'; d.style.height = h * sc + 'px';
  if (rot) d.style.transform = `rotate(${rot}deg)`;
  ov.appendChild(d); return d;
}
function cursorFor(hx, hy, rot) {
  const deg = ((Math.atan2(hy, hx) * 180 / Math.PI + (rot || 0)) % 180 + 180) % 180;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(deg / 45) % 4];
}
function addHandles(box, rot, withRot) {
  DIRS.forEach(([hx, hy]) => {
    const h = document.createElement('div');
    h.className = 'cv-handle'; h.dataset.hx = hx; h.dataset.hy = hy;
    h.style.left = (hx + 1) * 50 + '%'; h.style.top = (hy + 1) * 50 + '%'; h.style.cursor = cursorFor(hx, hy, rot);
    box.appendChild(h);
  });
  if (!withRot) return;
  const st = document.createElement('div'); st.className = 'cv-stem';
  const r = document.createElement('div'); r.className = 'cv-handle cv-rot'; r.dataset.rot = '1';
  box.append(st, r);
}
function draw() {
  clearUI();
  if (ctx.editing) return;  // 글 고치는 중에는 손잡이를 숨긴다
  const objs = selObjs(); if (!objs.length) return;
  const anyLocked = objs.some(o => o.locked);
  objs.forEach(o => {
    const b = boxEl(o.x, o.y, o.w, o.h, o.rot, 'cv-outline' + (objs.length > 1 ? ' cv-multi' : '') + (o.locked ? ' cv-locked' : ''));
    if (o.locked && objs.length === 1) { const t = document.createElement('span'); t.className = 'cv-tag'; t.textContent = '잠김'; b.appendChild(t); }
  });
  if (anyLocked) return;
  if (objs.length === 1) { const o = objs[0]; addHandles(boxEl(o.x, o.y, o.w, o.h, o.rot, 'cv-frame'), o.rot, true); return; }
  const u = union(objs);
  addHandles(boxEl(u.l, u.t, u.r - u.l, u.b - u.t, 0, 'cv-outline cv-bbox'), 0, false);
}

// ---------- 맞춤선(스냅) ----------
function snapTargets(exclude) {
  const { w: W, h: H } = S.doc.size || { w: 1280, h: 720 };
  const xs = [0, W / 2, W].map(p => ({ p, a: 0, b: H })), ys = [0, H / 2, H].map(p => ({ p, a: 0, b: W }));
  slideObjs().forEach(o => {
    if (exclude.has(o.id) || o.hidden) return;
    const bb = aabb(o);
    [bb.l, (bb.l + bb.r) / 2, bb.r].forEach(p => xs.push({ p, a: bb.t, b: bb.b }));
    [bb.t, (bb.t + bb.b) / 2, bb.b].forEach(p => ys.push({ p, a: bb.l, b: bb.r }));
  });
  return { xs, ys };
}
function bestSnap(vals, targets) {
  const thr = SNAP_PX / view.scale; let best = null;
  vals.forEach(v => targets.forEach(t => { const d = t.p - v; if (Math.abs(d) <= thr && (best == null || Math.abs(d) < Math.abs(best))) best = d; }));
  return best;
}
function clearGuides() { ov.querySelectorAll('.cv-guide').forEach(n => n.remove()); }
function addGuide(vertical, p, a, b) {
  const g = document.createElement('div'), sc = view.scale; g.className = 'cv-guide';
  if (vertical) { g.style.left = p * sc + 'px'; g.style.top = a * sc + 'px'; g.style.width = '1px'; g.style.height = (b - a) * sc + 'px'; }
  else { g.style.top = p * sc + 'px'; g.style.left = a * sc + 'px'; g.style.height = '1px'; g.style.width = (b - a) * sc + 'px'; }
  ov.appendChild(g);
}
// 맞은 선마다 분홍 안내선을 그린다. bb: 움직이는 쪽의 범위, xv/yv: 가로·세로로 맞춘 값
function showGuides(bb, tg, xv, yv) {
  clearGuides();
  xv.forEach(v => tg.xs.forEach(t => { if (Math.abs(t.p - v) < 0.01) addGuide(true, t.p, Math.min(t.a, bb.t), Math.max(t.b, bb.b)); }));
  yv.forEach(v => tg.ys.forEach(t => { if (Math.abs(t.p - v) < 0.01) addGuide(false, t.p, Math.min(t.a, bb.l), Math.max(t.b, bb.r)); }));
}

// ---------- 끌기 공통 ----------
let drag = null;
function startDrag(e, opt) { drag = { x0: e.clientX, y0: e.clientY, started: false, ...opt }; }
function endDrag() { drag = null; clearGuides(); document.body.style.cursor = ''; }
function bindDrag() {
  document.addEventListener('mousemove', e => {
    if (!drag) { hover(e); return; }
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < THRESH) return;
      drag.started = true; drag.start && drag.start(e);
    }
    drag.move(e);
  });
  document.addEventListener('mouseup', e => {
    const d = drag; if (!d) return;
    if (d.started) d.end && d.end(e); else d.click && d.click(e);
    endDrag();
  });
  // 끌기 중 Esc: 원래대로(되돌리기 칸도 안 생김)
  document.addEventListener('keydown', e => {
    if (!/^(Arrow|Shift|Control|Alt|Meta)/.test(e.key)) flushNudge();
    if (e.key !== 'Escape' || !drag || !drag.started) return;
    e.preventDefault(); e.stopPropagation();
    if (drag.cancel) drag.cancel(); endDrag();
  }, true);
}
function hover(e) {
  if (ctx.editing || e.buttons || !wrap.contains(e.target) || e.target.closest('.cv-handle')) return;
  const hit = hitAt(view.toSlide(e.clientX, e.clientY));
  wrap.style.cursor = hit && !hit.locked ? 'move' : '';
}

// 이동
function startMove(e, p0, narrowId) {
  let orig, ids, bb0, tg;
  startDrag(e, {
    click() { if (narrowId) S.setSel([narrowId]); },
    start() {
      const objs = movable(); ids = objs.map(o => o.id); orig = objs.map(clone);
      bb0 = union(objs); tg = snapTargets(new Set(ids)); S.begin();
      document.body.style.cursor = 'move';
    },
    move(ev) {
      if (!ids.length) return;
      const p = view.toSlide(ev.clientX, ev.clientY);
      let dx = Math.round(p.x - p0.x), dy = Math.round(p.y - p0.y);
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      let xv = [], yv = [];
      if (!ev.altKey) {
        const sx = bestSnap([bb0.l + dx, (bb0.l + bb0.r) / 2 + dx, bb0.r + dx], tg.xs), sy = bestSnap([bb0.t + dy, (bb0.t + bb0.b) / 2 + dy, bb0.b + dy], tg.ys);
        if (sx != null && !(ev.shiftKey && dx === 0)) dx += sx;
        if (sy != null && !(ev.shiftKey && dy === 0)) dy += sy;
        xv = [bb0.l + dx, (bb0.l + bb0.r) / 2 + dx, bb0.r + dx]; yv = [bb0.t + dy, (bb0.t + bb0.b) / 2 + dy, bb0.b + dy];
      }
      orig.forEach(o0 => { const o = byId(o0.id); if (o) { o.x = r2(o0.x + dx); o.y = r2(o0.y + dy); } });
      S.live(ids);
      showGuides({ l: bb0.l + dx, r: bb0.r + dx, t: bb0.t + dy, b: bb0.b + dy }, tg, xv, yv);
    },
    end() { S.end('이동'); },
    cancel() { S.cancel(); },
  });
}

// 크기 조절 계산: b={x,y,w,h,rot}, 손잡이 방향(hx,hy), 장 좌표 이동량 d → 새 {x,y,w,h}
function resizeBox(b, hx, hy, d, shift, alt, line) {
  const a = rad(b.rot || 0), c = Math.cos(a), s = Math.sin(a);
  const dl = { x: d.x * c + d.y * s, y: -d.x * s + d.y * c };
  const k = alt ? 2 : 1;
  let w = hx ? b.w + hx * dl.x * k : b.w, h = hy ? b.h + hy * dl.y * k : b.h;
  if (shift && b.w > 0 && b.h > 0) {
    if (hx && hy) { const sc = Math.abs(w / b.w - 1) > Math.abs(h / b.h - 1) ? w / b.w : h / b.h; w = b.w * sc; h = b.h * sc; }
    else if (hx) h = b.h * (w / b.w); else if (hy) w = b.w * (h / b.h);
  }
  if (line) { w = Math.max(0, w); h = Math.max(0, h); if (w < MIN && h < MIN) { if (hx) w = MIN; else h = MIN; } }  // 선은 한 축이 0 이어도 된다(수평·수직선이 기울지 않게)
  else { w = Math.max(MIN, w); h = Math.max(MIN, h); }
  let cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (!alt) {
    const sx = hx ? hx * (w - b.w) / 2 : 0, sy = hy ? hy * (h - b.h) / 2 : 0;
    cx += sx * c - sy * s; cy += sx * s + sy * c;
  }
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}
// 그룹은 안의 객체도 같은 비율로 키운다
function scaleChildren(list, sx, sy) {
  return (list || []).map(ch => {
    const n = clone(ch); n.x = r2(n.x * sx); n.y = r2(n.y * sy); n.w = r2(n.w * sx); n.h = r2(n.h * sy);
    if (n.children) n.children = scaleChildren(n.children, sx, sy);
    return n;
  });
}
function applyBox(o, o0, box) {
  o.x = r2(box.x); o.y = r2(box.y); o.w = r2(box.w); o.h = r2(box.h);
  if (o0.type === 'group') o.children = scaleChildren(o0.children, o.w / (o0.w || 1), o.h / (o0.h || 1));
}
// 한 객체의 가장자리를 끌 때, 다른 객체·장 가장자리에 붙이기(회전 없을 때만)
function snapEdges(o0, hx, hy, d, tg) {
  const xv = [], yv = [];
  if (hx) { const e = hx > 0 ? o0.x + o0.w + d.x : o0.x + d.x, s = bestSnap([e], tg.xs); if (s != null) { d.x += s; xv.push(e + s); } }
  if (hy) { const e = hy > 0 ? o0.y + o0.h + d.y : o0.y + d.y, s = bestSnap([e], tg.ys); if (s != null) { d.y += s; yv.push(e + s); } }
  return { xv, yv };
}
function startResize(e, hx, hy) {
  const objs = selObjs(); if (!objs.length || objs.some(o => o.locked)) return;
  const single = objs.length === 1, p0 = view.toSlide(e.clientX, e.clientY);
  let orig, ids, B, tg;
  startDrag(e, {
    start() {
      ids = objs.map(o => o.id); orig = objs.map(clone); tg = snapTargets(new Set(ids)); S.begin();
      const u = union(objs); B = single ? { x: objs[0].x, y: objs[0].y, w: objs[0].w, h: objs[0].h, rot: objs[0].rot || 0 } : { x: u.l, y: u.t, w: u.r - u.l, h: u.b - u.t, rot: 0 };
      document.body.style.cursor = cursorFor(hx, hy, B.rot);
    },
    move(ev) {
      const p = view.toSlide(ev.clientX, ev.clientY), d = { x: p.x - p0.x, y: p.y - p0.y };
      let g = { xv: [], yv: [] };
      if (single && !B.rot && !ev.shiftKey && !ev.altKey) g = snapEdges(B, hx, hy, d, tg);
      const nb = resizeBox(B, hx, hy, d, ev.shiftKey, ev.altKey, single && objs[0].type === 'shape' && objs[0].shape === 'line');
      if (single) applyBox(byId(ids[0]), orig[0], nb);
      else resizeMany(orig, B, nb);
      S.live(ids);
      showGuides({ l: nb.x, r: nb.x + nb.w, t: nb.y, b: nb.y + nb.h }, tg, g.xv, g.yv);
    },
    end() { S.end('크기 조절'); },
    cancel() { S.cancel(); },
  });
}
function resizeMany(orig, B, nb) {
  const sx = nb.w / (B.w || 1), sy = nb.h / (B.h || 1);
  orig.forEach(o0 => {
    const o = byId(o0.id); if (!o) return;
    const cx = nb.x + (o0.x + o0.w / 2 - B.x) * sx, cy = nb.y + (o0.y + o0.h / 2 - B.y) * sy, w = o0.w * sx, h = o0.h * sy;
    applyBox(o, o0, { x: cx - w / 2, y: cy - h / 2, w, h });
  });
}

// 회전: 손잡이를 끌면 가운데를 기준으로 돈다. Shift 는 15도 단위
function startRotate(e) {
  const o0 = selObjs()[0]; if (!o0 || o0.locked) return;
  const c = { x: o0.x + o0.w / 2, y: o0.y + o0.h / 2 }, rot0 = o0.rot || 0, id = o0.id;
  const ang = p => Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI;
  const a0 = ang(view.toSlide(e.clientX, e.clientY));
  startDrag(e, {
    start() { S.begin(); document.body.style.cursor = 'grabbing'; },
    move(ev) {
      let r = rot0 + ang(view.toSlide(ev.clientX, ev.clientY)) - a0;
      if (ev.shiftKey) r = Math.round(r / 15) * 15;
      r = ((r % 360) + 360) % 360;
      const o = byId(id); if (o) { o.rot = r2(r); S.live([id]); }
    },
    end() { S.end('회전'); },
    cancel() { S.cancel(); },
  });
}

// 빈 곳에서 끌어 사각 상자로 고르기(PPT 처럼 상자 안에 통째로 들어온 것만)
function startMarquee(e, add) {
  const p0 = view.toSlide(e.clientX, e.clientY), base = add ? [...S.sel] : [];
  const box = document.createElement('div'); box.className = 'cv-marquee';
  startDrag(e, {
    click() { if (!add) S.setSel([]); },
    start() { ov.appendChild(box); },
    move(ev) {
      const p = view.toSlide(ev.clientX, ev.clientY), sc = view.scale;
      const l = Math.min(p0.x, p.x), t = Math.min(p0.y, p.y), r = Math.max(p0.x, p.x), b = Math.max(p0.y, p.y);
      box.style.left = l * sc + 'px'; box.style.top = t * sc + 'px'; box.style.width = (r - l) * sc + 'px'; box.style.height = (b - t) * sc + 'px';
      const inside = slideObjs().filter(o => { if (o.hidden) return false; const a = aabb(o); return a.l >= l && a.r <= r && a.t >= t && a.b <= b; }).map(o => o.id);
      S.setSel([...new Set([...base, ...inside])]);
    },
    end() { box.remove(); },
    cancel() { box.remove(); },
  });
}

// ---------- 마우스 입력 ----------
function blurActive() { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }
// Shift·⌘ 누르고 누르기: 고름에 더하거나 뺀다. 끌면 그대로 이동(Shift 는 한 방향만)
function onAddDown(e, hit, p) {
  const was = S.sel.includes(hit.id);
  if (!was) S.setSel([...S.sel, hit.id]);
  if (hit.locked) return;
  startMove(e, p, null);
  if (was) drag.click = () => S.setSel(S.sel.filter(i => i !== hit.id));
}
function onDown(e) {
  if (e.button !== 0) return;
  if (e.target === wrap && (e.offsetX > wrap.clientWidth || e.offsetY > wrap.clientHeight)) return;  // 스크롤바
  if (ctx.editing) {
    const el = view.objEl(ctx.editing);
    if (el && el.contains(e.target)) return;  // 글 고치는 곳 안은 그대로 둔다
    blurActive(); if (ctx.editing) return;
  }
  flushNudge(); blurActive();
  const h = e.target.closest && e.target.closest('.cv-handle');
  if (h) { e.preventDefault(); if (h.dataset.rot) startRotate(e); else startResize(e, +h.dataset.hx, +h.dataset.hy); return; }
  e.preventDefault();
  const p = view.toSlide(e.clientX, e.clientY), hit = hitAt(p), add = e.shiftKey || modKey(e);
  if (!hit) { startMarquee(e, add); return; }
  if (add) { onAddDown(e, hit, p); return; }
  const was = S.sel.includes(hit.id), many = S.sel.length > 1;
  if (!was) S.setSel([hit.id]);
  if (!hit.locked) startMove(e, p, was && many ? hit.id : null);
  else if (was && many) startDrag(e, { click() { S.setSel([hit.id]); }, move() {} });
}
// 두 번 누르면 그 종류의 편집기를 부른다
function onDbl(e) {
  if (ctx.editing || e.target.closest('.cv-handle')) return;
  const hit = hitAt(view.toSlide(e.clientX, e.clientY)); if (!hit) return;
  const ed = ctx.editors[hit.type]; if (!ed) return;
  S.setSel([hit.id]); ed(hit, view.objEl(hit.id));
}

// ---------- 편집 명령 ----------
const hasSel = () => S.sel.length > 0 && !ctx.editing;
const edit = (label, fn) => S.commit(label, doc => fn(doc.slides[S.cur].objects, new Set(S.sel)));
const moveBy = (o, dx, dy) => { o.x = r2(o.x + dx); o.y = r2(o.y + dy); };

// 방향키: 짧은 시간 안의 연속 입력은 되돌리기 한 칸으로 묶는다
let nudgeOn = false, nudgeTimer = 0;
function flushNudge() { if (!nudgeOn) return; clearTimeout(nudgeTimer); nudgeOn = false; S.end('방향키 이동'); }
function nudge(dx, dy) {
  const ids = movable().map(o => o.id); if (!ids.length) return;
  if (!nudgeOn) { S.begin(); nudgeOn = true; }
  ids.forEach(id => moveBy(byId(id), dx, dy));
  S.live(ids); clearTimeout(nudgeTimer); nudgeTimer = setTimeout(flushNudge, 500);
}

// 앱 안 클립보드. 붙일 때마다 +20px 비켜 놓는다
let clip = null, clipAssets = {}, pasteN = 0;
// 객체(그룹 자식·묶음 html 포함) 안의 asset:ID 를 모두 찾아 문서 자산 자료를 함께 담는다
function pickAssets(list) {
  const out = {}, have = S.doc.assets || {};
  for (const m of JSON.stringify(list).matchAll(/asset:([A-Za-z0-9_-]+)/g)) if (have[m[1]]) out[m[1]] = have[m[1]];
  return out;
}
// 붙일 문서에 없는 ID 만 더한다(같은 문서에 붙일 때는 그대로)
function restoreAssets() {
  const have = S.doc.assets = S.doc.assets || {};
  for (const id of Object.keys(clipAssets)) if (!(id in have)) have[id] = clipAssets[id];
}
function doCopy() {
  const objs = selObjs(); if (!objs.length) return false;
  clip = objs.map(clone); clipAssets = pickAssets(clip); pasteN = 0;
  try { navigator.clipboard && navigator.clipboard.writeText(MARK).catch(() => {}); } catch (_) { /* 시스템 클립보드를 못 쓰면 앱 안에서만 */ }
  return true;
}
function addCopies(list, offset) {
  const made = list.map(o => { const c = ctx.model.cloneObj(o); c.x = r2(c.x + offset); c.y = r2(c.y + offset); return c; });
  S.commit('붙여넣기', doc => { doc.slides[S.cur].objects.push(...made); });
  S.setSel(made.map(o => o.id));
}
function doPaste() { if (!clip) return; pasteN++; restoreAssets(); addCopies(clip, PASTE_OFFSET * pasteN); }
function doDelete() { const ids = new Set(S.sel); edit('삭제', objs => { for (let i = objs.length - 1; i >= 0; i--) if (ids.has(objs[i].id)) objs.splice(i, 1); }); }

// 순서
const ORDER = {
  'bring-front': (objs, sel) => { const m = objs.filter(o => sel.has(o.id)); return [...objs.filter(o => !sel.has(o.id)), ...m]; },
  'send-back': (objs, sel) => { const m = objs.filter(o => sel.has(o.id)); return [...m, ...objs.filter(o => !sel.has(o.id))]; },
  'bring-forward': (objs, sel) => { const a = [...objs]; for (let i = a.length - 2; i >= 0; i--) if (sel.has(a[i].id) && !sel.has(a[i + 1].id)) [a[i], a[i + 1]] = [a[i + 1], a[i]]; return a; },
  'send-backward': (objs, sel) => { const a = [...objs]; for (let i = 1; i < a.length; i++) if (sel.has(a[i].id) && !sel.has(a[i - 1].id)) [a[i], a[i - 1]] = [a[i - 1], a[i]]; return a; },
};
function reorder(kind, label) { edit(label, (objs, sel) => { const n = ORDER[kind](objs, sel); objs.splice(0, objs.length, ...n); }); }

// 맞춤: 1개면 장 기준, 여러 개면 고른 묶음 기준
function align(kind) {
  const objs = selObjs(), { w: W, h: H } = S.doc.size || { w: 1280, h: 720 };
  const ref = objs.length === 1 ? { l: 0, t: 0, r: W, b: H } : union(objs);
  edit('맞춤', list => list.forEach(o => {
    if (!S.sel.includes(o.id) || o.locked) return;
    const bb = aabb(o);
    const dx = { left: ref.l - bb.l, center: (ref.l + ref.r) / 2 - (bb.l + bb.r) / 2, right: ref.r - bb.r }[kind];
    const dy = { top: ref.t - bb.t, middle: (ref.t + ref.b) / 2 - (bb.t + bb.b) / 2, bottom: ref.b - bb.b }[kind];
    moveBy(o, dx || 0, dy || 0);
  }));
}
// 간격 똑같이: 맨 앞·맨 뒤는 두고 가운데 것들의 사이를 같게
function distribute(horizontal) {
  const objs = selObjs(); if (objs.length < 3) { ctx.ui.toast('3개 이상 골라야 간격을 맞출 수 있습니다'); return; }
  const lo = horizontal ? 'l' : 't', hi = horizontal ? 'r' : 'b';
  const items = objs.map(o => ({ o, bb: aabb(o) })).sort((a, b) => a.bb[lo] - b.bb[lo]);
  const total = items.reduce((s, i) => s + i.bb[hi] - i.bb[lo], 0);
  const gap = (items[items.length - 1].bb[hi] - items[0].bb[lo] - total) / (items.length - 1);
  const pos = new Map(); let cur = items[0].bb[lo];
  items.forEach(i => { pos.set(i.o.id, cur - i.bb[lo]); cur += i.bb[hi] - i.bb[lo] + gap; });
  edit('간격 맞춤', list => list.forEach(o => {
    if (!pos.has(o.id) || o.locked) return;
    if (horizontal) moveBy(o, pos.get(o.id), 0); else moveBy(o, 0, pos.get(o.id));
  }));
}

// 그룹: 고른 것들을 한 덩어리로(안쪽 좌표는 그룹 왼쪽 위 기준)
function group() {
  const objs = selObjs(); if (objs.length < 2) return;
  const u = union(objs), g = ctx.model.newObj('group', { x: r2(u.l), y: r2(u.t), w: r2(u.r - u.l), h: r2(u.b - u.t), rot: 0 });
  edit('그룹', (list, sel) => {
    const top = Math.max(...list.map((o, i) => sel.has(o.id) ? i : -1));
    g.children = list.filter(o => sel.has(o.id)).map(o => { const c = clone(o); c.x = r2(c.x - g.x); c.y = r2(c.y - g.y); return c; });
    const rest = list.slice(0, top).filter(o => !sel.has(o.id)), after = list.slice(top + 1).filter(o => !sel.has(o.id));
    list.splice(0, list.length, ...rest, g, ...after);
  });
  S.setSel([g.id]);
}
// 그룹 해제: 안쪽 좌표를 장 좌표로 되돌린다(그룹이 돌아 있으면 같이 돌려 준다)
function ungroupObj(g) {
  const a = rad(g.rot || 0), c = Math.cos(a), s = Math.sin(a), gx = g.x + g.w / 2, gy = g.y + g.h / 2;
  return (g.children || []).map(ch => {
    const n = clone(ch), lx = n.x + n.w / 2 - g.w / 2, ly = n.y + n.h / 2 - g.h / 2;
    const cx = gx + lx * c - ly * s, cy = gy + lx * s + ly * c;
    n.x = r2(cx - n.w / 2); n.y = r2(cy - n.h / 2); if (g.rot) n.rot = r2(((n.rot || 0) + g.rot) % 360);
    return n;
  });
}
function ungroup() {
  const newIds = [];
  edit('그룹 해제', (list, sel) => {
    const out = [];
    list.forEach(o => {
      if (sel.has(o.id) && o.type === 'group') { const kids = ungroupObj(o); newIds.push(...kids.map(k => k.id)); out.push(...kids); }
      else out.push(o);
    });
    list.splice(0, list.length, ...out);
  });
  S.setSel(newIds);
}
function toggleLock() {
  const all = selObjs().every(o => o.locked);
  edit(all ? '잠금 풀기' : '잠그기', (list, sel) => list.forEach(o => { if (sel.has(o.id)) { if (all) delete o.locked; else o.locked = true; } }));
}

// ---------- 명령 등록 ----------
function registerCommands() {
  const C = ctx.addCommand;
  C('select-all', () => S.setSel(slideObjs().filter(o => !o.hidden).map(o => o.id)), { key: 'mod+a', title: '모두 고르기 (⌘A)', when: () => !ctx.editing && slideObjs().length > 0 });
  C('deselect', () => S.setSel([]), { key: 'escape', title: '고른 것 풀기 (Esc)', when: hasSel });
  C('delete', doDelete, { key: ['delete', 'backspace'], title: '삭제 (Delete)', when: hasSel });
  C('copy', () => { if (doCopy()) ctx.ui.status('복사했습니다'); }, { title: '복사 (⌘C)', when: hasSel });
  C('cut', () => { if (doCopy()) doDelete(); }, { title: '잘라내기 (⌘X)', when: hasSel });
  C('paste', doPaste, { title: '붙여넣기 (⌘V)', when: () => !!clip && !ctx.editing });
  C('duplicate', () => { const o = selObjs(); if (o.length) addCopies(o, PASTE_OFFSET); }, { key: 'mod+d', title: '복제 (⌘D)', when: hasSel });
  [['left', -1, 0], ['right', 1, 0], ['up', 0, -1], ['down', 0, 1]].forEach(([n, dx, dy]) => {
    C('nudge-' + n, () => nudge(dx, dy), { key: 'arrow' + n, when: hasSel });
    C('nudge-' + n + '-big', () => nudge(dx * 10, dy * 10), { key: 'shift+arrow' + n, when: hasSel });
  });
  C('group', group, { key: 'mod+g', title: '그룹으로 묶기 (⌘G)', when: () => hasSel() && S.sel.length > 1 });
  C('ungroup', ungroup, { key: 'mod+shift+g', title: '그룹 풀기 (⇧⌘G)', when: () => hasSel() && selObjs().some(o => o.type === 'group') });
  C('bring-front', () => reorder('bring-front', '맨 앞으로'), { key: ['mod+shift+]', 'mod+shift+}'], title: '맨 앞으로 가져오기 (⇧⌘])', when: hasSel });
  C('bring-forward', () => reorder('bring-forward', '앞으로'), { key: 'mod+]', title: '앞으로 가져오기 (⌘])', when: hasSel });
  C('send-backward', () => reorder('send-backward', '뒤로'), { key: 'mod+[', title: '뒤로 보내기 (⌘[)', when: hasSel });
  C('send-back', () => reorder('send-back', '맨 뒤로'), { key: ['mod+shift+[', 'mod+shift+{'], title: '맨 뒤로 보내기 (⇧⌘[)', when: hasSel });
  [['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽'], ['top', '위쪽'], ['middle', '중간'], ['bottom', '아래쪽']].forEach(([k, t]) => {
    C('align-' + k, () => align(k), { title: t + ' 맞춤', when: hasSel });
  });
  C('distribute-h', () => distribute(true), { title: '가로 간격 똑같이', when: () => hasSel() && S.sel.length >= 3 });
  C('distribute-v', () => distribute(false), { title: '세로 간격 똑같이', when: () => hasSel() && S.sel.length >= 3 });
  C('lock', toggleLock, { title: '잠그기·풀기', when: hasSel });
}

// 키보드로 복사·잘라내기·붙여넣기: 브라우저의 복사 사건을 쓴다(그림 붙여넣기는 media 모듈이 받도록 비켜 준다)
const inField = t => t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
const textSelected = () => !!(window.getSelection && String(window.getSelection()).trim());
function clipEvent(fn) {
  return e => {
    if (ctx.editing || inField(e.target) || document.querySelector('.modal-back') || !hasSel() || textSelected()) return;
    if (!fn()) return;
    e.clipboardData.setData('text/plain', MARK); e.preventDefault();
  };
}
function bindClipboard() {
  document.addEventListener('copy', clipEvent(doCopy));
  document.addEventListener('cut', clipEvent(() => { if (!doCopy()) return false; doDelete(); return true; }));
  document.addEventListener('paste', e => {
    if (ctx.editing || inField(e.target) || document.querySelector('.modal-back') || !clip) return;
    const cd = e.clipboardData; if (cd && cd.files && cd.files.length) return;
    const text = cd ? cd.getData('text/plain') : '';
    if (text && text !== MARK) return;  // 다른 곳에서 복사한 글은 건드리지 않는다
    e.preventDefault(); doPaste();
  });
}

// ---------- 띠 단추 ----------
function addRibbon() {
  ctx.ui.addButtons('home', '클립보드', [{ cmd: 'cut', label: '잘라내기' }, { cmd: 'copy', label: '복사' }, { cmd: 'paste', label: '붙여넣기' }, { cmd: 'duplicate', label: '복제' }, { cmd: 'delete', label: '삭제' }]);
  ctx.ui.addButtons('home', '고르기', [{ cmd: 'select-all', label: '모두 고르기' }, { cmd: 'deselect', label: '고른 것 풀기' }]);
  ctx.ui.addButtons('arrange', '순서', [{ cmd: 'bring-front', label: '맨 앞으로' }, { cmd: 'bring-forward', label: '앞으로' }, { cmd: 'send-backward', label: '뒤로' }, { cmd: 'send-back', label: '맨 뒤로' }]);
  ctx.ui.addButtons('arrange', '맞춤', ['left', 'center', 'right', 'top', 'middle', 'bottom'].map(k => ({ cmd: 'align-' + k, label: ctx.commands['align-' + k].title })));
  ctx.ui.addButtons('arrange', '간격', [{ cmd: 'distribute-h', label: '가로 간격 똑같이' }, { cmd: 'distribute-v', label: '세로 간격 똑같이' }]);
  ctx.ui.addButtons('arrange', '묶기', [{ cmd: 'group', label: '그룹' }, { cmd: 'ungroup', label: '그룹 해제' }, { cmd: 'lock', label: '잠그기·풀기' }]);
}

// ---------- 설치 ----------
export function install(c) {
  ctx = c; S = c.store; view = c.view; wrap = view.wrap; ov = view.overlay;
  bindDrag(); wrap.addEventListener('mousedown', onDown); wrap.addEventListener('dblclick', onDbl);
  registerCommands(); bindClipboard(); addRibbon();
  ['layout', 'sel', 'cur', 'rendered', 'editing'].forEach(ev => S.on(ev, draw));
  S.on('cur', flushNudge); draw();
}
