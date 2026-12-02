// 문서 상태·되돌리기 장부. 문서(doc)·현재 장(cur)·고른 객체(sel)를 들고, 바뀌면 이벤트를 알린다
// 이벤트: 'doc'(문서가 바뀜, 다시 그림) · 'live'(끌기 중 일부만 바뀜, ids 전달) · 'sel'(고른 것) · 'cur'(현재 장)
const LIMIT = 200;

function snap(doc) {
  const { assets, ...rest } = doc;  // 그림 자료는 장부에 넣지 않는다(커서 무거움). 지우지 않으므로 되돌려도 남아 있다
  return JSON.stringify(rest);
}

export function createStore(doc) {
  const ls = {};
  const s = {
    doc, cur: 0, sel: [], undoStack: [], redoStack: [], pending: null, dirty: false,
    on(ev, fn) { (ls[ev] = ls[ev] || []).push(fn); return () => { ls[ev] = ls[ev].filter(f => f !== fn); }; },
    emit(ev, arg) { (ls[ev] || []).forEach(f => { try { f(arg); } catch (e) { console.error('[store]', ev, e); } }); },
    slide() { return s.doc.slides[s.cur]; },
    // 한 번에 끝나는 변경: commit('이름', doc => { ...doc 고침 })
    commit(label, fn) {
      const before = snap(s.doc);
      fn(s.doc);
      const after = snap(s.doc);
      if (after === before) return false;
      s.undoStack.push({ label, data: before });
      if (s.undoStack.length > LIMIT) s.undoStack.shift();
      s.redoStack = [];
      s.fixCurSel();
      s.dirty = true;
      s.emit('doc', { label });
      return true;
    },
    // 끌기처럼 여러 번 바뀌는 변경: begin() → (doc 직접 고침 + live(ids)) … → end('이름') 또는 cancel()
    begin() { s.pending = snap(s.doc); },
    live(ids) { s.emit('live', ids); },
    end(label) {
      if (s.pending == null) return false;
      const before = s.pending; s.pending = null;
      if (snap(s.doc) === before) { s.emit('doc', { label: null }); return false; }
      s.undoStack.push({ label, data: before });
      if (s.undoStack.length > LIMIT) s.undoStack.shift();
      s.redoStack = [];
      s.dirty = true;
      s.emit('doc', { label });
      return true;
    },
    cancel() {
      if (s.pending == null) return;
      s.restore(s.pending); s.pending = null;
      s.emit('doc', { label: null });
    },
    restore(data) {
      const assets = s.doc.assets || {};
      s.doc = JSON.parse(data); s.doc.assets = assets;
      s.fixCurSel();
    },
    undo() {
      const u = s.undoStack.pop(); if (!u) return false;
      s.redoStack.push({ label: u.label, data: snap(s.doc) });
      s.restore(u.data); s.dirty = true;
      s.emit('doc', { label: '되돌리기: ' + u.label, history: true });
      return u.label;
    },
    redo() {
      const r = s.redoStack.pop(); if (!r) return false;
      s.undoStack.push({ label: r.label, data: snap(s.doc) });
      s.restore(r.data); s.dirty = true;
      s.emit('doc', { label: '다시 하기: ' + r.label, history: true });
      return r.label;
    },
    // 문서를 통째로 바꿈(열기·새 문서). 장부는 비운다
    load(doc) {
      s.doc = doc; s.cur = 0; s.sel = []; s.undoStack = []; s.redoStack = []; s.dirty = false;
      s.emit('doc', { label: null, loaded: true }); s.emit('cur'); s.emit('sel');
    },
    setCur(i) {
      i = Math.max(0, Math.min(s.doc.slides.length - 1, i));
      if (i === s.cur) return;
      s.cur = i; s.sel = []; s.emit('cur'); s.emit('sel');
    },
    setSel(ids) {
      ids = (ids || []).filter(Boolean);
      if (ids.join() === s.sel.join()) return;
      s.sel = ids; s.emit('sel');
    },
    // 장이 지워졌거나 객체가 사라졌으면 cur·sel 을 맞춘다
    fixCurSel() {
      if (s.cur >= s.doc.slides.length) s.cur = Math.max(0, s.doc.slides.length - 1);
      const ids = new Set((s.slide()?.objects || []).map(o => o.id));
      const keep = s.sel.filter(id => ids.has(id));
      if (keep.length !== s.sel.length) { s.sel = keep; s.emit('sel'); }
    },
  };
  return s;
}
