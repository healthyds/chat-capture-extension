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

test('Missing Claude tail is retained without reassigning local page numbers',async()=>{
  const show=growingClaude();
  const first=await show(1,62);
  const gap=await show(25,32,32,0,38);
  assert.equal(gap.coverage,'partial');
  assert.equal(gap.lastCompleteAt,first.capturedAt);
  assert.deepEqual(gap.messages,first.messages);
  assert.equal(gap.unplaced[0][0].content,'Row 63');
  assert.equal((await show(1,62)).coverage,'partial');
  const bridged=await show(38,64,64,0,6);
  assert.equal(bridged.coverage,'complete');
  assert.equal(bridged.unplaced,undefined);
  assert.deepEqual(bridged.messages.map(m=>m.content),Array.from({length:70},(_,i)=>'Row '+(i+1)));
});

test('A Claude prompt survives closing before the streaming answer finishes',async()=>{
  const rows=(n,stream)=>parse('<main data-conv-id="aaaaaaaa">'+Array.from({length:n},(_,i)=>
    '<article aria-posinset="'+(i+1)+'" aria-setsize="'+n+'"><div data-testid="'+(i%2?'assistant':'user')+
    '-message"'+(i===3&&stream?' data-is-streaming="true"':'')+'>Row '+(i+1)+'</div></article>').join('')+'</main>');
  let root=rows(2);
  const env=loadContentScript('https://claude.ai/chat/aaaaaaaa',{querySelectorAll:s=>root.querySelectorAll(s)});
  await env.debug.capture();
  const key='capture_aaaaaaaa_claude';
  const last=env.storage[key].capturedAt;
  root=rows(4,true);
  await env.debug.capture();
  assert.ok(env.storage[key].pendingSince);
  assert.equal(env.storage[key].coverage,'partial');
  assert.equal(env.storage[key].lastCompleteAt,last);
  assert.equal(env.storage[key].messageCount,3);
  root=rows(4,false);
  await env.debug.capture();
  assert.equal(env.storage[key].pendingSince,undefined);
  assert.equal(env.storage[key].coverage,'complete');
});

test('Early ChatGPT check saves only the prompt and clears it on completion',async()=>{
  let mutate;
  const callbacks=[];
  const env=setup(thread('aaaaaaaa',pair(1)),{configure:ctx=>{
    ctx.MutationObserver=class{constructor(cb){mutate=cb;}observe(){}};
    ctx.setTimeout=(cb,ms)=>{ callbacks.push([cb,ms]);return callbacks.length; };
  }});
  await env.debug.capture();
  const last=env.storage[key].capturedAt;
  env.render(thread('aaaaaaaa',pair(1)+'<article data-turn-key="2"><div data-user-message-bubble="">Q2</div></article>'));
  mutate();
  callbacks.find(x=>x[1]===150)[0]();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(env.storage[key].pendingSince);
  assert.equal(env.storage[key].lastCompleteAt,last);
  assert.equal(env.storage[key].messageCount,3);
  env.render(thread('aaaaaaaa',pair(1)+pair(2)));
  await env.debug.capture();
  assert.equal(env.storage[key].pendingSince,undefined);
  assert.equal(env.storage[key].coverage,'complete');
});

test('A sparse Claude view alone cannot prove completeness',async()=>{
  const env=claudeTranscript(73);
  await env.debug.capture(true);
  assert.equal(env.storage.capture_aaaaaaaa_claude,undefined);
});

test('Claude retries a stale row count and ignores the blank answer placeholder',async()=>{
  let mutate, root;
  const timers=[];
  const page=(size,pending)=>parse('<main data-conv-id="aaaaaaaa">'+['one','two','three',pending?'':'four'].map((text,i)=>
    '<article aria-posinset="'+(i+1)+'" aria-setsize="'+size+'"><div data-testid="'+(i%2?'assistant':'user')+'-message">'+text+'</div></article>'
  ).join('')+'</main>');
  root=page(2,true);
  const env=loadContentScript('https://claude.ai/chat/aaaaaaaa',{querySelectorAll:s=>root.querySelectorAll(s),
    configure:ctx=>{
      ctx.MutationObserver=class{constructor(cb){mutate=cb;} observe(){}};
      ctx.setTimeout=(cb,ms)=>{timers.push([cb,ms]);return timers.length;};
    }});
  mutate();
  timers.find(x=>x[1]===150)[0]();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.storage.capture_aaaaaaaa_claude,undefined);
  root=page(4,true);
  timers.find(x=>x[1]===480)[0]();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.storage.capture_aaaaaaaa_claude.messageCount,3);
  assert.ok(env.storage.capture_aaaaaaaa_claude.pendingSince);
  root=page(4,false);
  await env.debug.capture();
  assert.equal(env.storage.capture_aaaaaaaa_claude.coverage,'complete');
});

test('Claude full sweep can use sparse windows with two overlapping prepends',async()=>{
  let count=32;
  const scroller={clientHeight:1000,scrollTop:2200,isConnected:true,contains:()=>true,
    get scrollHeight(){return count*100;}};
  const env=loadContentScript('https://claude.ai/chat/aaaaaaaa',{
    configure:ctx=>{
      ctx.window.addEventListener=ctx.window.removeEventListener=()=>{};
      ctx.getComputedStyle=()=>({overflowY:'auto',flexDirection:'column'});
      ctx.setTimeout=f=>{
        if(scroller.scrollTop<600 && count<74){
          const next=Math.min(count+32,74);
          scroller.scrollTop+=(next-count)*100;
          count=next;
        }
        queueMicrotask(f);
      };
    },
    querySelectorAll:s=>{
      const start=Math.floor(scroller.scrollTop/100)+1;
      const html=Array.from({length:count},(_,i)=>{
        const n=i+1;
        if(n<count-2 && (n<start || n>start+12))return '';
        return '<article aria-posinset="'+n+'" aria-setsize="'+count+'"><div data-testid="'+
          (n%2?'user':'assistant')+'-message">Row '+(n+74-count)+'</div></article>';
      }).join('');
      const root=parse('<main data-conv-id="aaaaaaaa">'+html+'</main>');
      root.parentElement=scroller;scroller.matches=()=>false;
      return root.querySelectorAll(s);
    }
  });
  await env.debug.capture(true);
  assert.deepEqual(env.storage.capture_aaaaaaaa_claude.messages.map(m=>m.content),Array.from({length:74},(_,i)=>'Row '+(i+1)));
});

test('A tall Claude reply leaves one confirmed answer at the local end',async()=>{
  const show=growingClaude();
  await show(1,94); // A known start before the exact page boundary.
  await show(1,96);
  await show(29,38,38,0,58);
  const prompt=await show(38,39,40,0,58);
  assert.equal(prompt.messages.length,97);
  assert.ok(prompt.pendingSince);
  const full=await show(38,40,40,0,58);
  assert.equal(full.coverage,'complete');
  assert.deepEqual(full.messages.map(m=>m.content),Array.from({length:98},(_,i)=>'Row '+(i+1)));
});

test('One overlapping answer on a different Claude page cannot close a gap',async()=>{
  const show=growingClaude();
  await show(1,94); // A known start before the exact page boundary.
  await show(1,96);
  const d=await show(38,40,40,0,58);
  assert.equal(d.coverage,'partial');
  assert.equal(d.messages.length,96);
  assert.equal(d.unplaced.length,1);
  assert.equal(d.unplaced[0].at(-1).content,'Row 98');
});

function boundaryClaude() {
  let root;
  const env=loadContentScript('https://claude.ai/chat/aaaaaaaa',{
    querySelectorAll:s=>root.querySelectorAll(s)
  });
  const mount=(count,changed=false)=>{
    root=parse('<main data-conv-id="aaaaaaaa">'+Array.from({length:count},(_,i)=>
      '<article aria-posinset="'+(i+1)+'" aria-setsize="'+count+'"><div data-testid="'+
      (i%2?'assistant':'user')+'-message">'+(changed && !i?'Edit ':'Row ')+(i+1)+'</div></article>'
    ).join('')+'</main>');
  };
  return {mount,save:env.debug.capture,get:()=>env.storage.capture_aaaaaaaa_claude};
}

for(const n of [32,64,96]) test('Claude requires evidence at '+n+' rows, including on a full mount',async()=>{
  const {mount,save,get}=boundaryClaude();
  mount(n);
  await save();
  assert.equal(get().coverage,'partial');
  assert.equal(get().claudeRows.uncertain,true);
  const blocked=await save(true);
  assert.equal(blocked.reason,'boundary');
  assert.equal(blocked.count,n);
  assert.equal(get().coverage,'partial');
  await save(true,false,blocked);
  assert.equal(get().coverage,'complete');
  assert.equal(get().claudeRows.startProof,true);
  assert.equal((await save(true)).coverage,'complete');
  mount(n+2);
  await save();
  assert.equal(get().coverage,'complete');
});

test('A Claude confirmation is specific to the first prompt, count and ID',async()=>{
  const {mount,save,get}=boundaryClaude();
  mount(32);
  const blocked=await save(true);
  await save(true,false,{...blocked,id:'bbbbbbbb'});
  assert.equal(get(),undefined);
  mount(32,true);
  assert.equal((await save(true,false,blocked)).reason,'changed');
  for(const size of [34,64]){
    mount(size);
    assert.equal((await save(true,false,blocked)).reason,'changed');
  }
  assert.equal(get(),undefined);
});

test('Adding a new turn to an unverified Claude page does not prove its beginning',async()=>{
  const {mount,save,get}=boundaryClaude();
  mount(32);
  await save();
  mount(34);
  await save();
  assert.equal(get().coverage,'partial');
  assert.equal((await save(true)).reason,'boundary');
});

test('A shorter Claude mount cannot replace previously verified history',async()=>{
  const {mount,save,get}=boundaryClaude();
  mount(62);
  await save(true);
  const before=get();
  for(const n of [32,20]){
    mount(n);
    await save();
    assert.equal((await save(true)).reason,'shorter');
    assert.deepEqual(get(),before);
  }
});

test('An older page-sized complete record does not provide its own start proof',async()=>{
  const {mount,save,get}=boundaryClaude();
  mount(32);
  await save();
  get().coverage='complete';
  delete get().claudeRows;
  assert.equal((await save(true)).reason,'boundary');
});
