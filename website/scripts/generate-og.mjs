import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const site = new URL("../", import.meta.url);
const css = await readFile(new URL("styles.css", site), "utf8");
const color = (name) => {
  const value = css.match(new RegExp(`--palette-${name}:\\s*(#[0-9a-f]+);`, "i"))?.[1];
  if (!value) throw new Error(`Missing palette color: ${name}`);
  return value;
};
const font = await readFile(new URL("public/fonts/comic-neue-bold.woff2", site));
const texture = await readFile(new URL("paper.svg", site));
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="title description">
  <title id="title">Hayloft</title>
  <desc id="description">Adds reactivity to HTML.</desc>
  <style>
    @font-face {
      font-family: "Comic Neue";
      src: url("data:font/woff2;base64,${font.toString("base64")}") format("woff2");
      font-weight: 700;
    }
    text { font-family: "Comic Neue"; font-weight: 700; text-anchor: middle; fill: ${color("ink")}; }
  </style>
  <defs>
    <pattern id="paper" width="360" height="360" patternUnits="userSpaceOnUse">
      <image width="360" height="360" href="data:image/svg+xml;base64,${texture.toString("base64")}" />
    </pattern>
  </defs>
  <g style="isolation: isolate">
    <rect width="1200" height="630" fill="${color("scarlet")}" />
    <rect width="1200" height="630" fill="url(#paper)" style="mix-blend-mode: multiply" />
  </g>
  <rect x="70" y="70" width="1072" height="502" fill="${color("ink")}" />
  <g style="isolation: isolate">
    <rect x="60" y="60" width="1072" height="502" fill="${color("cream")}" />
    <rect x="60" y="60" width="1072" height="502" fill="url(#paper)" style="mix-blend-mode: multiply" />
  </g>
  <rect x="60" y="60" width="1072" height="502" fill="none" stroke="${color("ink")}" stroke-width="4" />
  <text x="600" y="330" font-size="180" letter-spacing="-6.3">Hayloft</text>
  <text x="600" y="420" font-size="48">Adds reactivity to HTML.</text>
</svg>
`;
const svgURL = new URL("public/og.svg", site);
await writeFile(svgURL, svg);

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.goto(svgURL.href);
  await page.evaluate(async () => {
    await document.fonts.ready;
    if (!document.fonts.check('700 180px "Comic Neue"')) {
      throw new Error("Comic Neue did not load");
    }
  });
  await page.screenshot({ path: fileURLToPath(new URL("public/og.png", site)) });
} finally {
  await browser.close();
}
console.log("Generated public/og.svg and public/og.png (1200×630).");
