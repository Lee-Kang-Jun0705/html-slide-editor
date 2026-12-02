// 표 style.border === 'rows'(가로줄만)가 pptx·docx·hwpx 에서 세로선 없이 나가는지 시험(격자 표와 비교)
// 실행: PORT=48767 HE_DOCS=test/out/export node server.js 를 띄운 뒤 HE_URL=http://127.0.0.1:48767/ node test/export-rows.test.mjs
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.HE_URL || 'http://127.0.0.1:48767/').replace(/\/$/, '');
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) pass++; else { fail++; console.log('실패:', name, extra); } };

const sample = JSON.parse(fs.readFileSync(path.join(HERE, 'samples', 'export-sample.json'), 'utf8'));
const tbl = sample.slides.flatMap(s => s.objects).find(o => o.type === 'table');
const mk = border => ({
  version: 1, title: 'rows시험', size: { w: 1280, h: 720 }, theme: sample.theme, assets: {},
  slides: [{ id: 's1', bg: '#FFFFFF', objects: [{ ...JSON.parse(JSON.stringify(tbl)), style: { ...tbl.style, border } }] }],
});

// 파일 안 표 테두리를 읽어 {v: 세로선 있는 칸/변 수, h: 가로선 있는 칸/변 수, n: 칸 수} 로 돌려준다
const PY = `import sys,zipfile,json,re
from lxml import etree
f,fmt=sys.argv[1],sys.argv[2];z=zipfile.ZipFile(f);r={}
ln=lambda e:e.tag.split('}')[1]
if fmt=='pptx':
    v=h=n=0
    for name in z.namelist():
        if re.match(r'ppt/slides/slide\\d+\\.xml',name):
            for tc in etree.fromstring(z.read(name)).iter('{*}tc'):
                n+=1
                on=lambda t:(lambda e:e is not None and e.find('{*}noFill') is None and e.find('{*}solidFill') is not None)(tc.find('{*}tcPr/{*}'+t))
                v+=on('lnL')+on('lnR'); h+=on('lnT')+on('lnB')
    r={'v':v,'h':h,'n':n}
elif fmt=='docx':
    b=etree.fromstring(z.read('word/document.xml')).find('.//{*}tblBorders')
    g=lambda s:b.find('{*}'+s).get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val')
    r={'v':sum(g(s)!='none' for s in ('left','right','insideV')),'h':sum(g(s)!='none' for s in ('top','bottom','insideH')),'n':1}
else:
    hd=etree.fromstring(z.read('Contents/header.xml'));bf={e.get('id'):e for e in hd.iter('{*}borderFill')}
    v=h=n=0
    for tc in etree.fromstring(z.read('Contents/section0.xml')).iter('{*}tc'):
        n+=1;e=bf[tc.get('borderFillIDRef')]
        t=lambda s:e.find('{*}'+s).get('type')
        v+=(t('leftBorder')!='NONE')+(t('rightBorder')!='NONE');h+=(t('topBorder')!='NONE')+(t('bottomBorder')!='NONE')
    r={'v':v,'h':h,'n':n}
print(json.dumps(r))`;
const scan = (file, fmt) => {
  const r = spawnSync(process.env.HE_PYTHON || 'python3', ['-c', PY, file, fmt], { encoding: 'utf8' });
  return r.status === 0 ? JSON.parse(r.stdout) : { err: r.stderr.slice(-300) };
};
const exp = async (fmt, border) => {
  const res = await fetch(BASE + '/api/export', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ fmt, doc: mk(border), name: 'rows시험' }) });
  const j = await res.json();
  return res.status === 200 && j.path ? scan(j.path, fmt) : { err: JSON.stringify(j).slice(0, 200) };
};

for (const fmt of ['pptx', 'docx', 'hwpx']) {
  const rows = await exp(fmt, 'rows'), grid = await exp(fmt, undefined);
  ok(`${fmt} 가로줄만: 세로선 0, 가로선 있음`, rows.v === 0 && rows.h > 0, JSON.stringify(rows));
  ok(`${fmt} 격자 표: 세로선·가로선 모두 있음(비교 기준)`, grid.v > 0 && grid.h > 0, JSON.stringify(grid));
}
console.log(`통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
