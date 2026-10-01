// One-off generator for the PWA PNG icons (output is committed in public/). Rasterises the SVGs with an installed Chrome.
// Usage: node scripts/gen-icons.mjs <path-to-playwright-core> [chrome-exe]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const exe = process.argv[3] ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: exe });
const jobs = [['favicon.svg', 'icon-192.png', 192], ['favicon.svg', 'icon-512.png', 512], ['icon-maskable.svg', 'icon-maskable-512.png', 512]];
for (const [src, out, size] of jobs) {
  const svg = readFileSync(new URL(`../public/${src}`, import.meta.url), 'utf8');
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
  writeFileSync(new URL(`../public/${out}`, import.meta.url), await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();
