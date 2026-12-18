'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

// A message container on a custom chat site, with an unlabelled copy
// button, sitting in a wrapper that has the given alignment class.
function message(text, alignClass, buttonCount) {
  const wrapper = { className: alignClass, parentElement: null };
  const container = {
    innerText: text,
    className: '',
    parentElement: wrapper,
    querySelectorAll: () => new Array(buttonCount).fill({})
  };
  return { getAttribute: (n) => (n === 'aria-label' ? 'Copy' : null), parentElement: container };
}

test('Alignment decides the role before button count does', () => {
  // A user bubble with 3 buttons (copy, edit, retry) used to be read as assistant.
  const env = loadContentScript('https://webui.example.org/c/5d2e8f10-aaaa', {
    messages: [message('a user question here', 'flex items-end', 3), message('an assistant answer here', 'flex items-start', 1)]
  });
  const roles = Array.from(env.debug.extract(), (m) => m.role);
  assert.deepEqual(roles, ['user', 'assistant']);
});

test('Button count still decides when there is no alignment class', () => {
  const env = loadContentScript('https://webui.example.org/c/5d2e8f10-aaaa', {
    messages: [message('a user question here', '', 1), message('an assistant answer here', '', 4)]
  });
  assert.deepEqual(Array.from(env.debug.extract(), (m) => m.role), ['user', 'assistant']);
});
