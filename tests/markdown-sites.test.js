'use strict';
// Each site's extractor saves replies as Markdown. The markup here is
// modelled on each site's pages; real pages change, so a live check
// is still needed after a site redesign.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');
const { parse } = require('./dom');

function extract(url, html) {
  const root = parse(html);
  const env = loadContentScript(url, { querySelectorAll: (sel) => root.querySelectorAll(sel) });
  return Array.from(env.debug.extract(), (m) => [m.role, m.content]);
}

test('Claude: reply with code block and list, user text as typed', () => {
  const html =
    '<div data-test-render-count="2"><div data-testid="user-message"><p class="whitespace-pre-wrap">How do I list files?\nAnd hidden ones?</p></div></div>' +
    '<div data-test-render-count="2"><div class="font-claude-response"><div class="standard-markdown">' +
    '<p>Use <code>ls</code>:</p>' +
    '<div class="relative"><div class="text-text-500 text-xs">bash</div><pre class="code-block__code"><code class="language-bash">ls -la</code></pre></div>' +
    '<ul><li><strong>-l</strong> long format</li><li><strong>-a</strong> all files</li></ul>' +
    '</div></div></div>';
  assert.deepEqual(extract('https://claude.ai/chat/0b1c2d3e-aaaa-bbbb-cccc-0123456789ab', html), [
    ['user', 'How do I list files?\nAnd hidden ones?'],
    ['assistant', 'Use `ls`:\n\n```bash\nls -la\n```\n\n- **-l** long format\n- **-a** all files']
  ]);
});

test('ChatGPT: heading, numbered list and a code block with its header inside <pre>', () => {
  const html =
    '<article data-turn-key="t1"><div data-user-message-bubble="true">Explain</div>' +
    '<div data-response-body=""><div class="markdown prose"><h3>Steps</h3><ol><li>Install</li><li>Run</li></ol>' +
    '<pre><div class="header"><div>python</div><div><button>Copy code</button></div></div>' +
    '<div><code class="language-python">print("hi")</code></div></pre>' +
    '<p>Done <em>now</em>.</p></div></div></article>';
  assert.deepEqual(extract('https://chatgpt.com/c/6763a1b2-0000-8000-9000-abcdef012345', html), [
    ['user', 'Explain'],
    ['assistant', '### Steps\n\n1. Install\n2. Run\n\n```python\nprint("hi")\n```\n\nDone *now*.']
  ]);
});

test('Gemini: bold text and a code-block element with a language label', () => {
  const html =
    '<user-query><div class="query-text"><p class="query-text-line">What is 2+2?</p></div></user-query>' +
    '<model-response><message-content><div class="markdown"><p>It is <b>4</b>.</p>' +
    '<code-block><div class="code-block-decoration"><span>Python</span><div><button>Copy code</button></div></div>' +
    '<pre><code>print(2+2)</code></pre></code-block></div></message-content></model-response>';
  assert.deepEqual(extract('https://gemini.google.com/app/1a2b3c4d5e6f', html), [
    ['user', 'What is 2+2?'],
    ['assistant', 'It is **4**.\n\n```python\nprint(2+2)\n```']
  ]);
});

test('DeepSeek: code block banner with copy and download controls', () => {
  const html =
    '<div class="ds-message _a1"><div class="fbb737a4">Write a query</div></div>' +
    '<div class="ds-message"><div class="ds-markdown"><p>Here:</p><div class="md-code-block"><div class="md-code-block-banner">' +
    '<span class="d813de27">sql</span><div><div role="button">Copy</div><div role="button">Download</div></div></div>' +
    '<pre>SELECT 1;</pre></div></div></div>';
  assert.deepEqual(extract('https://chat.deepseek.com/a/chat/s/0f1e2d3c-4b5a', html), [
    ['user', 'Write a query'],
    ['assistant', 'Here:\n\n```sql\nSELECT 1;\n```']
  ]);
});

test('Grok: bold and a bullet list', () => {
  const html =
    '<div class="flex items-end"><div class="message-bubble">Hi there friend</div></div>' +
    '<div class="flex items-start"><div class="message-bubble"><div class="response-content-markdown">' +
    '<p>Hello <strong>you</strong></p><ul><li>a</li><li>b</li></ul></div></div></div>';
  assert.deepEqual(extract('https://grok.com/c/0a1b2c3d-4e5f', html), [
    ['user', 'Hi there friend'],
    ['assistant', 'Hello **you**\n\n- a\n- b']
  ]);
});

test('An older plain-text save still counts as the same reply, so a part-loaded page does not replace it', async () => {
  const url = 'https://claude.ai/chat/0b1c2d3e-aaaa-bbbb-cccc-0123456789ab';
  const key = 'capture_0b1c2d3e-aaaa-bbbb-cccc-0123456789ab_claude';
  const saved = [
    { role: 'user', content: 'Q1' }, { role: 'assistant', content: 'Use ls:\nls -la' },
    { role: 'user', content: 'Q2' }, { role: 'assistant', content: 'Second answer' }
  ];
  const root = parse(
    '<div data-test-render-count="1"><div data-testid="user-message">Q1</div></div>' +
    '<div data-test-render-count="1"><div class="font-claude-response"><p>Use <code>ls</code>:</p><pre><code>ls -la</code></pre></div></div>');
  const env = loadContentScript(url, {
    initialStorage: { [key]: { messages: saved, capturedAt: '2026-12-01T00:00:00Z' } },
    querySelectorAll: (sel) => root.querySelectorAll(sel)
  });
  await env.debug.capture();
  assert.equal(env.storage[key].messages.length, 4);
});

test('Each saved chat says its messages are Markdown', async () => {
  const url = 'https://grok.com/c/0a1b2c3d-4e5f';
  const root = parse('<div class="items-start"><div class="message-bubble"><p>Hello <b>there</b></p></div></div>');
  const env = loadContentScript(url, { querySelectorAll: (sel) => root.querySelectorAll(sel) });
  await env.debug.capture();
  const saved = Object.entries(env.storage).find(([k]) => k.startsWith('capture_'))[1];
  assert.equal(saved.contentFormat, 'markdown');
  assert.equal(saved.messages[0].content, 'Hello **there**');
});
