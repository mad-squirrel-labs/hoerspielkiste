// Erzeugt Screenshots des Elternbereichs. Nutzt Playwright, das NICHT Teil der Abhängigkeiten ist
// (Installation siehe docs/SCREENSHOTS.md). Aufruf: node scripts/screenshots.mjs <App-URL> [Ausgabeordner]
// Beispiel: node scripts/screenshots.mjs http://127.0.0.1:8099 docs/screenshots
import { mkdir } from "node:fs/promises";

const [url, ziel = "docs/screenshots"] = process.argv.slice(2);
if (!url) {
  console.error("Aufruf: node scripts/screenshots.mjs <App-URL> [Ausgabeordner]");
  process.exit(2);
}
const { chromium } = await import("playwright");
await mkdir(ziel, { recursive: true });
const browser = await chromium.launch();
for (const [name, viewport] of [["handy", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 800 }]]) {
  const seite = await browser.newPage({ viewport });
  await seite.goto(url);
  await seite.screenshot({ path: `${ziel}/start-${name}.png`, fullPage: true });
  await seite.close();
}
await browser.close();
console.log(`Screenshots in ${ziel} geschrieben.`);
