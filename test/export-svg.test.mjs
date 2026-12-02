// foreignObject svg(그라데이션 바탕·형광 밑줄)가 내보내기 파일에 투명 그림으로 들어가지 않는지 시험
// 실행: PORT=48767 HE_DOCS=test/out/export node server.js 를 띄운 뒤 HE_URL=http://127.0.0.1:48767/ node test/export-svg.test.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.HE_URL || 'http://127.0.0.1:48767/').replace(/\/$/, '');
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="238" height="53"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:238px;height:53px;background-image:linear-gradient(rgba(0,0,0,0) 70%,rgb(255,227,110) 70%,rgb(255,227,110) 92%,rgba(0,0,0,0) 92%)"></div></foreignObject></svg>';
const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const doc = {
  version: 1, title: 'svg시험', size: { w: 1280, h: 720 }, theme: { colors: { bg: '#FFFFFF', text: '#111111' }, fonts: {} },
  assets: { hl: url },
  slides: [{ id: 's1', bg: '#FFFFFF', objects: [{ id: 'o1', type: 'image', x: 100, y: 100, w: 476, h: 106, rot: 0, src: 'asset:hl', fit: 'fill', style: {} }] }],
};

// 파일 안 PNG 를 세어 {png, 투명, 노랑} 을 돌려준다(노랑 = 형광 색 점이 하나라도 있음)
const scan = file => {
  const code = 'import sys,zipfile,io,json\nfrom PIL import Image\nz=zipfile.ZipFile(sys.argv[1]);r={"png":0,"blank":0,"yellow":0}\n' +
    'for n in z.namelist():\n  if n.lower().endswith(".png"):\n    im=Image.open(io.BytesIO(z.read(n))).convert("RGBA");r["png"]+=1\n    if im.getchannel("A").getextrema()==(0,0): r["blank"]+=1\n    if (255,227,110,255) in [p for c,p in (im.getcolors(1000000) or [])]: r["yellow"]+=1\nprint(json.dumps(r))';
  const r = spawnSync(process.env.HE_PYTHON || 'python3', ['-c', code, file], { encoding: 'utf8' });
  return r.status === 0 ? JSON.parse(r.stdout) : { png: -1, blank: -1, yellow: -1, err: r.stderr.slice(-200) };
};

for (const fmt of ['pptx', 'docx', 'hwpx']) {
  const res = await fetch(BASE + '/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ fmt, doc, name: 'svg시험' }) });
  const j = await res.json();
  ok(fmt + ' 내보내기 성공', res.status === 200 && j.path, JSON.stringify(j).slice(0, 200));
  if (!j.path) continue;
  const s = scan(j.path);
  ok(fmt + ' 완전 투명 그림 0개', s.blank === 0 && s.png >= 1, JSON.stringify(s));
  ok(fmt + ' 형광 노랑이 그려짐', s.yellow >= 1, JSON.stringify(s));
  ok(fmt + ' 빈 그림 경고 없음', !(j.warnings || []).some(w => /그라데이션 바탕/.test(w)), JSON.stringify(j.warnings));
}

// 브라우저가 없는 컴퓨터를 흉내: 파이썬 도구에 그린 그림(svgs) 없이 보내면 투명으로 조용히 넣지 않고 경고를 낸다
const tmp = path.join(os.tmpdir(), 'he-svg-warn-' + process.pid + '.pptx');
const r = spawnSync(process.env.HE_PYTHON || 'python3', [path.join(HERE, '..', 'tools', 'export_pptx.py'), '--out', tmp], { input: JSON.stringify({ doc }), encoding: 'utf8' });
let out = {}; try { out = JSON.parse(r.stdout); } catch (e) { /* 아래에서 실패로 센다 */ }
ok('그리지 못하면 경고 한 줄', (out.warnings || []).some(w => /그라데이션 바탕 그림 1개/.test(w)), r.stdout.slice(0, 200) + r.stderr.slice(-200));
try { fs.unlinkSync(tmp); } catch (e) { /* 없으면 그대로 */ }

console.log(`통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
