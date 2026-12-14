const { chromium } = require('playwright');
const [,, file, out, theme = 'light', scale = '1'] = process.argv;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: Number(scale) });
  const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(`file://${file}?theme=${theme}`); await p.waitForTimeout(600);
  await p.screenshot({ path: out });
  console.log(out, errs);
  await b.close();
})();
