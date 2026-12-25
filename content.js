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
    if (host === 'www.openevidence.com') return 'openevidence';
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
  // bold, italic, links and math survive. Prefer plain prompt text unless
  // Claude rendered a code block or numbered list as structured HTML.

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
    if (typeof el.checkVisibility === 'function' && el.isConnected && !el.checkVisibility()) {
      // A display:contents wrapper has no box even when all its tokens render.
      // Continue the normal per-child checks. Never fall back to raw textContent.
      if (PLATFORM !== 'claude' || typeof getComputedStyle !== 'function' ||
          getComputedStyle(el).display !== 'contents') return true;
    }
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

  function htmlToMarkdown(root, state) {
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
      if (state && !text.trim()) state.unreadableCode = true;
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
      if (attr(el, 'data-code-block') !== null) {
        const source = el.querySelector('[data-code-block-source]');
        if (source) return [codeBlock(source, '')];
      }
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
  function replyText(el, state) {
    if (!el) return '';
    if (!el.childNodes) return el.innerText || '';
    try {
      return htmlToMarkdown(el, state) || el.innerText || '';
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
  
  // A new ChatGPT page keeps its local target even after the address bar
  // acquires the permanent ID. Bind it once, only on the transition from a
  // blank chat and only inside a single active page. Never rebind it.
  const localOwners = new Map();
  let lastRoute, claudeEnd;
  let createdHere = false;
  function noteRoute() {
    const id = extractConversationId();
    if (id !== lastRoute) {
      createdHere = !lastRoute && !!id;
      lastRoute = id;
      claudeEnd = null;
      lastSignature = '';
    }
  }

  // A background thread can remain mounted after a single-page navigation.
  // Check the leaf's layout box only. A visible ancestor may use display:contents.
  function activeMessage(el) {
    if (el.closest?.('[hidden], [inert], [aria-hidden="true"], [data-transcript-hidden="true"]')) return false;
    if (el.checkVisibility && !el.checkVisibility({visibilityProperty: true})) return false;
    const selector = PLATFORM === 'chatgpt' ? '[data-chatgpt-conversation-selection-target]' : '[data-conv-id]';
    const root = el.closest?.(selector);
    const page = el.closest?.('[data-app-shell-active-page]');
    if (page && attr(page, 'data-app-shell-active-page') !== 'true') return false;
    if (!root) return !document.querySelector?.(selector);
    const owner = attr(root, selector.slice(1, -1));
    const id = extractConversationId();
    if (!id || !owner) return false;
    if (owner === id) return true;
    if (PLATFORM !== 'chatgpt' || !owner.startsWith('local-chatgpt:') || !page) return false;
    if (page.querySelectorAll(selector).length !== 1 ||
        document.querySelectorAll('[data-app-shell-active-page="true"]').length !== 1) return false;
    if (createdHere && !localOwners.has(owner)) {
      localOwners.set(owner, id);
      createdHere = false;
    }
    return localOwners.get(owner) === id;
  }

  const USER = '[data-testid="user-message"]';
  const REPLY = '[data-testid="assistant-message"]';
  const CLAUDE_BLOCKS = USER + ', ' + REPLY + ', .font-claude-response, .standard-markdown';
  function claudeNodes() {
    const nodes = Array.from(document.querySelectorAll(CLAUDE_BLOCKS)).filter(activeMessage);
    const rows = nodes.filter(el => el.matches(USER + ', ' + REPLY));
    if (rows.some(el => el.matches(REPLY))) return rows;
    return nodes.filter(el => !el.parentElement?.closest(CLAUDE_BLOCKS));
  }

  function extractClaudeMessages(nodes = claudeNodes(), state = {}) {
    const messages = [];
    for (const el of nodes) {
      const user = el.matches(USER);
      const words = Array.from(el.querySelectorAll('[data-reply-words]')).filter(activeMessage);
      // innerText loses list counters, code fences and language labels.
      const plain = user && !el.querySelector?.('pre, ol, [data-code-block]');
      const content = (plain ? el.innerText : !user && words.length
        ? words.map(node => replyText(node, state)).join('\n\n') : replyText(el, state))?.trim();
      if (!content) continue;
      messages.push({ role: user ? 'user' : 'assistant', content, index: messages.length, length: content.length });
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
      .filter(activeMessage)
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
      .filter(activeMessage)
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
      if (!activeMessage(el)) return;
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
  




  // OpenEvidence routes are single saved conversations. Require a settled,
  // ordered render; never infer a prompt from the clipboard toolbar or title.
  // A saved follow-up can receive a new /ask/ ID while older turn elements
  // stay mounted. Require a new, completed turn and verify the retained
  // history. A URL change alone is never evidence that the rows belong to it.
  let lastEvidence;
  function evidenceContinuation(previous, messages) {
    if (!previous || !paired(previous) || !paired(messages) ||
        messages.length !== previous.length + 2) return false;
    return previous.every((before,i) => {
      const after = messages[i];
      if (before.role !== after.role) return false;
      if (before.content === after.content) return true;
      if (i !== previous.length-1) return false;
      // A final paragraph may appear when the answer becomes a prior turn.
      // Keep the earlier URL's snapshot exactly as delivered.
      const sep = '\n\n### References\n\n';
      const [a,refsA] = before.content.split(sep);
      const [b,refsB] = after.content.split(sep);
      return !!a && b.startsWith(a) && refsA === refsB;
    });
  }
  const evidenceOwners = new WeakMap();
  const evidenceEdits = new WeakSet();
  if (PLATFORM === 'openevidence') {
    document.addEventListener?.('input', event => {
      // Edits to a saved question are drafts until a new turn mounts.
      if (event.target.matches?.('[data-conversation-turn] textarea[data-testid="ask-input"]')) {
        evidenceEdits.add(event.target);
      }
    }, true);
  }

  function openEvidenceView() {
    const id = extractConversationId();
    const empty = {messages:[]};
    if (!id) return empty;
    const visible = el => !el.closest('nav, aside, [hidden], [inert], [aria-hidden="true"], [contenteditable="true"], [role="dialog"]') &&
      (!el.checkVisibility || el.checkVisibility({visibilityProperty:true}));
    const messages = [];
    function add(role, content) {
      messages.push({role, content, index:messages.length, length:content.length});
    }
    const turns = Array.from(document.querySelectorAll('[data-conversation-turn]')).filter(visible);
    let retained = false;
    for (const [i,turn] of turns.entries()) {
      const owner = evidenceOwners.get(turn);
      if (owner && owner !== id) {
        if (owner !== lastEvidence?.id || i === turns.length-1) return empty;
        retained = true;
      }
      if (attr(turn,'data-index') !== String(i) || attr(turn,'data-conversation-turn') !== String(i)) return empty;
      const questions = Array.from(turn.querySelectorAll('[data-testid="ask--query-bar"] textarea[data-testid="ask-input"]')).filter(visible);
      if (questions.length !== 1) return empty;
      const question = questions[0].value.trim();
      if (!question || evidenceEdits.has(questions[0]) ||
          question !== questions[0].defaultValue.trim()) return empty;
      add('user',question);
      const roots = Array.from(turn.querySelectorAll('[data-answer-rendered]')).filter(visible);
      const root = roots[0];
      const bodies = root && Array.from(root.querySelectorAll('article [data-article-body]')).filter(visible);
      const ready = roots.length === 1 && attr(root,'data-answer-rendered') === 'true' &&
        bodies.length === 1 && root.querySelector('[data-answer-end]') && root.querySelector('[data-answer-actions] button') &&
        !root.querySelector('[aria-busy="true"], [data-is-streaming="true"]');
      const answer = ready && evidenceMarkdown(bodies[0], root);
      if (!answer) {
        if (i !== turns.length - 1) return empty;
        break;
      }
      add('assistant',answer);
    }
    if (retained && !evidenceContinuation(lastEvidence?.messages, messages)) return empty;
    for (const turn of turns) evidenceOwners.set(turn,id);
    if (paired(messages)) lastEvidence = {id,messages};
    return {messages, complete:paired(messages)};
  }

  // Work on copies. Citation chips can show a publisher logo, a number
  // or a title depending on viewport. Their number attributes are stable.
  function evidenceMarkdown(body, root) {
    const copy = body.cloneNode(true);
    const cited = new Set();
    for (const n of copy.querySelectorAll('[data-article-image-exclude], [data-slot="card"], [data-answer-actions], [hidden], [aria-hidden="true"], [inert], script, style, textarea, input')) n.remove();
    for (const chip of copy.querySelectorAll('[data-citation-numbers]')) {
      const raw = (attr(chip,'data-citation-numbers') || '').trim();
      if (!/^\[\s*\d+(?:\s*[-–,]\s*\d+)*\s*\](?:\s*\[\d+(?:[-–,]\d+)*\])*$/.test(raw)) return '';
      const numbers = raw.match(/\d+/g);
      numbers.forEach(s => cited.add(Number(s)));
      chip.replaceWith(raw);
    }
    function markdown(node) {
      for (const link of node.querySelectorAll('a[href]')) {
        try {
          const href = new URL(attr(link,'href'), window.location.href);
          if (href.protocol !== 'https:' || href.username || href.password || href.pathname.startsWith('/ask/')) {
            link.removeAttribute('href');
          } else link.setAttribute('href',href.origin+href.pathname);
        } catch { link.removeAttribute('href'); }
      }
      return htmlToMarkdown(node).trim();
    }
    const answer = markdown(copy);
    if (!answer) return '';
    const refs = [];
    for (const row of root.querySelectorAll('.brandable--references .brandable--reference-row')) {
      const number = row.firstElementChild?.textContent.trim().match(/^\[?(\d+)[.\]]?$/);
      const title = row.querySelector('.brandable--reference-title');
      if (!number || Number(number[1]) !== refs.length+1 || !title) return '';
      const label = markdown(title.cloneNode(true));
      if (!label) return '';
      const details = ['publication-info','authors'].map(name =>
        row.querySelector('.brandable--reference-'+name)?.textContent.trim()).filter(Boolean);
      refs.push(number[1]+'. '+[label,...details].join(' '));
    }
    // Missing reference rows can mean a collapsed or still loading list.
    // Wait for the matching bibliography rather than exporting a broken citation.
    if ([...cited].some(n => n < 1 || n > refs.length)) return '';
    return refs.length ? answer+'\n\n### References\n\n'+refs.join('\n') : answer;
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
    if (PLATFORM === 'openevidence') return openEvidenceView().messages;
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
  // Never parse the temporary /c/local-chatgpt:UUID as a shared ID.
  const ID_PATTERNS = {
    claude:   [/^\/chat\/([0-9a-z-]{8,})/i],
    chatgpt:  [/\/c\/(?!local-chatgpt(?:\/|$))([0-9a-z-]{8,})(?:\/|$)/i],                       // /c/<id>, /g/<gpt>/c/<id>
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
      const parsed = new URL(url);
      path = parsed.pathname;
      if (platform === 'openevidence') {
        if (parsed.origin !== 'https://www.openevidence.com' || parsed.username || parsed.password) return null;
        return /^\/ask\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/.exec(path)?.[1] || null;
      }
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

  // A common key fixes the offset of two contiguous windows. Every position
  // they share must agree. Never infer chronology from observation time.
  function mergeTurns(saved, current) {
    const left = groupByTurn(saved);
    const right = groupByTurn(current);
    const index = new Map(left.map((t, i) => [t.key, i]));
    if (index.size !== left.length || new Set(right.map(t => t.key)).size !== right.length) return null;
    const anchor = right.findIndex(t => index.has(t.key));
    if (anchor < 0 && left.length) return null;
    const offset = anchor < 0 ? 0 : index.get(right[anchor].key) - anchor;
    const result = [];
    for (let i = Math.min(0, offset); i < Math.max(left.length, right.length + offset); i++) {
      const before = left[i], after = right[i - offset];
      if (before && after && before.key !== after.key) return null;
      // A reply may temporarily vanish while the site mounts a turn.
      const chosen = after && (!before || after.messages.length >= before.messages.length) ? after : before;
      result.push(...chosen.messages);
    }
    if (new Set(result.map(m => m.turnKey)).size !== groupByTurn(result).length) return null;
    return result.map((m, index) => ({ ...m, index }));
  }

  function joinWindows(existing, current) {
    const windows = [existing.messages, ...(existing.fragments || [])];
    let joined = current;
    // One intermediate view can connect several previously disjoint runs.
    for (let i = 0; i < windows.length;) {
      const merged = mergeTurns(windows[i], joined);
      if (merged) {
        joined = merged;
        windows.splice(i, 1);
        i = 0;
      } else {
        const keys = new Set(joined.map(m => m.turnKey));
        if (windows[i].some(m => keys.has(m.turnKey))) return null;
        i++;
      }
    }
    windows.push(joined);
    windows.sort((a,b) => b.length - a.length);
    return { messages: windows[0], fragments: windows.slice(1) };
  }

  function containsRun(messages, run) {
    return messages.some((m,i) => i + run.length <= messages.length &&
      run.every((item,j) => messages[i+j].role === item.role && messages[i+j].content === item.content));
  }

  // Claude advertises a full page of 32 even when the beginning is missing.
  // A timer, or all those rows being mounted, is not evidence of a beginning.
  const pageBoundary = n => n > 0 && n % 32 === 0;
  function trustedStart(record) {
    if (!record || record.claudeRows?.uncertain) return false;
    if (pageBoundary(record.messages.length)) return record.claudeRows?.startProof === true;
    return record.claudeRows?.verified === true || record.coverage === 'complete';
  }

  function matchesStart(record, messages) {
    if (!trustedStart(record) || record.messages.length < 2 ||
        record.messages.length > messages.length) return false;
    return record.messages.every((m,i) => m.role === messages[i].role && m.content === messages[i].content) &&
      !containsRun(messages.slice(1),record.messages);
  }

  // Claude recycles transcript rows. Use positions only within the same
  // conversation and require matching text and roles in the overlap.
  // A turn can start off screen, leaving its answer as the first visible row.
  function joinClaudeRows(existing, sample) {
    let { start, total } = sample;

    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(total) ||
        sample.messages.some((m,i) => m.role !== ((start + i) % 2 ? 'user' : 'assistant'))) return null;

    // On reopen, the site may number just the last page from 1. Only
    // translate those numbers when a unique, exact overlap connects it to
    // the stored prefix. Repeated or edited text is not an anchor.
    const anchored = trustedStart(existing);
    const previous = existing?.messages;
    if (anchored && !sample.complete && start <= previous.length) {
      const agrees = offset => sample.messages.every((m,i) => {
        const old = previous[start - 1 + i + offset];
        return !old || (m.role === old.role && m.content === old.content);
      });
      if (total < previous.length || !agrees(0)) {
        const offsets = [];
        for (let shift = 2; shift <= previous.length - start - 1; shift += 2) {
          if (total + shift >= previous.length && agrees(shift)) offsets.push(shift);
        }
        // An unusually tall response can leave just the last saved
        // answer on screen when the next prompt arrives. Only this
        // document can attest to the previous local end position.
        const last = previous.at(-1);
        if (!offsets.length && existing.coverage === 'complete' &&
            claudeEnd?.saved === existing.capturedAt && claudeEnd?.total === start &&
            start < previous.length && total > start && total <= start + 2 &&
            sample.messages.length >= 2 && last.role === 'assistant' &&
            agrees(previous.length - start) &&
            previous.filter(m => m.role === last.role && m.content === last.content).length === 1) {
          offsets.push(previous.length - start);
        }
        if (offsets.length === 1 && sample.messages.length >= 2) {
          start += offsets[0];
          total += offsets[0];
        } else if (total < previous.length &&
                   (start + sample.messages.length - 1 === total ||
                    (start + sample.messages.length === total && sample.messages.at(-1).role === 'user')) &&
                   !containsRun(previous, sample.messages)) {
          // A newly opened page can end beyond our last save without a
          // common row. Never give these local indices absolute positions.
          const tails = (existing.unplaced || []).filter(run => !containsRun(sample.messages,run));
          if (!tails.some(run => containsRun(run, sample.messages))) tails.push(sample.messages);
          return {messages:previous, fragments:existing.fragments || [], unplaced:tails,
            coverage:'partial', claudeRows:existing.claudeRows ||
              {starts:[1], total:previous.length, verified:true}};
        }
      }
    }
    if (sample.complete && previous?.length > sample.messages.length) return null;
    let incoming = { start, messages: sample.messages };
    const runs = [];
    if (existing && !sample.complete) {
      const starts = existing.claudeRows?.starts || (existing.coverage === 'complete' ? [1] : []);
      if (!starts.length) {
        // A pre-upgrade partial has no trustworthy position. Keep it for
        // review unless this observation contains it at the same boundary.
        if (!isPartialView(existing.messages, sample.messages) &&
            JSON.stringify(existing.messages) !== JSON.stringify(sample.messages)) {
          return {messages:existing.messages, fragments:[sample.messages], coverage:'conflict'};
        }
      }
      for (const [i, position] of starts.entries()) {
        const saved = i ? existing.fragments[i-1] : existing.messages;
        const lo = Math.max(position, incoming.start);
        const hi = Math.min(position + saved.length, incoming.start + incoming.messages.length);
        if (position + saved.length - 1 > total) return null; // transient shrink
        if (hi <= lo) {
          runs.push({start:position, messages:saved});
          continue;
        }
        for (let j = lo; j < hi; j++) {
          const a = saved[j-position], b = incoming.messages[j-incoming.start];
          if (a.role !== b.role || a.content !== b.content) {
            return {messages:existing.messages, fragments:[...(existing.fragments || []), sample.messages], coverage:'conflict'};
          }
        }
        const first = Math.min(position, incoming.start);
        const combined = position < incoming.start
          ? saved.slice(0, incoming.start-position).concat(incoming.messages)
          : incoming.messages.slice();
        if (position + saved.length > first + combined.length) {
          combined.push(...saved.slice(first + combined.length - position));
        }
        incoming = { start:first, messages:combined };
      }
    }
    // A standalone answer cannot be imported. Keep its question if the
    // overlap above established it, otherwise start at the next prompt.
    if (incoming.start % 2 === 0) {
      incoming.start++;
      incoming.messages = incoming.messages.slice(1);
    }
    if (!incoming.messages.length) return null;
    incoming.messages = incoming.messages.map((m,index) => ({...m,index}));
    runs.push(incoming);
    runs.sort((a,b) => a.start - b.start);
    const messages = runs[0].messages;
    const uncertain = !anchored && (pageBoundary(total) || !!existing?.claudeRows?.uncertain ||
      pageBoundary(existing?.claudeRows?.total));
    const verified = runs[0].start === 1 && (anchored || (!uncertain && !sample.scroller));
    // A new observation of the old prefix cannot dismiss a newer tail.
    const unplaced = (existing?.unplaced || []).filter(run => !containsRun(messages,run));
    const complete = !unplaced.length && verified && runs.length === 1 && messages.length === total && paired(messages);
    return { messages, unplaced, fragments:runs.slice(1).map(run => run.messages),
      coverage:complete ? 'complete' : 'partial',
      claudeRows:{starts:runs.map(run=>run.start),total,verified,
        ...(verified && pageBoundary(messages.length) ? {startProof:true} : {}),
        ...(uncertain ? {uncertain:true} : {})} };
  }

  const paired = messages => messages.length > 0 && messages.length % 2 === 0 &&
    messages.every((m,i) => m.role === (i % 2 ? 'assistant' : 'user') &&
      (!i || i % 2 === 0 || m.turnKey === messages[i - 1].turnKey));

  function findScroller(el) {
    for (let p = el?.parentElement; p; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
    }
    return null;
  }

  // Position metadata is evidence of order within this render, not a
  // persistent message ID. Never export a row number as a turn key.
  function view(early = false) {
    if (PLATFORM === 'openevidence') return openEvidenceView();
    if (PLATFORM === 'claude') {
      const nodes = claudeNodes();
      // Claude inserts an empty assistant row before the first token.
      // For the fast path read only through the submitted user row.
      const last = nodes.at(-1);
      const streaming = nodes.some(n => attr(n,'data-is-streaming') === 'true') ||
        !!last?.closest?.('[data-is-streaming="true"]');
      if (last?.matches(REPLY) && (streaming || !last.innerText?.trim())) nodes.pop();
      else if (early && last?.matches(REPLY)) return {messages:[]};
      const state = {};
      const messages = extractClaudeMessages(nodes, state);
      // An empty code shell may still be mounting. Keep the previous save
      // intact. A running manual sweep will resample this scroll position.
      if (state.unreadableCode) return {messages:[]};
      const rows = nodes.map(n => n.closest('[aria-posinset]'));
      const total = Number(rows[0]?.getAttribute('aria-setsize'));
      const start = Number(rows[0]?.getAttribute('aria-posinset'));
      const ordered = total > 0 && start > 0 && nodes.length === messages.length &&
        rows.every((r,i) => Number(r?.getAttribute('aria-posinset')) === start+i &&
          Number(r?.getAttribute('aria-setsize')) === total && start+i <= total);
      const positions = rows.map(r => Number(r?.getAttribute('aria-posinset')));
      const indexed = nodes.length === messages.length && Number.isSafeInteger(total) && total > 0 &&
        positions.every((slot,i) => Number.isSafeInteger(slot) && slot > (positions[i-1] || 0) &&
          slot <= total && Number(rows[i]?.getAttribute('aria-setsize')) === total &&
          messages[i].role === (slot % 2 ? 'user' : 'assistant'));
      // aria-setsize can be the size of a page, even if all its rows mount.
      const scroller = findScroller(nodes[0]);
      const complete = !scroller && ordered && !streaming && start === 1 && total === messages.length && paired(messages);
      return { messages, complete, start, total, ordered, indexed, positions, streaming, scroller, node: nodes[0] };
    }
    const messages = extractMessages();
    if (PLATFORM !== 'chatgpt') return { messages };
    const node = Array.from(document.querySelectorAll('[data-user-message-bubble]')).find(activeMessage);
    const root = node?.closest?.('[data-chatgpt-conversation-selection-target]');
    const scroller = findScroller(node);
    const streaming = !!root?.querySelector?.('[data-is-streaming="true"], [aria-busy="true"]') ||
      !!document.querySelector?.('[data-testid="stop-button"]');
    const complete = !!root && !scroller && !streaming && allKeyed(messages) && paired(messages) &&
      !root.querySelector('[data-virtualized-turns-below="true"], [data-virtualized-turns-above="true"]');
    return { messages, complete, node, root, scroller, streaming };
  }

  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Manual only. Start at the newest end. Prepending older turns can move
  // scrollTop away from zero, so wait at the boundary and sample again.
  async function fullView(id, initial, confirmed) {
    const scroller = initial.scroller || findScroller(initial.node);
    if (initial.complete || !scroller) return initial.complete ? initial : null;
    const reverse = getComputedStyle(scroller).flexDirection === 'column-reverse';
    const extent = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const bottom = () => reverse ? 0 : extent();
    const top = () => reverse ? -extent() : 0;
    const original = scroller.scrollTop;
    const distanceFromEnd = bottom() - original;
    let stopped = false;
    const stop = () => { stopped = true; };
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown', 'pagehide', 'visibilitychange'];
    const valid = () => !stopped && isCurrent() && !document.hidden && scroller.isConnected &&
      id === extractConversationId();
    events.forEach(e => window.addEventListener(e, stop, { capture: true, passive: true }));
    let rows = new Map();
    let messages = [], total, bottomReached = false, prepended = false;
    try {
      scroller.scrollTop = bottom();
      for (let step = 0; step < 1000 && valid(); step++) {
        let previous, same = 0, snapshot;
        const claude = PLATFORM === 'claude';
        // Four matching observations per step. Use the slower cadence at
        // the top, where an older page may arrive well after scrolling stops.
        for (let waited = 0; waited < (claude ? 16000 : 10000);) {
          const ms = claude && Math.abs(scroller.scrollTop - top()) > 2 ? 50 : 200;
          await delay(ms);
          waited += ms;
          if (!valid()) return null;
          const sample = view();
          // A page prepend can recycle rows in several passes. Wait for
          // a consistent index set, including sparse windows at the top.
          if (claude && (!sample.indexed || sample.total < (total || initial.total) ||
              sample.streaming || !sample.node || !scroller.contains(sample.node))) {
            previous = undefined;
            same = 0;
            continue;
          }
          const position = Math.round(scroller.scrollTop);
          const signature = JSON.stringify([position, extent(), sample.positions, sample.total, sample.messages]);
          same = signature === previous ? same + 1 : 0;
          previous = signature;
          if (sample.streaming || !sample.node || !scroller.contains(sample.node)) continue;
          const atTop = Math.abs(position - top()) <= 2;
          const boundary = claude && pageBoundary(sample.total) && !confirmed;
          if (same >= (atTop ? (boundary ? 59 : 10) : 3)) { snapshot = sample; break; }
        }
        if (!snapshot || !valid()) return null;
        if (!bottomReached) {
          if (Math.abs(bottom() - scroller.scrollTop) > 2) { scroller.scrollTop = bottom(); continue; }
          bottomReached = true;
        }
        if (PLATFORM === 'chatgpt') {
          if (!snapshot.root || !allKeyed(snapshot.messages) || !paired(snapshot.messages)) return null;
          messages = mergeTurns(messages, snapshot.messages);
          if (!messages) return null;
        } else {
          // Virtualization can leave the first and last rows mounted
          // with a gap. Store by actual position, never array offset.
          const bySlot = new Map(snapshot.positions.map((slot,i) => [slot,snapshot.messages[i]]));
          // Older pages are prepended. Check the shifted rows against the
          // new view before trusting their new indices.
          if (total && snapshot.total > total) {
            const shift = snapshot.total - total;
            const moved = new Map();
            let common = 0;
            for (const [slot, old] of rows) {
              const next = bySlot.get(slot + shift);
              if (next) {
                if (old.role !== next.role || old.content !== next.content) return null;
                common++;
              }
              moved.set(slot + shift, old);
            }
            if (common < 2) return null;
            rows = moved;
            prepended = true;
          }
          total = snapshot.total;
          for (const [slot,m] of bySlot) {
            const old = rows.get(slot);
            if (old && (old.content !== m.content || old.role !== m.role)) return null;
            rows.set(slot, m);
          }
        }
        if (Math.abs(scroller.scrollTop - top()) <= 2) {
          if (PLATFORM === 'claude') {
            if (rows.size !== total) return null;
            messages = Array.from({length:total}, (_,index) => ({ ...rows.get(index+1), index }));
          } else if (snapshot.root.querySelector('[data-virtualized-turns-above="true"]')) return null;
          return paired(messages) ? { messages, complete: true, prepended } : null;
        }
        const next = Math.max(top(), scroller.scrollTop - Math.max(1, Math.floor(scroller.clientHeight * 0.65)));
        scroller.scrollTop = next;
      }
      return null;
    } finally {
      events.forEach(e => window.removeEventListener(e, stop, {capture:true}));
      if (valid()) scroller.scrollTop = bottom() - distanceFromEnd;
    }
  }

  let busy = false;
  async function captureAndStore(manual = false, early = false, confirmation) {
    if (!isCurrent() || busy) return;
    busy = true;
    try {
      return await saveView(manual === true, early, confirmation);
    } catch (error) {
      if (isCurrent()) await reportSaveError(error);
    } finally {
      busy = false;
    }
  }

  async function saveView(manual, early, confirmation) {
    noteRoute();
    const info = getConversationInfo();
    const id = info.conversationId;
    const evidence = PLATFORM === 'openevidence';
    if (evidence) {
      info.url = 'https://www.openevidence.com/ask/' + id;
      info.title = 'OpenEvidence';
    }
    const valid = () => isCurrent() && id === extractConversationId();
    if (!id || (manual && !['chatgpt','claude','openevidence'].includes(PLATFORM))) return;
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
    
    if (!valid()) return;
    const initial = view(early);
    if (!initial.messages.length || (manual && initial.streaming)) return;
    if (initial.streaming) {
      // Never persist provisional assistant text. The visible question
      // is durable evidence even if the tab closes before the reply.
      if (initial.messages.at(-1).role === 'assistant') initial.messages.pop();
      initial.complete = false;
    }
    if ((early || initial.streaming) && initial.messages.at(-1)?.role !== 'user') return;
    if (confirmation && (PLATFORM !== 'claude' || confirmation.id !== id)) return;
    const sample = manual ? await fullView(id, initial, confirmation) : initial;
    if (!sample || !valid()) return;
    const signature = JSON.stringify([id, sample.complete, sample.start, sample.total, sample.messages]);
    if (!manual && signature === lastSignature) return;

    const key = `capture_${id}_${PLATFORM}`;
    const scoped = evidence || PLATFORM === 'chatgpt' || PLATFORM === 'claude';
    const stored = await chrome.storage.local.get([key, 'captureEnabled']);
    if (!valid() || stored.captureEnabled === false) return;
    const existing = stored[key];
    let messages = sample.messages;
    if (evidence && existing) {
      // Never overwrite a verified answer with a draft, another branch or a shorter window.
      if (existing.messages.length > messages.length || existing.messages.some((m,i) =>
        m.role !== messages[i].role || m.content !== messages[i].content)) return;
    }
    let fragments = [];
    let coverage = sample.complete ? 'complete' : 'partial';

    let claudeRows, unplaced;
    if (manual && existing?.pendingSince && existing.messages.at(-1)?.role === 'user' &&
        !containsRun(sample.messages,[existing.messages.at(-1)])) return;
    if (manual && PLATFORM === 'claude') {
      // Read the saved state again after scrolling. Never replace a longer
      // record, a known larger row count, or an unplaced tail with a subset.
      if (messages.length < Math.max(existing?.messages.length || 0,existing?.claudeRows?.total || 0) ||
          existing?.unplaced?.some(run => !containsRun(messages,run))) {
        return {reason:'shorter', count:messages.length};
      }
      const uncertain = pageBoundary(messages.length) ||
        (!sample.prepended && (existing?.claudeRows?.uncertain || pageBoundary(initial.total)));
      const first = messages[0].content;
      if (confirmation && (confirmation.count !== messages.length || confirmation.first !== first)) {
        return {reason:'changed'};
      }
      if (!confirmation && uncertain && !matchesStart(existing,messages)) {
        return {reason:'boundary', id, count:messages.length, first};
      }
      claudeRows = {starts:[1],total:messages.length,verified:true,startProof:true};
    }
    let startVerified = false;
    if (!manual && existing?.coverage === 'conflict') return;
    if (PLATFORM === 'claude' && !manual && sample.ordered) {
      if (sample.complete && (pageBoundary(sample.total) || existing?.claudeRows?.uncertain)) {
        sample.complete = false;
      }
      const result = joinClaudeRows(existing, sample);
      if (!result) return;
      ({messages, fragments, coverage, claudeRows, unplaced} = result);
    } else if (PLATFORM === 'claude' && !manual && sample.total > 0) {
      return; // a numbered row is still loading or missing
    }
    if (scoped && messages.some((m,i) => m.role !== (i % 2 ? 'assistant' : 'user'))) return;
    if (PLATFORM === 'chatgpt' && allKeyed(messages)) {
      if (!mergeTurns([], messages) || messages.some((m,i) =>
        i % 2 && messages[i-1].turnKey !== m.turnKey)) return;
    }
    if (existing && !manual && !claudeRows && coverage !== 'conflict') {
      const previous = existing.messages;
      if (PLATFORM === 'chatgpt' && allKeyed(previous) && allKeyed(messages)) {
        // A legacy record may already contain an unrelated thread. Never
        // carry its unobserved turns into a new version of the transcript.
        if (existing.schemaVersion !== 2) {
          if (isPartialView(messages, previous) && !sample.complete) return;
          if (!sample.complete && existing.conversationId && previous.some(
            m => !messages.some(n => n.turnKey === m.turnKey))) coverage = 'conflict';
        } else {
          const result = joinWindows(existing, messages);
          if (!result || (sample.complete && result.messages.length > messages.length)) {
            coverage = 'conflict';
          } else {
            ({ messages, fragments } = result);
            // A save between prompt and reply is partial, even if we saw
            // the beginning. Retain that evidence across the pending turn.
            startVerified = !fragments.length && messages[0].turnKey === previous[0].turnKey &&
              (existing.coverage === 'complete' || existing.startVerified === true);
            if (fragments.length) coverage = 'partial';
            else if (startVerified && paired(messages)) coverage = 'complete';
          }
        }
        if (coverage === 'conflict') {
          fragments = [messages, ...(existing.fragments || [])];
          messages = previous;
        }
      } else if (isPartialView(messages,previous) ||
          (scoped && !sample.complete && previous?.length > messages.length)) return;
    }
    if (!valid()) return;
    const now = new Date().toISOString();
    const pending = scoped && coverage === 'partial' &&
      [messages,...fragments,...(unplaced || [])].some(run => run.at(-1)?.role === 'user');
    const data = {
      ...info,
      ...(pending ? {pendingSince:existing?.pendingSince || now} : {}),
      ...(unplaced?.length ? {unplaced} : {}),
      ...(scoped ? {lastCompleteAt:coverage === 'complete' ? now :
        existing?.lastCompleteAt || (existing?.coverage === 'complete' ? existing.capturedAt : null)} : {}),
      ...(scoped ? { schemaVersion: 2, coverage } : {}),
      ...(fragments.length ? { fragments } : {}),
      ...(claudeRows ? { claudeRows } : {}),
      ...(startVerified && coverage === 'partial' ? { startVerified } : {}),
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
      if (valid()) {
        lastSignature = signature;
        if (PLATFORM === 'claude' && coverage === 'complete' && sample.ordered &&
            sample.start + sample.messages.length - 1 === sample.total &&
            sample.messages.length >= 2 && containsRun(messages.slice(-sample.messages.length),sample.messages)) {
          claudeEnd = {saved:now, total:sample.total};
        }
      }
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
    return { coverage, count: messages.length };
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

  lastRoute = extractConversationId();
  migrateLegacyKeys();

  chrome.runtime.onMessage?.addListener((message, sender, respond) => {
    if (!isCurrent()) return;
    if (message.type === 'CAPTURE_STATUS') {
      const id = extractConversationId();
      if (!id) return;
      const key = `capture_${id}_${PLATFORM}`;
      chrome.storage.local.get(key).then(result => {
        const r = result[key];
        respond(id === extractConversationId() && isCurrent()
          ? {id, saved:r?.capturedAt, count:r?.messageCount, coverage:r?.coverage} : null);
      }, () => respond(null));
      return true;
    }
    if (message.type !== 'CAPTURE_FULL_CHAT') return;
    captureAndStore(true, false, message.confirmation).then(result => respond(result || null), () => respond(null));
    return true;
  });

  // Initial capture with retry
  let initialTries = 0;
  const initialInterval = setInterval(() => {
    initialTries++;
    captureAndStore();
    if (initialTries >= 10) clearInterval(initialInterval);
  }, 2000);

  // Save an outstanding prompt before the trailing debounce. Do not
  // export a draft from the composer or drive the viewport.
  let earlyTimer, checkedPrompt;
  function checkPrompt() {
    earlyTimer = null;
    if (!isCurrent() || busy) return;
    const selector = PLATFORM === 'claude' ? USER : '[data-user-message-bubble]';
    const last = Array.from(document.querySelectorAll(selector)).filter(activeMessage).at(-1);
    const text = last?.innerText?.trim();
    if (!text || (last === checkedPrompt?.node && text === checkedPrompt.text && lastRoute === checkedPrompt.id)) return;
    checkedPrompt = {node:last, text, id:lastRoute};
    captureAndStore(false,true);
    // The site may still advertise the count from before submission.
    // Retry independently of the trailing debounce during generation.
    const check = checkedPrompt;
    setTimeout(() => {
      if (isCurrent() && checkedPrompt === check && check.id === extractConversationId()) {
        captureAndStore(false,true);
      }
    }, 480);
  }

  // Live observation
  const observer = new MutationObserver(() => {
    if (!isCurrent()) {
      observer.disconnect();
      return;
    }
    noteRoute();
    if (!earlyTimer && (PLATFORM === 'claude' || PLATFORM === 'chatgpt')) {
      earlyTimer = setTimeout(checkPrompt, 150);
    }
    clearTimeout(window.orgmemCaptureDebounce);
    window.orgmemCaptureDebounce = setTimeout(captureAndStore, 1500);
  });

  observer.observe(document.body, {
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-is-streaming', 'aria-setsize', 'data-conv-id', 'data-app-shell-active-page', 'data-chatgpt-conversation-selection-target', 'data-transcript-hidden'],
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

  // A background tab may not render until shown.
  document.addEventListener?.('visibilitychange', () => {
    if (!document.hidden && isCurrent()) captureAndStore();
  });

  log(`active on ${PLATFORM}`);
})();
