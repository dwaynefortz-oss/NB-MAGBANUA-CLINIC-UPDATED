import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const port=3017,base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
let browser;
const artifacts='test-results/service-duration';mkdirSync(artifacts,{recursive:true});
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
 let owner;
 for(const [index,username] of ['yongco','angeles','dwaynelei'].entries()){
  const page=await signIn(username);if(!index)owner=page;
  await open(page,2);
  if(!await page.locator('.dentist-calendar-day.available').count()){
   await page.getByRole('button',{name:'Next month',exact:true}).click();await page.locator('.dentist-calendar-grid').waitFor();
  }
  assert.equal(await page.locator('.dentist-calendar-day.available span').first().textContent(),'Available');
  await page.locator('#calendar-service').selectOption('4');
  await page.locator('.dentist-calendar-day.available span').filter({hasText:'starts'}).first().waitFor();
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  await page.locator('nav [data-nav="appointments"]').click();
  await page.locator('[data-action="book"]').first().click();
  const order=await page.locator('#booking-form').evaluate(f=>[...f.querySelectorAll('input,select,textarea,#booking-slots')].map(e=>e.id));
  assert.deepEqual(order.slice(0,4),['book-date','book-service','book-dentist','booking-slots']);
  const date=await page.evaluate(i=>{const d=new Date();d.setDate(d.getDate()+28+i*3);if(d.getDay()===0)d.setDate(d.getDate()+1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');},index);
  await page.locator('#book-date').fill(date);await page.locator('#book-service').selectOption('4');await page.locator('#book-dentist').selectOption('2');
  await page.locator('#booking-duration').filter({hasText:'1 hour 30 minutes'}).waitFor();
  await page.locator('#booking-slots [data-time="09:00"]').filter({hasText:'10:30 AM'}).waitFor();
  assert.equal(await page.locator('#booking-slots [data-time="11:00"]').count(),0);
  assert.equal(await page.locator('#booking-slots [data-time="16:00"]').count(),0);
  await page.locator('#booking-slots [data-time="09:00"]').click();
  await page.locator('#book-service').selectOption('2');await page.locator('#booking-duration').filter({hasText:'30 minutes'}).waitFor();
  await page.locator('#booking-slots [data-time="11:00"]:not([disabled])').waitFor();
  assert.equal(await page.locator('#booking-slots [aria-pressed="true"]').count(),0);
  await page.locator('#book-service').selectOption('4');await page.locator('#booking-slots [data-time="09:00"]').filter({hasText:'10:30 AM'}).waitFor();
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:width<500?844:1080});
   await page.locator('#book-date').scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:`${artifacts}/${username}-${width}.png`});
  }
  if(username==='dwaynelei'){
   await page.locator('#booking-slots [data-time="09:00"]').click();
   await page.getByRole('button',{name:'Book appointment',exact:true}).click();
   await page.getByRole('dialog').getByText(/9:00 AM.*10:30 AM.*1 hour 30 minutes/).waitFor();
   await page.getByRole('button',{name:'Confirm appointment',exact:true}).click();await page.locator('#booking-form').waitFor({state:'detached'});
   const data=await page.evaluate(async()=>fetch('/api/data').then(r=>r.json()));
   assert.equal(data.appointments.find(a=>a.date===date&&a.time==='09:00').duration,90);
  }else await page.getByRole('button',{name:'Close dialog',exact:true}).click();
 }
 await owner.setViewportSize({width:1440,height:1080});await owner.locator('nav [data-nav="dentists"]').click();
 await owner.locator('[data-service-durations]').click();await owner.locator('#duration-service').selectOption('4');
 assert.equal(await owner.locator('#service-duration').inputValue(),'90');
 for(const width of [1440,390,320]){await owner.setViewportSize({width,height:900});await owner.screenshot({path:`${artifacts}/owner-service-editor-${width}.png`,fullPage:true});assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await owner.locator('#service-duration-unit').selectOption('hours');await owner.locator('#service-duration').fill('1.25');await owner.locator('#service-price').fill('5100.50');await owner.getByRole('button',{name:'Save service',exact:true}).click();
 await owner.locator('#service-duration-form').waitFor({state:'detached'});
 const state=await owner.evaluate(async()=>fetch('/api/data').then(r=>r.json()));assert.equal(state.services.find(s=>s.id===4).duration,75);assert.equal(state.services.find(s=>s.id===4).price,5100.50);
 assert.equal(state.appointments.find(a=>a.service_id===4&&a.dentist_id===2&&a.duration===90)?.duration,90);

 await owner.setViewportSize({width:390,height:900});
 await owner.locator('[data-catalogue-add="dentists"]').click();
 await owner.locator('#catalogue-name').fill('Dr. Browser Dentist');await owner.locator('#catalogue-specialty').fill('General dentistry');await owner.locator('#catalogue-description').fill('Provides dental care.');
 await owner.getByRole('button',{name:'Save dentist',exact:true}).click();await owner.locator('#catalogue-form').waitFor({state:'detached'});
 const card=owner.locator('.dentist-card').filter({hasText:'Dr. Browser Dentist'});await card.getByRole('button',{name:'Edit profile',exact:true}).click();await owner.locator('#catalogue-name').fill('Dr. Updated Dentist');await owner.getByRole('button',{name:'Save dentist',exact:true}).click();await owner.locator('#catalogue-form').waitFor({state:'detached'});
 await owner.locator('.dentist-card').filter({hasText:'Dr. Updated Dentist'}).getByRole('button',{name:'Archive dentist',exact:true}).click();await owner.locator('#confirm-catalogue-archive').click();await owner.locator('#confirm-catalogue-archive').waitFor({state:'detached'});
 await owner.getByRole('heading',{name:'Archived dentists',exact:true}).waitFor();assert.equal(await owner.getByRole('region',{name:'Archived services',exact:true}).locator('[data-catalogue-restore="dentists"]').count(),0);await owner.screenshot({path:artifacts+'/separate-archives-390.png',fullPage:true});await owner.locator('[data-catalogue-restore="dentists"]').click();await owner.locator('#confirm-catalogue-archive').click();await owner.locator('#confirm-catalogue-archive').waitFor({state:'detached'});
 await owner.locator('[data-catalogue-add="services"]').click();await owner.locator('#catalogue-name').fill('Browser service');await owner.locator('#catalogue-price').fill('1500.25');await owner.locator('#catalogue-duration').fill('45');await owner.locator('#catalogue-description').fill('Service details for patients.');
 await owner.screenshot({path:artifacts+'/owner-add-service-390.png'});await owner.getByRole('button',{name:'Save service',exact:true}).click();await owner.locator('#catalogue-form').waitFor({state:'detached'});
 const staffPage=await signIn('angeles');assert.equal(await staffPage.locator('[data-catalogue-add],[data-catalogue-edit],[data-catalogue-archive],[data-service-durations]').count(),0);await staffPage.close();
 console.log('Service duration browser checks passed: all three roles; service-aware calendar; date/service/dentist/time order; ranges; boundaries; service-change reset; confirmation; saved duration; owner price and duration edits; 1440/390/320px.');
}finally{await browser?.close();child.kill();}
