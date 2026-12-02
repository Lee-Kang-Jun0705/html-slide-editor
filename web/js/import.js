// import 모듈: 아무 HTML 이나 가져와 편집기 객체로 바꾼다. 누르면 바뀌는 칸은 「HTML 묶음」으로 살려 둔다
// 변환은 import-convert.js(재기는 import-measure.js), 이 파일은 화면(창·단추·속성 칸)과 HTML 묶음 고치기를 맡는다
import * as M from './model.js';
import { runImport, wrapHTML, openFrame, itemToObj, assetAdder, unpackAssets, packAssets, inlineBlocks } from './import-convert.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let ctx, S;

export function install(c) {
  ctx = c; S = c.store;
  ctx.importHTML = (text, name) => openDialog({ text, name, serverName: !!ctx.io && ctx.io.lastName === name });
  ctx.addCommand('import-html', () => openDialog({}), { title: 'HTML 파일을 가져와 고칠 수 있는 장으로 바꿉니다' });
  const oneHTML = () => { const o = selOne(); return !!o && o.type === 'html' && !ctx.editing; };
  ctx.addCommand('html-edit', () => editText(selOne()), { when: oneHTML, title: 'HTML 묶음 안의 글을 바로 고칩니다' });
  ctx.addCommand('html-code', () => editCode(selOne()), { when: oneHTML, title: 'HTML 묶음의 원본 코드를 보고 고칩니다' });
  ctx.ui.addButtons('file', '가져오기', [{ cmd: 'import-html', label: 'HTML 가져오기' }]);
  ctx.ui.addButtons('insert', '가져오기', [{ cmd: 'import-html', label: 'HTML 가져오기' }]);
  ctx.editors.html = obj => editText(obj);
  ctx.propSections.html = (box, objs) => htmlSection(box, objs);
  // 「안에서 눌러 보기」는 고른 동안만 켠다(다른 것을 고르면 꺼짐)
  S.on('sel', () => { if (live && !S.sel.includes(live)) setLive(null); });
  S.on('rendered', applyLive);
  bindDrop();
}
const selOne = () => (S.sel.length === 1 ? M.find(S.slide(), S.sel[0]) : null);

// ---------- 안에서 눌러 보기 ----------
let live = null;
function setLive(id) { live = id; applyLive(); ctx.store.emit('sel', S.sel); }
function applyLive() {
  ctx.view.stage.querySelectorAll('.he-html.im-live').forEach(e => e.classList.remove('im-live'));
  if (!live) return;
  const el = ctx.view.objEl(live); if (el) el.classList.add('im-live');
}

// ---------- 끌어 놓기: 편집기 위에 HTML 파일·폴더를 놓으면 가져오기 창 ----------
function bindDrop() {
  const wrap = ctx.view.wrap;
  wrap.addEventListener('dragover', e => { if (mayBeHTML(e.dataTransfer)) { e.preventDefault(); wrap.classList.add('im-over'); } });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('im-over'));
  wrap.addEventListener('drop', async e => {
    wrap.classList.remove('im-over');
    // 그림·기타 파일만이면 손대지 않는다(그림은 media.js 가 받음)
    if (!isHTMLDrop(e.dataTransfer)) {
      // 끌어 오는 동안 이름을 몰라 받아 준 것(종류 빈 파일)인데 HTML 이 아니면 브라우저가 파일을 열지 않게만 막는다
      if (mayBeHTML(e.dataTransfer) && !fileItems(e.dataTransfer).some(i => /^image\//.test(i.type))) e.preventDefault();
      return;
    }
    e.preventDefault();
    const files = await droppedFiles(e.dataTransfer);
    if (files.length) openDialog({ files });
  });
}
const fileItems = dt => [...(dt?.items || [])].filter(i => i.kind === 'file');
// 끌어 오는 중(dragover)에는 파일 이름을 못 읽으므로 종류로 본다: text/html 이거나 종류 빈 것(폴더 등)
const mayBeHTML = dt => fileItems(dt).some(i => /^text\/html$/i.test(i.type) || i.type === '');
// 놓을 때: .html/.htm 파일이나 폴더가 하나라도 있나(webkitGetAsEntry 는 await 전에 불러야 한다)
const isHTMLDrop = dt => fileItems(dt).some(i => {
  const en = i.webkitGetAsEntry && i.webkitGetAsEntry();
  if (en && en.isDirectory) return true;
  const f = i.getAsFile();
  return !!f && /\.html?$/i.test(f.name);
});
// 놓은 것들(폴더 포함) → [{file, path}]
async function droppedFiles(dt) {
  const out = [], entries = [...dt.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.length) return [...dt.files].map(f => ({ file: f, path: f.name }));
  async function walk(en, pre) {
    if (en.isFile) { const f = await new Promise((ok, no) => en.file(ok, no)); out.push({ file: f, path: pre + f.name }); return; }
    const rd = en.createReader();
    for (;;) {
      const list = await new Promise((ok, no) => rd.readEntries(ok, no));
      if (!list.length) break;
      for (const x of list) await walk(x, pre + en.name + '/');
    }
  }
  for (const en of entries) await walk(en, '');
  return out;
}

// ---------- 가져오기 창 ----------
// src: { text, name } 글 하나 | { files:[{file,path}] } 파일·폴더
function openDialog(src) {
  const st = { src: null }, body = h('div', 'im-dlg');
  const drop = h('div', 'im-drop'), pick = h('div', 'im-pick');
  drop.append(h('p', null, 'HTML 파일이나 폴더를 여기에 끌어 놓으세요'), pick);
  const fileBtn = h('button', null, '파일 고르기'), dirBtn = h('button', null, '폴더째 고르기');
  const fin = Object.assign(h('input'), { type: 'file', multiple: true, accept: '.html,.htm,text/html,image/*,.css,.js,.woff,.woff2,.ttf,.otf,.svg' });
  const din = Object.assign(h('input'), { type: 'file', multiple: true }); din.webkitdirectory = true;
  fin.className = din.className = 'im-hide'; fin.dataset.im = 'file'; din.dataset.im = 'dir';
  fileBtn.onclick = () => fin.click(); dirBtn.onclick = () => din.click();
  const take = list => { st.src = { files: [...list].map(f => ({ file: f, path: f.webkitRelativePath || f.name })) }; show(); };
  fin.onchange = () => take(fin.files); din.onchange = () => take(din.files);
  const row = h('div', 'im-row'); row.append(fileBtn, dirBtn); drop.append(row, fin, din);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('im-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('im-over'));
  drop.addEventListener('drop', async e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('im-over'); st.src = { files: await droppedFiles(e.dataTransfer) }; show(); });
  const paste = Object.assign(h('textarea', 'im-paste'), { placeholder: '또는 HTML 글을 여기에 붙여 넣으세요', spellcheck: false });
  paste.oninput = () => { st.src = paste.value.trim() ? { text: paste.value, name: '붙여 넣은 HTML' } : null; show(); };
  const opts = optionsBox();
  const prog = h('div', 'im-prog');
  body.append(drop, paste, opts.el, prog);
  function show() {
    const s = st.src;
    pick.textContent = !s ? '' : s.text != null ? '고른 것: ' + (s.name || 'HTML 글') + ' (' + Math.round(s.text.length / 1024) + 'KB)' : '고른 것: ' + describeFiles(s.files);
  }
  if (src.text != null || src.files) { st.src = src; show(); }
  const m = ctx.ui.modal('HTML 가져오기', body, [{ label: '취소' }, { label: '가져오기', primary: true, run: () => start(m, st, opts, prog) }]);
  m.el.classList.add('im-modal');
  return new Promise(ok => { m.onclose = () => ok(HE_last); });
}
let HE_last = null, busy = false;
function describeFiles(files) {
  const htmls = files.filter(f => /\.html?$/i.test(f.path));
  return htmls.length ? htmls[0].path + (files.length > 1 ? ' 외 파일 ' + (files.length - 1) + '개' : '') : '(HTML 파일이 없습니다) ' + files.length + '개';
}
// 고를 것: 넣을 곳·넘치는 장·긴 페이지·통째로
function optionsBox() {
  const el = h('div', 'im-opts');
  const radio = (name, label, items) => {
    const row = h('div', 'im-opt'); row.appendChild(h('span', 'im-optl', label));
    items.forEach(([v, t], i) => { const l = h('label'); const r = Object.assign(h('input'), { type: 'radio', name: 'im-' + name, value: v, checked: i === 0 }); l.append(r, ' ' + t); row.appendChild(l); });
    el.appendChild(row);
  };
  radio('where', '넣을 곳', [['new', '새 문서로'], ['append', '지금 문서 뒤에 붙이기']]);
  radio('over', '장보다 긴 장', [['live', '원본 그대로 살려 두기(스크롤)'], ['fit', '줄여서 객체로 맞추기']]);
  radio('page', '발표 장이 아닌 긴 페이지', [['split', '여러 장으로 나누기'], ['fit', '한 장에 줄여 담기']]);
  const wl = h('label', 'im-opt'); const wc = Object.assign(h('input'), { type: 'checkbox', name: 'im-whole' }); wl.append(wc, ' 모든 장을 원본 HTML 그대로 두기(객체로 바꾸지 않음)'); el.appendChild(wl);
  if (S.dirty) el.appendChild(h('p', 'im-warn', '저장하지 않은 변경이 있습니다. 「새 문서로」 가져오면 지금 문서는 닫힙니다(되돌리기 안 됨).'));
  const val = n => (el.querySelector(`input[name="im-${n}"]:checked`) || {}).value;
  return { el, get: () => ({ where: val('where'), how: val('over'), pageHow: val('page'), whole: wc.checked }) };
}

// 고른 것 → { text, name, files(Map), htmlDir }
async function readSource(src) {
  if (src.text != null) return { text: src.text, name: src.name || 'HTML', files: new Map(), htmlDir: src.serverName && src.name.includes('/') ? src.name.slice(0, src.name.lastIndexOf('/') + 1) : '' };
  const list = src.files || [], htmls = list.filter(f => /\.html?$/i.test(f.path));
  if (!htmls.length) throw new Error('고른 것 안에 HTML 파일이 없습니다');
  // 여러 개면 가장 얕은 곳의 index.html, 없으면 가장 얕은 HTML
  htmls.sort((a, b) => a.path.split('/').length - b.path.split('/').length || (/index\.html?$/i.test(b.path) - /index\.html?$/i.test(a.path)));
  const main = htmls[0], files = new Map();
  list.forEach(f => { files.set(f.path, f.file); const base = '*' + f.path.split('/').pop().toLowerCase(); if (!files.has(base)) files.set(base, f.file); });
  return { text: await main.file.text(), name: main.path.split('/').pop(), files, htmlDir: main.path.includes('/') ? main.path.slice(0, main.path.lastIndexOf('/') + 1) : '' };
}
async function start(m, st, opts, prog) {
  if (busy) return false;
  if (!st.src) { prog.textContent = '가져올 HTML 파일이나 글을 먼저 고르세요.'; return false; }
  const o = opts.get(); busy = true; m.el.classList.add('im-busy');
  const bar = h('div', 'im-bar'), fill = h('i'), msg = h('p', 'im-msg', '준비 중'); bar.appendChild(fill); prog.replaceChildren(bar, msg);
  try {
    const src = await readSource(st.src);
    const res = await runImport(src.text, { M, files: src.files, htmlDir: src.htmlDir, serverName: !!st.src.serverName, base: st.src.base || undefined,
      how: o.how, pageHow: o.pageHow, whole: o.whole, font: o.where === 'append' ? S.doc.theme.fonts.body : undefined }, p => {
      if (p.of) fill.style.width = Math.round(p.at / p.of * 100) + '%';
      if (p.note) msg.textContent = p.note;
    });
    apply(res, o.where, src.name);
    m.close(); summary(res, src.name, o);
  } catch (e) {
    console.error('[가져오기]', e); msg.textContent = '가져오지 못했습니다: ' + e.message;
    return false;
  } finally { busy = false; m.el.classList.remove('im-busy'); }
  return false;
}
// 결과를 문서에 넣는다: 새 문서(불러오기) 또는 지금 문서 뒤에(되돌리기 한 칸)
function apply(res, where, name) {
  if (where === 'append') {
    const at = S.doc.slides.length;
    S.commit('HTML 가져오기', d => { d.slides.push(...res.slides); Object.assign(d.assets, res.assets); });
    S.setCur(at);
    return;
  }
  const doc = M.newDoc((res.title || name || '가져온 HTML').replace(/\.html?$/i, ''));
  doc.slides = res.slides; doc.assets = res.assets;
  if (res.font) doc.theme.fonts = { heading: res.font, body: res.font };
  S.load(M.normalize(doc));
  if (ctx.io) ctx.io.setFile(null);  // 가져온 문서는 원본 HTML 을 덮어쓰지 않는다. 처음 저장 때 새 번호 파일
}

// ---------- 결과 요약 창 ----------
function summary(res, name, o) {
  const R = res.reports, count = k => R.filter(r => r.mode === k).length;
  const chars = R.reduce((s, r) => s + (r.chars || 0), 0), kept = R.reduce((s, r) => s + Math.min(r.kept || 0, r.chars || 0), 0);
  const objs = {}; res.slides.forEach(s => s.objects.forEach(x => { objs[x.type] = (objs[x.type] || 0) + 1; }));
  const why = {}; R.filter(r => r.mode === 'whole').forEach(r => { why[r.why] = (why[r.why] || 0) + 1; });
  const rec = { name, at: new Date().toISOString(), where: o.where, slides: res.slides.length, deck: res.deck, objects: objs,
    liveParts: R.reduce((s, r) => s + (r.live || 0), 0), whole: count('whole'), whyWhole: why, fit: count('fit'), split: count('split'),
    chars, kept, keepRate: chars ? Math.round(kept / chars * 1000) / 10 : 100, missing: res.missing, retries: res.retries, ms: res.ms, font: res.font, navButtons: res.navButtons, reports: R };
  HE_last = rec; ctx.lastImport = rec;
  const tb = h('table', 'im-sum'), row = (k, v) => { const tr = h('tr'); tr.append(h('th', null, k), h('td', null, v)); tb.appendChild(tr); };
  row('가져온 장', rec.slides + '장' + (res.deck ? ' (발표 장 ' + res.deck.count + '개를 찾음)' : ' (발표 장이 아닌 페이지)'));
  row('객체로 바꿈', ['text 글상자', 'shape 도형', 'image 그림', 'table 표'].map(x => { const [k, t] = x.split(' '); return t + ' ' + (objs[k] || 0); }).join(' · '));
  row('살려 둔 칸', rec.liveParts + '곳 (누르면 바뀌는 부분을 원본 HTML 그대로 둠)');
  row('장 통째로 둠', rec.whole + '장' + (rec.whole ? ' — ' + Object.entries(why).map(([k, v]) => k + ' ' + v).join(', ') : ''));
  if (rec.fit) row('줄여 맞춤', rec.fit + '장');
  row('글자 보존', rec.keepRate + '% (' + kept + ' / ' + chars + '자)');
  row('못 찾은 자원', res.missing.length ? res.missing.length + '개: ' + res.missing.slice(0, 6).join(', ') + (res.missing.length > 6 ? ' …' : '') : '없음');
  row('걸린 시간', (res.ms / 1000).toFixed(1) + '초' + (res.retries ? ' (멈춰서 다시 연 횟수 ' + res.retries + ')' : ''));
  const box = h('div'); box.append(tb, h('p', 'im-tip', '살려 둔 칸과 통째로 둔 장은 고른 뒤 오른쪽 속성 칸에서 「안에서 눌러 보기」「안의 글 고치기」「객체로 풀기」를 쓸 수 있습니다.'));
  ctx.ui.modal('가져오기 결과', box, [{ label: '확인', primary: true }]).el.classList.add('im-modal', 'im-result');
  ctx.ui.status('HTML 가져오기: ' + rec.slides + '장, 글자 보존 ' + rec.keepRate + '%');
}

// ---------- 속성 칸: HTML 묶음 ----------
function htmlSection(box, objs) {
  if (objs.length !== 1) { box.appendChild(h('p', 'muted pn-hint', 'HTML 묶음 ' + objs.length + '개를 골랐습니다.')); return; }
  const o = objs[0], c = o.clip;
  box.appendChild(h('p', 'im-info', (c ? '원본 화면 중 살려 둔 칸' : '원본 HTML') + ' · 원본 ' + Math.round(c ? c.w : o.srcW || o.w) + '×' + Math.round(c ? c.h : o.srcH || o.h) + ' · ' + Math.round((o.html || '').length / 1024) + 'KB'));
  const btns = h('div', 'im-btns');
  const b = (label, title, run, on) => { const x = h('button', on ? 'on' : null, label); x.title = title; x.dataset.im = title; x.onclick = run; btns.appendChild(x); return x; };
  b(live === o.id ? '눌러 보기 끄기' : '안에서 눌러 보기', 'live', () => setLive(live === o.id ? null : o.id), live === o.id);
  b('안의 글 고치기', 'text', () => editText(o));
  b('코드 보기·고치기', 'code', () => editCode(o));
  b('객체로 풀기', 'unwrap', () => unwrap(o).catch(e => ctx.ui.toast('객체로 풀지 못했습니다: ' + e.message, 5000)));
  b('원본 크기로', 'size', () => resetSize(o));
  box.appendChild(btns);
  if (live === o.id) box.appendChild(h('p', 'im-tip', '지금은 무대에서 이 묶음 안을 눌러 볼 수 있습니다. 옮기거나 크기를 바꾸려면 끄세요.'));
}
function resetSize(o) {
  const w = o.clip ? o.clip.w : o.srcW, hh = o.clip ? o.clip.h : o.srcH;
  if (!w || !hh) return;
  S.commit('원본 크기로', d => { const x = M.find(d.slides[S.cur], o.id); if (x) { x.w = Math.round(w); x.h = Math.round(hh); } });
}
// 코드 보기·고치기: 고친 코드는 같은 격리 틀에서 돈다
function editCode(o) {
  if (!o) return;
  // 자산으로 뺀 style·script 글은 그 자리에 풀어 보이고, 바꾸면 다시 자산으로 뺀다
  const shown = inlineBlocks(o.html, S.doc.assets);
  const ta = Object.assign(h('textarea', 'im-code'), { value: shown, spellcheck: false });
  const m = ctx.ui.modal('HTML 묶음 코드', ta, [{ label: '취소' }, { label: '바꾸기', primary: true, run: () => {
    if (ta.value === shown) return;
    const assets = {}, A = assetAdder({ ...S.doc.assets }), x = { type: 'html', html: ta.value };
    packAssets([x], (src, any) => { const v = A(src, any); if (/^asset:/.test(v) && !S.doc.assets[v.slice(6)]) assets[v.slice(6)] = src; return v; });
    S.commit('HTML 코드 고침', d => { const y = M.find(d.slides[S.cur], o.id); if (y) y.html = x.html; Object.assign(d.assets, assets); });
  } }]);
  m.el.classList.add('im-modal', 'im-wide');
}

// ---------- 안의 글 고치기: 스크립트 없이 연 사본(designMode)에서 고치고, 글만 원본에 옮긴다 ----------
function editText(o) {
  if (!o || o.type !== 'html') return;
  const sw = o.srcW || o.w, sh = o.srcH || o.h, c = o.clip || { x: 0, y: 0, w: sw, h: sh };
  const k = Math.min(1, 960 / c.w, 560 / c.h), box = h('div', 'im-edit'), f = h('iframe');
  box.style.width = Math.round(c.w * k) + 'px'; box.style.height = Math.round(c.h * k) + 'px';
  f.setAttribute('sandbox', 'allow-same-origin');  // 스크립트는 돌지 않는다(편집기 쪽에서 고칠 수 있게 같은 출처만)
  f.style.cssText = `width:${sw}px;height:${sh}px;transform:scale(${k});transform-origin:0 0;position:absolute;left:${-c.x * k}px;top:${-c.y * k}px;border:0`;
  // 사본의 스크립트는 type 을 앞에 덧붙여 실행하지 않는 글로 둔다(같은 이름 속성은 앞의 것이 이김) → 막힌 실행 콘솔 오류도 없음
  f.srcdoc = unpackAssets(o.html, S.doc.assets).replace(/<script\b/gi, '<script' + IM_OFF);
  f.onload = () => {
    const d = f.contentDocument; if (!d) return;
    d.designMode = 'on';
    const sy = /scrollTo\(0,(\d+)\)/.exec(o.html || ''); if (sy) f.contentWindow.scrollTo(0, +sy[1]);
  };
  box.appendChild(f);
  const wrapEl = h('div'); wrapEl.append(h('p', 'im-tip', '글을 눌러 바로 고치세요. 바꾼 글만 원본 HTML 에 옮깁니다(누르면 바뀌는 동작은 그대로).'), box);
  const m = ctx.ui.modal('HTML 묶음 안의 글 고치기', wrapEl, [{ label: '취소' }, { label: '바꾸기', primary: true, run: () => {
    const d = f.contentDocument; if (!d) return;
    const html = mergeText(o.html || '', d);
    if (html === o.html) { ctx.ui.toast('바뀐 글이 없습니다'); return; }
    S.commit('HTML 묶음 글 고침', dd => { const x = M.find(dd.slides[S.cur], o.id); if (x) x.html = html; });
  } }]);
  m.el.classList.add('im-modal', 'im-wide');
  ctx.htmlEditFrame = f;  // 시험용
}
const IM_OFF_T = 'text/x-im-off', IM_OFF = ' type="' + IM_OFF_T + '"';
// 고친 사본의 글을 원본에 옮긴다(data-im-n 으로 같은 요소를 찾음). 요소 짜임이 바뀐 곳만 안쪽을 통째로 바꾼다
export function mergeText(html, ed) {
  const P = new DOMParser().parseFromString(html, 'text/html');
  const kids = e => [...e.children].map(x => x.getAttribute('data-im-n') || '+').join(',');
  const texts = e => [...e.childNodes].filter(x => x.nodeType === 3);
  let changed = 0;
  ed.body.querySelectorAll('[data-im-n]').forEach(e => {
    if (/^(SCRIPT|STYLE)$/.test(e.tagName)) return;
    const o = P.querySelector(`[data-im-n="${e.getAttribute('data-im-n')}"]`); if (!o) return;
    const et = texts(e), ot = texts(o);
    if (kids(e) === kids(o) && et.length === ot.length) {
      et.forEach((t, i) => { if (ot[i].nodeValue !== t.nodeValue) { ot[i].nodeValue = t.nodeValue; changed++; } });
    } else {
      // 짜임이 바뀐 곳: 안쪽을 통째로 바꾸되, 안의 스크립트는 원본 것으로 되돌린다
      const keep = new Map([...o.querySelectorAll('script[data-im-n]')].map(s => [s.getAttribute('data-im-n'), s]));
      const old = o.innerHTML; o.innerHTML = e.innerHTML;
      o.querySelectorAll('script').forEach(s => { const k = keep.get(s.getAttribute('data-im-n')); if (k) s.replaceWith(k); else if (s.getAttribute('type') === IM_OFF_T) s.removeAttribute('type'); });
      if (o.innerHTML !== old) changed++;
    }
  });
  if (!changed) return html;
  return (P.doctype ? '<!DOCTYPE ' + P.doctype.name + '>\n' : '') + P.documentElement.outerHTML;
}

// ---------- 객체로 풀기: 묶음을 다시 띄워 보이는 칸을 재고 글·도형·그림·표로 바꾼다 ----------
async function unwrap(o) {
  ctx.ui.status('객체로 푸는 중…');
  const sw = o.srcW || o.w, sh = o.srcH || o.h, c = o.clip || { x: 0, y: 0, w: sw, h: sh };
  const fr = await openFrame(wrapHTML(unpackAssets(o.html, S.doc.assets)), { w: sw, h: sh });
  let r; try { r = await fr.call('region', {}, 30000); } finally { fr.close(); }
  const k = o.w / c.w, T = { k, dx: o.x - c.x * k, dy: o.y - c.y * k };
  const inside = it => it.x + it.w > c.x + 1 && it.x < c.x + c.w - 1 && it.y + it.h > c.y + 1 && it.y < c.y + c.h - 1;
  const assets = {}, A = assetAdder({ ...S.doc.assets });
  const add = src => { const v = A(src); if (/^asset:/.test(v)) { const id = v.slice(6); if (!S.doc.assets[id]) assets[id] = src; } return v; };
  const objs = r.items.filter(inside).map(it => itemToObj(M, it, T, add, S.doc.theme.fonts.body)).filter(Boolean);
  if (!objs.length) throw new Error('안에서 바꿀 글·그림을 찾지 못했습니다');
  S.commit('객체로 풀기', d => {
    const arr = d.slides[S.cur].objects, i = arr.findIndex(x => x.id === o.id); if (i < 0) return;
    arr.splice(i, 1, ...objs); Object.assign(d.assets, assets);
  });
  if (live === o.id) live = null;
  S.setSel(objs.map(x => x.id));
  ctx.ui.status('객체로 풀었습니다: ' + objs.length + '개');
}
