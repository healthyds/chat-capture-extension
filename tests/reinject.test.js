'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadContentScript } = require('./harness');

test('An older copy of the script stops saving once a newer copy starts', async () => {
  const env = loadContentScript('https://chat.deepseek.com/a/chat/s/aaaaaaaa-0000', {
    messages: [{ innerText: 'hello there', querySelector: () => null }]
  });
  env.window.weimerCaptureInstance = 'newer-copy';
  await env.debug.capture();
  assert.equal(env.storage['capture_aaaaaaaa-0000_deepseek'], undefined);
});

function loadBackground({ origins, tabs }) {
  const listeners = {};
  const injected = [];
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { onMessage: on('message'), onInstalled: on('installed'), onStartup: on('startup'), openOptionsPage() {} },
    storage: { onChanged: on('changed') },
    action: { setBadgeText() {}, setBadgeBackgroundColor() {}, setBadgeTextColor() {} },
    permissions: { getAll: async () => ({ origins }) },
    tabs: { query: async (q) => tabs.filter((t) => q.url.some((o) => t.url.startsWith(o.replace('*', '')))) },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      executeScript: async ({ target, files }) => { injected.push([target.tabId, files[0]]); }
    }
  };
  const ctx = { chrome, console: { log() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8'), ctx);
  return { listeners, injected };
}

test('After an update, the script is started again in open tabs of enabled sites', async () => {
  const bg = loadBackground({
    origins: ['https://gemini.google.com/*'],
    tabs: [{ id: 1, url: 'https://gemini.google.com/app/abc' }, { id: 2, url: 'https://example.org/' }]
  });
  await bg.listeners.installed({ reason: 'update' });
  assert.deepEqual(bg.injected, [[1, 'content.js']]);
});

test('A first install injects nothing', async () => {
  const bg = loadBackground({ origins: [], tabs: [{ id: 1, url: 'https://gemini.google.com/app/abc' }] });
  await bg.listeners.installed({ reason: 'install' });
  assert.deepEqual(bg.injected, []);
});
