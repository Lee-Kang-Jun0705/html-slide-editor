// slides 모듈: 장 만들기·복제·지우기·순서 바꾸기, 장 목록 끌기·오른쪽 단추 메뉴, 장 속성(배경·메모), 발표·PDF 인쇄
const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const isEditable = t => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
const BG_SWATCHES = ['var:bg', 'var:bg_alt', 'var:accent', 'var:accent2', 'var:text', 'var:line'];

export function install(ctx) {
  const S = ctx.store, M = ctx.model, R = ctx.R, list = ctx.view.list;
  const total = () => S.doc.slides.length;
  const toast = m => ctx.ui.toast(m);

  // ---- 장 만들기·복제·지우기·옮기기 ----
  function insertAt(slide, at, label) {
    S.commit(label, d => { d.slides.splice(at, 0, slide); });
    S.setCur(at);
  }
  function newSlide() {
    const s = M.newSlide(), cur = S.slide();
    if (cur && cur.bg) s.bg = cur.bg;   // 배경색은 지금 장을 따른다(그림 배경은 잇지 않는다)
    insertAt(s, S.cur + 1, '새 장');
  }
  function dupSlide() {
    const src = S.slide(); if (!src) return;
    const c = M.clone(src); c.id = M.uid('s'); c.objects = src.objects.map(M.cloneObj);
    insertAt(c, S.cur + 1, '장 복제');
  }
  function delSlide() {
    if (total() <= 1) { toast('마지막 장은 지울 수 없습니다'); return; }
    const i = S.cur;
    S.commit('장 지우기', d => { d.slides.splice(i, 1); });
    S.setSel([]);
  }
  function moveSlide(from, to) {
    if (from === to || to < 0 || to >= total()) return;
    S.commit('장 순서 바꾸기', d => { const [s] = d.slides.splice(from, 1); d.slides.splice(to, 0, s); });
    S.setCur(to);
  }
  ctx.addCommand('slide-new', newSlide, { key: 'mod+enter', title: '새 장 (⌘Enter)' });
  ctx.addCommand('slide-dup', dupSlide, { key: 'mod+shift+d', title: '장 복제 (⇧⌘D)' });
  ctx.addCommand('slide-del', delSlide, { title: '장 지우기' });
  ctx.addCommand('slide-up', () => moveSlide(S.cur, S.cur - 1), { title: '장을 위로', when: () => S.cur > 0 });
  ctx.addCommand('slide-down', () => moveSlide(S.cur, S.cur + 1), { title: '장을 아래로', when: () => S.cur < total() - 1 });
  ctx.addCommand('slide-next', () => S.setCur(S.cur + 1), { key: 'pagedown', title: '다음 장 (PageDown)', when: () => !ctx.editing });
  ctx.addCommand('slide-prev', () => S.setCur(S.cur - 1), { key: 'pageup', title: '앞 장 (PageUp)', when: () => !ctx.editing });

  // ---- 배경·발표·인쇄 ----
  const setBg = v => S.commit('장 배경색', d => { d.slides[S.cur].bg = v || 'var:bg'; });
  ctx.addCommand('slide-bg', a => { if (typeof a === 'string') setBg(a); }, { title: '장 배경색' });
  async function pickBgImage() {
    if (!ctx.media) { toast('그림 기능을 쓸 수 없습니다'); return; }
    ctx.media.pickFiles(async fs => {
      try {
        const p = await ctx.media.processImage(fs[0]);
        S.commit('장 배경 그림', d => { d.slides[S.cur].bgImage = 'asset:' + ctx.media.putAsset(d, p.url); });
      } catch (e) { toast('그림을 읽지 못했습니다'); }
    }, 'image/*', false);
  }
  ctx.addCommand('slide-bg-image', pickBgImage, { title: '장 배경 그림 넣기' });
  ctx.addCommand('slide-bg-image-del', () => S.commit('장 배경 그림 빼기', d => { delete d.slides[S.cur].bgImage; }), { title: '장 배경 그림 빼기', when: () => !!(S.slide() && S.slide().bgImage) });
  ctx.addCommand('slide-present-first', () => ctx.io.present(0), { title: '처음부터 발표' });
  // PDF 로 인쇄: 저장 파일과 같은 발표 보기를 새 창에 열고 인쇄 창을 띄운다(인쇄 대상에서 'PDF로 저장'을 고르면 된다)
  async function printPdf() {
    const w = window.open('', '_blank');   // 눌린 직후에 먼저 열어 팝업 차단을 피한다
    if (!w) { toast('팝업이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요'); return; }
    try {
      const html = await ctx.io.build(S.doc);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      w.location.href = url;
      w.addEventListener('load', () => setTimeout(() => { try { w.focus(); w.print(); } catch (e) { console.warn('[slides] 인쇄 실패', e); } }, 500));
    } catch (e) { w.close(); toast('인쇄 준비에 실패했습니다: ' + e.message); }
  }
  ctx.addCommand('slide-print', printPdf, { title: 'PDF로 인쇄(인쇄 창에서 PDF로 저장 선택)' });
  ctx.ui.addButtons('view', '발표', [{ cmd: 'slide-present-first', label: '▶ 처음부터 발표' }, { cmd: 'slide-print', label: 'PDF로 인쇄' }]);
  ctx.ui.addButtons('home', '장', [{ cmd: 'slide-new', label: '새 장' }, { cmd: 'slide-dup', label: '장 복제' }, { cmd: 'slide-del', label: '장 지우기' }, { cmd: 'slide-up', label: '위로' }, { cmd: 'slide-down', label: '아래로' }]);

  bindList(ctx, S, list, moveSlide);
  bindMenu(ctx, S, list, total);
  ctx.propSections.slide = (box, slides) => slideProps(ctx, S, R, box, slides[0]);
  S.on('doc', () => { if (refreshProps) refreshProps(); });   // 장 속성 칸의 값을 문서에 맞춘다(되돌리기 포함)
}

// ---------- 장 목록: 끌어서 순서 바꾸기 · 키보드 ----------
function bindList(ctx, S, list, moveSlide) {
  let drag = null, suppress = false;
  list.tabIndex = 0;
  const thumbs = () => [...list.querySelectorAll('.thumb')];
  // 끌고 있는 위치가 몇 번째 틈인지(0..n): 가운데 선보다 위에 있는 장 수
  function gapAt(y) { return thumbs().filter(t => { const r = t.getBoundingClientRect(); return y > r.top + r.height / 2; }).length; }
  function showDrop(g) {
    let line = list.querySelector('.sl-drop'); if (!line) { line = $('div', 'sl-drop'); list.appendChild(line); }
    const ts = thumbs(); if (!ts.length) return;
    line.style.top = (g < ts.length ? ts[g].offsetTop - 6 : ts[ts.length - 1].offsetTop + ts[ts.length - 1].offsetHeight + 2) + 'px';
  }
  function endDrag() {
    list.classList.remove('sl-dragging'); list.querySelectorAll('.sl-src').forEach(t => t.classList.remove('sl-src'));
    const l = list.querySelector('.sl-drop'); if (l) l.remove();
    window.removeEventListener('pointermove', onMove, true); window.removeEventListener('pointerup', onUp, true); window.removeEventListener('keydown', onKey, true);
    drag = null;
  }
  function onMove(e) {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true; list.classList.add('sl-dragging'); const t = thumbs()[drag.from]; if (t) t.classList.add('sl-src');
    }
    drag.gap = gapAt(e.clientY); showDrop(drag.gap);
  }
  function onUp() {
    const d = drag; const moved = d && d.on; const gap = d && d.gap; endDrag();
    if (!moved) return;
    suppress = true; setTimeout(() => { suppress = false; }, 0);
    moveSlide(d.from, gap > d.from ? gap - 1 : gap);
  }
  function onKey(e) { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); endDrag(); } }
  list.addEventListener('pointerdown', e => {
    const t = e.target.closest('.thumb'); if (!t || e.button) return;
    drag = { from: +t.dataset.index, x: e.clientX, y: e.clientY, on: false, gap: +t.dataset.index };
    window.addEventListener('pointermove', onMove, true); window.addEventListener('pointerup', onUp, true); window.addEventListener('keydown', onKey, true);
  });
  list.addEventListener('click', e => { if (suppress) { e.stopPropagation(); e.preventDefault(); } }, true);
  // 목록에 초점이 있을 때: Delete 로 장 지우기, 위·아래 화살표로 장 옮겨 보기
  list.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); e.preventDefault(); ctx.run('slide-del'); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.stopPropagation(); e.preventDefault(); S.setCur(S.cur + (e.key === 'ArrowUp' ? -1 : 1)); }
  });
  S.on('thumbs', () => { if (drag && drag.on) { const t = thumbs()[drag.from]; if (t) t.classList.add('sl-src'); } });   // 끄는 중에 목록이 다시 그려져도 표시 유지
}

// ---------- 장 목록: 오른쪽 단추 메뉴 ----------
function bindMenu(ctx, S, list, total) {
  let menu = null;
  function close() { if (!menu) return; menu.remove(); document.removeEventListener('pointerdown', menu.out, true); document.removeEventListener('keydown', menu.key, true); menu = null; }
  function open(x, y) {
    close();
    const el = $('div', 'sl-menu');
    [['slide-new', '새 장', true], ['slide-dup', '복제', true], ['slide-del', '지우기', total() > 1], ['slide-up', '위로 옮기기', S.cur > 0], ['slide-down', '아래로 옮기기', S.cur < total() - 1]].forEach(([cmd, label, ok]) => {
      const b = $('button', null, label); b.disabled = !ok; b.dataset.menu = cmd;
      b.onclick = () => { close(); ctx.run(cmd); };
      el.appendChild(b);
    });
    document.body.appendChild(el);
    el.style.left = Math.min(x, innerWidth - 170) + 'px'; el.style.top = Math.min(y, innerHeight - el.offsetHeight - 8) + 'px';
    menu = el;
    el.out = e => { if (!el.contains(e.target)) close(); };
    el.key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('pointerdown', el.out, true); document.addEventListener('keydown', el.key, true);
  }
  list.addEventListener('contextmenu', e => {
    const t = e.target.closest('.thumb'); if (!t) return;
    e.preventDefault(); S.setCur(+t.dataset.index); open(e.clientX, e.clientY);
  });
}

// ---------- 장 속성 칸(아무것도 고르지 않았을 때) ----------
let refreshProps = null;
function slideProps(ctx, S, R, box, slide) {
  const sec = $('div', 'md-sec'); box.appendChild(sec);
  const sw = $('div', 'md-row'), cols = S.doc.theme.colors;
  sec.appendChild($('h4', null, '배경색'));
  BG_SWATCHES.forEach(v => {
    const b = $('button', 'md-sw'); b.dataset.cmd = 'slide-bg'; b.dataset.arg = v; b.title = v.slice(4) === 'bg' ? '바탕' : v;
    b.style.background = cols[v.slice(4)]; sw.appendChild(b);
  });
  const pick = $('input'); pick.type = 'color'; pick.title = '직접 고르기'; pick.value = /^#[0-9a-f]{6}$/i.test(slide.bg || '') ? slide.bg : '#FFFFFF';
  pick.onchange = () => ctx.run('slide-bg', pick.value); sw.appendChild(pick); sec.appendChild(sw);

  sec.appendChild($('h4', null, '배경 그림'));
  const prev = $('div', 'md-bgprev'), br = $('div', 'md-row'); sec.appendChild(prev);
  const add = $('button', null, '그림 넣기'); add.dataset.cmd = 'slide-bg-image';
  const del = $('button', null, '그림 빼기'); del.dataset.cmd = 'slide-bg-image-del';
  br.append(add, del); sec.appendChild(br);

  sec.appendChild($('h4', null, '발표자 메모'));
  const nr = $('div', 'md-row'), ta = $('textarea'); ta.placeholder = '발표할 때 보려고 적어 두는 글입니다(화면에는 나오지 않습니다)'; ta.rows = 5;
  nr.appendChild(ta); sec.appendChild(nr);
  let timer = 0, at = S.cur;
  const save = () => {
    clearTimeout(timer); timer = 0;
    const i = at, v = ta.value;
    if ((S.doc.slides[i] && S.doc.slides[i].notes || '') === v) return;
    S.commit('발표자 메모', d => { if (d.slides[i]) d.slides[i].notes = v; });
  };
  ta.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 600); });   // 입력이 멈추면 저장
  ta.addEventListener('blur', save);
  ta.addEventListener('keydown', e => e.stopPropagation());

  // 문서가 바뀌면(되돌리기 포함) 칸 값을 맞춘다. 글을 쓰는 중인 메모 칸은 건드리지 않는다
  const refresh = () => {
    const s = S.doc.slides[at]; if (!s || !sec.isConnected) return;
    sw.querySelectorAll('.md-sw').forEach(b => b.classList.toggle('on', b.dataset.arg === s.bg));
    const url = s.bgImage ? R.assetURL(s.bgImage, S.doc) : '';
    prev.style.display = url ? '' : 'none'; prev.style.backgroundImage = url ? `url("${url.replace(/"/g, '%22')}")` : '';
    add.textContent = url ? '그림 바꾸기' : '그림 넣기'; del.style.display = url ? '' : 'none';
    if (document.activeElement !== ta && ta.value !== (s.notes || '')) ta.value = s.notes || '';
  };
  refresh(); refreshProps = refresh;
}
