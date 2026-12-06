// Environment layer: real WebExtension APIs inside Firefox/Zen, demo fallbacks when previewed as a plain page.
// Firefox/Zen expose `browser` (promise-based); Chromium browsers expose `chrome` (promise-based in MV3).
const ext = globalThis.browser || globalThis.chrome;
export const isExt = !!(ext && ext.runtime && ext.runtime.id);
const params = new URLSearchParams(location.search);
export const mode = params.get('mode') || 'sidebar';

// Demo mode (panel opened as a plain web page via `npm run dev`): scans dev/sample.html in a hidden iframe.
// `?data=dev/some-scan.json&shot=dev/some-shot.png` loads a saved scan instead (those files are git-ignored).
const DEMO_TAB = { id: -1, windowId: -1, url: new URL('../dev/sample.html', location.href).href, title: 'Halcyon', favIconUrl: '../icons/icon.svg' };

export async function getTargetTab() {
  if (!isExt) return params.get('blocked') ? { ...DEMO_TAB, url: 'about:preferences', title: 'Settings' } : DEMO_TAB;
  let windowId;
  if (mode === 'window') windowId = await ext.runtime.sendMessage({ type: 'pluck:lastWindow' });
  else windowId = (await ext.windows.getCurrent()).id;
  let [tab] = windowId != null ? await ext.tabs.query({ active: true, windowId }) : [];
  if (!tab) [tab] = await ext.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

export function canScan(url) {
  if (!url) return false;
  if (!/^(https?|file):/i.test(url)) return false;
  // stores and account pages where browsers forbid extension scripts
  if (/^https:\/\/(addons\.mozilla\.org|accounts\.firefox\.com|support\.mozilla\.org|chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)(\/|$)/i.test(url)) return false;
  return true;
}

export async function runExtractor(tab) {
  if (!isExt) {
    if (params.get('data')) return (await fetch('../' + params.get('data'))).json();
    const [src, frame] = await Promise.all([
      fetch('../content/extractor.js').then((r) => r.text()),
      new Promise((resolve) => {
        const f = document.createElement('iframe');
        f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:800px;border:0;visibility:hidden';
        f.src = DEMO_TAB.url;
        f.onload = () => setTimeout(() => resolve(f), 600);
        document.body.appendChild(f);
      })
    ]);
    const result = frame.contentWindow.eval(src);
    frame.remove();
    return result;
  }
  if (ext.tabs.executeScript) {
    // Firefox / Zen (MV2)
    const [res] = await ext.tabs.executeScript(tab.id, { file: '/content/extractor.js', runAt: 'document_idle' });
    return res;
  }
  // Chromium (MV3): the value of the file's last expression comes back as `result`
  const [inj] = await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ['content/extractor.js'] });
  return inj && inj.result;
}

export async function captureTab(tab) {
  if (!isExt) { if (params.get('shot')) return '../' + params.get('shot'); throw new Error('no capture in demo mode'); }
  return ext.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
}

// In demo mode, route remote fetches through the dev server to mimic host permissions.
function devUrl(url, opts) {
  if (isExt || !/^https?:/.test(url)) return [url, opts];
  const headers = {};
  const ua = opts.headers && opts.headers['User-Agent'];
  if (ua) headers['x-ua'] = ua;
  return [`/proxy?url=${encodeURIComponent(url)}`, { ...opts, headers }];
}

export async function fetchBlob(url, opts = {}) {
  const [u, o] = devUrl(url, opts);
  const res = await fetch(u, { credentials: isExt ? 'include' : 'omit', cache: 'force-cache', ...o });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function fetchText(url, opts = {}) {
  const [u, o] = devUrl(url, opts);
  const res = await fetch(u, { credentials: isExt ? 'include' : 'omit', ...o });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function sanitize(name, max = 90) {
  const clean = String(name || 'file')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
    .slice(0, max);
  return clean || 'file';
}

export async function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  if (isExt) {
    try {
      await ext.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    }
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.split('/').pop();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export async function loadSettings() {
  const defaults = { autoScan: true, colorFormat: 'hex', sample: '' };
  if (isExt) return { ...defaults, ...(await ext.storage.local.get(Object.keys(defaults))) };
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('pluck') || '{}') }; } catch (_) { return defaults; }
}

export async function saveSettings(s) {
  if (isExt) return ext.storage.local.set(s);
  localStorage.setItem('pluck', JSON.stringify({ ...(await loadSettings()), ...s }));
}

/** Calls cb() whenever the inspected tab changes (switch tab / navigation finished / window focus). */
export function onTargetChange(cb) {
  if (!isExt) return;
  let timer = 0;
  const fire = () => { clearTimeout(timer); timer = setTimeout(cb, 250); };
  ext.tabs.onActivated.addListener(fire);
  ext.tabs.onUpdated.addListener((id, info, tab) => {
    if (tab.active && (info.status === 'complete' || info.url)) fire();
  });
  if (mode === 'window') {
    ext.windows.onFocusChanged.addListener(async (id) => {
      if (id === ext.windows.WINDOW_ID_NONE) return;
      try { const w = await ext.windows.get(id); if (w.type === 'normal') fire(); } catch (_) {}
    });
  }
}

export async function openPopoutWindow() {
  if (!isExt) return;
  await ext.windows.create({ url: ext.runtime.getURL('panel/panel.html?mode=window'), type: 'popup', width: 440, height: 860 });
}

export function openUrl(url) {
  if (isExt) return ext.tabs.create({ url });
  window.open(url, '_blank', 'noopener');
}
