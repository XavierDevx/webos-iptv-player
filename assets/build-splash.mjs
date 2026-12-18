// Renders the webOS launch splash (appinfo.json "splashBackground") from icon.svg.
// Run from anywhere: node assets/build-splash.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WIDTH = 1920;
const HEIGHT = 1080;
const BACKGROUND = '#0a0a0f';
const TITLE = 'webOS IPTV Player';

const icon = readFileSync(new URL('./icon.svg', import.meta.url)).toString('base64');
const output = fileURLToPath(new URL('./splash.png', import.meta.url));

const page = `<!DOCTYPE html>
<html><head><style>
  html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; background: ${BACKGROUND}; }
  body { display: flex; flex-direction: column; align-items: center; justify-content: center; }
  img { width: 360px; height: 360px; border-radius: 72px; box-shadow: 0 0 120px rgba(74, 63, 143, 0.55); }
  h1 { margin: 56px 0 0; color: #fff; font: 600 64px/1 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif; letter-spacing: 1px; }
</style></head><body>
  <img src="data:image/svg+xml;base64,${icon}" alt="">
  <h1>${TITLE}</h1>
</body></html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const context = await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const tab = await context.newPage();
  await tab.setContent(page);
  await tab.screenshot({ path: output });
} finally {
  await browser.close();
}

console.log(`Splash generated: assets/splash.png (${WIDTH}x${HEIGHT})`);
