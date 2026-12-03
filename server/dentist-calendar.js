import { db, dateOffset } from './database.js';
import {bookingDuration,fitsHours,overlaps} from './scheduling.js';

export function validDate(date) {
  return typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    !Number.isNaN(new Date(date).getTime()) && new Date(date).toISOString().slice(0,10)===date;
}
export function dentistOff(dentistId,date) {
  return !!db.prepare('SELECT 1 FROM dentist_unavailable_dates WHERE dentist_id=? AND date=?').get(dentistId,date);
}
export function dentistCalendar(dentist,month,slots,staff,serviceId=0) {
  const start=month+'-01',duration=bookingDuration(serviceId);
  const daysInMonth=new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate();
  const blocked=new Set(db.prepare('SELECT date FROM dentist_unavailable_dates WHERE dentist_id=? AND date LIKE ?').all(dentist.id,month+'-%').map(r=>r.date));
  const bookings=db.prepare("SELECT date,time,duration FROM appointments WHERE dentist_id=? AND date LIKE ? AND status IN ('Pending','Approved')").all(dentist.id,month+'-%');
  const today=dateOffset(0),last=dateOffset(90),now=new Date();
  return {service_id:serviceId||null,duration:serviceId?duration:null,dentist:{id:dentist.id,name:dentist.name,available:dentist.available},month,today,last_date:last,days:Array.from({length:daysInMonth},(_,i)=>{
    const date=start.slice(0,8)+String(i+1).padStart(2,'0');
    const active=bookings.filter(b=>b.date===date);
    const outside=date<today||date>last,closed=new Date(date+'T12:00:00').getDay()===0;
    const count=outside||closed||!dentist.available||blocked.has(date)?0:slots.filter(t=>!active.some(a=>overlaps(t,duration,a))&&fitsHours(t,duration)&&new Date(`${date}T${t}:00`)>now).length;
    return {date,status:outside?'outside':closed?'closed':blocked.has(date)?'unavailable':!dentist.available?'paused':count?'available':'full',available_slots:serviceId||count===0?count:null,unavailable:blocked.has(date),...(staff?{existing_appointments:active.length}:{})};
  })};
}
