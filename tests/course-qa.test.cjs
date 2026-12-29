const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const script = new vm.Script(fs.readFileSync('app.js','utf8'));
const store = new Map();
const storage = {getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
function browser(page, done) {
  const url=new URL('https://example.com/'+page);
  const redirects=[];
  const listeners={};
  let auth;
  const client={auth:{onAuthStateChange:fn=>{auth=fn},getSession:async()=>({data:{session:{user:{id:'test'}}}}),getUser:async()=>({data:{user:{id:'test'}}})},
  from:()=>({select:()=>({eq:()=>({eq:async()=>({data:done.map(module_id=>({module_id})),error:null})})})})};
  const context=vm.createContext({supabase:{createClient:()=>client},URL,URLSearchParams,localStorage:storage,sessionStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},window:{location:{href:url.href,pathname:url.pathname,search:'',hash:'',replace:x=>redirects.push(x)},addEventListener:(name,fn)=>listeners[name]=fn},alert:()=>{},setTimeout});
  script.runInContext(context);
  return {run:s=>vm.runInContext(s,context),redirects,listeners,recover:()=>auth('PASSWORD_RECOVERY')};
}
(async()=>{
  let a=browser('module2.html',[]); assert.equal(await a.run('requireAuth()'),null); assert.match(a.redirects[0],/orientation.html/);
  a=browser('module2.html',['module-01']); assert.equal(await a.run('requireAuth()'),null); assert.match(a.redirects[0],/orientation.html/);
  a=browser('module2.html',['module-00','module-01']); assert.ok(await a.run('requireAuth()'));
  assert.equal(await a.run("hbResumeDestination('test')"),'module2.html');
  const b=browser('module1.html',['module-00']); a.recover(); b.listeners.storage({key:'hella-build:recovery-pending',newValue:'1'});
  assert.match(b.redirects[0],/reset-password.html/); assert.equal(await b.run('requireAuth()'),null);
  a.run('hbClearRecoveryPending()');
  assert.ok(await b.run('requireAuth()'));
  assert.equal(a.run("hbCanEnter('orientation.html',[])"),true);
  assert.equal(a.run("hbCanEnter('module1.html',[])"),false);
  assert.equal(a.run("hbCanEnter('module1.html',['module-00'])"),true);
  assert.equal(a.run("hbCanEnter('module4.html',['module-02'])"),false);
  assert.equal(a.run("hbCanEnter('module4.html',['module-03'])"),false);
  assert.equal(a.run("hbCanEnter('module4.html',['module-00','module-01','module-02','module-03'])"),true);
  console.log('PASS: prerequisite checks, resume destination and cross-tab recovery routing');
})().catch(e=>{console.error(e);process.exitCode=1});
