import {db,dateOffset} from './database.js';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const text=(value,label,max)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max)fail(`Enter ${label} (1?${max} characters).`);return value.trim();};
export function handleCatalogue(route,method,body,user,send){
 const match=route.match(/^\/api\/(services|dentists)(?:\/(\d+)(?:\/(archive|restore))?)?$/);
 if(!match||!['POST','PATCH'].includes(method))return false;
 const [,table,id,action]=match;
 // Staff retain the existing availability-only endpoint.
 if(table==='dentists'&&id&&!action&&method==='PATCH'&&Object.keys(body).length===1&&typeof body.available==='boolean')return false;
 if(!user.is_owner||user.role!=='admin')fail('Only the clinic owner can manage services and dentist profiles.',403);
 const record=id?db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(Number(id)):null;
 if(id&&!record)fail('Record not found.',404);
 if(action){
  if(method!=='POST')fail('Method not allowed.',405);
  if(action==='archive'){
   const column=table==='services'?'service_id':'dentist_id';
   const visits=db.prepare(`SELECT count(*) n FROM appointments WHERE ${column}=? AND status IN ('Pending','Approved') AND date>=?`).get(Number(id),dateOffset(0)).n;
   const recommendations=db.prepare(`SELECT count(*) n FROM followups WHERE ${column}=? AND withdrawn=0 AND appointment_id IS NULL AND date>=?`).get(Number(id),dateOffset(0)).n;
   if(visits||recommendations)fail(`Review upcoming appointments (${visits}) and open follow-up recommendations (${recommendations}) before archiving. Reassign or close them first.`,409);
  }
  db.prepare(`UPDATE ${table} SET archived=? WHERE id=?`).run(action==='archive'?1:0,Number(id));send({ok:true});return true;
 }
 if(id&&method!=='PATCH'||!id&&method!=='POST')return false;
 const values={...record,...body};
 const name=text(values.name,'a name',100);
 if(table==='services'){
  const description=text(values.description,'a service description',2000),{duration,price}=values;
  if(!Number.isInteger(duration)||duration<1||duration>240)fail('Enter a whole number of minutes from 1 to 240.');
  if(typeof price!=='number'||!Number.isFinite(price)||price<0||price>1000000||Math.abs(price*100-Math.round(price*100))>0.000001)fail('Enter a price from 0 to 1,000,000 pesos with up to two decimal places.');
  if(id)db.prepare('UPDATE services SET name=?,description=?,duration=?,price=? WHERE id=?').run(name,description,duration,price,Number(id));
  else {const result=db.prepare('INSERT INTO services(name,description,duration,price) VALUES (?,?,?,?)').run(name,description,duration,price);send({id:Number(result.lastInsertRowid)},201);return true;}
 }else{
  const specialty=text(values.specialty,'a specialty',150),bio=text(values.bio,'a profile description',2000);
  if(id)db.prepare('UPDATE dentists SET name=?,specialty=?,bio=? WHERE id=?').run(name,specialty,bio,Number(id));
  else {const result=db.prepare('INSERT INTO dentists(name,specialty,bio) VALUES (?,?,?)').run(name,specialty,bio);send({id:Number(result.lastInsertRowid)},201);return true;}
 }
 send({ok:true});return true;
}
