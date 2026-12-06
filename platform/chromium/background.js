// Pluck — background service worker for Chromium browsers (Chrome, Edge, Brave, Opera, Vivaldi, Arc…)

const PANEL_URL = 'panel/panel.html?mode=window';
const hasSidePanel = !!(chrome.sidePanel && chrome.sidePanel.setPanelBehavior);

async function getSettings() {
  const { clickAction = 'sidebar' } = await chrome.storage.local.get('clickAction');
  return { clickAction: hasSidePanel ? clickAction : 'window' };
}

async function applyClickBehavior() {
  const { clickAction } = await getSettings();
  if (hasSidePanel) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: clickAction !== 'window' }).catch(() => {});
  }
  buildMenus(clickAction);
}

function buildMenus(clickAction) {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'pluck-open-window', title: 'Open Pluck in a floating window', contexts: ['action'] });
    if (!hasSidePanel) return;
    chrome.contextMenus.create({ id: 'pluck-click-sidebar', type: 'radio', title: 'Toolbar click opens: side panel', checked: clickAction !== 'window', contexts: ['action'] });
    chrome.contextMenus.create({ id: 'pluck-click-window', type: 'radio', title: 'Toolbar click opens: floating window', checked: clickAction === 'window', contexts: ['action'] });
  });
}

// Google Fonts only serves installable TTF files to simple user agents. Chromium ignores a
// User-Agent set by fetch(), so rewrite it for the panel's own requests to the CSS API.
async function installFontRule() {
  if (!chrome.declarativeNetRequest) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: 'curl/8.4.0' }] },
      condition: { urlFilter: '||fonts.googleapis.com/css?', initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] }
    }]
  }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => { applyClickBehavior(); installFontRule(); });
chrome.runtime.onStartup.addListener(() => { applyClickBehavior(); installFontRule(); });
chrome.storage.onChanged.addListener((changes) => { if (changes.clickAction) applyClickBehavior(); });

// Track the last focused normal window so the floating panel knows which tab to read.
chrome.windows.onFocusChanged.addListener(async (id) => {
  if (id === chrome.windows.WINDOW_ID_NONE) return;
  try {
    const w = await chrome.windows.get(id);
    if (w.type === 'normal') await chrome.storage.session.set({ lastNormalWindowId: id });
  } catch (_) { /* closed */ }
});

async function openPanelWindow() {
  const { panelWindowId } = await chrome.storage.session.get('panelWindowId');
  if (panelWindowId != null) {
    try { await chrome.windows.update(panelWindowId, { focused: true }); return; } catch (_) {}
  }
  const w = await chrome.windows.create({ url: chrome.runtime.getURL(PANEL_URL), type: 'popup', width: 440, height: 860 });
  await chrome.storage.session.set({ panelWindowId: w.id });
}

// Only fires when the side panel is not opened by the click (floating-window mode or no sidePanel API).
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.storage.session.set({ lastNormalWindowId: tab.windowId });
  openPanelWindow();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab && tab.windowId != null) await chrome.storage.session.set({ lastNormalWindowId: tab.windowId });
  if (info.menuItemId === 'pluck-open-window') openPanelWindow();
  if (info.menuItemId === 'pluck-click-sidebar') chrome.storage.local.set({ clickAction: 'sidebar' });
  if (info.menuItemId === 'pluck-click-window') chrome.storage.local.set({ clickAction: 'window' });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== 'pluck:lastWindow') return;
  (async () => {
    const { lastNormalWindowId } = await chrome.storage.session.get('lastNormalWindowId');
    if (lastNormalWindowId != null) {
      try { await chrome.windows.get(lastNormalWindowId); return sendResponse(lastNormalWindowId); } catch (_) {}
    }
    const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
    const w = wins.find((x) => x.focused) || wins[0];
    sendResponse(w ? w.id : null);
  })();
  return true; // async response
});
