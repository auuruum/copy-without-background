// Renders assets/icon.svg to public/icon/<size>.png with Playwright Chromium (no native image deps).
import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';

const SIZES = [16, 32, 48, 96, 128];
const svg = await readFile('assets/icon.svg', 'utf8');
await mkdir('public/icon', { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.locator('svg').screenshot({ path: `public/icon/${size}.png`, omitBackground: true });
}
await browser.close();
console.log(`icons: ${SIZES.join(', ')} px`);
