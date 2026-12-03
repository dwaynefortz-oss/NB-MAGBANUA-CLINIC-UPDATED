import {useTestMailbox,registerViaApi} from './helpers/mailbox.js';
const mailbox=await useTestMailbox();
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV='test';process.env.DB_PATH=':memory:';process.env.SEED_TEST_PASSWORD='FixturePassword123!';
delete process.env.GOOGLE_CLIENT_ID;
const {server}=await import('../server/server.js');
const {db}=await import('../server/database.js');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
after(async()=>{server.close();await mailbox.close();});
const base=`http://127.0.0.1:${server.address().port}`;
async function api(route,body,cookie='',method='POST'){
  if(route==='/register')return registerViaApi(base,body,mailbox);
  const response=await fetch(base+'/api'+route,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:method==='GET'?undefined:JSON.stringify(body||{})});
  return {status:response.status,data:await response.json(),cookie:(response.headers.getSetCookie().find(c=>c.startsWith('clinic_password_change=')&&!c.startsWith('clinic_password_change=;'))||response.headers.getSetCookie()[0])?.split(';')[0]};
}
async function currentPasswordOtp(email,password,session=''){
 const start=await api('/password/verify',{email,currentPassword:password},session);assert.equal(start.status,202);
 assert.equal((await api('/password/status',null,[session,start.cookie].filter(Boolean).join('; '),'GET')).status,403,'Credentials alone cannot authorize a reset');
 const verified=await api('/verification/check',{code:mailbox.code(email)},[session,start.cookie].filter(Boolean).join('; '));assert.equal(verified.status,200);return verified;
}

test('Registration verifies email and signed-in password changes require matching credentials',async()=>{
  assert.equal((await api('/register',{name:'Credential Patient',email:'credential@gmail.com',password:'OriginalClinic123!',role:'admin'})).status,201);
  const login=await api('/login',{email:'credential@gmail.com',password:'OriginalClinic123!'});
  assert.equal(login.data.user.role,'patient');
  const other=await api('/login',{username:'yongco',password:'FixturePassword123!'});
  assert.equal((await api('/password/verify',{email:'credential@gmail.com',currentPassword:'wrong'})).status,400);
  assert.equal((await api('/password/verify',{email:'unknown@gmail.com',currentPassword:'OriginalClinic123!'})).status,400);
  assert.equal((await api('/password/verify',{email:'credential@gmail.com',currentPassword:'OriginalClinic123!'},other.cookie)).status,400);
  assert.equal((await api('/reset-password',{email:'credential@gmail.com',password:'NewClinicPassword123!'})).status,403);
  assert.equal((await api('/verification/check',{code:'123456'})).status,403);
  const verified=await currentPasswordOtp('credential@gmail.com','OriginalClinic123!');
  assert.equal(verified.status,200);
  assert.equal((await api('/password/status',null,verified.cookie,'GET')).data.email,'credential@gmail.com');
  assert.equal((await api('/reset-password',{password:'OriginalClinic123!'},verified.cookie)).status,400);
  assert.equal((await api('/reset-password',{password:'short'},verified.cookie)).status,400);
  assert.equal((await api('/reset-password',{password:'NewClinicPassword123!'},verified.cookie)).status,200);
  assert.equal((await api('/reset-password',{password:'AnotherPassword123!'},verified.cookie)).status,403,'authorization is consumed once');
  assert.equal((await api('/data',null,login.cookie,'GET')).status,401,'existing sessions are revoked');
  assert.equal((await api('/login',{email:'credential@gmail.com',password:'OriginalClinic123!'})).status,401);
  assert.equal((await api('/login',{email:'credential@gmail.com',password:'NewClinicPassword123!'})).status,200);
});
test('Password authorization expires and is bound to its signed-in account',async()=>{
  const login=await api('/login',{username:'dwaynelei',password:'FixturePassword123!'});
  const verified=await currentPasswordOtp(login.data.user.email,'FixturePassword123!',login.cookie);
  assert.equal(verified.status,200);
  assert.equal((await api('/password/status',null,verified.cookie,'GET')).status,401,'signed-in flow needs the same clinic session');
  db.prepare('UPDATE password_authorizations SET expires=? WHERE user_id=?').run(Date.now()-1,login.data.user.id);
  assert.equal((await api('/change-password',{password:'NewExpiredPassword123!'},login.cookie+'; '+verified.cookie)).status,403);
});
test('Repeated wrong credential checks are rate limited',async()=>{
  for(let i=0;i<10;i++)assert.equal((await api('/password/verify',{email:'rate-limit@gmail.com',currentPassword:'wrong'})).status,400);
  assert.equal((await api('/password/verify',{email:'rate-limit@gmail.com',currentPassword:'wrong'})).status,429);
});
