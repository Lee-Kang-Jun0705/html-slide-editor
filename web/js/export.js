// 내보내기 모듈: 파일 탭의 「내보내기」 묶음(PPT·워드·한글·PDF).
// 파일은 서버(/api/export)가 파이썬·Playwright 로 만들어 문서 폴더에 번호 붙은 새 판으로 남긴다.
// PDF 는 서버에 Playwright 가 있으면 서버가, 없으면 새 창에서 인쇄(PDF로 저장)로 만든다.
const LABEL = { pptx: 'PPT', docx: '워드', hwpx: '한글', pdf: 'PDF' };
const TITLES = {
  pptx: '발표 파일(.pptx)로 내보내기. 글·표·그림은 PowerPoint 에서 고칠 수 있습니다',
  docx: '워드 문서(.docx)로 내보내기. 장 하나가 가로 쪽 한 장이 됩니다',
  hwpx: '한글 문서(.hwpx)로 내보내기. 장 하나가 가로 쪽 한 장이 됩니다',
  pdf: 'PDF 로 내보내기. 장 하나가 쪽 하나가 됩니다',
};

export function install(ctx) {
  let busy = false;
  let info = null;   // 서버가 쓸 수 있는 프로그램({python, playwright}). 눌렀을 때 바로 쓰도록 미리 받아 둔다

  async function loadInfo() {
    try {
      const r = await fetch('/api/export-info');
      if (r.ok) info = await r.json();
    } catch (e) { /* 서버가 없으면 인쇄 창 방식만 쓴다 */ }
    return info;
  }

  // 서버에 문서를 보내 파일을 만든다. 실패하면 서버가 준 안내 글로 오류를 낸다
  async function post(fmt, extra = {}) {
    const doc = ctx.store.doc;
    const r = await fetch('/api/export', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fmt, doc, name: doc.title, ...extra }),
    });
    let j = null;
    try { j = await r.json(); } catch (e) { /* 본문이 JSON 이 아니면 상태 번호만 알린다 */ }
    if (!r.ok) throw new Error((j && j.error) || '서버 오류 ' + r.status);
    return j;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // 완료 창: 파일 이름·저장 위치·내려받기 링크·경고 목록
  function showDone(fmt, j) {
    const box = el('div', 'ex-done');
    box.appendChild(el('div', 'ex-name', j.name));
    box.appendChild(el('div', 'ex-path', '저장 위치: ' + j.path));
    const a = el('a', 'ex-link', LABEL[fmt] + ' 파일 내려받기');
    a.href = j.url; a.download = j.name;
    box.appendChild(a);
    const warns = j.warnings || [];
    if (warns.length) {
      box.appendChild(el('div', 'ex-warn-head', '확인해 주세요 (' + warns.length + ')'));
      const ul = el('ul', 'ex-warns');
      warns.forEach(w => ul.appendChild(el('li', null, w)));
      box.appendChild(ul);
    }
    ctx.ui.modal(LABEL[fmt] + ' 내보내기 완료', box, [{ label: '닫기', primary: true }]);
  }

  function showError(fmt, msg) {
    const box = el('div', 'ex-err', msg);
    ctx.ui.modal(LABEL[fmt] + ' 내보내기를 못 했습니다', box, [{ label: '닫기', primary: true }]);
  }

  // 서버가 만드는 형식(pptx·docx·hwpx, 그리고 서버 PDF)
  async function viaServer(fmt, extra) {
    ctx.ui.toast(LABEL[fmt] + ' 파일을 만드는 중입니다…', 120000);
    const j = await post(fmt, extra);
    ctx.ui.toast(LABEL[fmt] + ' 파일을 만들었습니다', 1800);
    showDone(fmt, j);
  }

  // 인쇄 창 방식: 눌린 직후 새 창을 먼저 열어야 팝업으로 막히지 않는다
  async function viaPrint() {
    const w = window.open('', '_blank');
    if (!w) { ctx.ui.toast('새 창이 막혔습니다. 주소창 오른쪽의 팝업 허용을 누른 뒤 다시 눌러 주세요', 6000); return; }
    w.document.title = 'PDF 준비 중';
    w.document.body.textContent = 'PDF 를 준비하는 중입니다…';
    try {
      const doc = ctx.store.doc, size = doc.size || { w: 1280, h: 720 };
      const html = await ctx.io.build(doc);
      const page = `<style>@page{size:${size.w}px ${size.h}px;margin:0}</style></head>`;
      w.document.open(); w.document.write(html.replace('</head>', () => page)); w.document.close();
      printWhenReady(w);
      ctx.ui.toast('인쇄 창에서 대상을 「PDF로 저장」으로 고른 뒤 저장하세요', 7000);
    } catch (e) { w.close(); throw e; }
  }

  // 그림·글꼴이 다 그려진 뒤에 인쇄 창을 띄운다(최대 20초)
  function printWhenReady(w) {
    const t0 = Date.now();
    const timer = setInterval(() => {
      if (w.closed) { clearInterval(timer); return; }
      if (w.document.readyState === 'complete' || Date.now() - t0 > 20000) {
        clearInterval(timer);
        setTimeout(() => { w.focus(); w.print(); }, 600);
      }
    }, 150);
  }

  async function run(fmt) {
    if (busy) { ctx.ui.toast('지금 다른 내보내기를 하고 있습니다. 끝난 뒤 다시 눌러 주세요'); return; }
    busy = true;
    try {
      if (fmt === 'pdf' && !(info && info.playwright)) await viaPrint();
      else if (fmt === 'pdf') await viaServer('pdf', { html: await ctx.io.build(ctx.store.doc) });
      else await viaServer(fmt);
    } catch (e) {
      console.error('[내보내기]', fmt, e);
      ctx.ui.toast('', 1);
      showError(fmt, e.message || String(e));
    } finally { busy = false; }
  }

  Object.keys(LABEL).forEach(fmt => ctx.addCommand('export-' + fmt, () => run(fmt), { title: TITLES[fmt] }));
  ctx.ui.addButtons('file', '내보내기', Object.keys(LABEL).map(f => ({ cmd: 'export-' + f, label: LABEL[f], title: TITLES[f] })));
  loadInfo();
}
