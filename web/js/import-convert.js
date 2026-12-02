// 가져오기 변환부: 가져온 HTML 의 자원(그림·CSS·스크립트·글꼴)을 한 파일로 모으고, 격리된 틀에서 재고, 편집기 객체로 바꾼다
// 화면(창·단추)은 import.js 가 맡는다

const MEASURE_URL = new URL('./import-measure.js', import.meta.url);
let measureSrc = null;
const BIG_FONT = 150000;  // 이보다 큰 @font-face 는 HTML 묶음에 넣지 않는다(장마다 복사되면 문서가 너무 커짐)
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', css: 'text/css', js: 'text/javascript', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav' };

// 사용자 HTML 의 localStorage·sessionStorage 는 격리 틀에서 막힌다. 메모리 저장소로 바꿔 끼워 스크립트가 멈추지 않게 한다
export const SHIM = '(function(){function M(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}' +
  "['localStorage','sessionStorage'].forEach(function(n){try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:M(),configurable:true})}catch(e2){}}});" +
  // 틀(about:srcdoc) 안에서는 주소 바꾸기(history)가 막혀 오류가 난다. 조용히 무시하게 감싼다
  "['pushState','replaceState'].forEach(function(n){var o=history[n];history[n]=function(){try{return o.apply(history,arguments)}catch(e){}}});" +
  // 틀 안에서는 클립보드 API 가 권한 정책으로 막힌다(콘솔 오류). 「복사」 단추가 되도록 고른 글 복사(execCommand)로 바꿔 끼운다
  "try{if(navigator.clipboard)Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:function(s){return new Promise(function(ok,no){var x=document.createElement('textarea');x.value=String(s);x.style.cssText='position:fixed;left:0;top:0;opacity:0';document.body.appendChild(x);x.select();var r=false;try{r=document.execCommand('copy')}catch(e){}x.remove();r?ok():no(new Error('복사 안 됨'))})},readText:function(){return Promise.reject(new Error('읽기 안 됨'))}}})}catch(e){}})();";
// HTML 묶음 안에서 방향키·PageDown 이 원본 덱의 「다음 장」으로 새지 않게 막는다(입력 칸은 그대로)
// 링크를 누르면 틀이 편집기 주소 기준의 다른 쪽으로 넘어가 묶음이 사라진다(404). 원본 스크립트가 처리하지 않은 링크는 막고, #이름 링크는 그 자리로 굴린다
const KEYGUARD = "addEventListener('keydown',function(e){var t=e.target;if(t&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable))return;if(/^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key))e.stopImmediatePropagation();},true);" +
  "addEventListener('click',function(e){if(e.defaultPrevented)return;var a=e.target&&e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href')||'';if(/^javascript:/i.test(h))return;e.preventDefault();if(h.charAt(0)==='#'&&h.length>1){var g=document.getElementById(decodeURIComponent(h.slice(1)));if(g)g.scrollIntoView({block:'nearest'})}});";

// ---------- 경로·자원 ----------
export function joinPath(dir, rel) {
  const u = new URL(rel, 'http://x/' + (dir || ''));
  return decodeURIComponent(u.pathname.slice(1));
}
const dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
const extOf = p => (p.split(/[?#]/)[0].split('.').pop() || '').toLowerCase();
function blobToDataURL(b, type) {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(type ? new Blob([b], { type }) : b); });
}
// 자원 찾기: 고른 파일들(폴더째) → 서버 문서 폴더 → 기준 주소 순서로 찾는다. 못 찾으면 null
export function makeResolver(opt) {
  const files = opt.files || new Map(), cache = new Map();
  async function blob(path) {
    const f = files.get(path) || files.get(path.toLowerCase()) || files.get('*' + path.split('/').pop().toLowerCase());
    if (f) return f;
    const urls = [];
    if (opt.serverName) urls.push('/api/file?name=' + encodeURIComponent(path));
    if (opt.base) urls.push(new URL(path, opt.base).href);
    for (const u of urls) { try { const r = await fetch(u); if (r.ok) return await r.blob(); } catch (e) { /* 다음 후보 */ } }
    return null;
  }
  return async function get(rel, dir, mode) {
    if (!rel || /^(data:|blob:|#|about:|javascript:|mailto:|tel:)/i.test(rel.trim())) return null;
    if (/^(https?:)?\/\//i.test(rel.trim())) return null;  // 바깥 주소는 그대로 둔다
    const path = joinPath(dir || '', rel.trim().split(/[?#]/)[0]);
    const key = mode + ':' + path;
    if (!cache.has(key)) cache.set(key, blob(path).then(b => !b ? null : mode === 'text' ? b.text() : blobToDataURL(b, MIME[extOf(path)] || b.type)));
    const v = await cache.get(key);
    if (v == null) opt.missing.add(path);
    return v == null ? null : { v, path };
  };
}
// CSS 안의 url()·@import 를 풀어 넣는다
export async function resolveCSS(css, dir, get, depth = 0) {
  const imps = [...css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?[^;]*;/g)];
  for (const m of imps) {
    const r = depth < 3 ? await get(m[1], dir, 'text') : null;
    css = css.replace(m[0], r ? await resolveCSS(r.v, dirOf(r.path), get, depth + 1) : m[0]);
  }
  const urls = [...new Set([...css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)].map(m => m[2]))];
  const map = new Map();
  await Promise.all(urls.map(async u => { const r = await get(u, dir, 'data'); if (r) map.set(u, r.v); }));
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, q, u) => map.has(u) ? 'url("' + map.get(u) + '")' : all);
}

// ---------- 준비: 번호 매기기·자원 풀어 넣기 ----------
// 모든 요소에 data-im-n 번호를 붙인다(재 본 결과를 원본 요소와 잇는 끈). 결과: { doc, quirks, title, missing }
export async function prepare(text, opt) {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  opt.missing = opt.missing || new Set();
  const get = makeResolver(opt), dir = opt.htmlDir || '';
  let n = 0; doc.querySelectorAll('*').forEach(e => e.setAttribute('data-im-n', ++n));
  for (const l of [...doc.querySelectorAll('link[rel~="stylesheet" i][href]')]) {
    const r = await get(l.getAttribute('href'), dir, 'text');
    if (!r) continue;
    const st = doc.createElement('style'); st.textContent = await resolveCSS(r.v, dirOf(r.path), get);
    if (l.media) st.media = l.media;
    st.setAttribute('data-im-n', l.getAttribute('data-im-n')); l.replaceWith(st);
  }
  for (const st of doc.querySelectorAll('style')) st.textContent = await resolveCSS(st.textContent, dir, get);
  for (const s of doc.querySelectorAll('script[src]')) {
    const r = await get(s.getAttribute('src'), dir, 'text');
    if (r) { s.removeAttribute('src'); s.textContent = r.v; }
  }
  await resolveAttrs(doc, get, dir);
  return { doc, quirks: !doc.doctype, doctype: doc.doctype ? '<!DOCTYPE ' + doc.doctype.name + '>' : '', title: doc.title || '', missing: opt.missing };
}
async function resolveAttrs(doc, get, dir) {
  const jobs = [];
  doc.querySelectorAll('img[srcset],source[srcset]').forEach(e => { if (e.tagName === 'IMG' && e.getAttribute('src')) { e.removeAttribute('srcset'); e.removeAttribute('sizes'); } });
  doc.querySelectorAll('[src],[poster],image,use').forEach(e => {
    ['src', 'poster', 'href', 'xlink:href'].forEach(a => {
      const v = e.getAttribute(a); if (!v || (a === 'href' && !/^(image|use)$/i.test(e.tagName))) return;
      if (e.tagName === 'IFRAME' || e.tagName === 'SCRIPT') return;
      jobs.push(get(v, dir, 'data').then(r => { if (r) e.setAttribute(a, r.v); }));
    });
  });
  doc.querySelectorAll('[style*="url("]').forEach(e => jobs.push(resolveCSS(e.getAttribute('style'), dir, get).then(v => e.setAttribute('style', v))));
  await Promise.all(jobs);
}
// 문서 → 글(스크립트 안 </script 는 이미 원문이 지킨다)
export function serialize(P, doc) { return (P.doctype ? P.doctype + '\n' : '') + doc.documentElement.outerHTML; }
const noBigFonts = html => html.replace(/@font-face\s*\{[^}]*\}/g, b => b.length > BIG_FONT ? '/* 큰 웹글꼴은 뺌: 설치된 글꼴로 보임 */' : b);
function headScript(doc, code, attr) {
  const s = doc.createElement('script'); s.textContent = code; if (attr) s.setAttribute(attr, '');
  doc.head.insertBefore(s, doc.head.firstChild);
  return s;
}

// ---------- 재는 틀 ----------
async function measureHTML(P, extraDoc) {
  if (!measureSrc) measureSrc = await (await fetch(MEASURE_URL)).text();
  const doc = (extraDoc || P.doc).cloneNode(true), token = 'im' + Math.random().toString(36).slice(2);
  headScript(doc, '(function(){' + measureSrc.replace(/<\/script/gi, '<\\/script') + '\nimBoot({}, ' + JSON.stringify(token) + ');})();', 'data-im-boot');
  headScript(doc, SHIM, 'data-im-shim');
  const st = doc.createElement('style'); st.textContent = 'html{scrollbar-width:none}'; doc.head.appendChild(st);  // 윈도우 스크롤 막대가 폭을 먹지 않게
  return { html: serialize(P, doc), token };
}
// 격리 틀을 화면 안(보이지 않게)에 띄우고 측정 스크립트와 통로를 잇는다
export async function openFrame(P, { w = 1280, h = 720, doc = null, timeout = 20000 } = {}) {
  const { html, token } = await measureHTML(P, doc);
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-scripts allow-forms'); f.className = 'im-measure'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
  f.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;border:0;opacity:0;pointer-events:none;z-index:-1`;
  const ready = new Promise((ok, no) => {
    const t = setTimeout(() => { removeEventListener('message', on); no(new Error('가져온 HTML 이 준비되지 않습니다(시간 초과)')); }, timeout);
    function on(e) { if (e.source === f.contentWindow && e.data && e.data.imReady === token) { clearTimeout(t); removeEventListener('message', on); ok(); } }
    addEventListener('message', on);
  });
  f.srcdoc = html; document.body.appendChild(f);
  await ready;
  const ch = new MessageChannel(), wait = new Map(); let id = 0;
  ch.port1.onmessage = e => { const p = wait.get(e.data.id); if (!p) return; wait.delete(e.data.id); e.data.ok ? p.ok(e.data.r) : p.no(new Error(e.data.e)); };
  f.contentWindow.postMessage({ imPort: token }, '*', [ch.port2]);
  return {
    el: f,
    call(cmd, arg, ms = 60000) {
      return new Promise((ok, no) => {
        const k = ++id, t = setTimeout(() => { wait.delete(k); no(new Error('시간 초과: ' + cmd)); }, ms);
        wait.set(k, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } });
        ch.port1.postMessage({ id: k, cmd, arg });
      });
    },
    close() { ch.port1.close(); f.remove(); },
  };
}

// ---------- HTML 묶음(살린 칸·장 통째) 문서 만들기 ----------
const ISO = (w, display) => '[data-im-cur]{' + (display ? 'display:' + display + '!important;' : '') + 'position:fixed!important;left:0!important;top:0!important;right:auto!important;bottom:auto!important;margin:0!important;transform:none!important;translate:none!important;scale:none!important;rotate:none!important;width:' + w + 'px!important;max-width:none!important;visibility:visible!important;opacity:1!important;z-index:2147483647!important}' +
  'body :not([data-im-cur],[data-im-cur] *){visibility:hidden!important}html,body{overflow:hidden!important}';
const LIVE = 'html{scrollbar-width:none}body :not([data-im-live],[data-im-live] *){visibility:hidden!important}[data-im-live]{visibility:visible!important}html,body{background:transparent!important}:root{color-scheme:normal!important}';
// spec: { deck, i, w, display } 덱의 한 장 / { liveN } 살린 칸 / { scrollY } 긴 페이지의 그 높이로 / { shell:false } 장 표시 없음
// 다른 장은 지우지 않고 숨긴다(스크립트가 다른 장 요소를 찾다가 멈추지 않게)
export function buildShell(P, spec) {
  const doc = P.doc.cloneNode(true);
  let css = '';
  if (spec.deck) {
    const el = doc.querySelector(`[data-im-n="${spec.deck.ns[spec.i]}"]`);
    if (el) { el.setAttribute('data-im-cur', ''); el.removeAttribute('hidden'); spec.deck.tokens.forEach(t => el.classList.add(t)); }
    spec.deck.ns.forEach((n, j) => { if (j !== spec.i) { const o = doc.querySelector(`[data-im-n="${n}"]`); if (o) spec.deck.tokens.forEach(t => o.classList.remove(t)); } });
    css += ISO(spec.w || 1280, spec.display);
  }
  if (spec.deck) stripOutside(doc, doc.querySelector('[data-im-cur]'));
  if (spec.liveN) { const L = doc.querySelector(`[data-im-n="${spec.liveN}"]`); if (L) { L.setAttribute('data-im-live', ''); css += LIVE; } }
  const st = doc.createElement('style'); st.id = 'im-shell'; st.textContent = css; (doc.body || doc.documentElement).appendChild(st);
  if (spec.scrollY) headScript(doc, `addEventListener('load',function(){scrollTo(0,${Math.round(spec.scrollY)})});`);
  headScript(doc, KEYGUARD, 'data-im-guard');
  headScript(doc, SHIM, 'data-im-shim');
  return noBigFonts(serialize(P, doc));
}
// 보이지 않을 다른 장의 data: 그림을 1점 그림으로 바꿔 묶음 크기를 줄인다(요소·자리는 그대로)
const DOT = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
function stripOutside(doc, keep) {
  if (!keep) return;
  doc.body.querySelectorAll('img[src^="data:"],source[src^="data:"],video[poster^="data:"],[style*="url(data:"],[style*="url(\\"data:"]').forEach(e => {
    if (keep.contains(e)) return;
    if (e.hasAttribute('src')) e.setAttribute('src', DOT);
    if (e.hasAttribute('poster')) e.removeAttribute('poster');
    const st = e.getAttribute('style'); if (st && /url\(/.test(st)) e.setAttribute('style', st.replace(/url\(\s*["']?data:[^)]*\)/g, 'none'));
  });
}
// HTML 묶음 하나를 다시 잴 수 있게(객체로 풀기): 묶음 글을 준비된 문서 꼴로
export function wrapHTML(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script[data-im-guard],script[data-im-shim]').forEach(s => s.remove());
  return { doc, doctype: doc.doctype ? '<!DOCTYPE ' + doc.doctype.name + '>' : '', missing: new Set() };
}

// ---------- 잰 항목 → 편집기 객체 ----------
const r1 = v => Math.round(v * 10) / 10;
export function hex(c) {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(c || '');
  if (!m) return c || '';
  if (m[4] != null && +m[4] < 1) return c;
  return '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const scalePx = (html, k) => k === 1 ? html : html.replace(/font-size:\s*([\d.]+)px/g, (a, v) => 'font-size:' + r1(v * k) + 'px');
// 그림 주소: data: 는 doc.assets 로 옮긴다(같은 그림은 한 번만)
export function assetAdder(assets) {
  const seen = new Map(Object.entries(assets).map(([k, v]) => [v, k]));
  return (src, any) => {
    if (!src) return '';
    if (!/^data:/.test(src)) return /^https?:/i.test(src) ? src : '';
    if (!any && !/^data:image\//.test(src)) return '';
    if (!seen.has(src)) { const id = 'im' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 7); assets[id] = src; seen.set(src, id); }
    return 'asset:' + seen.get(src);
  };
}
// HTML 묶음 안의 base64 data: 주소(그림·내려받기 파일·글꼴)를 doc.assets 로 빼고 asset:ID 로 바꾼다(같은 것은 ID 하나)
// 편집기·저장 파일·내보내기는 render.js R.htmlAssets 로 되돌려 넣는다. 짧은 것은 그대로 둔다
const DATA_B64 = /data:[\w.+-]+\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*;base64,[A-Za-z0-9+/]{200,}=*/g;
export function packAssets(objs, A) {
  (objs || []).forEach(o => {
    if (o.type === 'html' && o.html) o.html = packBlocks(o.html, A).replace(DATA_B64, s => A(s, true) || s);
    if (o.children) packAssets(o.children, A);
  });
}
// 큰 <style>·<script> 글도 묶음마다 같으므로 data: 주소 자산으로 빼고 link·script src 로 잇는다
// 상대 주소 url()·@import 가 든 style, async·defer·src·다른 type 의 script, 시험 틀이 넣은 것은 그대로 둔다
const B64 = t => { const u = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const RELURL = /@import|url\(\s*['"]?(?!data:|https?:|#)/i, KEEP_JS = /\b(src|async|defer|data-im-guard|data-im-shim)\b/i;
// script·style 을 문서 순서로 한 번에 훑는다(스크립트 글 속의 '<style>' 글자를 style 로 잘못 보지 않게)
export function packBlocks(html, A) {
  return html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (m, sa, st, ca, ct) => {
    if (ca != null) return ct.length < 2000 || /id="im-shell"/.test(ca) || RELURL.test(ct) ? m
      : '<link rel="stylesheet"' + ca + ' href="' + A('data:text/css;charset=utf-8;base64,' + B64(ct), true) + '">';
    const ty = /\btype="([^"]*)"/i.exec(sa);
    if (st.length < 2000 || KEEP_JS.test(sa) || (ty && !/^\s*(text|application)\/javascript\s*$/i.test(ty[1]))) return m;
    return '<script' + sa + ' src="' + A('data:text/javascript;charset=utf-8;base64,' + B64(st), true) + '"></script>';
  });
}
// packBlocks 를 되돌린다(코드 보기에서 style·script 글을 그대로 보이게)
const unB64 = b => new TextDecoder().decode(Uint8Array.from(atob(b), c => c.charCodeAt(0)));
export function inlineBlocks(html, assets) {
  const txt = (id, kind) => { const v = (assets || {})[id] || '', p = 'data:' + kind + ';charset=utf-8;base64,'; return v.startsWith(p) ? unB64(v.slice(p.length)) : null; };
  html = String(html || '').replace(/<link rel="stylesheet"([^>]*) href="asset:([\w-]+)">/g, (m, at, id) => { const t = txt(id, 'text/css'); return t == null ? m : '<style' + at + '>' + t + '</style>'; });
  return html.replace(/<script([^>]*) src="asset:([\w-]+)"><\/script>/g, (m, at, id) => { const t = txt(id, 'text/javascript'); return t == null ? m : '<script' + at + '>' + t + '</script>'; });
}
// asset:ID 를 그림 주소로 되돌린다(R.htmlAssets 와 같은 규칙, 객체로 풀기에서 틀에 띄울 때)
export const unpackAssets = (html, assets) => String(html || '').replace(/asset:([A-Za-z0-9_-]+)/g, (m, id) => (assets && assets[id]) || m);
// T: { k(배율), dx, dy }, font: 주 글꼴 이름(테마 글꼴로 이어 둠)
export function itemToObj(M, it, T, A, font) {
  const g = { x: r1(it.x * T.k + T.dx), y: r1(it.y * T.k + T.dy), w: Math.max(1, r1(it.w * T.k)), h: Math.max(1, r1(it.h * T.k)) };
  if (it.opacity != null) g.opacity = Math.round(it.opacity * 100) / 100;
  if (it.k === 'box') return M.newObj('shape', { ...g, shape: it.ell ? 'ellipse' : 'rect', text: '', style: { fill: hex(it.fill) || 'transparent', stroke: hex(it.stroke) || '', strokeWidth: it.sw ? r1(it.sw * T.k) : 0, dash: !!it.dash, radius: it.ell ? 0 : Math.round(it.radius * T.k), shadow: it.shadow ? Math.round(it.shadow * T.k) : 0, padding: 0 } });
  if (it.k === 'side') return M.newObj('shape', { ...g, shape: 'rect', text: '', style: { fill: hex(it.fill), padding: 0, strokeWidth: 0 } });
  if (it.k === 'img') { const src = A(it.src); return src ? M.newObj('image', { ...g, src, fit: it.fit || 'cover', style: it.radius ? { radius: Math.round(it.radius * T.k) } : {} }) : null; }
  const s = it.st, fam = s.font && s.font === font ? 'var:body' : (s.font || 'var:body');
  if (it.k === 'text') {
    let html = scalePx(it.html, T.k); if (it.pre) html = html.replace(/\r?\n/g, '<br>'); if (s.strike) html = '<s>' + html + '</s>';
    return M.newObj('text', { ...g, text: html, style: { font: fam, size: r1(s.size * T.k), weight: s.weight, italic: !!s.italic, underline: !!s.underline, color: hex(s.color), align: s.align, valign: 'top', lineHeight: s.lineHeight, letterSpacing: s.letterSpacing || 0, padding: 0 } });
  }
  if (it.k === 'table') {
    const rows = it.rows.map(r => r.map(c => { const x = { ...c, style: { ...(c.style || {}) } }; ['fill', 'color'].forEach(k => { if (x.style[k]) x.style[k] = hex(x.style[k]); }); if (x.style.size) x.style.size = r1(x.style.size * T.k); x.text = scalePx(x.text || '', T.k); return x; }));
    const style = { font: fam, size: r1(s.size * T.k), color: hex(s.color), stroke: hex(s.stroke) || 'transparent', strokeWidth: r1(s.sw * T.k), padding: Math.round(s.padding * T.k), headerFill: '', headerColor: '' };
    if (s.rowsOnly && s.sw) style.border = 'rows';
    return M.newObj('table', { ...g, table: { rows, colW: it.colW, rowH: it.rowH.map(h => r1(h * T.k)) }, style });
  }
  return null;
}

// ---------- 장 만들기 ----------
const W = 1280, H = 720;
const area = cs => cs.reduce((a, c) => a + c.w * c.h, 0);
// 주 글꼴: 글자를 가장 많이 담은 글꼴
export function mainFont(results) {
  const n = new Map();
  results.forEach(r => r && r.items.forEach(it => { if (it.st && it.st.font) n.set(it.st.font, (n.get(it.st.font) || 0) + (it.chars || 0)); }));
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
// 살린 칸 하나 → html 객체(원본 화면 view 중 clip 부분만 보인다)
function liveObj(M, P, c, T, spec, view, label) {
  const html = buildShell(P, { ...spec, liveN: c.n });
  return M.newObj('html', { x: r1(c.x * T.k + T.dx), y: r1(c.y * T.k + T.dy), w: r1(c.w * T.k), h: r1(c.h * T.k), html, srcW: view.w, srcH: view.h,
    clip: { x: c.x - (view.ox || 0), y: c.y - (view.oy || 0), w: c.w, h: c.h }, alt: label });
}
// 장 통째로 원본 HTML 한 덩어리
function wholeObj(M, P, spec, w) {
  const html = buildShell(P, spec);
  return M.newObj('html', { x: 0, y: 0, w: W, h: H, html, srcW: w, srcH: Math.round(w * H / W), alt: '원본 HTML 장' });
}
// 덱 한 장의 잰 결과 → 장. how: 'live'(넘치면 장 통째) | 'fit'(넘치면 줄여 맞추기)
export function deckSlide(M, P, r, c) {
  const deck = c.info.deck, w = r.width || W, spec = { deck, i: c.i, w, display: r.display };
  const k0 = W / w, maxB = Math.max(r.rootH, ...r.items.map(it => it.y + it.h), ...r.clusters.map(x => x.y + x.h));
  const over = !!r.overflow || maxB * k0 > H + 4;
  const liveShare = area(r.clusters) / (w * Math.min(r.rootH || H / k0, H / k0));
  const rep = { i: c.i, chars: r.chars, items: r.items.length, live: r.clusters.length, nav: r.nav, navButtons: r.navButtons, missing: r.missing };
  const bg = hex(r.bg || r.pageBg) || '#FFFFFF';
  if ((over && c.how !== 'fit') || liveShare > 0.7 || c.whole) {
    rep.mode = 'whole'; rep.kept = r.chars; rep.why = c.whole ? '고름' : over ? '넘침' : '살린 칸 ' + Math.round(liveShare * 100) + '%';
    return { slide: { ...M.newSlide([wholeObj(M, P, spec, w)]), bg }, rep };
  }
  const k = over ? Math.min(k0, H / maxB) : k0, T = { k, dx: over ? Math.round((W - w * k) / 2) : 0, dy: 0 };
  const objs = r.items.map(it => itemToObj(M, it, T, c.A, c.font)).filter(Boolean);
  const view = { w, h: Math.max(Math.round(w * H / W), Math.ceil(maxB)) };
  r.clusters.forEach(x => objs.push(liveObj(M, P, x, T, spec, view, '살린 칸')));
  rep.mode = over ? 'fit' : 'objects'; rep.kept = r.kept; rep.k = Math.round(k * 1000) / 1000;
  return { slide: { ...M.newSlide(objs), bg }, rep };
}
// 긴 페이지를 자를 높이들: 글·그림이 걸치지 않는 곳을 찾는다(장 높이 L 기준)
function cuts(items, total, L) {
  const out = [0]; let s = 0;
  while (s + L < total - 8) {
    let cut = s + L;
    items.forEach(it => { if (it.k !== 'box' && it.k !== 'side' && it.y < cut && it.y + it.h > cut && it.y > s + L * 0.4) cut = Math.min(cut, it.y); });
    out.push(cut); s = cut;
  }
  out.push(total);
  return out;
}
// 덱이 아닌 페이지 → 장 여러 개(how 'split') 또는 한 장에 줄여(how 'fit')
export function pageSlides(M, P, r, c) {
  const pw = Math.max(r.w || W, 1), k = Math.min(1, W / pw), total = Math.max(r.h, ...r.items.map(it => it.y + it.h));
  const bg = hex(r.bg || r.pageBg) || '#FFFFFF';
  if (c.how === 'fit' || total * k <= H * 1.15) {
    const kk = Math.min(k, H / total), T = { k: kk, dx: Math.round((W - pw * kk) / 2), dy: 0 };
    const objs = r.items.map(it => itemToObj(M, it, T, c.A, c.font)).filter(Boolean);
    r.clusters.forEach(x => objs.push(pageLive(M, P, x, T, r)));
    return [{ slide: { ...M.newSlide(objs), bg }, rep: { i: 0, mode: 'fit', k: Math.round(kk * 1000) / 1000, chars: r.chars, kept: r.kept, items: objs.length, live: r.clusters.length } }];
  }
  const L = H / k, cs = cuts(r.items, total, L), out = [];
  for (let j = 0; j < cs.length - 1; j++) {
    const a = cs[j], b = cs[j + 1], T = { k, dx: Math.round((W - pw * k) / 2), dy: -a * k }, objs = [];
    r.items.forEach(it => {
      const tall = it.k === 'box' || it.k === 'side';
      if (tall ? (it.y + it.h <= a || it.y >= b) : (it.y < a || it.y >= b)) return;
      const cut = tall ? { ...it, y: Math.max(it.y, a), h: Math.min(it.y + it.h, b) - Math.max(it.y, a) } : it;
      const o = itemToObj(M, cut, T, c.A, c.font); if (o) objs.push(o);
    });
    const live = r.clusters.filter(x => x.y >= a && x.y < b);
    live.forEach(x => objs.push(pageLive(M, P, x, T, r)));
    const chars = r.items.filter(it => it.y >= a && it.y < b).reduce((s, it) => s + (it.chars || 0), 0) + live.reduce((s, x) => s + x.chars, 0);
    out.push({ slide: { ...M.newSlide(objs), bg }, rep: { i: j, mode: 'split', k: Math.round(k * 1000) / 1000, chars, kept: chars, items: objs.length, live: live.length } });
  }
  if (out.length) { out[0].rep.chars += Math.max(0, r.chars - out.reduce((s, x) => s + x.rep.chars, 0)); }
  return out;
}
// 페이지의 살린 칸: 그 높이로 스크롤한 원본을 띄운다
function pageLive(M, P, x, T, r) {
  const vh = Math.max(H, Math.ceil(x.h) + 40), sy = Math.max(0, Math.min(x.y - 20, (r.h || 0) - vh));
  const html = buildShell(P, { liveN: x.n, scrollY: sy });
  return M.newObj('html', { x: r1(x.x * T.k + T.dx), y: r1(x.y * T.k + T.dy), w: r1(x.w * T.k), h: r1(x.h * T.k), html, srcW: Math.max(W, r.w || W), srcH: vh,
    clip: { x: x.x, y: x.y - sy, w: x.w, h: x.h }, alt: '살린 칸' });
}

// ---------- 전체 흐름 ----------
// 틀을 열고 덱인지 본다. 실패하면 한 번 더 연다
async function openReady(P, step) {
  const fr = await openFrame(P, { w: W, h: H });
  const info = await fr.call('info', {}, 15000);
  return { fr, info };
}
// 한 장 재기: 눌러 보다 막히면 틀을 다시 띄워 짐작(눌러 보지 않음)으로
async function measureSlide(st, i, step) {
  try { return await st.fr.call('slide', { i, probe: true }, 45000); } catch (e) {
    step({ note: (i + 1) + '장: 눌러 보기가 멈춰 다시 엽니다(' + e.message.slice(0, 60) + ')' });
    st.fr.close(); Object.assign(st, await openReady(st.P, step)); st.retries++;
    try { return await st.fr.call('slide', { i, probe: false }, 30000); } catch (e2) { return null; }
  }
}
// text: 가져올 HTML, opt: { files, serverName, base, htmlDir, how:'live'|'fit', pageHow:'split'|'fit', whole:false, font, M }
// step(진행): { at, of, note }. 결과: { title, slides, assets, reports, missing, deck, font, retries, ms }
export async function runImport(text, opt, step = () => {}) {
  const t0 = performance.now(), M = opt.M;
  step({ note: '자원(그림·CSS·글꼴)을 모읍니다' });
  const P = await prepare(text, opt);
  step({ note: '화면에 띄워 봅니다' });
  const st = { P, retries: 0, ...(await openReady(P, step)) };
  const raw = [], info = st.info;
  try {
    if (info.deck) {
      for (let i = 0; i < info.deck.count; i++) { step({ at: i + 1, of: info.deck.count, note: (i + 1) + ' / ' + info.deck.count + '장 재는 중' }); raw.push(await measureSlide(st, i, step)); }
    } else {
      step({ at: 1, of: 1, note: '페이지를 재는 중' });
      raw.push(await st.fr.call('page', { probe: true }, 90000).catch(() => null));
    }
  } finally { st.fr.close(); }
  const font = mainFont(raw), assets = {}, A = assetAdder(assets);
  const c = { info, A, font: opt.font === undefined ? font : opt.font, how: opt.how || 'live', whole: !!opt.whole };
  let made = [];
  if (info.deck) made = raw.map((r, i) => r ? deckSlide(M, P, r, { ...c, i }) : { slide: { ...M.newSlide([wholeObj(M, P, { deck: info.deck, i, w: W, display: info.deck.display }, W)]), bg: '#FFFFFF' }, rep: { i, mode: 'whole', why: '잴 수 없음', chars: 0, kept: 0 } });
  else if (raw[0]) made = pageSlides(M, P, raw[0], { ...c, how: opt.pageHow || 'split' });
  else made = [{ slide: M.newSlide([wholeObj(M, P, {}, W)]), rep: { i: 0, mode: 'whole', why: '잴 수 없음', chars: 0, kept: 0 } }];
  made.forEach(m => packAssets(m.slide.objects, A));
  return { title: P.title, slides: made.map(m => m.slide), assets, reports: made.map(m => m.rep), missing: [...P.missing], deck: info.deck ? { count: info.deck.count, pattern: info.deck.pattern } : null,
    font, retries: st.retries, ms: Math.round(performance.now() - t0), navButtons: raw.reduce((s, r) => s + ((r && r.navButtons) || 0), 0) };
}
