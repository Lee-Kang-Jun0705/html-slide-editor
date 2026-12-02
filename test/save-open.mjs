import { openEditor } from './pw.mjs';
const { browser, page, errors } = await openEditor();
const r = await page.evaluate(async () => {
  HE.store.commit('시험', d => { d.title = '저장시험'; d.slides[0].objects[0].text = '저장 <b>굵게</b> </script> 시험'; });
  const a = await HE.io.save(); const b = await HE.io.save();
  HE.store.load(HE.model.newDoc());
  await HE.io.openServer(a.name);
  return { a: a.name, b: b.name, text: HE.store.doc.slides[0].objects[0].text, title: HE.store.doc.title };
});
console.log(JSON.stringify(r));
const v = await browser.newPage(); const verr = []; v.on('pageerror', e => verr.push(e.message));
await v.goto('http://127.0.0.1:48760/api/file?name=' + encodeURIComponent(r.a));
console.log('viewer', await v.evaluate(() => ({ pages: document.querySelectorAll('.he-page').length, txt: document.querySelector('.he-page.on')?.innerText.slice(0, 40) })), 'errs', verr);
console.log('editor errors', errors.filter(e => !/404/.test(e)));
await browser.close();
