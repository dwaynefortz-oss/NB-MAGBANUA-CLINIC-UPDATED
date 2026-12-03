import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';
import { generateDemoCredentials } from './demo-accounts.js';
mkdirSync('data', { recursive: true });
export const db = new DatabaseSync(process.env.DB_PATH || 'data/clinic.sqlite');
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT DEFAULT '', password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'patient');
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
CREATE TABLE IF NOT EXISTS resets (token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id), expires INTEGER);
CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, name TEXT, duration INTEGER, price INTEGER, description TEXT);
CREATE TABLE IF NOT EXISTS appointments (id INTEGER PRIMARY KEY, patient_id INTEGER REFERENCES users(id), service_id INTEGER REFERENCES services(id), date TEXT, time TEXT, status TEXT DEFAULT 'Pending', notes TEXT DEFAULT '', request TEXT DEFAULT '', requested_date TEXT DEFAULT '', requested_time TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), message TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, seen INTEGER DEFAULT 0, appointment_id INTEGER REFERENCES appointments(id));
CREATE TABLE IF NOT EXISTS followups (id INTEGER PRIMARY KEY, patient_id INTEGER REFERENCES users(id), service_id INTEGER REFERENCES services(id), date TEXT, note TEXT, appointment_id INTEGER REFERENCES appointments(id));`);
if(!db.prepare('PRAGMA table_info(notifications)').all().some(c=>c.name==='appointment_id'))db.exec('ALTER TABLE notifications ADD COLUMN appointment_id INTEGER REFERENCES appointments(id)');
// Restore review links for request notifications saved before appointment references were added.
const legacyRequests=db.prepare("SELECT n.id,n.message FROM notifications n JOIN users u ON u.id=n.user_id WHERE n.appointment_id IS NULL AND u.role='admin'").all();
const linkRequest=db.prepare('UPDATE notifications SET appointment_id=? WHERE id=? AND EXISTS (SELECT 1 FROM appointments WHERE id=?)');
for(const notification of legacyRequests){
  const match=notification.message?.match(/(?:^New appointment request: .+ \(appointment #(\d+)\)\.$|^.+ requested (?:cancellation|reschedule) for appointment #(\d+)\.$)/);
  if(match){const appointmentId=Number(match[1]||match[2]);linkRequest.run(appointmentId,notification.id,appointmentId);}
}
const userColumns=db.prepare('PRAGMA table_info(users)').all();
if(!userColumns.some(c=>c.name==='username'))db.exec('ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE');
if(!userColumns.some(c=>c.name==='active'))db.exec('ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1');
if(!userColumns.some(c=>c.name==='is_owner'))db.exec('ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0 CHECK(is_owner IN (0,1))');
if(!userColumns.some(c=>c.name==='is_patient'))db.exec('ALTER TABLE users ADD COLUMN is_patient INTEGER NOT NULL DEFAULT 0 CHECK(is_patient IN (0,1))');
if(!userColumns.some(c=>c.name==='profile_photo'))db.exec('ALTER TABLE users ADD COLUMN profile_photo BLOB');
if(!userColumns.some(c=>c.name==='photo_version'))db.exec('ALTER TABLE users ADD COLUMN photo_version TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS unique_username ON users(username COLLATE NOCASE); CREATE TABLE IF NOT EXISTS app_migrations(name TEXT PRIMARY KEY,created TEXT DEFAULT CURRENT_TIMESTAMP)');
db.exec(`CREATE TABLE IF NOT EXISTS account_role_changes (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  target_id INTEGER NOT NULL REFERENCES users(id),
  previous_role TEXT NOT NULL,
  new_role TEXT NOT NULL,
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);`);
// Additive migration: keep existing accounts, appointments, and history intact.
db.exec(`CREATE TABLE IF NOT EXISTS dentists (id INTEGER PRIMARY KEY, name TEXT NOT NULL, specialty TEXT NOT NULL, bio TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS reschedules (id INTEGER PRIMARY KEY, appointment_id INTEGER NOT NULL REFERENCES appointments(id), actor TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL, note TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'Pending', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
if(!db.prepare('PRAGMA table_info(appointments)').all().some(c=>c.name==='dentist_id'))db.exec('ALTER TABLE appointments ADD COLUMN dentist_id INTEGER NOT NULL DEFAULT 1');
if(!db.prepare('PRAGMA table_info(appointments)').all().some(c=>c.name==='duration'))db.exec('ALTER TABLE appointments ADD COLUMN duration INTEGER NOT NULL DEFAULT 30 CHECK(duration>0)');
const seedDentist=db.prepare('INSERT OR IGNORE INTO dentists(id,name,specialty,bio,available) VALUES (?,?,?,?,?)');
db.exec(`CREATE TABLE IF NOT EXISTS dentist_unavailable_dates (
  dentist_id INTEGER NOT NULL REFERENCES dentists(id),
  date TEXT NOT NULL,
  updated_by INTEGER NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (dentist_id,date)
);`);
[[1,'Dr. Nina Magbanua','General & preventive dentistry','A thoughtful approach to routine care, dental health education, and comfortable check-ups.',1],
 [2,'Dr. Sofia Reyes','Restorative & cosmetic dentistry','Patient-centered consultations for fillings, whitening, and smile restoration.',1],
 [3,'Dr. Miguel Santos','General dentistry & oral care','Clear guidance on oral health, tooth concerns, and treatment planning.',1],
 [4,'Dr. Camille Garcia','Orthodontic consultations','Personalized advice on alignment, bite concerns, and orthodontic care options.',0]].forEach(d=>seedDentist.run(...d));
if(!db.prepare('PRAGMA table_info(followups)').all().some(c=>c.name==='dentist_id')){
  db.exec('ALTER TABLE followups ADD COLUMN dentist_id INTEGER NOT NULL DEFAULT 1');
  db.exec('UPDATE followups SET dentist_id=COALESCE((SELECT dentist_id FROM appointments WHERE appointments.id=followups.appointment_id),1)');
}
if(!db.prepare('PRAGMA table_info(followups)').all().some(c=>c.name==='time'))db.exec("ALTER TABLE followups ADD COLUMN time TEXT NOT NULL DEFAULT ''");
if(!db.prepare('PRAGMA table_info(followups)').all().some(c=>c.name==='withdrawn'))db.exec('ALTER TABLE followups ADD COLUMN withdrawn INTEGER NOT NULL DEFAULT 0');
db.exec(`DROP INDEX IF EXISTS occupied_slot;
CREATE UNIQUE INDEX IF NOT EXISTS occupied_dentist_slot ON appointments(date,time,dentist_id) WHERE status IN ('Pending','Approved');
CREATE UNIQUE INDEX IF NOT EXISTS occupied_patient_slot ON appointments(date,time,patient_id) WHERE status IN ('Pending','Approved');`);
db.prepare("UPDATE notifications SET message=replace(message,'Pearl Dental','NB MAGBANUA DENTAL CLINIC') WHERE message LIKE '%Pearl Dental%'").run();
export function dateOffset(days) { const d = new Date(); d.setDate(d.getDate()+days); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function clinicDateOffset(days) {
  const d=new Date();
  if(d.getDay()===0)d.setDate(d.getDate()+(days<0?-1:1));
  for(let n=Math.abs(days);n>0;){d.setDate(d.getDate()+(days<0?-1:1));if(d.getDay()!==0)n--;}
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
if (!db.prepare('SELECT id FROM users LIMIT 1').get()) {
  const credentials=generateDemoCredentials();
  const add = db.prepare('INSERT INTO users (name,username,email,password,role) VALUES (?,?,?,?,?)');
  credentials.forEach(a=>add.run(a.username,a.username,a.email,hashPassword(a.password),a.role));
  db.prepare('INSERT INTO app_migrations(name) VALUES (?)').run('requested-demo-roster-v1');
  if(process.env.DB_PATH!==':memory:'){
    const directory=path.dirname(process.env.DB_PATH||'data/clinic.sqlite');
    writeFileSync(path.join(directory,'account-credentials.json'),JSON.stringify(credentials.map(({username,email,role,password})=>({username,email,role,password})),null,2),{mode:0o600});
  }
  const s = db.prepare('INSERT INTO services(id,name,duration,price,description) VALUES (?,?,?,?,?)');
  [[1,'Dental cleaning',30,1200,'A refreshing clean for a healthier smile.'],[2,'Dental consultation',30,600,'A complete check-up and a personalized care plan.'],[3,'Tooth filling',30,1800,'Restore and protect a tooth with gentle care.'],[4,'Teeth whitening',30,4500,'Bring a little more brightness to your smile.'],[5,'Orthodontic consultation',30,1000,'Explore your options for a beautifully aligned smile.'],[6,'Tooth extraction consultation',30,800,'Assess your tooth and discuss a comfortable treatment plan.']].forEach(x=>s.run(...x));
  const a = db.prepare('INSERT INTO appointments(patient_id,service_id,date,time,status,notes) VALUES (?,?,?,?,?,?)');
  for(let i=0;i<26;i++) a.run(2+i%4,1+i%6,clinicDateOffset(i<8 ? 0 : i<16 ? 1+Math.floor((i-8)/4) : -1-Math.floor((i-16)/3)),['09:00','09:30','10:00','10:30','11:00','13:00','13:30','14:00'][i%8],i>=16?(i%5===0?'Cancelled':'Completed'):i%3===0?'Pending':'Approved',i%4===0?'Routine dental check-up.':'');
  db.prepare('INSERT INTO followups(patient_id,service_id,date,note) VALUES (?,?,?,?)').run(2,1,dateOffset(14),'Keep your smile healthy with your next routine cleaning.');
  db.prepare('INSERT INTO notifications(user_id,message) VALUES (?,?)').run(2,'Welcome to NB MAGBANUA DENTAL CLINIC. Your next healthy smile starts here.');
}

// Apply new service defaults once; existing bookings keep their original 30 minutes.
if(!db.prepare('SELECT 1 FROM app_migrations WHERE name=?').get('service-durations-v1')){
  db.exec('BEGIN IMMEDIATE');
  try{
    for(const [name,duration] of [['Dental cleaning',60],['Dental consultation',30],['Tooth filling',60],['Teeth whitening',90],['Orthodontic consultation',30],['Tooth extraction consultation',30]])
      db.prepare('UPDATE services SET duration=? WHERE name=? AND duration=30').run(duration,name);
    db.prepare('INSERT INTO app_migrations(name) VALUES (?)').run('service-durations-v1');
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
}
for(const operation of ['INSERT','UPDATE'])db.exec(`CREATE TRIGGER IF NOT EXISTS prevent_appointment_overlap_${operation.toLowerCase()}
  BEFORE ${operation} ON appointments WHEN NEW.status IN ('Pending','Approved')
  BEGIN SELECT RAISE(ABORT,'Appointment time overlaps an active booking.') WHERE EXISTS (
    SELECT 1 FROM appointments a WHERE a.id!=NEW.id AND a.status IN ('Pending','Approved') AND a.date=NEW.date
    AND (a.dentist_id=NEW.dentist_id OR a.patient_id=NEW.patient_id)
    AND (CAST(substr(NEW.time,1,2) AS INTEGER)*60+CAST(substr(NEW.time,4,2) AS INTEGER)) < (CAST(substr(a.time,1,2) AS INTEGER)*60+CAST(substr(a.time,4,2) AS INTEGER)+a.duration)
    AND (CAST(substr(a.time,1,2) AS INTEGER)*60+CAST(substr(a.time,4,2) AS INTEGER)) < (CAST(substr(NEW.time,1,2) AS INTEGER)*60+CAST(substr(NEW.time,4,2) AS INTEGER)+NEW.duration)
  ); END;`);

// Patient identity survives staff promotions, including older accounts with clinical records.
db.exec("UPDATE users SET is_patient=1 WHERE role='patient' OR EXISTS (SELECT 1 FROM appointments WHERE patient_id=users.id) OR EXISTS (SELECT 1 FROM followups WHERE patient_id=users.id) OR EXISTS (SELECT 1 FROM account_role_changes WHERE target_id=users.id AND previous_role='patient')");
// Keep the owner an administrator so existing clinic permissions and records remain intact.
// Prefer the initial clinic account; older installations retain their first active administrator.
db.exec('BEGIN IMMEDIATE');
try{
  if(!db.prepare('SELECT id FROM users WHERE is_owner=1').get()){
    const owner=db.prepare("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY CASE WHEN username='yongco' THEN 0 ELSE 1 END,id LIMIT 1").get();
    if(owner)db.prepare('UPDATE users SET is_owner=1 WHERE id=?').run(owner.id);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS single_clinic_owner ON users(is_owner) WHERE is_owner=1;
    CREATE TRIGGER IF NOT EXISTS protect_clinic_owner_update BEFORE UPDATE ON users
      WHEN OLD.is_owner=1 AND (NEW.is_owner!=1 OR NEW.role!='admin' OR NEW.active!=1 OR NEW.id!=OLD.id)
      BEGIN SELECT RAISE(ABORT,'The clinic owner cannot be demoted or disabled.'); END;
    CREATE TRIGGER IF NOT EXISTS protect_clinic_owner_delete BEFORE DELETE ON users WHEN OLD.is_owner=1
      BEGIN SELECT RAISE(ABORT,'The clinic owner cannot be deleted.'); END;
    CREATE TRIGGER IF NOT EXISTS validate_clinic_owner_insert BEFORE INSERT ON users
      WHEN NEW.is_owner=1 AND (NEW.role!='admin' OR NEW.active!=1)
      BEGIN SELECT RAISE(ABORT,'The clinic owner must be an active administrator.'); END;
    CREATE TRIGGER IF NOT EXISTS validate_clinic_owner_update BEFORE UPDATE ON users
      WHEN NEW.is_owner=1 AND (NEW.role!='admin' OR NEW.active!=1)
      BEGIN SELECT RAISE(ABORT,'The clinic owner must be an active administrator.'); END;`);
  db.exec('COMMIT');
}catch(error){db.exec('ROLLBACK');throw error;}

for(const table of ['services','dentists'])if(!db.prepare(`PRAGMA table_info(${table})`).all().some(c=>c.name==='archived'))db.exec(`ALTER TABLE ${table} ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))`);

// Add distinct braces visits once; never rename or overwrite clinic-created services.
if(!db.prepare("SELECT name FROM app_migrations WHERE name='braces-visit-types-v1'").get()){
 db.exec('BEGIN IMMEDIATE');
 try{
  const add=db.prepare('INSERT INTO services(name,duration,price,description) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM services WHERE lower(name)=lower(?))');
  for(const [name,duration,price,description] of [
   ['Braces consultation',30,700,'Consultation to discuss braces and treatment planning. Provisional sample estimate; the clinic must confirm the fee and appointment length. Records and X-rays may cost extra.'],
   ['Braces installation',120,10000,'Visit to fit braces after assessment and treatment planning. Provisional sample: the listed amount is an initial payment estimate, not the full treatment package. The clinic must confirm the total cost, payment plan, and appointment length.'],
   ['Braces adjustment',30,1500,'Follow-up visit to review and adjust braces. Provisional sample estimate per visit; the clinic must confirm the fee, package inclusions, and appointment length.']
  ])add.run(name,duration,price,description,name);
  db.prepare('INSERT INTO app_migrations(name) VALUES (?)').run('braces-visit-types-v1');db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}

if(!db.prepare('PRAGMA table_info(appointments)').all().some(c=>c.name==='rejection_reason'))db.exec("ALTER TABLE appointments ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT ''");
