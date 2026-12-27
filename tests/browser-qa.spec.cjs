const {test, expect} = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
let server, base;
test.beforeAll(async () => {
  server = http.createServer((req,res) => {
    const relative = new URL(req.url,'http://localhost').pathname.slice(1);
    const full = path.resolve(relative || 'index.html');
    if (!full.startsWith(process.cwd()+path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {res.writeHead(404);res.end();return;}
    const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp'}[path.extname(full)]||'application/octet-stream';
    res.writeHead(200,{'Content-Type':mime});fs.createReadStream(full).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+server.address().port;
});
test.afterAll(async()=>{if(server)await new Promise(resolve=>server.close(resolve));});
const harvest={primary:'Systems analysis',rows:[{a:'Business analyst',b:'Mapped workflows',c:'Systems analysis, Documentation, systems analysis',d:'Reduce process errors'}]};
const mockScript = String.raw`
(() => {
  const prefix='hb-test:';
  const user={id:'synthetic-student',email:'student@example.invalid',user_metadata:{full_name:'QA Student'}};
  const get=(key,fallback)=>JSON.parse(localStorage.getItem(prefix+key)||JSON.stringify(fallback));
  const put=(key,value)=>localStorage.setItem(prefix+key,JSON.stringify(value));
  const session=()=>get('signed-in',true)?{user}:null;
  const handlers=[];
  const fire=(event)=>handlers.forEach(fn=>fn(event,session()));
  window.supabase={createClient:()=>({
    auth:{
      onAuthStateChange:fn=>{handlers.push(fn);return {data:{subscription:{unsubscribe(){}}}};},
      getSession:async()=>({data:{session:session()}}),
      getUser:async()=>({data:{user:session()?.user||null},error:null}),
      signInWithPassword:async()=>{put('signed-in',true);return {error:null};},
      signOut:async()=>{put('signed-in',false);fire('SIGNED_OUT');return {error:null};},
      resetPasswordForEmail:async(email,options)=>{put('recovery-request',{email,redirectTo:options.redirectTo});return {error:null};},
      updateUser:async({password})=>{put('password-changed',Boolean(password));return {error:null};}
    },
    from:table=>{
      const filters={};
      const q={
        select:()=>q,
        eq:(key,value)=>{filters[key]=value;return q;},
        maybeSingle:async()=>({data:get('worksheets',{})[filters.worksheet_name]||null,error:null}),
        single:async()=>q.maybeSingle(),
        then:(resolve,reject)=>Promise.resolve({data:get('progress',[]).map(module_id=>({module_id,completed:true})),error:null}).then(resolve,reject),
        upsert:async row=>{
          if(get('fail-writes',false))return {error:{message:'Synthetic offline failure'}};
          if(table==='worksheets'){const rows=get('worksheets',{});rows[row.worksheet_name]={data:row.data,updated_at:row.updated_at};put('worksheets',rows);}
          if(table==='progress')put('progress',[...new Set([...get('progress',[]),row.module_id])]);
          return {error:null};
        }
      };return q;
    }
  })};
  if(new URLSearchParams(location.search).get('mock-recovery')==='1')addEventListener('DOMContentLoaded',()=>fire('PASSWORD_RECOVERY'));
})();`;
async function setup(page,{done=['module-00','module-01'],worksheets={'harvest-matrix':{data:harvest,updated_at:'2026-01-01T00:00:00Z'}},signedIn=true}={}){
  // Block ALL external network calls. The real Supabase project is never contacted.
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(base+'/'))return route.continue();
    if(url.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:mockScript});
    return route.abort();
  });
  await page.addInitScript(({done,worksheets,signedIn})=>{
    if(localStorage.getItem('hb-test:initialized'))return;
    localStorage.setItem('hb-test:initialized','1');
    localStorage.setItem('hb-test:progress',JSON.stringify(done));
    localStorage.setItem('hb-test:worksheets',JSON.stringify(worksheets));
    localStorage.setItem('hb-test:signed-in',JSON.stringify(signedIn));
  },{done,worksheets,signedIn});
}
test('real DOM: locked direct URL and keyboard link; reuse Module 1 skills and complete Module 2',async({page})=>{
  await setup(page);
  await page.goto(base+'/module4.html');
  await expect(page).toHaveURL(/module2\.html$/);
  await expect(page.locator('#guided-work')).toBeVisible();
  await expect(page.locator('#next-btn')).not.toHaveAttribute('href',/./);
  await expect(page.locator('#next-btn')).toHaveAttribute('tabindex','-1');
  await expect(page.locator('#lead option')).toHaveCount(2);
  await expect(page.locator('#lead')).toHaveValue('Systems analysis');
  await expect(page.locator('#support')).toHaveValue('Documentation');
  await page.locator('#audience').fill('Independent founders');
  await page.locator('#result').fill('Improve their workflow');
  await page.locator('#confirm-stack').click();
  await expect(page.locator('#stack-status')).toContainText('Module 2 complete');
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module3.html');
  await page.locator('#next-btn').click();
  await expect(page).toHaveURL(/module3\.html$/);
  await expect(page.locator('#pos-who')).toHaveValue('Independent founders');
  await expect(page.locator('#pos-outcome')).toHaveValue('Improve their workflow');
  await page.locator('.btn-back').click();
  await expect(page.locator('#audience')).toHaveValue('Independent founders');
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module3.html');
});
test('real DOM: failed autosave blocks Back, refresh restores draft, retry syncs',async({page})=>{
  await setup(page);
  await page.goto(base+'/module2.html');
  await expect(page.locator('#guided-work')).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','true'));
  await page.locator('#audience').fill('Unsynced audience');
  await page.locator('.btn-back').click();
  await expect(page.locator('#stack-status')).toContainText('could not sync');
  await expect(page).toHaveURL(/module2\.html$/);
  page.on('dialog',dialog=>dialog.accept());
  await page.reload();
  await expect(page.locator('#audience')).toHaveValue('Unsynced audience');
  await expect(page.locator('#retry-stack')).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','false'));
  await page.locator('#retry-stack').click();
  await expect(page.locator('#stack-status')).toHaveText('Draft saved.');
  await page.locator('.btn-back').click();
  await expect(page).toHaveURL(/module1\.html$/);
});
test('real DOM: older Module 2 draft does not replace newer account data',async({page})=>{
  const saved={guidedStack:{lead:'Systems analysis',support:'Documentation',audience:'Newer server answer',result:'Fewer errors'}};
  await setup(page,{worksheets:{'harvest-matrix':{data:harvest},'skill-stack-builder':{data:saved,updated_at:'2026-12-25T12:00:00Z'}}});
  await page.addInitScript(()=>sessionStorage.setItem('hella-build:stack-draft:synthetic-student',JSON.stringify({guidedStack:{lead:'Systems analysis',support:'Documentation',audience:'Stale answer',result:'Old outcome'},at:Date.parse('2026-12-24T12:00:00Z')})));
  await page.goto(base+'/module2.html');
  await expect(page.locator('#audience')).toHaveValue('Newer server answer');
  expect(await page.evaluate(()=>sessionStorage.getItem('hella-build:stack-draft:synthetic-student'))).toBeNull();
});
test('real DOM: password recovery entry, mismatch and successful mock password update',async({page})=>{
  await setup(page,{signedIn:false});
  await page.goto(base+'/login.html');
  await page.locator('#signin-email').fill('student@example.invalid');
  await page.getByText('Forgot password?').click();
  await expect(page.locator('#auth-alert')).toContainText('password reset link');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('hb-test:recovery-request')).redirectTo)).toMatch(/reset-password\.html\?recovery=1$/);
  await page.evaluate(()=>localStorage.setItem('hb-test:signed-in','true'));
  await page.goto(base+'/reset-password.html?recovery=1&mock-recovery=1');
  await expect(page.locator('#reset-form')).toBeVisible();
  await page.locator('#new-password').fill('Test-password-only-123');
  await page.locator('#confirm-password').fill('Different-password-123');
  await page.locator('#reset-submit').click();
  await expect(page.locator('#reset-status')).toContainText('Passwords do not match');
  await page.locator('#confirm-password').fill('Test-password-only-123');
  await page.locator('#reset-submit').click();
  await expect(page.locator('#reset-status')).toContainText('Password updated');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('hb-test:signed-in')))).toBe(false);
});

test('private-device opt-in: unsynced Module 2 draft survives closing the tab and clears after sync',async({page,context})=>{
  await setup(page);
  await page.goto(base+'/module2.html');
  await expect(page.locator('#guided-work')).toBeVisible();
  const key='hella-build:durable:hella-build:stack-draft:synthetic-student';
  await expect(page.locator('#hb-durable-draft-optin')).not.toBeChecked();
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','true'));
  await page.locator('#audience').fill('No persistent consent');
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  await page.locator('#hb-durable-draft-optin').check();
  await page.locator('#audience').fill('Recovered after closing');
  await expect.poll(()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.guidedStack.audience,key)).toBe('Recovered after closing');
  await page.close();
  const fresh=await context.newPage();
  await setup(fresh);
  await fresh.goto(base+'/module2.html');
  await expect(fresh.locator('#audience')).toHaveValue('Recovered after closing');
  await expect(fresh.locator('#retry-stack')).toBeVisible();
  await fresh.evaluate(()=>localStorage.setItem('hb-test:fail-writes','false'));
  await fresh.locator('#retry-stack').click();
  await expect(fresh.locator('#stack-status')).toHaveText('Draft saved.');
  expect(await fresh.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
});
test('private-device opt-out removes persistent copy, preserving same-tab draft',async({page})=>{
  await setup(page);
  await page.goto(base+'/module2.html');
  await expect(page.locator('#guided-work')).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','true'));
  const key='hella-build:durable:hella-build:stack-draft:synthetic-student';
  await page.locator('#hb-durable-draft-optin').check();
  await page.locator('#audience').fill('Private test');
  await expect.poll(()=>page.evaluate(k=>!!localStorage.getItem(k),key)).toBe(true);
  await page.locator('#hb-durable-draft-optin').uncheck();
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('hella-build:stack-draft:synthetic-student')).guidedStack.audience)).toBe('Private test');
});

test('Module 1 cannot unlock a dead-end stack and recognizes distinct skills',async({page})=>{
  await setup(page,{done:['module-00'],worksheets:{}});
  await page.goto(base+'/module1.html');
  await page.getByRole('button',{name:'Add experience manually',exact:true}).click();
  await page.locator('#experience-role').fill('Business analyst');
  await page.locator('#experience-work').fill('Documented workflows');
  await page.locator('#experience-skill').fill('systems analysis; SYSTEMS ANALYSIS');
  await page.getByRole('button',{name:'Add to matrix',exact:true}).click();
  await expect(page.locator('.experience-status')).toHaveText('Added to your matrix.');
  await page.locator('.matrix-details > summary').click();
  await page.locator('.harvest-next > summary').click();
  await page.locator('#primary-skill').fill('Systems analysis');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#alert-complete')).toContainText('two different skills');
  await expect(page.locator('#next-btn')).not.toHaveAttribute('href',/./);
  await page.locator('#r1c').fill('Systems analysis; Documentation');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module2.html');
});

test('failed manual Harvest save: retry updates the original row instead of duplicating it',async({page})=>{
  await setup(page,{done:['module-00'],worksheets:{}});
  await page.goto(base+'/module1.html');
  await page.getByRole('button',{name:'Add experience manually',exact:true}).click();
  await page.locator('#experience-role').fill('Operations coordinator');
  await page.locator('#experience-work').fill('Organized client intake');
  await page.locator('#experience-skill').fill('Documentation, Systems analysis');
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','true'));
  await page.getByRole('button',{name:'Add to matrix',exact:true}).click();
  await expect(page.locator('.experience-status')).toContainText('Saving failed');
  expect(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('hella-build:draft:v1:synthetic-student:harvest-matrix')).data.rows.filter(row=>row.a).length)).toBe(1);
  await page.evaluate(()=>localStorage.setItem('hb-test:fail-writes','false'));
  await page.getByRole('button',{name:'Add to matrix',exact:true}).click();
  await expect(page.locator('.experience-status')).toHaveText('Added to your matrix.');
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('hb-test:worksheets'))['harvest-matrix'].data.rows.filter(row=>row.a).length)).toBe(1);
});
