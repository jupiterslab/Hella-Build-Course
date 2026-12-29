const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = new vm.Script(fs.readFileSync('app.js','utf8'));
const sessionStore = new Map();
let fail=false, authOffline=false, readFail=false, writes=[], signouts=0, alerts=[], user='test-user';
const dataStore = new Map();
const sb = {
  auth: {
    onAuthStateChange:()=>{},
    getSession:async()=>({data:{session:{user:{id:user}}}}),
    getUser:async()=>authOffline?({data:{user:null},error:new Error('Network request failed')}):({data:{user:{id:user}},error:null}),
    signOut:async()=>{signouts++;return {error:null};}
  },
  from:(table)=>({
    upsert:async row=>{
      if(fail)return {error:'offline'};
      writes.push(row);
      dataStore.set(row.user_id+':'+row.worksheet_name,{data:row.data,updated_at:row.updated_at});
      return {error:null};
    },
    select:()=>({eq:(column,value)=>({eq:(col,name)=>table==='progress'?Promise.resolve({data:[{module_id:'module-01'}]}):{maybeSingle:async()=>readFail?({data:null,error:new Error('Network request failed')}):({data:dataStore.get(value+':'+name)||null,error:null})}})})
  })
};
const storage={getItem:k=>sessionStore.get(k)||null,setItem:(k,v)=>sessionStore.set(k,v),removeItem:k=>sessionStore.delete(k)};
function browser(page){
  const url=new URL('https://example.com/'+page);
  const listeners={};
  const window={location:{pathname:url.pathname,href:url.href,hash:'',search:'',replace:x=>{window.location.href=x}},addEventListener:(k,f)=>listeners[k]=f};
  const ctx=vm.createContext({supabase:{createClient:()=>sb},URL,URLSearchParams,window,sessionStorage:storage,localStorage:storage,alert:x=>alerts.push(x),setTimeout:()=>1,clearTimeout:()=>{},console});
  script.runInContext(ctx);
  return {run:s=>vm.runInContext(s,ctx),window,listeners};
}
(async()=>{
  let a=browser('module1.html');
  await a.run('requireAuth()');
  a.run("var answer='Draft answer'; function collect(){return {answer}}; async function doSave(){return saveWorksheet('harvest-matrix',collect())}");
  a.run('hbCacheCurrentDraft()');
  fail=true;
  assert.equal(await a.run('hbFlushCurrentDraft()'),false);
  assert.equal(a.run('hbDraftDirty'),true);
  await a.run('signOut()');
  assert.equal(signouts,0);
  let b=browser('module1.html');
  await b.run('requireAuth()');
  assert.equal((await b.run("loadWorksheet('harvest-matrix')")).answer,'Draft answer');
  b.run("function collect(){return {answer:'Draft answer'}}; async function doSave(){return saveWorksheet('harvest-matrix',collect())}");
  fail=false;
  assert.equal(await b.run('hbFlushCurrentDraft()'),true);
  assert.equal(b.run('hbDraftDirty'),false);
  assert.equal(sessionStore.has('hella-build:draft:v1:test-user:harvest-matrix'),false);
  assert.equal(writes.length,1);
  let c=browser('module2.html');
  await c.run('requireAuth()');
  c.run("hbSpecialDraft={dirty:()=>true,flush:async()=>false}");
  await c.run('signOut()');
  assert.equal(signouts,0);
  c.run("hbSpecialDraft={dirty:()=>true,flush:async()=>true}");
  await c.run('signOut()');
  assert.equal(signouts,1);
  assert.match(c.window.location.href,/login.html/);
  let d=browser('module1.html');
  await d.run('requireAuth()');
  d.run("function collect(){return {answer:'Auth service outage'}}; async function doSave(){return saveWorksheet('harvest-matrix',collect())}");
  d.run('hbCacheCurrentDraft()');
  authOffline=true;
  const authFailure=await d.run("saveWorksheet('harvest-matrix',{answer:'Auth service outage'})");
  assert.ok(authFailure.error);
  assert.equal(d.run('hbDraftDirty'),true);
  const draftKey='hella-build:draft:v1:test-user:harvest-matrix';
  assert.equal(JSON.parse(sessionStore.get(draftKey)).data.answer,'Auth service outage');
  readFail=true;
  assert.equal((await d.run("loadWorksheet('harvest-matrix')")).answer,'Auth service outage');
  readFail=false;authOffline=false;fail=false;
  assert.equal(await d.run('hbFlushCurrentDraft()'),true);
  assert.equal(d.run('hbDraftDirty'),false);
  console.log('PASS: offline worksheet sync blocks sign-out, same-tab restore, auth-outage caching, API-outage recovery, and retry sync');
})().catch(e=>{console.error(e);process.exitCode=1});
