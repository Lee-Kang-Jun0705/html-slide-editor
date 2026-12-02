// 가져오기 측정 스크립트: 가져온 HTML 을 띄운 격리 틀(sandbox, 다른 출처) 맨 앞에 넣어 돈다
// 아래 함수들은 이 모듈에서 실행되지 않고, 글로 바꿔(toString) 틀 안에 심는다. 그래서 모듈 바깥 이름을 쓰지 않는다
// 하는 일: ① 페이지 스크립트보다 먼저 addEventListener 를 감싸 누르는 칸 표시 ② 덱 찾기·장 넘기기 ③ 화면 위치·계산된 스타일 재기
// ④ 누를 수 있는 것을 실제로 눌러 보고(MutationObserver) 바뀌는 범위로 「살릴 칸」 정하기. 결과는 MessagePort 로 돌려준다

function imBoot(S, TOKEN) {
  S.T = TOKEN; S.hooked = new Map(); S.delegated = 0;
  imHook(S);
  var sent = false;
  function ready() {
    if (sent) return; sent = true;
    var f = document.fonts ? document.fonts.ready : Promise.resolve();
    f.then(function () { return imWait(400); }).then(imRaf).then(function () { window.parent.postMessage({ imReady: TOKEN }, '*'); });
  }
  if (document.readyState === 'complete') setTimeout(ready, 0); else S.add.call(window, 'load', ready);
  setTimeout(ready, 9000);
  S.add.call(window, 'message', function (e) {
    if (!e.data || e.data.imPort !== TOKEN || !e.ports || !e.ports[0]) return;
    var port = e.ports[0];
    port.onmessage = function (ev) { imServe(S, port, ev.data); };
  });
}

// 페이지 스크립트가 이벤트를 다는 요소를 기억한다(document·window 에 단 것은 「위임」으로 센다)
function imHook(S) {
  var P = EventTarget.prototype, orig = P.addEventListener;
  var EV = /^(click|dblclick|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|keydown|keyup|keypress|input|change|submit|contextmenu)$/;
  S.add = orig;
  P.addEventListener = function (type, fn, opt) {
    try {
      if (EV.test(type)) {
        if (this && this.nodeType === 1 && this !== document.body && this !== document.documentElement) {
          var s = S.hooked.get(this); if (!s) S.hooked.set(this, s = {}); s[type] = 1;
        } else S.delegated++;
      }
    } catch (e) { /* 표시 실패는 무시 */ }
    return orig.call(this, type, fn, opt);
  };
}

function imServe(S, port, msg) {
  var fn = { info: imInfo, slide: imSlide, page: imPage, region: imRegion }[msg.cmd];
  Promise.resolve().then(function () { if (!fn) throw new Error('모르는 명령 ' + msg.cmd); return fn(S, msg.arg || {}); })
    .then(function (r) { port.postMessage({ id: msg.id, ok: true, r: r }); },
      function (e) { port.postMessage({ id: msg.id, ok: false, e: String((e && e.stack) || e) }); });
}

function imWait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function imRaf() {
  return new Promise(function (r) {
    var done = false, f = function () { if (!done) { done = true; r(); } };
    requestAnimationFrame(function () { requestAnimationFrame(f); }); setTimeout(f, 80);
  });
}
// 원본 소스에 붙여 둔 번호(data-im-n). 스크립트가 만든 요소면 가까운 조상의 번호
function imN(el) {
  while (el && el.nodeType === 1) { var n = el.getAttribute('data-im-n'); if (n) return +n; el = el.parentElement; }
  return -1;
}
function imAlpha(c) {
  if (!c || c === 'transparent') return 0;
  var m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 1;
  var p = m[1].split(/[\s,\/]+/).filter(Boolean);
  return p.length > 3 ? parseFloat(p[3]) : 1;
}
function imShown(el) {
  var cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility !== 'visible') return false;
  var r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1;
}
function imUnion(rs) {
  var u = null;
  rs.forEach(function (r) {
    if (!u) u = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    else { u.left = Math.min(u.left, r.left); u.top = Math.min(u.top, r.top); u.right = Math.max(u.right, r.right); u.bottom = Math.max(u.bottom, r.bottom); }
  });
  if (u) { u.width = u.right - u.left; u.height = u.bottom - u.top; }
  return u;
}
function imStyle(S, css) {
  var st = document.getElementById('im-iso-m');
  if (!st) { st = document.createElement('style'); st.id = 'im-iso-m'; }
  (document.body || document.documentElement).appendChild(st);
  S.curCSS = css; st.textContent = css + (S.psCSS || '');
}

function imInfo(S) {
  window.scrollTo(0, 0);
  var b = getComputedStyle(document.body), h = getComputedStyle(document.documentElement);
  S.pageBg = imAlpha(b.backgroundColor) > 0 ? b.backgroundColor : imAlpha(h.backgroundColor) > 0 ? h.backgroundColor : 'rgb(255, 255, 255)';
  var d = imFindDeck(S);
  return {
    deck: d ? { count: d.els.length, pattern: d.pattern, active: d.active, ns: d.els.map(imN), display: d.display, tokens: d.tokens } : null,
    docW: document.documentElement.scrollWidth,
    docH: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
    bg: S.pageBg, title: document.title, delegated: S.delegated, vw: innerWidth, vh: innerHeight,
  };
}

// 덱 찾기: 같은 부모 아래 같은 태그·첫 class 로 3개 넘게 되풀이되고 화면 크기에 가까운 형제들
function imFindDeck(S) {
  var best = null, all = [document.body].concat([].slice.call(document.body.querySelectorAll('*')));
  all.forEach(function (p) {
    if (p.children.length < 3) return;
    var groups = {};
    [].forEach.call(p.children, function (c) {
      if (/^(SCRIPT|STYLE|TEMPLATE|LINK|META|BR|NOSCRIPT|LI|TR|TD|TH|OPTION|IMG|SVG|SPAN|A|B|I|P|EM|STRONG|BUTTON|H[1-6]|DT|DD)$/.test(c.tagName.toUpperCase())) return;
      var k = c.tagName + '.' + (c.classList[0] || '');
      (groups[k] = groups[k] || []).push(c);
    });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k]; if (g.length < 3) return;
      var sc = imDeckScore(g);
      if (sc.score > 0 && (!best || sc.score > best.score || (sc.score === best.score && g.length > best.els.length))) best = { els: g, score: sc.score, pattern: sc.pattern, active: sc.active };
    });
  });
  if (best) {
    var a = best.active >= 0 ? best.els[best.active] : null;
    best.display = a ? getComputedStyle(a).display : 'block';
    best.tokens = a ? [].filter.call(a.classList, function (c) { return /^(on|active|current|present|show|shown|visible|is-active|is-current|is-visible|selected|in|now)$/.test(c); }) : [];
  }
  S.deck = best;
  return best;
}
function imDeckScore(g) {
  var vw = innerWidth, vh = innerHeight, vis = [], big = 0, hsum = 0;
  g.forEach(function (el, i) {
    var cs = getComputedStyle(el), r = el.getBoundingClientRect();
    if (cs.display !== 'none' && cs.visibility === 'visible' && r.width > 1 && r.height > 1) {
      vis.push(i); hsum += r.height;
      if (r.width >= vw * 0.5 && r.height >= vh * 0.45) big++;
    }
  });
  var f = g[0], name = (typeof f.className === 'string' ? f.className : '') + ' ' + [].map.call(f.attributes, function (a) { return a.name; }).join(' ');
  var hint = (/(^|[\s_-])(slides?|page|step|scene|frame|s)([\s_-]|$)|data-slide|data-page/i.test(name) ? 2 : 0) + (/^(SECTION|ARTICLE)$/.test(f.tagName.toUpperCase()) ? 1 : 0);
  if (vis.length <= 2 && big >= 1 && g.length - vis.length >= g.length - 2) return { score: 10 + hint, pattern: 'one', active: vis[0] };
  var avg = vis.length ? hsum / vis.length : 0;
  if (big >= g.length * 0.8 && avg >= vh * 0.8 && avg <= vh * 1.7) return { score: 5 + hint, pattern: 'stack', active: -1 };
  if (vis.length === 0 && hint >= 2) return { score: 3 + hint, pattern: 'one', active: -1 };
  return { score: 0 };
}

function imActiveIdx(d) {
  for (var i = 0; i < d.els.length; i++) if (imShown(d.els[i])) return i;
  return -1;
}
function imKey(k) {
  if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
  ['keydown', 'keyup'].forEach(function (type) {
    document.body.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, keyCode: k === 'ArrowRight' ? 39 : 37, which: k === 'ArrowRight' ? 39 : 37, bubbles: true, cancelable: true }));
  });
}
// 장 i 로: 페이지 자체의 방향키로 넘겨 본다(페이지 스크립트 효과까지 반영). 안 되면 강제로 보이게
async function imNav(S, i) {
  var d = S.deck;
  if (d.pattern !== 'one' || S.navBroken) return 'force';
  var a = imActiveIdx(d), stuck = 0;
  while (a !== i && a >= 0 && stuck < 12) {
    imKey(a < i ? 'ArrowRight' : 'ArrowLeft'); await imRaf();
    var b = imActiveIdx(d);
    if (b === a) stuck++; else { stuck = 0; a = b; }
  }
  if (a !== i) { S.navBroken = true; return 'force'; }
  return 'key';
}
function imUnisolate(S) {
  [].forEach.call(document.querySelectorAll('[data-im-cur],[data-im-show]'), function (e) { e.removeAttribute('data-im-cur'); e.removeAttribute('data-im-show'); });
  imStyle(S, '');
}
// 한 장만 화면 왼쪽 위(0,0)에 고정하고 나머지는 보이지 않게(visibility — DOM 은 그대로 둔다)
function imIsolate(S, el, force) {
  var d = S.deck, pre = '';
  if (force) {
    d.els.forEach(function (e) { d.tokens.forEach(function (t) { e.classList.remove(t); }); });
    d.tokens.forEach(function (t) { el.classList.add(t); });
    el.removeAttribute('hidden'); el.setAttribute('data-im-show', '');
    pre = '[data-im-show]{display:' + d.display + '!important}';
    imStyle(S, pre);
  }
  var w = el.offsetWidth > 200 ? el.offsetWidth : 1280;
  el.setAttribute('data-im-cur', '');
  imStyle(S, pre + imIsoCSS('[data-im-cur]', w));
  el.scrollTop = 0; window.scrollTo(0, 0);
  return w;
}
function imIsoCSS(sel, w) {
  return sel + '{position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;width:' + w + 'px!important;max-width:none!important;visibility:visible!important;opacity:1!important;z-index:2147483647!important;transition:none!important;animation:none!important}' +
    sel + ' *{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}' +
    'body :not(' + sel + ',' + sel + ' *){visibility:hidden!important}html,body{overflow:hidden!important}';
}

async function imSlide(S, a) {
  var d = S.deck; if (!d) throw new Error('덱이 아님');
  imUnisolate(S);
  S.curI = a.i;
  var how = await imNav(S, a.i), el = d.els[a.i];
  var display = how === 'key' ? getComputedStyle(el).display : d.display;
  var w = imIsolate(S, el, how === 'force');
  if (document.fonts) await document.fonts.ready;
  await imRaf();
  var res = await imCollectRoot(S, el, a, true);
  res.nav = how; res.display = display; res.width = w; res.n = imN(el);
  return res;
}
async function imPage(S, a) {
  window.scrollTo(0, 0); S.curI = -1;
  var root = document.body;
  if (document.fonts) await document.fonts.ready;
  var res = await imCollectRoot(S, root, a, true, { left: 0, top: 0 });
  var de = document.documentElement;
  res.w = Math.max(de.scrollWidth, root.scrollWidth); res.h = Math.max(de.scrollHeight, root.scrollHeight);
  res.n = imN(root);
  return res;
}
// 살린 칸을 「객체로 풀기」: 이미 data-im-live 가 붙은 문서에서 그 칸만 잰다(눌러 보기 없음, 좌표는 틀 좌표)
async function imRegion(S, a) {
  var root = document.querySelector('[data-im-live]') || document.querySelector('[data-im-cur]') || document.body;
  if (document.fonts) await document.fonts.ready;
  await imRaf();
  S.curI = -1;
  return imCollectRoot(S, root, { probe: false, liveOff: true, keepRootBox: true }, false, { left: 0, top: 0 });
}

// 한 장(또는 페이지)을 잰다: 가상 요소를 진짜 요소로 바꿔 둔 뒤 정적 항목을 모으고, 눌러 보아 살릴 칸을 정한다
async function imCollectRoot(S, root, a, isDeck, origin) {
  var rr = root.getBoundingClientRect();
  S.ox = origin ? origin.left : rr.left; S.oy = origin ? origin.top : rr.top;
  S.rootBg = ''; S.keepRootBox = !!a.keepRootBox;
  imMaterialize(S, root);
  S.items = []; S.order = 0; S.root = root;
  var snap = new Map();
  [root].concat([].slice.call(root.querySelectorAll('*'))).forEach(function (e) { snap.set(e, e.getBoundingClientRect()); });
  S.snap = snap;
  var rootChars = ((root.innerText || '').replace(/\s+/g, '')).length;
  imWalk(S, root, 1, true);
  var items = S.items;
  var cand = a.liveOff ? [] : imCandidates(S, root);
  var clusters = a.probe ? await imProbe(S, root, cand) : imNoProbe(S, root, cand);
  var ovf = isDeck ? imOverflow(root, rr) : null;
  return imFinish(S, root, rr, items, clusters, ovf, rootChars);
}
function imOverflow(root, rr) {
  var sh = root.scrollHeight, ch = root.clientHeight;
  if (sh > ch + 4) return { scroll: true, h: sh };
  return null;
}

// ---------- 가상 요소(::before/::after)를 진짜 요소로 ----------
// 글자·장식이 가상 요소에 들어 있으면 재기 어렵다. 계산된 스타일을 그대로 옮긴 span 으로 바꾸고 원래 것은 끈다
function imMaterialize(S, root) {
  var css = [];
  [root].concat([].slice.call(root.querySelectorAll('*'))).forEach(function (el) {
    if (el.hasAttribute('data-im-psh') || /^(IMG|INPUT|SELECT|TEXTAREA|BR|HR|SVG|svg|IFRAME|VIDEO|CANVAS)$/.test(el.tagName)) return;
    var mark = '';
    ['before', 'after'].forEach(function (w) {
      var pcs = getComputedStyle(el, '::' + w), c = pcs.content;
      if (!c || c === 'none' || c === 'normal' || pcs.display === 'none') return;
      var sp = document.createElement('span');
      for (var i = 0; i < pcs.length; i++) { var p = pcs[i]; if (p !== 'content') sp.style.setProperty(p, pcs.getPropertyValue(p)); }
      sp.textContent = imContentText(c);
      sp.setAttribute('data-im-ps', w);
      if (w === 'before') el.insertBefore(sp, el.firstChild); else el.appendChild(sp);
      mark += w[0];
    });
    if (mark) { el.setAttribute('data-im-psh', mark.split('').join(' ')); }
  });
  S.psCSS = '[data-im-psh~="b"]::before{content:none!important;display:none!important}[data-im-psh~="a"]::after{content:none!important;display:none!important}';
  imStyle(S, S.curCSS || '');
}
// content 값에서 따옴표 안 글만 뽑는다(counter·attr·url 은 비움)
function imContentText(c) {
  var out = '', re = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g, m;
  while ((m = re.exec(c))) out += (m[1] != null ? m[1] : m[2]).replace(/\\([0-9a-fA-F]{1,6})\s?/g, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); }).replace(/\\(.)/g, '$1');
  return out;
}

// ---------- 색 ----------
// 계산된 색을 rgb()/rgba() 로(oklch 같은 새 꼴은 그림판에 칠해 읽는다)
function imRGB(c) {
  if (!c) return '';
  if (/^rgba?\([\d\s.,%]+\)$/.test(c)) return imAlpha(c) > 0 ? c : '';
  var cv = imRGB.cv || (imRGB.cv = document.createElement('canvas')); cv.width = cv.height = 1;
  var x = cv.getContext('2d', { willReadFrequently: true }); x.clearRect(0, 0, 1, 1); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1);
  var d = x.getImageData(0, 0, 1, 1).data;
  if (!d[3]) return '';
  return d[3] === 255 ? 'rgb(' + d[0] + ', ' + d[1] + ', ' + d[2] + ')' : 'rgba(' + d[0] + ', ' + d[1] + ', ' + d[2] + ', ' + (d[3] / 255).toFixed(3) + ')';
}
// 그라데이션 등 배경 그림 값에서 첫 색을 뽑는다(대강 칠하기)
function imFirstColor(bi) { var m = /(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}|oklch\([^)]*\)|oklab\([^)]*\)|hsla?\([^)]*\))/.exec(bi || ''); return m ? imRGB(m[1]) : ''; }

// ---------- 항목 모으기 ----------
function imRect(S, r) { return { x: Math.round((r.left - S.ox) * 10) / 10, y: Math.round((r.top - S.oy) * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; }
function imPush(S, el, item) {
  item.el = el; item.order = S.order++; item.z = imZ(el);
  S.items.push(item);
}
// 겹침 순서: 가장 가까운 위치 잡힌 조상의 z-index
function imZ(el) {
  for (var e = el; e && e !== S_root(e); e = e.parentElement) {
    var cs = getComputedStyle(e);
    if (cs.position !== 'static' && cs.zIndex !== 'auto') return +cs.zIndex || 0;
  }
  return 0;
}
function S_root(e) { return e.ownerDocument.body; }

// 요소 하나와 그 아래를 훑는다(그리는 순서 = 문서 순서)
function imWalk(S, el, depth, isRoot) {
  var cs = getComputedStyle(el), tag = el.tagName.toUpperCase();
  if (cs.display === 'none' || parseFloat(cs.opacity) <= 0.02 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META|HEAD)$/.test(tag)) return;
  var vis = cs.visibility === 'visible';
  if (vis && (!isRoot || S.keepRootBox)) imBox(S, el, cs);
  if (isRoot && !S.keepRootBox) S.rootBg = imRGB(cs.backgroundColor) || imFirstColor(cs.backgroundImage);
  if (/^(IMG|SVG|CANVAS|VIDEO|PICTURE|IFRAME|OBJECT|EMBED|AUDIO)$/.test(tag)) { if (vis) imMedia(S, el, cs, tag); return; }
  if (tag === 'TABLE' && vis && imTable(S, el, cs)) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) { if (vis) imControl(S, el, cs); return; }
  if (depth > 60) return;
  imChildren(S, el, cs);
}
// 자식들: 줄글(글·인라인 요소)은 묶어 글상자 하나로, 덩어리 요소는 다시 훑는다
function imChildren(S, el, cs) {
  var run = [];
  var flush = function () { if (run.length && cs.visibility === 'visible') imText(S, el, cs, run); run = []; };  // 숨긴 칸의 글은 빼고
  for (var n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) { run.push(n); continue; }
    if (n.nodeType !== 1) continue;
    if (imIsInline(n)) { imInlineGrad(S, n); run.push(n); continue; }
    flush(); imWalk(S, n, 1, false);
  }
  flush();
}
// 줄글 안 인라인 요소의 그라데이션 바탕(제목 형광 밑줄 등): 글상자 밑에 줄마다 그림으로 깐다
function imInlineGrad(S, n) {
  var cs = getComputedStyle(n), bi = cs.backgroundImage;
  if (cs.visibility === 'visible' && cs.display !== 'none' && bi && /gradient\(/.test(bi) && !/url\(/.test(bi)) imGradImg(S, n, cs, n.getBoundingClientRect(), parseFloat(cs.opacity));
}
function imIsInline(n) {
  var t = n.tagName.toUpperCase();
  if (/^(IMG|SVG|CANVAS|VIDEO|IFRAME|TABLE|INPUT|SELECT|TEXTAREA|BUTTON|OBJECT|EMBED|AUDIO|SCRIPT|STYLE|TEMPLATE)$/.test(t)) return t === 'SCRIPT' || t === 'STYLE' || t === 'TEMPLATE';
  var cs = getComputedStyle(n);
  if (cs.display === 'none') return true;
  if (cs.position === 'absolute' || cs.position === 'fixed' || cs.cssFloat !== 'none') return false;
  if (cs.display === 'inline') return !n.querySelector('img,svg,canvas,video,iframe,table,input,select,textarea,button');
  return false;
}

// 상자(배경·테두리·그림자)
function imBox(S, el, cs) {
  var r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
  var bg = imRGB(cs.backgroundColor), bi = cs.backgroundImage, shadow = imShadow(cs.boxShadow);
  var side = ['Top', 'Right', 'Bottom', 'Left'].map(function (k) {
    var w = parseFloat(cs['border' + k + 'Width']) || 0, st = cs['border' + k + 'Style'];
    return { w: st === 'none' || st === 'hidden' ? 0 : w, c: imRGB(cs['border' + k + 'Color']), st: st };
  });
  var uni = side.every(function (s) { return s.w === side[0].w && s.c === side[0].c && s.st === side[0].st; }) && side[0].w > 0 && side[0].c;
  var url = bi && bi !== 'none' && /url\(/.test(bi) ? /url\(["']?([^"')]+)["']?\)/.exec(bi)[1] : '';
  var grad = bi && bi !== 'none' && !url && /gradient\(/.test(bi);
  var rad = parseFloat(cs.borderTopLeftRadius) || 0, R = imRect(S, r), op = parseFloat(cs.opacity);
  // 그라데이션 바탕(점무늬·형광 밑줄·막대 아이콘)은 단색으로 바꾸면 모양이 사라지므로 바탕만 그린 그림으로 둔다(바탕색 포함)
  if (grad) imGradImg(S, el, cs, r, op);
  if ((bg && !grad) || uni || shadow) {
    var ell = rad >= Math.min(r.width, r.height) / 2 - 0.5 && Math.abs(r.width - r.height) < 2 && rad > 0;
    imPush(S, el, Object.assign(R, { k: 'box', fill: grad ? 'transparent' : bg, stroke: uni ? side[0].c : '', sw: uni ? side[0].w : 0, dash: uni && /dash|dot/.test(side[0].st), radius: Math.round(rad), ell: ell, shadow: shadow, opacity: op < 1 ? op : null }));
  }
  if (url) imPush(S, el, Object.assign(imRect(S, r), { k: 'img', src: url, fit: cs.backgroundSize === 'contain' ? 'contain' : 'cover', radius: Math.round(rad), opacity: op < 1 ? op : null, bgimg: true }));
  if (!uni) imSides(S, el, r, side);
}
// 그라데이션 바탕 → SVG 그림(foreignObject 안 div 에 같은 바탕·가림 규칙). 줄마다 끊기는 인라인(형광 밑줄)은 줄 상자마다 하나씩
var IM_BGP = ['background-color', 'background-image', 'background-size', 'background-position', 'background-repeat', 'background-origin', 'background-clip', 'border-radius', '-webkit-mask-image', '-webkit-mask-size', '-webkit-mask-position', '-webkit-mask-repeat'];
function imGradImg(S, el, cs, r, op) {
  var css = IM_BGP.map(function (p) { return p + ':' + cs.getPropertyValue(p); }).join(';').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  var rs = cs.display === 'inline' ? [].slice.call(el.getClientRects()) : [r];
  rs.forEach(function (q) {
    if (q.width < 1 || q.height < 1) return;
    var w = Math.round(q.width * 10) / 10, h = Math.round(q.height * 10) / 10;
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:' + w + 'px;height:' + h + 'px;' + css + '"></div></foreignObject></svg>';
    imPush(S, el, Object.assign(imRect(S, q), { k: 'img', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), fit: 'fill', radius: 0, opacity: op < 1 ? op : null, grad: true }));
  });
}
// 한쪽 테두리(왼쪽 색 막대·아래 줄)는 얇은 사각형으로
function imSides(S, el, r, side) {
  var L = r.left, T = r.top, W = r.width, H = r.height;
  var box = [[L, T, W, side[0].w], [L + W - side[1].w, T, side[1].w, H], [L, T + H - side[2].w, W, side[2].w], [L, T, side[3].w, H]];
  side.forEach(function (s, i) {
    if (s.w < 0.5 || !s.c) return;
    var b = box[i]; imPush(S, el, Object.assign(imRect(S, { left: b[0], top: b[1], width: b[2], height: b[3] }), { k: 'side', fill: s.c, dash: /dash|dot/.test(s.st) }));
  });
}
function imShadow(v) {
  if (!v || v === 'none') return 0;
  var m = /(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(v);
  return m ? Math.round(parseFloat(m[3])) : 0;
}

// ---------- 글 ----------
function imEsc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function imFam(f) { return String(f || '').split(',')[0].trim().replace(/^["']|["']$/g, ''); }
// 줄글 묶음 하나 → 글상자 항목
function imText(S, el, cs, nodes) {
  var pre = /^(pre|pre-wrap|break-spaces|pre-line)$/.test(cs.whiteSpace);
  var html = nodes.map(function (n) { return imInline(n, cs, pre); }).join('');
  if (!pre) html = html.replace(/^\s+|\s+$/g, '');
  var plain = html.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/g, '_').replace(/\s+/g, '');
  if (!plain) return;
  var rg = document.createRange(); rg.setStartBefore(nodes[0]); rg.setEndAfter(nodes[nodes.length - 1]);
  var rs = [].filter.call(rg.getClientRects(), function (r) { return r.width > 0.5 && r.height > 0.5; });
  var u = imUnion(rs); if (!u) return;
  var mark = imMarker(el, cs, nodes); if (mark) html = mark + html;
  var size = parseFloat(cs.fontSize) || 16, lh = cs.lineHeight === 'normal' ? 1.2 : (parseFloat(cs.lineHeight) || size * 1.2) / size;
  var al = { start: 'left', left: 'left', center: 'center', right: 'right', end: 'right', justify: 'left', '-webkit-center': 'center' }[cs.textAlign] || 'left';
  if (cs.direction === 'rtl' && cs.textAlign === 'start') al = 'right';
  var R = imRect(S, u);
  // 글머리는 글 앞에 붙였으니 그 폭만큼 상자를 왼쪽으로 넓힌다(안 넓히면 폭이 모자라 줄이 꺾여 다음 항목과 겹침)
  if (mark) { var mw = imTextW(mark, cs); R.x -= mw; R.w += mw; }
  R.w = Math.ceil(R.w + 3); if (al === 'center') R.x -= 1.5; else if (al === 'right') R.x -= 3;
  imPush(S, el, Object.assign(R, { k: 'text', html: html, chars: plain.length, pre: pre,
    st: { font: imFam(cs.fontFamily), size: Math.round(size * 10) / 10, weight: +cs.fontWeight || 400, italic: cs.fontStyle === 'italic', color: imRGB(cs.color) || 'rgb(0, 0, 0)', align: al,
      lineHeight: Math.round(lh * 100) / 100, letterSpacing: cs.letterSpacing === 'normal' ? 0 : Math.round(parseFloat(cs.letterSpacing) / size * 1000) / 1000,
      underline: /underline/.test(cs.textDecorationLine), strike: /line-through/.test(cs.textDecorationLine) } }));
}
// 목록 글머리(::marker)는 가상 요소로 못 바꾸므로 글 앞에 붙인다
function imMarker(el, cs, nodes) {
  if (cs.display !== 'list-item' || nodes[0] !== imFirstReal(el)) return '';
  var t = cs.listStyleType;
  if (t === 'none' || cs.listStyleImage !== 'none') return '';
  if (/decimal|number/.test(t)) {
    var i = 1, p = el.parentElement, st = p && p.tagName === 'OL' && p.hasAttribute('start') ? +p.getAttribute('start') : 1;
    for (var s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === 'LI') i++;
    return (st + i - 1) + '. ';
  }
  return ({ circle: '◦ ', square: '▪ ' }[t] || '• ');
}
// 글자 폭(그 요소 글꼴로). 화면 확대와 무관한 CSS px
var IM_CV = null;
function imTextW(s, cs) {
  IM_CV = IM_CV || document.createElement('canvas').getContext('2d');
  IM_CV.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  return IM_CV.measureText(s).width;
}
function imFirstReal(el) { for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim())) return n; return null; }
// 인라인 내용 → 허용 목록 HTML(바탕과 다른 글꼴 꾸밈만 span style 로)
function imInline(n, base, pre) {
  if (n.nodeType === 3) {
    var v = n.nodeValue;
    if (!pre) v = v.replace(/[\t\n\r ]+/g, ' ');
    return imEsc(v);
  }
  if (n.nodeType !== 1) return '';
  var tag = n.tagName.toUpperCase();
  if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(tag)) return '';
  if (tag === 'BR') return '<br>';
  var cs = getComputedStyle(n);
  if (cs.display === 'none' || cs.visibility === 'hidden') return '';
  var inner = ''; for (var c = n.firstChild; c; c = c.nextSibling) inner += imInline(c, cs, pre);
  var st = imDiffStyle(cs, base);
  if (tag === 'A' && /^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) return '<a href="' + imEsc(n.getAttribute('href')).replace(/"/g, '&quot;') + '"' + (st ? ' style="' + st + '"' : '') + '>' + inner + '</a>';
  if (tag === 'SUB' || tag === 'SUP') return '<' + tag.toLowerCase() + '>' + inner + '</' + tag.toLowerCase() + '>';
  return st ? '<span style="' + st + '">' + inner + '</span>' : inner;
}
function imDiffStyle(cs, base) {
  var o = [];
  var col = imRGB(cs.color); if (col && col !== imRGB(base.color)) o.push('color:' + col);
  var bg = imRGB(cs.backgroundColor); if (bg) o.push('background-color:' + bg);
  if (cs.fontWeight !== base.fontWeight) o.push('font-weight:' + cs.fontWeight);
  if (cs.fontStyle !== base.fontStyle) o.push('font-style:' + cs.fontStyle);
  if (cs.fontSize !== base.fontSize) o.push('font-size:' + cs.fontSize);
  // 글 상자 줄 간격은 바깥 블록 비율이라 큰 글자에 그대로 곱하면 줄이 벌어진다 → 원래 px 줄 간격을 적는다
  if ((cs.fontSize !== base.fontSize || cs.lineHeight !== base.lineHeight) && cs.lineHeight !== 'normal') o.push('line-height:' + cs.lineHeight);
  if (imFam(cs.fontFamily) !== imFam(base.fontFamily)) o.push("font-family:'" + imFam(cs.fontFamily).replace(/['";{}]/g, '') + "'");
  var d = cs.textDecorationLine; if (d !== base.textDecorationLine && d !== 'none') o.push('text-decoration:' + d);
  if (cs.letterSpacing !== base.letterSpacing && cs.letterSpacing !== 'normal') o.push('letter-spacing:' + cs.letterSpacing);
  return o.join(';');
}

// ---------- 그림·표·입력 칸 ----------
function imMedia(S, el, cs, tag) {
  var r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
  var src = '', fit = { contain: 'contain', fill: 'fill', 'scale-down': 'contain', none: 'contain' }[cs.objectFit] || 'cover';
  if (tag === 'IMG' || tag === 'PICTURE') { var im = tag === 'IMG' ? el : el.querySelector('img'); if (!im || !im.naturalWidth) { S.missing = (S.missing || 0) + 1; return; } src = im.currentSrc || im.src; if (tag === 'IMG' && cs.objectFit === 'fill') fit = 'fill'; }
  else if (tag === 'SVG') src = imSVG(el, cs);
  else if (tag === 'CANVAS') { try { src = el.toDataURL('image/png'); } catch (e) { src = ''; } }
  else if (tag === 'VIDEO' && el.poster) src = el.poster;
  if (!src) return;
  if (tag === 'IMG' && cs.objectFit === 'fill') fit = 'fill';
  var op = parseFloat(cs.opacity);
  imPush(S, el, Object.assign(imRect(S, r), { k: 'img', src: src, fit: fit, radius: Math.round(parseFloat(cs.borderTopLeftRadius) || 0), opacity: op < 1 ? op : null }));
}
// 문서 안 SVG → 그림 주소(바깥 CSS 로 칠한 색을 요소마다 옮겨 적는다)
function imSVG(el, cs) {
  var cl = el.cloneNode(true), a = [el].concat([].slice.call(el.querySelectorAll('*'))), b = [cl].concat([].slice.call(cl.querySelectorAll('*')));
  a.forEach(function (o, i) {
    var c = getComputedStyle(o), t = b[i];
    ['fill', 'stroke', 'stroke-width', 'opacity', 'stroke-linecap', 'stroke-linejoin', 'font-size', 'font-family', 'font-weight'].forEach(function (p) { var v = c.getPropertyValue(p); if (v) t.style.setProperty(p, v); });
    t.style.setProperty('color', c.color);
  });
  var r = el.getBoundingClientRect();
  cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); cl.setAttribute('width', r.width); cl.setAttribute('height', r.height);
  imDefs(el, cl);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(cl));
}
// SVG 가 문서 다른 곳의 정의(<use href="#i-folder"> 의 symbol, url(#grad) 의 gradient·clipPath·mask·filter·marker)를
// 가리키면 그 정의를 복사해 그림 안 <defs> 에 넣는다(그림 주소로 떼어 내면 문서 쪽 정의가 안 보이므로). 정의 안의 참조도 따라간다
function imDefs(el, cl) {
  var doc = el.ownerDocument, NS = 'http://www.w3.org/2000/svg', XL = 'http://www.w3.org/1999/xlink', defs = null, seen = {};
  var refs = function (n) {
    var out = [], all = [n].concat([].slice.call(n.querySelectorAll('*')));
    all.forEach(function (e) {
      var h = e.getAttribute('href') || e.getAttributeNS(XL, 'href') || '';
      if (h.charAt(0) === '#') out.push(h.slice(1));
      [].forEach.call(e.attributes, function (a) { var re = /url\(\s*['"]?#([^'")\s]+)/g, m; while ((m = re.exec(a.value))) out.push(m[1]); });
    });
    return out;
  };
  var has = function (id) { try { return !!cl.querySelector('#' + CSS.escape(id)); } catch (e) { return true; } };
  var todo = refs(cl);
  while (todo.length) {
    var id = todo.shift(); if (seen[id] || has(id)) continue; seen[id] = 1;
    var src = doc.getElementById(id); if (!src || src.namespaceURI !== NS) continue;
    if (!defs) { defs = doc.createElementNS(NS, 'defs'); cl.insertBefore(defs, cl.firstChild); }
    var c = src.cloneNode(true); defs.appendChild(c);
    todo = todo.concat(refs(c));
  }
}
// 입력 칸(살린 칸으로 못 둔 경우): 값이나 안내 글만 글상자로
function imControl(S, el, cs) {
  var v = el.tagName === 'SELECT' ? (el.options[el.selectedIndex] || {}).text : (el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '☑' : '☐') : el.value || el.placeholder);
  if (!v) return;
  var r = el.getBoundingClientRect();
  imPush(S, el, Object.assign(imRect(S, r), { k: 'text', html: imEsc(String(v)), chars: String(v).replace(/\s+/g, '').length,
    st: { font: imFam(cs.fontFamily), size: parseFloat(cs.fontSize) || 16, weight: +cs.fontWeight || 400, color: imRGB(cs.color) || 'rgb(0, 0, 0)', align: 'left', lineHeight: 1.2, letterSpacing: 0 } }));
}

// 표: 행·열 병합(rowspan/colspan)을 칸 격자로 펼친다
function imTable(S, tb, cs) {
  var trs = [].slice.call(tb.rows); if (!trs.length) return false;
  var grid = [], cells = [];
  trs.forEach(function (tr, r) {
    grid[r] = grid[r] || []; var c = 0;
    [].forEach.call(tr.cells, function (td) {
      while (grid[r][c]) c++;
      var rs = Math.max(1, td.rowSpan || 1), csn = Math.max(1, td.colSpan || 1);
      for (var i = 0; i < rs && r + i < trs.length; i++) { grid[r + i] = grid[r + i] || []; for (var j = 0; j < csn; j++) grid[r + i][c + j] = i || j ? 'h' : td; }
      cells.push({ td: td, r: r, c: c, rs: rs, cs: csn }); c += csn;
    });
  });
  var nc = Math.max.apply(null, grid.map(function (g) { return g.length; }));
  var colW = imColW(cells, nc), first = cells[0].td, fcs = getComputedStyle(first);
  var rows = grid.map(function (g) { var a = []; for (var c = 0; c < nc; c++) a.push(g[c] && g[c] !== 'h' ? null : { text: '', hidden: true }); return a; });
  var chars = 0, base = cs;
  cells.forEach(function (x) {
    var ccs = getComputedStyle(x.td), html = imCellHTML(x.td, ccs);
    chars += html.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/g, '_').replace(/\s+/g, '').length;
    var st = { fill: imRGB(ccs.backgroundColor) || imRGB(getComputedStyle(x.td.parentElement).backgroundColor) || '', color: imRGB(ccs.color), weight: +ccs.fontWeight >= 600 ? 700 : 0,
      size: ccs.fontSize !== base.fontSize ? parseFloat(ccs.fontSize) : 0, align: { center: 'center', right: 'right', end: 'right' }[ccs.textAlign] || 'left', valign: { top: 'top', bottom: 'bottom' }[ccs.verticalAlign] || 'middle' };
    Object.keys(st).forEach(function (k) { if (!st[k]) delete st[k]; });
    rows[x.r][x.c] = { text: html, style: st }; if (x.rs > 1) rows[x.r][x.c].rs = x.rs; if (x.cs > 1) rows[x.r][x.c].cs = x.cs;
  });
  rows.forEach(function (row) { for (var c = 0; c < nc; c++) if (!row[c]) row[c] = { text: '', hidden: true }; });
  var r = tb.getBoundingClientRect(), bw = parseFloat(fcs.borderBottomWidth) || parseFloat(fcs.borderTopWidth) || 0;
  imPush(S, tb, Object.assign(imRect(S, r), { k: 'table', rows: rows, colW: colW, rowH: trs.map(function (tr) { return Math.round(tr.getBoundingClientRect().height); }), chars: chars,
    st: { font: imFam(cs.fontFamily), size: parseFloat(cs.fontSize) || 16, color: imRGB(cs.color), stroke: imRGB(fcs.borderBottomColor) || imRGB(fcs.borderTopColor), sw: bw, padding: Math.round(parseFloat(fcs.paddingLeft) || 0),
      rowsOnly: !(parseFloat(fcs.borderLeftWidth) || parseFloat(fcs.borderRightWidth)) } }));
  return true;
}
// 열 너비: 한 칸짜리 칸들의 너비로, 비면 고르게
function imColW(cells, nc) {
  var w = []; for (var i = 0; i < nc; i++) w.push(0);
  cells.forEach(function (x) { if (x.cs === 1) w[x.c] = Math.max(w[x.c], x.td.getBoundingClientRect().width); });
  cells.forEach(function (x) {
    if (x.cs === 1) return;
    var have = 0, miss = []; for (var i = 0; i < x.cs; i++) { if (w[x.c + i]) have += w[x.c + i]; else miss.push(x.c + i); }
    var rest = x.td.getBoundingClientRect().width - have; miss.forEach(function (c) { w[c] = Math.max(1, rest / miss.length); });
  });
  var avg = w.reduce(function (a, b) { return a + b; }, 0) / (w.filter(Boolean).length || 1) || 1;
  return w.map(function (v) { return Math.round(v || avg); });
}
// 칸 안 내용: 덩어리 요소 사이는 줄바꿈으로
function imCellHTML(td, ccs) {
  var pre = /^pre/.test(ccs.whiteSpace), out = [];
  (function walk(el, base) {
    var run = '';
    for (var n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 1 && !imIsInline(n) && !/^(IMG|SVG)$/i.test(n.tagName)) { if (run.trim()) out.push(run.trim()); run = ''; walk(n, getComputedStyle(n)); continue; }
      run += imInline(n, ccs, pre);
    }
    if (run.trim()) out.push(run.trim());
  })(td, ccs);
  return out.join('<br>');
}

// ---------- 누르면 바뀌는 칸 찾기 ----------
var IM_CAND = 'button,a[href],input,select,textarea,summary,details,label,[onclick],[oninput],[onchange],[role=button],[role=tab],[role=switch],[role=checkbox],[role=slider],[contenteditable],video,audio,iframe';
function imCandidates(S, root) {
  var out = [];
  [].forEach.call(root.querySelectorAll('*'), function (el) {
    var m = el.matches(IM_CAND), hk = S.hooked.has(el);
    var ptr = !m && !hk && S.delegated > 0 && getComputedStyle(el).cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer');
    if ((m || hk || ptr) && imShown(el)) out.push(el);
  });
  return out.slice(0, 200);
}
// 눌러 볼 필요 없이 원래 누르는 칸: 입력 칸·펼침 칸·영상·끼운 문서
function imAutoLive(el) {
  var t = el.tagName.toUpperCase();
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(t)) return el.type === 'hidden' ? null : (el.closest('label') || el);
  if (t === 'LABEL' && el.querySelector('input,select,textarea')) return el;
  if (t === 'DETAILS') return el;
  if (t === 'SUMMARY') return el.closest('details') || el;
  if (/^(VIDEO|AUDIO|IFRAME)$/.test(t) || el.isContentEditable) return el;
  return null;
}
async function imProbe(S, root, cand) {
  var found = [], nav = 0;
  var block = function (e) { var a = e.target && e.target.closest && e.target.closest('a[href]'); if (a) e.preventDefault(); };
  var nosub = function (e) { e.preventDefault(); };
  S.add.call(window, 'click', block, true); S.add.call(window, 'submit', nosub, true);
  try {
    for (var k = 0; k < cand.length; k++) {
      var el = cand[k];
      if (!root.contains(el) || found.some(function (f) { return f.el.contains(el); })) continue;
      var auto = imAutoLive(el);
      if (auto) { found.push({ el: auto, kind: 'control', extra: [] }); continue; }
      var r = await imTry(S, root, el);
      if (r === 'nav') nav++; else if (r) found.push(r);
    }
  } finally { window.removeEventListener('click', block, true); window.removeEventListener('submit', nosub, true); }
  S.navButtons = nav;
  return imMerge(S, root, found);
}
// 하나를 실제로 눌러 보고 바뀐 요소들을 모은다. 장이 넘어가면 돌아오고 'nav'
async function imTry(S, root, el) {
  var changed = [], hash = location.hash;
  var take = function (recs) { recs.forEach(function (r) { imRec(changed, r); }); };
  var mo = new MutationObserver(take);
  mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  try { el.click(); } catch (e) { /* 누르기 실패는 바뀐 것 없음으로 */ }
  await imWait(60); await imRaf();
  take(mo.takeRecords()); mo.disconnect();
  if (imMoved(S, hash)) { await imBack(S); return 'nav'; }
  if (S.curI < 0) window.scrollTo(0, 0);
  var inside = changed.filter(function (n) { return n !== root && root.contains(n) && n.isConnected; });
  if (!inside.length) return null;
  return { el: imLCA([el].concat(inside), root), kind: 'probe', extra: inside.filter(imShown).map(function (n) { return n.getBoundingClientRect(); }) };
}
function imRec(out, r) {
  if (r.type === 'attributes' && /^data-im-/.test(r.attributeName)) return;
  var t = r.type === 'characterData' ? r.target.parentElement : r.target;
  if (!t || t.nodeType !== 1 || t.id === 'im-iso-m' || (t.closest && t.closest('#im-iso-m,head'))) return;
  if (out.indexOf(t) < 0) out.push(t);
  if (r.type === 'childList') [].forEach.call(r.addedNodes, function (a) { if (a.nodeType === 1 && out.indexOf(a) < 0) out.push(a); });
}
function imMoved(S, hash) {
  var d = S.deck;
  if (location.hash !== hash) return true;
  if (!d || S.curI < 0 || !d.tokens.length) return false;
  var cur = d.els[S.curI];
  return !d.tokens.every(function (t) { return cur.classList.contains(t); });
}
async function imBack(S) {
  if (S.curI < 0) { window.scrollTo(0, 0); return; }
  imUnisolate(S);
  var how = await imNav(S, S.curI);
  imIsolate(S, S.deck.els[S.curI], how === 'force');
  await imRaf();
}
function imLCA(list, root) {
  var a = list[0];
  while (a && a !== root && !list.every(function (n) { return a.contains(n); })) a = a.parentElement;
  return a || root;
}
// 짐작(눌러 보지 못할 때): 이벤트 단 요소의 부모 덩어리를 살린 칸으로
function imNoProbe(S, root, cand) {
  var found = cand.filter(function (el) { return imAutoLive(el) || S.hooked.has(el) || el.matches('button,[onclick],[role]'); }).map(function (el) {
    var auto = imAutoLive(el); if (auto) return { el: auto, kind: 'control', extra: [] };
    var p = el.parentElement && el.parentElement !== root ? el.parentElement : el;
    return { el: p, kind: 'guess', extra: [] };
  });
  return imMerge(S, root, found);
}
// 살릴 칸 정리: 넓이(누르기 전·후·바뀐 요소)를 합치고, 겹치거나 품은 칸은 하나로 묶는다
function imMerge(S, root, found) {
  var rr = root.getBoundingClientRect(), lim = { left: rr.left, top: rr.top, right: rr.left + Math.max(root.clientWidth, rr.width), bottom: rr.top + Math.max(root.clientHeight, S.curI >= 0 ? 0 : root.scrollHeight) };
  var list = found.map(function (f) {
    var rs = [f.el.getBoundingClientRect()].concat(f.extra); var b = S.snap.get(f.el); if (b) rs.push(b);
    return { el: f.el, kind: f.kind, r: imClip(imUnion(rs.filter(function (r) { return r.width > 0 && r.height > 0; })), lim) };
  }).filter(function (c) { return c.r && c.r.width > 2 && c.r.height > 2; });
  var again = true;
  while (again) {
    again = false;
    outer: for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var a = list[i], b = list[j];
      if (a.el.contains(b.el) || b.el.contains(a.el) || imHit(a.r, b.r)) {
        list[i] = { el: imLCA([a.el, b.el], root), kind: a.kind === b.kind ? a.kind : 'mixed', r: imClip(imUnion([a.r, b.r, imLCA([a.el, b.el], root).getBoundingClientRect()]), lim) };
        list.splice(j, 1); again = true; break outer;
      }
    }
  }
  return list;
}
function imHit(a, b) { return a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; }
function imClip(u, lim) {
  if (!u) return null;
  var l = Math.max(u.left, lim.left), t = Math.max(u.top, lim.top), r = Math.min(u.right, lim.right), b = Math.min(u.bottom, lim.bottom);
  return r > l && b > t ? { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t } : null;
}

// ---------- 결과 묶기 ----------
function imFinish(S, root, rr, items, clusters, ovf, rootChars) {
  var cl = clusters.map(function (c) {
    var txt = ((c.el.innerText || '').replace(/\s+/g, '')).length;
    return Object.assign(imRect(S, c.r), { n: imN(c.el), kind: c.kind, chars: txt, tag: c.el.tagName.toLowerCase(), cls: typeof c.el.className === 'string' ? c.el.className.slice(0, 60) : '' });
  });
  var kept = 0;
  var out = items.filter(function (it) {
    var live = clusters.some(function (c) { return c.el.contains(it.el); });
    if (!live && it.chars) kept += it.chars;
    return !live;
  }).sort(function (a, b) { return a.z - b.z || a.order - b.order; }).map(function (it) {
    var o = Object.assign({}, it); delete o.el; delete o.order; delete o.z; return o;
  });
  cl.forEach(function (c) { kept += c.chars; });
  if (ovf === null && S.curI >= 0) ovf = imScrollers(root);
  return { items: out, clusters: cl, overflow: ovf, chars: rootChars, kept: kept, bg: S.rootBg || '', pageBg: S.pageBg, missing: S.missing || 0, navButtons: S.navButtons || 0,
    rootW: Math.round(rr.width), rootH: Math.round(Math.max(rr.height, root.clientHeight)) };
}
// 장 안의 스크롤 칸이 넘치는지(넘치면 장 통째로 살리는 쪽이 낫다)
function imScrollers(root) {
  var hit = null;
  [].some.call(root.querySelectorAll('*'), function (e) {
    var oy = getComputedStyle(e).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 40) { hit = { scroll: true, h: e.scrollHeight, inner: true }; return true; }
    return false;
  });
  return hit;
}
