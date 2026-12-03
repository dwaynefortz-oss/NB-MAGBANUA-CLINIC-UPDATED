import {useTestMailbox} from './helpers/mailbox.js';
const mailbox=await useTestMailbox();
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const port=3019,base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
let browser;
const artifacts='test-results/email-otp';mkdirSync(artifacts,{recursive:true});

try{
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',c=>reject(Error('Server exited '+c)));setTimeout(()=>reject(Error('Startup timed out')),10000).unref();});
 const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright');
 const installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
 browser=await chromium.launch({headless:true,...(installed?{executablePath:installed}:{})});
 const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const email='browser-otp@example.test',original='OriginalOtp123!',replacement='ReplacementOtp123!';
 await page.goto(base);await page.getByRole('button',{name:'Create an account',exact:true}).click();
 await page.locator('#auth-name').fill('OTP Browser Patient');await page.locator('#auth-email').fill(email);await page.locator('#auth-password').fill(original);await page.locator('#confirm-reset-password').fill(original);
 await page.getByRole('button',{name:'Create account',exact:true}).click();await page.locator('#verification-code').waitFor();
 assert.equal((await page.request.post(base+'/api/login',{data:{email,password:original}})).status(),401,'Unverified signup cannot sign in');
 assert.equal(await page.locator('#resend-email-code').isDisabled(),true);
 const code=mailbox.code(email);await page.locator('#verification-code').fill(code==='000000'?'111111':'000000');await page.locator('#verify-email-code').click();await page.getByText('The verification code is incorrect.',{exact:true}).waitFor();
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`${artifacts}/verification-${width}.png`,fullPage:true});}
 await page.reload();await page.locator('#verification-code').waitFor();await page.locator('#verification-code').fill(code);await page.locator('#verify-email-code').click();await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
 await page.locator('#auth-email').fill(email);await page.locator('#auth-password').fill(original);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('nav [data-nav="appointments"]').waitFor();
 const extra=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:original})});const oldSession={value:extra.headers.get('set-cookie').split(';')[0].split('=')[1]};assert.equal((await fetch(base+'/api/me',{headers:{Cookie:'pearl_session='+oldSession.value}})).status,200);
 await page.getByRole('button',{name:'Account menu',exact:true}).click();await page.getByRole('menuitem',{name:/^Settings/}).click();
 await page.getByRole('heading',{name:'Account information',exact:true}).waitFor();assert.equal(await page.locator('#current-password').count(),1);assert.equal(await page.locator('#verification-email').inputValue(),'');await page.locator('#verification-email').fill(email);await page.locator('#current-password').fill('wrong');await page.getByRole('button',{name:'Change password',exact:true}).click();await page.getByText('Email or current clinic password is incorrect.',{exact:true}).waitFor();assert.equal(await page.locator('#verification-code').count(),0);await page.locator('#current-password').fill(original);
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`${artifacts}/profile-recovery-${width}.png`,fullPage:true});}
 await page.getByRole('button',{name:'Show current password',exact:true}).click();assert.equal(await page.locator('#current-password').getAttribute('type'),'text');assert.equal(await page.locator('#current-password').inputValue(),original);await page.getByRole('button',{name:'Hide current password',exact:true}).click();assert.equal(await page.locator('#current-password').getAttribute('type'),'password');
 await page.getByRole('button',{name:'Change password',exact:true}).click();await page.locator('#verification-code').waitFor();await page.locator('#verification-code').fill(mailbox.code(email));await page.locator('#verify-email-code').click();await page.getByRole('heading',{name:'Choose a new password',exact:true}).waitFor();
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:`${artifacts}/new-password-${width}.png`,fullPage:true});}
 await page.locator('#auth-password').fill(replacement);await page.locator('#confirm-reset-password').fill(replacement);await page.getByRole('button',{name:'Show confirm password',exact:true}).click();assert.equal(await page.locator('#confirm-reset-password').getAttribute('type'),'text');assert.equal(await page.locator('#auth-password').getAttribute('type'),'password');await page.getByRole('button',{name:'Hide confirm password',exact:true}).click();await page.getByRole('button',{name:'Update password',exact:true}).click();await page.getByRole('heading',{name:'Welcome back.',exact:true}).waitFor();
 assert.equal((await fetch(base+'/api/me',{headers:{Cookie:'pearl_session='+oldSession.value}})).status,401);
 assert.equal((await page.request.post(base+'/api/login',{data:{email,password:original}})).status(),401);
 assert.equal((await page.request.post(base+'/api/login',{data:{email,password:replacement}})).status(),200);
 await page.locator('#auth-email').fill(email);await page.locator('#auth-password').fill(replacement);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('nav').waitFor();
 await page.getByRole('button',{name:'Account menu',exact:true}).click();await page.getByRole('menuitem',{name:/^Settings/}).click();await page.getByRole('button',{name:'Forgot password?',exact:true}).click();await page.getByRole('heading',{name:'Forgot your password?',exact:true}).waitFor();assert.equal(await page.locator('#auth-password').count(),0);assert.equal(await page.locator('#auth-email').inputValue(),email);
 await page.getByRole('button',{name:'Send verification code',exact:true}).click();await page.locator('#verification-code').waitFor();await page.locator('#verification-code').fill(mailbox.code(email));await page.locator('#verify-email-code').click();await page.getByRole('heading',{name:'Choose a new password',exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 console.log('Email OTP browser checks passed: real local SMTP delivery, pending signup blocked, wrong code, cooldown, reload recovery, verified signup/sign-in, forgotten-password OTP/new password, invalidated sessions, 1440/390/320px.');
}finally{await browser?.close();child.kill();await mailbox.close();}
