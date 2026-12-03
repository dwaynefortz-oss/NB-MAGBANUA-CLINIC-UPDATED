import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DatabaseSync } from 'node:sqlite';

// Deterministic, editable SVG built from the canonical Mermaid schema.
const source = (await fs.readFile(new URL('../docs/erd.mmd', import.meta.url), 'utf8')).replace(/\r\n/g,'\n');
const width = 3500, height = 1840, boxWidth = 300, row = 27, header = 36;
const positions = {
  email_verifications: [1950, 900],
  dentist_unavailable_dates: [1460, 890],
  users: [80, 390], services: [500, 160], dentists: [1100, 160],
  appointments: [760, 390], followups: [1460, 390],
  notifications: [80, 890], reschedules: [760, 890],
  sessions: [2350, 250], resets: [2800, 250],
  password_authorizations: [2350, 530], account_role_changes: [2800, 530],
  credential_attempts: [2350, 1500], app_migrations: [2800, 1500],
  google_verifications: [2350,900], verification_challenges: [2800,900], verification_limits: [1950,1500],
};
const tables = {};
for (const match of source.matchAll(/^    (\w+) \{\n([\s\S]*?)^    \}/gm)) {
  const fields = [...match[2].matchAll(/^\s+(INTEGER|TEXT|BLOB) (\w+)(?: ((?:PK|FK|UK)(?:, (?:PK|FK|UK))*))?/gm)]
    .map(([, type, name, key]) => ({ type, name, key: key || (name === 'dentist_id' ? 'REF' : '') }));
  const [x, y] = positions[match[1]];
  tables[match[1]] = { x, y, fields, h: header + fields.length * row };
}
// Read schema metadata only. Do not import database.js: its startup migrations write data.
try { process.loadEnvFile(); } catch {}
const db = new DatabaseSync(process.env.DB_PATH || 'data/clinic.sqlite', {readOnly:true});
const liveTables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(t=>t.name).sort();
const legacyNames=liveTables.filter(name=>!tables[name]);
const legacyTables=legacyNames.map(name=>({name,fields:db.prepare(`PRAGMA table_info(${name})`).all(),relationships:db.prepare(`PRAGMA foreign_key_list(${name})`).all()}));
if(legacyNames.some(name=>!['google_verifications','verification_challenges','verification_limits'].includes(name)))throw new Error('Unexpected table needs review in the ERD.');
for(const [name,t] of Object.entries(tables)){
  const actual=db.prepare(`PRAGMA table_info(${name})`).all().map(f=>f.name).sort();
  if(JSON.stringify(actual)!==JSON.stringify(t.fields.map(f=>f.name).sort()))throw new Error(`ERD fields do not match current table: ${name}`);
}
db.close();
for(const table of legacyTables){
  const [x,y]=positions[table.name];
  const fields=table.fields.map(f=>({name:f.name,type:f.type,key:f.pk?'PK':''}));
  tables[table.name]={x,y,fields,h:header+fields.length*row};
}
const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="white"/>
<style>text{font-family:Arial,Helvetica,sans-serif;fill:#111}.heading{font-size:28px;font-weight:700}.sub{font-size:17px;fill:#444}.entity{font-size:20px;font-weight:700}.field{font-size:17px}.key{font-size:12px;font-weight:700}.wire{fill:none;stroke:#222;stroke-width:1.5}.box{fill:white;stroke:#222;stroke-width:1.5}</style>
<text x="55" y="44" class="heading">NB MAGBANUA DENTAL CLINIC</text>
<text x="55" y="74" class="sub">Complete SQLite ERD / ${Object.keys(tables).length} tables / One unified diagram</text>`];
function anchor(name, side, field = 'id') {
  const t = tables[name];
  if (side === 'top') return [t.x + boxWidth / 2, t.y];
  if (side === 'bottom') return [t.x + boxWidth / 2, t.y + t.h];
  const index = t.fields.findIndex(f => f.name === field);
  return [t.x + (side === 'right' ? boxWidth : 0), t.y + header + row * (index + .5)];
}
function symbol(p, next, kind) {
  const dx = next[0] - p[0], dy = next[1] - p[1], length = Math.hypot(dx, dy);
  const ux = dx / length, uy = dy / length;
  const point = (d, cross = 0) => [p[0] + ux*d - uy*cross, p[1] + uy*d + ux*cross];
  const line = (a,b) => out.push(`<path class="wire" d="M${a} L${b}"/>`);
  if (kind === 'many') {
    line(point(0,-8),point(13)); line(point(0,8),point(13));
  } else line(point(8,-8),point(8,8));
  if (kind === 'one') line(point(17,-8),point(17,8));
  else { const c = point(23); out.push(`<circle cx="${c[0]}" cy="${c[1]}" r="5.5" fill="white" stroke="#222" stroke-width="1.5"/>`); }
}
function edge(parent, ps, child, cs, field, bends, required = false, logical = false, parentField = 'id') {
  const a = anchor(parent,ps,parentField), b = anchor(child,cs,field);
  const points = [a, ...bends(a,b), b];
  out.push(`<polyline class="wire" ${logical ? 'stroke-dasharray="7 5"' : ''} points="${points.map(p=>p.join(',')).join(' ')}"/>`);
  symbol(a,points[1],required?'one':'optional');
  symbol(b,points.at(-2),'many');
}
// Short, orthogonal routes stay inside their own subject area.
edge('users','right','appointments','left','patient_id',(a,b)=>[[620,a[1]],[620,b[1]]]);
edge('users','top','followups','top','patient_id',(a,b)=>[[a[0],365],[b[0],365]]);
edge('users','bottom','notifications','top','user_id',(a,b)=>[[a[0],820],[b[0],820]]);
edge('services','bottom','appointments','top','service_id',(a,b)=>[[a[0],340],[b[0],340]]);
edge('services','right','followups','right','service_id',(a,b)=>[[850,a[1]],[850,350],[1810,350],[1810,b[1]]]);
edge('dentists','bottom','appointments','right','dentist_id',(a,b)=>[[a[0],345],[1340,345],[1340,b[1]]],true,true);
edge('dentists','right','followups','right','dentist_id',(a,b)=>[[1785,a[1]],[1785,b[1]]],true,true);
edge('appointments','right','followups','left','appointment_id',(a,b)=>[[1390,a[1]],[1390,b[1]]]);
edge('appointments','bottom','reschedules','top','appointment_id',(a,b)=>[[a[0],840],[b[0],840]],true);
edge('appointments','left','notifications','right','appointment_id',(a,b)=>[[700,a[1]],[700,b[1]]]);
edge('dentists','right','dentist_unavailable_dates','right','dentist_id',(a,b)=>[[1830,a[1]],[1830,b[1]]],true);
edge('users','right','dentist_unavailable_dates','left','updated_by',(a,b)=>[[500,a[1]],[500,1185],[1380,1185],[1380,b[1]]],true);
edge('users','top','sessions','left','user_id',(a,b)=>[[a[0],120],[2260,120],[2260,b[1]]]);
edge('users','top','resets','left','user_id',(a,b)=>[[a[0],100],[2730,100],[2730,b[1]]]);
edge('users','top','password_authorizations','left','user_id',(a,b)=>[[a[0],140],[2300,140],[2300,b[1]]],true);
edge('users','left','account_role_changes','left','actor_id',(a,b)=>[[50,a[1]],[50,1250],[2730,1250],[2730,b[1]]],true);
edge('users','left','account_role_changes','left','target_id',(a,b)=>[[30,a[1]],[30,1280],[2760,1280],[2760,b[1]]],true);
for (const [name,t] of Object.entries(tables)) {
  out.push(`<g><rect class="box" x="${t.x}" y="${t.y}" width="${boxWidth}" height="${t.h}"/>
  <rect x="${t.x}" y="${t.y}" width="${boxWidth}" height="${header}" fill="#acd5e8" stroke="#222" stroke-width="1.5"/>
  <text class="entity" x="${t.x+boxWidth/2}" y="${t.y+24}" text-anchor="middle">${name === 'users_ref' ? 'users (reference)' : name}</text>
  <path class="wire" d="M${t.x+54},${t.y+header} V${t.y+t.h} M${t.x},${t.y+header+row} H${t.x+boxWidth}"/>`);
  t.fields.forEach((f,i)=>out.push(`<text class="key" x="${t.x+27}" y="${t.y+header+i*row+19}" text-anchor="middle">${f.key}</text><text class="field" x="${t.x+66}" y="${t.y+header+i*row+19}">${esc(f.name)}</text>`));
  out.push('</g>');
}
out.push(`<rect class="box" x="80" y="1320" width="360" height="265"/>
<text class="entity" x="260" y="1352" text-anchor="middle">Reading the diagram</text>`);
for (const [i,kind,label] of [['0','one','Exactly one'],['1','optional','Zero or one'],['2','many','Zero or many']]) {
  const y=1383+Number(i)*37;
  out.push(`<path class="wire" d="M100,${y} H170"/><text class="field" x="190" y="${y+6}">${label}</text>`);
  symbol([170,y],[100,y],kind);
}
out.push(`<text class="sub" x="100" y="1504">PK: primary / FK: foreign</text>
<text class="sub" x="100" y="1529">UK: unique / REF: application link</text>
<text class="sub" x="100" y="1554">Dashed: dentist application links</text>
<text class="entity" x="520" y="1352">SCHEMA NOTES</text>
<text class="sub" x="520" y="1390">Patients, staff, and the owner share users.</text>
<text class="sub" x="520" y="1420">Circles reflect nullable database references; application validation can be stricter.</text>
<text class="sub" x="520" y="1450">Date blocks have the composite primary key: dentist_id + date.</text>
<text class="sub" x="520" y="1480">appointments.duration preserves the time reserved when the appointment was booked.</text>
<text class="sub" x="520" y="1510">rejection_reason explains declined requests; archived hides catalogue entries from new bookings.</text>
<text class="sub" x="520" y="1540">email_verifications stores temporary OTP challenges; JSON identities are not declared foreign keys.</text>
<text class="sub" x="55" y="1740">Active appointments (Pending / Approved): unique start times per dentist and patient, plus database triggers preventing duration overlaps.</text>
<text class="sub" x="55" y="1620">Legacy verification tables: google_verifications, verification_challenges, verification_limits. They remain in SQLite but are not used by the current flow.</text>
<text class="sub" x="55" y="1650">resets also remains for compatibility. Current OTP recovery uses email_verifications and password_authorizations.</text>
<text class="sub" x="55" y="1770">${Object.keys(tables).length} tables / 17 relationships. Every entity appears once. Fields verified against read-only database metadata.</text>
<text class="sub" x="55" y="1810">Sources: server/database.js + server/account-access.js + docs/erd.mmd / Regenerate: node scripts/generate-erd.mjs</text></svg>`);
const svg = out.join('\n');
await fs.writeFile(new URL('../docs/erd.svg',import.meta.url),svg);
await sharp(Buffer.from(svg)).png().toFile(fileURLToPath(new URL('../docs/erd.png',import.meta.url)));
console.log(`Generated docs/erd.svg and docs/erd.png (${Object.keys(tables).length} tables).`);
