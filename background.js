// WEIMER CAPTURE - Background Service Worker v1.0

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'CAPTURE_UPDATE') {
    chrome.action.setBadgeText({
      text: String(msg.count),
      tabId: sender.tab?.id
    });
    chrome.action.setBadgeBackgroundColor({ color: '#1d1d1f' });
    chrome.action.setBadgeTextColor({ color: '#ffffff' });
  }
  if (msg.type === 'SAVE_ERROR') {
    chrome.action.setBadgeText({ text: '!', tabId: sender.tab?.id });
    chrome.action.setBadgeBackgroundColor({ color: '#ff3b30' });
    chrome.action.setBadgeTextColor({ color: '#ffffff' });
  }
});

// On toggle change: update badge globally
chrome.storage.onChanged.addListener((changes) => {
  if (changes.captureEnabled) {
    const enabled = changes.captureEnabled.newValue !== false;
    if (!enabled) {
      chrome.action.setBadgeText({ text: '⏸' });
      chrome.action.setBadgeBackgroundColor({ color: '#86868b' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  }
});

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log('WEIMER CAPTURE installed (v1.0)');
  
  if (details.reason === 'install') {
    // On first install: open options page
    chrome.runtime.openOptionsPage();
  }
  
  // After an update or reload, scripts already running in open chat tabs
  // are cut off and save nothing. Start a fresh copy in each of those tabs.
  if (details.reason === 'update') {
    await injectIntoOpenTabs();
  }
});

async function injectIntoOpenTabs() {
  try {
    const { origins = [] } = await chrome.permissions.getAll();
    if (origins.length === 0) return;
    const tabs = await chrome.tabs.query({ url: origins });
    for (const tab of tabs) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      } catch (e) {
        // Tab may be discarded, loading or a page Chrome doesn't allow.
      }
    }
  } catch (e) {
    console.error('Re-inject into open tabs failed:', e);
  }
}

// On browser start: restore registered content scripts
chrome.runtime.onStartup.addListener(async () => {
  await restoreContentScripts();
});

async function restoreContentScripts() {
  try {
    // Check all granted permissions
    const all = await chrome.permissions.getAll();
    const origins = all.origins || [];
    
    // Already registered scripts
    const existing = await chrome.scripting.getRegisteredContentScripts();
    const existingIds = new Set(existing.map(s => s.id));
    
    for (const origin of origins) {
      const id = `script-${origin.replace(/[^a-zA-Z0-9]/g, '_')}`;
      if (existingIds.has(id)) continue;
      
      try {
        await chrome.scripting.registerContentScripts([{
          id: id,
          matches: [origin],
          js: ['content.js'],
          runAt: 'document_idle'
        }]);
      } catch (e) {
        console.error(`Restore script for ${origin} failed:`, e);
      }
    }
  } catch (e) {
    console.error('Restore failed:', e);
  }
}

// Also on worker start (e.g. after inactive phase)
restoreContentScripts();
