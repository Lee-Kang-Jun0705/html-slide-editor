// HTML 편집기 로컬 서버: 편집기 화면, 문서 저장·열기, 디자인 팩 보관본(읽기 전용)을 127.0.0.1 에서만 내준다
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const ROOT = __dirname;
const WEB = path.join(ROOT, 'web');
const DOCS = path.resolve(process.env.HE_DOCS || path.join(ROOT, '문서')); // 상대 경로로 줘도 절대 경로로 바꾼다(safeJoin 비교용)
// 디자인 팩 보관본: 환경변수 HE_DESIGN 이 있으면 그곳, 없으면 홈 폴더 바탕화면의 「디자인팩-사이트-보관/site」(보관본이 없는 컴퓨터는 web/data 묶음만 씀)
const DESIGN = process.env.HE_DESIGN || path.join(os.homedir(), 'Desktop', '디자인팩-사이트-보관', 'site');
const PORT = Number(process.env.PORT) || 48760;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.hwpx': 'application/hwp+zip', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
const EXPORT_FMTS = ['pptx', 'docx', 'hwpx', 'xlsx', 'pdf']; // 내보내기 형식(pdf 는 Playwright 가 있을 때만 서버에서 만든다)

// base 밖으로 나가는 경로(../ 등)는 null
function safeJoin(base, rel) {
  const f = path.resolve(base, '.' + path.sep + decodeURIComponent(rel));
  return f === base || f.startsWith(base + path.sep) ? f : null;
}
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, '없음');
    const head = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' };
    // HTML 묶음(sandbox, 출처 null)도 편집기 글꼴을 쓰게 글꼴 파일만 다른 출처에 연다
    if (file.startsWith(path.join(WEB, 'fonts') + path.sep)) head['Access-Control-Allow-Origin'] = '*';
    head['X-Mtime'] = String(st.mtimeMs);  // 편집기가 덮어쓰기 전에 「연 뒤 바깥에서 바뀌었나」를 견준다
    res.writeHead(200, head);
    fs.createReadStream(file).pipe(res);
  });
}
function readBody(req, limit) {
  return new Promise((ok, bad) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { bad(new Error('너무 큼')); req.destroy(); } else parts.push(c); });
    req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
    req.on('error', bad);
  });
}
// 같은 이름의 새 판: 이름 앞 번호를 하나 올린다(덮어쓰지 않음). 번호는 확장자(html·pptx·docx·hwpx·pdf)별로 센다
function nextName(base, ext) {
  ext = String(ext || 'html').replace(/^\./, '').toLowerCase();
  const clean = String(base || '새 문서').replace(/^\d+_/, '').replace(/\.(html?|pptx|docx|hwpx|pdf)$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 80) || '새 문서';
  fs.mkdirSync(DOCS, { recursive: true });
  let max = 0;
  for (const f of fs.readdirSync(DOCS)) {
    const m = f.match(/^(\d+)_(.*)\.([^.]+)$/);
    if (m && m[2] === clean && m[3].toLowerCase() === ext) max = Math.max(max, Number(m[1]));
  }
  return `${max + 1}_${clean}.${ext}`;
}
// 다른 사이트가 브라우저를 통해 이 서버에 쓰지 못하게 Host·Origin 을 확인
function trusted(req) {
  const host = req.headers.host || '';
  const okHost = host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`;
  const origin = req.headers.origin;
  return okHost && (!origin || origin === `http://${host}`);
}

// ---- 내보내기: 파이썬(tools/export_*.py)과 Playwright(있을 때만) 찾기 ----
let PY; // undefined=아직 안 찾음, null=없음
function findPython() {
  if (PY !== undefined) return PY;
  PY = null;
  const win = process.platform === 'win32';
  const cands = process.env.HE_PYTHON ? [[process.env.HE_PYTHON, []]] : win ? [['python', []], ['py', ['-3']], ['python3', []]] : [['python3', []], ['python', []]];
  for (const [cmd, pre] of cands) {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys;print(sys.version_info[0])'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (r.status === 0 && String(r.stdout).trim() === '3') { PY = { cmd, pre }; break; }
  }
  return PY;
}
let PW; // Playwright 모듈(없으면 null)
function findPlaywright() {
  if (PW !== undefined) return PW;
  PW = null;
  const cands = [process.env.HE_PLAYWRIGHT, path.join(os.homedir(), '.claude', 'node_modules', 'playwright'), 'playwright'].filter(Boolean);
  for (const c of cands) { try { PW = require(c); break; } catch (e) { /* 다음 후보 */ } }
  return PW;
}
const PIP_MSG = '파이썬 꾸러미가 없습니다. 터미널에서 「pip install python-pptx python-docx openpyxl lxml pillow pymupdf」(또는 pip install -r tools/requirements.txt)를 실행한 뒤 다시 눌러 주세요.';
const NO_PY_MSG = '파이썬 3 을 찾지 못했습니다. python.org 에서 파이썬 3 을 설치한 뒤(설치 때 「Add python to PATH」 체크) 다시 눌러 주세요.';
function httpError(code, msg) { const e = new Error(msg); e.code = code; return e; }

// tools/export_<형식>.py 를 돌린다: 문서 JSON 은 표준입력으로, 결과 파일은 out 에 쓰고, 표준출력 JSON({warnings})을 돌려준다
function runTool(fmt, payload, out) {
  return new Promise((ok, bad) => {
    const py = findPython();
    if (!py) return bad(httpError(501, NO_PY_MSG));
    const script = path.join(ROOT, 'tools', `export_${fmt}.py`);
    const p = spawn(py.cmd, [...py.pre, script, '--out', out], { cwd: ROOT, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    let so = '', se = '';
    const timer = setTimeout(() => p.kill(), 180000);
    p.stdout.on('data', d => { so += d; });
    p.stderr.on('data', d => { se += d; });
    p.on('error', e => { clearTimeout(timer); bad(e); });
    p.on('close', code => {
      clearTimeout(timer);
      // 결과 JSON 은 마지막 줄이다(그림 꾸러미 MuPDF 등이 표준출력에 메시지를 찍어도 경고를 잃지 않게)
      if (code === 0) { let r = {}; const last = so.trim().split('\n').pop() || ''; try { r = JSON.parse(last); } catch (e) { /* 경고 없음으로 본다 */ } return ok(r); }
      const missing = code === 3 || /ModuleNotFoundError|ImportError/.test(se);
      bad(httpError(500, missing ? PIP_MSG : '내보내기에 실패했습니다: ' + se.trim().split('\n').slice(-2).join(' ').slice(0, 300)));
    });
    p.stdin.on('error', () => { /* 파이썬이 먼저 끝난 경우 */ });
    p.stdin.end(JSON.stringify(payload));
  });
}

// tools/<script> 를 돌려 표준출력 마지막 줄을 돌려준다. 파이썬이 없거나 실패하면 null(저장은 그대로 됨)
function runPy(script, args) {
  return new Promise(ok => {
    const py = findPython();
    if (!py) return ok(null);
    const p = spawn(py.cmd, [...py.pre, path.join(ROOT, 'tools', script), ...args], { cwd: ROOT, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    let so = '', se = '';
    const timer = setTimeout(() => p.kill(), 60000);
    p.stdout.on('data', d => { so += d; }); p.stderr.on('data', d => { se += d; });
    p.on('error', () => { clearTimeout(timer); ok(null); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) { console.error('[' + script + ' 실패]', se.trim().slice(-300)); return ok(null); }
      ok(so.trim().split('\n').pop() || null);
    });
  });
}
// 저장한 HTML 옆에 <이름>.메모.md(어떤 AI 든 읽고 고칠 수 있는 안내+메모)를 쓴다
async function writeMemoMd(file) {
  const out = await runPy('memo_list.py', [file, '--md']);
  return out ? path.relative(DOCS, out) : null;
}
// 저장 직전 판(before: 글)과 저장한 판을 견줘 사용자가 고친 것을 <이름>.고친기록.md 에 덧붙인다(AI 가 스타일로 정리)
async function writeEditLog(before, fromName, file, note) {
  if (!before) return null;
  const tmp = path.join(os.tmpdir(), `he-before-${process.pid}-${Date.now()}.html`);
  try {
    fs.writeFileSync(tmp, before);
    const out = await runPy('style_log.py', ['record', tmp, file, '--from', fromName, ...(note ? ['--note', note] : [])]);
    return out && out.endsWith('.md') ? path.relative(DOCS, out) : null;
  } finally { fs.rmSync(tmp, { force: true }); }
}

function eachObject(objs, fn) { for (const o of objs || []) { fn(o); if (o.type === 'group') eachObject(o.children, fn); } }

// html 객체를 그림으로: Playwright 가 있으면 격리된 빈 쪽에서 찍어 {장id:{객체id:dataURL}} 로 돌려준다(네트워크는 막는다)
async function renderShots(doc, warnings) {
  const jobs = [];
  for (const s of doc.slides || []) eachObject(s.objects, o => { if (o.type === 'html' && !o.hidden) jobs.push([s.id, o]); });
  const shots = {};
  if (!jobs.length) return shots;
  const pw = findPlaywright();
  if (!pw) return shots;
  let browser;
  try {
    browser = await pw.chromium.launch();
    for (const [sid, o] of jobs) {
      try { (shots[sid] = shots[sid] || {})[o.id] = await shotOne(browser, o, doc.assets); }
      catch (e) { warnings.push('HTML 묶음 하나를 그림으로 찍지 못했습니다(' + String(e.message).slice(0, 60) + ')'); }
    }
  } catch (e) { warnings.push('브라우저를 열지 못해 HTML 묶음을 그림으로 바꾸지 못했습니다'); }
  finally { if (browser) await browser.close().catch(() => {}); }
  return shots;
}
// foreignObject 가 든 svg 그림(그라데이션 바탕·형광 밑줄)은 파이썬 쪽 fitz 가 못 그린다 → Playwright 로 투명 PNG 를 만들어 {주소 sha1: dataURL} 로 돌려준다
function svgKey(url) { return crypto.createHash('sha1').update(url, 'utf8').digest('hex'); }
function hasForeign(url) {
  const m = /^data:image\/svg\+xml([^,]*),(.*)$/s.exec(url);
  if (!m) return false;
  try { return /foreignobject/i.test(/;base64/.test(m[1]) ? Buffer.from(m[2], 'base64').toString('utf8') : decodeURIComponent(m[2])); } catch (e) { return false; }
}
function collectForeignSvgs(node, found) {
  if (typeof node === 'string') { if (node.startsWith('data:image/svg+xml') && hasForeign(node)) found.add(node); }
  else if (Array.isArray(node)) node.forEach(v => collectForeignSvgs(v, found));
  else if (node && typeof node === 'object') Object.values(node).forEach(v => collectForeignSvgs(v, found));
  return found;
}
async function renderSvgs(doc) {
  const urls = [...collectForeignSvgs(doc, new Set())];
  const out = {};
  const pw = urls.length ? findPlaywright() : null;
  if (!pw) return out;  // 못 그린 개수는 파이썬이 세어 경고한다
  let browser;
  try {
    browser = await pw.chromium.launch();
    const page = await browser.newPage({ viewport: { width: 100, height: 100 }, deviceScaleFactor: 2 });
    await page.route('**/*', r => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()));
    await page.setContent('<body style="margin:0;background:transparent"><img id="i"></body>');
    for (const u of urls) {
      try { out[svgKey(u)] = await svgShot(page, u); } catch (e) { /* 이 그림만 건너뛴다(파이썬이 빈 그림으로 세어 경고) */ }
    }
  } catch (e) { /* 브라우저를 못 열면 모두 건너뜀 */ }
  finally { if (browser) await browser.close().catch(() => {}); }
  return out;
}
async function svgShot(page, url) {
  const size = await page.evaluate(u => new Promise((ok, bad) => { const i = document.getElementById('i'); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => bad(new Error('svg')); i.src = u; }), url);
  const w = Math.max(1, Math.min(4000, size[0])), h = Math.max(1, Math.min(4000, size[1]));
  await page.setViewportSize({ width: w, height: h });
  const buf = await page.locator('#i').screenshot({ type: 'png', omitBackground: true });
  return 'data:image/png;base64,' + buf.toString('base64');
}
// 묶음 HTML 안의 asset:ID 를 문서 자산으로 바꿔 넣는다(render.js R.htmlAssets 와 같은 규칙)
function htmlAssets(html, assets) {
  return assets ? String(html || '').replace(/asset:([A-Za-z0-9_-]+)/g, (m, id) => assets[id] || m) : (html || '');
}
async function shotOne(browser, o, assets) {
  const page = await browser.newPage({ viewport: { width: Math.round(o.srcW || o.w), height: Math.round(o.srcH || o.h) }, deviceScaleFactor: 2 });
  try {
    await page.route('**/*', r => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()));
    await page.setContent(htmlAssets(o.html, assets), { waitUntil: 'load', timeout: 15000 });
    const c = o.clip && o.clip.w && o.clip.h ? { clip: { x: o.clip.x, y: o.clip.y, width: o.clip.w, height: o.clip.h } } : {};
    const buf = await page.screenshot({ type: 'png', ...c });
    return 'data:image/png;base64,' + buf.toString('base64');
  } finally { await page.close().catch(() => {}); }
}

// 서버에서 PDF 만들기(Playwright 가 있을 때만): 클라이언트가 만든 한 파일 HTML 을 장 크기 쪽으로 인쇄
async function makePdf(body, out) {
  const pw = findPlaywright();
  if (!pw) throw httpError(501, 'Playwright 가 없어 서버에서 PDF 를 만들 수 없습니다(인쇄 창 방식을 쓰세요)');
  if (typeof body.html !== 'string') throw httpError(400, 'html 아님');
  const size = (body.doc && body.doc.size) || { w: 1280, h: 720 };
  const browser = await pw.chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('**/*', r => (/^(data|about|blob):/.test(r.request().url()) ? r.continue() : r.abort()));
    await page.setContent(body.html, { waitUntil: 'load', timeout: 30000 });
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: out, width: size.w + 'px', height: size.h + 'px', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  } finally { await browser.close().catch(() => {}); }
  return { warnings: [] };
}

// POST /api/export {fmt, doc, shots?, name?, html?(pdf), opts?(워드·한글 배치 layout: 'slide'|'flow')} → 번호 붙은 새 파일로 저장하고 {name, path, url, warnings}
async function exportApi(req, res) {
  const body = JSON.parse(await readBody(req, 300 * 1024 * 1024));
  const fmt = String(body.fmt || '');
  if (!EXPORT_FMTS.includes(fmt)) return send(res, 400, JSON.stringify({ error: '형식 오류' }), TYPES['.json']);
  if (!body.doc || !Array.isArray(body.doc.slides)) return send(res, 400, JSON.stringify({ error: '문서 아님' }), TYPES['.json']);
  fs.mkdirSync(DOCS, { recursive: true });
  const tmp = path.join(DOCS, `.export-${process.pid}-${Date.now()}.${fmt}`);
  try {
    let r;
    if (fmt === 'pdf') r = await makePdf(body, tmp);
    else {
      const warnings = [];
      const shots = { ...(await renderShots(body.doc, warnings)), ...(body.shots || {}) };
      const svgs = await renderSvgs(body.doc);
      r = await runTool(fmt, { doc: body.doc, shots, svgs, opts: body.opts || {} }, tmp);
      r.warnings = [...(r.warnings || []), ...warnings];
    }
    const name = nextName(body.name || body.doc.title, fmt);
    fs.renameSync(tmp, path.join(DOCS, name));
    return send(res, 200, JSON.stringify({ name, path: path.join(DOCS, name), url: '/api/download?name=' + encodeURIComponent(name), warnings: r.warnings || [] }), TYPES['.json']);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (e2) { /* 만들다 만 파일이 없으면 그대로 */ }
    return send(res, e.code >= 400 && e.code < 600 ? e.code : 500, JSON.stringify({ error: e.message }), TYPES['.json']);
  }
}

// GET /api/download?name= : 내보낸 파일 내려받기(문서 폴더 안의 내보내기 확장자만)
function downloadApi(res, url) {
  const f = safeJoin(DOCS, url.searchParams.get('name') || '');
  const ext = f ? path.extname(f).slice(1).toLowerCase() : '';
  if (!f || !EXPORT_FMTS.includes(ext)) return send(res, 400, '경로 오류');
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, '없음');
    const dn = encodeURIComponent(path.basename(f));
    res.writeHead(200, { 'Content-Type': TYPES['.' + ext], 'Content-Length': st.size, 'Content-Disposition': `attachment; filename*=UTF-8''${dn}`, 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
}

async function api(req, res, url) {
  if (url.pathname === '/api/export' && req.method === 'POST') return exportApi(req, res);
  if (url.pathname === '/api/download' && req.method === 'GET') return downloadApi(res, url);
  if (url.pathname === '/api/export-info' && req.method === 'GET') {
    return send(res, 200, JSON.stringify({ python: !!findPython(), playwright: !!findPlaywright(), previews: fs.existsSync(path.join(WEB, 'data', 'previews')) }), TYPES['.json']);
  }
  if (url.pathname === '/api/list' && req.method === 'GET') {
    fs.mkdirSync(DOCS, { recursive: true });
    const list = fs.readdirSync(DOCS).filter(f => /\.html?$/i.test(f)).map(f => {
      const st = fs.statSync(path.join(DOCS, f)); return { name: f, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
    return send(res, 200, JSON.stringify(list), TYPES['.json']);
  }
  if (url.pathname === '/api/stat' && req.method === 'GET') {  // 파일 시각만(창으로 돌아올 때 바뀌었나 보기)
    const f = safeJoin(DOCS, url.searchParams.get('name') || '');
    const st = f && fs.existsSync(f) ? fs.statSync(f) : null;
    return send(res, 200, JSON.stringify({ mtime: st ? st.mtimeMs : null }), TYPES['.json']);
  }
  if (url.pathname === '/api/file' && req.method === 'GET') {
    const f = safeJoin(DOCS, url.searchParams.get('name') || '');
    if (!f) return send(res, 400, '경로 오류');
    return sendFile(res, f);
  }
  if (url.pathname === '/api/save' && req.method === 'POST') {
    const body = JSON.parse(await readBody(req, 300 * 1024 * 1024));
    if (typeof body.html !== 'string' || !body.html.startsWith('<!DOCTYPE html>')) return send(res, 400, 'html 아님');
    // overwrite: 지금 연 파일에 덮어쓴다(그 파일이 없어졌으면 새 번호 파일). 아니면 번호를 붙인 새 판
    const old = body.overwrite && /\.html?$/i.test(body.name || '') ? safeJoin(DOCS, encodeURIComponent(body.name)) : null;
    const overwrote = !!(old && fs.existsSync(old));
    // baseMtime: 편집기가 열거나 저장했을 때의 파일 시각. 그 뒤 바깥(예: Claude)에서 고쳤으면 덮지 않고 409
    if (overwrote && body.baseMtime && !body.force) {
      const now = fs.statSync(old).mtimeMs;
      if (Math.abs(now - Number(body.baseMtime)) > 1) return send(res, 409, JSON.stringify({ conflict: true, name: path.relative(DOCS, old), mtime: now }), TYPES['.json']);
    }
    const name = overwrote ? path.relative(DOCS, old) : nextName(body.name);
    // 직전 판: 덮어쓰기면 원래 파일, 새 판이면 편집기가 묶여 있던 파일(base). 고친 기록을 만들 때 견준다
    const prev = overwrote ? old : (/\.html?$/i.test(body.base || '') ? safeJoin(DOCS, encodeURIComponent(body.base)) : null);
    const before = prev && fs.existsSync(prev) ? fs.readFileSync(prev) : null;
    const f = path.join(DOCS, name), tmp = f + '.저장중';
    fs.writeFileSync(tmp, body.html); fs.renameSync(tmp, f);  // 쓰다 끊겨도 원래 파일은 그대로
    const md = await writeMemoMd(f);
    const log = await writeEditLog(before, before ? path.basename(prev) : '', f, body.force ? '바깥에서 바뀐 파일을 그래도 덮어씀' : '');
    return send(res, 200, JSON.stringify({ name, path: f, overwrote, mtime: fs.statSync(f).mtimeMs, md, log }), TYPES['.json']);
  }
  return send(res, 404, '없는 요청');
}

const server = http.createServer(async (req, res) => {
  try {
    if (!trusted(req)) return send(res, 403, '허용되지 않은 접속');
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET') return send(res, 405, 'GET 만');
    if (url.pathname === '/') return sendFile(res, path.join(WEB, 'index.html'));
    if (url.pathname.startsWith('/design/')) {
      const f = safeJoin(DESIGN, url.pathname.slice('/design/'.length));
      return f ? sendFile(res, f) : send(res, 400, '경로 오류');
    }
    const f = safeJoin(WEB, url.pathname.slice(1));
    return f ? sendFile(res, f) : send(res, 400, '경로 오류');
  } catch (e) {
    console.error(e);
    send(res, 500, '서버 오류: ' + e.message);
  }
});
if (require.main === module) server.listen(PORT, '127.0.0.1', () => console.log(`HTML 편집기: http://127.0.0.1:${PORT}/`));
module.exports = { server, nextName, safeJoin };
