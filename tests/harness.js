// Minimal browser stand-in for running content.js under Node.
// Usage: const env = loadContentScript('https://chat.deepseek.com/a/chat/s/abc', { initialStorage });
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeStorage(initial = {}, { failSetFor, noBytesInUse } = {}) {
  const data = JSON.parse(JSON.stringify(initial));
  const pick = (keys) => {
    if (keys === null || keys === undefined) return { ...data };
    const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    const out = {};
    for (const k of list) if (k in data) out[k] = data[k];
    return out;
  };
  const storage = {
    data,
    local: {
      get: async (keys) => JSON.parse(JSON.stringify(pick(keys))),
      set: async (items) => {
        if (failSetFor && Object.keys(items).some(failSetFor)) {
          throw new Error('QUOTA_BYTES quota exceeded');
        }
        Object.assign(data, JSON.parse(JSON.stringify(items)));
      },
      getBytesInUse: async () => Buffer.byteLength(JSON.stringify(data)),
      remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; }
    }
  };
  // Firefox before 144 has no storage.local.getBytesInUse.
  if (noBytesInUse) delete storage.local.getBytesInUse;
  return storage;
}

function loadContentScript(url, { initialStorage = {}, messages = [], failSetFor, noBytesInUse, querySelectorAll, configure } = {}) {
  const u = new URL(url);
  const storage = makeStorage(initialStorage, { failSetFor, noBytesInUse });
  const sent = [];
  const window = { location: { href: u.href, hostname: u.hostname, pathname: u.pathname } };
  const document = {
    title: 'Test chat',
    body: {},
    querySelectorAll: querySelectorAll || (() => messages)
  };
  const context = {
    window, document, console: { log() {}, error() {} },
    URL, Blob,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    MutationObserver: class { observe() {} },
    chrome: {
      runtime: { id: 'test', sendMessage: (m) => { sent.push(m); return Promise.resolve(); } },
      storage: { local: storage.local }
    }
  };
  configure?.(context);
  vm.createContext(context);
  const src = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
  vm.runInContext(src, context);
  return { window, debug: window.orgmemCaptureDebug, storage: storage.data, sent };
}

module.exports = { loadContentScript };
