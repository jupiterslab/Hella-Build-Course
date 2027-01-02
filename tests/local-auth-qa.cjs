// Real GoTrue and PostgREST on the disposable local stack only. No hosted credentials.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const origin='http://127.0.0.1:54321';
const anon=config.ANON_KEY||config.PUBLISHABLE_KEY;
const service=config.SERVICE_ROLE_KEY||config.SECRET_KEY;
assert.ok(anon&&service,'Local stack keys missing');
async function call(path,{method='GET',body,token=anon,key=anon,prefer}={}){
  const url=new URL(path,origin);
  assert.equal(url.origin,origin);
  const r=await fetch(url,{method,headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  let result;try{result=await r.json()}catch{result=null;}
  return {status:r.status,result};
}
function ok(x,label){assert.ok(x.status>=200&&x.status<300,label+' status '+x.status+' '+(x.result?.error_code||x.result?.code||''));return x.result}
const admin=(path,body)=>call('/auth/v1/admin/'+path,{method:'POST',body,token:service,key:service});
const password=(email,pw)=>call('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:pw}});
const refresh=token=>call('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:token}});
const rows=(token,id)=>call('/rest/v1/worksheets?select=worksheet_name,data&user_id=eq.'+id,{token});
const save=(token,id,value)=>call('/rest/v1/worksheets?on_conflict=user_id,worksheet_name',{method:'POST',token,prefer:'resolution=merge-duplicates,return=representation',body:{user_id:id,worksheet_name:'qa-synthetic',data:{value}}});
const progress=(token,id,moduleId='module-01')=>call('/rest/v1/progress?on_conflict=user_id,module_id',{method:'POST',token,prefer:'resolution=merge-duplicates,return=representation',body:{user_id:id,module_id:moduleId,completed:true}});
const claims=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
const methodNames=token=>claims(token).amr?.map(x=>x.method)||[];
(async()=>{
  const email='qa-student@example.test', otherEmail='qa-other@example.test', old='Synthetic-old-password-42!', next='Synthetic-new-password-42!';
  const student=ok(await admin('users',{email,password:old,email_confirm:true}),'create student');
  const other=ok(await admin('users',{email:otherEmail,password:old,email_confirm:true}),'create second student');
  const a=ok(await password(email,old),'password sign-in');
  const b=ok(await password(otherEmail,old),'other password sign-in');
  const id=student.id;
  assert.ok(methodNames(a.access_token).includes('password'),'Normal login must carry password AMR');
  ok(await save(a.access_token,id,'before recovery'),'save own work');
  assert.ok((await progress(a.access_token,id,'module-01')).status>=400,'Module 1 cannot be completed before Orientation');
  ok(await progress(a.access_token,id,'module-00'),'complete Orientation');
  ok(await progress(a.access_token,id,'module-01'),'complete Module 1');
  assert.ok((await progress(a.access_token,id,'module-03')).status>=400,'Module 3 cannot skip Module 2');
  ok(await progress(a.access_token,id,'module-02'),'complete Module 2');
  ok(await progress(a.access_token,id,'module-03'),'complete Module 3');
  assert.equal(ok(await rows(b.access_token,id),'other account select').length,0);
  assert.ok((await save(b.access_token,id,'cross-account overwrite')).status>=400);
  const normalRefreshed=ok(await refresh(a.refresh_token),'normal refresh');
  assert.equal(ok(await rows(normalRefreshed.access_token,id),'normal refresh read').length,1);
  const link=ok(await admin('generate_link',{type:'recovery',email}),'generate recovery link');
  const hash=link.hashed_token||link.properties?.hashed_token;
  assert.ok(hash,'Recovery token hash not returned');
  const rec=ok(await call('/auth/v1/verify',{method:'POST',body:{type:'recovery',token_hash:hash}}),'redeem recovery token');
  assert.equal(claims(rec.access_token).sub,id);
  assert.equal(ok(await rows(rec.access_token,id),'recovery read').length,0);
  assert.ok((await save(rec.access_token,id,'recovery overwrite')).status>=400);
  assert.ok((await progress(rec.access_token,id)).status>=400);
  const recRefresh=ok(await refresh(rec.refresh_token),'refresh recovery session');
  assert.equal(ok(await rows(recRefresh.access_token,id),'refreshed recovery read').length,0);
  assert.ok((await save(recRefresh.access_token,id,'refresh overwrite')).status>=400);
  ok(await call('/auth/v1/user',{method:'PUT',token:recRefresh.access_token,body:{password:next}}),'update password in recovery');
  assert.equal(ok(await rows(recRefresh.access_token,id),'old recovery token after password change').length,0);
  ok(await call('/auth/v1/logout',{method:'POST',token:recRefresh.access_token}),'sign out recovery');
  assert.ok((await password(email,old)).status>=400,'Old password must fail');
  const fresh=ok(await password(email,next),'fresh password sign-in');
  assert.equal(ok(await rows(fresh.access_token,id),'read original work')[0].data.value,'before recovery');
  ok(await save(fresh.access_token,id,'after recovery'),'save after recovery');
  assert.equal(ok(await rows(fresh.access_token,id),'verify no duplicate row').length,1);
  console.log('PASS: real local auth, recovery-session read/write denial, refresh, password change, fresh login, account isolation and duplicate prevention');
})().catch(e=>{console.error(e.message);process.exitCode=1});
