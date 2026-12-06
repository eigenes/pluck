# Pluck

**Pull fonts, colors, images, SVGs and motion curves from any website, straight into a side panel. Built for motion designers.**

Pluck is a browser extension for **Zen, Firefox, Chrome, Edge, Brave, Opera, Vivaldi and Arc**. It reads the page you're on and turns it into a ready-to-use kit: palettes you can drop into After Effects, the site's actual font files, clean standalone SVGs, and the easing curves its animations use.

![Pluck side panel: Colors, Type, Assets and Motion](docs/screenshot.png)

## Features

| | |
| --- | --- |
| **Colors** | Area-weighted key palette, an *on screen* palette sampled from a viewport capture, every color by role (text, background, border, SVG, gradient, shadow), CSS color tokens (`--brand-500` …) and gradients. Click any value to copy as HEX / RGB / HSL. |
| **Palette export** | After Effects script (`.jsx`, builds a palette comp with solids and a *Palette* null of Color Controls), Adobe Swatch Exchange (`.ase`), CSS variables, JSON. |
| **Type** | Every font family with usage share, weights, sizes, elements and stack, previewed in the real font. Download the site's font files, or installable **TTF** files for Google fonts. |
| **Assets** | Images (largest `srcset` candidate), CSS backgrounds, inline SVGs with the page's CSS baked in and `<use>` sprites resolved, icons, social images, video, a viewport screenshot. Multi-select → zip. |
| **Motion** | Easing curves with live preview and **After Effects influence** values, durations, motion tokens, `@keyframes`, running animations (incl. JS/Web Animations) and Lottie files. |
| **Export kit** | One zip with palette, fonts, motion, SVGs, images and a README. Saved to `Downloads/Pluck/`. |

Cross-origin stylesheets (CDN CSS, Google Fonts) are fetched by the panel itself, so `@font-face` files and `@keyframes` from them are found too.

## Install

Download the package for your browser from the [latest release](https://github.com/eigenes/pluck/releases/latest).

### Zen / Firefox: `pluck-firefox-<version>.xpi`

1. **Zen**: open `about:config` and set `xpinstall.signatures.required` to `false` (Zen allows unsigned add-ons).
   **Firefox**: the same pref works in Developer Edition / Nightly. Firefox Release only accepts signed add-ons, so use the temporary install below.
2. `about:addons` → ⚙ → **Install Add-on From File…** → pick the `.xpi`.

Temporary install (any Firefox-based browser, removed on restart): `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → pick the `.xpi`.

### Chrome / Edge / Brave / Opera / Vivaldi / Arc: `pluck-chromium-<version>.zip`

1. Unzip it somewhere permanent.
2. Open the extensions page (`chrome://extensions`, `edge://extensions`, `brave://extensions` …) and turn on **Developer mode**.
3. **Load unpacked** → select the unzipped folder.

Chromium browsers open Pluck in their side panel (Chrome/Edge/Brave 116+). Browsers without the side-panel API open it as a floating window instead.

> Tested on Zen and Chromium. Opera, Vivaldi and Arc are Chromium-based and should work the same way, but haven't been tested yet. Reports are welcome.

**Safari** isn't packaged. Converting it requires Xcode on a Mac (`xcrun safari-web-extension-converter dist/chromium`).

## Use

- Click the toolbar button (or press **Alt+Shift+P**) to open the side panel. The current tab is scanned automatically. Switch tabs and it follows.
- Right-click the toolbar button for **Open Pluck in a floating window**, and to make that the default click action.
- Hover an easing curve to play it. Hover an asset for download / copy / open. Click assets to multi-select.

Browser-internal pages (`about:`, `chrome://`, new tab, extension stores) can't be read by any extension.

## Develop

No dependencies, no bundler: plain ES modules plus one Node build script.

```sh
npm run dev          # http://localhost:5178/panel/panel.html: panel in demo mode against dev/sample.html
npm run build        # dist/firefox, dist/chromium + dist/pluck-firefox-<v>.xpi, dist/pluck-chromium-<v>.zip
npm run lint         # build + web-ext lint of the Firefox package
npm run start:zen    # build + launch Zen with a temporary profile (Windows install path)
```

Load `dist/firefox` or `dist/chromium` unpacked while developing.

```
manifest.json, background.js   Firefox / Zen (MV2: sidebar_action, menus)
platform/chromium/             Chromium (MV3: side_panel, service worker, contextMenus)
content/extractor.js           injected into the page, returns colors/fonts/assets/motion as plain data
panel/                         side panel UI (app.js) + lib/ (zip, .ase, easing, CSS parsing, loaders, browser shim)
scripts/build.mjs              assembles both packages from the shared source
dev/                           demo server + fictional sample page for previewing the panel in a normal tab
```

In demo mode the panel runs the extractor on `dev/sample.html` inside a hidden iframe. To preview a saved scan of a real site, put it in `dev/local-*.json` (git-ignored) and open `panel.html?data=dev/local-scan.json`.

## Privacy

Pluck collects nothing and talks to no server of its own. See [PRIVACY.md](PRIVACY.md) for the details and why each permission is needed.

## A note on licensing

Fonts, images and illustrations you collect belong to their owners. Use Pluck for reference, mood boards and work you're licensed for.

## License

[MIT](LICENSE)
