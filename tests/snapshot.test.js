'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

const URL_A = 'https://chat.deepseek.com/a/chat/s/aaaaaaaa-0000';
const KEY = 'capture_aaaaaaaa-0000_deepseek';
const el = (text) => ({ innerText: text, querySelector: () => null });

async function captureWith(texts, initialStorage) {
  const env = loadContentScript(URL_A, { messages: texts.map(el), initialStorage });
  await env.debug.capture();
  return env.storage;
}

test('A new capture gets firstSeenAt equal to capturedAt', async () => {
  const s = await captureWith(['first message', 'second message']);
  assert.equal(s[KEY].firstSeenAt, s[KEY].capturedAt);
});

test('firstSeenAt is kept when the chat grows', async () => {
  const s1 = await captureWith(['first message', 'second message']);
  s1[KEY].firstSeenAt = '2026-01-01T00:00:00.000Z';
  const s2 = await captureWith(['first message', 'second message', 'third message'], s1);
  assert.equal(s2[KEY].messageCount, 3);
  assert.equal(s2[KEY].firstSeenAt, '2026-01-01T00:00:00.000Z');
});

test('A capture from v1.0.0 uses its capturedAt as firstSeenAt', async () => {
  const s1 = await captureWith(['first message']);
  delete s1[KEY].firstSeenAt;
  s1[KEY].capturedAt = '2026-02-02T00:00:00.000Z';
  const s2 = await captureWith(['first message', 'second message'], s1);
  assert.equal(s2[KEY].firstSeenAt, '2026-02-02T00:00:00.000Z');
});

test('A partly loaded page does not replace a fuller capture', async () => {
  const full = await captureWith(['one message', 'two message', 'three message', 'four message']);
  const head = await captureWith(['one message', 'two message'], full);
  assert.equal(head[KEY].messageCount, 4);
  const tail = await captureWith(['three message', 'four message'], full);
  assert.equal(tail[KEY].messageCount, 4);
});

test('An edited chat with fewer messages does replace the capture', async () => {
  const full = await captureWith(['one message', 'two message', 'three message']);
  const edited = await captureWith(['one message', 'a rewritten second message'], full);
  assert.equal(edited[KEY].messageCount, 2);
});
