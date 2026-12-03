import { test,after } from 'node:test';
import {useTestMailbox,registerViaApi} from './helpers/mailbox.js';
const mailbox=await useTestMailbox();after(()=>mailbox.close());
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../server/auth.js';
import sharp from 'sharp';
test('Legacy SQLite records migrate and dentist bookings and sessions persist across a restart',async()=>{
  const directory=mkdtempSync(path.join(tmpdir(),'pearl-dental-test-')),database=path.join(directory,'clinic.sqlite');
  const legacy=new DatabaseSync(database);
  legacy.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE NOT NULL,phone TEXT DEFAULT '',password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'patient');
    CREATE TABLE services (id INTEGER PRIMARY KEY,name TEXT,duration INTEGER,price INTEGER,description TEXT);
    CREATE TABLE appointments (id INTEGER PRIMARY KEY,patient_id INTEGER REFERENCES users(id),service_id INTEGER REFERENCES services(id),date TEXT,time TEXT,status TEXT DEFAULT 'Pending',notes TEXT DEFAULT '',request TEXT DEFAULT '',requested_date TEXT DEFAULT '',requested_time TEXT DEFAULT '');
    CREATE UNIQUE INDEX occupied_slot ON appointments(date,time) WHERE status IN ('Pending','Approved');
    INSERT INTO services VALUES (1,'Legacy cleaning',30,1200,'Original service');`);
  legacy.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(2,'Alex Morgan','alex@pearldental.test','0917 555 0124',hashPassword('PearlPatient123!'),'patient');
  legacy.prepare('INSERT INTO users VALUES (?,?,?,?,?,?)').run(1,'Legacy Admin','legacy-admin@example.test','',hashPassword('LegacyAdmin123!'),'admin');
  legacy.exec("INSERT INTO appointments(patient_id,service_id,date,time,status) VALUES (2,1,'2026-01-01','09:00','Completed')");
  legacy.exec(`CREATE TABLE notifications (id INTEGER PRIMARY KEY,user_id INTEGER REFERENCES users(id),message TEXT,created TEXT DEFAULT CURRENT_TIMESTAMP,seen INTEGER DEFAULT 0);
    INSERT INTO notifications(user_id,message) VALUES
      (1,'Alex Morgan requested cancellation for appointment #1.'),
      (1,'Alex Morgan requested reschedule for appointment #1.'),
      (1,'New appointment request: Alex Morgan requested Legacy cleaning for 2026-01-01 at 09:00 (appointment #1).'),
      (1,'Alex Morgan requested cancellation for appointment #999.'),
      (1,'Welcome to the clinic.'),
      (2,'Alex Morgan requested cancellation for appointment #1.');`);
  legacy.close();
  let child;
  const start=()=>new Promise((resolve,reject)=>{
    child=spawn(process.execPath,['server/server.js'],{env:{...process.env,NODE_ENV:'development',PORT:'0',DB_PATH:database},stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',d=>{const match=d.toString().match(/http:\/\/localhost:(\d+)/);if(match)resolve('http://127.0.0.1:'+match[1]);});
    child.on('error',reject);child.on('exit',code=>{if(code)reject(new Error('Server exited: '+code));});
  });
  const stop=()=>new Promise(resolve=>{child.once('exit',resolve);child.kill();});
  try {
    let base=await start();
    const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'alex@pearldental.test',password:'PearlPatient123!'})});
    const cookie=login.headers.get('set-cookie').split(';')[0];
    let result=await fetch(base+'/api/profile',{method:'PATCH',headers:{Cookie:cookie,'Content-Type':'application/json'},body:JSON.stringify({name:'Persistent Patient',phone:'0917 888 7777'})});assert.equal(result.status,200);
    const photo=await sharp({create:{width:60,height:60,channels:3,background:'#2876a5'}}).png().toBuffer();
    assert.equal((await fetch(base+'/api/profile/photo',{method:'PUT',headers:{Cookie:cookie,'Content-Type':'image/png'},body:photo})).status,200);
    const photoBefore=Buffer.from(await (await fetch(base+'/api/profile/photo',{headers:{Cookie:cookie}})).arrayBuffer());
    let date=new Date();date.setDate(date.getDate()+30);if(date.getDay()===0)date.setDate(date.getDate()+1);
    const day=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    const post=(route,body,session=cookie)=>fetch(base+'/api'+route,{method:'POST',headers:{Cookie:session,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await post('/appointments',{service_id:1,dentist_id:1,date:day,time:'16:00'})).status,201);
    await registerViaApi(base,{name:'Second Patient',email:'second@example.test',password:'Password123!'},mailbox);
    const secondLogin=await post('/login',{email:'second@example.test',password:'Password123!'});
    const secondCookie=secondLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await post('/appointments',{service_id:1,dentist_id:2,date:day,time:'16:00'},secondCookie)).status,201);
    const secondUser=(await (await fetch(base+'/api/me',{headers:{Cookie:secondCookie}})).json()).user;
    const administratorLogin=await post('/login',{email:'legacy-admin@example.test',password:'LegacyAdmin123!'});
    const administratorCookie=administratorLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await administratorLogin.json()).user.is_owner,1,'The existing administrator becomes the protected owner');
    const migratedNotifications=(await (await fetch(base+'/api/data',{headers:{Cookie:administratorCookie}})).json()).notifications;
    for(const notification of migratedNotifications.filter(n=>n.id<=5)){
      assert.equal(notification.appointment_id,notification.id<=3?1:null,'legacy request links reference an existing appointment; unrelated notices stay unchanged');
    }
    const patientNotifications=(await (await fetch(base+'/api/data',{headers:{Cookie:cookie}})).json()).notifications;
    assert.equal(patientNotifications.find(n=>n.id===6).appointment_id,null,'legacy migration only links administrator notifications');
    assert.equal((await post('/accounts/'+secondUser.id+'/promote',{},administratorCookie)).status,200);
    assert.equal((await post('/followups',{patient_id:2,service_id:1,dentist_id:1,date:day,time:'16:30',note:'Persistent timed follow-up'},administratorCookie)).status,201);
    assert.equal((await post('/followups',{patient_id:2,service_id:1,dentist_id:1,date:day,time:'15:30',note:'Persistent withdrawn follow-up'},administratorCookie)).status,201);
    const withdrawal=(await (await fetch(base+'/api/data',{headers:{Cookie:administratorCookie}})).json()).followups.find(f=>f.note==='Persistent withdrawn follow-up');
    assert.equal((await fetch(base+'/api/followups/'+withdrawal.id,{method:'PATCH',headers:{Cookie:administratorCookie,'Content-Type':'application/json'},body:JSON.stringify({withdraw:true})})).status,200);
    const before=await (await fetch(base+'/api/data',{headers:{Cookie:cookie}})).json();
    assert.equal((await fetch(base+'/api/dentists/1/calendar',{method:'PUT',headers:{Cookie:administratorCookie,'Content-Type':'application/json'},body:JSON.stringify({date:day,unavailable:true})})).status,200);
    assert.equal(before.followups.find(f=>f.note==='Persistent timed follow-up').time,'16:30');
    assert.equal(before.appointments.find(a=>a.date==='2026-01-01').dentist_id,1);
    assert.equal(before.appointments.find(a=>a.date==='2026-01-01').service,'Legacy cleaning');
    assert.equal((await fetch(base+'/api/services/1',{method:'PATCH',headers:{Cookie:administratorCookie,'Content-Type':'application/json'},body:JSON.stringify({duration:90})})).status,200);
    const pendingRegistration=await post('/register',{name:'Pending Restart',email:'pending-restart@example.test',password:'PendingRestart123!'});
    assert.equal(pendingRegistration.status,202);const pendingCookie=pendingRegistration.headers.get('set-cookie').split(';')[0],pendingCode=mailbox.code('pending-restart@example.test');
    await stop();base=await start();
    assert.equal((await fetch(base+'/api/verification/status',{headers:{Cookie:pendingCookie}})).status,200,'OTP challenge survives restart');
    assert.equal((await post('/verification/check',{code:pendingCode},pendingCookie)).status,201,'Pending registration can be completed after restart');
    result=await fetch(base+'/api/data',{headers:{Cookie:cookie}});assert.equal(result.status,200);
    const after=await result.json();assert.equal(after.user.name,'Persistent Patient');assert.equal(after.user.phone,'0917 888 7777');assert.deepEqual(after.appointments,before.appointments);
    assert.equal(after.services.find(s=>s.id===1).duration,90,'Edited service defaults persist and are not reset on startup');
    assert.ok(after.appointments.every(a=>a.duration===30),'Existing legacy bookings retain their original reservation duration');
    const calendar=await (await fetch(base+'/api/dentists/1/calendar?month='+day.slice(0,7),{headers:{Cookie:cookie}})).json();
    assert.equal(calendar.days.find(d=>d.date===day).status,'unavailable','Dentist date blocks survive restart and remain visible to patients');
    const blockedSlots=await (await fetch(base+'/api/slots?dentist=1&date='+day,{headers:{Cookie:cookie}})).json();
    assert.ok(blockedSlots.slots.every(s=>!s.available),'Persisted date blocks are enforced after restart');
    assert.deepEqual(after.followups,before.followups,'follow-up times and care instructions survive a restart');
    assert.equal(after.user.photo_url,before.user.photo_url);
    assert.deepEqual(Buffer.from(await (await fetch(base+after.user.photo_url,{headers:{Cookie:cookie}})).arrayBuffer()),photoBefore);
    assert.equal((await fetch(base+'/api/me',{headers:{Cookie:secondCookie}})).status,401);
    const promotedLogin=await post('/login',{email:'second@example.test',password:'Password123!'});
    const promotedCookie=promotedLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await promotedLogin.json()).user.role,'admin');
    const persistedAdminData=await (await fetch(base+'/api/data',{headers:{Cookie:promotedCookie}})).json();
    assert.equal(persistedAdminData.followups.find(f=>f.id===withdrawal.id).withdrawn,1,'Withdrawn recommendations persist in admin history after restart');
    assert.equal(after.followups.some(f=>f.id===withdrawal.id),false,'Withdrawn recommendations stay hidden from patients after restart');
    assert.deepEqual(persistedAdminData.accounts,[],'Staff cannot view the account directory after restart');
    const persistedOwnerData=await (await fetch(base+'/api/data',{headers:{Cookie:administratorCookie}})).json();
    const promotedAccount=persistedOwnerData.accounts.find(a=>a.id===secondUser.id);
    assert.equal(promotedAccount.role,'admin');assert.equal(promotedAccount.access_changed_by,'Legacy Admin');assert.ok(promotedAccount.access_changed_at);
    assert.ok(persistedAdminData.patients.some(p=>p.id===secondUser.id),'Promoted patients retain directory and booking access after restart');
    assert.equal(persistedOwnerData.accounts.filter(a=>a.is_owner).length,1);
    assert.equal(persistedOwnerData.accounts.find(a=>a.is_owner).email,'legacy-admin@example.test');
    assert.equal((await post('/accounts/1/demote',{},administratorCookie)).status,409,'The persisted owner cannot be demoted');
    assert.equal((await post('/accounts/'+secondUser.id+'/demote',{},administratorCookie)).status,200);
    await stop();base=await start();
    assert.equal((await fetch(base+'/api/me',{headers:{Cookie:promotedCookie}})).status,401);
    const removedLogin=await post('/login',{email:'second@example.test',password:'Password123!'});
    assert.equal((await removedLogin.json()).user.role,'patient','Removed access persists after restart');
    const ownerData=await (await fetch(base+'/api/data',{headers:{Cookie:administratorCookie}})).json();
    assert.equal(ownerData.accounts.find(a=>a.id===secondUser.id).role,'patient');
    assert.equal(ownerData.accounts.find(a=>a.id===secondUser.id).access_changed_by,'Legacy Admin');
    assert.equal(ownerData.accounts.filter(a=>a.is_owner).length,1,'Restart never creates another owner');
    assert.ok(existsSync(database));
  } finally {
    if(child&&child.exitCode===null)await stop();
    for(const file of [database,database+'-wal',database+'-shm'])if(existsSync(file))unlinkSync(file);
    rmdirSync(directory);
  }
});
