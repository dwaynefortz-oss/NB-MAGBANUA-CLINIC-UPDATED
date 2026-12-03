import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const port=3016,base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
let browser;
const artifacts='test-results/dentist-calendar';mkdirSync(artifacts,{recursive:true});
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
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_PATH||installed?{executablePath:process.env.BROWSER_PATH||installed}:{})});
  const admin=await signIn('angeles');await open(admin);
  // Tomorrow avoids elapsed current-day slots, including near midnight.
  const date=await admin.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+2);if(d.getDay()===0)d.setDate(d.getDate()+1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');});
  await selectDate(admin,date);
  const selectedCell=admin.locator(`[data-cal-date="${date}"]`);
  assert.equal(await selectedCell.getAttribute('aria-pressed'),'true');
  assert.equal(await selectedCell.locator('.dentist-calendar-check').count(),1);
  const selectionLabel=await admin.locator('.dentist-calendar-picked').innerText();
  assert.match(selectionLabel,/Selected date:/);
  await admin.locator('#calendar-service').focus();
  assert.equal(await selectedCell.evaluate(el=>getComputedStyle(el).outlineStyle),'solid','Selection persists after focus leaves the day');
  assert.equal(await selectedCell.evaluate(el=>getComputedStyle(el).borderTopWidth),'3px','Selected date has a persistent thick border independent of focus');
  const alternateDate=await admin.locator('[data-cal-date]:not([disabled]):not([aria-pressed="true"])').last().getAttribute('data-cal-date');
  await selectDate(admin,alternateDate);
  assert.equal(await selectedCell.getAttribute('aria-pressed'),'false');
  assert.equal(await selectedCell.locator('.dentist-calendar-check').count(),0);
  assert.notEqual(await admin.locator('.dentist-calendar-picked').innerText(),selectionLabel);
  assert.equal(await admin.locator('.dentist-calendar-check').count(),1,'Only the selected day has a checkmark');
  await selectDate(admin,date);
  await admin.screenshot({path:`${artifacts}/admin-selected-available-1440.png`});
  const save=admin.getByRole('button',{name:'Mark date unavailable',exact:true});
  // A rejected save must show its error and leave an actionable retry.
  const fail=route=>route.request().method()==='PUT'?route.fulfill({status:500,json:{error:'Calendar save failed. Try again.'}}):route.continue();
  await admin.route('**/api/dentists/1/calendar',fail);await save.click();await admin.getByRole('alert').filter({hasText:'Calendar save failed.'}).waitFor();
  await admin.unroute('**/api/dentists/1/calendar',fail);await save.click();
  await admin.getByRole('button',{name:'Reopen this date',exact:true}).waitFor({state:'visible'});
  await admin.locator('#save-dentist-date:not([disabled])').waitFor();
  assert.equal(await admin.locator(`[data-cal-date="${date}"]`).getAttribute('class'),'dentist-calendar-day unavailable selected');
  for(const width of [1440,768,390,320]){
    await admin.setViewportSize({width,height:width<500?844:1080});
    await admin.locator('.dentist-calendar-grid').scrollIntoViewIfNeeded();
    const bounds=await admin.locator('.dentist-calendar-grid').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=width);
    assert.equal(await admin.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await admin.screenshot({path:`${artifacts}/admin-${width}.png`});
  }
  const patient=await signIn('dwaynelei');await open(patient);await selectDate(patient,date);
  assert.equal(await patient.locator(`[data-cal-date="${date}"] .dentist-calendar-check`).count(),1);
  assert.match(await patient.locator('.dentist-calendar-picked').innerText(),/Selected date:/);
  assert.equal(await patient.locator('#save-dentist-date').count(),0);
  assert.equal(await patient.locator('#book-calendar-date').count(),0);
  await patient.setViewportSize({width:390,height:844});await patient.locator('.dentist-calendar-grid').scrollIntoViewIfNeeded();
  await patient.screenshot({path:`${artifacts}/patient-unavailable-390.png`});
  await patient.getByRole('button',{name:'Close dialog',exact:true}).click();
  await patient.locator('[data-action="book"]').click();await patient.locator('#book-date').fill(date);
  await patient.locator('.booking-unavailable').filter({hasText:'This dentist is unavailable on this date.'}).waitFor();
  assert.equal(await patient.locator('#submit-booking').isDisabled(),true);
  const offOption=patient.locator('#book-dentist option[value="1"]');
  assert.equal(await offOption.isDisabled(),true);
  assert.match(await offOption.textContent(),/Unavailable on this date/);
  assert.equal(await patient.locator('#book-dentist').inputValue(),'','Blocked dentist must not remain selected');
  await patient.locator('#book-dentist').selectOption('2');
  await patient.locator('#booking-slots button:not([disabled])').first().waitFor();
  await patient.locator('#booking-slots button:not([disabled])').first().click();
  // Blocking the chosen dentist on a date change clears both dentist and time.
  await admin.request.put(base+'/api/dentists/2/calendar',{data:{date,unavailable:true}});
  await patient.locator('#book-date').dispatchEvent('change');
  await patient.locator('.booking-unavailable').waitFor();
  assert.equal(await patient.locator('#book-dentist').inputValue(),'');
  assert.equal(await patient.locator('#book-dentist option[value="2"]').isDisabled(),true);
  assert.equal(await patient.locator('#booking-slots [aria-pressed="true"]').count(),0);
  await admin.request.put(base+'/api/dentists/2/calendar',{data:{date,unavailable:false}});
  await patient.locator('#book-date').dispatchEvent('change');
  await patient.locator('#booking-slots button:not([disabled])').first().waitFor();
  assert.equal(await patient.locator('#book-dentist option[value="2"]').isDisabled(),false);
  assert.equal(await patient.locator('#book-dentist').inputValue(),'2');
  await patient.screenshot({path:`${artifacts}/patient-date-aware-dentist-390.png`});
  await patient.getByRole('button',{name:'Close dialog',exact:true}).click();
  const owner=await signIn('yongco');await open(owner);await selectDate(owner,date);
  await owner.getByRole('button',{name:'Reopen this date',exact:true}).click();
  await owner.getByRole('button',{name:'Mark date unavailable',exact:true}).waitFor();
  await owner.locator('#save-dentist-date:not([disabled])').waitFor();
  await open(patient);await selectDate(patient,date);await patient.locator('#book-calendar-date').click();
  assert.equal(await patient.locator('#book-date').inputValue(),date);
  assert.equal(await patient.locator('#book-dentist').inputValue(),'1');
  await patient.locator('#booking-slots button:not([disabled])').first().click();
  await patient.getByRole('button',{name:'Book appointment',exact:true}).click();
  await patient.getByRole('button',{name:'Confirm appointment',exact:true}).click();
  await patient.locator('#booking-form').waitFor({state:'detached'});
  // Failed loads expose a retry rather than an empty calendar.
  await patient.setViewportSize({width:1440,height:1080});
  const failLoad=route=>route.fulfill({status:500,json:{error:'Unable to load calendar.'}});
  await patient.route('**/api/dentists/1/calendar?*',failLoad);await patient.locator('[data-dentist-calendar="1"]').click();
  await patient.locator('#retry-dentist-calendar').waitFor();
  await patient.unroute('**/api/dentists/1/calendar?*',failLoad);await patient.locator('#retry-dentist-calendar').click();
  await patient.locator('.dentist-calendar-grid').waitFor();
  await patient.keyboard.press('Escape');assert.equal(await patient.locator('.app-modal').count(),0);
  console.log('Passed: admin blocks date; patient sees blocked calendar and cannot book; owner reopens; patient books selected date; save/load errors recover; desktop/tablet/mobile layout.');
}finally{await browser?.close();child.kill();}
