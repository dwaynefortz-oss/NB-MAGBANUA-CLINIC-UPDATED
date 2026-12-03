import { db } from './database.js';
export const minutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
export const endTime=(time,duration)=>{const end=minutes(time)+duration;return `${String(Math.floor(end/60)).padStart(2,'0')}:${String(end%60).padStart(2,'0')}`;};
export function fitsHours(time,duration){const start=minutes(time),end=start+duration;return (start>=540&&end<=720)||(start>=780&&end<=1020);}
export function overlaps(time,duration,other){return minutes(time)<minutes(other.time)+other.duration&&minutes(other.time)<minutes(time)+duration;}
export function bookingDuration(serviceId,exclude=0){
  if(exclude){const a=db.prepare('SELECT duration FROM appointments WHERE id=?').get(exclude);if(a)return a.duration;}
  return db.prepare('SELECT duration FROM services WHERE id=?').get(Number(serviceId))?.duration||30;
}
export function conflicts(date,time,duration,dentistId,patientId=0,exclude=0){
  return db.prepare("SELECT time,duration FROM appointments WHERE date=? AND status IN ('Pending','Approved') AND id!=? AND (dentist_id=? OR patient_id=?)").all(date,exclude,dentistId,patientId).some(a=>overlaps(time,duration,a));
}
