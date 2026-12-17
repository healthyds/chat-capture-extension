'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

const URL_C = 'https://chatgpt.com/c/6763a1b2-0000-8000-9000-abcdef012345';

function turn(role, inner, text) {
  return {
    dataset: { turn: role },
    innerText: (role === 'user' ? 'You said:\n' : 'ChatGPT said:\n') + text + '\nCopy',
    querySelector: (sel) => (sel === inner ? { innerText: text } : null)
  };
}

test('ChatGPT turns are read from data-turn sections, in order', () => {
  const turns = [
    turn('user', '[data-testid="collapsible-user-message-content"]', 'Hi'),
    turn('assistant', '.markdown', 'Hello! How can I help?'),
    turn('user', '.whitespace-pre-wrap', 'Compare plans')
  ];
  const env = loadContentScript(URL_C, {
    querySelectorAll: (sel) => (sel === '[data-turn]' ? turns : [])
  });
  const msgs = Array.from(env.debug.extract(), (m) => [m.role, m.content]);
  assert.deepEqual(msgs, [
    ['user', 'Hi'],
    ['assistant', 'Hello! How can I help?'],
    ['user', 'Compare plans']
  ]);
});

test('A turn with no known inner element falls back to its text, minus the hidden heading', () => {
  const t = { dataset: { turn: 'user' }, innerText: 'You said:\nPlain question', querySelector: () => null };
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === '[data-turn]' ? [t] : []) });
  assert.equal(env.debug.extract()[0].content, 'Plain question');
});

test('The older data-message-author-role layout still works', () => {
  const m = [
    { dataset: { messageAuthorRole: 'user' }, innerText: 'Old question' },
    { dataset: { messageAuthorRole: 'assistant' }, innerText: 'Old answer' }
  ];
  const env = loadContentScript(URL_C, {
    querySelectorAll: (sel) => (sel === '[data-message-author-role]' ? m : [])
  });
  assert.deepEqual(Array.from(env.debug.extract(), (x) => x.role), ['user', 'assistant']);
});

test('A ChatGPT message that really starts with "You said" keeps its words', () => {
  const t = { dataset: { turn: 'user' }, innerText: 'You said:\nYou said the plan costs $14.', querySelector: () => null };
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === '[data-turn]' ? [t] : []) });
  assert.equal(env.debug.extract()[0].content, 'You said the plan costs $14.');
});
