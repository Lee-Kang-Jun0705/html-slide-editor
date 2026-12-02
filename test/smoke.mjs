import { openEditor } from './pw.mjs';
const out = process.argv[2] || '/tmp/he-smoke.png';
const { browser, page, errors } = await openEditor();
const info = await page.evaluate(() => ({ modules: HE.modules, slides: HE.store.doc.slides.length, objs: document.querySelectorAll('#stage .he-obj').length, thumbs: document.querySelectorAll('.thumb').length, scale: HE.view.scale }));
console.log(JSON.stringify(info));
await page.screenshot({ path: out });
console.log('errors', errors.length, errors.slice(0, 8).join('\n'));
await browser.close();
