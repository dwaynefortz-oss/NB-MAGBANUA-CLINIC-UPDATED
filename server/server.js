import {handleCatalogue} from './catalogue.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, dateOffset } from './database.js';
import { hashPassword, verifyPassword, token, publicUser } from './auth.js';
import { handleAccountAccess } from './account-access.js';
import sharp from 'sharp';
import {bookingDuration,fitsHours,conflicts,endTime} from './scheduling.js';
import { validDate, dentistOff, dentistCalendar } from './dentist-calendar.js';
const root = path.resolve(fileURLToPath(new URL('../public/',import.meta.url)));
export const slots = ['09:00','09:30','10:00','10:30','11:00','11:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30'];
const notify = (id,message,appointmentId=null) => db.prepare('INSERT INTO notifications(user_id,message,appointment_id) VALUES (?,?,?)').run(id,message,appointmentId);
function fail(message,status=400){throw Object.assign(new Error(message),{status});}
function validPatient(id){return db.prepare('SELECT id FROM users WHERE id=? AND is_patient=1 AND active=1').get(Number(id));}
function validateFollowup(body){
  if(!validPatient(body.patient_id)||!db.prepare('SELECT id FROM services WHERE id=?').get(Number(body.service_id)))fail('Choose a valid patient and dental service.');
  validSlot(body.date,body.time,0,Number(body.dentist_id||1),Number(body.patient_id),Number(body.service_id));
}
function validSlot(date,time,exclude=0,dentistId=1,patientId=0,serviceId=0) {
  if(serviceId&&!db.prepare('SELECT id FROM services WHERE id=? AND archived=0').get(Number(serviceId)))fail('This service is archived or unavailable.');
  const duration=bookingDuration(serviceId,exclude);
  const dentist=db.prepare('SELECT * FROM dentists WHERE id=?').get(Number(dentistId));
  if(!dentist||dentist.archived||!dentist.available)fail('This dentist is not available. Please choose another dentist.');
  if(typeof date==='string'&&dentistOff(Number(dentistId),date))fail('This dentist is unavailable on this date. Please choose another date or dentist.',409);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(new Date(date).getTime())||new Date(date).toISOString().slice(0,10)!==date||date<dateOffset(0)||date>dateOffset(90)||new Date(date+'T12:00:00').getDay()===0||!slots.includes(time)||new Date(`${date}T${time}:00`)<=new Date()) fail('Choose an available future slot within the next 90 days. The clinic is closed Sundays.');
  if(!fitsHours(time,duration))fail('The full appointment must fit before lunch or closing time.');
  if(conflicts(date,time,duration,Number(dentistId),patientId,exclude))fail('This appointment overlaps another booking. Please choose another time.',409);
}
export const server = http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  try {
    if(!url.pathname.startsWith('/api/')) {
      if(!['GET','HEAD'].includes(req.method)) fail('Method not allowed',405);
      let file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)));
      if(!file.startsWith(root+path.sep)) fail('Not found',404);
      const content=await readFile(file).catch(()=>fail('Not found',404));
      const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:content);return;
    }
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`&&req.headers.origin!==`https://${req.headers.host}`) fail('Invalid origin',403);
    const sessionToken=req.headers.cookie?.split('; ').find(x=>x.startsWith('pearl_session='))?.split('=')[1];
    const user=db.prepare('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>? AND u.active=1').get(sessionToken||'',Date.now());
    const route=url.pathname; const method=req.method;
    if(route==='/api/profile/photo'&&method==='PUT'){
      if(!user)fail('Please sign in to continue.',401);
      if(!['image/jpeg','image/png','image/webp'].includes(req.headers['content-type']?.split(';')[0]))fail('Choose a JPG, PNG, or WebP image.');
      const maxSize=2*1024*1024;
      if(Number(req.headers['content-length'])>maxSize)fail('Choose an image no larger than 2 MB.',413);
      const chunks=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>maxSize)fail('Choose an image no larger than 2 MB.',413);chunks.push(chunk);}
      if(!size)fail('Choose an image to upload.');
      let photo;
      try{
        const image=sharp(Buffer.concat(chunks),{limitInputPixels:16000000,failOn:'error'});
        const metadata=await image.metadata();
        if(!['jpeg','png','webp'].includes(metadata.format))fail('Choose a JPG, PNG, or WebP image.');
        photo=await image.rotate().resize(512,512,{fit:'cover'}).webp({quality:85}).toBuffer();
      }catch(error){if(error.status)throw error;fail('This image could not be read. Choose a valid image up to 16 megapixels.');}
      db.prepare('UPDATE users SET profile_photo=?,photo_version=? WHERE id=?').run(photo,token().slice(0,16),user.id);
      send({user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id))});return;
    }
    let body={}; if(!['GET','HEAD'].includes(req.method)) {let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>20000)fail('Request too large',413);}try{body=JSON.parse(raw||'{}');}catch{fail('Invalid JSON');}}
    if(await handleAccountAccess({route,method,body,req,res,user,sessionToken,send}))return;
    if(route==='/api/login'&&method==='POST') {
      const email=String(body.identifier||body.username||body.email||'').toLowerCase().trim();
      const key=req.socket.remoteAddress+email; const attempts=loginAttempts.get(key)||{count:0,until:Date.now()+900000};
      if(attempts.until<Date.now()){attempts.count=0;attempts.until=Date.now()+900000;}
      if(attempts.count>=10)fail('Too many attempts. Try again in 15 minutes.',429);
      const account=db.prepare('SELECT * FROM users WHERE active=1 AND (email=? OR username=?)').get(email,email);
      if(!account||!verifyPassword(String(body.password||''),account.password)){attempts.count++;loginAttempts.set(key,attempts);fail('Username, email, or password is incorrect.',401);}
      loginAttempts.delete(key);const t=token();db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(t,account.id,Date.now()+86400000);
      res.setHeader('Set-Cookie',`pearl_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400${process.env.COOKIE_SECURE==='1'?'; Secure':''}`);send({user:publicUser(account)});return;
    }
    if(!user)fail('Please sign in to continue.',401);
    if(route==='/api/logout'&&method==='POST'){db.prepare('DELETE FROM sessions WHERE token=?').run(sessionToken);res.setHeader('Set-Cookie','pearl_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');send({ok:true});return;}
    if(route==='/api/me'&&method==='GET'){send({user:publicUser(user)});return;}
    if(route==='/api/profile/photo'&&method==='GET'){
      if(!user.profile_photo)fail('No profile picture has been uploaded.',404);
      res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, no-store'});res.end(user.profile_photo);return;
    }
    if(route==='/api/profile/photo'&&method==='DELETE'){
      db.prepare('UPDATE users SET profile_photo=NULL,photo_version=NULL WHERE id=?').run(user.id);
      send({user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id))});return;
    }
    const accessMatch=route.match(/^\/api\/accounts\/(\d+)\/(promote|demote)$/);
    if(accessMatch&&method==='POST'){
      if(user.role!=='admin'||!user.is_owner)fail('Only the clinic owner can grant or remove staff access.',403);
      const targetId=Number(accessMatch[1]),promoting=accessMatch[2]==='promote';
      db.exec('BEGIN IMMEDIATE');
      let account;
      try{
        account=db.prepare('SELECT id,name,email,role,is_owner FROM users WHERE id=? AND active=1').get(targetId);
        if(!account)fail('Account not found.',404);
        if(account.is_owner||targetId===user.id)fail('The clinic owner cannot have staff access removed or changed.',409);
        if(promoting?account.role!=='patient':account.role!=='admin')fail(promoting?'This account already has staff access.':'This account does not have staff access.',409);
        const newRole=promoting?'admin':'patient';
        db.prepare('UPDATE users SET role=? WHERE id=?').run(newRole,targetId);
        if(!promoting)db.prepare('UPDATE users SET is_patient=1 WHERE id=?').run(targetId);
        db.prepare('INSERT INTO account_role_changes(actor_id,target_id,previous_role,new_role) VALUES (?,?,?,?)').run(user.id,targetId,account.role,newRole);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
        notify(targetId,promoting?`${user.name} granted your account staff access. You can now manage clinic operations. Sign in again to open the staff workspace.`:`${user.name} removed your staff access. Your account is now a patient account. Sign in again to access your appointments and patient records.`);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      send({message:promoting?`${account.name} now has staff access. They must sign in again.`:`Staff access removed from ${account.name}. They must sign in again.`,account:{...account,role:promoting?'admin':'patient'}});return;
    }
    if(route==='/api/profile'&&method==='PATCH') {if(typeof body.name!=='string'||body.name.trim().length<2||body.name.length>100)fail('Please enter your full name.');db.prepare('UPDATE users SET name=?,phone=? WHERE id=?').run(body.name.trim(),String(body.phone||'').slice(0,30),user.id);send({user:publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id))});return;}
    if(route==='/api/patients/export'&&method==='GET'){
      if(user.role!=='admin')fail('Staff access required.',403);
      const patients=db.prepare("SELECT id,name,email,phone,active FROM users WHERE is_patient=1 OR EXISTS (SELECT 1 FROM appointments WHERE patient_id=users.id) ORDER BY name COLLATE NOCASE,id").all();
      const appointments=db.prepare("SELECT a.*,COALESCE(s.name,'Not recorded') service,s.price,COALESCE(d.name,'Not assigned') dentist_name FROM appointments a LEFT JOIN services s ON s.id=a.service_id LEFT JOIN dentists d ON d.id=a.dentist_id ORDER BY a.date DESC,a.time DESC,a.id DESC").all();
      send({patients,appointments});return;
    }
    if(route==='/api/data'&&method==='GET') {
      const appointments=db.prepare(`SELECT a.*,u.name patient_name,u.email patient_email,u.phone patient_phone,s.name service,s.price,d.name dentist_name FROM appointments a JOIN users u ON u.id=a.patient_id JOIN services s ON s.id=a.service_id JOIN dentists d ON d.id=a.dentist_id ${user.role==='admin'?'':'WHERE a.patient_id=?'} ORDER BY a.date DESC,a.time ASC`).all(...(user.role==='admin'?[]:[user.id]));
      send({user:publicUser(user),accounts:user.role==='admin'&&user.is_owner?db.prepare("SELECT u.id,u.name,u.email,u.username,u.phone,u.role,u.is_owner,(SELECT actor.name FROM account_role_changes c JOIN users actor ON actor.id=c.actor_id WHERE c.target_id=u.id ORDER BY c.id DESC LIMIT 1) access_changed_by,(SELECT created FROM account_role_changes c WHERE c.target_id=u.id ORDER BY c.id DESC LIMIT 1) access_changed_at FROM users u WHERE u.active=1 ORDER BY u.is_owner DESC,CASE WHEN u.role='admin' THEN 0 ELSE 1 END,u.name COLLATE NOCASE").all():[],unread_count:db.prepare('SELECT count(*) total FROM notifications WHERE user_id=? AND seen=0').get(user.id).total,archived_services:user.is_owner?db.prepare('SELECT * FROM services WHERE archived=1').all():[],archived_dentists:user.is_owner?db.prepare('SELECT * FROM dentists WHERE archived=1').all():[],dentists:db.prepare('SELECT * FROM dentists WHERE archived=0 ORDER BY id').all(),reschedules:db.prepare(`SELECT r.*,a.patient_id,a.service_id,a.dentist_id,s.name service,d.name dentist_name,u.name patient_name FROM reschedules r JOIN appointments a ON a.id=r.appointment_id JOIN services s ON s.id=a.service_id JOIN dentists d ON d.id=a.dentist_id JOIN users u ON u.id=a.patient_id ${user.role==='admin'?'':'WHERE a.patient_id=?'} ORDER BY r.id DESC`).all(...(user.role==='admin'?[]:[user.id])),services:db.prepare('SELECT * FROM services WHERE archived=0').all(),appointments,patients:user.role==='admin'?db.prepare("SELECT id,name,email,phone FROM users WHERE is_patient=1 AND active=1").all():[],followups:db.prepare(`SELECT f.*,s.name service,u.name patient_name,d.name dentist_name FROM followups f JOIN services s ON s.id=f.service_id JOIN users u ON u.id=f.patient_id JOIN dentists d ON d.id=f.dentist_id ${user.role==='admin'?'':'WHERE f.patient_id=? AND f.withdrawn=0'} ORDER BY f.date`).all(...(user.role==='admin'?[]:[user.id])),notifications:db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50').all(user.id)});return;
    }
    if(route==='/api/notifications/read'&&method==='POST'){db.prepare('UPDATE notifications SET seen=1 WHERE user_id=?').run(user.id);send({ok:true});return;}
    const notificationMatch=route.match(/^\/api\/notifications\/(\d+)$/);
    if(notificationMatch&&method==='DELETE'){
      const result=db.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(Number(notificationMatch[1]),user.id);
      if(!result.changes)fail('Notification not found.',404);
      send({ok:true});return;
    }
    if(handleCatalogue(route,method,body,user,send))return;
    if(route==='/api/slots'&&method==='GET'){
      const date=url.searchParams.get('date'),dentistId=Number(url.searchParams.get('dentist')||1);
      if(!validDate(date))fail('Choose a valid date.');
      const dentist=db.prepare('SELECT * FROM dentists WHERE id=?').get(dentistId);
      if(!dentist||dentist.archived)fail('Dentist not found.',404);
      const exclude=Number(url.searchParams.get('exclude')||0),patientId=user.role==='patient'?user.id:Number(url.searchParams.get('patient')||0);
      const selectedService=Number(url.searchParams.get('service')||0);
      if(selectedService&&!db.prepare('SELECT id FROM services WHERE id=? AND archived=0').get(selectedService))fail('This service is archived or unavailable.');
      const duration=bookingDuration(selectedService,exclude);
      const unavailable=dentistOff(dentistId,date);
      const dentistOptions=db.prepare('SELECT id,name,available FROM dentists WHERE archived=0 ORDER BY id').all().map(d=>{
        const off=dentistOff(d.id,date);
        return {id:d.id,name:d.name,available:!!d.available&&!off,label:off?'Unavailable on this date':d.available?'Accepting appointments':'Not accepting appointments'};
      });
      send({duration,dentists:dentistOptions,unavailable_reason:unavailable?'This dentist is unavailable on this date. Choose another date or dentist.':'',slots:slots.map(time=>({time,end_time:endTime(time,duration),within_hours:fitsHours(time,duration),available:!!dentist.available&&!unavailable&&fitsHours(time,duration)&&!conflicts(date,time,duration,dentistId,patientId,exclude)&&date>=dateOffset(0)&&date<=dateOffset(90)&&new Date(date+'T12:00:00').getDay()!==0&&new Date(`${date}T${time}:00`)>new Date()}))});return;
    }
    const calendarMatch=route.match(/^\/api\/dentists\/(\d+)\/calendar$/);
    if(calendarMatch&&['GET','PUT'].includes(method)){
      if(method==='PUT'&&user.role!=='admin')fail('Staff access required.',403);
      const dentist=db.prepare('SELECT * FROM dentists WHERE id=?').get(Number(calendarMatch[1]));
      if(!dentist||dentist.archived)fail('Dentist not found.',404);
      if(method==='GET'){
        const month=url.searchParams.get('month');
        if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<dateOffset(0).slice(0,7)||month>dateOffset(90).slice(0,7))fail('Choose a month within the booking window.');
        send(dentistCalendar(dentist,month,slots,user.role==='admin',Number(url.searchParams.get('service')||0)));return;
      }
      if(!validDate(body.date)||body.date<dateOffset(0)||body.date>dateOffset(90)||new Date(body.date+'T12:00:00').getDay()===0)fail('Choose a Monday–Saturday date within the next 90 days.');
      if(typeof body.unavailable!=='boolean')fail('Choose whether the date is unavailable.');
      if(body.unavailable)db.prepare('INSERT INTO dentist_unavailable_dates(dentist_id,date,updated_by) VALUES (?,?,?) ON CONFLICT(dentist_id,date) DO UPDATE SET updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP').run(dentist.id,body.date,user.id);
      else db.prepare('DELETE FROM dentist_unavailable_dates WHERE dentist_id=? AND date=?').run(dentist.id,body.date);
      send({ok:true});return;
    }
    const dentistMatch=route.match(/^\/api\/dentists\/(\d+)$/);
    if(dentistMatch&&method==='PATCH'){
      if(user.role!=='admin')fail('Staff access required.',403);
      if(typeof body.available!=='boolean')fail('Choose an availability status.');
      const dentist=db.prepare('SELECT * FROM dentists WHERE id=?').get(Number(dentistMatch[1]));
      if(!dentist||dentist.archived)fail('Dentist not found.',404);
      db.prepare('UPDATE dentists SET available=? WHERE id=?').run(body.available?1:0,dentist.id);send({ok:true});return;
    }
    const rescheduleMatch=route.match(/^\/api\/reschedules\/(\d+)$/);
    if(rescheduleMatch&&method==='PATCH'){
      const r=db.prepare('SELECT r.*,a.patient_id,a.dentist_id,a.status appointment_status FROM reschedules r JOIN appointments a ON a.id=r.appointment_id WHERE r.id=?').get(Number(rescheduleMatch[1]));
      if(!r||r.patient_id!==user.id)fail('Reschedule proposal not found.',404);
      if(r.actor!=='admin'||r.status!=='Pending'||!['Pending','Approved'].includes(r.appointment_status))fail('This proposal is no longer awaiting a response.');
      if(!['accept','decline'].includes(body.decision))fail('Choose accept or decline.');
      if(body.decision==='accept'){
        validSlot(r.date,r.time,r.appointment_id,r.dentist_id,r.patient_id);
        db.prepare("UPDATE appointments SET date=?,time=?,status='Approved',request='',requested_date='',requested_time='' WHERE id=?").run(r.date,r.time,r.appointment_id);
      }
      db.prepare('UPDATE reschedules SET status=? WHERE id=?').run(body.decision==='accept'?'Accepted':'Declined',r.id);
      notify(user.id,body.decision==='accept'?`Your new appointment is confirmed for ${r.date} at ${r.time}.`:'You declined the proposed time. Your original appointment is unchanged.');
      for(const staff of db.prepare("SELECT id FROM users WHERE role='admin' AND active=1").all())notify(staff.id,`${user.name} ${body.decision==='accept'?'accepted':'declined'} your proposed appointment time (${r.date} at ${r.time}).`);
      send({ok:true});return;
    }
    if(route==='/api/appointments'&&method==='POST') {
      const patientId=user.role==='admin'?Number(body.patient_id):user.id;
      if(!validPatient(patientId)||!db.prepare('SELECT id FROM services WHERE id=?').get(Number(body.service_id)))fail('Choose a valid patient and service.');
      const f=body.followup_id?db.prepare('SELECT * FROM followups WHERE id=? AND patient_id=? AND service_id=? AND appointment_id IS NULL AND withdrawn=0').get(Number(body.followup_id),patientId,Number(body.service_id)):null;
      if(body.followup_id&&!f)fail('This follow-up is unavailable.');
      const dentistId=Number(body.dentist_id||f?.dentist_id||1);
      if(f&&dentistId!==f.dentist_id)fail('Please book with the dentist assigned to this follow-up.');
      const duration=bookingDuration(body.service_id);
      if(body.duration!==undefined&&body.duration!==duration)fail('The service duration has changed. Refresh the available times and review your booking again.',409);
      validSlot(body.date,body.time,0,dentistId,patientId,body.service_id);const result=db.prepare('INSERT INTO appointments(patient_id,service_id,date,time,notes,dentist_id,duration) VALUES (?,?,?,?,?,?,?)').run(patientId,Number(body.service_id),body.date,body.time,String(body.notes||'').slice(0,1000),dentistId,duration);
      if(f)db.prepare('UPDATE followups SET appointment_id=? WHERE id=?').run(result.lastInsertRowid,f.id);
      notify(patientId,`Your appointment on ${body.date} at ${body.time} is pending approval.`);
      if(user.role==='patient'){
        const service=db.prepare('SELECT name FROM services WHERE id=?').get(Number(body.service_id));
        for(const staff of db.prepare("SELECT id FROM users WHERE role='admin' AND active=1").all())notify(staff.id,`New appointment request: ${user.name} requested ${service.name} for ${body.date} at ${body.time} (appointment #${result.lastInsertRowid}).`,Number(result.lastInsertRowid));
      }
      send({id:Number(result.lastInsertRowid)},201);return;
    }
    const match=route.match(/^\/api\/appointments\/(\d+)$/);
    if(match&&method==='PATCH') {
      const a=db.prepare('SELECT * FROM appointments WHERE id=?').get(Number(match[1]));if(!a||(user.role!=='admin'&&a.patient_id!==user.id))fail('Appointment not found.',404);
      if(user.role==='admin') {
        if(body.propose){
          if(!['Pending','Approved'].includes(a.status))fail('Closed appointments cannot be rescheduled.');
          validSlot(body.date,body.time,a.id,a.dentist_id,a.patient_id);
          if(body.date===a.date&&body.time===a.time)fail('Choose a different appointment time.');
          db.prepare("UPDATE reschedules SET status='Superseded' WHERE appointment_id=? AND status='Pending'").run(a.id);
          db.prepare("INSERT INTO reschedules(appointment_id,actor,date,time,note) VALUES (?,'admin',?,?,?)").run(a.id,body.date,body.time,String(body.note||'').slice(0,1000));
          db.prepare("UPDATE appointments SET request='',requested_date='',requested_time='' WHERE id=?").run(a.id);
          notify(a.patient_id,`The clinic proposed a new time: ${body.date} at ${body.time}. Open Follow up appointments to accept or decline.`);
        } else if(body.resolve) {
          if(!a.request)fail('There is no request to review.');
          if(!['accept','decline'].includes(body.resolve))fail('Invalid decision.');
          if(body.resolve==='accept') {
            if(a.request==='Cancellation')db.prepare("UPDATE appointments SET status='Cancelled' WHERE id=?").run(a.id);
            else {validSlot(a.requested_date,a.requested_time,a.id,a.dentist_id,a.patient_id);db.prepare("UPDATE appointments SET date=?,time=?,status='Approved' WHERE id=?").run(a.requested_date,a.requested_time,a.id);}
          }
          db.prepare("UPDATE reschedules SET status=? WHERE appointment_id=? AND actor='patient' AND status='Pending'").run(body.resolve==='accept'?'Accepted':'Declined',a.id);
          db.prepare("UPDATE appointments SET request='',requested_date='',requested_time='' WHERE id=?").run(a.id);notify(a.patient_id,`Your ${a.request.toLowerCase()} request was ${body.resolve==='accept'?'accepted':'declined'}.`);
        } else {
          if(body.reject&&body.status==='Cancelled')body.status='Rejected';
          if(!['Pending','Approved','Cancelled','Completed','Rejected'].includes(body.status))fail('Invalid status.');
          if(['Cancelled','Completed','Rejected'].includes(a.status))fail('Closed appointments cannot be changed.');
          if((body.reject||body.status==='Rejected')&&(body.status!=='Rejected'||a.status!=='Pending'))fail('Only pending appointment requests can be rejected.',409);
          if(body.status==='Completed'&&a.status!=='Approved')fail('Approve the appointment before marking the visit completed.');
          if(body.status==='Completed'&&new Date(`${a.date}T${a.time}:00`)>new Date())fail('Future appointments cannot be marked completed.');
          db.prepare("UPDATE reschedules SET status='Superseded' WHERE appointment_id=? AND status='Pending'").run(a.id);
          const rejectionReason=body.status==='Rejected'&&typeof body.rejection_reason==='string'?body.rejection_reason.trim():'';
          if(body.status==='Rejected'&&(!rejectionReason||rejectionReason.length>1000))fail('Enter a rejection reason (1?1,000 characters) for the patient.');
          db.prepare("UPDATE appointments SET status=?,rejection_reason=?,request='',requested_date='',requested_time='' WHERE id=?").run(body.status,rejectionReason,a.id);notify(a.patient_id,body.status==='Rejected'?`Your appointment request for ${a.date} at ${a.time} was rejected by the clinic. Reason: ${rejectionReason}`:`Your appointment on ${a.date} at ${a.time} is now ${body.status.toLowerCase()}.`);
        }
      }else {
        if(!['Pending','Approved'].includes(a.status)||new Date(`${a.date}T${a.time}:00`)<=new Date())fail('Only upcoming active appointments can be changed.');
        if(!['Cancellation','Reschedule'].includes(body.request))fail('Invalid request.');
        if(body.request==='Reschedule'){
          validSlot(body.date,body.time,a.id,a.dentist_id,a.patient_id);
          if(body.date===a.date&&body.time===a.time)fail('Choose a different appointment time.');
        }
        db.prepare("UPDATE reschedules SET status='Superseded' WHERE appointment_id=? AND status='Pending'").run(a.id);
        if(body.request==='Reschedule')db.prepare("INSERT INTO reschedules(appointment_id,actor,date,time,note) VALUES (?,'patient',?,?,?)").run(a.id,body.date,body.time,String(body.note||'').slice(0,1000));
        for(const staff of db.prepare("SELECT id FROM users WHERE role='admin' AND active=1").all())notify(staff.id,`${user.name} requested ${body.request.toLowerCase()} for appointment #${a.id}.`,a.id);
        db.prepare('UPDATE appointments SET request=?,requested_date=?,requested_time=? WHERE id=?').run(body.request,body.request==='Reschedule'?body.date:'',body.request==='Reschedule'?body.time:'',a.id);
      } send({ok:true});return;
    }
    const followupMatch=route.match(/^\/api\/followups\/(\d+)$/);
    if(followupMatch&&method==='PATCH'){
      if(user.role!=='admin')fail('Staff access required.',403);
      const f=db.prepare('SELECT * FROM followups WHERE id=?').get(Number(followupMatch[1]));
      if(!f)fail('Follow-up recommendation not found.',404);
      if(f.appointment_id||f.withdrawn)fail('Only active, unbooked recommendations can be edited or withdrawn.',409);
      if(body.withdraw===true){
        db.prepare('UPDATE followups SET withdrawn=1 WHERE id=?').run(f.id);
        notify(f.patient_id,'The clinic withdrew a follow-up recommendation. Contact the clinic if you need another visit.');
      }else{
        if(Number(body.patient_id)!==f.patient_id)fail('The patient cannot be changed. Send a separate recommendation for another patient.');
        validateFollowup(body);
        db.prepare('UPDATE followups SET service_id=?,dentist_id=?,date=?,time=?,note=? WHERE id=?').run(Number(body.service_id),Number(body.dentist_id||1),body.date,body.time,String(body.note||'').slice(0,1000),f.id);
        notify(f.patient_id,`The clinic updated your follow-up recommendation to ${body.date} at ${body.time}. Review the updated details in Follow up appointments.`);
      }
      send({ok:true});return;
    }
    if(route==='/api/followups'&&method==='POST') {
      if(user.role!=='admin')fail('Staff access required.',403);
      validateFollowup(body);
      const dentist=db.prepare('SELECT * FROM dentists WHERE id=?').get(Number(body.dentist_id||1));
      if(!dentist)fail('Choose a valid dentist for this follow-up.');
      validSlot(body.date,body.time,0,dentist.id,Number(body.patient_id),Number(body.service_id));
      db.prepare('INSERT INTO followups(patient_id,service_id,date,time,note,dentist_id) VALUES (?,?,?,?,?,?)').run(Number(body.patient_id),Number(body.service_id),body.date,body.time,String(body.note||'').slice(0,1000),dentist.id);
      notify(Number(body.patient_id),`The clinic recommends a follow-up appointment on ${body.date} at ${body.time} with ${dentist.name}. View Follow up appointments to schedule your visit. The recommended time is subject to availability.`);send({ok:true},201);return;
    }
    fail('Not found',404);
  }catch(error){send({error:error.code?.includes('SQLITE_CONSTRAINT')?'This slot is unavailable or the record already exists.':error.status?error.message:'An unexpected error occurred.'},error.code?.includes('SQLITE_CONSTRAINT')?409:error.status||500);if(!error.status&&!error.code?.includes('SQLITE_CONSTRAINT'))console.error(error);}
});
const loginAttempts=new Map();
if(process.env.NODE_ENV!=='test')server.listen(process.env.PORT===undefined?3000:Number(process.env.PORT),'127.0.0.1',()=>console.log(`NB MAGBANUA DENTAL CLINIC is running at http://localhost:${server.address().port}`));
