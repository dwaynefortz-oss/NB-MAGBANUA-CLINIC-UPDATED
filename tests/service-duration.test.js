import {test,after} from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV='test';process.env.DB_PATH=':memory:';process.env.SEED_TEST_PASSWORD='SeedFixture123!';
const {server}=await import('../server/server.js');
const {db,dateOffset}=await import('../server/database.js');
await new Promise(r=>server.listen(0,'127.0.0.1',r));after(()=>server.close());
const base=`http://127.0.0.1:${server.address().port}/api`;
async function api(route,method='GET',body,cookie=''){
  const r=await fetch(base+route,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const login=async username=>(await api('/login','POST',{username,password:'SeedFixture123!'})).cookie;
const owner=await login('yongco'),admin=await login('angeles'),patient=await login('dwaynelei'),other=await login('policarpio');
const day=n=>new Date(dateOffset(n)+'T12:00:00').getDay()===0?dateOffset(n+1):dateOffset(n);

test('Service durations reserve whole intervals and reject dentist/patient overlaps, lunch and closing',async()=>{
  assert.deepEqual(db.prepare('SELECT duration FROM services WHERE id<=6 ORDER BY id').all().map(s=>s.duration),[60,30,60,90,30,30]);
  const date=day(65),body={service_id:4,dentist_id:2,date,time:'09:00'};
  const booked=await api('/appointments','POST',body,patient);assert.equal(booked.status,201,booked.data.error);
  assert.equal(db.prepare('SELECT duration FROM appointments WHERE id=?').get(booked.data.id).duration,90);
  const slots=(await api(`/slots?date=${date}&dentist=2&service=2`,'GET',null,other)).data.slots;
  for(const time of ['09:00','09:30','10:00'])assert.equal(slots.find(s=>s.time===time).available,false);
  assert.equal(slots.find(s=>s.time==='10:30').available,true);
  assert.equal((await api('/appointments','POST',{...body,service_id:2,time:'09:30'},other)).status,409);
  assert.equal((await api('/appointments','POST',{...body,service_id:2,dentist_id:3,time:'10:00'},patient)).status,409);
  assert.equal((await api('/appointments','POST',{...body,service_id:2,time:'10:30'},other)).status,201,'End-to-start adjacency is allowed');
  for(const time of ['11:00','16:00'])assert.equal((await api('/appointments','POST',{...body,date:day(68),time},patient)).status,400);
  assert.equal((await api('/appointments','POST',{...body,date:day(68),time:'15:30'},patient)).status,201,'90-minute booking ending at 5 PM is allowed');
  const before=(await api(`/slots?date=${date}&dentist=2&service=4`,'GET',null,other)).data.slots;
  assert.equal(before.find(s=>s.time==='10:30').available,false,'Long appointments cannot overlap a shorter visit that starts later');
});

test('Concurrent starts and direct database writes cannot overlap',async()=>{
  const date=day(72),body={service_id:4,dentist_id:3,date};
  const results=await Promise.all([api('/appointments','POST',{...body,time:'09:00'},patient),api('/appointments','POST',{...body,time:'09:30'},other)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  assert.throws(()=>db.prepare("INSERT INTO appointments(patient_id,service_id,dentist_id,date,time,duration) VALUES (2,2,3,?,'10:00',30)").run(date),/overlaps/);
});

test('Owner edits change future defaults while booked/rescheduled intervals retain their saved duration',async()=>{
  const date=day(78),body={service_id:4,dentist_id:1,date,time:'09:00'};
  const booked=await api('/appointments','POST',body,patient);assert.equal(booked.status,201);
  assert.equal((await api('/services/4','PATCH',{duration:30},patient)).status,403);
  assert.equal((await api('/services/4','PATCH',{duration:45,price:5000},admin)).status,403);
  for(const price of [-1,1.234,'500',null])assert.equal((await api('/services/4','PATCH',{price},owner)).status,400);
  assert.equal((await api('/services/4','PATCH',{duration:45,price:4999.50},owner)).status,200);
  assert.equal(db.prepare('SELECT price FROM services WHERE id=4').get().price,4999.50);
  for(const duration of [0,1.5,300,'60'])assert.equal((await api('/services/4','PATCH',{duration},owner)).status,400);
  assert.equal((await api('/services/4','PATCH',{duration:30},owner)).status,200);
  assert.equal(db.prepare('SELECT duration FROM appointments WHERE id=?').get(booked.data.id).duration,90);
  const availability=(await api(`/slots?date=${date}&dentist=1&service=4&exclude=${booked.data.id}`,'GET',null,patient)).data;
  assert.equal(availability.duration,90);assert.equal(availability.slots.find(s=>s.time==='11:00').available,false);
  assert.equal((await api('/appointments/'+booked.data.id,'PATCH',{request:'Reschedule',date,time:'11:00'},patient)).status,400);
  assert.equal((await api('/appointments/'+booked.data.id,'PATCH',{request:'Reschedule',date,time:'13:00'},patient)).status,200);
  assert.equal((await api('/appointments/'+booked.data.id,'PATCH',{resolve:'accept'},admin)).status,200);
  assert.equal(db.prepare('SELECT duration FROM appointments WHERE id=?').get(booked.data.id).duration,90);
  assert.equal((await api('/appointments','POST',{...body,date:day(80),duration:90},other)).status,409,'Changed defaults require another review');
  const fresh=await api('/appointments','POST',{...body,date:day(80)},other);assert.equal(fresh.status,201);
  assert.equal(db.prepare('SELECT duration FROM appointments WHERE id=?').get(fresh.data.id).duration,30);
});

test('Calendars show general availability until a service is chosen and count only fitting starts',async()=>{
  const date=day(85),month=date.slice(0,7);
  const general=(await api('/dentists/2/calendar?month='+month,'GET',null,patient)).data;
  assert.equal(general.days.find(d=>d.date===date).available_slots,null);
  const cleaning=(await api('/dentists/2/calendar?month='+month+'&service=1','GET',null,patient)).data;
  const consultation=(await api('/dentists/2/calendar?month='+month+'&service=2','GET',null,patient)).data;
  assert.equal(cleaning.days.find(d=>d.date===date).available_slots,12);
  assert.equal(consultation.days.find(d=>d.date===date).available_slots,14);
});

test('Owner catalogue management preserves history and blocks staff writes and archived bookings',async()=>{
 const service={name:'New service',description:'Clinic service description',price:2500.50,duration:45};
 const dentist={name:'Dr. New Dentist',specialty:'General dentistry',bio:'Clinic dentist profile'};
 for(const [type,body] of [['services',service],['dentists',dentist]]){
  for(const cookie of [admin,patient])assert.equal((await api('/'+type,'POST',body,cookie)).status,403);
  const created=await api('/'+type,'POST',body,owner);assert.equal(created.status,201);const id=created.data.id;
  for(const cookie of [admin,patient]){
   assert.equal((await api(`/${type}/${id}`,'PATCH',{name:'Unauthorized'},cookie)).status,403);
   assert.equal((await api(`/${type}/${id}/archive`,'POST',{},cookie)).status,403);
  }
  assert.equal((await api(`/${type}/${id}`,'PATCH',{name:'Updated name'},owner)).status,200);
  const date=day(50),booking={service_id:type==='services'?id:2,dentist_id:type==='dentists'?id:2,date,time:'09:00'};
  const booked=await api('/appointments','POST',booking,patient);assert.equal(booked.status,201);
  assert.equal((await api(`/${type}/${id}/archive`,'POST',{},owner)).status,409);
  db.prepare("UPDATE appointments SET status='Completed' WHERE id=?").run(booked.data.id);
  assert.equal((await api(`/${type}/${id}/archive`,'POST',{},owner)).status,200);
  assert.equal(db.prepare(`SELECT archived FROM ${type} WHERE id=?`).get(id).archived,1);
  const data=(await api('/data','GET',null,patient)).data;
  assert.equal(data[type].some(row=>row.id===id),false);assert.ok(data.appointments.some(row=>row.id===booked.data.id));
  assert.equal((await api('/appointments','POST',{...booking,date:day(51)},patient)).status,400);
  assert.equal((await api(`/${type}/${id}/restore`,'POST',{},owner)).status,200);
  assert.ok((await api('/data','GET',null,patient)).data[type].some(row=>row.id===id));
 }
});

test('Three-hour and four-hour visits fit complete sessions and respect occupied intervals',async()=>{
 const date=day(88);await api('/services/4','PATCH',{duration:180},owner);
 let response=await api(`/slots?date=${date}&dentist=3&service=4`,'GET',null,patient);
 assert.deepEqual(response.data.slots.filter(s=>s.available).map(s=>s.time),['09:00','13:00','13:30','14:00']);
 assert.equal((await api('/appointments','POST',{service_id:4,dentist_id:3,date,time:'11:00'},patient)).status,400);
 await api('/services/4','PATCH',{duration:240},owner);
 response=await api(`/slots?date=${date}&dentist=3&service=4`,'GET',null,patient);
 assert.deepEqual(response.data.slots.filter(s=>s.available).map(s=>s.time),['13:00']);
 assert.equal((await api('/services/4','PATCH',{duration:241},owner)).status,400);
 assert.equal((await api('/appointments','POST',{service_id:4,dentist_id:3,date,time:'13:00'},other)).status,201);
 response=await api(`/slots?date=${date}&dentist=3&service=4`,'GET',null,patient);assert.equal(response.data.slots.some(s=>s.available),false);
});
