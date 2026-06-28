// Idea Capture — service worker.
// Two jobs: (1) capture the visible viewport on request, (2) write the bundle on Done.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "CAPTURE_VIEWPORT") {
    // captureVisibleTab can only run here, not in the content script.
    chrome.tabs.captureVisibleTab(
      sender.tab.windowId,
      { format: "png" },
      (dataUrl) => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true, dataUrl });
        }
      }
    );
    return true; // async response
  }
});

// Inject the content script on demand, then toggle. This makes the icon work
// on tabs that were already open before the extension was installed/reloaded
// (content scripts don't auto-inject into pre-existing tabs).
async function toggleTab(tabId, url) {
  // Chrome blocks scripting on chrome://, the Web Store, and the New Tab page.
  if (!tabId || /^(chrome|edge|about|chrome-extension):/i.test(url || "")) {
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  } catch (e) {
    // restricted page — nothing we can do
    return;
  }
  // content.js is idempotent; this just flips the session on/off.
  chrome.tabs.sendMessage(tabId, { type: "TOGGLE_SESSION" }, () => void chrome.runtime.lastError);
}

// Keyboard shortcut.
chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-session") return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) toggleTab(tabs[0].id, tabs[0].url);
  });
});

// Toolbar icon click.
chrome.action.onClicked.addListener((tab) => {
  if (tab && tab.id != null) toggleTab(tab.id, tab.url);
});
