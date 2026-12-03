import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const port=3018,base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
let browser;
const artifacts='test-results/patient-print';mkdirSync(artifacts,{recursive:true});
async function signIn(username){
  const page=await browser.newPage({viewport:{width:1440,height:1080}});
  page.setDefaultTimeout(10000);
  await page.goto(base);await page.locator('#auth-email').fill(username);await page.locator('#auth-password').fill('SeedFixture123!');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('main h1').waitFor();
  await page.locator(username==='dwaynelei'?'nav [data-nav="services"]':'nav [data-nav="dentists"]').click();return page;
}
async function open(page,id=1){await page.locator(`[data-dentist-calendar="${id}"]`).click();await page.locator('.dentist-calendar-grid').waitFor();}
async function selectDate(page,date){
  for(let i=0;i<4&&!(await page.locator(`[data-cal-date="${date}"]`).count());i++){
    await page.getByRole('button',{name:'Next month',exact:true}).click();await page.locator('.dentist-calendar-grid').waitFor();
  }
  await page.locator(`[data-cal-date="${date}"]`).click();
}
try{
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',c=>reject(Error('Server exited '+c)));setTimeout(()=>reject(Error('Startup timed out')),10000).unref();});
 const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright');
 const installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
 browser=await chromium.launch({headless:true,...(installed?{executablePath:installed}:{})});
 const page=await signIn('angeles');
 const data=await page.evaluate(async()=>fetch('/api/data').then(r=>r.json()));
 const patient=data.patients[0],template=data.appointments.find(a=>a.patient_id===patient.id);
 data.appointments=data.appointments.filter(a=>a.patient_id!==patient.id).concat(Array.from({length:60},(_,i)=>({...template,id:90000+i,status:['Pending','Approved','Completed','Cancelled','Rejected'][i%5],notes:i===0?'<img src=x onerror="alert(1)">':('Long note to verify wrapped details and page breaks. ').repeat(5)})));
 const route=intercept=>intercept.fulfill({json:data});await page.route('**/api/data',route);await page.reload();await page.locator('main h1').waitFor();
 await page.locator('nav [data-nav="patients"]').click();await page.locator(`[data-patient="${patient.id}"]`).click();
 await page.getByRole('button',{name:'Export log',exact:true}).click();await page.getByRole('button',{name:'Open print preview',exact:true}).click();
 assert.equal(await page.locator('.patient-print-preview tbody tr').count(),60);
 assert.equal(await page.locator('.patient-print-preview tbody img').count(),0,'Notes are escaped, not interpreted as HTML');
 await page.locator('.patient-print-preview .print-clinic-logo').evaluate(img=>img.decode());
 assert.equal(await page.locator('.patient-print-preview .print-clinic-logo').evaluate(img=>img.naturalWidth>0),true,'Clinic logo loads in the print header');
 await page.evaluate(()=>{window.__prints=0;window.print=()=>window.__prints++;});await page.locator('#print-patient-log').click();assert.equal(await page.evaluate(()=>window.__prints),1);
 for(const width of [1440,390,320]){
  await page.setViewportSize({width,height:900});
  const box=await page.locator('#print-patient-log').boundingBox();assert(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=900,'Print action stays in the viewport');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:`${artifacts}/preview-${width}.png`});
 }
 await page.emulateMedia({media:'print'});assert.equal(await page.locator('#app').isVisible(),false);assert.equal(await page.locator('#patient-print-root').isVisible(),true);
 const pdf=await page.pdf({path:artifacts+'/multi-page-report.pdf',preferCSSPageSize:true,printBackground:true});
 const pages=[...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length;assert(pages>1,'Long report paginates');
 assert.equal(await page.locator('#patient-print-root thead').evaluate(e=>getComputedStyle(e).display),'table-header-group');
 await page.emulateMedia({media:'screen'});await page.locator('#return-patient-history').click();assert.equal(await page.locator('#patient-print-root').count(),0);
 await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.setViewportSize({width:1440,height:900});
 // A patient with no records still has a clear printable report.
 data.appointments=data.appointments.filter(a=>a.patient_id!==patient.id);await page.reload();await page.locator('main h1').waitFor();
 await page.locator('nav [data-nav="patients"]').click();await page.locator(`[data-patient="${patient.id}"]`).click();await page.locator('#export-patient-log').click();await page.locator('#confirm-patient-export').click();
 await page.getByRole('region',{name:'Printable patient appointment report'}).getByText('No appointment history yet.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Close dialog',exact:true}).click();assert.equal(await page.locator('#patient-print-root').count(),0);
 // The all-patient export ignores search filters and uses fresh server records.
 await page.locator('#search-input').fill('no-patient-matches-this-filter');
 await page.getByRole('button',{name:'Export all patient records',exact:true}).click();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.locator('#patient-print-root').count(),0);
 await page.getByRole('button',{name:'Export all patient records',exact:true}).click();await page.locator('#confirm-all-patient-export').click();
 await page.getByRole('heading',{name:'All patient records print preview',exact:true}).waitFor();
 const complete=await page.evaluate(async()=>fetch('/api/patients/export').then(r=>r.json()));
 assert.equal(await page.locator('.patient-print-preview [data-report-patient]').count(),complete.patients.length);
 for(const p of complete.patients){const section=page.locator(`.patient-print-preview [data-report-patient="${p.id}"]`);assert.ok((await section.textContent()).includes(p.name));const expected=complete.appointments.filter(a=>a.patient_id===p.id);assert.equal(await section.locator('tbody tr').count(),Math.max(1,expected.length));}
 for(const width of [1440,320]){await page.setViewportSize({width,height:900});const box=await page.locator('#print-patient-log').boundingBox();assert(box.x>=0&&box.x+box.width<=width&&box.y+box.height<=900);await page.screenshot({path:`${artifacts}/all-patients-${width}.png`});}
 await page.locator('#return-patient-history').click();assert.equal(await page.locator('#patient-print-root').count(),0);assert.equal(await page.locator('#search-input').inputValue(),'no-patient-matches-this-filter');
 console.log(`Patient print checks passed: 60 records across ${pages} PDF pages, escaped notes, all statuses, empty state, visible print controls at 1440/390/320px, and cleanup.`);
}finally{await browser?.close();child.kill();}
