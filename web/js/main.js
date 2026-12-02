// 편집기 시작점: 상태·화면·저장을 만들고, 명령·단축키·띠(리본)·창·알림을 묶은 ctx 를 각 기능 모듈에 넘긴다
// 기능 모듈은 export function install(ctx) 하나를 가진다. 하나가 실패해도 나머지는 돈다
import { createStore } from './store.js';
import { createView } from './view.js';
import { createIO, watchFile } from './io.js';
import * as model from './model.js';

const MODULES = ['canvas', 'panels', 'media', 'slides', 'packs', 'import', 'export', 'memo'];
const TABS = [['file', '파일'], ['home', '홈'], ['insert', '삽입'], ['arrange', '정렬'], ['design', '디자인'], ['view', '보기']];
const isMac = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent);

const ctx = { isMac, R: window.HERender, model, commands: {}, editors: {}, propSections: {}, editing: null, modules: {} };
ctx.store = createStore(model.newDoc());

// ---- 화면 도구: 알림, 창, 띠 ----
ctx.ui = {
  toast(msg, ms = 2600) {
    const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), ms);
  },
  // buttons: [{label, run, primary}] — run 이 false 를 돌려주면 창을 닫지 않는다
  modal(title, body, buttons = [{ label: '닫기' }]) {
    const root = document.getElementById('modal-root');
    const back = document.createElement('div'); back.className = 'modal-back';
    const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog');
    const h = document.createElement('h3'); h.textContent = title;
    const b = document.createElement('div'); b.className = 'modal-body';
    if (typeof body === 'string') b.textContent = body; else b.appendChild(body);
    const f = document.createElement('div'); f.className = 'modal-foot';
    const api = { el: m, body: b, close() { back.remove(); document.removeEventListener('keydown', onKey, true); api.onclose && api.onclose(); } };
    buttons.forEach(bt => {
      const x = document.createElement('button'); x.textContent = bt.label; if (bt.primary) x.className = 'primary';
      x.onclick = async () => { if (bt.run && (await bt.run(api)) === false) return; api.close(); };
      f.appendChild(x);
    });
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', e => { if (e.target === back) api.close(); });
    m.append(h, b, f); back.appendChild(m); root.appendChild(back);
    return api;
  },
  // 띠의 한 묶음 칸을 돌려준다(없으면 만듦). tab: home|insert|arrange|design|view
  group(tab, label) {
    const pane = document.querySelector(`.rb-tab[data-tab="${tab}"]`);
    let g = [...pane.children].find(x => x.dataset.label === label);
    if (!g) {
      g = document.createElement('div'); g.className = 'rb-group'; g.dataset.label = label;
      const body = document.createElement('div'); body.className = 'rb-body';
      const l = document.createElement('div'); l.className = 'rb-label'; l.textContent = label;
      g.append(body, l); pane.appendChild(g);
    }
    return g.firstChild;
  },
  // 명령 단추 하나 만들기: {cmd, label, title}
  button({ cmd, label, title, cls }) {
    const b = document.createElement('button'); b.dataset.cmd = cmd; b.textContent = label;
    const c = ctx.commands[cmd]; b.title = title || (c && c.title) || label; if (cls) b.className = cls;
    return b;
  },
  addButtons(tab, label, specs) { const g = ctx.ui.group(tab, label); specs.forEach(s => g.appendChild(ctx.ui.button(s))); return g; },
  showTab(tab) {
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    document.querySelectorAll('.rb-tab').forEach(p => p.classList.toggle('on', p.dataset.tab === tab));
  },
  status(msg) { document.getElementById('st-msg').textContent = msg || ''; },
};

// ---- 명령·단축키 ----
// key 예: 'mod+z', 'mod+shift+z', 'delete', 'backspace', 'arrowleft', 'shift+arrowleft', 'f5'
// opts.when(): 고를 수 있는지(단추 흐리게), opts.inInput: 글 입력 중에도 단축키를 받음
ctx.addCommand = function (name, run, opts = {}) { ctx.commands[name] = { run, ...opts }; };
ctx.run = async function (name, arg) {
  const c = ctx.commands[name];
  if (!c) { ctx.ui.toast('아직 없는 기능: ' + name); return; }
  if (c.when && !c.when()) return;
  try { return await c.run(arg); } catch (e) { console.error('[명령]', name, e); ctx.ui.toast('오류: ' + e.message, 5000); }
};
function keyName(e) {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
  return [(isMac ? e.metaKey : e.ctrlKey) && 'mod', e.altKey && 'alt', e.shiftKey && 'shift', k].filter(Boolean).join('+');
}
document.addEventListener('keydown', e => {
  const k = keyName(e);
  const t = e.target, inInput = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
  if (document.querySelector('.modal-back')) return;
  for (const [name, c] of Object.entries(ctx.commands)) {
    const keys = [].concat(c.key || []);
    if (!keys.includes(k)) continue;
    if (inInput && !c.inInput) continue;
    if (c.when && !c.when()) continue;
    e.preventDefault(); ctx.run(name, e); return;
  }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-cmd]'); if (!b || b.disabled) return;
  ctx.run(b.dataset.cmd, b.dataset.arg);
});
// 단축키 표시: 맥은 ⌘·⇧, 윈도우는 Ctrl+·Shift+
ctx.keyLabel = t => isMac ? t : String(t).replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace(/⇧/g, 'Shift+').replace(/⌥/g, 'Alt+');
function refreshButtons() {
  document.querySelectorAll('[title]').forEach(b => { if (/[⌘⇧⌥]/.test(b.title)) b.title = ctx.keyLabel(b.title); });
  document.querySelectorAll('[data-cmd]').forEach(b => { const c = ctx.commands[b.dataset.cmd]; b.disabled = !!(c && c.when && !c.when()); });
}

// ---- 기본 명령 ----
const S = ctx.store;
ctx.addCommand('new', () => {
  if (S.dirty && !confirmLose()) return;
  S.load(model.newDoc()); ctx.io.setFile(null); ctx.view.layout();
}, { title: '새 문서' });
ctx.addCommand('open', () => ctx.io.openDialog(), { key: 'mod+o', title: '열기' });
ctx.addCommand('save', () => ctx.io.save(), { key: 'mod+s', inInput: true, title: '저장(연 파일에 덮어쓰기)' });
ctx.addCommand('save-new', () => ctx.io.save(true), { key: 'mod+shift+s', inInput: true, title: '새 판으로 저장' });
ctx.addCommand('download', () => ctx.io.download(), { title: '내려받기' });
ctx.addCommand('undo', () => { const l = S.undo(); if (l) ctx.ui.status('되돌림: ' + l); }, { key: 'mod+z', when: () => S.undoStack.length > 0 });
ctx.addCommand('redo', () => { const l = S.redo(); if (l) ctx.ui.status('다시 함: ' + l); }, { key: ['mod+shift+z', 'mod+y'], when: () => S.redoStack.length > 0 });
ctx.addCommand('present', () => ctx.io.present(), { key: 'f5', title: '발표' });
ctx.addCommand('zoom-in', () => ctx.view.setZoom(ctx.view.scale * 1.2), { key: 'mod+=' });
ctx.addCommand('zoom-out', () => ctx.view.setZoom(ctx.view.scale / 1.2), { key: 'mod+-' });
ctx.addCommand('zoom-fit', () => ctx.view.setZoom('fit'), { key: 'mod+0' });
// 저장 안 한 변경이 있을 때 확인(창으로). 간단히 브라우저 확인 대신 상태 줄 경고 후 두 번 누르면 진행
let loseArm = 0;
function confirmLose() {
  if (Date.now() - loseArm < 4000) return true;
  loseArm = Date.now(); ctx.ui.toast('저장하지 않은 변경이 있습니다. 한 번 더 누르면 진행합니다'); return false;
}

// ---- 화면 묶기 ----
function buildTabs() {
  const nav = document.getElementById('tabs'), rb = document.getElementById('ribbon');
  TABS.forEach(([id, label]) => {
    const b = document.createElement('button'); b.dataset.tab = id; b.textContent = label; b.onclick = () => ctx.ui.showTab(id); nav.appendChild(b);
    const p = document.createElement('div'); p.className = 'rb-tab'; p.dataset.tab = id; rb.appendChild(p);
  });
  ctx.ui.showTab('home');
}
function bindTitle() {
  const inp = document.getElementById('doc-title');
  const sync = () => { if (document.activeElement !== inp) inp.value = S.doc.title || ''; };
  inp.addEventListener('change', () => S.commit('문서 이름', d => { d.title = inp.value.trim() || '새 발표'; }));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
  S.on('doc', sync); sync();
}
function bindStatus() {
  const upd = () => {
    document.getElementById('st-slide').textContent = `${S.cur + 1} / ${S.doc.slides.length} 장`;
    document.getElementById('st-sel').textContent = S.sel.length ? `${S.sel.length}개 고름` : '';
    document.title = (S.dirty ? '● ' : '') + (S.doc.title || 'HTML 편집기') + ' — HTML 편집기';
    refreshButtons();
  };
  ['doc', 'sel', 'cur', 'saved'].forEach(ev => S.on(ev, upd)); upd();
}

async function start() {
  buildTabs();
  ctx.view = createView(ctx);
  ctx.io = createIO(ctx);
  window.HE = ctx;  // 시험·콘솔용
  bindTitle(); bindStatus();
  ctx.ui.addButtons('file', '문서', [{ cmd: 'new', label: '새 문서' }, { cmd: 'open', label: '열기' }, { cmd: 'save', label: '저장' }, { cmd: 'save-new', label: '새 판으로 저장' }, { cmd: 'download', label: 'HTML 내려받기' }]);
  ctx.ui.addButtons('view', '확대', [{ cmd: 'zoom-out', label: '축소' }, { cmd: 'zoom-fit', label: '화면에 맞춤' }, { cmd: 'zoom-in', label: '확대' }]);
  ctx.ui.addButtons('view', '발표', [{ cmd: 'present', label: '▶ 지금 장부터 발표' }]);
  for (const m of MODULES) {
    try { const mod = await import(`./${m}.js`); mod.install(ctx); ctx.modules[m] = true; }
    catch (e) { ctx.modules[m] = String(e.message || e); console.warn('[모듈 못 불러옴]', m, e); }
  }
  const draft = ctx.io.loadDraft();
  if (draft) { S.load(draft); ctx.ui.toast('마지막 작업을 되살렸습니다(브라우저 임시 보관)'); }
  else S.emit('doc', { loaded: true });
  ctx.view.layout(); ctx.view.render(); ctx.view.renderThumbs();
  S.on('doc', a => { if (a && a.loaded) ctx.view.layout(); });
  addEventListener('beforeunload', e => { if (S.dirty) { ctx.io.saveDraft(); } });
  S.emit('ready');
  watchFile(ctx, ctx.io);
  refreshButtons();
}
start();
