# Privacy

Pluck collects **no data**. There is no analytics, no telemetry, no account and no server.

- Pages are only read when you open the panel (or when auto-scan is on and you switch tabs). The
  extractor runs locally in the tab and returns the results to the panel.
- Network requests the panel makes go only to the website you're scanning and the hosts it
  already references (its stylesheets, fonts, images, Lottie files), plus `fonts.googleapis.com` /
  `fonts.gstatic.com` when you press **TTF** on a Google font.
- Scan results live in memory and are discarded when the panel closes. The only things stored
  (in the extension's local storage) are your settings: auto-scan on/off, color format, sample text
  and the toolbar click behaviour.
- Files are only written when you press a download/export button, into your Downloads folder.

## Permissions

| Permission | Browsers | Why |
| --- | --- | --- |
| `<all_urls>` (host access) | all | Read the active tab, capture a viewport screenshot and fetch the page's fonts/images/stylesheets (cross-origin). |
| `tabs` | all | Know which tab is active and react when you switch tabs. |
| `downloads` | all | Save exports into `Downloads/Pluck/…`. |
| `storage` | all | Remember your settings. |
| `clipboardWrite` | all | Copy colors, CSS and SVG code. |
| `menus` / `contextMenus` | all | Toolbar-button context menu (floating window, click behaviour). |
| `sidePanel` | Chromium | Show the panel in the browser's side panel. |
| `scripting` | Chromium | Run the extractor in the active tab (Manifest V3). |
| `declarativeNetRequestWithHostAccess` | Chromium | Set a plain user agent on Pluck's own requests to `fonts.googleapis.com/css`, so Google serves TTF files. Applies to no other request. |
