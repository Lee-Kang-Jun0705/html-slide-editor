// [파일 가이드] 미리보기 그림 전용 렌더 페이지의 스크립트. packs.js 의 새 장 꼴을 그대로 불러다 한 장을 그리고, 글꼴이 다 올라오면 window.__ready 를 켠다
// 쓰임: render-previews.mjs 가 ?pack=<id>&tpl=<꼴> 로 열고 __ready 를 기다렸다가 화면을 찍는다. 오류는 window.__error 에 남긴다
import * as model from './model.js';
import { install } from './packs.js';

const q = new URLSearchParams(location.search);

// packs.js 의 install() 이 요구하는 최소한의 ctx. layout-<꼴> 명령을 실행하면 장이 doc 에 들어온다(편집기와 같은 코드 경로)
function makeCtx(doc) {
  const commands = {};
  const store = {
    doc, cur: -1,
    commit(_label, fn) { fn(doc); },
    setCur(i) { store.cur = i; },
    slide() { return doc.slides[Math.max(0, store.cur)]; },
  };
  return {
    store, model, R: window.HERender, commands, propSections: {}, fonts: [],
    addCommand(name, run) { commands[name] = { run }; },
    ui: { addButtons() {}, button() { return document.createElement('button'); }, modal() {}, toast() {} },
  };
}

// 글꼴이 실제로 받아져 올라올 때까지 기다린다. 올라온 글꼴 면(FontFace)이 하나도 없는 이름은 돌려줘 호출자가 알 수 있게 한다
// (check() 는 글꼴에 없는 글자까지 따지므로 쓰지 않는다: 한글 없는 라틴 글꼴이 오탐)
async function loadFonts(theme) {
  const names = [...new Set(Object.values(theme.fonts))];
  for (const n of names) for (const w of [400, 700]) await document.fonts.load(`${w} 40px "${n}"`, '제목 본문 Aa 0123');
  await document.fonts.ready;
  const loaded = new Set([...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '')));
  return names.filter(n => !loaded.has(n));
}

async function main() {
  const packId = q.get('pack'), tpl = q.get('tpl') || 'cover';
  const data = await (await fetch('data/packs.json')).json();
  const pack = data.packs.find(p => p.id === packId);
  if (!pack) throw new Error('없는 팩: ' + packId);
  const doc = { version: 1, title: pack.name, size: { ...model.SIZE }, theme: model.clone(pack.theme), slides: [], assets: {} };
  const ctx = makeCtx(doc);
  install(ctx);
  const cmd = ctx.commands['layout-' + tpl];
  if (!cmd) throw new Error('없는 새 장 꼴: ' + tpl);
  await cmd.run();
  window.HERender.renderSlide(doc.slides[0], doc, document.getElementById('host'));
  window.__missingFonts = await loadFonts(doc.theme);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__ready = true;
}

main().catch(e => { window.__error = String(e && e.message || e); window.__ready = true; });
