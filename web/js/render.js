// 그리기: 문서(JSON)의 장·객체를 DOM 으로 그린다. 편집기·저장한 발표 파일·장 목록 그림이 함께 쓴다(일반 script, window.HERender)
(function (g) {
  'use strict';
  var R = {};
  var ALLOW = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, BR: 1, DIV: 1, P: 1, SPAN: 1, UL: 1, OL: 1, LI: 1, SUB: 1, SUP: 1, FONT: 1, A: 1 };
  var STYLE_OK = /^(color|background-color|font-size|font-weight|font-style|text-decoration|font-family|text-align|line-height|letter-spacing)$/;

  // 색: 'var:accent' → 테마 변수, 그 밖은 그대로(#hex, rgb())
  R.col = function (v) {
    if (!v) return '';
    if (typeof v === 'string' && v.indexOf('var:') === 0) return 'var(--c-' + v.slice(4) + ')';
    return /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\)|transparent|none)$/.test(v) ? v : '';
  };
  // 글꼴: 'var:heading'·'var:body' → 테마 글꼴, 그 밖은 이름
  R.font = function (v) {
    if (!v) return '';
    if (v.indexOf('var:') === 0) return 'var(--f-' + v.slice(4) + ')';
    return "'" + String(v).replace(/['"\;{}]/g, '') + "', var(--f-body)";
  };
  // 테마를 요소의 CSS 변수로
  R.applyTheme = function (el, theme) {
    var c = (theme && theme.colors) || {}, f = (theme && theme.fonts) || {}, k;
    for (k in c) if (R.col(c[k])) el.style.setProperty('--c-' + k, c[k]);
    for (k in f) el.style.setProperty('--f-' + k, "'" + String(f[k]).replace(/['"\;{}]/g, '') + "', 'Pretendard', 'Apple SD Gothic Neo', sans-serif");
  };

  // 글 HTML 을 허용 목록으로 걸러 새 노드로 만든다(스크립트·이벤트 속성·외부 자원 제거)
  R.clean = function (html) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(html == null ? '' : html);
    var out = document.createDocumentFragment();
    (function walk(src, dst) {
      for (var n = src.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); continue; }
        if (n.nodeType !== 1) continue;
        if (!ALLOW[n.tagName]) { if (!/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE)$/.test(n.tagName)) walk(n, dst); continue; }
        var e = document.createElement(n.tagName === 'FONT' ? 'SPAN' : n.tagName);
        if (n.tagName === 'FONT' && n.getAttribute('color')) e.style.color = R.col(n.getAttribute('color'));
        if (n.tagName === 'A') {
          var h = n.getAttribute('href') || '';
          // #숫자 는 같은 문서의 장 이동(새 창 없음). 상대 경로(실습 파일 등)는 '..'·'/'·':' 없이만 허용
          if (/^#\d+$/.test(h)) e.setAttribute('href', h);
          else if (/^(https?:|mailto:)/i.test(h) || (/^[^\/:\\?#][^:\\]*$/.test(h) && h.indexOf('..') < 0)) { e.setAttribute('href', h); e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener'); }
        }
        var st = n.getAttribute('style');
        if (st) st.split(';').forEach(function (d) {
          var i = d.indexOf(':'); if (i < 0) return;
          var p = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim();
          if (STYLE_OK.test(p) && !/url\(|expression|javascript:/i.test(v)) e.style.setProperty(p, v);
        });
        walk(n, e); dst.appendChild(e);
      }
    })(tpl.content, out);
    return out;
  };
  R.cleanHTML = function (html) { var d = document.createElement('div'); d.appendChild(R.clean(html)); return d.innerHTML; };

  R.assetURL = function (src, doc) {
    if (!src) return '';
    if (src.indexOf('asset:') === 0) return (doc && doc.assets && doc.assets[src.slice(6)]) || '';
    return /^(https?:|data:image\/|\/|\.)/i.test(src) ? src : '';
  };

  function shadow(s) { return s ? '0 ' + Math.round(s / 2) + 'px ' + s + 'px rgba(0,0,0,.28)' : ''; }

  // 바깥 상자(위치·크기·회전·투명도) — 글 편집 중에도 내용을 건드리지 않고 다시 칠할 수 있게 분리
  R.styleObj = function (el, o) {
    var s = o.style || {}, st = el.style;
    st.position = 'absolute'; st.left = o.x + 'px'; st.top = o.y + 'px'; st.width = o.w + 'px'; st.height = o.h + 'px';
    st.transform = o.rot ? 'rotate(' + o.rot + 'deg)' : '';
    st.opacity = o.opacity == null ? '' : o.opacity;
    st.boxSizing = 'border-box';
    if (o.type === 'text' || o.type === 'shape') {
      var line = o.type === 'shape' && o.shape === 'line';
      st.background = line ? '' : R.col(s.fill) || '';
      st.border = !line && s.stroke && s.strokeWidth ? s.strokeWidth + 'px ' + (s.dash ? 'dashed' : 'solid') + ' ' + R.col(s.stroke) : '';
      st.borderRadius = o.shape === 'ellipse' ? '50%' : (s.radius ? s.radius + 'px' : '');
      st.boxShadow = line ? '' : shadow(s.shadow);
      st.display = 'flex'; st.flexDirection = 'column';
      st.justifyContent = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[s.valign || (o.type === 'shape' ? 'middle' : 'top')];
      st.padding = (s.padding == null ? (o.type === 'shape' ? 12 : 4) : s.padding) + 'px';
      st.fontFamily = R.font(s.font || 'var:body');
      st.fontSize = (s.size || 24) + 'px';
      st.fontWeight = s.weight || '';
      st.fontStyle = s.italic ? 'italic' : '';
      st.textDecoration = s.underline ? 'underline' : '';
      st.color = R.col(s.color || 'var:text');
      st.textAlign = s.align || (o.type === 'shape' ? 'center' : 'left');
      st.lineHeight = s.lineHeight || 1.4;
      st.letterSpacing = s.letterSpacing ? s.letterSpacing + 'em' : '';
      st.overflow = 'visible'; st.wordBreak = 'keep-all'; st.overflowWrap = 'anywhere';
    } else if (o.type === 'image') {
      st.overflow = 'hidden'; st.borderRadius = s.radius ? s.radius + 'px' : '';
      st.border = s.stroke && s.strokeWidth ? s.strokeWidth + 'px solid ' + R.col(s.stroke) : '';
      st.boxShadow = shadow(s.shadow);
    } else if (o.type === 'table') {
      st.fontFamily = R.font(s.font || 'var:body'); st.fontSize = (s.size || 20) + 'px'; st.color = R.col(s.color || 'var:text');
    }
  };

  function renderText(el, o) {
    var t = document.createElement('div');
    t.className = 'he-text';
    t.appendChild(R.clean(o.text || ''));
    el.appendChild(t);
  }
  function renderLine(el, o) {
    var s = o.style || {}, ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
    svg.setAttribute('viewBox', '0 0 ' + Math.max(1, o.w) + ' ' + Math.max(1, o.h)); svg.setAttribute('preserveAspectRatio', 'none');
    svg.style.position = 'absolute'; svg.style.inset = '0'; svg.style.overflow = 'visible';
    var l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', 0); l.setAttribute('x2', o.w);
    l.setAttribute('y1', o.flip ? o.h : 0); l.setAttribute('y2', o.flip ? 0 : o.h);
    l.setAttribute('stroke', R.col(s.stroke || 'var:text') || '#000');
    l.setAttribute('stroke-width', s.strokeWidth || 3);
    if (s.dash) l.setAttribute('stroke-dasharray', (s.strokeWidth || 3) * 3);
    l.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.appendChild(l); el.appendChild(svg);
  }
  function renderImage(el, o, doc) {
    var img = document.createElement('img'), c = o.crop;
    img.src = R.assetURL(o.src, doc); img.alt = o.alt || ''; img.draggable = false;
    img.style.position = 'absolute'; img.style.display = 'block';
    if (c && (c.l || c.t || c.r || c.b)) {
      var fw = 1 - (c.l || 0) - (c.r || 0), fh = 1 - (c.t || 0) - (c.b || 0);
      img.style.width = (100 / fw) + '%'; img.style.height = (100 / fh) + '%';
      img.style.left = (-(c.l || 0) / fw * 100) + '%'; img.style.top = (-(c.t || 0) / fh * 100) + '%';
      img.style.objectFit = 'fill';
    } else {
      img.style.left = '0'; img.style.top = '0'; img.style.width = '100%'; img.style.height = '100%';
      img.style.objectFit = o.fit || 'cover';
    }
    el.appendChild(img);
  }
  function renderTable(el, o) {
    var tb = o.table || { rows: [], colW: [] }, s = o.style || {};
    var t = document.createElement('table');
    t.className = 'he-table';
    t.style.width = '100%'; t.style.height = '100%'; t.style.borderCollapse = 'collapse'; t.style.tableLayout = 'fixed';
    var cg = document.createElement('colgroup'), sum = (tb.colW || []).reduce(function (a, b) { return a + b; }, 0) || 1;
    (tb.colW || []).forEach(function (w) { var c = document.createElement('col'); c.style.width = (w / sum * 100) + '%'; cg.appendChild(c); });
    t.appendChild(cg);
    var body = document.createElement('tbody');
    (tb.rows || []).forEach(function (row, r) {
      var tr = document.createElement('tr');
      if (tb.rowH && tb.rowH[r]) tr.style.height = tb.rowH[r] + 'px';
      row.forEach(function (cell, c) {
        if (!cell || cell.hidden) return;
        var td = document.createElement('td'), cs = cell.style || {};
        td.dataset.r = r; td.dataset.c = c;
        if (cell.rs > 1) td.rowSpan = cell.rs;
        if (cell.cs > 1) td.colSpan = cell.cs;
        var bd = (s.strokeWidth == null ? 1 : s.strokeWidth) + 'px solid ' + (R.col(s.stroke || 'var:line') || '#ccc');
        if (s.border === 'rows') { td.style.borderTop = bd; td.style.borderBottom = bd; }  // 가로줄만
        else td.style.border = bd;
        td.style.padding = (s.padding == null ? 8 : s.padding) + 'px';
        td.style.verticalAlign = cs.valign || 'middle';
        td.style.textAlign = cs.align || s.align || 'left';
        var fill = cs.fill || (r === 0 && s.headerFill ? s.headerFill : '');
        if (fill) td.style.background = R.col(fill);
        if (cs.color || (r === 0 && s.headerColor)) td.style.color = R.col(cs.color || s.headerColor);
        if (cs.weight || (r === 0 && s.headerFill)) td.style.fontWeight = cs.weight || 700;
        if (cs.size) td.style.fontSize = cs.size + 'px';
        td.appendChild(R.clean(cell.text || ''));
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    t.appendChild(body); el.appendChild(t);
  }
  // 묶음 HTML 안의 asset:ID 를 문서 자산(data URL)으로 바꿔 넣는다. 문서에 없는 ID 는 그대로 둔다
  R.htmlAssets = function (html, doc) {
    var a = doc && doc.assets;
    return a ? String(html || '').replace(/asset:([A-Za-z0-9_-]+)/g, function (m, id) { return a[id] || m; }) : (html || '');
  };
  function renderHTML(el, o, doc) {
    // 가져온 HTML 중 통째로 둔 묶음: 격리된 틀(sandbox, 같은 출처 아님)에서 실행
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-forms');
    f.setAttribute('allow', 'clipboard-write');
    f.setAttribute('srcdoc', R.htmlAssets(o.html, doc));
    f.setAttribute('title', o.alt || 'HTML 묶음');
    f.style.border = '0'; f.style.width = (o.srcW || o.w) + 'px'; f.style.height = (o.srcH || o.h) + 'px';
    f.style.transformOrigin = '0 0'; f.style.position = 'absolute'; f.style.left = '0'; f.style.top = '0';
    // clip: 원본 화면(srcW×srcH) 중 {x,y,w,h} 부분만 이 상자에 맞춰 보인다(누르는 칸을 원본 그대로 살려 둘 때)
    var c = o.clip, sx = 1, sy = 1;
    if (c && c.w && c.h) { sx = o.w / c.w; sy = o.h / c.h; f.style.left = (-c.x * sx) + 'px'; f.style.top = (-c.y * sy) + 'px'; }
    else if (o.srcW && o.srcH) { sx = o.w / o.srcW; sy = o.h / o.srcH; }
    if (sx !== 1 || sy !== 1) f.style.transform = 'scale(' + sx + ',' + sy + ')';
    el.style.overflow = 'hidden';
    el.appendChild(f);
  }

  // 객체 하나 → 요소
  R.renderObj = function (o, doc) {
    var el = document.createElement('div');
    el.className = 'he-obj he-' + o.type + (o.shape ? ' he-shape-' + o.shape : '');
    el.dataset.id = o.id;
    R.styleObj(el, o);
    if (o.type === 'text') renderText(el, o);
    else if (o.type === 'shape') { if (o.shape === 'line') renderLine(el, o); else renderText(el, o); }
    else if (o.type === 'image') renderImage(el, o, doc);
    else if (o.type === 'table') renderTable(el, o);
    else if (o.type === 'html') renderHTML(el, o, doc);
    else if (o.type === 'group') (o.children || []).forEach(function (c) { el.appendChild(R.renderObj(c, doc)); });
    return el;
  };

  // 장 하나를 host 안에 그린다. 반환: 장 요소
  R.renderSlide = function (slide, doc, host) {
    var size = (doc && doc.size) || { w: 1280, h: 720 };
    var el = document.createElement('div');
    el.className = 'he-slide';
    el.style.position = 'relative'; el.style.width = size.w + 'px'; el.style.height = size.h + 'px'; el.style.overflow = 'hidden';
    R.applyTheme(el, doc && doc.theme);
    el.style.background = R.col(slide.bg || 'var:bg') || '#fff';
    if (slide.bgImage) {
      el.style.backgroundImage = 'url("' + R.assetURL(slide.bgImage, doc).replace(/"/g, '%22') + '")';
      el.style.backgroundSize = 'cover'; el.style.backgroundPosition = 'center';
    }
    el.style.fontFamily = 'var(--f-body)'; el.style.color = 'var(--c-text)';
    (slide.objects || []).forEach(function (o) { if (!o.hidden) el.appendChild(R.renderObj(o, doc)); });
    if (host) { host.textContent = ''; host.appendChild(el); }
    return el;
  };

  R.BASE_CSS = '.he-slide *{box-sizing:border-box}.he-text{width:100%;outline:none;white-space:pre-wrap}.he-text p,.he-text div{margin:0}.he-text ul,.he-text ol{margin:0;padding-left:1.2em}.he-table td{overflow:hidden;word-break:keep-all;overflow-wrap:anywhere}.he-obj img{user-select:none}';
  g.HERender = R;
})(window);
