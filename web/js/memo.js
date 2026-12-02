// memo 모듈: 장마다 「고칠 점 메모」와 「빨간 표시」. 사용자가 장 위 고칠 곳에 빨간 네모를 그리고 그 네모에 메모를 달면
// Claude 가 파일에서 읽고(tools/memo_list.py) 고친 뒤 done 에 고친 내용을 적는다(초록 네모로 보임)
// 저장: slides[i].memo(장 전체 메모 글), slides[i].marks=[{id,x,y,w,h,text,done}](장 좌표 1280×720)
// 발표 화면·내보내기(pptx·docx·hwpx)에는 나오지 않는다. 발표자 메모(notes)와는 다른 칸이다
const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const open = s => (s.marks || []).filter(m => !m.done).length + (s.memo ? 1 : 0);  // 아직 안 고친 메모 수

export function install(ctx) {
  const S = ctx.store, V = ctx.view;
  const bar = document.getElementById('memo-bar');
  const ta = bar.querySelector('.memo-all'), head = bar.querySelector('.memo-head b'), rows = bar.querySelector('.memo-marks');
  const layer = $('div'); layer.id = 'memo-layer'; V.wrap.appendChild(layer);
  const st = { at: S.cur, timer: 0, hide: false, drawing: false, pend: {}, sig: '', sel: null };
  const slide = () => S.doc.slides[st.at];
  const mark = (id, on) => layer.querySelector(`[data-mark="${id}"]`)?.classList.toggle('on', on);
  const ops = markOps(ctx, st, ta, rows);
  const renderRows = () => drawRows(rows, slide(), st, { ...ops, mark });
  const renderBoxes = () => drawBoxes(V, layer, slide(), st);
  function refresh() {
    const s = slide();
    head.textContent = `${S.cur + 1}번 장 고칠 점`;
    bar.classList.toggle('has', !!(s && open(s)) || !!ta.value);
    renderBoxes();
  }
  bindDraw(ctx, layer, st, ops.addMark);
  bindMove(ctx, layer, st, { slide, setMark: ops.setMark, delMark: ops.delMark, renderBoxes, mark });
  bindRest(ctx, { S, bar, ta, rows, st, flush: ops.flush, later: ops.later, renderRows, renderBoxes, refresh, slide });
}

// 메모·표시를 문서에 넣는 일: 적던 글 넣기(flush), 표시 더하기·지우기·옮기기
function markOps(ctx, st, ta, rows) {
  const S = ctx.store;
  // 적던 글(장 메모·표시 글)을 그 장에 넣는다. 장을 옮기거나 저장하기 전에도 부른다
  function flush() {
    clearTimeout(st.timer); st.timer = 0;
    const i = st.at, s = S.doc.slides[i], v = ta.value, pend = st.pend; st.pend = {};
    if (!s) return;
    const same = (s.memo || '') === v && Object.entries(pend).every(([id, t]) => (s.marks || []).find(m => m.id === id)?.text === t);
    if (same) return;
    S.commit('고칠 점 메모', d => {
      const x = d.slides[i]; if (!x) return;
      if (v) x.memo = v; else delete x.memo;
      (x.marks || []).forEach(m => { if (m.id in pend) m.text = pend[m.id]; });
    });
  }
  const later = () => { clearTimeout(st.timer); st.timer = setTimeout(flush, 600); };
  function addMark(r) {
    const i = st.at, id = ctx.model.uid('m');
    S.commit('빨간 표시', d => { const x = d.slides[i]; (x.marks = x.marks || []).push({ id, ...r, text: '' }); });
    rows.querySelector(`[data-mark="${id}"] textarea`)?.focus();
  }
  function delMark(id) {
    flush(); const i = st.at;
    if (st.sel === id) st.sel = null;
    S.commit('빨간 표시 지우기', d => { const x = d.slides[i]; x.marks = (x.marks || []).filter(m => m.id !== id); if (!x.marks.length) delete x.marks; });
  }
  // 표시를 옮기거나 크기를 바꾼 값을 그 장에 넣는다
  function setMark(id, r) {
    flush(); const i = st.at;
    S.commit('빨간 표시 옮기기', d => { const m = (d.slides[i].marks || []).find(x => x.id === id); if (m) Object.assign(m, r); });
  }
  return { flush, later, addMark, delMark, setMark };
}

// 메모 칸의 표시 목록(번호·글 칸·Claude 가 고친 내용·지우기)
function drawRows(rows, s, st, o) {
  rows.textContent = '';
  (s?.marks || []).forEach((m, k) => {
    const row = $('div', 'mk-row' + (m.done ? ' done' : '')); row.dataset.mark = m.id;
    const num = $('span', 'mk-num', String(k + 1)), t = $('textarea'); t.rows = 1; t.value = m.text || '';
    t.placeholder = '이 표시에서 고칠 점'; t.spellcheck = false;
    t.addEventListener('input', () => { st.pend[m.id] = t.value; o.later(); });
    t.addEventListener('blur', o.flush);
    t.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.stopPropagation(); });
    t.addEventListener('focus', () => o.mark(m.id, true)); t.addEventListener('blur', () => o.mark(m.id, false));
    const x = $('button', 'mk-del', '×'); x.title = '이 표시 지우기'; x.onclick = () => o.delMark(m.id);
    const col = $('div', 'mk-col'); col.appendChild(t);
    if (m.done) col.appendChild($('div', 'mk-done', 'Claude 가 고침: ' + m.done));
    row.append(num, col, x); rows.appendChild(row);
  });
  st.sig = (s?.marks || []).map(m => m.id + (m.done ? '+' : '')).join();
}

// 무대 위 네모(화면 좌표). 무대 확대·이동을 따라 덧층 자리를 맞춘다
function drawBoxes(V, layer, s, st) {
  const o = V.overlay.style; Object.assign(layer.style, { left: o.left, top: o.top, width: o.width, height: o.height });
  layer.querySelectorAll('.mk-box').forEach(b => b.remove());
  if (st.hide) return;
  (s?.marks || []).forEach((m, k) => {
    const b = $('div', 'mk-box' + (m.done ? ' done' : '') + (st.sel === m.id ? ' sel' : '')); b.dataset.mark = m.id;
    Object.assign(b.style, { left: m.x * V.scale + 'px', top: m.y * V.scale + 'px', width: m.w * V.scale + 'px', height: m.h * V.scale + 'px' });
    const tag = $('span', 'mk-tag', String(k + 1)); tag.title = (m.text ? m.text + '\n' : '') + '끌면 옮김, 누르면 고름(Delete 로 지움)';
    b.appendChild(tag);
    // 테두리 네 줄과 손잡이만 잡힌다. 네모 안쪽은 비워 둬서 아래 표·글을 그대로 누를 수 있다
    ['t', 'r', 'b', 'l'].forEach(d => b.appendChild($('i', 'mk-edge ' + d)));
    b.appendChild($('i', 'mk-grip'));
    if (st.sel === m.id) { const x = $('button', 'mk-x', '×'); x.title = '이 표시 지우기 (Delete)'; b.appendChild(x); }
    layer.appendChild(b);
  });
}

// 끌어서 네모 그리기(누르기만 하면 기본 크기). 그리는 동안 누름이 객체 고르기로 넘어가지 않게 막는다
function bindDraw(ctx, layer, st, addMark) {
  const V = ctx.view; let start = null, tmp = null;
  const stop = () => { st.drawing = false; layer.classList.remove('drawing'); tmp?.remove(); tmp = null; start = null; document.getElementById('memo-bar').querySelector('[data-cmd="memo-mark"]')?.classList.remove('on'); };
  ctx.addCommand('memo-mark', () => {
    if (st.drawing) return stop();
    st.drawing = true; st.hide = false; layer.classList.add('drawing');
    document.getElementById('memo-bar').querySelector('[data-cmd="memo-mark"]')?.classList.add('on');
    ctx.ui.toast('고칠 곳을 끌어서 네모로 표시하세요(그냥 누르면 작은 네모). Esc 는 그만두기');
  }, { key: 'mod+shift+e', title: '빨간 표시 그리기 (⇧⌘E)' });
  const pt = e => { const p = V.toSlide(e.clientX, e.clientY), z = ctx.store.doc.size; return { x: Math.max(0, Math.min(z.w, p.x)), y: Math.max(0, Math.min(z.h, p.y)) }; };
  layer.addEventListener('mousedown', e => {
    if (!st.drawing) return;
    e.preventDefault(); e.stopPropagation(); start = pt(e);
    tmp = document.createElement('div'); tmp.className = 'mk-box'; layer.appendChild(tmp);
  });
  addEventListener('mousemove', e => {
    if (!start) return; const p = pt(e);
    Object.assign(tmp.style, { left: Math.min(p.x, start.x) * V.scale + 'px', top: Math.min(p.y, start.y) * V.scale + 'px', width: Math.abs(p.x - start.x) * V.scale + 'px', height: Math.abs(p.y - start.y) * V.scale + 'px' });
  });
  addEventListener('mouseup', e => {
    if (!start) return; const p = pt(e), s = start, z = ctx.store.doc.size; stop();
    let r = { x: Math.min(p.x, s.x), y: Math.min(p.y, s.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
    if (r.w < 12 || r.h < 12) r = { x: Math.max(0, Math.min(z.w - 200, s.x - 100)), y: Math.max(0, Math.min(z.h - 80, s.y - 40)), w: 200, h: 80 };
    addMark(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)])));
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && st.drawing) stop(); }, true);
}

// 그려 둔 표시를 고르고·끌어 옮기고·오른쪽 아래 손잡이로 크기를 바꾸고·Delete 나 × 로 지운다
function bindMove(ctx, layer, st, o) {
  const V = ctx.view; let drag = null;
  const pick = id => { st.sel = id; o.renderBoxes(); };
  // 누른 자리에 걸린 표시들(위에 놓인 것부터). 표시가 겹치면 테두리·번호가 서로를 덮는다
  const hits = e => {
    const marks = o.slide()?.marks || [], seen = new Map();
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const id = layer.contains(el) && el.closest('.mk-box')?.dataset.mark, m = id && marks.find(x => x.id === id);
      if (m && !seen.has(id)) seen.set(id, { id, m, el });
    }
    return [...seen.values()];
  };
  layer.addEventListener('mousedown', e => {
    if (st.drawing || e.button || !e.target.closest('.mk-box')) return;
    const list = hits(e); if (!list.length) return;
    e.preventDefault(); e.stopPropagation();
    if (list[0].el.closest('.mk-x')) return o.delMark(list[0].id);
    // 여럿이 걸리면 이미 고른 표시를 잡고, 고른 것이 없으면 가장 작은 표시를 잡는다(큰 표시에 덮인 작은 표시도 고를 수 있게)
    const h = list.find(x => x.id === st.sel) || list.reduce((a, b) => (b.m.w * b.m.h < a.m.w * a.m.h ? b : a));
    const m = h.m, size = h.el.classList.contains('mk-grip');
    pick(h.id);
    drag = { id: h.id, size, sx: e.clientX, sy: e.clientY, m: { x: m.x, y: m.y, w: m.w, h: m.h }, r: null };
  });
  // 끈 만큼 옮긴 자리(장 안으로 가둠). 크기는 24 보다 작아지지 않는다
  const moved = e => {
    const dx = (e.clientX - drag.sx) / V.scale, dy = (e.clientY - drag.sy) / V.scale, z = ctx.store.doc.size, m = drag.m;
    if (drag.size) return { x: m.x, y: m.y, w: Math.round(Math.max(24, Math.min(z.w - m.x, m.w + dx))), h: Math.round(Math.max(24, Math.min(z.h - m.y, m.h + dy))) };
    return { x: Math.round(Math.max(0, Math.min(z.w - m.w, m.x + dx))), y: Math.round(Math.max(0, Math.min(z.h - m.h, m.y + dy))), w: m.w, h: m.h };
  };
  addEventListener('mousemove', e => {
    if (!drag || (!drag.r && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4)) return;
    const r = drag.r = moved(e), b = layer.querySelector(`[data-mark="${drag.id}"]`);
    if (b) Object.assign(b.style, { left: r.x * V.scale + 'px', top: r.y * V.scale + 'px', width: r.w * V.scale + 'px', height: r.h * V.scale + 'px' });
  });
  addEventListener('mouseup', () => { const d = drag; drag = null; if (d && d.r) o.setMark(d.id, d.r); });
  addEventListener('mousedown', e => { if (st.sel && !e.target.closest('.mk-box, .mk-row')) pick(null); });
  addEventListener('keydown', e => {
    if (!st.sel || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key === 'Escape') return pick(null);
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    e.preventDefault(); e.stopPropagation(); o.delMark(st.sel);
  }, true);
  ctx.store.on('cur', () => { st.sel = null; });
}

// 장 메모 칸·저장·장 옮기기·목록 딱지·명령 묶기
function bindRest(ctx, o) {
  const { S, bar, ta, st, flush, later, renderRows, renderBoxes, refresh, slide } = o;
  ta.addEventListener('input', () => { bar.classList.toggle('has', !!ta.value); later(); });
  ta.addEventListener('blur', flush);
  ta.addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey)) e.stopPropagation(); });  // ⌘S 만 위로 보낸다
  const load = () => { st.at = S.cur; st.pend = {}; ta.value = slide()?.memo || ''; renderRows(); refresh(); };
  S.on('beforesave', flush);
  S.on('cur', () => { flush(); load(); });
  S.on('layout', renderBoxes);
  S.on('doc', a => {
    if (a && a.loaded) { clearTimeout(st.timer); st.timer = 0; return load(); }
    const s = slide(); if (!s) return;
    if (document.activeElement !== ta) ta.value = s.memo || '';
    const sig = (s.marks || []).map(m => m.id + (m.done ? '+' : '')).join();
    if (sig !== st.sig) renderRows();
    else o.rows.querySelectorAll('.mk-row').forEach(r => { const t = r.querySelector('textarea'), m = s.marks.find(x => x.id === r.dataset.mark); if (m && document.activeElement !== t && !(m.id in st.pend)) t.value = m.text || ''; });
    refresh();
  });
  // 장 목록: 안 고친 메모가 있는 장에 노랑 딱지(개수)
  S.on('thumbs', list => list.querySelectorAll('.thumb').forEach(t => {
    const s = S.doc.slides[+t.dataset.index], n = s ? open(s) : 0; if (!n) return;
    const b = $('span', 'thumb-memo', '메모 ' + n);
    b.title = [s.memo, ...(s.marks || []).filter(m => !m.done).map((m, k) => (k + 1) + '. ' + (m.text || ''))].filter(Boolean).join('\n').slice(0, 200);
    t.querySelector('.thumb-box').appendChild(b);
  }));
  ctx.addCommand('memo-focus', () => ta.focus(), { key: 'mod+shift+m', title: '이 장 고칠 점 메모 (⇧⌘M)' });
  ctx.addCommand('memo-hide', () => { st.hide = !st.hide; bar.querySelector('[data-cmd="memo-hide"]').textContent = st.hide ? '표시 보이기' : '표시 숨기기'; renderBoxes(); }, { title: '무대 위 빨간 표시 보이기·숨기기' });
  ctx.addCommand('memo-next', () => {  // 다음 안 고친 메모가 있는 장으로(끝이면 처음부터)
    flush(); const n = S.doc.slides.length;
    for (let k = 1; k <= n; k++) { const i = (S.cur + k) % n; if (open(S.doc.slides[i])) { S.setCur(i); return; } }
    ctx.ui.toast('안 고친 메모가 있는 장이 없습니다');
  }, { title: '다음 메모 있는 장으로' });
  load();
}
