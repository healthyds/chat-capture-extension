'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

const flush = () => new Promise((r) => setTimeout(r, 20));

function idFor(url) {
  const platformUrl = url;
  return loadContentScript(platformUrl).debug.idFromUrl(url, platformFor(url));
}
function platformFor(url) {
  const h = new URL(url).hostname;
  if (h.includes('claude.ai')) return 'claude';
  if (h.includes('chatgpt.com')) return 'chatgpt';
  if (h.includes('deepseek.com')) return 'deepseek';
  if (h.includes('gemini.google.com')) return 'gemini';
  if (h.includes('grok.com')) return 'grok';
  return h;
}

test('DeepSeek chats get their own IDs (v1.0.0 gave every chat "s")', () => {
  assert.equal(idFor('https://chat.deepseek.com/a/chat/s/0f3c1d2e-aaaa-bbbb-cccc-123456789abc'), '0f3c1d2e-aaaa-bbbb-cccc-123456789abc');
  assert.equal(idFor('https://chat.deepseek.com/chat/s/0f3c1d2e-aaaa-bbbb-cccc-123456789abc'), '0f3c1d2e-aaaa-bbbb-cccc-123456789abc');
  assert.equal(idFor('https://chat.deepseek.com/'), null);
});

test('Gemini chats get their own IDs (v1.0.0 gave null)', () => {
  assert.equal(idFor('https://gemini.google.com/app/a1b2c3d4e5f60718'), 'a1b2c3d4e5f60718');
  assert.equal(idFor('https://gemini.google.com/u/1/app/a1b2c3d4e5f60718?hl=en'), 'a1b2c3d4e5f60718');
  assert.equal(idFor('https://gemini.google.com/gem/coding-partner/a1b2c3d4e5f60718'), 'a1b2c3d4e5f60718');
  assert.equal(idFor('https://gemini.google.com/app'), null);
});

test('Claude, ChatGPT and Grok IDs are unchanged', () => {
  assert.equal(idFor('https://claude.ai/chat/3e1f6c0a-1111-2222-3333-444455556666'), '3e1f6c0a-1111-2222-3333-444455556666');
  assert.equal(idFor('https://chatgpt.com/c/67890abc-1234-5678-9abc-def012345678'), '67890abc-1234-5678-9abc-def012345678');
  assert.equal(idFor('https://chatgpt.com/g/g-p-abc123-project/c/67890abc-1234-5678-9abc-def012345678'), '67890abc-1234-5678-9abc-def012345678');
  assert.equal(idFor('https://grok.com/c/8a7b6c5d-0000-1111-2222-333344445555'), '8a7b6c5d-0000-1111-2222-333344445555');
  assert.equal(idFor('https://claude.ai/new'), null);
  assert.equal(idFor('https://chatgpt.com/'), null);
});

test('Custom domains use common URL shapes, then the path', () => {
  assert.equal(idFor('https://webui.example.org/c/5d2e8f10-aaaa-bbbb-cccc-ddddeeeeffff'), '5d2e8f10-aaaa-bbbb-cccc-ddddeeeeffff');
  assert.equal(idFor('https://ai.example.org/workspace/session-42'), 'path_workspace_session-42');
  assert.equal(idFor('https://ai.example.org/'), null);
});

test('A page with no conversation ID is not saved', async () => {
  const msgs = [{ innerText: 'hello there', querySelector: () => null }];
  const env = loadContentScript('https://chat.deepseek.com/', { messages: msgs });
  await env.debug.capture();
  assert.deepEqual(Object.keys(env.storage).filter((k) => k.startsWith('capture_')), []);
});

test('Two DeepSeek chats are stored under two keys', async () => {
  const msgs = [{ innerText: 'hello there', querySelector: () => null }];
  const a = loadContentScript('https://chat.deepseek.com/a/chat/s/aaaaaaaa-0000', { messages: msgs });
  await a.debug.capture();
  const b = loadContentScript('https://chat.deepseek.com/a/chat/s/bbbbbbbb-0000', {
    messages: msgs, initialStorage: a.storage
  });
  await b.debug.capture();
  assert.ok(b.storage['capture_aaaaaaaa-0000_deepseek']);
  assert.ok(b.storage['capture_bbbbbbbb-0000_deepseek']);
});

test('Old broken keys are moved to the real ID from their stored URL', async () => {
  const env = loadContentScript('https://chat.deepseek.com/', {
    initialStorage: {
      capture_s_deepseek: { url: 'https://chat.deepseek.com/a/chat/s/cccccccc-1111', conversationId: 's', timestamp: 5, messages: [] },
      captureEnabled: true
    }
  });
  await flush();
  assert.equal(env.storage.capture_s_deepseek, undefined);
  assert.equal(env.storage['capture_cccccccc-1111_deepseek'].conversationId, 'cccccccc-1111');
  assert.equal(env.storage.captureEnabled, true);
});

test('Old Gemini "unknown" key is moved, and one with no usable URL is left alone', async () => {
  const moved = loadContentScript('https://gemini.google.com/app', {
    initialStorage: { capture_unknown_gemini: { url: 'https://gemini.google.com/app/feedbeef12345678', timestamp: 1 } }
  });
  await flush();
  assert.ok(moved.storage.capture_feedbeef12345678_gemini);
  assert.equal(moved.storage.capture_unknown_gemini, undefined);

  const kept = loadContentScript('https://gemini.google.com/app', {
    initialStorage: { capture_unknown_gemini: { url: 'https://gemini.google.com/app', timestamp: 1 } }
  });
  await flush();
  assert.ok(kept.storage.capture_unknown_gemini);
});

test('Migration keeps the newer copy when the real key already exists', async () => {
  const env = loadContentScript('https://chat.deepseek.com/', {
    initialStorage: {
      capture_s_deepseek: { url: 'https://chat.deepseek.com/a/chat/s/dddddddd-2222', timestamp: 10, messageCount: 1 },
      'capture_dddddddd-2222_deepseek': { url: 'https://chat.deepseek.com/a/chat/s/dddddddd-2222', timestamp: 20, messageCount: 9 }
    }
  });
  await flush();
  assert.equal(env.storage['capture_dddddddd-2222_deepseek'].messageCount, 9);
  assert.equal(env.storage.capture_s_deepseek, undefined);
});
