'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Pull escapeHtml out of popup.js without running the rest of the popup.
const src = fs.readFileSync(path.join(__dirname, '..', 'popup.js'), 'utf8');
const start = src.indexOf('function escapeHtml');
const fn = src.slice(start, src.indexOf('\n}\n', start) + 2);
const ctx = {}; vm.createContext(ctx); vm.runInContext(fn, ctx);

test('Page titles are escaped before going into the popup', () => {
  assert.equal(ctx.escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(ctx.escapeHtml('Tom & "Jerry"'), 'Tom &amp; &quot;Jerry&quot;');
  assert.equal(ctx.escapeHtml(undefined), '');
});

test('Every capture field in the popup template is escaped', () => {
  assert.match(src, /\$\{escapeHtml\(c\.title \|\| c\.url\)\}/);
  assert.match(src, /\$\{escapeHtml\(c\.platform\)\}/);
});
