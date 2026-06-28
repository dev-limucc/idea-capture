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

// Keyboard shortcut: tell the active tab to toggle its session.
chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-session") return;
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: "TOGGLE_SESSION" });
  });
});

// Toolbar icon click also toggles.
chrome.action.onClicked.addListener((tab) => {
  if (tab && tab.id != null) {
    chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_SESSION" });
  }
});
