// 저장·열기: 문서 JSON 을 품은 HTML 한 파일로 저장(그대로 발표용으로 열림). 연 파일이 있으면 덮어쓰고, 처음 저장·「새 판으로 저장」은 번호 붙은 새 파일
import { normalize } from './model.js';

const DRAFT = 'he-draft-v1';
const DRAFT_FILE = 'he-draft-file';  // 되살린 임시 보관본이 묶인 파일 이름(새로고침 뒤에도 덮어쓰기 유지)
const DRAFT_MTIME = 'he-draft-mtime';  // 그 파일을 열거나 저장했을 때의 파일 시각(바깥에서 고쳤는지 견줄 때)
let libCache = null;

async function lib() {
  if (libCache) return libCache;
  const [render, viewer, css] = await Promise.all(['js/render.js', 'js/viewer.js', 'css/viewer.css'].map(u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); })));
  return (libCache = { render, viewer, css });
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// </script> 가 문서 글 안에 있어도 깨지지 않게 < 를 바꿔 넣는다
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
const embed = s => s.replace(/</g, '\\u003c').split(LS).join('\\u2028').split(PS).join('\\u2029');

// extraCSS: 기능 모듈이 저장 파일에 넣을 CSS(예: 글꼴 @font-face). ctx.saveCSS 에 async () => 'css' 를 더한다
export async function buildHTML(doc, extraCSS = '') {
  const L = await lib();
  return '<!DOCTYPE html>\n<!-- HTML편집기 문서: 편집기(HTML 편집기 열기.command)에서 「열기」로 다시 고칠 수 있습니다 -->\n' +
    '<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${esc(doc.title || '발표')}</title><meta name="generator" content="HTML편집기">` +
    `<style>${extraCSS}\n${L.css}</style></head><body>` +
    `<script type="application/json" id="he-doc">${embed(JSON.stringify(doc))}</script>` +
    `<script>${L.render.replace(/<\/script/gi, '<\\/script')}</script><script>${L.viewer.replace(/<\/script/gi, '<\\/script')}</script>` +
    '</body></html>\n';
}

// HTML 글에서 편집기 문서를 꺼낸다. 편집기 문서가 아니면 null
export function parseDocHTML(text) {
  const d = new DOMParser().parseFromString(text, 'text/html');
  const tag = d.getElementById('he-doc');
  if (!tag) return null;
  return normalize(JSON.parse(tag.textContent));
}

export function createIO(ctx) {
  ctx.saveCSS = ctx.saveCSS || [];
  const build = async doc => buildHTML(doc, (await Promise.all(ctx.saveCSS.map(f => Promise.resolve(f(doc)).catch(e => { console.warn('saveCSS', e); return ''; })))).join('\n'));
  const io = {
    build,
    lastName: null,
    fileName: localStorage.getItem(DRAFT_FILE) || null,  // 지금 문서가 묶인 문서/ 안 파일. 있으면 저장 때 덮어쓴다
    fileMtime: Number(localStorage.getItem(DRAFT_MTIME)) || null,
    setFile(name, mtime) {
      io.fileName = name || null; io.fileMtime = name && typeof mtime === 'number' ? mtime : null;
      try {
        name ? localStorage.setItem(DRAFT_FILE, name) : localStorage.removeItem(DRAFT_FILE);
        io.fileMtime ? localStorage.setItem(DRAFT_MTIME, String(io.fileMtime)) : localStorage.removeItem(DRAFT_MTIME);
      } catch (e) { /* 임시 보관을 못 써도 저장은 된다 */ }
    },
    // asNew: 「새 판으로 저장」 — 묶인 파일이 있어도 번호를 붙인 새 파일로. force: 바깥에서 바뀌었어도 덮어쓰기
    async save(asNew, force) {
      ctx.store.emit('beforesave');  // 적던 메모처럼 아직 넣지 않은 글을 먼저 넣는다
      const doc = ctx.store.doc;
      const html = await build(doc);
      const over = !asNew && io.fileName;
      const r = await fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: over ? io.fileName : (doc.title || '새 발표'), overwrite: !!over, baseMtime: over ? io.fileMtime : null, force: !!force, base: io.fileName, html }) });
      if (r.status === 409) { conflict(ctx, io); return { conflict: true }; }
      if (!r.ok) throw new Error('저장 실패: ' + (await r.text()));
      const j = await r.json();
      io.lastName = j.name; io.setFile(j.name, j.mtime); ctx.store.dirty = false;
      ctx.ui.toast((j.overwrote ? '덮어썼습니다: 문서/' : '새 파일로 저장했습니다: 문서/') + j.name);
      ctx.store.emit('saved', j);
      return j;
    },
    // 내 컴퓨터로 내려받기(서버 없이도)
    async download() {
      const html = await build(ctx.store.doc);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      a.download = (ctx.store.doc.title || '발표') + '.html'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    },
    async present(from) {
      const html = await build(ctx.store.doc);
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      const w = window.open(url + '#' + ((from ?? ctx.store.cur) + 1), '_blank');
      if (!w) ctx.ui.toast('팝업이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요');
    },
    // 임시 보관(브라우저 안): 닫혔다 열어도 마지막 작업을 되살린다
    saveDraft() { try { localStorage.setItem(DRAFT, JSON.stringify(ctx.store.doc)); } catch (e) { console.warn('임시 보관 실패(그림이 너무 큼):', e.message); } },
    loadDraft() { try { const t = localStorage.getItem(DRAFT); return t ? normalize(JSON.parse(t)) : null; } catch { return null; } },
  };
  Object.assign(io, openers(ctx, io));
  let t = 0;
  ctx.store.on('doc', () => { clearTimeout(t); t = setTimeout(io.saveDraft, 800); });
  return io;
}

// 열기 묶음: 서버 문서·내 컴퓨터 파일·가져오기로 넘기기(createIO 가 길어 따로 뺐다)
function openers(ctx, io) {
  return {
    // 글로 받은 HTML 열기: 편집기 문서면 그대로, 아니면 가져오기(E1)로 넘긴다
    // fromServer: 문서/ 안 파일이면 true. 편집기 문서로 열린 경우에만 저장 때 그 파일에 덮어쓴다
    async openText(text, name, fromServer) {
      const doc = parseDocHTML(text);
      if (doc) { ctx.store.load(doc); io.setFile(fromServer ? name : null, fromServer); ctx.ui.toast('열었습니다: ' + (name || doc.title)); return true; }
      if (ctx.importHTML) return ctx.importHTML(text, name);
      ctx.ui.toast('편집기 문서가 아닙니다. 「HTML 가져오기」 기능이 아직 없습니다'); return false;
    },
    async openServer(name) {
      const r = await fetch('/api/file?name=' + encodeURIComponent(name));
      if (!r.ok) throw new Error('열기 실패: ' + r.status);
      io.lastName = name;
      return io.openText(await r.text(), name, Number(r.headers.get('X-Mtime')) || true);
    },
    openLocal() {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.html,.htm,text/html';
      inp.onchange = async () => { const f = inp.files[0]; if (f) io.openText(await f.text(), f.name).catch(e => ctx.ui.toast(e.message)); };
      inp.click();
    },
    async openDialog() {
      const list = await fetch('/api/list').then(r => r.json()).catch(() => []);
      const box = document.createElement('div'); box.className = 'open-list';
      if (!list.length) box.innerHTML = '<p class="muted">저장한 문서가 아직 없습니다.</p>';
      list.forEach(f => {
        const b = document.createElement('button'); b.className = 'open-item';
        const d = new Date(f.mtime);
        b.innerHTML = `<b></b><span class="muted"></span>`;
        b.querySelector('b').textContent = f.name;
        b.querySelector('span').textContent = `${d.toLocaleString('ko-KR')} · ${Math.round(f.size / 1024)}KB`;
        b.onclick = () => { m.close(); io.openServer(f.name).catch(e => ctx.ui.toast(e.message)); };
        box.appendChild(b);
      });
      const m = ctx.ui.modal('문서 열기', box, [{ label: '내 컴퓨터에서 HTML 고르기…', run: () => { m.close(); io.openLocal(); } }, { label: '닫기' }]);
    },
  };
}

// 연 파일이 편집기 밖에서 바뀌었을 때(예: Claude 가 메모를 보고 고침) 무엇을 할지 묻는다
function conflict(ctx, io) {
  const name = io.fileName;
  ctx.ui.modal('파일이 편집기 밖에서 바뀌었습니다',
    `「${name}」을 연 뒤 다른 곳(예: Claude)에서 고쳤습니다. 그대로 저장하면 그 고친 내용이 지워집니다.`,
    [
      { label: '바뀐 파일 다시 열기(지금 화면의 고친 것은 버림)', primary: true, run: () => io.openServer(name).catch(e => ctx.ui.toast(e.message)) },
      { label: '지금 화면을 새 판으로 저장', run: () => io.save(true).catch(e => ctx.ui.toast(e.message)) },
      { label: '그래도 덮어쓰기', run: () => io.save(false, true).catch(e => ctx.ui.toast(e.message)) },
      { label: '닫기' },
    ]);
}

// 창으로 돌아올 때 묶인 파일이 바깥에서 바뀌었으면 알린다. 고친 것이 없으면 바로 다시 열지 묻고, 있으면 저장 때 묻는다
export function watchFile(ctx, io) {
  let asked = 0;
  const check = async () => {
    if (!io.fileName || !io.fileMtime || document.querySelector('.modal-back')) return;
    const j = await fetch('/api/stat?name=' + encodeURIComponent(io.fileName)).then(r => r.json()).catch(() => null);
    if (!j || !j.mtime || Math.abs(j.mtime - io.fileMtime) <= 1 || j.mtime === asked) return;
    asked = j.mtime;
    if (ctx.store.dirty) { ctx.ui.toast('연 파일이 편집기 밖에서 바뀌었습니다. 저장할 때 어떻게 할지 묻습니다', 5000); return; }
    ctx.ui.modal('파일이 편집기 밖에서 바뀌었습니다', `「${io.fileName}」이 바뀌었습니다(예: Claude 가 메모를 보고 고침). 바뀐 내용으로 다시 열까요?`,
      [{ label: '다시 열기', primary: true, run: () => io.openServer(io.fileName).catch(e => ctx.ui.toast(e.message)) }, { label: '나중에' }]);
  };
  addEventListener('focus', check);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  return check;
}
