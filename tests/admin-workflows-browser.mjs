import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:3002';
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:'3002',DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
const artifactDir=`test-results/admin-workflows-${Date.now()}`;mkdirSync(artifactDir,{recursive:true});
let browser;
const future=offset=>{const d=new Date();d.setDate(d.getDate()+offset);if(d.getDay()===0)d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
async function login(page,username){await page.goto(base);await page.locator('#auth-email').fill(username);await page.locator('#auth-password').fill('SeedFixture123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:username==='yongco'?'A brighter day starts here.':`Welcome back, ${username}.`,exact:true}).waitFor();}
async function nav(page,name){if(await page.getByRole('button',{name:'Open navigation',exact:true}).isVisible())await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.locator('nav').getByRole('button',{name,exact:!['Appointments','My appointments'].includes(name)}).click();}
async function data(page){return (await page.request.get(base+'/api/data')).json();}
async function post(page,route,body){const response=await page.request.post(base+'/api'+route,{data:body});const result=await response.json();assert.ok(response.ok(),JSON.stringify(result));return result;}
async function patch(page,route,body){const response=await page.request.patch(base+'/api'+route,{data:body});const result=await response.json();assert.ok(response.ok(),JSON.stringify(result));return result;}
async function reload(page){await page.reload();await page.getByRole('heading',{name:'A brighter day starts here.',exact:true}).waitFor();}
try{
  await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',code=>reject(new Error('Server exited: '+code)));setTimeout(()=>reject(new Error('Server startup timed out')),10000).unref();});
  const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright');
  const installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_PATH||installed?{executablePath:process.env.BROWSER_PATH||installed}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1000},timezoneId:'Asia/Manila'}),errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));page.setDefaultTimeout(15000);
  await login(page,'yongco');
  await page.getByRole('heading',{name:'Clinic appointment summary',exact:true}).waitFor();
  const selected=page.locator('.day:not(.outside):not(.selected)').first(),selectedDate=await selected.getAttribute('data-date');await selected.click();
  const expectedDate=await page.evaluate(date=>new Date(date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}),selectedDate);
  await page.getByRole('heading',{name:'Appointments for '+expectedDate,exact:true}).waitFor();
  await page.getByRole('heading',{name:'Requests needing review',exact:true}).waitFor();

  // Appointment-specific actions cannot switch the patient; general recommendations can.
  const fixedVisit=(await data(page)).appointments.find(a=>a.patient_id===2&&['Pending','Approved'].includes(a.status));
  assert.ok(fixedVisit,'Prepared patient appointment is available');
  await nav(page,'Appointments');
  await page.locator('#search-input').fill(fixedVisit.patient_name);
  await page.locator(`[data-detail="${fixedVisit.id}"]`).first().click();
  await page.getByRole('button',{name:'Propose a new time',exact:true}).click();
  assert.equal(await page.locator('#book-patient').inputValue(),String(fixedVisit.patient_id));
  assert.equal(await page.locator('#book-patient').isDisabled(),true);
  assert.equal(await page.locator('#book-service').isDisabled(),true);
  assert.equal(await page.locator('#book-dentist').isDisabled(),true);
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.locator(`[data-detail="${fixedVisit.id}"]`).first().click();
  await page.getByRole('button',{name:'Recommend follow-up',exact:true}).click();
  assert.equal(await page.locator('#followup-patient').inputValue(),String(fixedVisit.patient_id));
  assert.equal(await page.locator('#followup-patient').isDisabled(),true);
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await nav(page,'Follow-ups');
  await page.getByRole('button',{name:'Recommend follow-up',exact:true}).click();
  assert.equal(await page.locator('#followup-patient').isDisabled(),false);
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();

  // A promoted patient remains selectable, including when booking from their recommendation.
  const advice={patient_id:4,service_id:1,dentist_id:1,date:future(60),time:'13:30',note:'Workflow follow-up advice'};
  await post(page,'/followups',advice);await post(page,'/accounts/4/promote',{});await reload(page);
  await nav(page,'Patients');await page.locator('#search-input').fill('paredes');await page.getByRole('button',{name:'View history',exact:true}).click();
  await page.getByRole('heading',{name:/^Upcoming appointments/}).waitFor();await page.getByRole('heading',{name:/^Past and closed records/}).waitFor();await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await nav(page,'Follow-ups');let card=page.locator('[data-admin-followup]').filter({hasText:advice.note});
  await card.getByRole('button',{name:'Schedule for patient',exact:true}).click();assert.equal(await page.locator('#book-patient').inputValue(),'4');assert.equal(await page.locator('#book-patient').isDisabled(),true);assert.equal(await page.locator('#book-patient option:checked').textContent(),'paredes');await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await card.getByRole('button',{name:'Edit recommendation',exact:true}).click();
  assert.equal(await page.locator('#followup-patient').inputValue(),'4');assert.equal(await page.locator('#followup-patient').isDisabled(),true);
  await page.locator('#followup-time').selectOption('14:00');await page.locator('#followup-note').fill('Updated workflow care instructions');
  await page.getByRole('button',{name:'Review changes',exact:true}).click();await page.getByRole('heading',{name:'Send these follow-up changes?',exact:true}).waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.locator('#followup-time').inputValue(),'14:00');
  await page.getByRole('button',{name:'Review changes',exact:true}).click();await page.getByRole('button',{name:'Confirm changes',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  card=page.locator('[data-admin-followup]').filter({hasText:'Updated workflow care instructions'});await card.getByText(/2:00 PM/).waitFor();
  await card.getByRole('button',{name:'Withdraw recommendation',exact:true}).click();await page.getByRole('button',{name:'Keep recommendation',exact:true}).click();
  await card.getByRole('button',{name:'Withdraw recommendation',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Withdraw recommendation',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  const history=page.getByRole('region',{name:'Follow-up history',exact:true});await history.getByText('Withdrawn',{exact:true}).waitFor();assert.equal(await card.getByRole('button',{name:'Schedule for patient',exact:true}).count(),0);
  await post(page,'/accounts/4/demote',{});

  // Pausing new bookings explains the scope and keeps every existing appointment.
  await nav(page,'Services & dentists');await page.getByRole('heading',{name:'Services & dentists',exact:true}).waitFor();
  const doctor=page.locator('.dentist-card').filter({hasText:'Dr. Sofia Reyes'}),before=(await data(page)).appointments;
  await doctor.getByRole('button',{name:'Pause new bookings',exact:true}).click();await page.getByText(/Existing appointments stay booked/).waitFor();await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await doctor.getByRole('button',{name:'Pause new bookings',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Stop new bookings',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.deepEqual((await data(page)).appointments,before);
  await doctor.getByRole('button',{name:'Allow new bookings',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Allow new bookings',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});

  // A rejection has its own status, tab, and count.
  const rejected=await post(page,'/appointments',{patient_id:2,service_id:1,dentist_id:1,date:future(61),time:'09:00'});await reload(page);await nav(page,'Appointments');await page.locator('#search-input').fill(String(rejected.id));
  await page.locator(`[data-detail="${rejected.id}"]`).click();await page.getByRole('button',{name:'Reject request',exact:true}).click();await page.locator('#rejection-reason').fill('The dentist is unavailable. Please choose another date.');await page.getByRole('button',{name:'Reject request',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  assert.equal((await data(page)).appointments.find(a=>a.id===rejected.id).status,'Rejected');await page.getByRole('tab',{name:'Rejected',exact:true}).click();await page.locator('#appointment-table').getByText('Rejected',{exact:true}).waitFor();

  const rejectedPatient=await browser.newPage({viewport:{width:390,height:900}});await login(rejectedPatient,'dwaynelei');await nav(rejectedPatient,'My appointments');
  const tabs=await rejectedPatient.getByRole('tab').allTextContents();assert.equal(tabs.indexOf('Rejected'),tabs.indexOf('Confirmed')+1);
  await rejectedPatient.getByRole('tab',{name:'Rejected',exact:true}).click();await rejectedPatient.locator('#appointment-table').getByText('Reason: The dentist is unavailable. Please choose another date.',{exact:true}).waitFor();
  for(const width of [1440,390,320]){await rejectedPatient.setViewportSize({width,height:900});assert.equal(await rejectedPatient.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await rejectedPatient.screenshot({path:artifactDir+'/patient-rejected-'+width+'.png',fullPage:true});}
  await rejectedPatient.locator(`[data-detail="${rejected.id}"]`).click();await rejectedPatient.getByRole('dialog').getByText('Reason for rejection',{exact:true}).waitFor();await rejectedPatient.getByRole('dialog').getByText('The dentist is unavailable. Please choose another date.',{exact:true}).waitFor();await rejectedPatient.close();

  // Patient responses work for proposals unrelated to any follow-up recommendation.
  const booking=await post(page,'/appointments',{patient_id:2,service_id:1,dentist_id:1,date:future(62),time:'09:00'});
  await patch(page,'/appointments/'+booking.id,{propose:true,date:future(62),time:'10:00'});
  const patient=await browser.newPage({viewport:{width:390,height:844}});patient.on('pageerror',e=>errors.push(e.message));await login(patient,'dwaynelei');await nav(patient,'Follow up appointments');
  let inbox=patient.getByRole('region',{name:'Schedule changes awaiting your response',exact:true});await inbox.getByRole('button',{name:'Accept proposed time',exact:true}).click();
  await patient.getByRole('dialog').getByRole('button',{name:'Go back',exact:true}).click();assert.equal((await data(patient)).appointments.find(a=>a.id===booking.id).time,'09:00');
  await inbox.getByRole('button',{name:'Accept proposed time',exact:true}).click();await patient.getByRole('dialog').getByRole('button',{name:'Accept proposed time',exact:true}).click();await patient.getByRole('dialog').waitFor({state:'hidden'});assert.equal((await data(patient)).appointments.find(a=>a.id===booking.id).time,'10:00');
  await patch(page,'/appointments/'+booking.id,{propose:true,date:future(62),time:'11:00'});await patient.reload();await patient.getByRole('heading',{name:'Welcome back, dwaynelei.',exact:true}).waitFor();await nav(patient,'Follow up appointments');
  inbox=patient.getByRole('region',{name:'Schedule changes awaiting your response',exact:true});
  await inbox.getByRole('button',{name:'View appointment',exact:true}).click();
  await patient.getByRole('dialog').getByRole('button',{name:'Decline proposed time',exact:true}).click();await patient.getByRole('dialog').getByRole('button',{name:'Decline proposed time',exact:true}).click();await patient.getByRole('dialog').waitFor({state:'hidden'});assert.equal((await data(patient)).appointments.find(a=>a.id===booking.id).time,'10:00');
  // If another booking takes the proposed time, acceptance reports the conflict and keeps the original visit.
  await patch(page,'/appointments/'+booking.id,{propose:true,date:future(62),time:'13:00'});
  await post(page,'/appointments',{patient_id:3,service_id:1,dentist_id:1,date:future(62),time:'13:00'});
  await patient.reload();await patient.getByRole('heading',{name:'Welcome back, dwaynelei.',exact:true}).waitFor();await nav(patient,'Follow up appointments');
  await inbox.getByRole('button',{name:'Accept proposed time',exact:true}).click();
  await patient.getByRole('dialog').getByRole('button',{name:'Accept proposed time',exact:true}).click();
  await patient.getByRole('dialog').getByText('This appointment overlaps another booking. Please choose another time.',{exact:true}).waitFor();
  assert.equal((await data(patient)).appointments.find(a=>a.id===booking.id).time,'10:00');
  await patient.screenshot({path:artifactDir+'/proposal-conflict-phone.png',fullPage:true,animations:'disabled'});
  await patient.close();

  // Sunday belongs to the week ending on Sunday. Controls stay usable at every size.
  await page.clock.setFixedTime(new Date('2026-11-29T11:00:00+08:00'));
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:900});
    await nav(page,'Schedule');await page.getByRole('button',{name:'Today',exact:true}).click();
    await page.getByRole('heading',{name:'November 23 – November 29, 2026',exact:true}).waitFor();
    assert.equal(await page.locator('.week-day.today').count(),1);
    const current=await page.locator('.schedule-panel .panel-title').textContent();
    await page.getByRole('button',{name:'Next week',exact:true}).click();assert.notEqual(await page.locator('.schedule-panel .panel-title').textContent(),current);
    await page.getByRole('button',{name:'Previous week',exact:true}).click();assert.equal(await page.locator('.schedule-panel .panel-title').textContent(),current);
    for(const name of ['Overview','Appointments','Patients','Schedule','Services & dentists','Follow-ups','Account management']){
      await nav(page,name);await page.waitForTimeout(220);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${name} fits ${width}px`);
      if(width<760){
        assert.equal(await page.locator('table.responsive-records').evaluateAll(tables=>tables.every(t=>t.scrollWidth<=t.clientWidth+1)),true,`${name} record cards need no horizontal scroll`);
        for(const action of await page.locator('main td[data-label="Actions"] button').all()){
          const box=await action.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width,`${name} action fits ${width}px`);
        }
      }
      if(name==='Account management')await page.getByText(/Philippine time/).first().waitFor();
      await page.screenshot({path:`${artifactDir}/${name.replaceAll(' ','-')}-${width}.png`,fullPage:true,animations:'disabled'});
    }
  }
  assert.deepEqual(errors,[]);
  console.log(`Admin workflow browser checks passed: patient identity, recommendation edits/withdrawal, rejection, proposal responses, dentist availability, Sunday and phone schedules, all seven pages at 1440/768/390/320px. Screenshots: ${artifactDir}`);
}finally{await browser?.close();child.kill();}
