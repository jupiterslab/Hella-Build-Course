// Real browser + real Supabase SDK, using only the disposable CI stack.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const config=JSON.parse(fs.readFileSync(process.env.HB_LOCAL_STATUS,'utf8'));
const api='http://127.0.0.1:54321';
const anon=config.ANON_KEY||config.PUBLISHABLE_KEY;
const service=config.SERVICE_ROLE_KEY||config.SECRET_KEY;
if(!anon||!service)throw Error('Disposable local credentials missing');
const sdk=fs.readFileSync(path.resolve('node_modules/@supabase/supabase-js/dist/umd/supabase.js'),'utf8');
const pdf=fs.readFileSync(path.resolve('node_modules/jspdf/dist/jspdf.umd.min.js'),'utf8');
let server,base;
test.beforeAll(async()=>{
  server=http.createServer((req,res)=>{
    const relative=new URL(req.url,'http://localhost').pathname.slice(1);
    const full=path.resolve(relative||'index.html');
    if(!full.startsWith(process.cwd()+path.sep)||relative.startsWith('node_modules/')||!fs.existsSync(full)||!fs.statSync(full).isFile()){res.writeHead(404);res.end();return;}
    const ext=path.extname(full);
    res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp'}[ext]||'application/octet-stream'});
    if(relative==='app.js'){
      const original=fs.readFileSync(full,'utf8');
      const source=original.replace(/const SUPABASE_URL = [^;]+;/,'const SUPABASE_URL = '+JSON.stringify(api)+';').replace(/const SUPABASE_KEY = [^;]+;/,'const SUPABASE_KEY = '+JSON.stringify(anon)+';');
      if(!source.includes(JSON.stringify(api))||!source.includes(JSON.stringify(anon))){res.end('throw Error("Local config substitution failed")');return;}
      res.end(source);return;
    }
    fs.createReadStream(full).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+server.address().port;
});
test.afterAll(async()=>{if(server)await new Promise(resolve=>server.close(resolve));});
async function apiCall(url,{token=service,method='GET',body}={}){
  const target=new URL(url,api);if(target.origin!==api)throw Error('Non-local request');
  const response=await fetch(target,{method,headers:{apikey:service,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(!response.ok)throw Error('Local API '+response.status+' '+target.pathname);
  const raw=await response.text();
  return raw ? JSON.parse(raw) : null;
}
test('authenticated learner journey: orientation to portfolio, real saves, resume, mobile and certificate',async({page})=>{
  test.setTimeout(180000);
  const email='full-journey@example.test', password='Synthetic-journey-password-42!';
  const user=await apiCall('/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'QA Student'}}});
  // All external requests are blocked; real SDK and PDF renderer are supplied locally.
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(base+'/')||url.startsWith(api+'/'))return route.continue();
    if(url.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:sdk});
    if(url.includes('jspdf.umd.min.js'))return route.fulfill({contentType:'text/javascript',body:pdf});
    return route.abort();
  });
  await page.goto(base+'/login.html');
  await page.locator('#signin-email').fill(email);
  await page.locator('#signin-password').fill(password);
  await page.locator('#signin-btn').click();
  await expect(page).toHaveURL(/orientation\.html$/);
  await page.locator('#complete-btn').click();
  await expect(page).toHaveURL(/module1\.html$/);
  await page.getByRole('button',{name:'Add experience manually',exact:true}).click();
  await page.locator('#experience-role').fill('Business analyst');
  await page.locator('#experience-work').fill('Documented operations and improved intake.');
  await page.locator('#experience-skill').fill('Systems analysis, Documentation, systems analysis');
  await page.getByRole('button',{name:'Add to matrix',exact:true}).click();
  await expect(page.locator('.experience-status')).toHaveText('Added to your matrix.');
  await page.locator('.matrix-details > summary').click();
  await page.locator('.harvest-next > summary').click();
  await page.locator('#r1d').fill('Reduce process errors');
  await page.locator('#primary-skill').fill('Systems analysis');
  await expect(page.locator('#save-txt')).toContainText('Saved');
  await page.reload();
  await expect(page.locator('.resume-review-done')).toBeVisible();
  await page.locator('.matrix-details > summary').click();
  await page.locator('.harvest-next > summary').click();
  await expect(page.locator('#r1c')).toHaveValue('Systems analysis, Documentation, systems analysis');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module2.html');
  await page.locator('#next-btn').click();
  await expect(page.locator('#guided-work')).toBeVisible();
  await expect(page.locator('#lead option')).toHaveCount(2);
  await expect(page.locator('#lead')).toHaveValue('Systems analysis');
  await page.locator('#audience').fill('Independent founders');
  await page.locator('#result').fill('Reduce workflow errors');
  await page.locator('#confirm-stack').click();
  await expect(page.locator('#stack-status')).toContainText('Module 2 complete');
  await page.locator('#next-btn').click();
  await expect(page.locator('#pos-who')).toHaveValue('Independent founders');
  await expect(page.locator('#pos-outcome')).toHaveValue('Reduce workflow errors');
  // Sign out using the course function, then authenticate via the actual login page.
  await page.evaluate(()=>signOut());
  await expect(page).toHaveURL(/login\.html$/);
  await page.locator('#signin-email').fill(email);
  await page.locator('#signin-password').fill(password);
  await page.locator('#signin-btn').click();
  await expect(page).toHaveURL(/module3\.html$/);
  await expect(page.locator('#pos-who')).toHaveValue('Independent founders');
  await page.locator('#pos-problem').fill('Unclear intake and handoff');
  await page.locator('#pos-how').fill('Designing a repeatable workflow');
  await page.locator('#icp-who').fill('Independent founders with a small team');
  await page.locator('#final-positioning').fill('I help independent founders design repeatable workflows and reduce operational errors.');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module4.html');
  await page.locator('#next-btn').click();
  await expect(page.locator('#def-02')).toHaveValue('Independent founders');
  await page.locator('#price-core-amount').fill('1500');
  await page.locator('#final-offer').fill('A four-week workflow assessment and implementation for independent founders, including a documented handoff and training.');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module5.html');
  await page.locator('#next-btn').click();
  await expect(page.locator('#nav-user')).toHaveText('QA Student');
  await page.locator('#final-sop').fill('First qualify the request, then collect client inputs and document the current process. Build the workflow, review it with the client and deliver the agreed handoff.');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module6.html');
  await page.locator('#next-btn').click();
  await expect(page.locator('#nav-user')).toHaveText('QA Student');
  await page.locator('#final-agreement').fill('Scope includes the agreed workflow and one revision. The client provides requested materials on time. Payment and cancellation terms are confirmed in writing before starting.');
  await page.locator('#complete-btn').click();
  await expect(page.locator('#next-btn')).toHaveAttribute('href','bonus.html');
  // A slow initial read must not let the learner edit a roadmap that is still loading.
  let releaseOfferRead;
  const offerReadGate = new Promise(resolve => { releaseOfferRead = resolve; });
  await page.route(url => url.pathname === '/rest/v1/worksheets' && url.searchParams.get('worksheet_name') === 'eq.offer-blueprint', async route => {
    await offerReadGate;
    await route.fallback();
  }, { times:1 });
  try {
    await page.locator('#next-btn').click();
    await expect(page.locator('#nav-user')).toHaveText('QA Student');
    await expect(page.locator('#acq-message')).toBeDisabled();
    await expect(page.locator('#final-commitment')).toBeDisabled();
    await expect(page.locator('#complete-btn')).toBeDisabled();
  } finally {
    releaseOfferRead();
  }
  const launchCommitment = 'This month I will launch my workflow service, contact ten potential clients, conduct three discovery calls and track results every Friday.';
  await expect(page.locator('#math-price')).toHaveValue('1500');
  await page.locator('#acq-message').fill('I help founders organize their intake and delivery systems.');
  await page.locator('#final-commitment').fill(launchCommitment);
  await page.locator('#complete-btn').click();
  await expect(page).toHaveURL(/portfolio\.html/);
  await expect(page.locator('#prog-pct')).toHaveText('8 / 8');
  await expect(page.locator('#doc-card-0 .doc-preview-text')).toContainText('Documentation');
  await page.locator('#doc-card-0 .btn-preview').click();
  await expect(page.locator('#preview-body')).toContainText('Systems analysis, Documentation');
  await page.evaluate(()=>closePreview());
  const download=page.waitForEvent('download');
  await page.locator('#doc-card-0 .btn-download').click();
  expect((await download).suggestedFilename()).toMatch(/JLab_Doc01_.*\.pdf$/);
  await page.locator('#btn-cert').click();
  await expect(page.locator('#cert-name')).toHaveText('QA Student');
  await expect(page.locator('#cert-screen')).toBeVisible();
  // Check saved rows directly through the local test backend, not browser storage.
  const rows=await apiCall('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+user.id);
  expect(rows.map(row=>row.worksheet_name).sort()).toEqual(['delivery-system-map','direction-compass','harvest-matrix','offer-blueprint','revenue-roadmap','scope-protection-toolkit','skill-stack-builder'].sort());
  expect(rows.find(row=>row.worksheet_name==='revenue-roadmap').data['final-commitment']).toBe(launchCommitment);
  const progress=await apiCall('/rest/v1/progress?select=module_id,completed&user_id=eq.'+user.id);
  expect(progress.filter(row=>row.completed)).toHaveLength(8);
  expect(progress).toContainEqual({module_id:'module-bonus',completed:true});
  // Mobile-sized viewport: saved work and existing progression remain accessible.
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/module2.html');
  await expect(page.locator('#guided-work')).toBeVisible();
  await expect(page.locator('#audience')).toHaveValue('Independent founders');
  await expect(page.locator('#next-btn')).toHaveAttribute('href','module3.html');
});

test('worksheet draft survives a temporary Supabase API outage and syncs after recovery',async({page})=>{
  test.setTimeout(90000);
  const email='offline-recovery@example.test', password='Synthetic-offline-password-42!';
  const user=await apiCall('/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Offline QA'}}});
  await apiCall('/rest/v1/progress',{method:'POST',body:{user_id:user.id,module_id:'module-00',completed:true}});
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(base+'/')||url.startsWith(api+'/'))return route.continue();
    if(url.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:sdk});
    if(url.includes('jspdf.umd.min.js'))return route.fulfill({contentType:'text/javascript',body:pdf});
    return route.abort();
  });
  // Load the initial worksheet successfully before simulating a write outage.
  // A failed initial read without a cached draft must remain fail-closed.
  let offline=false;
  await page.route('**/rest/v1/worksheets*',route=>offline?route.abort():route.continue());
  await page.goto(base+'/login.html');
  await page.locator('#signin-email').fill(email);
  await page.locator('#signin-password').fill(password);
  await page.locator('#signin-btn').click();
  await expect(page).toHaveURL(/module1\.html$/);
  // The matrix is intentionally hidden until a learner starts adding experience.
  const manual=page.getByRole('button',{name:'Add experience manually',exact:true});
  await expect(manual).toBeEnabled();
  offline=true;
  await manual.click();
  await expect(page.locator('.resume-review-form')).toBeVisible();
  await page.locator('#experience-role').fill('Operations coordinator');
  await page.locator('#experience-work').fill('Documented intake workflows and tracked operations.');
  await page.locator('#experience-skill').fill('Documentation, Systems analysis');
  await page.getByRole('button',{name:'Add to matrix',exact:true}).click();
  await expect(page.locator('#save-txt')).toHaveText('Not synced — keep this tab open',{timeout:15000});
  const key='hella-build:draft:v1:'+user.id+':harvest-matrix';
  expect(await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)).data.rows[0].a,key)).toBe('Operations coordinator');
  await page.reload();
  await expect(page.locator('.matrix-details > summary')).toBeVisible();
  await page.locator('.matrix-details > summary').click();
  await expect(page.locator('#r1a')).toBeVisible();
  await expect(page.locator('#r1a')).toHaveValue('Operations coordinator');
  // A restored local-only draft must never be labeled as server-saved.
  await expect(page.locator('#save-txt')).toHaveText('Not synced — keep this tab open',{timeout:10000});
  offline=false;
  await page.evaluate(()=>autosave());
  await expect(page.locator('#save-txt')).toHaveText('Saved ✓',{timeout:15000});
  const rows=await apiCall('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+user.id+'&worksheet_name=eq.harvest-matrix');
  expect(rows).toHaveLength(1);
  expect(rows[0].data.rows[0].a).toBe('Operations coordinator');
});

test('resume extraction is staged until each role is reviewed and confirmed',async({page})=>{
  test.setTimeout(120000);
  const email='resume-review@example.test', password='Synthetic-resume-password-42!';
  const user=await apiCall('/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Resume QA'}}});
  await apiCall('/rest/v1/progress',{method:'POST',body:{user_id:user.id,module_id:'module-00',completed:true}});
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url.startsWith(base+'/')||url.startsWith(api+'/'))return route.continue();
    if(url.includes('@supabase/supabase-js'))return route.fulfill({contentType:'text/javascript',body:sdk});
    if(url.includes('jspdf.umd.min.js'))return route.fulfill({contentType:'text/javascript',body:pdf});
    return route.abort();
  });
  await page.route('**/functions/v1/parse-resume',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({rows:[
    {role:'Operations manager',function:'Designed intake workflows and documented repeatable procedures.'},
    {role:'Volunteer coordinator',function:'Organized schedules, communicated with volunteers and resolved coverage gaps.'}
  ]})}));
  await page.goto(base+'/login.html');
  await page.locator('#signin-email').fill(email);
  await page.locator('#signin-password').fill(password);
  await page.locator('#signin-btn').click();
  await expect(page).toHaveURL(/module1\.html$/);
  // setInputFiles can bypass the disabled input; wait for worksheet initialization first.
  await expect(page.locator('#resume-file-input')).toBeEnabled();
  await expect(page.locator('.manual-experience')).toBeEnabled();
  await page.locator('#resume-file-input').setInputFiles({name:'synthetic-resume.txt',mimeType:'text/plain',buffer:Buffer.from('A sufficiently long synthetic resume with operations and volunteer work history for testing.')});
  await expect(page.locator('.resume-review-form')).toBeVisible();
  await expect(page.locator('#experience-role')).toHaveValue('Operations manager');
  await expect(page.locator('#experience-skill')).toBeVisible();
  await expect(page.locator('#experience-skill')).toBeEnabled();
  await expect(page.locator('#experience-skill')).toHaveValue('');
  const before=await apiCall('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+user.id+'&worksheet_name=eq.harvest-matrix');
  expect(before).toHaveLength(0);
  await page.locator('#experience-skill').fill('Workflow design, Documentation');
  await page.locator('.resume-review-form button[type=submit]').click();
  await expect(page.locator('#experience-role')).toHaveValue('Volunteer coordinator');
  const first=await apiCall('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+user.id+'&worksheet_name=eq.harvest-matrix');
  expect(first).toHaveLength(1);
  expect(first[0].data.rows.filter(row=>row.a)).toHaveLength(1);
  expect(first[0].data.rows[0].c).toBe('Workflow design, Documentation');
  await page.locator('#experience-skill').fill('Coordination, Communication');
  await page.locator('.resume-review-form button[type=submit]').click();
  await expect(page.locator('.resume-review-done')).toBeVisible();
  const final=await apiCall('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+user.id+'&worksheet_name=eq.harvest-matrix');
  expect(final).toHaveLength(1);
  expect(final[0].data.rows.filter(row=>row.a)).toHaveLength(2);
  expect(final[0].data.rows[1].c).toBe('Coordination, Communication');
});
