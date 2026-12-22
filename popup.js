// orgmem Capture - Popup v1.0

// Escape text before it goes into an HTML template.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}


async function loadToggleState() {
  const r = await chrome.storage.local.get(['captureEnabled', 'limitReached', 'lastSaveError']);
  // Default: ON (if never set)
  const enabled = r.captureEnabled !== false;
  const checkbox = document.getElementById('captureToggle');
  const banner = document.getElementById('pauseBanner');
  const limitBanner = document.getElementById('limitBanner');
  
  checkbox.checked = enabled;
  banner.style.display = enabled ? 'none' : 'block';
  
  // Limit banner independent: shows even if captureEnabled=true but limit reached
  limitBanner.style.display = (enabled && r.limitReached === true) ? 'block' : 'none';
  
  // Save error banner: a capture could not be written (e.g. storage quota)
  const errBanner = document.getElementById('saveErrorBanner');
  if (r.lastSaveError) {
    const when = new Date(r.lastSaveError.at).toLocaleString('en-US');
    document.getElementById('saveErrorText').textContent =
      `${r.lastSaveError.platform}, ${when}: ${r.lastSaveError.message}`;
    errBanner.style.display = 'block';
  } else {
    errBanner.style.display = 'none';
  }
}

document.getElementById('captureToggle').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  await chrome.storage.local.set({ captureEnabled: enabled });
  await loadToggleState();
});

async function loadCaptures() {
  const all = await chrome.storage.local.get(null);
  const captures = Object.entries(all)
    .filter(([k]) => k.startsWith('capture_'))
    .map(([k, v]) => ({ key: k, ...v }))
    .sort((a, b) => b.timestamp - a.timestamp);
  
  // Stats
  document.getElementById('totalCaptures').textContent = captures.length;
  const totalMessages = captures.reduce((sum, c) => sum + (c.messageCount || 0), 0);
  document.getElementById('totalMessages').textContent = totalMessages;
  
  const storageBytes = new Blob([JSON.stringify(all)]).size;
  const sizeKB = Math.round(storageBytes / 1024);
  document.getElementById('storageSize').textContent = sizeKB > 1024 ? 
    `${(sizeKB/1024).toFixed(1)} MB` : `${sizeKB} KB`;
  
  // Active domains
  const perms = await chrome.permissions.getAll();
  document.getElementById('activeDomains').textContent = (perms.origins || []).length;
  
  // Captures list
  const container = document.getElementById('captures');
  
  if (captures.length === 0) {
    container.innerHTML = `
      <div class="empty">
        No chats captured yet.<br>
        Enable domains in settings ⚙
      </div>
    `;
    return;
  }
  
  container.innerHTML = captures.map(c => {
    const date = new Date(c.timestamp).toLocaleString('en-US');
    const platformClass = `platform-${String(c.platform).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const u = c.userMessages || 0;
    const a = c.assistantMessages || 0;
    return `
      <div class="capture">
        <div class="capture-header">
          <span class="platform ${platformClass}">${escapeHtml(c.platform)}</span>
          <span class="time">${date}</span>
        </div>
        <div class="messages-count">
          <strong>${u}</strong> User · <strong>${a}</strong> Assistant · ${escapeHtml(c.coverage || "unverified")}
        </div>
        <div class="url">${escapeHtml(c.title || c.url)}</div>
      </div>
    `;
  }).join('');
}

document.getElementById('settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById('captureFull').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const status = document.getElementById('fullStatus');
  button.disabled = true;
  status.textContent = 'Reading this chat. Keep it visible. Scroll or type to stop.';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.tabs.sendMessage(tab.id, { type: 'CAPTURE_FULL_CHAT' });
    status.textContent = result?.coverage === 'complete'
      ? 'Saved ' + result.count + ' messages from this chat.'
      : 'Could not verify the full chat. Check capture settings and retry when the page is ready.';
    await loadCaptures();
  } catch {
    status.textContent = 'Enable capture for this site and reload a ChatGPT or Claude conversation.';
  } finally {
    button.disabled = false;
  }
});

document.getElementById('export').addEventListener('click', async () => {
  const all = await chrome.storage.local.get(null);
  const captures = Object.entries(all)
    .filter(([k]) => k.startsWith('capture_'))
    .map(([k, v]) => v);
  
  if (captures.length === 0) {
    alert('No data to export.');
    return;
  }
  
  const json = JSON.stringify(captures, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `orgmem-captures-${new Date().toISOString().slice(0,10)}.json`;
  // Firefox can drop a download whose link isn't in the page or whose
  // blob URL is revoked straight after the click, so attach the link and
  // revoke a little later.
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

document.getElementById('clear').addEventListener('click', async () => {
  if (!confirm('Delete all captured chats?')) return;
  const all = await chrome.storage.local.get(null);
  
  // Whitelist of settings keys that must NOT be cleared
  const SETTINGS_KEYS = new Set([
    'captureEnabled',
    'storageLimitMB',
    'limitBehavior',
    'limitReached',
    'hiddenPresets',
    'customDomains',
    'enabledDomains'
  ]);
  
  const keysToRemove = Object.keys(all).filter(k => !SETTINGS_KEYS.has(k));
  await chrome.storage.local.remove(keysToRemove);
  loadCaptures();
});

loadToggleState();
loadCaptures();
setInterval(() => {
  loadCaptures();
  loadToggleState();
}, 3000);
