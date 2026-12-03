import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {useTestMailbox} from './helpers/mailbox.js';
const mailbox=await useTestMailbox();
process.env.NODE_ENV='test';process.env.DB_PATH=':memory:';process.env.SEED_TEST_PASSWORD='SeedFixture123!';
const {server}=await import('../server/server.js');
const {db}=await import('../server/database.js');
await new Promise(r=>server.listen(0,'127.0.0.1',r));after(async()=>{server.close();await mailbox.close();});
const base=`http://127.0.0.1:${server.address().port}/api`;
async function api(route,body,session='',method='POST'){
 const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',Cookie:session},body:method==='GET'?undefined:JSON.stringify(body||{})});
 return {status:r.status,data:await r.json(),cookie:r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
}
const check=(code,cookie)=>api('/verification/check',{code},cookie);
const wrong=code=>code==='000000'?'111111':'000000';
test('Registration requires delivered email OTP and binds it to the requesting browser',async()=>{
 const email='new-otp@example.test',password='RegistrationOtp123!';
 const pending=await api('/register',{name:'New OTP Patient',email,password,role:'admin',is_owner:1});assert.equal(pending.status,202);
 assert.equal(db.prepare('SELECT id FROM users WHERE email=?').get(email),undefined);
 assert.equal((await api('/login',{email,password})).status,401);
 const row=db.prepare('SELECT * FROM email_verifications WHERE email=?').get(email),code=mailbox.code(email);
 assert(!row.payload.includes(password));assert.notEqual(row.code_hash,code);
 assert.equal((await check(code,'')).status,403);
 assert.equal((await check(wrong(code),pending.cookie)).status,400);
 const verified=await check(code,pending.cookie);assert.equal(verified.status,201);
 assert.equal((await check(code,pending.cookie)).status,403);
 const login=await api('/login',{email,password});assert.equal(login.status,200);assert.equal(login.data.user.role,'patient');assert.equal(login.data.user.is_owner,0);
});
test('Expired codes, resend cooldown, previous-code invalidation, and attempt limits are enforced',async()=>{
 const email='resend-otp@example.test';
 const pending=await api('/register',{name:'Resend Patient',email,password:'RegistrationOtp123!'}),first=mailbox.code(email);
 assert.equal((await api('/verification/resend',{},pending.cookie)).status,429);
 assert.equal((await api('/register',{name:'Resend Patient',email,password:'RegistrationOtp123!'})).status,429);
 db.prepare('UPDATE email_verifications SET expires=?,sent=? WHERE email=?').run(Date.now()-1,Date.now()-61000,email);
 assert.equal((await check(first,pending.cookie)).status,400);
 assert.equal((await api('/verification/resend',{},pending.cookie)).status,200);
 const second=mailbox.code(email);assert.notEqual(first,second);
 assert.equal((await check(first,pending.cookie)).status,400);
 for(let i=0;i<4;i++)assert.equal((await check(wrong(second),pending.cookie)).status,400);
 assert.equal((await check(second,pending.cookie)).status,429);
 db.prepare('UPDATE email_verifications SET sent=? WHERE email=?').run(Date.now()-61000,email);
 assert.equal((await api('/verification/resend',{},pending.cookie)).status,200);
 assert.equal((await check(mailbox.code(email),pending.cookie)).status,201);
});
test('Forgot-password OTP unlocks one reset without current password and revokes old sessions',async()=>{
 const login=await api('/login',{username:'policarpio',password:'SeedFixture123!'}),email=login.data.user.email;
 const pending=await api('/forgot-password',{email});assert.equal(pending.status,202);
 assert.equal((await api('/reset-password',{password:'NewRecovery123!'})).status,403);
 const verified=await check(mailbox.code(email),pending.cookie);assert.equal(verified.status,200);assert.equal(verified.data.purpose,'reset');
 const status=await api('/password/status',null,verified.cookie,'GET');assert.equal(status.data.email,email);
 assert.equal((await api('/reset-password',{password:'NewRecovery123!'},verified.cookie)).status,200);
 assert.equal((await api('/reset-password',{password:'AnotherRecovery123!'},verified.cookie)).status,403);
 assert.equal((await api('/me',null,login.cookie,'GET')).status,401);
 assert.equal((await api('/login',{email,password:'NewRecovery123!'})).status,200);
 assert.equal((await check(mailbox.code(email),pending.cookie)).status,403);
 const count=mailbox.messages.length,unknown=await api('/forgot-password',{email:'unknown-otp@example.test'});
 assert.equal(unknown.status,202);assert.equal(unknown.data.message,pending.data.message);assert.equal(mailbox.messages.length,count);
});
test('Password changes invalidate previously issued email recovery challenges',async()=>{
 const email='dwaynelei@nbmagbanua.test',pending=await api('/forgot-password',{email});
 db.prepare('UPDATE users SET password=password||? WHERE email=?').run('changed',email);
 assert.equal((await check(mailbox.code(email),pending.cookie)).status,403);
});
test('Unconfigured or failed email delivery never activates registration',async()=>{
 const host=process.env.SMTP_HOST,port=process.env.SMTP_PORT;
 try{
  process.env.SMTP_HOST='';assert.equal((await api('/register',{name:'Unsent Patient',email:'unconfigured@example.test',password:'RegistrationOtp123!'})).status,503);
  process.env.SMTP_HOST=host;process.env.SMTP_PORT='1';
  assert.equal((await api('/register',{name:'Unsent Patient',email:'undelivered@example.test',password:'RegistrationOtp123!'})).status,503);
  assert.equal(db.prepare("SELECT count(*) count FROM users WHERE email IN ('unconfigured@example.test','undelivered@example.test')").get().count,0);
  assert.equal(db.prepare('SELECT ready FROM email_verifications WHERE email=?').get('undelivered@example.test').ready,0);
 }finally{process.env.SMTP_HOST=host;process.env.SMTP_PORT=port;}
});
