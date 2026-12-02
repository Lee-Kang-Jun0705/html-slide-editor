// [파일 가이드] 아이콘 SVG 를 1024px 투명 PNG 로 렌더한다: node render-icon.mjs <svg> <png>
import { chromium } from '../../test/pw.mjs';
import fs from 'fs';
const [svg, out] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
await p.setContent(`<html><body style="margin:0;background:transparent">${fs.readFileSync(svg, 'utf8')}</body></html>`);
await p.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
await b.close(); console.log('렌더', out);
