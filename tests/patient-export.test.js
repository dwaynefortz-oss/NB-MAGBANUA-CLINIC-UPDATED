import {test,after} from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV='test';process.env.DB_PATH=':memory:';process.env.SEED_TEST_PASSWORD='SeedFixture123!';
const {server}=await import('../server/server.js');
const {db}=await import('../server/database.js');
await new Promise(r=>server.listen(0,'127.0.0.1',r));after(()=>server.close());
const base=`http://127.0.0.1:${server.address().port}/api`;
async function login(username){const r=await fetch(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:'SeedFixture123!'})});return r.headers.get('set-cookie').split(';')[0];}
test('Complete patient export is staff-only and includes inactive, promoted, and unbooked patients without credentials',async()=>{
 const patient=await login('dwaynelei'),admin=await login('angeles'),owner=await login('yongco');
 const get=cookie=>fetch(base+'/patients/export',{headers:{Cookie:cookie||''}});
 assert.equal((await get()).status,401);assert.equal((await get(patient)).status,403);
 const inactive=db.prepare("INSERT INTO users(name,email,password,active,is_patient) VALUES ('Inactive Patient','inactive@example.test','not-a-real-credential',0,1)").run().lastInsertRowid;
 const promoted=db.prepare("INSERT INTO users(name,email,password,role,is_patient) VALUES ('Promoted Patient','promoted@example.test','not-a-real-credential','admin',1)").run().lastInsertRowid;
 const unbooked=db.prepare("INSERT INTO users(name,email,password,is_patient) VALUES ('No Visits','unbooked@example.test','not-a-real-credential',1)").run().lastInsertRowid;
 for(const cookie of [admin,owner]){
  const r=await get(cookie);assert.equal(r.status,200);const data=await r.json();
  for(const id of [inactive,promoted,unbooked])assert(data.patients.some(p=>p.id===Number(id)));
  assert.equal(data.appointments.length,db.prepare('SELECT count(*) count FROM appointments').get().count);
  assert(data.patients.every(p=>!('password' in p)&&!('token' in p)));
  assert(data.appointments.every(a=>data.patients.some(p=>p.id===a.patient_id)));
  const staffOnly=db.prepare('SELECT id FROM users WHERE is_patient=0').all();
  for(const staff of staffOnly)assert(!data.patients.some(p=>p.id===staff.id));
 }
});
