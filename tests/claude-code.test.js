'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadContentScript} = require('./harness');
const {parse} = require('./dom');

function setup(prompt, reply, initialStorage = {}) {
  let root;
  function render(body) {
    root=parse('<main data-conv-id="aaaaaaaa"><article aria-posinset="1" aria-setsize="2">'+
      '<div data-testid="user-message">'+prompt+'</div></article>'+
      '<article aria-posinset="2" aria-setsize="2"><div data-testid="assistant-message">'+
      '<div data-reply-words="">'+body+'</div></div></article></main>');
    for (const el of root.querySelectorAll('[data-display]')) {
      el.isConnected=true;
      el.checkVisibility=()=>false;
    }
  }
  render(reply);
  const env=loadContentScript('https://claude.ai/chat/aaaaaaaa',{
    initialStorage,
    configure(ctx) {
      ctx.getComputedStyle=el=>({display:el.dataset.display || 'block'});
    },
    querySelectorAll:s=>root.querySelectorAll(s)
  });
  return {render,debug:env.debug,read:()=>env.storage.capture_aaaaaaaa_claude};
}

test('Claude formatted prompts retain ordered markers and labelled source next to plain text',()=>{
  const user='<p>Create the directory</p><pre><code class="language-bash">example first\nexample second</code></pre>'+
    '<ol start="3"><li>Check</li><li>Finish</li></ol>';
  assert.equal(setup(user,'OK').debug.extract()[0].content,
    'Create the directory\n\n```bash\nexample first\nexample second\n```\n\n3. Check\n4. Finish');
  assert.equal(setup('<p>Keep    these\n    spaces</p>','OK').debug.extract()[0].content,
    'Keep    these\n    spaces');
});

test('Visible Claude code inside display:contents keeps highlighted lines and excludes controls',async()=>{
  const block='<pre><code class="language-bash"><span data-display="contents">'+
    '<span># Setup</span>\n<span>example first</span>\n\n<span>example second</span>'+
    '<span hidden>private</span><button>Copy</button><span data-display="none">hidden</span>'+
    '<span class="line-number">123</span></span></code></pre>';
  const env=setup('test','<p>Usage</p>'+block);
  await env.debug.capture(true);
  assert.equal(env.read().coverage,'complete');
  assert.equal(env.read().messages[1].content,'Usage\n\n```bash\n# Setup\nexample first\n\nexample second\n```');
});

test('An unloaded Claude block cannot become a complete save or replace a better one',async()=>{
  const lazy='<p>Usage</p><pre><code class="language-bash"></code></pre>';
  const env=setup('test',lazy);
  await env.debug.capture();
  await env.debug.capture(true);
  assert.equal(env.read(),undefined);
  env.render(lazy.replace('</code>','example first</code>'));
  await env.debug.capture();
  const saved=JSON.stringify(env.read());
  assert.equal(env.read().coverage,'complete');
  env.render(lazy);
  await env.debug.capture(true);
  await env.debug.capture();
  assert.equal(JSON.stringify(env.read()),saved);
});

test('An explicit repeat can repair a previous empty fenced block under the same Claude ID',async()=>{
  const key='capture_aaaaaaaa_claude';
  const old={coverage:'complete',conversationId:'aaaaaaaa',messages:[
    {role:'user',content:'test'},{role:'assistant',content:'Usage\n\n```bash\n\n```'}]};
  const env=setup('test','<p>Usage</p><pre><code class="language-bash">example first</code></pre>',{[key]:old});
  await env.debug.capture(true);
  assert.equal(env.read().coverage,'complete');
  assert.equal(env.read().conversationId,old.conversationId);
  assert.equal(env.read().messages[1].content,'Usage\n\n```bash\nexample first\n```');
});
