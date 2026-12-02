// 저장한 HTML 파일을 열면 도는 발표 보기: 화면에 맞춰 한 장씩, ←/→·스페이스·누르기로 넘김, F 전체 화면, 인쇄하면 장마다 한 쪽
(function () {
  'use strict';
  var R = window.HERender, tag = document.getElementById('he-doc');
  if (!R || !tag) return;
  var doc = JSON.parse(tag.textContent), size = doc.size || { w: 1280, h: 720 };
  var st = document.createElement('style'); st.textContent = R.BASE_CSS + '@page{size:' + size.w + 'px ' + size.h + 'px;margin:0}'; document.head.appendChild(st);
  var deck = document.createElement('div'); deck.id = 'he-deck'; document.body.appendChild(deck);
  var pages = doc.slides.map(function (s, i) {
    var p = document.createElement('div'); p.className = 'he-page'; p.dataset.i = i;
    p.appendChild(R.renderSlide(s, doc, null)); deck.appendChild(p); return p;
  });
  var bar = document.createElement('div'); bar.id = 'he-bar';
  bar.innerHTML = '<button data-a="prev" title="이전(←)">‹</button><span id="he-num"></span><button data-a="next" title="다음(→)">›</button><button data-a="full" title="전체 화면(F)">⛶</button>';
  document.body.appendChild(bar);
  var cur = Math.max(0, Math.min(pages.length - 1, (parseInt(location.hash.slice(1), 10) || 1) - 1));
  function fit() {
    var sc = Math.min(innerWidth / size.w, innerHeight / size.h);
    pages.forEach(function (p) {
      var sl = p.firstChild; sl.style.transformOrigin = '0 0'; sl.style.transform = 'scale(' + sc + ')';
      p.style.width = size.w * sc + 'px'; p.style.height = size.h * sc + 'px';
    });
  }
  function show(i) {
    cur = Math.max(0, Math.min(pages.length - 1, i));
    pages.forEach(function (p, k) { p.classList.toggle('on', k === cur); });
    document.getElementById('he-num').textContent = (cur + 1) + ' / ' + pages.length;
    history.replaceState(null, '', '#' + (cur + 1));
  }
  function full() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }
  addEventListener('keydown', function (e) {
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); show(cur + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(cur - 1); }
    else if (e.key === 'Home') show(0); else if (e.key === 'End') show(pages.length - 1);
    else if (e.key === 'f' || e.key === 'F') full();
  });
  bar.addEventListener('click', function (e) {
    var a = e.target.closest('button'); if (!a) return;
    if (a.dataset.a === 'prev') show(cur - 1); else if (a.dataset.a === 'next') show(cur + 1); else full();
  });
  deck.addEventListener('click', function (e) {
    if (e.target.closest('a,iframe,button,td')) return;
    show(cur + (e.clientX < innerWidth / 3 ? -1 : 1));
  });
  // 장 안 링크(#5 등)를 누르면 그 장으로 옮긴다
  addEventListener('hashchange', function () { var n = parseInt(location.hash.slice(1), 10); if (n) show(n - 1); });
  addEventListener('resize', fit);
  addEventListener('beforeprint', function () { pages.forEach(function (p) { p.firstChild.style.transform = ''; p.style.width = ''; p.style.height = ''; }); });
  addEventListener('afterprint', fit);
  fit(); show(cur);
})();
