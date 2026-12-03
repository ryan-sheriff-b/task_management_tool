// Renders docs/infographic/app-flow.html to a PNG (2x, full page) with the preinstalled Playwright.
// Usage: node scripts/render-infographic.mjs   (set CHROMIUM_PATH to use a specific browser binary)
import { chromium } from "playwright-core";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = path.join(root, "docs/infographic/app-flow.html");
const png = path.join(root, "docs/infographic/app-flow.png");

// playwright-core ships no browser: use CHROMIUM_PATH if set, else Playwright's own install.
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(html).href, { waitUntil: "load" });
  await page.screenshot({ path: png, fullPage: true });
  console.log(`Wrote ${path.relative(root, png)}`);
} finally {
  await browser.close();
}
