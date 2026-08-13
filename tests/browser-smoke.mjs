// 浏览器冒烟：需要 playwright。未安装则跳过。
import assert from 'node:assert/strict';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const htmlPath = path.join(root, 'card-rate-tool.html');
const demoPath = path.join(root, 'examples/card-collation-sample.xlsx');

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('SKIP browser smoke test（未安装 playwright）');
  process.exit(0);
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(`file://${htmlPath}`);

  const templateDownloadPromise = page.waitForEvent('download');
  await page.click('#templateButton');
  const templateDownload = await templateDownloadPromise;
  assert.match(templateDownload.suggestedFilename(), /发卡线配率标准输入模板\.xlsx$/);

  await page.setInputFiles('#rateFile', demoPath);
  await page.waitForFunction(() => document.querySelector('#status')?.textContent.includes('已读取'));
  assert.equal(await page.locator('.tab').count(), 1);
  assert.ok((await page.locator('#headSetup tbody tr').count()) >= 1);
  assert.deepEqual(pageErrors, []);
} finally {
  await browser.close();
}
