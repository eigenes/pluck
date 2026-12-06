// Pluck — background script (MV2, Firefox / Zen)

let clickAction = 'sidebar'; // 'sidebar' | 'window'
let lastNormalWindowId = null;
let panelWindowId = null;

browser.storage.local.get('clickAction').then(({ clickAction: v }) => {
  if (v) clickAction = v;
  buildMenus();
});

browser.storage.onChanged.addListener((changes) => {
  if (changes.clickAction) {
    clickAction = changes.clickAction.newValue || 'sidebar';
    buildMenus();
  }
});

// Track the last focused *normal* window so the pop-out panel knows which tab to read.
browser.windows.onFocusChanged.addListener(async (id) => {
  if (id === browser.windows.WINDOW_ID_NONE) return;
  try {
    const w = await browser.windows.get(id);
    if (w.type === 'normal') lastNormalWindowId = id;
  } catch (_) { /* window closed */ }
});

browser.windows.onRemoved.addListener((id) => {
  if (id === panelWindowId) panelWindowId = null;
});

async function openPanelWindow() {
  if (panelWindowId != null) {
    try {
      await browser.windows.update(panelWindowId, { focused: true });
      return;
    } catch (_) { panelWindowId = null; }
  }
  const w = await browser.windows.create({
    url: browser.runtime.getURL('panel/panel.html?mode=window'),
    type: 'popup',
    width: 440,
    height: 860
  });
  panelWindowId = w.id;
}

browser.browserAction.onClicked.addListener((tab) => {
  lastNormalWindowId = tab.windowId;
  if (clickAction === 'window') {
    openPanelWindow();
  } else {
    // Must be called synchronously inside the user gesture.
    browser.sidebarAction.toggle();
  }
});

function buildMenus() {
  browser.menus.removeAll().then(() => {
    browser.menus.create({
      id: 'pluck-open-window',
      title: 'Open Pluck in a floating window',
      contexts: ['browser_action']
    });
    browser.menus.create({ id: 'sep', type: 'separator', contexts: ['browser_action'] });
    browser.menus.create({
      id: 'pluck-click-sidebar',
      type: 'radio',
      title: 'Toolbar click opens: side panel',
      checked: clickAction === 'sidebar',
      contexts: ['browser_action']
    });
    browser.menus.create({
      id: 'pluck-click-window',
      type: 'radio',
      title: 'Toolbar click opens: floating window',
      checked: clickAction === 'window',
      contexts: ['browser_action']
    });
  });
}

browser.menus.onClicked.addListener((info, tab) => {
  if (tab && tab.windowId != null) lastNormalWindowId = tab.windowId;
  if (info.menuItemId === 'pluck-open-window') openPanelWindow();
  if (info.menuItemId === 'pluck-click-sidebar') browser.storage.local.set({ clickAction: 'sidebar' });
  if (info.menuItemId === 'pluck-click-window') browser.storage.local.set({ clickAction: 'window' });
});

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg && msg.type === 'pluck:lastWindow') {
    if (lastNormalWindowId != null) {
      try { await browser.windows.get(lastNormalWindowId); return lastNormalWindowId; } catch (_) {}
    }
    const wins = await browser.windows.getAll({ windowTypes: ['normal'] });
    const w = wins.find((x) => x.focused) || wins[0];
    return w ? w.id : null;
  }
});
