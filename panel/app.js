import * as env from './lib/env.js';
import { PixelLoader } from './lib/loader.js';
import { formatColor, distinct, saturation, mix, renderedPalette, luminance, isLight } from './lib/color.js';
import { parseCss } from './lib/css-parse.js';
import { parseEasing, easingPath, easingBounds, aeInfluence, easingLabel, easingNickname } from './lib/easing.js';
import { makeZip } from './lib/zip.js';
import { makeAse } from './lib/ase.js';
import * as X from './lib/exporters.js';

// ---------------------------------------------------------------- utils
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// All markup is built from escaped strings (see esc); parse it inertly instead of assigning innerHTML.
function setHTML(el, html) {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}</body>`, 'text/html');
  el.replaceChildren(...doc.body.childNodes);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
const topKeys = (o, n = 6) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const svg = (p, sw = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const I = {
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 3),
  download: svg('<path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>'),
  copy: svg('<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="3"/><path d="M15.5 8.5V6.5a2.5 2.5 0 0 0-2.5-2.5H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>'),
  open: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  rescan: svg('<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5M20 3.5v5h-5"/>', 2.2),
  popout: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M14.5 4.5v15"/>', 2),
  chev: svg('<path d="M9 6l6 6-6 6"/>', 2.4),
  box: svg('<path d="M12 3.5v11m0 0l-4-4m4 4l4-4"/><path d="M4 14.5v3A3 3 0 0 0 7 20.5h10a3 3 0 0 0 3-3v-3"/>', 2.2),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/>'),
  type: svg('<path d="M5 7V5h14v2M12 5v14M9 19h6"/>')
};
const dotSpin = () => `<span class="dotspin">${Array.from({ length: 8 }, (_, k) => `<i style="transform:rotate(${k * 45}deg) translateY(-7px);opacity:${(0.25 + (k / 7) * 0.75).toFixed(2)}"></i>`).join('')}</span>`;

// ---------------------------------------------------------------- state
const state = {
  tab: null,
  data: null,
  status: 'idle', // idle | blocked | scanning | done | error
  error: '',
  view: 'colors',
  fmt: 'hex',
  colorFilter: 'all',
  assetFilter: 'all',
  selected: new Set(),
  shot: null,
  rendered: [],
  families: [],
  assets: [],
  lottie: [],
  limits: {},
  settings: {},
  scanId: 0,
  scannedUrl: '',
  exporting: false
};
const cache = new Map(); // url -> scan bundle
const blobUrls = [];
const fontLoads = new Map();
const main = $('#main');

// ---------------------------------------------------------------- tooltip
const tip = $('#tip');
let tipTimer = 0;
function showTip(el, text, ms = 1300) {
  tip.textContent = text;
  tip.classList.add('show');
  const r = el.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = r.left + r.width / 2 - tw / 2;
  x = Math.max(6, Math.min(window.innerWidth - tw - 6, x));
  let y = r.top - th - 8;
  if (y < 6) y = r.bottom + 8;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
  clearTimeout(tipTimer);
  if (ms) tipTimer = setTimeout(() => tip.classList.remove('show'), ms);
}
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-tip]');
  if (el) showTip(el, el.dataset.tip, 0);
});
document.addEventListener('mouseout', (e) => {
  const el = e.target.closest('[data-tip]');
  if (el && !el.contains(e.relatedTarget)) tip.classList.remove('show');
});

async function copy(el, text, label) {
  await env.copyText(text);
  showTip(el, label || `Copied ${text.length > 28 ? text.slice(0, 26) + '…' : text}`);
}

// ---------------------------------------------------------------- header
function setSite(tab, data) {
  const title = data?.meta?.siteName || cleanTitle(data?.meta?.title || tab?.title || 'Pluck');
  let host = '';
  try { host = new URL(data?.meta?.url || tab?.url).hostname.replace(/^www\./, ''); } catch (_) {}
  $('#site-title').textContent = title || host || 'Pluck';
  $('#site-host').textContent = host || 'Design assets from any page';
  const fav = $('#favicon');
  const fb = $('#favicon-fallback');
  const icon = tab?.favIconUrl || data?.meta?.favicon;
  fb.textContent = (host || 'P')[0];
  if (icon && !/^chrome:|^about:/.test(icon)) {
    fav.hidden = false; fb.hidden = true;
    fav.onerror = () => { fav.hidden = true; fb.hidden = false; };
    fav.src = icon;
  } else { fav.hidden = true; fb.hidden = false; }
  document.title = `Pluck · ${host || 'page'}`;
}
function cleanTitle(t) {
  const parts = t.split(/\s[|–—·-]\s/);
  return (parts[0].length >= 3 ? parts[0] : t).trim();
}

function tintAurora(data) {
  const root = document.documentElement.style;
  const defaults = ['#8b5cf6', '#f472b6', '#fb923c', '#93c5fd'];
  if (!data) { defaults.forEach((c, i) => root.setProperty(`--a${i + 1}`, c)); return; }
  const vivid = data.colors.filter((c) => c.alpha > 0.6 && saturation(c.hex) > 38 && luminance(c.hex) > 0.03 && luminance(c.hex) < 0.92);
  const picks = distinct(vivid, 4, 24).map((c) => mix(c.hex, '#ffffff', 0.18));
  const set = [...picks, ...defaults].slice(0, 4);
  if (picks.length === 1) set[1] = mix(picks[0], '#f472b6', 0.5);
  set.forEach((c, i) => root.setProperty(`--a${i + 1}`, c));
}

// ---------------------------------------------------------------- lifecycle
async function init() {
  state.settings = await env.loadSettings();
  state.fmt = state.settings.colorFormat || 'hex';
  setHTML($('#btn-rescan'), I.rescan);
  setHTML($('#btn-popout'), I.popout);
  setHTML($('#export-icon'), I.box);
  if (env.mode === 'window') $('#btn-popout').hidden = true;

  $('#btn-rescan').addEventListener('click', () => { if (state.tab && env.canScan(state.tab.url)) { cache.delete(state.tab.url); scan(); } });
  $('#btn-popout').addEventListener('click', () => env.openPopoutWindow());
  $('#btn-export').addEventListener('click', exportKit);
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    state.view = b.dataset.view;
    renderResults();
    // a new view always starts at the top of the panel
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  main.addEventListener('click', onAction);
  $('#selbar').addEventListener('click', onAction);
  main.addEventListener('error', (e) => {
    if (e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO') e.target.closest('.thumb')?.classList.add('broken');
  }, true);
  main.addEventListener('input', (e) => {
    if (e.target.id === 'sample') {
      state.settings.sample = e.target.value;
      main.querySelectorAll('.font-preview .txt').forEach((n) => { n.textContent = e.target.value || defaultSample(); });
    }
  });
  // Sidebars animate open and get resized by dragging; window 'resize' is not reliable there,
  // so re-measure the tab highlight whenever the tab bar itself changes size.
  window.addEventListener('resize', positionThumb);
  new ResizeObserver(() => positionThumb()).observe($('.seg'));
  document.fonts?.ready?.then(positionThumb);

  await refreshTarget();
  env.onTargetChange(() => refreshTarget());
}

async function refreshTarget() {
  let tab = null;
  try { tab = await env.getTargetTab(); } catch (_) {}
  const sameScan = tab && state.tab && tab.id === state.tab.id && tab.url === state.scannedUrl && (state.status === 'done' || state.status === 'scanning');
  state.tab = tab;
  if (sameScan) return;
  setSite(tab, null);
  if (!tab || !env.canScan(tab.url)) {
    state.status = 'blocked'; state.data = null; tintAurora(null); render();
    return;
  }
  const hit = cache.get(tab.url);
  if (hit) { Object.assign(state, hit, { status: 'done', scannedUrl: tab.url }); state.selected.clear(); setSite(tab, state.data); tintAurora(state.data); render(); return; }
  if (state.settings.autoScan) scan();
  else { state.status = 'idle'; state.data = null; tintAurora(null); render(); }
}

// ---------------------------------------------------------------- scanning
const STEPS = [
  { label: 'Reading page', loader: ['tri', '#ff453a'], shimmer: 'Reading' },
  { label: 'Sampling colors', loader: ['ring', '#e8f1ff'], shimmer: 'Sampling' },
  { label: 'Resolving type', loader: ['grid', '#30d158'], shimmer: 'Thinking' },
  { label: 'Collecting assets', loader: ['wave', '#3a8bff'], shimmer: 'Collecting' },
  { label: 'Tracing motion', loader: ['ring', '#c4b5fd'], shimmer: 'Analysing' }
];
let loader = null;

function renderScanning() {
  setHTML(main, `
    <section class="card scan-hero">
      <canvas id="scan-loader" width="46" height="46"></canvas>
      <div class="shimmer" id="scan-label">Reading</div>
    </section>
    <section class="card">
      <div class="card-head"><h2>Scanning</h2><span class="meta" id="scan-pct">0%</span></div>
      <ul class="steps" id="steps">
        ${STEPS.map((s, i) => `<li class="${i ? 'pending' : 'active'}" data-step="${i}"><span class="ic">${dotSpin()}</span><span>${s.label}</span></li>`).join('')}
      </ul>
      <div class="progress"><i id="scan-bar"></i></div>
    </section>`);
  loader?.stop();
  loader = new PixelLoader($('#scan-loader'), { mode: 'tri', color: '#ff453a', size: 46 });
  loader.start();
}

function setStep(i) {
  const lis = main.querySelectorAll('#steps li');
  lis.forEach((li, k) => {
    li.className = k < i ? 'done' : k === i ? 'active' : 'pending';
    const ic = li.querySelector('.ic');
    if (k < i && !ic.querySelector('.check')) setHTML(ic, `<span class="check">${I.check}</span>`);
  });
  const s = STEPS[Math.min(i, STEPS.length - 1)];
  if (loader && i < STEPS.length) loader.set(...s.loader);
  const lbl = $('#scan-label');
  if (lbl && i < STEPS.length) lbl.textContent = s.shimmer;
  const pct = Math.round((i / STEPS.length) * 100);
  const p = $('#scan-pct'); if (p) p.textContent = pct + '%';
  const bar = $('#scan-bar'); if (bar) bar.style.width = pct + '%';
}

async function scan() {
  const tab = state.tab;
  if (!tab) return;
  const id = ++state.scanId;
  state.status = 'scanning';
  state.scannedUrl = tab.url;
  state.selected.clear();
  document.body.classList.add('is-scanning');
  render();
  const stale = () => id !== state.scanId;
  const minStep = async (t0, ms = 240) => { const d = performance.now() - t0; if (d < ms) await sleep(ms - d); };

  try {
    let t = performance.now();
    setStep(0);
    const data = await env.runExtractor(tab);
    if (!data || !data.meta) throw new Error('The page returned no data.');
    await minStep(t); if (stale()) return;

    t = performance.now(); setStep(1);
    let shot = null, rendered = [];
    try { shot = await env.captureTab(tab); rendered = await renderedPalette(shot); } catch (_) {}
    await minStep(t); if (stale()) return;

    t = performance.now(); setStep(2);
    await resolveSheets(data);
    const families = buildFamilies(data);
    await minStep(t); if (stale()) return;

    t = performance.now(); setStep(3);
    blobUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const assets = buildAssets(data, shot);
    await minStep(t); if (stale()) return;

    t = performance.now(); setStep(4);
    const lottie = await validateLottie(data);
    await minStep(t, 200); if (stale()) return;
    setStep(5);
    await sleep(160);

    Object.assign(state, { data, shot, rendered, families, assets, lottie, status: 'done', limits: {} });
    cache.set(tab.url, { data, shot, rendered, families, assets, lottie });
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    setSite(tab, data);
    tintAurora(data);
  } catch (err) {
    if (stale()) return;
    state.status = 'error';
    state.error = (err && err.message) || String(err);
  } finally {
    if (!stale()) {
      document.body.classList.remove('is-scanning');
      loader?.stop();
      render();
    }
  }
}

async function resolveSheets(data) {
  const seen = new Set();
  const fetchSheet = async (url, depth) => {
    if (!url || seen.has(url) || seen.size > 30) return;
    seen.add(url);
    try {
      const text = await env.fetchText(url, { signal: AbortSignal.timeout(6000) });
      const parsed = parseCss(text, url);
      data.fontFaces.push(...parsed.fontFaces);
      const names = new Set(data.motion.keyframes.map((k) => k.name));
      parsed.keyframes.forEach((k) => { if (!names.has(k.name) && data.motion.keyframes.length < 120) data.motion.keyframes.push(k); });
      if (depth < 2) await Promise.allSettled(parsed.imports.map((u) => fetchSheet(u, depth + 1)));
    } catch (_) { /* unreachable sheet */ }
  };
  await Promise.allSettled((data.blockedSheets || []).slice(0, 25).map((u) => fetchSheet(u, 0)));
}

const SYSTEM_FONTS = /^(system-ui|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica( neue)?|arial|sans-serif|serif|monospace|ui-sans-serif|ui-serif|ui-monospace|times( new roman)?|georgia|verdana|tahoma|courier( new)?|menlo|monaco|consolas|sf pro.*|sf mono|apple color emoji|segoe ui emoji)$/i;
const normFam = (s) => String(s || '').replace(/^['"]|['"]$/g, '').trim().toLowerCase();

function buildFamilies(data) {
  const map = new Map();
  for (const f of data.fonts) {
    const key = normFam(f.family);
    let e = map.get(key);
    if (!e) {
      e = { family: f.family, stack: f.stack, chars: 0, weights: {}, sizes: {}, styles: {}, tags: {}, lineHeights: {}, letterSpacings: {}, transforms: {} };
      map.set(key, e);
    }
    e.chars += f.chars;
    for (const k of ['weights', 'sizes', 'styles', 'tags', 'lineHeights', 'letterSpacings', 'transforms']) {
      for (const [kk, v] of Object.entries(f[k] || {})) e[k][kk] = (e[k][kk] || 0) + v;
    }
  }
  const total = Array.from(map.values()).reduce((a, f) => a + f.chars, 0) || 1;
  const faceSeen = new Set();
  const faces = data.fontFaces.filter((f) => {
    const k = normFam(f.family) + '|' + f.weight + '|' + f.style + '|' + f.range + '|' + (f.files[0]?.url || '');
    if (faceSeen.has(k)) return false;
    faceSeen.add(k);
    return true;
  });
  return Array.from(map.values()).map((f) => {
    const own = faces.filter((x) => normFam(x.family) === normFam(f.family));
    const google = own.some((x) => x.files.some((fl) => /fonts\.gstatic\.com/.test(fl.url))) ||
      (data.blockedSheets || []).some((u) => /fonts\.googleapis\.com/.test(u) && u.toLowerCase().includes(encodeURIComponent(f.family).toLowerCase().replace(/%20/g, '+')));
    const source = google ? 'google' : own.length ? 'webfont' : SYSTEM_FONTS.test(f.family) ? 'system' : 'local';
    return { ...f, faces: own, source, share: f.chars / total };
  }).sort((a, b) => b.chars - a.chars);
}

function coversLatin(range) {
  if (!range) return true;
  return range.split(',').some((part) => {
    const m = part.trim().replace(/^u\+/i, '').split('-');
    const lo = parseInt(m[0].replace(/\?/g, '0'), 16);
    const hi = m[1] ? parseInt(m[1], 16) : parseInt(m[0].replace(/\?/g, 'F'), 16);
    return lo <= 0x41 && hi >= 0x7a;
  });
}
const FORMAT_RANK = { truetype: 0, ttf: 0, opentype: 0, otf: 0, woff: 1, woff2: 2, 'embedded-opentype': 5, eot: 5 };
const fileExt = (fl) => {
  const m = fl.url.match(/\.(woff2|woff|ttf|otf|eot)(\?|#|$)/i);
  if (m) return m[1].toLowerCase();
  return ({ truetype: 'ttf', opentype: 'otf', woff: 'woff', woff2: 'woff2' })[fl.format] || 'woff2';
};

/** Best file per (weight, style), preferring latin subsets. preferInstallable → ttf/otf first. */
function pickFaces(fam, preferInstallable) {
  const groups = new Map();
  for (const face of fam.faces) {
    const key = face.weight + '|' + face.style;
    const latin = coversLatin(face.range);
    const files = face.files.filter((fl) => !fl.url.startsWith('data:') || fl.url.length < 2e6);
    if (!files.length) continue;
    const file = files.slice().sort((a, b) => {
      const ra = FORMAT_RANK[fileExt(a)] ?? 3, rb = FORMAT_RANK[fileExt(b)] ?? 3;
      return preferInstallable ? ra - rb : (ra === 2 ? -1 : rb === 2 ? 1 : ra - rb);
    })[0];
    const score = (latin ? 10 : 0) + (face.range ? 0 : 1);
    const cur = groups.get(key);
    if (!cur || score > cur.score) groups.set(key, { face, file, score });
  }
  return Array.from(groups.values());
}

async function loadPreviewFont(fam, idx) {
  if (fontLoads.has(fam.family)) return fontLoads.get(fam.family);
  const p = (async () => {
    const name = `pluck-preview-${idx}-${Date.now() % 1e5}`;
    const picks = pickFaces(fam, false).filter((x) => x.face.style === 'normal' || x.face.style === '').slice(0, 5);
    let ok = 0;
    await Promise.allSettled(picks.map(async ({ face, file }) => {
      const blob = await env.fetchBlob(file.url, { signal: AbortSignal.timeout(8000) });
      const ff = new FontFace(name, await blob.arrayBuffer(), { weight: face.weight || '400', style: 'normal' });
      await ff.load();
      document.fonts.add(ff);
      ok++;
    }));
    return ok ? name : null;
  })();
  fontLoads.set(fam.family, p);
  return p;
}

function assetName(url, fallback) {
  try {
    const u = new URL(url);
    if (u.protocol === 'data:') return fallback;
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return last || u.hostname;
  } catch (_) { return fallback; }
}

/** Is this SVG drawn mostly in dark ink? Then show it on a light tile. */
function svgTone(markup) {
  const cols = [];
  markup.replace(/(?:fill|stroke|stop-color)="(#[0-9a-f]{3,8}|rgba?\([^)]*\))"/gi, (_, c) => { cols.push(c); return _; });
  if (!/\bfill="/i.test(markup)) cols.push('#000000'); // default black fill
  let n = 0, lum = 0;
  for (const c of cols) {
    let r, g, b;
    if (c[0] === '#') {
      const h = c.length <= 5 ? c.slice(1, 4).split('').map((x) => x + x).join('') : c.slice(1, 7);
      [r, g, b] = [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
    } else {
      const m = c.match(/[\d.]+/g); if (!m) continue;
      if (m[3] !== undefined && +m[3] < 0.2) continue;
      [r, g, b] = m.map(Number);
    }
    lum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; n++;
  }
  return n && lum / n < 0.45 ? 'light' : 'dark';
}

function buildAssets(data, shot) {
  const out = [];
  if (shot) out.push({ id: 'shot', kind: 'shot', url: shot, name: `${data.meta.host}-viewport.png`, width: Math.round(data.meta.viewport.width * data.meta.viewport.dpr), height: Math.round(data.meta.viewport.height * data.meta.viewport.dpr) });
  data.svgs.forEach((s, i) => {
    const blob = new Blob([s.markup], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    blobUrls.push(url);
    const label = s.label ? X.slug(s.label) : '';
    out.push({ id: 'svg' + i, kind: 'svg', url, markup: s.markup, name: `${label || 'svg-' + (i + 1)}.svg`, width: s.width, height: s.height, tone: svgTone(s.markup) });
  });
  // collapse responsive duplicates (same path, different size query)
  const groups = new Map();
  data.images.forEach((img) => {
    let key = img.url;
    try { const u = new URL(img.url); if (u.protocol !== 'data:') key = u.origin + u.pathname; } catch (_) {}
    const qW = (() => { try { const v = new URL(img.url).searchParams; return +(v.get('w') || v.get('width') || 0); } catch (_) { return 0; } })();
    const rank = Math.max(qW, img.width);
    const g = groups.get(key);
    if (!g || rank > g.rank) groups.set(key, { img, rank });
  });
  let n = 0;
  for (const { img } of groups.values()) {
    n++;
    const kind = img.isSvg ? 'svg' : img.type;
    out.push({ id: 'img' + n, kind, url: img.url, name: assetName(img.url, `${img.type}-${n}`), width: img.width, height: img.height, alt: img.alt });
  }
  return out;
}

async function validateLottie(data) {
  const out = [];
  await Promise.allSettled((data.lottie || []).slice(0, 12).map(async (url) => {
    if (/\.lottie(\?|$)/i.test(url)) { out.push({ url, name: assetName(url, 'animation.lottie') }); return; }
    const text = await env.fetchText(url, { signal: AbortSignal.timeout(6000) });
    if (text.length > 15e6) return;
    const j = JSON.parse(text);
    if (j && Array.isArray(j.layers) && j.fr) out.push({ url, name: assetName(url, 'animation.json'), w: j.w, h: j.h, fr: j.fr, frames: (j.op || 0) - (j.ip || 0), layers: j.layers.length });
  }));
  return out;
}

// ---------------------------------------------------------------- rendering
function render() {
  const done = state.status === 'done';
  $('#tabs').hidden = !done;
  $('#dock').hidden = !done;
  updateSelbar();
  if (state.status !== 'scanning') { document.body.classList.remove('is-scanning'); loader?.stop(); }
  if (state.status === 'scanning') return renderScanning();
  if (state.status === 'blocked') return renderBlocked();
  if (state.status === 'error') return renderError();
  if (state.status === 'idle') return renderWelcome();
  renderResults();
}

function renderWelcome() {
  setHTML(main, `
    <section class="card dotted welcome">
      <div class="grabber"></div>
      <div class="illus">
        <div class="sheet s1"></div>
        <div class="sheet s2">
          <div class="aa">Aa</div>
          <div class="bar" style="width:70%"></div>
          <div class="row"><i style="background:#8b5cf6"></i><i style="background:#f472b6"></i><i style="background:#fb923c"></i><i style="background:#1f1f24"></i></div>
        </div>
      </div>
      <h3>Pluck this page</h3>
      <p>Pull fonts, colors, images, SVGs and motion curves — packed and ready for your next edit.</p>
      <div class="stack">
        <button class="pill light wide" data-action="scan">Scan page ${I.chev}</button>
        <button class="pill wide" data-action="toggle-auto">Auto-scan: ${state.settings.autoScan ? 'On' : 'Off'}</button>
      </div>
    </section>`);
}

function renderBlocked() {
  setHTML(main, `
    <section class="card dotted welcome">
      <div class="grabber"></div>
      <div class="scan-hero" style="justify-content:center;padding:6px 0 16px"><canvas id="idle-loader" width="46" height="46"></canvas></div>
      <h3>Nothing to pluck here</h3>
      <p>Browser pages like <b>about:</b>, new tabs and the add-ons store are off-limits to extensions. Open any website and Pluck will read it.</p>
    </section>`);
  loader?.stop();
  loader = new PixelLoader($('#idle-loader'), { mode: 'grid', color: '#55555c', size: 46 });
  loader.start();
}

function renderError() {
  setHTML(main, `
    <section class="card dotted welcome">
      <div class="grabber"></div>
      <h3>Couldn't read this page</h3>
      <p>${esc(state.error || 'Something went wrong.')}<br><span class="sub">Some pages (PDF viewer, reader view, store pages) block extensions. Try reloading the tab.</span></p>
      <div class="stack"><button class="pill light wide" data-action="scan">Try again ${I.chev}</button></div>
    </section>`);
}

function positionThumb() {
  const seg = $('.seg');
  const thumb = $('#seg-thumb');
  const btns = Array.from(seg.querySelectorAll('button'));
  const idx = btns.findIndex((b) => b.dataset.view === state.view);
  const b = btns[idx];
  if (!b || !seg.offsetWidth) return;
  thumb.style.width = b.offsetWidth + 'px';
  thumb.style.transform = `translateX(${b.offsetLeft - 3}px)`;
  btns.forEach((x) => x.setAttribute('aria-selected', String(x === b)));
}

function renderResults() {
  const d = state.data;
  if (!d) return;
  $('#n-colors').textContent = d.colors.length;
  $('#n-type').textContent = state.families.length;
  $('#n-assets').textContent = state.assets.length;
  $('#n-motion').textContent = d.motion.easings.length + d.motion.keyframes.length;
  positionThumb();
  if (state.view === 'colors') renderColors();
  else if (state.view === 'type') renderType();
  else if (state.view === 'assets') renderAssets();
  else renderMotion();
  updateSelbar();
}

// ---------- colors
const ROLE_LABEL = { text: 'Text', background: 'Background', border: 'Border', svg: 'SVG', gradient: 'Gradient', shadow: 'Shadow' };
function paletteColors() {
  return distinct(state.data.colors.filter((c) => c.alpha > 0.85), 8, 14);
}
function swatchFill(hex, alpha) {
  return `<i class="${alpha < 1 ? 'checker' : ''}"></i><i style="background:${formatColor(hex, alpha, 'rgb')}"></i>`;
}

function renderColors() {
  const d = state.data;
  const pal = paletteColors();
  const roles = {};
  d.colors.forEach((c) => Object.keys(c.roles).forEach((r) => { roles[r] = (roles[r] || 0) + 1; }));
  const filtered = state.colorFilter === 'all' ? d.colors : d.colors.filter((c) => c.roles[state.colorFilter]);
  const limit = state.limits.colors || 36;
  const tokens = d.vars.filter((v) => v.kind === 'color');
  const tLimit = state.limits.tokens || 10;
  const f = state.fmt;

  setHTML(main, `
    <section class="card">
      <div class="card-head"><h2>Palette</h2><span class="meta">${pal.length} key colors</span></div>
      <div class="strip">
        ${pal.map((c) => `<button data-action="copy" data-copy="${esc(formatColor(c.hex, c.alpha, f))}" style="background:${c.hex};flex-grow:${Math.max(0.6, Math.sqrt(c.score) / Math.sqrt(pal[0].score) * 3).toFixed(2)};color:${isLight(c.hex) ? '#000' : '#fff'}" aria-label="${c.hex}"><span>${c.hex}</span></button>`).join('')}
      </div>
      <div class="export-row">
        <button class="pill sm light" data-action="exp-jsx" data-tip="Run in After Effects: File → Scripts → Run Script File">${I.download} After Effects</button>
        <button class="pill sm" data-action="exp-ase" data-tip="Adobe Swatch Exchange">.ase</button>
        <button class="pill sm" data-action="exp-css">.css</button>
        <button class="pill sm" data-action="exp-json">.json</button>
        <button class="pill sm ghost" data-action="copy-pal">${I.copy}</button>
      </div>
    </section>

    ${state.rendered.length ? `
    <section class="card">
      <div class="card-head"><h2>On screen</h2><span class="meta">from viewport capture</span></div>
      <div class="rendered">
        ${state.rendered.map((c) => `<button data-action="copy" data-copy="${esc(formatColor(c.hex, 1, f))}" data-tip="${c.hex} · ${Math.round(c.share * 100)}%" style="background:${c.hex};flex:${(Math.max(0.02, c.share) * 100).toFixed(2)} 1 0"></button>`).join('')}
      </div>
    </section>` : ''}

    <section class="card">
      <div class="card-head">
        <h2>All colors</h2>
        <div class="mini-seg">${['hex', 'rgb', 'hsl'].map((x) => `<button data-action="fmt" data-fmt="${x}" aria-pressed="${f === x}">${x.toUpperCase()}</button>`).join('')}</div>
      </div>
      <div class="chips" style="margin-bottom:12px">
        <button class="chip" data-action="cfilter" data-f="all" aria-pressed="${state.colorFilter === 'all'}">All <span class="n">${d.colors.length}</span></button>
        ${Object.keys(ROLE_LABEL).filter((r) => roles[r]).map((r) => `<button class="chip" data-action="cfilter" data-f="${r}" aria-pressed="${state.colorFilter === r}">${ROLE_LABEL[r]} <span class="n">${roles[r]}</span></button>`).join('')}
      </div>
      <div class="swatches">
        ${filtered.slice(0, limit).map((c) => {
          const val = formatColor(c.hex, c.alpha, f);
          const rs = topKeys(c.roles, 4);
          return `<button class="swatch" data-action="copy" data-copy="${esc(val)}">
            <div class="chipc">${swatchFill(c.hex, c.alpha)}</div>
            <div class="lbl"><div class="hex" title="${esc(val)}">${esc(f === 'hex' ? val : val.replace(/^(rgba?|hsla?)/, ''))}</div>
            <div class="roles">${rs.map((r) => `<span class="role-dot role-${r}" title="${ROLE_LABEL[r]}"></span>`).join('')}<span style="margin-left:auto">${c.count}×</span></div></div>
          </button>`;
        }).join('')}
      </div>
      ${filtered.length > limit ? `<button class="pill sm ghost more" data-action="more" data-k="colors">Show ${filtered.length - limit} more</button>` : ''}
    </section>

    ${tokens.length ? `
    <section class="card">
      <div class="card-head"><h2>Design tokens</h2><span class="meta">${tokens.length} CSS variables</span></div>
      <div class="rows">
        ${tokens.slice(0, tLimit).map((v) => `<button class="row-item" data-action="copy" data-copy="var(${esc(v.name)})" data-tip="${esc(v.value)}">
          <span class="sw">${swatchFill(v.hex, v.alpha)}</span><span class="nm">${esc(v.name)}</span><span class="val">${esc(formatColor(v.hex, v.alpha, f))}</span></button>`).join('')}
      </div>
      ${tokens.length > tLimit ? `<button class="pill sm ghost more" data-action="more" data-k="tokens">Show ${tokens.length - tLimit} more</button>` : ''}
    </section>` : ''}

    ${d.gradients.length ? `
    <section class="card">
      <div class="card-head"><h2>Gradients</h2><span class="meta">${d.gradients.length}</span></div>
      <div class="gradients">
        ${d.gradients.slice(0, state.limits.grads || 8).map((g, i) => `<button class="grad checker" data-action="copy" data-copy="${esc(g.css)}" data-label="Copied gradient CSS" data-grad="${i}"><i></i></button>`).join('')}
      </div>
      ${d.gradients.length > (state.limits.grads || 8) ? `<button class="pill sm ghost more" data-action="more" data-k="grads">Show ${d.gradients.length - (state.limits.grads || 8)} more</button>` : ''}
    </section>` : ''}
  `);
  // apply page-provided gradient CSS via CSSOM (never via markup)
  main.querySelectorAll('[data-grad]').forEach((el) => { el.querySelector('i').style.backgroundImage = d.gradients[+el.dataset.grad].css; });
}

// ---------- type
function defaultSample() {
  return state.settings.sample || 'Sphinx of black quartz, judge my vow';
}
const SRC_TAG = { google: ['Google Fonts', 'blue'], webfont: ['Web font', 'purple'], system: ['System', ''], local: ['Local / not embedded', ''] };

function renderType() {
  const fams = state.families;
  if (!fams.length) {
    setHTML(main, `<section class="card"><div class="empty"><b>No text found</b>This page doesn't render visible text.</div></section>`);
    return;
  }
  const used = new Set(fams.map((f) => normFam(f.family)));
  const extra = Array.from(new Set(state.data.loadedFonts.map((f) => f.family).filter((f) => !used.has(normFam(f)))));
  setHTML(main, `
    <input class="sample-input" id="sample" placeholder="Type a sample…" value="${esc(state.settings.sample)}" spellcheck="false">
    ${fams.map((f, i) => {
      const [srcLabel, srcCls] = SRC_TAG[f.source];
      const weights = topKeys(f.weights, 9).sort((a, b) => a - b);
      const sizes = topKeys(f.sizes, 6).sort((a, b) => parseFloat(b) - parseFloat(a));
      const tags = topKeys(f.tags, 6);
      const mainWeight = topKeys(f.weights, 1)[0] || '400';
      const files = pickFaces(f, true);
      return `
      <section class="card font-card">
        <div class="font-preview" data-font="${i}" style="font-weight:${esc(mainWeight)}">
          <span class="txt">${esc(defaultSample())}</span>
          <span class="alpha">ABCDEFGHIJKLM abcdefghijklm 0123456789</span>
        </div>
        <div class="font-meta">
          <div class="font-name"><b title="${esc(f.family)}">${esc(f.family)}</b><span class="tag ${srcCls}">${srcLabel}</span></div>
          <div class="usage"><i style="width:${Math.max(2, Math.round(f.share * 100))}%"></i></div>
          <dl class="kv">
            <dt>Usage</dt><dd><span class="sub" style="padding-top:3px">${Math.round(f.share * 100)}% of text · ${plural(f.chars, 'char')}</span></dd>
            <dt>Weights</dt><dd>${weights.map((w) => `<span class="tag">${esc(w)}</span>`).join('')}</dd>
            <dt>Sizes</dt><dd>${sizes.map((s) => `<span class="tag">${esc(s)}</span>`).join('')}</dd>
            <dt>Used in</dt><dd>${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</dd>
            <dt>Stack</dt><dd><span class="mono">${esc(f.stack)}</span></dd>
          </dl>
        </div>
        <div class="font-actions">
          ${files.length ? `<button class="pill sm light" data-action="font-dl" data-i="${i}">${I.download} ${plural(files.length, 'file')}</button>` : ''}
          ${f.source === 'google' ? `<button class="pill sm" data-action="font-ttf" data-i="${i}" data-tip="Installable TTFs for After Effects">${I.download} TTF</button>
            <button class="pill sm ghost" data-action="open" data-url="https://fonts.google.com/specimen/${esc(encodeURIComponent(f.family).replace(/%20/g, '+'))}">${I.open}</button>` : ''}
          <button class="pill sm ghost" data-action="copy" data-copy="font-family: ${esc(f.stack)};" data-label="Copied font-family">${I.copy} CSS</button>
        </div>
      </section>`;
    }).join('')}
    ${extra.length ? `<section class="card"><div class="note">${I.info}<span>Also loaded but not used in visible text: ${extra.slice(0, 12).map(esc).join(', ')}</span></div></section>` : ''}
  `);
  // fonts: start with the declared stack, swap in the real file once fetched
  main.querySelectorAll('.font-preview').forEach((el) => {
    const f = fams[+el.dataset.font];
    el.style.fontFamily = f.stack;
    if (f.faces.length) {
      loadPreviewFont(f, +el.dataset.font).then((name) => {
        if (name && el.isConnected) el.style.fontFamily = `"${name}", ${f.stack}`;
      });
    }
  });
}

// ---------- assets
const KIND_LABEL = { shot: 'Screenshot', image: 'Images', svg: 'SVG', background: 'Backgrounds', icon: 'Icons', social: 'Social', video: 'Video' };
function renderAssets() {
  const all = state.assets;
  const counts = {};
  all.forEach((a) => { counts[a.kind] = (counts[a.kind] || 0) + 1; });
  const list = state.assetFilter === 'all' ? all : all.filter((a) => a.kind === state.assetFilter);
  const limit = state.limits.assets || 60;
  setHTML(main, `
    <section class="card">
      <div class="chips">
        <button class="chip" data-action="afilter" data-f="all" aria-pressed="${state.assetFilter === 'all'}">All <span class="n">${all.length}</span></button>
        ${Object.keys(KIND_LABEL).filter((k) => counts[k]).map((k) => `<button class="chip" data-action="afilter" data-f="${k}" aria-pressed="${state.assetFilter === k}">${KIND_LABEL[k]} <span class="n">${counts[k]}</span></button>`).join('')}
      </div>
      <div class="asset-actions">
        <button class="pill sm" data-action="sel-all">Select all ${list.length > 1 ? list.length : ''}</button>
        ${counts.svg ? `<button class="pill sm" data-action="dl-kind" data-kind="svg">${I.download} All SVGs</button>` : ''}
      </div>
    </section>
    ${list.length ? `<div class="grid">${list.slice(0, limit).map(assetTile).join('')}</div>` : `<section class="card"><div class="empty"><b>Nothing here</b>No ${esc((KIND_LABEL[state.assetFilter] || 'assets').toLowerCase())} found on this page.</div></section>`}
    ${list.length > limit ? `<button class="pill sm ghost more" data-action="more" data-k="assets">Show ${list.length - limit} more</button>` : ''}
  `);
}

function assetTile(a) {
  const sel = state.selected.has(a.id);
  const dims = a.width && a.height ? `${a.width}×${a.height}` : a.kind === 'svg' ? 'vector' : '';
  let thumb;
  if (a.kind === 'video') thumb = `<video src="${esc(a.url)}#t=0.5" muted preload="metadata"></video><span class="ph">video</span>`;
  else thumb = `<img src="${esc(a.url)}" alt="${esc(a.alt || a.name)}" loading="lazy" decoding="async" class="${a.kind === 'background' || a.kind === 'shot' ? 'cover' : ''}"><span class="ph">${esc(a.kind)}</span>`;
  return `
    <div class="asset ${sel ? 'sel' : ''}" data-action="toggle" data-id="${a.id}" role="button" tabindex="0" title="${esc(a.name)}">
      <div class="thumb ${a.kind === 'shot' || a.kind === 'background' ? '' : 'checker'} ${a.kind === 'svg' ? 'svg' : ''} ${a.tone === 'light' ? 'lighttile' : ''}">${thumb}</div>
      <span class="selmark">${I.check}</span>
      <div class="acts">
        <button class="icon-btn" data-action="asset-dl" data-id="${a.id}" data-tip="Download">${I.download}</button>
        <button class="icon-btn" data-action="asset-copy" data-id="${a.id}" data-tip="${a.markup ? 'Copy SVG code' : 'Copy URL'}">${a.markup ? I.copy : I.link}</button>
        ${a.markup || a.kind === 'shot' ? '' : `<button class="icon-btn" data-action="open" data-url="${esc(a.url)}" data-tip="Open">${I.open}</button>`}
      </div>
      <div class="info"><span class="tag">${esc(a.kind === 'shot' ? 'PNG' : a.kind.toUpperCase())}</span><span class="t">${esc(dims)}</span></div>
    </div>`;
}

function updateSelbar() {
  const n = state.selected.size;
  const show = state.status === 'done' && state.view === 'assets' && n > 0;
  $('#selbar').hidden = !show;
  if (show) $('#sel-count').textContent = `${n} selected`;
}

// ---------- motion
function renderMotion() {
  const m = state.data.motion;
  const limit = state.limits.easings || 8;
  const tokens = state.data.vars.filter((v) => v.kind === 'easing' || v.kind === 'duration');
  const kfUse = Object.fromEntries((m.animationNames || []).map((a) => [a.name, a.count]));
  const running = m.running || [];
  const runCounts = running.reduce((a, r) => (a[r.kind] = (a[r.kind] || 0) + 1, a), {});
  const empty = !m.easings.length && !m.keyframes.length && !state.lottie.length;

  setHTML(main, `
    ${empty ? `<section class="card"><div class="empty"><b>No motion detected</b>This page doesn't declare CSS transitions, animations or Lottie files.</div></section>` : ''}
    ${m.easings.length ? `
    <section class="card">
      <div class="card-head"><h2>Easing curves</h2><span class="meta">${m.easings.length}</span></div>
      ${m.easings.slice(0, limit).map((e, i) => easeCard(e, i)).join('')}
      ${m.easings.length > limit ? `<button class="pill sm ghost more" data-action="more" data-k="easings">Show ${m.easings.length - limit} more</button>` : ''}
    </section>` : ''}

    ${m.durations.length ? `
    <section class="card">
      <div class="card-head"><h2>Durations</h2><span class="meta">most used first</span></div>
      <div class="chips">${m.durations.map((d) => `<button class="chip" data-action="copy" data-copy="${esc(d.value)}">${esc(d.value)} <span class="n">×${d.count}</span></button>`).join('')}</div>
    </section>` : ''}

    ${state.lottie.length ? `
    <section class="card">
      <div class="card-head"><h2>Lottie animations</h2><span class="meta">${state.lottie.length}</span></div>
      <div class="rows">${state.lottie.map((l, i) => `<div class="row-item"><span class="tag purple">LOTTIE</span><span class="nm">${esc(l.name)}</span>
        <span class="val">${l.w ? `${l.w}×${l.h} · ${l.fr}fps` : ''}</span><button class="icon-btn" data-action="lottie-dl" data-i="${i}" data-tip="Download">${I.download}</button></div>`).join('')}</div>
    </section>` : ''}

    ${tokens.length ? `
    <section class="card">
      <div class="card-head"><h2>Motion tokens</h2><span class="meta">${tokens.length} CSS variables</span></div>
      <div class="rows">${tokens.slice(0, state.limits.mtokens || 10).map((v) => `<button class="row-item" data-action="copy" data-copy="${esc(v.value)}">
        <span class="tag ${v.kind === 'easing' ? 'purple' : 'blue'}">${v.kind === 'easing' ? 'EASE' : 'TIME'}</span><span class="nm">${esc(v.name)}</span><span class="val">${esc(v.value.length > 30 ? v.value.slice(0, 28) + '…' : v.value)}</span></button>`).join('')}</div>
      ${tokens.length > (state.limits.mtokens || 10) ? `<button class="pill sm ghost more" data-action="more" data-k="mtokens">Show ${tokens.length - (state.limits.mtokens || 10)} more</button>` : ''}
    </section>` : ''}

    ${m.keyframes.length ? `
    <section class="card">
      <div class="card-head"><h2>Keyframes</h2><span class="meta">${m.keyframes.length}</span></div>
      ${m.keyframes.slice(0, state.limits.kf || 12).map((k, i) => `
        <details class="kf"><summary>@${esc(k.name)} ${kfUse[k.name] ? `<span class="tag green">${kfUse[k.name]}× in use</span>` : ''}<span class="chev">${svg('<path d="M9 6l6 6-6 6"/>', 2.4).replace('<svg', '<svg width="13" height="13"')}</span></summary>
        <pre>${esc(prettyKeyframes(k.css))}</pre>
        <button class="pill sm" data-action="copy" data-copy="${esc(k.css)}" data-label="Copied @${esc(k.name)}" style="margin-bottom:12px">${I.copy} Copy CSS</button></details>`).join('')}
      ${m.keyframes.length > (state.limits.kf || 12) ? `<button class="pill sm ghost more" data-action="more" data-k="kf">Show ${m.keyframes.length - (state.limits.kf || 12)} more</button>` : ''}
    </section>` : ''}

    ${running.length ? `
    <section class="card">
      <div class="card-head"><h2>Running now</h2><span class="meta">${plural(running.length, 'animation')}</span></div>
      <div class="chips">${Object.entries(runCounts).map(([k, n]) => `<span class="chip">${esc(k)} <span class="n">${n}</span></span>`).join('')}</div>
    </section>` : ''}

    ${!empty ? `<button class="pill sm ghost more" data-action="exp-motion">${I.download} Download motion.json</button>` : ''}
  `);
  main.querySelectorAll('.ease-card').forEach((el) => {
    const e = m.easings[+el.dataset.i];
    el.style.setProperty('--ease', e.value);
    const ms = Math.max(450, Math.min(1600, parseFloat(topKeys(e.durations, 1)[0]) || 800));
    el.style.setProperty('--dur', ms + 'ms');
  });
}

function prettyKeyframes(css) {
  return css.replace(/\s*\{\s*/g, ' {\n  ').replace(/;\s*/g, ';\n  ').replace(/\s*\}\s*/g, '\n}\n').replace(/\n {2}\n/g, '\n').replace(/\n\}\n\}/g, '\n}\n}').trim();
}

function easeCard(e, i) {
  const p = parseEasing(e.value);
  const { min, max } = easingBounds(p);
  const ae = aeInfluence(p);
  const pad = 14;
  const vb = `${-pad} ${-pad + (1 - max) * 100} ${100 + pad * 2} ${(max - min) * 100 + pad * 2}`;
  const durs = topKeys(e.durations, 3);
  const props = topKeys(e.props, 3).filter((x) => x && x !== 'all');
  const bez = p.type === 'bezier' ? p.p.map((n) => +n.toFixed(3)).join(', ') : '';
  return `
    <div class="ease-card" data-i="${i}">
      <div class="curve">
        <svg viewBox="${vb}" preserveAspectRatio="none">
          <path d="M0,0 V100 H100" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
          <path d="M0,50 H100 M50,0 V100" fill="none" stroke="rgba(255,255,255,.05)" stroke-width="1" vector-effect="non-scaling-stroke"/>
          ${p.type === 'bezier' ? `<path d="M0,100 L${p.p[0] * 100},${100 - p.p[1] * 100} M100,0 L${p.p[2] * 100},${100 - p.p[3] * 100}" stroke="rgba(167,139,250,.6)" stroke-width="1" vector-effect="non-scaling-stroke"/>
            <circle cx="${p.p[0] * 100}" cy="${100 - p.p[1] * 100}" r="3.5" fill="#c4b5fd"/><circle cx="${p.p[2] * 100}" cy="${100 - p.p[3] * 100}" r="3.5" fill="#c4b5fd"/>` : ''}
          <path d="${easingPath(p)}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        </svg>
        <div class="track"><span class="ball"></span></div>
      </div>
      <div class="ease-info">
        <div class="nm"><b>${esc(easingNickname(p))}</b><span class="tag">${e.count}×</span></div>
        <code title="${esc(e.value)}">${esc(easingLabel(p, e.value))}</code>
        <div class="ae">
          ${ae ? `<span class="tag purple" data-tip="After Effects outgoing influence">Out ${ae.outInf}%</span><span class="tag purple" data-tip="After Effects incoming influence">In ${ae.inInf}%</span>` : ''}
          ${durs.map((d) => `<span class="tag">${esc(d)}</span>`).join('')}
          ${props.map((d) => `<span class="tag blue">${esc(d)}</span>`).join('')}
        </div>
        <div class="acts">
          <button class="pill sm" data-action="copy" data-copy="${esc(e.value)}" data-label="Copied CSS easing">${I.copy} CSS</button>
          ${bez ? `<button class="pill sm ghost" data-action="copy" data-copy="${bez}" data-label="Copied bezier" data-tip="For Flow / Motion plugins">${I.copy} Bezier</button>` : ''}
        </div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- actions
async function onAction(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const d = state.data;
  const host = d?.meta.host || 'page';
  const dir = `Pluck/${env.sanitize(host)}`;
  try {
    switch (a) {
      case 'scan': return scan();
      case 'toggle-auto':
        state.settings.autoScan = !state.settings.autoScan;
        await env.saveSettings({ autoScan: state.settings.autoScan });
        return renderWelcome();
      case 'copy': return copy(el, el.dataset.copy, el.dataset.label);
      case 'open': return env.openUrl(el.dataset.url);
      case 'fmt':
        state.fmt = el.dataset.fmt;
        env.saveSettings({ colorFormat: state.fmt });
        return renderColors();
      case 'cfilter': state.colorFilter = el.dataset.f; state.limits.colors = 0; return renderColors();
      case 'afilter': state.assetFilter = el.dataset.f; state.limits.assets = 0; return renderAssets();
      case 'more': {
        const k = el.dataset.k;
        const base = { colors: 36, tokens: 10, grads: 8, assets: 60, easings: 8, kf: 12, mtokens: 10 }[k];
        state.limits[k] = (state.limits[k] || base) + (k === 'assets' ? 60 : 1e4);
        return renderResults();
      }
      case 'copy-pal': return copy(el, paletteColors().map((c) => formatColor(c.hex, c.alpha, state.fmt)).join('\n'), 'Copied palette');
      case 'exp-jsx': {
        const cols = distinct(d.colors.filter((c) => c.alpha > 0.85), 16, 10);
        await env.download(new Blob([X.paletteAeJsx(d, cols)], { type: 'text/plain' }), `${dir}/palette-after-effects.jsx`);
        return showTip(el, 'Saved AE script');
      }
      case 'exp-ase': {
        await env.download(makeAse(aseColors(d), host), `${dir}/palette.ase`);
        return showTip(el, 'Saved .ase');
      }
      case 'exp-css':
        await env.download(new Blob([X.paletteCss(d, distinct(d.colors, 40, 4))], { type: 'text/css' }), `${dir}/palette.css`);
        return showTip(el, 'Saved .css');
      case 'exp-json':
        await env.download(new Blob([X.paletteJson(d, d.colors)], { type: 'application/json' }), `${dir}/palette.json`);
        return showTip(el, 'Saved .json');
      case 'exp-motion':
        await env.download(new Blob([X.motionJson(d)], { type: 'application/json' }), `${dir}/motion.json`);
        return showTip(el, 'Saved motion.json');
      case 'font-dl': return downloadFontFiles(el, state.families[+el.dataset.i], dir);
      case 'font-ttf': return downloadGoogleTtf(el, state.families[+el.dataset.i], dir);
      case 'toggle': {
        const id = el.dataset.id;
        state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
        el.classList.toggle('sel', state.selected.has(id));
        return updateSelbar();
      }
      case 'sel-all': {
        const list = state.assetFilter === 'all' ? state.assets : state.assets.filter((x) => x.kind === state.assetFilter);
        const allSel = list.every((x) => state.selected.has(x.id));
        list.forEach((x) => (allSel ? state.selected.delete(x.id) : state.selected.add(x.id)));
        return renderAssets();
      }
      case 'sel-clear': state.selected.clear(); return renderAssets();
      case 'sel-download': {
        const items = state.assets.filter((x) => state.selected.has(x.id));
        return downloadAssets(el, items, dir, 'selection');
      }
      case 'dl-kind': return downloadAssets(el, state.assets.filter((x) => x.kind === el.dataset.kind), dir, el.dataset.kind);
      case 'asset-dl': {
        const item = state.assets.find((x) => x.id === el.dataset.id);
        return downloadAssets(el, [item], dir);
      }
      case 'asset-copy': {
        const item = state.assets.find((x) => x.id === el.dataset.id);
        return item.markup ? copy(el, item.markup, 'Copied SVG code') : copy(el, item.url, 'Copied URL');
      }
      case 'lottie-dl': {
        const l = state.lottie[+el.dataset.i];
        const blob = await env.fetchBlob(l.url);
        await env.download(blob, `${dir}/lottie/${env.sanitize(l.name)}`);
        return showTip(el, 'Saved');
      }
    }
  } catch (err) {
    showTip(el, 'Failed: ' + (err.message || err), 2400);
  }
}
main.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.asset')) { e.preventDefault(); e.target.click(); }
});

function aseColors(d) {
  const base = distinct(d.colors.filter((c) => c.alpha > 0.85), 64, 3).map((c) => ({ name: c.hex, hex: c.hex }));
  const tokens = d.vars.filter((v) => v.kind === 'color' && v.alpha > 0.85).slice(0, 200).map((v) => ({ name: v.name.replace(/^--/, ''), hex: v.hex }));
  return [...base, ...tokens];
}

const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'video/mp4': 'mp4', 'video/webm': 'webm', 'application/json': 'json', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf' };
function fileNameFor(item, blob) {
  let name = env.sanitize(item.name || 'asset', 80);
  const ext = MIME_EXT[(blob.type || '').split(';')[0]];
  if (!/\.[a-z0-9]{2,5}$/i.test(name) && ext) name += '.' + ext;
  else if (ext && /\.(php|aspx?|jsp)$/i.test(name)) name = name.replace(/\.[^.]+$/, '.' + ext);
  return name;
}
async function assetBlob(item) {
  if (item.markup) return new Blob([item.markup], { type: 'image/svg+xml' });
  return env.fetchBlob(item.url, { signal: AbortSignal.timeout(20000) });
}
const folderFor = (k) => ({ svg: 'svg', shot: '', icon: 'icons', social: 'images', background: 'backgrounds', video: 'video' }[k] ?? 'images');

async function runPool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  });
  await Promise.all(workers);
}

async function downloadAssets(el, items, dir, label = 'assets') {
  items = items.filter(Boolean);
  if (!items.length) return;
  if (items.length === 1) {
    const blob = await assetBlob(items[0]);
    await env.download(blob, `${dir}/${fileNameFor(items[0], blob)}`);
    return showTip(el, 'Saved');
  }
  const files = [];
  let done = 0, failed = 0;
  showTip(el, `Packing 0/${items.length}`, 0);
  await runPool(items, 6, async (item) => {
    try {
      const blob = await assetBlob(item);
      const f = folderFor(item.kind);
      files.push({ name: `${f ? f + '/' : ''}${fileNameFor(item, blob)}`, data: blob });
    } catch (_) { failed++; }
    done++;
    showTip(el, `Packing ${done}/${items.length}`, 0);
  });
  const zip = await makeZip(files);
  await env.download(zip, `${dir}/${env.sanitize(state.data.meta.host)}-${label}.zip`);
  showTip(el, failed ? `Saved · ${failed} failed` : `Saved ${files.length} files`, 2000);
}

async function downloadFontFiles(el, fam, dir) {
  const picks = pickFaces(fam, true);
  const files = [];
  showTip(el, 'Fetching…', 0);
  await runPool(picks, 4, async ({ face, file }) => {
    try {
      const blob = await env.fetchBlob(file.url, { signal: AbortSignal.timeout(15000) });
      files.push({ name: `${env.sanitize(fam.family)}-${env.sanitize(face.weight).replace(/ /g, '_')}${face.style && face.style !== 'normal' ? '-' + face.style : ''}.${fileExt(file)}`, data: blob });
    } catch (_) {}
  });
  if (!files.length) return showTip(el, 'Font files are blocked', 2200);
  if (files.length === 1) await env.download(files[0].data, `${dir}/fonts/${files[0].name}`);
  else await env.download(await makeZip(files), `${dir}/${env.sanitize(fam.family)}-fonts.zip`);
  showTip(el, `Saved ${plural(files.length, 'file')}`, 1800);
}

async function googleTtfFiles(fam) {
  const weights = Array.from(new Set(Object.keys(fam.weights).map((w) => Math.round(parseFloat(w) / 100) * 100).filter((w) => w >= 100 && w <= 900))).sort();
  if (!weights.length) weights.push(400);
  const italic = Object.keys(fam.styles).some((s) => s === 'italic');
  const spec = weights.map(String).concat(italic ? weights.map((w) => w + 'i') : []).join(',');
  const url = `https://fonts.googleapis.com/css?family=${encodeURIComponent(fam.family).replace(/%20/g, '+')}:${spec}`;
  // An old-style user agent makes Google Fonts serve plain TrueType files
  const css = await env.fetchText(url, { headers: { 'User-Agent': 'curl/8.4.0' }, signal: AbortSignal.timeout(8000) });
  const parsed = parseCss(css, url);
  const files = [];
  await runPool(parsed.fontFaces.filter((f) => coversLatin(f.range)), 4, async (face) => {
    const file = face.files[0];
    if (!file) return;
    try {
      const blob = await env.fetchBlob(file.url, { signal: AbortSignal.timeout(15000) });
      files.push({ name: `${env.sanitize(fam.family)}-${face.weight}${face.style === 'italic' ? '-italic' : ''}.${fileExt(file)}`, data: blob });
    } catch (_) {}
  });
  return files;
}

async function downloadGoogleTtf(el, fam, dir) {
  showTip(el, 'Fetching from Google Fonts…', 0);
  const files = await googleTtfFiles(fam);
  if (!files.length) return showTip(el, 'Google Fonts unavailable', 2200);
  await env.download(await makeZip(files), `${dir}/${env.sanitize(fam.family)}-google-fonts.zip`);
  showTip(el, `Saved ${plural(files.length, 'file')}`, 1800);
}

// ---------------------------------------------------------------- export kit
async function exportKit() {
  if (state.exporting || !state.data) return;
  state.exporting = true;
  const btn = $('#btn-export');
  const label = $('#export-label');
  const iconWrap = $('#export-icon');
  setHTML(iconWrap, '<canvas width="20" height="20"></canvas>');
  const l = new PixelLoader(iconWrap.firstChild, { mode: 'wave', color: '#2f7cf6', size: 20 });
  l.start();
  btn.disabled = true;
  const d = state.data;
  const host = env.sanitize(d.meta.host);
  const root = `pluck-${host}`;
  const files = [];
  const add = (name, data) => files.push({ name: `${root}/${name}`, data });

  try {
    label.textContent = 'Packing palette…';
    add('palette/palette.json', X.paletteJson(d, d.colors));
    add('palette/palette.css', X.paletteCss(d, distinct(d.colors, 40, 4)));
    add('palette/palette.ase', makeAse(aseColors(d), host));
    add('palette/palette-after-effects.jsx', X.paletteAeJsx(d, distinct(d.colors.filter((c) => c.alpha > 0.85), 16, 10)));
    add('motion/motion.json', X.motionJson(d));
    if (d.motion.keyframes.length) add('motion/keyframes.css', X.keyframesCss(d));
    add('fonts/fonts.json', X.fontsJson(d, state.families));

    // fetch jobs
    const jobs = [];
    state.assets.forEach((a) => { if (a.kind !== 'video') jobs.push({ kind: 'asset', a }); });
    state.families.forEach((fam) => pickFaces(fam, true).forEach((p) => jobs.push({ kind: 'font', fam, p })));
    state.lottie.forEach((lt) => jobs.push({ kind: 'lottie', lt }));
    const capped = jobs.slice(0, 400);
    let done = 0, failed = 0;
    await runPool(capped, 6, async (job) => {
      try {
        if (job.kind === 'asset') {
          const blob = await assetBlob(job.a);
          if (blob.size > 40e6) throw new Error('too big');
          const f = folderFor(job.a.kind);
          add(`${f ? f + '/' : ''}${fileNameFor(job.a, blob)}`, blob);
        } else if (job.kind === 'font') {
          const { face, file } = job.p;
          const blob = await env.fetchBlob(file.url, { signal: AbortSignal.timeout(15000) });
          add(`fonts/${env.sanitize(job.fam.family)}-${env.sanitize(face.weight).replace(/ /g, '_')}${face.style && face.style !== 'normal' ? '-' + face.style : ''}.${fileExt(file)}`, blob);
        } else {
          const blob = await env.fetchBlob(job.lt.url, { signal: AbortSignal.timeout(15000) });
          add(`lottie/${env.sanitize(job.lt.name)}`, blob);
        }
      } catch (_) { failed++; }
      done++;
      label.textContent = `Packing ${done}/${capped.length}`;
    });
    add('README.txt', readme(d, failed));
    label.textContent = 'Zipping…';
    const zip = await makeZip(files);
    await env.download(zip, `Pluck/${root}.zip`);
    label.textContent = `Saved ${files.length} files`;
    await sleep(1800);
  } catch (err) {
    label.textContent = 'Export failed';
    console.error(err);
    await sleep(2000);
  } finally {
    l.stop();
    setHTML(iconWrap, I.box);
    label.textContent = 'Export kit';
    btn.disabled = false;
    state.exporting = false;
  }
}

function readme(d, failed) {
  return `Pluck export
============
Source:    ${d.meta.url}
Extracted: ${new Date().toLocaleString()}

palette/   palette.json, palette.css, palette.ase (Adobe swatches) and
           palette-after-effects.jsx — run it in After Effects via
           File > Scripts > Run Script File… to get a palette comp with
           solids and a "Palette" null holding Color Controls.
fonts/     Font files as served by the site (+ fonts.json with usage).
           WOFF2 files are web fonts; for After Effects install TTF/OTF
           versions (Google fonts: use the "TTF" button in Pluck).
motion/    motion.json — easing curves with After Effects influence
           values, durations and running animations; keyframes.css.
svg/       Inline SVGs (logos, icons, illustrations) — import straight
           into AE / Illustrator.
images/, backgrounds/, icons/, lottie/  Raw assets.
${failed ? `\n${failed} file(s) could not be fetched (blocked or expired).\n` : ''}
Respect the licenses of fonts and imagery you collect.
`;
}

init();
