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

test('Gemini\'s hidden "You said" line and its cut-off preview are dropped', () => {
  const full = 'How does the privacy of Gemini compare to ChatGPT and Claude? (One review I read said Gemini was the least private.)';
  const raw = 'You said How does the privacy of Gemini compare to ChatGPT and Claude? (One review I r…\n\n' + full;
  const t = { tagName: 'USER-QUERY', innerText: raw, querySelector: (s) => (s === '.query-text' ? { innerText: raw } : null) };
  const env = loadContentScript(URL_G, {
    querySelectorAll: (sel) => (sel === 'user-query, model-response' ? [t] : [])
  });
  assert.equal(env.debug.extract()[0].content, full);
});

test('A label followed by a space and no preview is stripped on its own', () => {
  const t = { tagName: 'USER-QUERY', innerText: 'You said Hello Gemini', querySelector: () => null };
  const env = loadContentScript(URL_G, {
    querySelectorAll: (sel) => (sel === 'user-query, model-response' ? [t] : [])
  });
  assert.equal(env.debug.extract()[0].content, 'Hello Gemini');
});
