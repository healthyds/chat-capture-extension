// A very small HTML parser and DOM, enough for the Markdown tests.
// It reads well-formed test markup only; it is not a browser.
'use strict';

const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'wbr', 'source']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e in ENTITIES) return ENTITIES[e];
  if (/^#x/i.test(e)) return String.fromCodePoint(parseInt(e.slice(2), 16));
  if (/^#/.test(e)) return String.fromCodePoint(parseInt(e.slice(1), 10));
  return m;
});

class Text {
  constructor(value) { this.nodeType = 3; this.nodeValue = value; this.parentElement = null; }
  get textContent() { return this.nodeValue; }
}

class Element {
  constructor(tag, attrs = {}) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.childNodes = [];
    this.parentElement = null;
  }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  get className() { return this.attrs.class || ''; }
  get dataset() {
    const d = {};
    for (const [k, v] of Object.entries(this.attrs)) {
      if (k.startsWith('data-')) d[k.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = v;
    }
    return d;
  }
  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  // Close enough for the tests: block elements start new lines.
  get innerText() {
    const block = /^(P|DIV|LI|H[1-6]|PRE|TR|UL|OL|BLOCKQUOTE|TABLE)$/;
    const walk = (n) => n.nodeType === 3 ? n.nodeValue
      : (n.tagName === 'BR' ? '\n' : n.childNodes.map(walk).join('') + (block.test(n.tagName) ? '\n' : ''));
    return walk(this).replace(/\n{2,}/g, '\n').trim();
  }
  get nextElementSibling() {
    const sibs = this.parentElement ? this.parentElement.children : [];
    return sibs[sibs.indexOf(this) + 1] || null;
  }
  matches(sel) {
    // Split on commas and spaces that are not inside [...].
    const split = (str, ch) => str.split(ch === ',' ? /,(?![^[]*\])/ : /\s+(?![^[]*\])/);
    return split(sel, ',').some((s) => matchChain(this, split(s.trim(), ' ')));
  }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (e.matches(sel)) return e; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => n.children.forEach((c) => { if (c.matches(sel)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function matchOne(el, sel) {
  const re = /([a-z][\w-]*)|\.([\w-]+)|\[([\w-]+)(?:([*^$]?=)"([^"]*)"(\s+i)?)?\]/giy;
  re.lastIndex = 0;
  let first = true;
  while (re.lastIndex < sel.length) {
    const m = re.exec(sel);
    if (!m) return false;
    if (m[1]) {
      if (!first || el.tagName !== m[1].toUpperCase()) return false;
    } else if (m[2]) {
      if (!el.className.split(/\s+/).includes(m[2])) return false;
    } else {
      const v = el.getAttribute(m[3]);
      if (v === null) return false;
      if (m[4]) {
        const a = m[6] ? v.toLowerCase() : v;
        const b = m[6] ? m[5].toLowerCase() : m[5];
        if (m[4] === '=' && a !== b) return false;
        if (m[4] === '*=' && !a.includes(b)) return false;
        if (m[4] === '^=' && !a.startsWith(b)) return false;
        if (m[4] === '$=' && !a.endsWith(b)) return false;
      }
    }
    first = false;
  }
  return true;
}

function matchChain(el, parts) {
  if (!matchOne(el, parts[parts.length - 1])) return false;
  if (parts.length === 1) return true;
  for (let p = el.parentElement; p; p = p.parentElement) if (matchChain(p, parts.slice(0, -1))) return true;
  return false;
}

function parse(html) {
  const root = new Element('body');
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      const tag = m[1].toUpperCase();
      const i = stack.map((e) => e.tagName).lastIndexOf(tag);
      if (i > 0) stack.length = i;
    } else if (m[2]) {
      const attrs = {};
      (m[3] || '').replace(/([\w:-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g, (_, k, v) => {
        attrs[k.toLowerCase()] = v === undefined ? '' : decode(v.replace(/^["']|["']$/g, ''));
      });
      const el = new Element(m[2], attrs);
      el.parentElement = top === root ? root : top;
      top.childNodes.push(el);
      if (!VOID.has(m[2].toLowerCase()) && !m[4]) stack.push(el);
    } else if (m[5]) {
      const t = new Text(decode(m[5]));
      t.parentElement = top;
      top.childNodes.push(t);
    }
  }
  return root;
}

module.exports = { parse };
