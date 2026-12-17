'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');

const URL_G = 'https://gemini.google.com/app/a1b2c3d4e5f60718';

function turn(tag, inner, text) {
  return {
    tagName: tag.toUpperCase(),
    innerText: 'You said\n\n' + text, // whole element includes UI labels
    querySelector: (sel) => (sel === inner ? { innerText: text } : null)
  };
}

test('Gemini turns are read from user-query and model-response, in order', () => {
  const turns = [
    turn('user-query', '.query-text', 'What is sodium BHB?'),
    turn('model-response', 'message-content', 'A salt of beta-hydroxybutyrate.'),
    turn('user-query', '.query-text', 'Thanks')
  ];
  const env = loadContentScript(URL_G, {
    querySelectorAll: (sel) => (sel === 'user-query, model-response' ? turns : [])
  });
  const msgs = Array.from(env.debug.extract(), (m) => [m.role, m.content]);
  assert.deepEqual(msgs, [
    ['user', 'What is sodium BHB?'],
    ['assistant', 'A salt of beta-hydroxybutyrate.'],
    ['user', 'Thanks']
  ]);
});

test('The "You said" label is stripped when only the whole element is available', () => {
  const t = { tagName: 'USER-QUERY', innerText: 'You said\n\nHello Gemini', querySelector: () => null };
  const env = loadContentScript(URL_G, {
    querySelectorAll: (sel) => (sel === 'user-query, model-response' ? [t] : [])
  });
  assert.equal(env.debug.extract()[0].content, 'Hello Gemini');
});

test('Falls back to the copy-button extractor when Gemini markup is missing', () => {
  const env = loadContentScript(URL_G, { querySelectorAll: () => [] });
  assert.equal(env.debug.extract().length, 0); // no crash, nothing found
});
