// WEIMER CAPTURE - Content Script v1.0
// Local-only capture. No network requests, no third parties.

(function() {
  'use strict';

  const PLATFORM = detectPlatform();
  let lastSignature = '';

  function log(...args) {
    console.log('[WEIMER]', ...args);
  }

  function detectPlatform() {
    const host = window.location.hostname;
    if (host.includes('claude.ai')) return 'claude';
    if (host.includes('openai.com') || host.includes('chatgpt.com')) return 'chatgpt';
    if (host.includes('deepseek.com')) return 'deepseek';
    if (host.includes('gemini.google.com')) return 'gemini';
    if (host.includes('grok.com') || host.includes('x.ai')) return 'grok';
    return host; // Fallback for custom domains
  }

  // === EXTRACTION ===
  
  /**
   * Strip platform-specific UI prefixes that get pulled in with innerText.
   * Examples:
   *   Gemini:  "Du hast gesagt\n\n..." / "Gemini hat gesagt\n\n..."
   *            "You said\n\n..." / "Gemini said\n\n..."
   *   Grok:    "Nachgedacht für 5s\n\n..." / "Thought for 5s\n\n..."
   */
  function cleanMessageText(text) {
    if (!text) return text;
    let cleaned = text;
    
    // Gemini conversation labels (multiple languages)
    cleaned = cleaned.replace(/^(Du hast gesagt|You said|Tu as dit|Has dicho|Hai detto)\s*\n+/i, '');
    cleaned = cleaned.replace(/^(Gemini|ChatGPT|Claude|Grok|DeepSeek)\s+(hat gesagt|said|a dit|dijo|ha detto)\s*\n+/i, '');
    
    // Grok thinking headers
    cleaned = cleaned.replace(/^(Nachgedacht für|Thought for|Thinking for|Pensé pendant)\s+\d+\s*s\s*\n*/i, '');
    
    return cleaned.trim();
  }

  /**
   * Universal copy-button-based extractor.
   * Works on any platform that puts a copy button on each message.
   * Detects role via aria-label keywords, with button-count and
   * parent alignment as fallbacks.
   */
  function extractViaCopyButtons() {
    const messages = [];
    
    // Find all copy buttons across languages.
    const copyButtons = document.querySelectorAll(
      '[aria-label*="copy" i], [aria-label*="kopier" i], ' +
      '[title*="copy" i], [title*="kopier" i]'
    );
    
    const seenContainers = new WeakSet();
    
    copyButtons.forEach((btn, idx) => {
      const label = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
      
      // Walk up to find the message container (substantial text content)
      let container = btn.parentElement;
      let depth = 0;
      while (container && depth < 10) {
        const text = container.innerText?.trim() || '';
        if (text.length > 10) break;
        container = container.parentElement;
        depth++;
      }
      
      if (!container || seenContainers.has(container)) return;
      seenContainers.add(container);
      
      const text = container.innerText?.trim();
      if (!text || text.length < 5) return;
      
      // === ROLE DETECTION ===
      let role = null;
      
      // Stage 1: aria-label keywords (most reliable)
      const assistantKeywords = ['answer', 'response', 'reply', 'antwort', 'réponse', 'risposta', 'respuesta', 'resposta'];
      const userKeywords = ['message', 'prompt', 'nachricht', 'question', 'frage', 'mensaje', 'messaggio'];
      
      if (assistantKeywords.some(kw => label.includes(kw))) {
        role = 'assistant';
      } else if (userKeywords.some(kw => label.includes(kw))) {
        role = 'user';
      }
      
      // Stage 2: button count heuristic
      // Assistant containers typically have more action buttons
      if (!role) {
        const buttonCount = container.querySelectorAll('button').length;
        if (buttonCount >= 3) role = 'assistant';
        else if (buttonCount <= 2) role = 'user';
      }
      
      // Stage 3: parent alignment (Tailwind/CSS pattern)
      if (!role) {
        let p = container;
        for (let i = 0; i < 4 && p; i++) {
          const cls = (p.className || '').toString();
          if (cls.includes('items-end') || cls.includes('justify-end')) {
            role = 'user';
            break;
          }
          if (cls.includes('items-start') || cls.includes('justify-start')) {
            role = 'assistant';
            break;
          }
          p = p.parentElement;
        }
      }
      
      // Last resort: alternating
      if (!role) {
        role = idx % 2 === 0 ? 'user' : 'assistant';
      }
      
      messages.push({
        role: role,
        content: cleanMessageText(text),
        index: messages.length,
        length: cleanMessageText(text).length
      });
    });
    
    return messages;
  }
  
  function extractClaudeMessages() {
    const messages = [];
    const userElements = document.querySelectorAll('[data-testid="user-message"]');
    
    userElements.forEach((userEl) => {
      const userText = userEl.innerText?.trim();
      if (userText && userText.length > 0) {
        messages.push({ role: 'user', content: userText, index: messages.length, length: userText.length });
      }
      
      let container = userEl.closest('[data-test-render-count]') 
                   || userEl.closest('div[class*="group"]')
                   || userEl.parentElement;
      
      let next = container?.nextElementSibling;
      let attempts = 0;
      
      while (next && attempts < 5) {
        if (next.querySelector('[data-testid="user-message"]')) break;
        
        const assistantContent = 
          next.querySelector('.font-claude-response') ||
          next.querySelector('.standard-markdown') ||
          next.querySelector('div[class*="markdown"]') ||
          next.querySelector('.prose');
        
        if (assistantContent) {
          const assistantText = assistantContent.innerText?.trim();
          if (assistantText && assistantText.length > 10) {
            messages.push({ role: 'assistant', content: assistantText, index: messages.length, length: assistantText.length });
            break;
          }
        }
        
        next = next.nextElementSibling;
        attempts++;
      }
    });
    
    if (messages.filter(m => m.role === 'assistant').length === 0 && userElements.length > 0) {
      const possibleAssistants = document.querySelectorAll(
        '.font-claude-response, .standard-markdown, [class*="markdown-"]'
      );
      const validAssistants = Array.from(possibleAssistants).filter(el => {
        const text = el.innerText?.trim();
        return text && text.length > 30 && !el.querySelector('[data-testid="user-message"]');
      });
      validAssistants.forEach((el) => {
        const text = el.innerText.trim();
        if (!messages.some(m => m.content === text)) {
          messages.push({ role: 'assistant', content: text, index: messages.length, length: text.length });
        }
      });
    }
    
    return messages;
  }

  function extractChatGPTMessages() {
    const messages = [];
    document.querySelectorAll('[data-message-author-role]').forEach((el, idx) => {
      const text = el.innerText?.trim();
      if (text && text.length > 5) {
        messages.push({ role: el.dataset.messageAuthorRole, content: text, index: idx, length: text.length });
      }
    });
    return messages;
  }
  
  function extractDeepSeekMessages() {
    const messages = [];
    const all = document.querySelectorAll('.ds-message');
    all.forEach((el, idx) => {
      const text = el.innerText?.trim();
      if (!text || text.length < 5) return;
      
      // Assistant messages contain a child with semantic class name.
      // User messages only have hash-suffixed classes inside.
      const isAssistant = !!el.querySelector('.ds-assistant-message-main-content, .ds-markdown');
      
      messages.push({
        role: isAssistant ? 'assistant' : 'user',
        content: text,
        index: idx,
        length: text.length
      });
    });
    return messages;
  }

  function extractGrokMessages() {
    const messages = [];
    const bubbles = document.querySelectorAll('.message-bubble');
    bubbles.forEach((el, idx) => {
      const text = el.innerText?.trim();
      if (!text || text.length < 5) return;
      
      // Grok uses Tailwind alignment classes on the parent wrapper:
      //   items-end  → user (right-aligned)
      //   items-start → assistant (left-aligned)
      const parent = el.parentElement;
      const parentClasses = parent?.className || '';
      let role;
      if (parentClasses.includes('items-end')) {
        role = 'user';
      } else if (parentClasses.includes('items-start')) {
        role = 'assistant';
      } else {
        // Fallback: skip if we can't determine
        return;
      }
      
      // Strip Grok's "Nachgedacht für Xs" / "Thought for Xs" thinking-header prefix
      let cleanText = text;
      if (role === 'assistant') {
        cleanText = cleanText.replace(/^(Nachgedacht für|Thought for|Thinking for)\s+\d+\s*s\s*/i, '').trim();
      }
      
      messages.push({
        role: role,
        content: cleanText,
        index: idx,
        length: cleanText.length
      });
    });
    return messages;
  }
  
  function extractGenericMessages() {
    // Fallback for unknown domains
    const messages = [];
    const possibleContainers = document.querySelectorAll(
      '[class*="message"], [class*="chat-message"], [class*="conversation-turn"], article'
    );
    possibleContainers.forEach((el, idx) => {
      const text = el.innerText?.trim();
      if (text && text.length > 20) {
        messages.push({
          role: idx % 2 === 0 ? 'user' : 'assistant',
          content: text,
          index: idx,
          length: text.length
        });
      }
    });
    return messages;
  }

  function extractMessages() {
    // Platform-specific extractors are first-class citizens where available.
    // These have been tested and produce reliable role detection.
    if (PLATFORM === 'claude') return extractClaudeMessages();
    if (PLATFORM === 'grok') return extractGrokMessages();
    if (PLATFORM === 'chatgpt') return extractChatGPTMessages();
    if (PLATFORM === 'deepseek') return extractDeepSeekMessages();
    
    // For unknown platforms (custom domains), try the universal
    // copy-button-based extractor. This works on any chat UI that
    // labels its copy buttons (which is essentially all modern chat UIs).
    const universal = extractViaCopyButtons();
    if (universal.length > 0) return universal;
    
    // Last resort: generic DOM-pattern fallback
    return extractGenericMessages();
  }

  function getConversationInfo() {
    return {
      platform: PLATFORM,
      url: window.location.href,
      title: document.title,
      conversationId: extractConversationId(),
      timestamp: Date.now()
    };
  }

  function extractConversationId() {
    // Try common URL patterns
    const patterns = [
      /\/(?:chat|c)\/([a-f0-9-]+)/,  // claude.ai, chat.openai.com
      /\/(?:chat|conversation)\/([a-zA-Z0-9-]+)/, // generic
    ];
    for (const p of patterns) {
      const match = window.location.pathname.match(p);
      if (match) return match[1];
    }
    return null;
  }

  async function captureAndStore() {
    if (!chrome.runtime?.id) return;
    
    // Global pause check
    try {
      const r = await chrome.storage.local.get(['captureEnabled', 'storageLimitMB', 'limitBehavior', 'limitReached']);
      if (r.captureEnabled === false) return;
      
      // Storage limit check
      const limitMB = r.storageLimitMB !== undefined ? r.storageLimitMB : 10;
      const behavior = r.limitBehavior || 'pause';
      
      if (limitMB > 0) {
        const all = await chrome.storage.local.get(null);
        const usedBytes = new Blob([JSON.stringify(all)]).size;
        const limitBytes = limitMB * 1024 * 1024;
        
        if (usedBytes >= limitBytes) {
          if (behavior === 'fifo') {
            // Delete oldest captures until there's space again
            await pruneOldestCaptures(usedBytes - limitBytes + (1024 * 1024)); // +1 MB buffer
          } else {
            // Pause: set flag and trigger banner
            if (!r.limitReached) {
              await chrome.storage.local.set({ limitReached: true });
              chrome.runtime.sendMessage({ type: 'STORAGE_LIMIT_REACHED' }).catch(() => {});
            }
            return;
          }
        } else if (r.limitReached) {
          // Back under limit -> reset flag
          await chrome.storage.local.set({ limitReached: false });
        }
      }
    } catch (e) {
      return;
    }
    
    const messages = extractMessages();
    const info = getConversationInfo();
    
    if (messages.length === 0) return;
    
    const signature = `${info.conversationId}-${messages.length}-${messages.map(m => m.length).join(',')}`;
    if (signature === lastSignature) return;
    lastSignature = signature;
    
    const userCount = messages.filter(m => m.role === 'user').length;
    const assistantCount = messages.filter(m => m.role === 'assistant').length;
    log(`Capture: ${messages.length} messages (${userCount} user, ${assistantCount} assistant)`);
    
    const data = {
      ...info,
      messageCount: messages.length,
      userMessages: userCount,
      assistantMessages: assistantCount,
      messages: messages,
      capturedAt: new Date().toISOString()
    };
    
    try {
      const key = `capture_${info.conversationId || 'unknown'}_${info.platform}`;
      await chrome.storage.local.set({ [key]: data });
      
      chrome.runtime.sendMessage({
        type: 'CAPTURE_UPDATE',
        count: messages.length
      });
    } catch (e) {
      // Extension context invalidated
    }
  }

  async function pruneOldestCaptures(bytesToFree) {
    try {
      const all = await chrome.storage.local.get(null);
      const captures = Object.entries(all)
        .filter(([k]) => k.startsWith('capture_'))
        .map(([k, v]) => ({ key: k, timestamp: v.timestamp || 0, size: new Blob([JSON.stringify(v)]).size }))
        .sort((a, b) => a.timestamp - b.timestamp); // oldest first
      
      let freed = 0;
      const toRemove = [];
      for (const c of captures) {
        if (freed >= bytesToFree) break;
        toRemove.push(c.key);
        freed += c.size;
      }
      
      if (toRemove.length > 0) {
        await chrome.storage.local.remove(toRemove);
        log(`FIFO: removed ${toRemove.length} old captures (${Math.round(freed/1024)} KB)`);
      }
    } catch (e) {
      console.error('FIFO prune failed:', e);
    }
  }

  // Initial capture with retry
  let initialTries = 0;
  const initialInterval = setInterval(() => {
    initialTries++;
    captureAndStore();
    if (initialTries >= 10) clearInterval(initialInterval);
  }, 2000);

  // Live observation
  const observer = new MutationObserver(() => {
    clearTimeout(window.weimerCaptureDebounce);
    window.weimerCaptureDebounce = setTimeout(captureAndStore, 1500);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  window.weimerDebug = {
    capture: captureAndStore,
    extract: extractMessages,
    info: getConversationInfo
  };

  log(`active on ${PLATFORM}`);
})();
