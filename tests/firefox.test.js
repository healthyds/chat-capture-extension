'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadContentScript } = require('./harness');

const manifest = require('../manifest.json');
const URL_A = 'https://chat.deepseek.com/a/chat/s/ffffffff-0000';

test('manifest has a background entry for both Chrome and Firefox', () => {
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.deepEqual(manifest.background.scripts, ['background.js']);
});

test('manifest has a Firefox add-on ID and declares no data collection', () => {
  const gecko = manifest.browser_specific_settings.gecko;
  assert.match(gecko.id, /^[^@\s]+@[^@\s]+$/);
  assert.deepEqual(gecko.data_collection_permissions.required, ['none']);
});

test('options page only requests permissions the manifest lists as optional', () => {
  // Firefox rejects permissions.request() for anything not declared optional.
  const src = fs.readFileSync(path.join(__dirname, '..', 'options.js'), 'utf8');
  const optional = new Set(manifest.optional_permissions || []);
  const requests = [...src.matchAll(/permissions\.request\(\{([\s\S]*?)\}\)/g)].map((m) => m[1]);
  assert.ok(requests.length > 0);
  for (const body of requests) {
    const perms = body.match(/permissions:\s*\[([^\]]*)\]/);
    if (!perms) continue;
    for (const p of perms[1].match(/'[^']+'|"[^"]+"/g) || []) {
      assert.ok(optional.has(p.slice(1, -1)), `${p} is requested but not optional`);
    }
  }
});

test('Saving works when storage.local.getBytesInUse is missing (Firefox before 144)', async () => {
  const env = loadContentScript(URL_A, {
    messages: [{ innerText: 'hello there', querySelector: () => null }],
    noBytesInUse: true
  });
  await env.debug.capture();
  assert.ok(env.storage['capture_ffffffff-0000_deepseek']);
});

test('The storage limit still applies when getBytesInUse is missing', async () => {
  const big = 'x'.repeat(1.2 * 1024 * 1024);
  const env = loadContentScript(URL_A, {
    messages: [{ innerText: 'hello there', querySelector: () => null }],
    initialStorage: { storageLimitMB: 1, capture_old_deepseek: { blob: big, timestamp: 1 } },
    noBytesInUse: true
  });
  await env.debug.capture();
  assert.equal(env.storage.limitReached, true);
  assert.equal(env.storage['capture_ffffffff-0000_deepseek'], undefined);
});
