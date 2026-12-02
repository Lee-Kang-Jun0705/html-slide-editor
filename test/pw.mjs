// 시험 도우미: playwright 를 불러 편집기를 연다(위치: env HE_PLAYWRIGHT → 설치된 playwright → ~/.claude/node_modules)
import { createRequire } from 'module';
import os from 'os';
const require = createRequire(import.meta.url);
function findPlaywright() {
  for (const c of [process.env.HE_PLAYWRIGHT, 'playwright', os.homedir() + '/.claude/node_modules/playwright'].filter(Boolean)) {
    try { return require(c); } catch { /* 다음 후보 */ }
  }
  throw new Error('playwright 를 찾지 못했습니다. 「npm install playwright」 뒤 「npx playwright install chromium」을 실행하세요.');
}
export const { chromium } = findPlaywright();
export const URL = process.env.HE_URL || 'http://127.0.0.1:48760/';
export async function openEditor({ width = 1440, height = 900, clearDraft = true } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(URL);
  if (clearDraft) { await page.evaluate(() => localStorage.clear()); await page.reload(); }
  await page.waitForFunction(() => window.HE && document.querySelector('#stage .he-slide'));
  return { browser, page, errors };
}
