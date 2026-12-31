# Website

Static Vite site in the private `hayloft-website` workspace. Vite is a dependency of this workspace. The counter uses the local Hayloft source through the alias in `website/vite.config.ts`.

Run from the repository root:

```sh
upm install
upm run -w website dev
```

Build and preview:

```sh
upm run -w website build
upm run -w website preview
```

From `website/`, use `upm run dev`, `upm run build`, or `upm run preview` directly.

## GitHub Pages

The workflow in [`.github/workflows/deploy-website.yml`](../.github/workflows/deploy-website.yml) builds and deploys `website/dist/` on every push to `main`. It can also be run manually from the Actions tab.

To enable deployment:

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Set **Custom domain** to `hayloft.trysound.io` and configure its DNS to point to `trysound.github.io`.
4. Push the workflow to `main`, or run **Deploy website to GitHub Pages** from the Actions tab.

The workflow uses Node.js 24 and `upm@1.5.1` with frozen dependency installation. Vite's default `/` base matches the custom domain.

## Social previews and crawling

`website/public/og.svg` is a self-contained 1200×630 social card with embedded Comic Neue. `og.png` is rendered from that SVG and used by the Open Graph and Twitter card metadata in `index.html`. The generator reads palette colors from `styles.css` and embeds the repeating `paper.svg` texture with multiply blending, matching the website.

Regenerate both images from the repository root after changing the card or palette:

```sh
upm run -w website generate:og
```

This uses the repository's Playwright dependency and Chromium (`upm run test:install` if needed). The generated assets are committed; normal builds do not need a browser. `public/robots.txt` allows all crawlers. The canonical and social URLs use `https://hayloft.trysound.io/`.

Shared styles live in `website/styles.css`. Styling uses classes, apart from page tokens/defaults and Microlighter highlight pseudos. Comic Neue is served locally as WOFF2 from `website/public/fonts/`, with its license alongside it. The page uses a centered single column with a 48rem maximum container width. The compact demo sits above its source and reserves 112px before mounting.

Layout uses standalone `.stack` (24px gaps), `.stack-sm` (12px gaps), `.stack-lg` (48px gaps), and `.row`. Sections are separated by native `<hr class="rule">` elements. Standalone `.code-md` keeps code left-aligned at 16px within the constrained column; `.code-lg` keeps install commands at 18px. Neither code size requires a `.code` class, and sized stacks do not require `.stack`.
