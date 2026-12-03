import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const port=3023,base=`http://127.0.0.1:${port}`,artifacts='test-results/owner-overview';mkdirSync(artifacts,{recursive:true});
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});let browser;
try{
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',c=>reject(Error('Server exited '+c)));setTimeout(()=>reject(Error('Startup timed out')),10000).unref();});
 const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright');const installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
 browser=await chromium.launch({headless:true,...(installed?{executablePath:installed}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1000},timezoneId:'Asia/Manila'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-01-15T04:00:00Z')});
 const login=async(page,username)=>{await page.goto(base);await page.locator('#auth-email').fill(username);await page.locator('#auth-password').fill('SeedFixture123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('nav').waitFor();};
 await login(page,'yongco');const data=await (await page.request.get(base+'/api/data')).json();const template=data.appointments[0];
 const statuses=['Pending','Pending','Approved','Approved','Completed','Cancelled','Rejected'];
 data.appointments=statuses.map((status,i)=>({...template,id:9000+i,date:'2026-01-20',time:'09:00',status,request:'',service_id:i<4?1:2,service:i<4?'Cleaning':'Consultation'}));
 data.appointments.push({...template,id:9010,date:'2025-12-01',status:'Completed',service_id:1,service:'Cleaning'},{...template,id:9011,date:'2026-02-01',status:'Pending',service_id:3,service:'Excluded future service'});
 await page.route('**/api/data',route=>route.fulfill({json:data}));await page.reload();await page.locator('.owner-analytics').waitFor();
 assert.equal(await page.locator('.owner-metric').count(),4);
 for(const [key,value] of [['appointments','7'],['pending','2'],['completed','1'],['cancellation','14.3%']])assert.equal(await page.locator(`[data-metric="${key}"]>strong`).textContent(),value);
 assert.deepEqual(await page.locator('.owner-trend-column').evaluateAll(rows=>rows.map(r=>[r.dataset.month,Number(r.dataset.count)])),[['2025-08',0],['2025-09',0],['2025-10',0],['2025-11',0],['2025-12',1],['2026-01',7]]);
 assert.deepEqual(await page.locator('.owner-service-ranking li>div:first-child').allTextContents(),['Cleaning5','Consultation3']);
 assert.equal(await page.locator('.owner-status-list li').count(),5);assert.equal(await page.locator('#owner-status-title').textContent(),'Appointment status breakdown');
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await page.getByRole('heading',{name:'Clinic appointment summary',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:`${artifacts}/overview-${width}.png`,fullPage:true,animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 await page.getByRole('button',{name:'Export overview report',exact:true}).click();await page.getByRole('heading',{name:'Overview report print preview',exact:true}).waitFor();
 const report=page.locator('.overview-report-preview');assert.equal(await report.locator('.owner-metric').count(),4);assert.equal(await report.locator('.owner-chart').count(),3);assert.equal(await report.locator('.owner-service-ranking li').count(),2);assert.equal(await report.locator('.overview-report-counts tbody td').last().textContent(),'7');
 const reportText=await report.textContent();for(const value of [template.patient_name,template.patient_email,template.patient_phone].filter(Boolean))assert.equal(reportText.includes(value),false,'Report excludes patient details');
 await page.evaluate(()=>{window.__prints=0;window.print=()=>window.__prints++;});await page.locator('#print-overview-report').click();await page.waitForFunction(()=>window.__prints===1);
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});const box=await page.locator('#print-overview-report').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=1000);await page.screenshot({path:`${artifacts}/report-preview-${width}.png`,animations:'disabled'});}
 await page.emulateMedia({media:'print'});await page.pdf({path:artifacts+'/overview-report.pdf',format:'A4',landscape:true,printBackground:true,preferCSSPageSize:true});await page.locator('#patient-print-root .overview-report').screenshot({path:artifacts+'/report-print.png'});await page.emulateMedia({media:'screen'});
 await page.getByRole('button',{name:'Back to overview',exact:true}).click();assert.equal(await page.locator('#patient-print-root').count(),0);assert.equal(await page.locator('#app').getAttribute('inert'),null);
 data.appointments=[];await page.reload();await page.locator('.owner-analytics').waitFor();assert.equal(await page.locator('[data-metric="cancellation"]>strong').textContent(),'0%');await page.getByText('No service requests in this period.',{exact:true}).waitFor();await page.screenshot({path:artifacts+'/empty-320.png',fullPage:true,animations:'disabled'});
 for(const username of ['angeles','dwaynelei']){const other=await browser.newPage();await login(other,username);assert.equal(await other.locator('.owner-analytics').count(),0);assert.equal(await other.locator('[data-export-overview]').count(),0);await other.close();}
 assert.deepEqual(errors,[]);console.log('Owner overview checks passed: monthly metrics, cancellation denominator, six-month year boundary, service rankings, future-period exclusion, empty data, owner-only layout and export, private aggregate report, PDF print action and cleanup, 1440/768/390/320px.');
}finally{await browser?.close();child.kill();}
