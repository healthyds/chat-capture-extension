'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

function popup(chats, confirmExport=false) {
  const entries={},downloads=[],warnings=[];
  let reads=0;
  const button=id=>entries[id] ||= {style:{},addEventListener(name,cb){this[name]=cb;}};
  const captures=Object.fromEntries(chats.map((c,i)=>['capture_'+i,c]));
  const context={Blob,URL, setInterval(){}, setTimeout:cb=>cb(),
    document:{getElementById:button,body:{appendChild(){}},
      createElement:()=>({style:{},click(){downloads.push(this.download);},remove(){}})},
    confirm:m=>{warnings.push(m);return confirmExport;},
    chrome:{permissions:{getAll:async()=>({})},
      storage:{local:{get:async()=>captures}},
      tabs:{query:async()=>[{id:1}],sendMessage:async(id,m)=>m.type==='CAPTURE_STATUS'
        ? {id:'aaaaaaaa',saved:++reads,count:84,coverage:'complete'} : null}}
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','popup.js'),'utf8'),context);
  return {context,button,downloads,warnings};
}

test('Reopening is restricted to a permanent provider ID',()=>{
  const {context}=popup([]);
  const c={platform:'chatgpt',conversationId:'aaaaaaaa',url:'https://example.invalid/?token=x'};
  assert.equal(context.recoveryUrl(c),'https://chatgpt.com/c/aaaaaaaa');
  assert.equal(context.recoveryUrl({...c,platform:'claude'}),'https://claude.ai/chat/aaaaaaaa');
  for(const conversationId of ['local-chatgpt','../other','anything/foo','<script>',null])
    assert.equal(context.recoveryUrl({...c,conversationId}),null);
  assert.equal(context.recoveryUrl({...c,platform:'unknown'}),null);
});

test('Pending replies and gaps warn before export and allow a backup',async()=>{
  for(const allowed of [true,false]){
    const {context,button,downloads,warnings}=popup([
      {platform:'claude',conversationId:'aaaaaaaa',coverage:'partial',pendingSince:'2026-12-22'},
      {platform:'chatgpt',conversationId:'bbbbbbbb',coverage:'partial',fragments:[[]]}],allowed);
    await context.loadCaptures();
    const html=button('captures').innerHTML;
    assert.match(html,/Reply pending/);
    assert.match(html,/History gap/);
    assert.match(html,/Last complete save/);
    await button('export').click();
    assert.match(warnings[0],/^2 chat/);
    assert.equal(downloads.length,Number(allowed));
  }
});

test('Manual failure reports passive recovery separately',async()=>{
  const {button}=popup([]);
  const b=button('captureFull');
  await b.click({currentTarget:b});
  assert.match(button('fullStatus').textContent,/Full pass stopped. Passive capture saved 84/);
  assert.equal(b.disabled,false);
});

for(const yes of [false,true]) test('Claude start confirmation, user accepts = '+yes,async()=>{
  const {context,button,warnings}=popup([],yes);
  const blocked={reason:'boundary',id:'aaaaaaaa',count:32,first:'Original question?'};
  let calls=0;
  context.chrome.tabs.sendMessage=async(id,m)=>{
    if(m.type==='CAPTURE_STATUS')return {id:blocked.id};
    if(!calls++)return blocked;
    assert.equal(m.confirmation,blocked);
    return {coverage:'complete',count:32};
  };
  const b=button('captureFull');
  await b.click({currentTarget:b});
  assert.equal(calls,yes?2:1);
  assert.match(warnings[0],/Original question/);
  assert.match(button('fullStatus').textContent,yes?/Verified and saved 32/:/Previous save kept/);
});
