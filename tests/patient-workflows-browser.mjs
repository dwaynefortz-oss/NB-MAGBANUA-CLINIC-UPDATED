import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:3004',artifacts=`test-results/patient-workflows-${Date.now()}`;mkdirSync(artifacts,{recursive:true});
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:'3004',DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
const future=offset=>{const d=new Date();d.setDate(d.getDate()+offset);if(d.getDay()===0)d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
async function login(page,name){await page.goto(base);await page.locator('#auth-email').fill(name);await page.locator('#auth-password').fill('SeedFixture123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:name==='yongco'?'A brighter day starts here.':'Welcome back, dwaynelei.',exact:true}).waitFor();}
async function nav(page,name){if(await page.getByRole('button',{name:'Open navigation',exact:true}).isVisible())await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.locator('nav').getByRole('button',{name,exact:name!=='My appointments'}).click();}
const data=async page=>(await page.request.get(base+'/api/data')).json();
async function send(page,route,body,method='post'){const r=await page.request[method](base+'/api'+route,{data:body}),result=await r.json();assert.ok(r.ok(),JSON.stringify(result));return result;}
async function reload(page){await page.reload();await page.getByRole('heading',{name:'Welcome back, dwaynelei.',exact:true}).waitFor();}
async function allAppointmentIds(page){const ids=[];for(;;){ids.push(...await page.locator('#appointment-table [data-detail]').evaluateAll(els=>els.map(e=>Number(e.dataset.detail))));const next=page.getByRole('button',{name:'Next page',exact:true});if(await next.isDisabled())break;await next.click();}return ids;}
const upcoming=a=>['Pending','Approved'].includes(a.status)&&new Date(a.date+'T'+a.time)>new Date();
let browser;
try{
  await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',code=>reject(new Error('Server exited '+code)));setTimeout(()=>reject(new Error('Startup timed out')),10000).unref();});
  const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright'),installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_PATH||installed?{executablePath:process.env.BROWSER_PATH||installed}:{})});
  const owner=await browser.newPage(),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.stack||e.message));
  await login(owner,'yongco');await login(page,'dwaynelei');
  const addFollowup=async(note,day,time,book=false,approve=false,close=false)=>{
    const body={patient_id:2,service_id:1,dentist_id:2,date:future(day),time,note};await send(owner,'/followups',body);
    const f=(await data(owner)).followups.find(f=>f.note===note);
    if(!book)return f;
    const a=await send(page,'/appointments',{...body,followup_id:f.id});
    if(approve)await send(owner,'/appointments/'+a.id,{status:'Approved'},'patch');
    if(close)await send(owner,'/appointments/'+a.id,{status:'Cancelled'},'patch');
    return {...f,appointment_id:a.id};
  };
  const recommendation=await addFollowup('Patient recommendation to book',18,'13:00');
  await addFollowup('Patient pending follow-up',19,'14:00',true);
  const confirmed=await addFollowup('Patient confirmed follow-up',20,'15:00',true,true);
  const closed=await addFollowup('Patient closed follow-up',21,'16:00',true,true,true);
  await reload(page);

  // Overview prioritizes the next visit; selecting a date changes the list across all statuses.
  assert.equal(await page.locator('.patient-lifetime').evaluate(e=>e.open),false);
  assert.equal(await page.getByRole('tab',{name:'Completed',exact:true}).count(),0);
  const snapshot=await data(page),past=snapshot.appointments.filter(a=>a.status==='Completed').sort((a,b)=>b.date.localeCompare(a.date))[0];assert.ok(past);
  await page.locator(`.day[data-date="${past.date}"]`).click();
  await page.locator(`#appointment-table [data-detail="${past.id}"]`).waitFor();
  assert.equal(await page.locator('.day[aria-pressed="true"]').getAttribute('data-date'),past.date);
  assert.equal(await page.locator('#patient-day-date').inputValue(),past.date);
  assert.equal(await page.locator('#appointment-table tbody tr').count(),snapshot.appointments.filter(a=>a.date===past.date).length);
  await page.locator('#patient-day-date').fill(confirmed.date);await page.locator('#patient-day-date').dispatchEvent('change');
  await page.locator(`#appointment-table [data-detail="${confirmed.appointment_id}"]`).waitFor();
  assert.equal(await page.locator('.day[aria-pressed="true"]').getAttribute('data-date'),confirmed.date,'Date entry also updates the calendar month and selection');
  assert.equal(await page.getByText('Keep your patients’ care on track.',{exact:false}).count(),0);

  // Upcoming bookings and history are disjoint, exhaustive views of the patient's own records.
  await nav(page,'My appointments');const currentIds=await allAppointmentIds(page);
  assert.deepEqual(currentIds,snapshot.appointments.filter(upcoming).map(a=>a.id).sort((a,b)=>b-a));
  assert.ok(currentIds.includes(confirmed.appointment_id));assert.equal(currentIds.includes(closed.appointment_id),false);
  await nav(page,'Appointment history');const historyIds=await allAppointmentIds(page);
  assert.deepEqual(new Set(historyIds),new Set(snapshot.appointments.filter(a=>!upcoming(a)).map(a=>a.id)));
  assert.equal(historyIds.some(id=>currentIds.includes(id)),false);

  // Cancellation can be abandoned and remains a request until the clinic accepts it.
  await nav(page,'My appointments');await page.locator('#search-input').fill(String(confirmed.appointment_id));await page.locator(`[data-detail="${confirmed.appointment_id}"]`).click();
  await page.getByRole('dialog').getByText('Confirmed',{exact:true}).waitFor();await page.getByRole('button',{name:'Request cancellation',exact:true}).click();
  await page.getByRole('button',{name:'Keep appointment',exact:true}).click();assert.equal((await data(page)).appointments.find(a=>a.id===confirmed.appointment_id).request,'');
  await page.locator(`[data-detail="${confirmed.appointment_id}"]`).click();await page.getByRole('button',{name:'Request cancellation',exact:true}).click();await page.getByRole('button',{name:'Send cancellation request',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
  await page.getByText('Cancellation request sent. Awaiting clinic approval.',{exact:true}).waitFor();
  let a=(await data(page)).appointments.find(a=>a.id===confirmed.appointment_id);assert.equal(a.status,'Approved');assert.equal(a.request,'Cancellation');
  await page.locator(`[data-detail="${a.id}"]`).click();assert.equal(await page.getByRole('dialog').getByRole('button',{name:'Request reschedule',exact:true}).count(),0);await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await send(owner,'/appointments/'+a.id,{resolve:'accept'},'patch');await reload(page);await nav(page,'My appointments');await page.locator('#search-input').fill(String(a.id));assert.equal(await page.locator(`[data-detail="${a.id}"]`).count(),0);
  await nav(page,'Appointment history');await page.getByRole('tab',{name:'Cancelled',exact:true}).click();await page.locator('#search-input').fill(String(a.id));await page.locator(`[data-detail="${a.id}"]`).waitFor();

  // Recommendations, booked follow-ups, and closed visits have their own groups.
  await nav(page,'Follow up appointments');
  const recommendations=page.getByRole('region',{name:'Recommendations to book',exact:true}),active=page.getByRole('region',{name:'Upcoming follow-ups',exact:true}),history=page.getByRole('region',{name:'Follow-up history',exact:true});
  await recommendations.getByText('Patient recommendation to book',{exact:false}).waitFor();await active.getByText('Patient pending follow-up',{exact:false}).waitFor();await history.getByText('Patient confirmed follow-up',{exact:false}).waitFor();
  assert.equal(await history.getByRole('button',{name:'Schedule visit',exact:true}).count(),0);
  await send(owner,'/dentists/2',{available:false},'patch');await reload(page);await nav(page,'Follow up appointments');
  const rec=page.locator(`[data-patient-followup="${recommendation.id}"]`);assert.equal(await rec.getByRole('button',{name:'Schedule visit',exact:true}).isDisabled(),true);await rec.getByText(/Contact the clinic to update/).waitFor();await send(owner,'/dentists/2',{available:true},'patch');await reload(page);

  // Sunday explains the closure; changing dates restores available times and booking confirmation.
  await nav(page,'Services & dentists');assert.equal(await page.getByText('Estimated fee',{exact:true}).count(),9);await page.locator('[data-action="book"]').click();
  assert.equal(await page.locator('#app').evaluate(e=>e.inert),true);
  const sunday=new Date();sunday.setDate(sunday.getDate()+7+(7-sunday.getDay())%7);const sundayDate=`${sunday.getFullYear()}-${String(sunday.getMonth()+1).padStart(2,'0')}-${String(sunday.getDate()).padStart(2,'0')}`;
  await page.locator('#book-date').fill(sundayDate);await page.locator('#book-date').dispatchEvent('change');await page.getByText('The clinic is closed on Sundays. Choose another date.',{exact:true}).waitFor();assert.equal(await page.locator('#submit-booking').isDisabled(),true);
  await page.locator('#book-date').fill(future(24));await page.locator('#book-date').dispatchEvent('change');await page.locator('#booking-slots .slot:not([disabled])').first().click();await page.locator('#book-notes').fill('Patient workflow booking');await page.getByRole('button',{name:'Book appointment',exact:true}).click();await page.getByRole('heading',{name:'Confirm your appointment?',exact:true}).waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.locator('#book-notes').inputValue(),'Patient workflow booking');await page.getByRole('button',{name:'Book appointment',exact:true}).click();await page.getByRole('button',{name:'Confirm appointment',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(await page.locator('#app').evaluate(e=>e.inert),false);
  const created=(await data(page)).appointments.find(a=>a.notes==='Patient workflow booking');assert.ok(created);
  await nav(page,'My appointments');await page.locator(`[data-detail="${created.id}"]`).waitFor();

  // Completed services expose their dentist and details without sideways scrolling.
  await nav(page,'Service history');await page.getByRole('button',{name:'View visit details',exact:false}).first().click();await page.getByRole('dialog').getByText('Completed',{exact:true}).waitFor();await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:900});
    for(const name of ['Overview','My appointments','Services & dentists','Appointment history','Service history','Follow up appointments']){
      await nav(page,name);await page.waitForTimeout(220);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${name} fits ${width}px`);
      if(width<760){
        assert.equal(await page.locator('main .table-scroll').evaluateAll(els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)),true,`${name} needs no sideways scrolling`);
        for(const button of await page.locator('main td[data-label="Actions"] button,main .patient-followup-card button').all()){
          const box=await button.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width,`${name} action fits ${width}px`);
        }
      }
      if(name==='Services & dentists'){assert.equal(await page.getByText(/sample dentist profiles/).count(),0);await page.getByText('Accepting appointments',{exact:true}).first().waitFor();}
      await page.screenshot({path:`${artifacts}/${name.replaceAll(' ','-')}-${width}.png`,fullPage:true,animations:'disabled'});
    }
  }
  assert.deepEqual(errors,[]);console.log('Patient workflow browser checks passed: selected calendar dates, upcoming/history separation, cancellation confirmation and clinic review, grouped follow-ups, unavailable dentists, Sunday booking, confirmation preservation, service records and all 6 pages at 1440/768/390/320px. Screenshots: '+artifacts);
}finally{await browser?.close();child.kill();}
