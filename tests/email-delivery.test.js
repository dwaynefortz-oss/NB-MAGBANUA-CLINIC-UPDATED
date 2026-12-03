import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMailbox} from './helpers/mailbox.js';
import {mailSettings,mailConfigurationErrors,sendVerificationEmail,verifyEmailConnection} from '../server/mailer.js';

test('Gmail sender settings accept copied app-password spacing and reject incomplete setup',()=>{
  const env={SMTP_HOST:'smtp.gmail.com',SMTP_USER:'clinic@example.com',SMTP_PASS:'abcd efgh ijkl mnop'};
  const settings=mailSettings(env);
  assert.equal(settings.password,'abcdefghijklmnop');
  assert.equal(settings.port,465);assert.equal(settings.secure,true);
  assert.equal(settings.from,'NB Magbanua Dental Clinic <clinic@example.com>');
  assert.deepEqual(mailConfigurationErrors(env),[]);
  assert.ok(mailConfigurationErrors({...env,SMTP_PASS:''}).some(message=>message.includes('SMTP_PASS')));
  assert.ok(mailConfigurationErrors({...env,SMTP_PORT:'invalid'}).some(message=>message.includes('SMTP_PORT')));
});

test('SMTP connection and verification-code delivery reach the selected recipient',async()=>{
  const mailbox=await createMailbox();
  const keys=['SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_USER','SMTP_PASS','SMTP_FROM'];
  const original=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  try{
    for(const key of keys)delete process.env[key];
    Object.assign(process.env,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(mailbox.port),SMTP_FROM:'Clinic <clinic@example.test>'});
    await verifyEmailConnection();
    await sendVerificationEmail('recipient@gmail.com','024681','register');
    assert.equal(mailbox.code('recipient@gmail.com'),'024681');
    assert.match(mailbox.messages.at(-1).raw,/create your clinic account/);
    assert.match(mailbox.messages.at(-1).raw,/10 minutes/);
    await sendVerificationEmail('another@gmail.com','135790','change');
    assert.equal(mailbox.code('another@gmail.com'),'135790');
    assert.match(mailbox.messages.at(-1).raw,/change your clinic password/);
  }finally{
    for(const key of keys)if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];
    await mailbox.close();
  }
});

test('Verification email fails before connecting when sender credentials are missing',async()=>{
  const keys=['SMTP_HOST','SMTP_USER','SMTP_PASS','SMTP_FROM'],original=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  try{
    process.env.SMTP_HOST='smtp.gmail.com';delete process.env.SMTP_USER;delete process.env.SMTP_PASS;delete process.env.SMTP_FROM;
    await assert.rejects(sendVerificationEmail('recipient@gmail.com','123456','register'),error=>error.code==='EMAIL_CONFIG');
  }finally{for(const key of keys)if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];}
});
