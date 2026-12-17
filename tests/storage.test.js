'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

const msgs = [{ innerText: 'hello there', querySelector: () => null }];
const URL_A = 'https://chat.deepseek.com/a/chat/s/aaaaaaaa-0000';

test('manifest asks for unlimitedStorage', () => {
  const manifest = require('../manifest.json');
  assert.ok(manifest.permissions.includes('unlimitedStorage'));
});

test('A failed save is recorded and flagged, not swallowed', async () => {
  const env = loadContentScript(URL_A, { messages: msgs, failSetFor: (k) => k.startsWith('capture_') });
  await env.debug.capture();
  assert.match(env.storage.lastSaveError.message, /quota/i);
  assert.equal(env.storage.lastSaveError.platform, 'deepseek');
  assert.ok(env.sent.some((m) => m.type === 'SAVE_ERROR'));
  assert.ok(!env.sent.some((m) => m.type === 'CAPTURE_UPDATE'));
});

test('A good save after a failure clears the error', async () => {
  let fail = true;
  const env = loadContentScript(URL_A, { messages: msgs, failSetFor: (k) => fail && k.startsWith('capture_') });
  await env.debug.capture();
  assert.ok(env.storage.lastSaveError);
  fail = false;
  msgs.push({ innerText: 'a second message', querySelector: () => null }); // new signature, so it saves again
  await env.debug.capture();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(env.storage.lastSaveError, undefined);
  assert.ok(env.storage['capture_aaaaaaaa-0000_deepseek']);
});

test('Pause-at-limit still stops saving once usage passes the limit', async () => {
  const big = 'x'.repeat(1.2 * 1024 * 1024);
  const env = loadContentScript(URL_A, {
    messages: [{ innerText: 'hello there', querySelector: () => null }],
    initialStorage: { storageLimitMB: 1, capture_old_deepseek: { blob: big, timestamp: 1 } }
  });
  await env.debug.capture();
  assert.equal(env.storage.limitReached, true);
  assert.equal(env.storage['capture_aaaaaaaa-0000_deepseek'], undefined);
});
