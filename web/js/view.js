// 화면: 가운데 무대(현재 장 확대·축소), 무대 위 덧층(손잡이용, 화면 좌표), 왼쪽 장 목록
// 무대 좌표 = 장 좌표(1280×720). 덧층 좌표 = 장 좌표 × scale
export function createView(ctx) {
  const R = window.HERender;
  const wrap = document.getElementById('stage-wrap');
  const stage = document.getElementById('stage');
  const overlay = document.getElementById('overlay');
  const list = document.getElementById('slides');
  const v = { wrap, stage, overlay, list, scale: 1, zoom: 'fit', slideEl: null };

  function size() { return ctx.store.doc.size || { w: 1280, h: 720 }; }

  v.layout = function () {
    const { w, h } = size();
    if (v.zoom === 'fit') {
      const aw = wrap.clientWidth - 48, ah = wrap.clientHeight - 48;
      v.scale = Math.max(0.1, Math.min(aw / w, ah / h));
    } else v.scale = v.zoom;
    const sw = w * v.scale, sh = h * v.scale;
    const left = Math.max(24, (wrap.clientWidth - sw) / 2), top = Math.max(24, (wrap.clientHeight - sh) / 2);
    stage.style.width = w + 'px'; stage.style.height = h + 'px';
    stage.style.transform = `scale(${v.scale})`; stage.style.left = left + 'px'; stage.style.top = top + 'px';
    overlay.style.left = left + 'px'; overlay.style.top = top + 'px';
    overlay.style.width = sw + 'px'; overlay.style.height = sh + 'px';
    document.getElementById('stage-pad').style.width = (left * 2 + sw) + 'px';
    document.getElementById('stage-pad').style.height = (top * 2 + sh) + 'px';
    const z = document.getElementById('zoom-label'); if (z) z.textContent = Math.round(v.scale * 100) + '%';
    ctx.store.emit('layout');
  };

  // 현재 장 다시 그리기(글 고치는 중인 객체는 남겨 둔다)
  v.render = function () {
    const s = ctx.store.slide(); if (!s) return;
    const keep = ctx.editing && v.objEl(ctx.editing);
    const el = R.renderSlide(s, ctx.store.doc, null);
    if (keep) { const fresh = el.querySelector(`[data-id="${CSS.escape(ctx.editing)}"]`); if (fresh) fresh.replaceWith(keep); }
    stage.textContent = ''; stage.appendChild(el); v.slideEl = el;
    ctx.store.emit('rendered');
  };
  // 끌기 중: 바뀐 객체의 위치·크기만 다시 칠함(선은 다시 그려야 함)
  v.live = function (ids) {
    const s = ctx.store.slide();
    (ids || []).forEach(id => {
      const o = s.objects.find(x => x.id === id), el = v.objEl(id); if (!o || !el) return;
      if (o.type === 'group' || (o.type === 'shape' && o.shape === 'line') || o.type === 'html') el.replaceWith(R.renderObj(o, ctx.store.doc));
      else R.styleObj(el, o);
    });
    ctx.store.emit('rendered', { live: true });
  };
  v.objEl = id => stage.querySelector(`.he-slide > [data-id="${CSS.escape(id)}"]`);

  // 화면 좌표 ↔ 장 좌표
  v.toSlide = function (cx, cy) { const r = overlay.getBoundingClientRect(); return { x: (cx - r.left) / v.scale, y: (cy - r.top) / v.scale }; };
  v.toScreen = function (x, y) { return { x: x * v.scale, y: y * v.scale }; };

  // 장 목록(썸네일)
  let thumbTimer = 0;
  v.renderThumbs = function () {
    const { w, h } = size(), tw = 176, sc = tw / w, doc = ctx.store.doc;
    list.textContent = '';
    doc.slides.forEach((s, i) => {
      const item = document.createElement('div');
      item.className = 'thumb' + (i === ctx.store.cur ? ' on' : ''); item.dataset.index = i; item.title = (i + 1) + '번 장';
      const num = document.createElement('span'); num.className = 'thumb-num'; num.textContent = i + 1;
      const box = document.createElement('div'); box.className = 'thumb-box'; box.style.width = tw + 'px'; box.style.height = (h * sc) + 'px';
      const sl = R.renderSlide(s, doc, null); sl.style.transform = `scale(${sc})`; sl.style.transformOrigin = '0 0'; sl.style.pointerEvents = 'none';
      sl.querySelectorAll('iframe').forEach(f => {  // 목록에서는 HTML 묶음을 실행하지 않고 자리 표시만 둔다
        const ph = document.createElement('div'); ph.className = 'thumb-html'; ph.textContent = 'HTML 묶음';
        f.replaceWith(ph);
      });
      box.appendChild(sl); item.append(num, box); list.appendChild(item);
    });
    ctx.store.emit('thumbs', list);
  };
  v.thumbsSoon = function () { clearTimeout(thumbTimer); thumbTimer = setTimeout(v.renderThumbs, 120); };
  v.markThumb = function () { list.querySelectorAll('.thumb').forEach(t => t.classList.toggle('on', +t.dataset.index === ctx.store.cur)); list.querySelector('.thumb.on')?.scrollIntoView({ block: 'nearest' }); };

  list.addEventListener('click', e => { const t = e.target.closest('.thumb'); if (t) ctx.store.setCur(+t.dataset.index); });

  v.setZoom = function (z) { v.zoom = z === 'fit' ? 'fit' : Math.max(0.1, Math.min(4, z)); v.layout(); };
  wrap.addEventListener('wheel', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault(); v.setZoom(v.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  new ResizeObserver(() => v.layout()).observe(wrap);

  ctx.store.on('doc', () => { v.render(); v.thumbsSoon(); });
  ctx.store.on('live', ids => v.live(ids));
  ctx.store.on('cur', () => { v.render(); v.markThumb(); });
  return v;
}
