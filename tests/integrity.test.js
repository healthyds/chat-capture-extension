'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadContentScript } = require('./harness');
const { parse } = require('./dom');

const url = 'https://chatgpt.com/c/aaaaaaaa';
const key = 'capture_aaaaaaaa_chatgpt';
const pair = (k, answer='OK') => '<article data-turn-key="'+k+'"><div data-user-message-bubble="">Q'+k+
  '</div><div data-response-body="">'+answer+'</div></article>';
const thread = (id, body) => '<div data-chatgpt-conversation-selection-target="'+id+'">'+body+'</div>';
function setup(html, options = {}) {
  let root = parse(html);
  const env = loadContentScript(url, {querySelectorAll: s => root.querySelectorAll(s), ...options});
  env.render = next => { root = parse(next); };
  return env;
}

test('Only the addressed ChatGPT thread survives same-tab navigation and a hidden sibling', async () => {
  const a = thread('aaaaaaaa', pair(1));
  const b = thread('bbbbbbbb', pair(2)+'<div inert="">'+pair(3)+'</div>');
  const env = setup(a+b);
  await env.debug.capture();
  env.window.location.href = 'https://chatgpt.com/';
  await env.debug.capture();
  env.window.location.href = 'https://chatgpt.com/c/bbbbbbbb';
  await env.debug.capture();
  assert.equal(env.storage[key].messageCount, 2);
  assert.equal(env.storage.capture_bbbbbbbb_chatgpt.messageCount, 2);
  assert.equal(env.storage.capture_bbbbbbbb_chatgpt.messages[0].content,'Q2');
});

test('A stale page cannot create a record for the new ID', async () => {
  const env = setup(thread('bbbbbbbb',pair(2)));
  await env.debug.capture();
  assert.equal(env.storage[key], undefined);
});

test('Equal-length changes update the text and identical observations retry a failed write', async () => {
  let fail = true;
  const env = setup(pair(1,'silver'), {failSetFor: k => k === key && fail});
  await env.debug.capture();
  fail = false;
  await env.debug.capture();
  assert.equal(env.storage[key].messages[1].content,'silver');
  env.render(pair(1,'copper'));
  await env.debug.capture();
  assert.equal(env.storage[key].messages[1].content,'copper');
});

test('Separate views stay separate until a common passage proves order',async () => {
  const env = setup(pair(4)+pair(5));
  await env.debug.capture();
  env.render(pair(1)+pair(2));
  await env.debug.capture();
  assert.equal(env.storage[key].fragments.length, 1);
  assert.equal(env.storage[key].coverage, 'partial');
  env.render(pair(2)+pair(3)+pair(4));
  await env.debug.capture();
  assert.deepEqual(env.storage[key].messages.filter(m=>m.role==='user').map(m=>m.content),['Q1','Q2','Q3','Q4','Q5']);
  assert.equal(env.storage[key].fragments, undefined);
  env.render(pair(4)+pair(3));
  await env.debug.capture();
  assert.equal(env.storage[key].coverage, 'conflict');
});

test('Claude row counts, nested markdown, one-character repeats and mismatched container', async () => {
  const row = (i, text) => '<article aria-setsize="4" aria-posinset="'+i+'">'+
    (i%2 ? '<div data-testid="user-message">'+text+'</div>' :
      '<div data-testid="assistant-message"><div data-reply-words=""><p class="standard-markdown">'+text+
      '</p></div><button>Copy</button></div>')+'</article>';
  const a = '<main data-conv-id="aaaaaaaa">'+row(1,'one')+row(2,'1')+row(3,'again');
  let root = parse('<main data-conv-id="bbbbbbbb">'+row(1,'wrong')+'</main>'+a+'</main>');
  const env = loadContentScript('https://claude.ai/chat/aaaaaaaa',{querySelectorAll:s=>root.querySelectorAll(s)});
  await env.debug.capture();
  assert.equal(env.storage.capture_aaaaaaaa_claude.coverage, 'partial');
  root = parse(a+row(4,'1')+'</main>');
  await env.debug.capture();
  const d = env.storage.capture_aaaaaaaa_claude;
  assert.equal(d.coverage,'complete');
  assert.deepEqual(d.messages.map(m=>m.content),['one','1','again','1']);
});

test('ChatGPT preserves the code scrollport and excludes the header', () => {
  const env = setup(pair(1, '<div data-code-block="">Code<div data-code-block-source=""><code>abc\n  def</code></div></div>'));
  assert.equal(env.debug.extract()[1].content, '```\nabc\n  def\n```');
});

// A simulated clock lets a late render have the same number of nodes as
// the old view. Advancing 120 turns should still produce a gap-free run.
function virtual({ reverse=false, interrupt=false, miss=false, navigate=false } = {}) {
  const turns=120, extent=(turns-5)*200, start=reverse ? -extent : 0;
  let now=0, pending=0, position=extent, rendered=extent, writes=0;
  const handlers = {};
  const scroller = {
    clientHeight:1000, scrollHeight:extent+1000, isConnected:true, contains:()=>true,
    get scrollTop(){ return start+position; },
    set scrollTop(x){ writes++; position=x-start; pending=now+500; }
  };
  const owner = { getAttribute:()=> 'aaaaaaaa', querySelector:()=>null };
  const nodes = () => {
    if (now >= pending && !(miss && position===extent-650)) rendered=position;
    return Array.from({length:5},(_,i)=>i+Math.floor(rendered/200)).flatMap(id=>
      [true,false].map(user=>({
        dataset:user ? {userMessageBubble:'true'} : {responseBody:''},
        innerText:(user?'Q':'A')+id,
        parentElement:{closest:()=>null,parentElement:scroller},
        closest:s=> s==='[data-turn-key]' ? {getAttribute:()=>String(id)} :
          s==='[data-chatgpt-conversation-selection-target]' ? owner : null
      }))
    );
  };
  const env=loadContentScript(url, {
    querySelectorAll:s=>s.includes('data-user-message-bubble')?nodes():[],
    configure:ctx=>{
      ctx.window.addEventListener=(name,f)=>{handlers[name]=f;};
      ctx.window.removeEventListener=name=>{delete handlers[name];};
      ctx.getComputedStyle=()=>({overflowY:'scroll',flexDirection:reverse?'column-reverse':'column'});
      ctx.setTimeout=(f,ms)=>{
        now+=ms;
        if(interrupt && now>=1400){handlers.wheel?.();interrupt=false;}
        if(navigate && now>=1400)ctx.window.location.href='https://chatgpt.com/c/bbbbbbbb';
        queueMicrotask(f);
      };
    }
  });
  return {...env,position:()=>position, writes:()=>writes,extent};
}

for (const reverse of [true,false]) {
  test('Passive capture stays still and manual capture joins 120 delayed turns, reverse='+reverse, async()=>{
    const env=virtual({reverse});
    await env.debug.capture();
    assert.equal(env.writes(),0);
    assert.equal(env.storage[key].coverage,'partial');
    await env.debug.capture(true);
    assert.equal(env.position(),env.extent);
    const saved=env.storage[key];
    assert.equal(saved.coverage,'complete');
    assert.deepEqual(saved.messages.map(m=>m.turnKey),Array.from({length:240},(_,i)=>String(i>>1)));
  });
}

test('An interruption leaves the user in control and a retry succeeds',async()=>{
  const env=virtual({interrupt:true});
  await env.debug.capture();
  await env.debug.capture(true);
  assert.notEqual(env.position(),env.extent);
  assert.equal(env.storage[key].coverage,'partial');
  await env.debug.capture(true);
  assert.equal(env.storage[key].coverage,'complete');
});

test('Navigation or a missed viewport cannot commit an incomplete pass',async()=>{
  for (const options of [{miss:true},{navigate:true}]) {
    const env=virtual(options);
    await env.debug.capture(true);
    assert.deepEqual(Object.keys(env.storage),[]);
  }
});

test('A new thread may keep a temporary target but it cannot move to a different URL',async()=>{
  const html='<div data-app-shell-active-page="true">'+thread('local-chatgpt:unique',pair(1))+'</div>';
  const env=setup(html);
  await env.debug.capture();
  assert.equal(env.storage[key], undefined);
  env.window.location.href='https://chatgpt.com/';
  await env.debug.capture();
  for (const temporary of ["local-chatgpt","local-chatgpt:unique","local-chatgpt%3Aunique"]) {
    env.window.location.href="https://chatgpt.com/c/"+temporary;
    assert.equal(env.debug.info().conversationId,null);
    await env.debug.capture();
  }
  env.window.location.href=url;
  await env.debug.capture();
  assert.equal(env.storage[key].messageCount,2);
  env.window.location.href='https://chatgpt.com/c/bbbbbbbb';
  await env.debug.capture();
  assert.equal(env.storage.capture_bbbbbbbb_chatgpt,undefined);
});

function claudeTranscript(missingRow) {
  const count = 120;
  const scroller = { scrollHeight: count*100, clientHeight:1000, scrollTop:11000,
    isConnected:true, contains:()=>true };
  return loadContentScript('https://claude.ai/chat/aaaaaaaa',{
    configure:ctx=>{
      ctx.window.addEventListener=ctx.window.removeEventListener=()=>{};
      ctx.getComputedStyle=()=>({overflowY:'auto',flexDirection:'column'});
      ctx.setTimeout=f=>queueMicrotask(f);
    },
    querySelectorAll:selector=>{
      const first = Math.floor(scroller.scrollTop / 100) + 1;
      const html = Array.from({length:10},(_,i)=>{
        const n = first+i;
        return n===missingRow ? '' :
          '<article aria-posinset="'+n+'" aria-setsize="120">'+
          '<div data-testid="'+(n%2?'user':'assistant')+'-message">Row '+n+'</div></article>';
      }).join('');
      const root = parse('<main data-conv-id="aaaaaaaa">'+html+'</main>');
      root.parentElement=scroller;
      scroller.matches=()=>false;
      return root.querySelectorAll(selector);
    }
  });
}

test('Claude complete pass verifies every row in a virtualized 120-message transcript', async()=>{
  const env = claudeTranscript();
  await env.debug.capture(true);
  const d=env.storage.capture_aaaaaaaa_claude;
  assert.equal(d.coverage,'complete');
  assert.deepEqual(d.messages.map(m=>m.content),Array.from({length:120},(_,i)=>'Row '+(i+1)));
});

test('Claude missing middle row blocks the full pass', async()=>{
  const env=claudeTranscript(47);
  await env.debug.capture(true);
  assert.equal(env.storage.capture_aaaaaaaa_claude,undefined);
});

function growingClaude() {
  let root = parse('');
  const env = loadContentScript('https://claude.ai/chat/aaaaaaaa', {
    querySelectorAll: s => root.querySelectorAll(s)
  });
  return async (first, last, total=last, edited=0, offset=0) => {
    const html = Array.from({length:last-first+1},(_,i)=>{
      const n=first+i;
      return '<article aria-posinset="'+n+'" aria-setsize="'+total+'">'+
        '<div data-testid="'+(n%2?'user':'assistant')+'-message">'+(n===edited?'Edit ':'Row ')+(n+offset)+'</div></article>';
    }).join('');
    root=parse('<main data-conv-id="aaaaaaaa">'+html+'</main>');
    await env.debug.capture();
    return env.storage.capture_aaaaaaaa_claude;
  };
}

test('Claude retains earlier rows as the mounted window starts on an answer', async()=>{
  const show = growingClaude();
  await show(1,12);
  for(const [start,total] of [[10,14],[10,16],[10,18],[10,20],[10,22],
    [19,24],[19,26],[19,28],[19,30],[28,32],[28,34],[28,36],[28,38]]) {
    const d = await show(start,total);
    assert.equal(d.coverage,'complete');
    assert.deepEqual(d.messages.map(m=>m.content),Array.from({length:total},(_,i)=>'Row '+(i+1)));
    assert.ok(d.messages.every((m,i)=>m.index===i && !m.turnKey));
  }
});

test('Claude cold views stay partial until the whole sequence is connected', async()=>{
  const show = growingClaude();
  let d = await show(28,38);
  assert.equal(d.coverage,'partial');
  assert.equal(d.messages[0].content,'Row 29');
  d = await show(1,12,38);
  assert.equal(d.coverage,'partial');
  assert.equal(d.fragments[0][0].content,'Row 29');
  d = await show(10,31,38);
  assert.equal(d.coverage,'complete');
  assert.deepEqual(d.messages.map(m=>m.content),Array.from({length:38},(_,i)=>'Row '+(i+1)));
  assert.equal(d.fragments,undefined);
});

test('Claude detects an increased total even when the visible text did not change', async()=>{
  const show = growingClaude();
  assert.equal((await show(1,12)).coverage,'complete');
  assert.equal((await show(1,12,14)).coverage,'partial');
  assert.equal((await show(9,14)).coverage,'complete');
});

test('Claude refuses to merge mismatching replies at the same position',async()=>{
  const show=growingClaude();
  await show(1,12);
  const d=await show(10,14,14,10);
  assert.equal(d.coverage,'conflict');
  assert.equal(d.messages[9].content,'Row 10');
  assert.equal(d.fragments[0][0].content,'Edit 10');
});

test('Claude does not treat adjacent, disjoint ranges as verified overlap',async()=>{
  const show=growingClaude();
  await show(1,8);
  const d=await show(9,16);
  assert.equal(d.coverage,'partial');
  assert.equal(d.messages.length,8);
  assert.equal(d.fragments[0].length,8);
  assert.equal((await show(7,10,16)).coverage,'complete');
});

test('A pending prompt does not erase evidence of the beginning of a ChatGPT thread',async()=>{
  const env=setup(thread('aaaaaaaa',pair(1)));
  await env.debug.capture();
  assert.equal(env.storage[key].coverage,'complete');
  env.render(thread('aaaaaaaa',pair(1)+'<article data-turn-key="2"><div data-user-message-bubble="">Q2</div></article>'));
  await env.debug.capture();
  assert.equal(env.storage[key].coverage,'partial');
  // Place the first pair outside the mounted window. A scrollable page
  // cannot establish a beginning from this view alone.
  env.render(pair(2));
  await env.debug.capture();
  assert.equal(env.storage[key].coverage,'complete');
  assert.deepEqual(env.storage[key].messages.map(m=>m.content),['Q1','OK','Q2','OK']);
  env.render(pair(5));
  await env.debug.capture();
  assert.equal(env.storage[key].coverage,'partial');
});

function pagedClaude(changeAnswer) {
  let loaded = false;
  const scroller = {
    clientHeight: 1000, scrollTop: 2200, isConnected:true, contains:()=>true,
    get scrollHeight(){return loaded ? 4000 : 3200;}
  };
  return loadContentScript('https://claude.ai/chat/aaaaaaaa',{
    configure:ctx=>{
      ctx.window.addEventListener=ctx.window.removeEventListener=()=>{};
      ctx.getComputedStyle=()=>({overflowY:'auto',flexDirection:'column'});
      ctx.setTimeout=f=>{if(scroller.scrollTop<1000)loaded=true;queueMicrotask(f);};
    },
    querySelectorAll:selector=>{
      const size=loaded?40:32;
      const html=Array.from({length:size},(_,i)=>{
        const row=i+1, n=row+40-size;
        const text=loaded && changeAnswer && n===20 ? 'changed' : 'Row '+n;
        return '<article aria-posinset="'+row+'" aria-setsize="'+size+'">'+
          '<div data-testid="'+(n%2?'user':'assistant')+'-message">'+text+'</div></article>';
      }).join('');
      const root=parse('<main data-conv-id="aaaaaaaa">'+html+'</main>');
      root.parentElement=scroller;
      scroller.matches=()=>false;
      return root.querySelectorAll(selector);
    }
  });
}

test('Claude may initially mount a whole page of 32 rows and then prepend eight more',async()=>{
  const env=pagedClaude(false);
  await env.debug.capture();
  assert.equal(env.storage.capture_aaaaaaaa_claude.coverage,'partial');
  await env.debug.capture(true);
  const d=env.storage.capture_aaaaaaaa_claude;
  assert.equal(d.coverage,'complete');
  assert.deepEqual(d.messages.map(m=>m.content),Array.from({length:40},(_,i)=>'Row '+(i+1)));
});

test('Changed content during pagination cancels the full pass',async()=>{
  const env=pagedClaude(true);
  await env.debug.capture(true);
  assert.equal(env.storage.capture_aaaaaaaa_claude,undefined);
});

test('Claude resumes from a saved 38-row conversation when a new page renumbers its last 32 rows',async()=>{
  const show=growingClaude();
  await show(1,38);
  const opened=await show(22,32,32,0,6);
  assert.equal(opened.messages.length,38);
  const grown=await show(24,34,34,0,6);
  assert.equal(grown.coverage,'complete');
  assert.deepEqual(grown.messages.map(m=>m.content),Array.from({length:40},(_,i)=>'Row '+(i+1)));
});
