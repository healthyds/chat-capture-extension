'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadContentScript} = require('./harness');
const {parse} = require('./dom');
const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const base='https://www.openevidence.com/ask/';
const key='capture_'+a+'_openevidence';

function load(html, url=base+a+'?private=test#fragment') {
  let root = parse(html);
  const env = loadContentScript(url, {
    querySelectorAll: s=>root.querySelectorAll(s),
    configure(ctx) {
      ctx.document.querySelector=s=>root.querySelector(s);
      ctx.document.body=root;
    }
  });
  env.update=html=>{ root=parse(html); };
  return env;
}

test('canonical OpenEvidence routes only',()=>{
  const env=load('');
  const id=url=>env.debug.idFromUrl(url,'openevidence');
  assert.equal(id(base+a+'/?s=private#history'),a);
  assert.equal(env.debug.info().platform,'openevidence');
  for (const url of [base+'new', base, base+a+'/more', base+'aa11',
       'https://www.openevidence.com/?id='+a, base.replace('https:','http:')+a,
       base.replace('.com','.com.other.test')+a, base.replace('www.','name@www.')+a]) {
    assert.equal(id(url),null,url);
  }
});

test('no generic copy button fallback for a missing OpenEvidence question',async()=>{
  const env=load('<article><button aria-label="Copy answer"></button>Only the answer to the question was found.</article>');
  await env.debug.capture();
  assert.deepEqual(Object.keys(env.storage),[]);
});

test('no capture on an invalid or unsaved route',async()=>{
  const env=load('<div data-testid="question">Question</div>',base+'new');
  await env.debug.capture();
  assert.deepEqual(Object.keys(env.storage),[]);
});
