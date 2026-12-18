'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');
const { parse } = require('./dom');

const env = loadContentScript('https://claude.ai/chat/0b1c2d3e-aaaa-bbbb-cccc-0123456789ab');
const md = (html) => env.debug.toMarkdown(parse(html));

test('Headings, bold, italic, strikethrough and inline code', () => {
  assert.equal(
    md('<h2>Plan</h2><p>Use <strong>bold</strong>, <em>italic</em>, <del>old</del> and <code>npm test</code>.</p>'),
    '## Plan\n\nUse **bold**, *italic*, ~~old~~ and `npm test`.'
  );
});

test('Inline code that holds a backtick gets a longer fence', () => {
  assert.equal(md('<p><code>a`b</code></p>'), '``a`b``');
});

test('Nested bullet and numbered lists keep their structure', () => {
  const html = '<ol start="3"><li>First<ul><li>Sub a</li><li>Sub b</li></ul></li><li>Second</li></ol>';
  assert.equal(md(html), '3. First\n   - Sub a\n   - Sub b\n4. Second');
});

test('List items with paragraphs stay together', () => {
  const html = '<ul><li><p>One</p><p>More on one</p></li><li><p>Two</p></li></ul>';
  assert.equal(md(html), '- One\n\n  More on one\n\n- Two');
});

test('A code block keeps its lines and language', () => {
  const html = '<pre><code class="language-python">def f():\n    return 1\n</code></pre>';
  assert.equal(md(html), '```python\ndef f():\n    return 1\n```');
});

test('Code split into one element per line keeps its line breaks', () => {
  const html = '<pre><code><div><span>a = 1</span></div><div><span>b = 2</span></div></code></pre>';
  assert.equal(md(html), '```\na = 1\nb = 2\n```');
});

test('Code with three backticks inside gets a longer fence', () => {
  assert.equal(md('<pre><code>```md\nx\n```</code></pre>'), '````\n```md\nx\n```\n````');
});

test('A language label and copy button around a code block become the fence language', () => {
  const html = '<div class="code-wrap"><div class="header"><span>Python</span><button>Copy</button></div>' +
    '<pre><code>print(1)</code></pre></div>';
  assert.equal(md(html), '```python\nprint(1)\n```');
});

test('A short sentence before a code block is kept, not taken as its language', () => {
  const html = '<div><p>Run this:</p><pre><code>ls</code></pre></div>';
  assert.equal(md(html), 'Run this:\n\n```\nls\n```');
});

test('Tables become Markdown tables', () => {
  const html = '<table><thead><tr><th>Plan</th><th>Price</th></tr></thead>' +
    '<tbody><tr><td>Pro</td><td><strong>$20</strong></td></tr><tr><td>A | B</td><td>-</td></tr></tbody></table>';
  assert.equal(md(html), '| Plan | Price |\n| --- | --- |\n| Pro | **$20** |\n| A \\| B | - |');
});

test('Links, blockquotes and rules', () => {
  const html = '<p>See <a href="https://example.com/a">the docs</a>.</p><blockquote><p>Quoted</p><p>Two</p></blockquote><hr>';
  assert.equal(md(html), 'See [the docs](https://example.com/a).\n\n> Quoted\n>\n> Two\n\n---');
});

test('Math is saved as TeX', () => {
  const html = '<p>Area is <span class="katex"><span class="katex-mathml"><math><semantics><mrow></mrow>' +
    '<annotation encoding="application/x-tex">\\pi r^2</annotation></semantics></math></span>' +
    '<span class="katex-html" aria-hidden="true">πr2</span></span>.</p>' +
    '<span class="katex-display"><span class="katex"><annotation encoding="application/x-tex">E=mc^2</annotation></span></span>' +
    '<p>Gemini: <span class="math-inline" data-math="x^2"><span>x2</span></span></p>';
  assert.equal(md(html), 'Area is $\\pi r^2$.\n\n$$\nE=mc^2\n$$\n\nGemini: $x^2$');
});

test('Buttons, icons and screen-reader labels are left out', () => {
  const html = '<h6 class="sr-only">ChatGPT said:</h6><p>Answer<button>Copy</button></p><svg><text>icon</text></svg>' +
    '<div hidden>secret</div><span aria-hidden="true">x</span>';
  assert.equal(md(html), 'Answer');
});

test('Task list checkboxes', () => {
  assert.equal(md('<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Todo</li></ul>'),
    '- [x] Done\n- [ ] Todo');
});

test('Whitespace in the page source is collapsed outside code', () => {
  assert.equal(md('<p>\n  Hello\n   <b> world </b>\n</p>'), 'Hello **world**');
});
