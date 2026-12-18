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

// Newest layout (seen December 2026): no data-turn, no data-message-author-role.
const BLOCKS = '[data-user-message-bubble], [data-response-body]';
const bubble = (text) => ({ dataset: { userMessageBubble: 'true' }, innerText: text, parentElement: { closest: () => null } });
const body = (text) => ({ dataset: { responseBody: '' }, innerText: text, parentElement: { closest: () => null } });

test('ChatGPT turns are read from user bubbles and response bodies, in order', () => {
  const blocks = [bubble('Which key type?'), body('Use Ed25519.'), bubble('Thanks'), body("You're welcome.")];
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === BLOCKS ? blocks : []) });
  assert.deepEqual(Array.from(env.debug.extract(), (m) => [m.role, m.content]), [
    ['user', 'Which key type?'],
    ['assistant', 'Use Ed25519.'],
    ['user', 'Thanks'],
    ['assistant', "You're welcome."]
  ]);
});

test('A reply split over several response bodies is kept as one message', () => {
  const blocks = [bubble('Search this'), body('Searching.'), body('Found it.')];
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === BLOCKS ? blocks : []) });
  const msgs = env.debug.extract();
  assert.equal(msgs.length, 2);
  assert.equal(msgs[1].content, 'Searching.\n\nFound it.');
  assert.equal(msgs[1].length, msgs[1].content.length);
});

test('A block nested inside another is not read twice', () => {
  const inner = { dataset: { responseBody: '' }, innerText: 'Answer', parentElement: { closest: () => ({}) } };
  const blocks = [bubble('Q'), body('Answer'), inner];
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === BLOCKS ? blocks : []) });
  assert.equal(env.debug.extract().length, 2);
});

// === Turns off screen: merge by data-turn-key ===
const KEY = 'capture_6763a1b2-0000-8000-9000-abcdef012345_chatgpt';
const inTurn = (block, key) => ({
  ...block,
  closest: (sel) => (sel === '[data-turn-key]' ? { getAttribute: () => key } : null)
});
const turnBlocks = (...keys) => keys.flatMap((k) => [inTurn(bubble('Q' + k), k), inTurn(body('A' + k), k)]);
const saved = (...keys) => ({
  messages: keys.flatMap((k) => [
    { role: 'user', content: 'Q' + k, turnKey: k },
    { role: 'assistant', content: 'A' + k, turnKey: k }
  ])
});
const questions = (msgs) => Array.from(msgs).filter((m) => m.role === 'user').map((m) => m.content);

test('Each ChatGPT message carries its turn key', () => {
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === BLOCKS ? turnBlocks('t1') : []) });
  assert.deepEqual(Array.from(env.debug.extract(), (m) => m.turnKey), ['t1', 't1']);
});

test('mergeTurns adds turns after the ones before them and updates known ones', () => {
  const env = loadContentScript(URL_C, {});
  const merged = env.debug.mergeTurns(saved('a', 'b', 'c').messages, [
    { role: 'user', content: 'Qc', turnKey: 'c' },
    { role: 'assistant', content: 'Ac, longer now', turnKey: 'c' },
    ...saved('d').messages
  ]);
  assert.deepEqual(questions(merged), ['Qa', 'Qb', 'Qc', 'Qd']);
  assert.equal(merged[5].content, 'Ac, longer now');
  assert.deepEqual(Array.from(merged, (m) => m.index), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('mergeTurns puts earlier turns before the first one it already has', () => {
  const env = loadContentScript(URL_C, {});
  const merged = env.debug.mergeTurns(saved('c', 'd').messages, saved('a', 'b', 'c').messages);
  assert.deepEqual(questions(merged), ['Qa', 'Qb', 'Qc', 'Qd']);
});

test('Scrolling to the top later adds the earlier turns to the capture', async () => {
  let onScreen = turnBlocks('b', 'c');
  const env = loadContentScript(URL_C, { querySelectorAll: (sel) => (sel === BLOCKS ? onScreen : []) });
  await env.debug.capture();
  onScreen = turnBlocks('a', 'b');
  await env.debug.capture();
  assert.deepEqual(questions(env.storage[KEY].messages), ['Qa', 'Qb', 'Qc']);
  assert.equal(env.storage[KEY].userMessages, 3);
  assert.equal(env.storage[KEY].messageCount, 6);
});

test('A full view that misses saved turns keeps them', async () => {
  const env = loadContentScript(URL_C, {
    initialStorage: { [KEY]: saved('a', 'b', 'c') },
    querySelectorAll: (sel) => (sel === BLOCKS ? turnBlocks('b', 'c') : [])
  });
  await env.debug.capture();
  assert.deepEqual(questions(env.storage[KEY].messages), ['Qa', 'Qb', 'Qc']);
});

test('A full view of an edited chat replaces the old branch', async () => {
  const env = loadContentScript(URL_C, {
    initialStorage: { [KEY]: saved('a', 'b') },
    querySelectorAll: (sel) => (sel === BLOCKS ? turnBlocks('a', 'b2') : [])
  });
  await env.debug.capture();
  assert.deepEqual(questions(env.storage[KEY].messages), ['Qa', 'Qb2']);
});
