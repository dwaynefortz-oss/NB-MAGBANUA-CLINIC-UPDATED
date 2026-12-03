import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync,readdirSync,mkdirSync} from 'node:fs';
import path from 'node:path';
const phase=process.argv[2]||'after',dir='test-results/gold-theme';mkdirSync(dir,{recursive:true});
const base='http://127.0.0.1:3014';
const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:'3014',DB_PATH:':memory:',SEED_TEST_PASSWORD:'SeedFixture123!'},stdio:['ignore','pipe','pipe']});
let browser;
try{
 await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{if(d.toString().includes('running'))resolve();});child.on('exit',()=>reject(new Error('Preview server exited')));setTimeout(()=>reject(new Error('Preview startup timed out')),10000).unref();});
 const cache=path.join(process.env.LOCALAPPDATA||'','ms-playwright');
 const installed=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort().reverse().map(n=>path.join(cache,n,'chrome-win64','chrome.exe')).find(existsSync):undefined;
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_PATH||installed?{executablePath:process.env.BROWSER_PATH||installed}:{})});
 const page=await browser.newPage({viewport:{width:1440,height:1000},timezoneId:'Asia/Manila'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 async function shot(name){await page.screenshot({path:`${dir}/${phase}-${name}.png`,fullPage:true,animations:'disabled'});if(!await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))throw new Error('Overflow in '+name);}
 async function login(name){await page.goto(base);await page.locator('#auth-email').fill(name);await page.locator('#auth-password').fill('SeedFixture123!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.locator('.sidebar').waitFor();}
 await page.goto(base);await page.locator('#auth-email').waitFor();await shot('login');
 await login('yongco');await shot('owner-overview');
 await page.locator('nav').getByRole('button',{name:'Services & dentists',exact:true}).click();await shot('owner-services');
 await page.context().clearCookies();await login('dwaynelei');
 await page.locator('nav').getByRole('button',{name:'Services & dentists',exact:true}).click();await shot('patient-services');
 await page.setViewportSize({width:390,height:844});await shot('mobile-services');
 await page.context().clearCookies();await page.goto(base);await page.locator('#auth-email').waitFor();await shot('mobile-login');
 if(errors.length)throw new Error(errors.join('\n'));
 console.log(`${phase}: checked login, owner overview and catalogue, patient catalogue, and mobile layouts; no overflow or browser errors. Screenshots: ${dir}`);
}finally{await browser?.close();child.kill();}
