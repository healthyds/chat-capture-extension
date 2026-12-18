// orgmem Capture - Content Script v1.0
// Local-only capture. No network requests, no third parties.

(function() {
  'use strict';

  // After an extension update the background page injects this script
  // again into open tabs. The newest copy wins; older ones stop.
  const INSTANCE = Math.random().toString(36).slice(2);
  window.orgmemCaptureInstance = INSTANCE;
  const isCurrent = () => window.orgmemCaptureInstance === INSTANCE && !!chrome.runtime?.id;

  const PLATFORM = detectPlatform();
  let lastSignature = '';
  let saveErrorShown = false;

  function log(...args) {
    console.log('[orgmem Capture]', ...args);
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

  // === MARKDOWN ===
  //
  // Replies are saved as Markdown, so code blocks, lists, tables, headings,
  // bold, italic, links and math survive. User messages keep their plain
  // text as typed (innerText), since chat sites show them unformatted.

  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV',
    'FIGURE', 'FIGCAPTION', 'UL', 'OL', 'LI', 'PRE', 'BLOCKQUOTE', 'TABLE', 'THEAD',
    'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'HR', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6'
  ]);
  const SKIP_TAGS = new Set([
    'BUTTON', 'SVG', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT',
    'IFRAME', 'CANVAS', 'VIDEO', 'AUDIO', 'MAT-ICON'
  ]);
  const HIDDEN_CLASS = /(^|\s)(sr-only|visually-hidden|cdk-visually-hidden|linenumber|line-number|react-syntax-highlighter-line-number)(\s|$)/i;
  // Code block header words that are not the language name.
  const CODE_UI_WORDS = /^(copy|copied|copy code|code|download|run|edit|preview|kopieren|code kopieren|wrap|collapse|expand)$/i;
  const LANGUAGES = new Set(('bash sh shell zsh fish powershell ps1 console terminal cmd bat batch ' +
    'python py javascript js jsx typescript ts tsx json jsonc yaml yml toml ini xml html css scss sass less ' +
    'sql mysql postgresql postgres sqlite c cpp c++ h hpp csharp cs c# java kotlin kt swift objective-c objc ' +
    'go golang rust rs ruby rb php perl pl lua r matlab julia scala haskell hs elixir ex erlang clojure ' +
    'dart groovy gradle makefile make dockerfile docker nginx apache graphql proto protobuf markdown md ' +
    'latex tex diff patch plaintext text txt csv regex vim nix terraform hcl solidity zig fortran cobol ' +
    'assembly asm vb vbnet fsharp f# ocaml elm vue svelte mermaid plantuml http').split(' '));

  const tagOf = (node) => (node.tagName || node.nodeName || '').toUpperCase();
  const classOf = (el) => (typeof el.className === 'string' ? el.className
    : (el.getAttribute && el.getAttribute('class')) || '');
  const attr = (el, name) => (el.getAttribute ? el.getAttribute(name) : null);

  function isHidden(el) {
    if (SKIP_TAGS.has(tagOf(el))) return true;
    if (attr(el, 'hidden') !== null || attr(el, 'aria-hidden') === 'true') return true;
    if (attr(el, 'role') === 'button') return true;
    if (HIDDEN_CLASS.test(classOf(el))) return true;
    // Not shown on the page (display: none and the like). Chrome only.
    if (typeof el.checkVisibility === 'function' && el.isConnected && !el.checkVisibility()) return true;
    return false;
  }

  function mathTex(el) {
    const dataMath = attr(el, 'data-math');
    if (dataMath) return dataMath;
    const find = (n) => {
      for (const c of n.childNodes || []) {
        if (c.nodeType !== 1) continue;
        if (tagOf(c) === 'ANNOTATION' && attr(c, 'encoding') === 'application/x-tex') return c.textContent;
        const f = find(c);
        if (f) return f;
      }
      return null;
    };
    return find(el);
  }

  function isMath(el) {
    const cls = classOf(el);
    return /(^|\s)(katex|katex-display|math-inline|math-block)(\s|$)/.test(cls) && mathTex(el) !== null;
  }
  const isDisplayMath = (el) => /(^|\s)(katex-display|math-block)(\s|$)/.test(classOf(el));

  function htmlToMarkdown(root) {
    const blockCache = new Map();

    function hasBlock(el) {
      if (blockCache.has(el)) return blockCache.get(el);
      let result = false;
      for (const c of el.childNodes || []) {
        if (c.nodeType !== 1 || isHidden(c)) continue;
        if (isMath(c)) { if (isDisplayMath(c)) { result = true; break; } continue; }
        if (BLOCK_TAGS.has(tagOf(c)) || hasBlock(c)) { result = true; break; }
      }
      blockCache.set(el, result);
      return result;
    }

    const fence = (text, ch) => {
      const runs = text.match(new RegExp(`\\${ch}+`, 'g')) || [];
      const longest = runs.reduce((n, r) => Math.max(n, r.length), 0);
      return ch.repeat(Math.max(ch === '`' ? 3 : 1, longest + 1));
    };

    // Code text with its line breaks. Highlighters put each line in its
    // own element or keep the newlines in the text; both work here.
    function codeText(el) {
      let out = '';
      const walk = (n) => {
        if (n.nodeType === 3) { out += n.nodeValue; return; }
        if (n.nodeType !== 1 || isHidden(n)) return;
        const tag = tagOf(n);
        if (tag === 'BR') { out += '\n'; return; }
        const lineLike = tag === 'DIV' || tag === 'P';
        if (lineLike && out && !out.endsWith('\n')) out += '\n';
        for (const c of n.childNodes || []) walk(c);
        if (lineLike && out && !out.endsWith('\n')) out += '\n';
      };
      walk(el);
      return out.replace(/\u00a0/g, ' ').replace(/^\n+|\s+$/g, '');
    }

    const langFrom = (el) => {
      if (!el) return '';
      const m = classOf(el).match(/(?:^|\s)(?:language|lang)-([\w+#.-]+)/);
      return (m && m[1]) || attr(el, 'data-language') || attr(el, 'data-lang') || '';
    };

    function findAll(el, tag, out = []) {
      for (const c of el.childNodes || []) {
        if (c.nodeType !== 1 || isHidden(c)) continue;
        if (tagOf(c) === tag) out.push(c);
        else findAll(c, tag, out);
      }
      return out;
    }

    function codeBlock(pre, label) {
      const code = findAll(pre, 'CODE')[0];
      const text = codeText(code || pre);
      const lang = langFrom(code) || langFrom(pre) || label || '';
      const f = fence(text, '`');
      return `${f}${lang.toLowerCase()}\n${text}\n${f}`;
    }

    // A code block's wrapper: one <pre> plus only a language label and
    // buttons (Claude, Gemini, DeepSeek). Returns the label, or null.
    function codeWrapperLabel(el) {
      const pres = findAll(el, 'PRE');
      if (pres.length !== 1) return null;
      const words = [];
      const walk = (n) => {
        if (n === pres[0]) return;
        if (n.nodeType === 3) { const t = n.nodeValue.trim(); if (t) words.push(t); return; }
        if (n.nodeType !== 1 || isHidden(n)) return;
        for (const c of n.childNodes || []) walk(c);
      };
      for (const c of el.childNodes || []) walk(c);
      const left = words.filter((w) => !CODE_UI_WORDS.test(w));
      if (left.length === 0) return '';
      if (left.length === 1 && LANGUAGES.has(left[0].toLowerCase())) return left[0];
      return null;
    }

    function inline(node) {
      if (node.nodeType === 3) return node.nodeValue.replace(/[ \t\r\n\f]+/g, ' ');
      if (node.nodeType !== 1 || isHidden(node)) return '';
      if (isMath(node)) return `$${mathTex(node).trim()}$`;
      const tag = tagOf(node);
      if (tag === 'BR') return '\n';
      if (tag === 'IMG') {
        const src = attr(node, 'src') || '';
        const alt = (attr(node, 'alt') || '').trim();
        return /^https?:/i.test(src) ? `![${alt}](${src})` : alt;
      }
      if (tag === 'INPUT' && (attr(node, 'type') || '').toLowerCase() === 'checkbox') {
        return node.checked || attr(node, 'checked') !== null ? '[x] ' : '[ ] ';
      }
      const inner = Array.from(node.childNodes || [], inline).join('');
      if (tag === 'CODE' || tag === 'KBD') {
        const text = (node.textContent || '').replace(/\n/g, ' ');
        if (!text.trim()) return text;
        const runs = text.match(/`+/g) || [];
        const f = '`'.repeat(runs.reduce((n, r) => Math.max(n, r.length), 0) + 1);
        const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
        return `${f}${pad}${text}${pad}${f}`;
      }
      const wrap = (mark) => {
        const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
        return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : inner;
      };
      if (tag === 'STRONG' || tag === 'B') return wrap('**');
      if (tag === 'EM' || tag === 'I' || tag === 'CITE') return wrap('*');
      if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return wrap('~~');
      if (tag === 'A') {
        const href = attr(node, 'href') || '';
        const text = inner.trim();
        if (!/^(https?:|mailto:)/i.test(href) || !text) return inner;
        return text === href ? `<${href}>` : `[${text.replace(/([\[\]])/g, '\\$1')}](${href.replace(/ /g, '%20').replace(/\)/g, '%29')})`;
      }
      return inner;
    }

    // Tidy a run of inline text: one space between words (inline code
    // spans keep theirs), no blank lines, no spaces at line ends.
    const paragraph = (s) => s
      .split(/(`+[^`]*?`+)/)
      .map((part, i) => (i % 2 ? part : part.replace(/ {2,}/g, ' ')))
      .join('')
      .split('\n').map((l) => l.trim()).join('\n').replace(/\n{2,}/g, '\n').trim();

    function list(el, ordered) {
      let n = parseInt(attr(el, 'start'), 10);
      if (!Number.isFinite(n)) n = 1;
      const items = [];
      for (const c of el.childNodes || []) {
        if (c.nodeType !== 1 || isHidden(c)) continue;
        const isItem = tagOf(c) === 'LI';
        const parts = isItem ? blocks(c) : block(c);
        // "Text" plus a nested list stays tight; real paragraphs get a blank line.
        const isList = (b) => /^(\d+\. |- )/.test(b);
        const body = parts.reduce((acc, b, i) =>
          i === 0 ? b : acc + (isList(b) && !parts.slice(0, i).some((x, j) => j > 0 && !isList(x)) ? '\n' : '\n\n') + b, '');
        if (!body.trim() && isItem) continue;
        if (!isItem) { if (body.trim()) items.push(body); continue; }
        const marker = ordered ? `${n++}. ` : '- ';
        const pad = ' '.repeat(marker.length);
        items.push(body.split('\n').map((l, i) => (i === 0 ? marker + l : l ? pad + l : l)).join('\n'));
      }
      const loose = items.some((i) => i.includes('\n\n'));
      return items.join(loose ? '\n\n' : '\n');
    }

    function table(el) {
      const rows = [];
      const collect = (n) => {
        for (const c of n.childNodes || []) {
          if (c.nodeType !== 1 || isHidden(c)) continue;
          if (tagOf(c) === 'TR') rows.push(c);
          else if (tagOf(c) !== 'TABLE') collect(c);
        }
      };
      collect(el);
      const cells = rows.map((r) => Array.from(r.childNodes || [])
        .filter((c) => c.nodeType === 1 && (tagOf(c) === 'TD' || tagOf(c) === 'TH'))
        .map((c) => paragraph(blocksOrInline(c).join(' ')).replace(/\n/g, '<br>').replace(/\|/g, '\\|')));
      if (cells.length === 0) return '';
      const width = Math.max(...cells.map((r) => r.length));
      const line = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] || '').join(' | ')} |`;
      return [line(cells[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...cells.slice(1).map(line)].join('\n');
    }

    const blocksOrInline = (el) => (hasBlock(el) ? blocks(el) : [inline(el)]);

    // One block element (or a container) to Markdown blocks.
    function block(el) {
      if (isMath(el)) return [`$$\n${mathTex(el).trim()}\n$$`];
      const tag = tagOf(el);
      if (/^H[1-6]$/.test(tag)) {
        const text = paragraph(blocksOrInline(el).join(' ')).replace(/\n/g, ' ');
        return text ? [`${'#'.repeat(+tag[1])} ${text}`] : [];
      }
      if (tag === 'PRE') return [codeBlock(el, '')];
      if (tag === 'UL' || tag === 'OL') return [list(el, tag === 'OL')];
      if (tag === 'TABLE') return [table(el)];
      if (tag === 'HR') return ['---'];
      if (tag === 'BLOCKQUOTE') {
        const body = blocks(el).join('\n\n');
        return body ? [body.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')] : [];
      }
      if (tag !== 'LI' && tag !== 'TD' && tag !== 'TH') {
        const label = codeWrapperLabel(el);
        if (label !== null) return [codeBlock(findAll(el, 'PRE')[0], label)];
      }
      if (tag === 'DT' || tag === 'SUMMARY') {
        const text = paragraph(blocksOrInline(el).join(' '));
        return text ? [`**${text}**`] : [];
      }
      if (!hasBlock(el)) {
        const text = paragraph(inline(el));
        return text ? [text] : [];
      }
      return blocks(el);
    }

    // The children of a container, as Markdown blocks. Loose inline
    // content between block elements becomes its own paragraph.
    function blocks(el) {
      const out = [];
      let buffer = '';
      const flush = () => {
        const text = paragraph(buffer);
        if (text) out.push(text);
        buffer = '';
      };
      for (const c of el.childNodes || []) {
        if (c.nodeType === 1 && isHidden(c)) continue;
        const isBlock = c.nodeType === 1 &&
          (BLOCK_TAGS.has(tagOf(c)) || hasBlock(c) || (isMath(c) && isDisplayMath(c)));
        if (isBlock) { flush(); out.push(...block(c).filter((b) => b.trim())); }
        else buffer += inline(c);
      }
      flush();
      return out;
    }

    return blocks(root).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // A reply's text as Markdown. Falls back to innerText for anything that
  // isn't a real page element, or when the conversion finds nothing.
  function replyText(el) {
    if (!el) return '';
    if (!el.childNodes) return el.innerText || '';
    try {
      return htmlToMarkdown(el) || el.innerText || '';
    } catch (e) {
      log('Markdown conversion failed, saving plain text:', e);
      return el.innerText || '';
    }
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
    // Gemini puts a hidden label before each user message: the label, a
    // cut-off preview ending in "…", a blank line, then the full text.
    // Drop that whole first paragraph; else just the label itself.
    const userLabel = /^(Du hast gesagt|You said|Tu as dit|Has dicho|Hai detto)\b/i;
    if (userLabel.test(cleaned)) {
      const split = cleaned.match(/^[^\n]*\n\s*\n/);
      if (split && /…|\.\.\.\s*$/.test(split[0].trim())) {
        cleaned = cleaned.slice(split[0].length);
      } else {
        cleaned = cleaned.replace(/^(Du hast gesagt|You said|Tu as dit|Has dicho|Hai detto)\s*/i, '');
      }
    }
    cleaned = cleaned.replace(/^(Gemini|ChatGPT|Claude|Grok|DeepSeek)\s+(hat gesagt|said|a dit|dijo|ha detto)\s*\n+/i, '');
    
    // Grok thinking headers
    cleaned = cleaned.replace(/^(Nachgedacht für|Thought for|Thinking for|Pensé pendant)\s+\d+\s*s\s*\n*/i, '');
    
    return cleaned.trim();
  }

  /**
   * Universal copy-button-based extractor.
   * Works on any platform that puts a copy button on each message.
   * Detects role via aria-label keywords, with parent alignment and
   * then button count as fallbacks.
   */
  function extractViaCopyButtons() {
    const messages = [];
    
    // Find all copy buttons across languages.
    const copyButtons = document.querySelectorAll(
      '[aria-label*="copy" i], [aria-label*="kopier" i], ' +
      '[title*="copy" i], [title*="kopier" i]'
    );
    
    const seenContainers = new WeakSet();
    
    copyButtons.forEach((btn) => {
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
      
      // Stage 2: parent alignment (Tailwind/CSS pattern)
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
      
      // Stage 3: button count heuristic
      // Assistant containers typically have more action buttons.
      // This always decides, so it must come after the alignment check.
      if (!role) {
        const buttonCount = container.querySelectorAll('button').length;
        role = buttonCount >= 3 ? 'assistant' : 'user';
      }
      
      const content = cleanMessageText(role === 'assistant' ? replyText(container) : text);
      messages.push({
        role: role,
        content,
        index: messages.length,
        length: content.length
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
          const assistantText = replyText(assistantContent).trim();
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
        const text = replyText(el).trim();
        if (!messages.some(m => m.content === text)) {
          messages.push({ role: 'assistant', content: text, index: messages.length, length: text.length });
        }
      });
    }
    
    return messages;
  }

  /**
   * ChatGPT has used three layouts. Newest first:
   *   1. data-user-message-bubble (user text) and data-response-body
   *      (assistant text), in page order inside data-turn-key blocks.
   *   2. data-turn="user" or "assistant" on each turn.
   *   3. data-message-author-role on each message.
   * The first layout found on the page is read.
   */
  function extractChatGPTMessages() {
    const messages = [];
    const push = (role, text) => {
      // Only ChatGPT's own hidden headings; a message may really start with "You said".
      text = text?.trim().replace(/^(?:#{1,6} )?(You said|ChatGPT said|Du hast gesagt|ChatGPT hat gesagt):[ \t]*\n+/i, '').trim();
      if (!text || (role !== 'user' && role !== 'assistant')) return null;
      const message = { role, content: text, index: messages.length, length: text.length };
      messages.push(message);
      return message;
    };

    const BLOCKS = '[data-user-message-bubble], [data-response-body]';
    const blocks = Array.from(document.querySelectorAll(BLOCKS))
      // Skip a block nested in another one, so no text is read twice.
      .filter((el) => !el.parentElement?.closest?.(BLOCKS));
    if (blocks.length > 0) {
      blocks.forEach((el) => {
        const role = el.dataset && el.dataset.userMessageBubble !== undefined ? 'user' : 'assistant';
        const text = (role === 'assistant' ? replyText(el) : el.innerText)?.trim();
        // ChatGPT gives each turn (a question and its reply) a stable key.
        // It lets captures made at different scroll positions be merged.
        const turnKey = el.closest?.('[data-turn-key]')?.getAttribute('data-turn-key') || undefined;
        const last = messages[messages.length - 1];
        // One reply can come in several bodies (for example around a tool
        // call). Keep it as one assistant message.
        if (role === 'assistant' && last && last.role === 'assistant' && last.turnKey === turnKey && text) {
          last.content += '\n\n' + text;
          last.length = last.content.length;
          return;
        }
        const message = push(role, text);
        if (message && turnKey) message.turnKey = turnKey;
      });
      if (messages.length > 0) return messages;
    }

    const turns = Array.from(document.querySelectorAll('[data-turn]'))
      .filter((el) => el.dataset && (el.dataset.turn === 'user' || el.dataset.turn === 'assistant'));
    if (turns.length > 0) {
      turns.forEach((el) => {
        const role = el.dataset.turn;
        let body = null;
        if (role === 'user') {
          body = el.querySelector('[data-testid="collapsible-user-message-content"]') ||
                 el.querySelector('[data-message-author-role="user"]') ||
                 el.querySelector('.whitespace-pre-wrap');
        } else {
          body = el.querySelector('[data-message-author-role="assistant"]') ||
                 el.querySelector('.markdown');
        }
        push(role, role === 'assistant' ? replyText(body || el) : (body || el).innerText);
      });
      return messages;
    }

    document.querySelectorAll('[data-message-author-role]').forEach((el) => {
      const role = el.dataset.messageAuthorRole;
      push(role, role === 'assistant' ? replyText(el) : el.innerText);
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
      const content = isAssistant ? replyText(el).trim() || text : text;
      
      messages.push({
        role: isAssistant ? 'assistant' : 'user',
        content,
        index: idx,
        length: content.length
      });
    });
    return messages;
  }

  /**
   * Gemini renders each turn as a <user-query> or <model-response>
   * element, in order. The text lives in .query-text (user) and
   * message-content (model); the whole element is a fallback.
   */
  function extractGeminiMessages() {
    const messages = [];
    document.querySelectorAll('user-query, model-response').forEach((el) => {
      const isUser = el.tagName.toLowerCase() === 'user-query';
      const body = isUser
        ? el.querySelector('.query-text') || el
        : el.querySelector('message-content') || el;
      const text = cleanMessageText((isUser ? body.innerText : replyText(body))?.trim());
      if (!text) return;
      messages.push({
        role: isUser ? 'user' : 'assistant',
        content: text,
        index: messages.length,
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
        cleanText = (replyText(el).trim() || text).replace(/^(Nachgedacht für|Thought for|Thinking for)\s+\d+\s*s\s*/i, '').trim();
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
        const role = idx % 2 === 0 ? 'user' : 'assistant';
        const content = role === 'assistant' ? replyText(el).trim() || text : text;
        messages.push({
          role,
          content,
          index: idx,
          length: content.length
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
    if (PLATFORM === 'gemini') {
      const gemini = extractGeminiMessages();
      if (gemini.length > 0) return gemini;
      // Page layout changed? Fall through to the copy-button extractor.
    }
    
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

  // Known platforms: where the conversation ID sits in the URL path.
  // Each ID must be at least 8 characters, so a path segment like the "s"
  // in DeepSeek's /a/chat/s/<id> can never be taken for an ID.
  const ID_PATTERNS = {
    claude:   [/^\/chat\/([0-9a-z-]{8,})/i],
    chatgpt:  [/\/c\/([0-9a-z-]{8,})/i],                       // /c/<id>, /g/<gpt>/c/<id>
    deepseek: [/\/chat\/s\/([0-9a-z-]{8,})/i],                  // /a/chat/s/<id>, /chat/s/<id>
    gemini:   [/^(?:\/u\/\d+)?\/(?:app|gem\/[^/]+)\/([0-9a-z_-]{8,})/i], // /app/<id>, /u/1/app/<id>, /gem/<gem>/<id>
    grok:     [/\/(?:c|chat)\/([0-9a-z-]{8,})/i]
  };

  // Custom domains: common chat URL shapes (Open WebUI, LibreChat, ...).
  const GENERIC_ID_PATTERNS = [
    /\/(?:c|chat|chats|conversation|conversations|thread|threads)\/([0-9a-z_-]{8,})/i
  ];

  /**
   * Derive a stable conversation ID from a URL.
   * Returns null when the URL holds no conversation ID (for example a
   * new chat that has not been given one yet). Callers must not save
   * such a page under a shared key, or chats overwrite each other.
   */
  function conversationIdFromUrl(url, platform) {
    let path;
    try {
      path = new URL(url).pathname;
    } catch (e) {
      return null;
    }
    const known = ID_PATTERNS[platform];
    for (const p of (known || GENERIC_ID_PATTERNS)) {
      const match = path.match(p);
      if (match) return match[1];
    }
    if (known) return null;
    // Unknown site with no recognisable ID: fall back to the path itself,
    // so each page still gets its own key. The bare root is skipped.
    const trimmed = path.replace(/\/+$/, '');
    if (!trimmed) return null;
    return 'path' + trimmed.replace(/[^0-9a-zA-Z_-]+/g, '_');
  }

  function extractConversationId() {
    return conversationIdFromUrl(window.location.href, PLATFORM);
  }

  /**
   * One-time repair of captures saved by v1.0.0 under broken keys:
   * every DeepSeek chat was saved as "capture_s_deepseek" and every
   * Gemini chat (and any chat without an ID) as "capture_unknown_<platform>".
   * Each such key holds only the last chat written to it; the stored URL
   * tells us its real ID, so move it to its proper key.
   */
  async function migrateLegacyKeys() {
    const legacyKeys = [`capture_unknown_${PLATFORM}`];
    if (PLATFORM === 'deepseek') legacyKeys.push('capture_s_deepseek');
    try {
      const stored = await chrome.storage.local.get(legacyKeys);
      for (const oldKey of Object.keys(stored)) {
        const data = stored[oldKey];
        const id = data && data.url ? conversationIdFromUrl(data.url, PLATFORM) : null;
        if (!id) continue; // cannot tell which chat it was; leave it as is
        const newKey = `capture_${id}_${PLATFORM}`;
        const existing = (await chrome.storage.local.get(newKey))[newKey];
        if (!existing || (existing.timestamp || 0) < (data.timestamp || 0)) {
          await chrome.storage.local.set({ [newKey]: { ...data, conversationId: id } });
        }
        await chrome.storage.local.remove(oldKey);
        log(`Moved ${oldKey} to ${newKey}`);
      }
    } catch (e) {
      console.error('[orgmem Capture] Legacy key migration failed:', e);
    }
  }

  // === CHATGPT: TURNS OFF SCREEN ===
  // ChatGPT keeps only the turns near the scroll position on the page.
  // Each message it gives us carries its turn's key, so captures made at
  // different scroll positions can be merged into one whole chat.

  function groupByTurn(messages) {
    const turns = [];
    for (const m of messages || []) {
      const last = turns[turns.length - 1];
      if (last && last.key === m.turnKey) last.messages.push(m);
      else turns.push({ key: m.turnKey, messages: [m] });
    }
    return turns;
  }

  const allKeyed = (messages) =>
    Array.isArray(messages) && messages.length > 0 && messages.every((m) => m.turnKey);

  /**
   * Merge the turns on screen (`current`) into the saved ones. A turn
   * already saved is updated in place (a reply may have grown); a new turn
   * goes right after the turn before it on screen, or before the next one.
   */
  function mergeTurns(saved, current) {
    const result = groupByTurn(saved);
    const cur = groupByTurn(current);
    cur.forEach((turn, i) => {
      const at = result.findIndex((t) => t.key === turn.key);
      if (at !== -1) { result[at] = turn; return; }
      let insertAt = result.length;
      if (i > 0) {
        insertAt = result.findIndex((t) => t.key === cur[i - 1].key) + 1;
      } else {
        const next = cur.slice(1).map((t) => result.findIndex((r) => r.key === t.key)).find((j) => j !== -1);
        if (next !== undefined) insertAt = next;
      }
      result.splice(insertAt, 0, turn);
    });
    return result.flatMap((t) => t.messages).map((m, index) => ({ ...m, index }));
  }

  /**
   * True when a full sweep found only turns already saved, and fewer of
   * them: some turns did not render in time. Merge instead of replacing.
   * A sweep with any new turn (an edited chat) replaces the capture.
   */
  function sweepMissedTurns(swept, saved) {
    const savedKeys = new Set(saved.map((m) => m.turnKey));
    const sweptTurns = groupByTurn(swept);
    return sweptTurns.length < groupByTurn(saved).length &&
      sweptTurns.every((t) => savedKeys.has(t.key));
  }

  let sweeping = false;
  const sweptIds = new Set();

  function findChatGPTScroller() {
    const turn = document.querySelector?.('[data-turn-key]');
    for (let el = turn?.parentElement; el; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 50 &&
          /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el;
    }
    return null;
  }

  /**
   * Scroll the chat from top to bottom, collecting every turn as it
   * renders, then put the view back. Stops at once if the user scrolls,
   * types or clicks. Returns null when the chat fits on screen.
   */
  async function sweepChatGPT() {
    const scroller = findChatGPTScroller();
    if (!scroller) return null;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const wasAtBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 50;
    const startTop = scroller.scrollTop;
    let userTookOver = false;
    const stop = () => { userTookOver = true; };
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    events.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }));
    let collected = [];
    sweeping = true;
    try {
      let y = 0;
      for (let step = 0; step < 1000 && !userTookOver && isCurrent(); step++) {
        scroller.scrollTop = y;
        // Wait until the turns at this position have rendered.
        let snap = [];
        for (let wait = 0; wait < 6; wait++) {
          await sleep(wait === 0 ? 300 : 150);
          const next = extractChatGPTMessages();
          const settled = next.length === snap.length && next.length > 0;
          snap = next;
          if (settled) break;
        }
        if (allKeyed(snap)) collected = mergeTurns(collected, snap);
        const end = scroller.scrollHeight - scroller.clientHeight;
        if (y >= end) break;
        y = Math.min(end, y + Math.max(200, Math.floor(scroller.clientHeight * 0.8)));
      }
    } finally {
      events.forEach((e) => window.removeEventListener(e, stop, { capture: true }));
      if (!userTookOver) scroller.scrollTop = wasAtBottom ? scroller.scrollHeight : startTop;
      sweeping = false;
    }
    log(`Sweep: ${groupByTurn(collected).length} turns${userTookOver ? ' (stopped by user)' : ''}`);
    return { messages: collected, complete: !userTookOver };
  }

  async function captureAndStore() {
    if (!isCurrent() || sweeping) return;
    
    // Global pause check
    try {
      const r = await chrome.storage.local.get(['captureEnabled', 'storageLimitMB', 'limitBehavior', 'limitReached']);
      if (r.captureEnabled === false) return;
      
      // Storage limit check
      const limitMB = r.storageLimitMB !== undefined ? r.storageLimitMB : 10;
      const behavior = r.limitBehavior || 'pause';
      
      if (limitMB > 0) {
        const usedBytes = await storageBytesInUse();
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
      if (chrome.runtime?.id) console.error('[orgmem Capture] Storage check failed:', e);
      return;
    }
    
    const info = getConversationInfo();
    if (!info.conversationId) return; // no ID yet (new or temporary chat): saving would overwrite another chat
    let messages = extractMessages();
    if (messages.length === 0) return;

    // ChatGPT: once per chat, sweep through it to collect the turns that
    // are off screen. Wait while the tab is hidden: it renders nothing then.
    let fullSweep = false;
    if (PLATFORM === 'chatgpt' && allKeyed(messages) &&
        !sweptIds.has(info.conversationId) && !document.hidden) {
      sweptIds.add(info.conversationId);
      const sweep = await sweepChatGPT();
      if (!isCurrent() || extractConversationId() !== info.conversationId) return; // user moved to another chat
      if (!sweep) {
        fullSweep = true; // the chat fits on screen: what is shown is all of it
      } else if (allKeyed(sweep.messages)) {
        messages = sweep.messages;
        fullSweep = sweep.complete;
      }
    }

    const signature = `${info.conversationId}-${messages.length}-${messages.map(m => m.length).join(',')}-${messages.map(m => m.turnKey || '').join(',')}`;
    if (signature === lastSignature) return;
    lastSignature = signature;
    
    log(`Capture: ${messages.length} messages on screen or swept`);
    
    const key = `capture_${info.conversationId}_${info.platform}`;
    let existing;
    try {
      existing = (await chrome.storage.local.get(key))[key];
    } catch (e) {
      return; // extension context gone
    }
    
    // A chat page often renders only part of a long conversation at first
    // (or unloads old turns while scrolling). Don't let such a partial view
    // replace a fuller capture of the same chat.
    if (allKeyed(messages) && existing && allKeyed(existing.messages)) {
      // ChatGPT: keep the turns that are saved but off screen now. Only a
      // full sweep that found new turns (an edited chat) replaces them.
      if (!fullSweep || sweepMissedTurns(messages, existing.messages)) {
        messages = mergeTurns(existing.messages, messages);
      }
    } else if (existing && isPartialView(messages, existing.messages)) {
      log(`Skip: ${messages.length} messages on screen, ${existing.messages.length} already saved`);
      return;
    }

    const now = new Date().toISOString();
    const data = {
      ...info,
      messageCount: messages.length,
      userMessages: messages.filter(m => m.role === 'user').length,
      assistantMessages: messages.filter(m => m.role === 'assistant').length,
      messages: messages,
      contentFormat: 'markdown',
      firstSeenAt: (existing && (existing.firstSeenAt || existing.capturedAt)) || now,
      capturedAt: now
    };
    
    try {
      await chrome.storage.local.set({ [key]: data });
    } catch (e) {
      if (!chrome.runtime?.id) return; // extension was reloaded; this page's script is orphaned
      await reportSaveError(e);
      return;
    }
    
    if (saveErrorShown) {
      saveErrorShown = false;
      chrome.storage.local.remove('lastSaveError').catch(() => {});
    }
    chrome.runtime.sendMessage({ type: 'CAPTURE_UPDATE', count: messages.length }).catch(() => {});
  }

  /**
   * True when `current` shows fewer messages than `saved` and every message
   * it does show matches the saved one at the same place from the start or
   * from the end. That is a partly loaded page, not an edited chat.
   */
  function isPartialView(current, saved) {
    if (!Array.isArray(saved) || current.length >= saved.length) return false;
    // Compare the words only, so a reply saved as plain text by an older
    // version still matches the same reply now read as Markdown.
    const words = (s) => (s || '').replace(/\]\([^)]*\)/g, ']').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
    const same = (a, b) => a.role === b.role && (a.content === b.content || words(a.content) === words(b.content));
    const fromStart = current.every((m, i) => same(m, saved[i]));
    const offset = saved.length - current.length;
    const fromEnd = current.every((m, i) => same(m, saved[offset + i]));
    return fromStart || fromEnd;
  }

  /**
   * A save failed (most often: storage quota exceeded). Record it so the
   * popup can say so, and mark the toolbar badge, instead of failing silently.
   */
  async function reportSaveError(e) {
    const message = (e && e.message) || String(e);
    console.error('[orgmem Capture] Save failed:', message);
    saveErrorShown = true;
    try {
      await chrome.storage.local.set({
        lastSaveError: { message, platform: PLATFORM, url: window.location.href, at: new Date().toISOString() }
      });
    } catch (_) {
      // Storage may be full; the badge below still shows that something is wrong.
    }
    chrome.runtime.sendMessage({ type: 'SAVE_ERROR' }).catch(() => {});
  }

  // Bytes used by this extension's storage. Firefox before 144 (such as
  // ESR 140) has no storage.local.getBytesInUse; without this fallback the
  // limit check would throw on every save and nothing would be saved.
  async function storageBytesInUse() {
    const local = chrome.storage.local;
    if (typeof local.getBytesInUse === 'function') {
      try {
        return await local.getBytesInUse(null);
      } catch (e) {
        // Fall through to measuring it ourselves.
      }
    }
    const all = await local.get(null);
    return new Blob([JSON.stringify(all)]).size;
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

  migrateLegacyKeys();

  // Initial capture with retry
  let initialTries = 0;
  const initialInterval = setInterval(() => {
    initialTries++;
    captureAndStore();
    if (initialTries >= 10) clearInterval(initialInterval);
  }, 2000);

  // Live observation
  const observer = new MutationObserver(() => {
    if (!isCurrent()) {
      observer.disconnect();
      return;
    }
    clearTimeout(window.orgmemCaptureDebounce);
    window.orgmemCaptureDebounce = setTimeout(captureAndStore, 1500);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  window.orgmemCaptureDebug = {
    capture: captureAndStore,
    extract: extractMessages,
    info: getConversationInfo,
    idFromUrl: conversationIdFromUrl,
    mergeTurns,
    toMarkdown: htmlToMarkdown
  };

  // A ChatGPT chat opened in a background tab is swept once it is shown.
  document.addEventListener?.('visibilitychange', () => {
    if (!document.hidden && isCurrent()) captureAndStore();
  });

  log(`active on ${PLATFORM}`);
})();
