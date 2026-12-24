// orgmem Capture - Options Page v1.0

// Escape text before it goes into an HTML template.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

const PRESET_DOMAINS = [
  { name: 'OpenEvidence', url: 'www.openevidence.com', pattern: 'https://www.openevidence.com/*' },
  { name: 'ChatGPT', url: 'chatgpt.com', pattern: 'https://chatgpt.com/*' },
  { name: 'Claude', url: 'claude.ai', pattern: 'https://claude.ai/*' },
  { name: 'DeepSeek', url: 'chat.deepseek.com', pattern: 'https://chat.deepseek.com/*' },
  { name: 'Gemini', url: 'gemini.google.com', pattern: 'https://gemini.google.com/*' },
  { name: 'Grok', url: 'grok.com', pattern: 'https://grok.com/*' }
].sort((a, b) => a.name.localeCompare(b.name));

// === Storage helpers ===

async function getHiddenPresets() {
  const r = await chrome.storage.local.get('hiddenPresets');
  return r.hiddenPresets || [];
}

async function setHiddenPresets(list) {
  await chrome.storage.local.set({ hiddenPresets: list });
}

async function getCustomDomains() {
  const r = await chrome.storage.local.get('customDomains');
  return (r.customDomains || []).filter(d => d.url.toLowerCase() !== 'www.openevidence.com');
}

async function setCustomDomains(domains) {
  await chrome.storage.local.set({ customDomains: domains });
}

async function isDomainEnabled(pattern) {
  const granted = await chrome.permissions.contains({
    origins: [pattern]
  });
  return granted;
}

async function enableDomain(pattern) {
  // Ask only for the site. 'scripting' is already granted at install, and
  // Firefox refuses a request that names a permission not declared optional.
  // Keep this the first await, so Firefox still sees it as a user action.
  const granted = await chrome.permissions.request({
    origins: [pattern]
  });
  if (granted) {
    await registerContentScript(pattern);
  }
  return granted;
}

async function disableDomain(pattern) {
  const removed = await chrome.permissions.remove({
    origins: [pattern]
  });
  if (removed) {
    await unregisterContentScript(pattern);
  }
  return removed;
}

async function registerContentScript(pattern) {
  try {
    const id = `script-${pattern.replace(/[^a-zA-Z0-9]/g, '_')}`;
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length > 0) return;
    
    await chrome.scripting.registerContentScripts([{
      id: id,
      matches: [pattern],
      js: ['content.js'],
      runAt: 'document_idle'
    }]);
  } catch (e) {
    console.error('Register content script failed:', e);
  }
}

async function unregisterContentScript(pattern) {
  try {
    const id = `script-${pattern.replace(/[^a-zA-Z0-9]/g, '_')}`;
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  } catch (e) {
    console.error('Unregister content script failed:', e);
  }
}

// === UI ===

const TRASH_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>`;

function createDomainRow(domain, enabled, type = 'preset') {
  // type: 'preset' | 'custom'
  const row = document.createElement('div');
  row.className = 'domain';
  
  const toggleId = `toggle-${Math.random().toString(36).slice(2, 9)}`;
  
  row.innerHTML = `
    <div class="domain-info">
      <div class="domain-name">${escapeHtml(domain.name)}</div>
      <div class="domain-url">${escapeHtml(domain.url)}</div>
    </div>
    <label class="toggle">
      <input type="checkbox" id="${toggleId}" ${enabled ? 'checked' : ''}>
      <span class="toggle-slider"></span>
    </label>
    <button class="icon-btn remove-btn" title="Remove from list">${TRASH_ICON_SVG}</button>
  `;
  
  // Toggle enable/disable
  const toggleInput = row.querySelector(`#${toggleId}`);
  toggleInput.addEventListener('change', async (e) => {
    if (e.target.checked) {
      const granted = await enableDomain(domain.pattern);
      if (!granted) {
        // User denied permission -> reset toggle
        e.target.checked = false;
      }
    } else {
      await disableDomain(domain.pattern);
    }
    await renderAll();
  });
  
  // Remove
  const removeBtn = row.querySelector('.remove-btn');
  removeBtn.addEventListener('click', async () => {
    if (!confirm(`Remove "${domain.name}" (${domain.url}) from list?`)) return;
    
    if (enabled) {
      await disableDomain(domain.pattern);
    }
    
    if (type === 'preset') {
      const hidden = await getHiddenPresets();
      if (!hidden.includes(domain.url)) {
        hidden.push(domain.url);
        await setHiddenPresets(hidden);
      }
    } else {
      const customs = await getCustomDomains();
      await setCustomDomains(customs.filter(d => d.url !== domain.url));
    }
    
    await renderAll();
  });
  
  return row;
}

async function renderPresetDomains() {
  const container = document.getElementById('presetDomains');
  container.innerHTML = '';
  
  const hidden = await getHiddenPresets();
  const visible = PRESET_DOMAINS.filter(d => !hidden.includes(d.url));
  
  if (visible.length === 0) {
    container.innerHTML = '<div class="empty-hint">No preset platforms active. You can restore them below.</div>';
    return;
  }
  
  for (const domain of visible) {
    const enabled = await isDomainEnabled(domain.pattern);
    container.appendChild(createDomainRow(domain, enabled, 'preset'));
  }
}

async function renderRestoreSection() {
  const container = document.getElementById('restoreSection');
  if (!container) return;
  
  const hidden = await getHiddenPresets();
  if (hidden.length === 0) {
    container.style.display = 'none';
    return;
  }
  
  container.style.display = 'block';
  const list = hidden.map(url => {
    const preset = PRESET_DOMAINS.find(p => p.url === url);
    return preset ? preset.name : url;
  }).join(', ');
  
  container.innerHTML = `
    <h2>Removed platforms</h2>
    <div class="card-hint">Hidden: ${escapeHtml(list)}</div>
    <button id="restorePresetsBtn" class="restore-link">Restore default platforms</button>
  `;
  
  document.getElementById('restorePresetsBtn').addEventListener('click', async () => {
    await setHiddenPresets([]);
    await renderAll();
  });
}

async function renderCustomDomains() {
  const container = document.getElementById('customDomains');
  container.innerHTML = '';
  
  const customs = await getCustomDomains();
  if (customs.length === 0) {
    container.innerHTML = '<div class="empty-hint">No custom domains.</div>';
    return;
  }
  
  for (const domain of customs) {
    const enabled = await isDomainEnabled(domain.pattern);
    container.appendChild(createDomainRow(domain, enabled, 'custom'));
  }
}

async function renderStats() {
  const all = await chrome.storage.local.get(null);
  const captures = Object.entries(all)
    .filter(([k]) => k.startsWith('capture_'))
    .map(([k, v]) => v);
  
  document.getElementById('totalCaptures').textContent = captures.length;
  
  const totalMessages = captures.reduce((sum, c) => sum + (c.messageCount || 0), 0);
  document.getElementById('totalMessages').textContent = totalMessages;
  
  const storageBytes = new Blob([JSON.stringify(all)]).size;
  const sizeKB = Math.round(storageBytes / 1024);
  document.getElementById('storageSize').textContent = sizeKB > 1024 ? 
    `${(sizeKB/1024).toFixed(1)} MB` : `${sizeKB} KB`;
}

// === Storage Limit ===

async function renderLimitSection() {
  const r = await chrome.storage.local.get(['storageLimitMB', 'limitBehavior']);
  const limitMB = r.storageLimitMB !== undefined ? r.storageLimitMB : 10;
  const behavior = r.limitBehavior || 'pause';
  
  // Set radio buttons
  const limitRadio = document.querySelector(`input[name="limit"][value="${limitMB}"]`);
  if (limitRadio) limitRadio.checked = true;
  
  const behaviorRadio = document.querySelector(`input[name="behavior"][value="${behavior}"]`);
  if (behaviorRadio) behaviorRadio.checked = true;
  
  // Progress bar
  const all = await chrome.storage.local.get(null);
  const usedBytes = new Blob([JSON.stringify(all)]).size;
  const usedKB = Math.round(usedBytes / 1024);
  const usedDisplay = usedKB > 1024 ? `${(usedKB/1024).toFixed(2)} MB` : `${usedKB} KB`;
  
  const progressText = document.getElementById('progressText');
  const progressPercent = document.getElementById('progressPercent');
  const progressFill = document.getElementById('progressFill');
  
  if (limitMB === 0) {
    progressText.textContent = `${usedDisplay} (unlimited)`;
    progressPercent.textContent = '';
    progressFill.style.width = '0%';
    progressFill.classList.remove('warning', 'danger');
  } else {
    const limitBytes = limitMB * 1024 * 1024;
    const percent = Math.min(100, (usedBytes / limitBytes) * 100);
    
    progressText.textContent = `${usedDisplay} of ${limitMB} MB`;
    progressPercent.textContent = `${Math.round(percent)}%`;
    progressFill.style.width = `${percent}%`;
    
    progressFill.classList.remove('warning', 'danger');
    if (percent >= 95) progressFill.classList.add('danger');
    else if (percent >= 80) progressFill.classList.add('warning');
  }
}

document.querySelectorAll('input[name="limit"]').forEach(radio => {
  radio.addEventListener('change', async (e) => {
    const limitMB = parseInt(e.target.value, 10);
    await chrome.storage.local.set({ storageLimitMB: limitMB });
    // When new limit is above current usage: reset limitReached
    await chrome.storage.local.set({ limitReached: false });
    await renderLimitSection();
  });
});

document.querySelectorAll('input[name="behavior"]').forEach(radio => {
  radio.addEventListener('change', async (e) => {
    await chrome.storage.local.set({ limitBehavior: e.target.value });
  });
});

async function renderAll() {
  await renderPresetDomains();
  await renderCustomDomains();
  await renderRestoreSection();
  await renderLimitSection();
  await renderStats();
}

document.getElementById('addCustomBtn').addEventListener('click', async () => {
  const input = document.getElementById('customDomainInput');
  const value = input.value.trim();
  if (!value) return;
  
  // Validate domain
  let domain = value.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    alert('Invalid domain. Format: e.g. example.com');
    return;
  }
  
  const customs = await getCustomDomains();
  if ([...PRESET_DOMAINS, ...customs].some(d => d.url === domain.toLowerCase())) {
    alert('Domain already in list.');
    return;
  }
  
  customs.push({
    name: domain,
    url: domain,
    pattern: `https://${domain}/*`
  });
  await setCustomDomains(customs);
  input.value = '';
  await renderAll();
});

renderAll();
