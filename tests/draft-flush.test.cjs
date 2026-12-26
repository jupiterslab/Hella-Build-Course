const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = new vm.Script(fs.readFileSync('app.js','utf8'));
const sessionStore = new Map();
let fail=false, writes=[], signouts=0, alerts=[], user='test-user';
const dataStore = new Map();
const sb = {
  auth: {
    onAuthStateChange:()=>{},
    getSession:async()=>({data:{session:{user:{id:user}}}}),
    getUser:async()=>({data:{user:{id:user}}}),
    signOut:async()=>{signouts++;return {error:null};}
  },
  from:(table)=>({
    upsert:async row=>{
      if(fail)return {error:'offline'};
      writes.push(row);
      dataStore.set(row.user_id+':'+row.worksheet_name,{data:row.data,updated_at:row.updated_at});
      return {error:null};
    },
    select:()=>({eq:(column,value)=>({eq:(col,name)=>table==='progress'?Promise.resolve({data:[{module_id:'module-01'}]}):{maybeSingle:async()=>({data:dataStore.get(value+':'+name)||null,error:null})}})})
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
  console.log('PASS: failed draft sync blocks sign-out, same-tab restore, successful sync clears cache, special worksheet flush');
})().catch(e=>{console.error(e);process.exitCode=1});
