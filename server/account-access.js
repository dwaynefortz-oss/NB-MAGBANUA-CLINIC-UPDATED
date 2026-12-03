import {createHash,createHmac,randomInt,timingSafeEqual} from 'node:crypto';
import {db} from './database.js';
import {token,hashPassword,verifyPassword} from './auth.js';
import {sendVerificationEmail,mailConfigurationErrors} from './mailer.js';

const hash=value=>createHash('sha256').update(String(value)).digest('hex');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const cookie=(value,age=300)=>`clinic_password_change=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.COOKIE_SECURE==='1'?'; Secure':''}`;
const readCookie=req=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('clinic_password_change='))?.slice('clinic_password_change='.length)||'';
db.exec(`CREATE TABLE IF NOT EXISTS password_authorizations (id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),password_version TEXT NOT NULL,session_hash TEXT,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS credential_attempts (key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);`);
db.exec(`CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY,purpose TEXT NOT NULL,email TEXT NOT NULL,payload TEXT NOT NULL,
  code_hash TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL,resends INTEGER NOT NULL DEFAULT 0,created INTEGER NOT NULL,ready INTEGER NOT NULL DEFAULT 0
);`);
const otpCookie=(secret,age=1800)=>`clinic_email_otp=${secret}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.COOKIE_SECURE==='1'?'; Secure':''}`;
const otpSecret=req=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('clinic_email_otp='))?.slice('clinic_email_otp='.length)||'';
const codeHash=(secret,code)=>createHmac('sha256',secret).update(String(code)).digest('hex');
function emailReady(){if(mailConfigurationErrors().length)fail('Email verification is not configured. Please contact the clinic or try again later.',503);}
function cooldown(email,purpose){const row=db.prepare('SELECT sent FROM email_verifications WHERE email=? AND purpose=? ORDER BY sent DESC LIMIT 1').get(email,purpose);if(row&&row.sent>Date.now()-60000)fail('Wait one minute before requesting another code for this email.',429);}
function verification(req){const secret=otpSecret(req),row=db.prepare('SELECT * FROM email_verifications WHERE id=?').get(hash(secret));if(!secret||!row)fail('Start email verification again.',403);return {secret,row};}
async function issueCode(row,secret){
  let code;do{code=String(randomInt(0,1000000)).padStart(6,'0');}while(row.code_hash===codeHash(secret,code));
  const now=Date.now();
  db.prepare('UPDATE email_verifications SET code_hash=?,expires=?,attempts=0,sent=?,ready=0 WHERE id=?').run(codeHash(secret,code),now+600000,now,row.id);
  try{if(row.purpose==='register'||JSON.parse(row.payload).user_id)await sendVerificationEmail(row.email,code,row.purpose);}
  catch{fail('The verification email could not be sent. Please try again in a minute or contact the clinic.',503);}
  db.prepare('UPDATE email_verifications SET ready=1 WHERE id=? AND code_hash=?').run(row.id,codeHash(secret,code));
}
function limit(key,max){
  db.prepare('DELETE FROM credential_attempts WHERE expires<?').run(Date.now());
  const id=hash(key),row=db.prepare('SELECT count FROM credential_attempts WHERE key=?').get(id);
  if(row?.count>=max)fail('Too many attempts. Try again in 15 minutes.',429);
  db.prepare('INSERT INTO credential_attempts VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1').run(id,Date.now()+900000);
}
function authorization(req,user,sessionToken){
  const secret=readCookie(req);
  const row=db.prepare('SELECT p.*,u.email,u.password FROM password_authorizations p JOIN users u ON u.id=p.user_id WHERE p.id=? AND p.expires>? AND u.active=1').get(hash(secret),Date.now());
  if(!secret||!row||row.password_version!==hash(row.password))fail('Verify your account again before choosing a new password.',403);
  if(row.session_hash&&(!user||user.id!==row.user_id||row.session_hash!==hash(sessionToken||'')))fail('Sign in again before changing your password.',401);
  if(user&&user.id!==row.user_id)fail('Verify the account you are signed in to.',403);
  return row;
}
export async function handleAccountAccess({route,method,body,req,res,user,sessionToken,send}){
  if(route==='/api/register'&&method==='POST'){
    const name=String(body.name||'').trim(),email=String(body.email||'').trim().toLowerCase(),phone=String(body.phone||'').trim(),password=body.password;
    if(name.length<2||name.length>100||!/^\S+@\S+\.\S+$/.test(email)||email.length>180||phone.length>30)fail('Enter your full name and a valid email address.');
    if(typeof password!=='string'||password.length<10||password.length>128)fail('Use a password of 10–128 characters.');
    limit('register:'+req.socket.remoteAddress,30);
    if(db.prepare('SELECT id FROM users WHERE email=?').get(email))fail('This email already has an account. Please sign in.',409);
    emailReady();cooldown(email,'register');limit('otp-email:'+email,5);limit('otp-ip:'+req.socket.remoteAddress,20);
    const secret=token(),now=Date.now(),id=hash(secret);
    db.prepare('DELETE FROM email_verifications WHERE created<? OR (email=? AND purpose=?)').run(now-1800000,email,'register');
    db.prepare('INSERT INTO email_verifications(id,purpose,email,payload,code_hash,expires,sent,created) VALUES (?,?,?,?,?,?,?,?)').run(id,'register',email,JSON.stringify({name,phone,password:hashPassword(password)}),'',now+600000,now,now);
    res.setHeader('Set-Cookie',otpCookie(secret));
    await issueCode({id,email,purpose:'register'},secret);
    send({message:'A verification code was sent to your email. Enter it to create your account.',email,purpose:'register',retry_after:60},202);return true;
  }
  if(route==='/api/forgot-password'&&method==='POST'){
    const email=String(body.email||'').trim().toLowerCase();
    if(!/^\S+@\S+\.\S+$/.test(email)||email.length>180)fail('Enter a valid registered email address.');
    emailReady();cooldown(email,'reset');limit('otp-email:'+email,5);limit('otp-ip:'+req.socket.remoteAddress,20);
    const account=db.prepare('SELECT id,password FROM users WHERE email=? AND active=1').get(email);
    const secret=token(),now=Date.now(),id=hash(secret),payload=JSON.stringify(account?{user_id:account.id,password_version:hash(account.password)}:{});
    db.prepare('DELETE FROM email_verifications WHERE created<? OR (email=? AND purpose=?)').run(now-1800000,email,'reset');
    db.prepare('INSERT INTO email_verifications(id,purpose,email,payload,code_hash,expires,sent,created) VALUES (?,?,?,?,?,?,?,?)').run(id,'reset',email,payload,'',now+600000,now,now);
    res.setHeader('Set-Cookie',otpCookie(secret));await issueCode({id,email,purpose:'reset',payload},secret);
    send({message:'If this email belongs to an active account, a verification code has been sent.',email,purpose:'reset',retry_after:60},202);return true;
  }
  if(route==='/api/verification/status'&&method==='GET'){
    const {row}=verification(req);if(row.created<Date.now()-1800000)fail('Start email verification again.',403);
    send({email:row.email,purpose:row.purpose,expires:row.expires,retry_after:Math.max(0,Math.ceil((row.sent+60000-Date.now())/1000))});return true;
  }
  if(route==='/api/verification/resend'&&method==='POST'){
    const {row,secret}=verification(req),now=Date.now();emailReady();
    if(row.created<now-1800000||row.resends>=3)fail('Start verification again to request another code.',429);
    if(row.sent>now-60000)fail(`Wait ${Math.ceil((row.sent+60000-now)/1000)} seconds before requesting another code.`,429);
    limit('otp-email:'+row.email,5);limit('otp-ip:'+req.socket.remoteAddress,20);
    db.prepare('UPDATE email_verifications SET resends=resends+1 WHERE id=?').run(row.id);
    await issueCode(row,secret);send({message:'If the email is eligible, a new code has been sent. Previous codes no longer work.',retry_after:60});return true;
  }
  if(route==='/api/verification/check'&&method==='POST'){
    const {row,secret}=verification(req),now=Date.now();
    if(!row.ready||row.expires<=now||row.created<now-1800000)fail('This code has expired or is unavailable. Request a new code.',400);
    if(row.attempts>=5)fail('Too many incorrect codes. Request a new code.',429);
    db.prepare('UPDATE email_verifications SET attempts=attempts+1 WHERE id=?').run(row.id);
    const supplied=codeHash(secret,body.code||'');
    if(!/^\d{6}$/.test(String(body.code||''))||!timingSafeEqual(Buffer.from(supplied,'hex'),Buffer.from(row.code_hash,'hex')))fail('The verification code is incorrect.',400);
    const payload=JSON.parse(row.payload);let resetSecret;
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!db.prepare('DELETE FROM email_verifications WHERE id=? AND expires>? AND ready=1').run(row.id,Date.now()).changes)fail('This code is no longer valid.',403);
      if(row.purpose==='register'){
        if(db.prepare('SELECT id FROM users WHERE email=?').get(row.email))fail('This email already has an account. Please sign in.',409);
        db.prepare("INSERT INTO users(name,email,phone,password,role,is_patient) VALUES (?,?,?,?,'patient',1)").run(payload.name,row.email,payload.phone,payload.password);
      }else{
        const account=db.prepare('SELECT id,password FROM users WHERE id=? AND email=? AND active=1').get(payload.user_id||0,row.email);
        if(!account||hash(account.password)!==payload.password_version)fail('Start password recovery again.',403);
        if(payload.session_hash&&(!user||user.id!==account.id||payload.session_hash!==hash(sessionToken||'')))fail('Sign in again and restart the password change.',401);
        resetSecret=token();db.prepare('DELETE FROM password_authorizations WHERE user_id=?').run(account.id);
        db.prepare('INSERT INTO password_authorizations VALUES (?,?,?,?,?)').run(hash(resetSecret),account.id,hash(account.password),payload.session_hash||null,Date.now()+300000);
      }
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    res.setHeader('Set-Cookie',[otpCookie('',0),...(resetSecret?[cookie(resetSecret)]:[])]);
    send({purpose:row.purpose,message:row.purpose==='register'?'Email verified. Account created. You can now sign in.':'Email verified. Choose your new password.'},row.purpose==='register'?201:200);return true;
  }
  if(route==='/api/password/verify'&&method==='POST'){
    const email=String(body.email||'').trim().toLowerCase(),password=String(body.currentPassword||'');
    limit('password-ip:'+req.socket.remoteAddress,30);limit('password-email:'+email,10);
    const account=db.prepare('SELECT id,password FROM users WHERE email=? AND active=1').get(email);
    if(!account||password.length>128||!verifyPassword(password,account.password)||(user&&user.id!==account.id))fail('Email or current clinic password is incorrect.',400);
    emailReady();cooldown(email,'reset');limit('otp-email:'+email,5);limit('otp-ip:'+req.socket.remoteAddress,20);
    const secret=token(),now=Date.now(),id=hash(secret),payload=JSON.stringify({user_id:account.id,password_version:hash(account.password),session_hash:user?hash(sessionToken):null});
    db.prepare('DELETE FROM password_authorizations WHERE user_id=? OR expires<?').run(account.id,now);
    db.prepare("DELETE FROM email_verifications WHERE created<? OR (email=? AND purpose='reset')").run(now-1800000,email);
    db.prepare('INSERT INTO email_verifications(id,purpose,email,payload,code_hash,expires,sent,created) VALUES (?,?,?,?,?,?,?,?)').run(id,'reset',email,payload,'',now+600000,now,now);
    res.setHeader('Set-Cookie',[otpCookie(secret),cookie('',0)]);await issueCode({id,email,purpose:'reset',payload},secret);
    send({message:'Email and current password confirmed. Enter the verification code sent to your email.',email,purpose:'reset',retry_after:60},202);return true;
  }
  if(route==='/api/password/status'&&method==='GET'){
    const row=authorization(req,user,sessionToken);send({email:row.email,expires:row.expires});return true;
  }
  if((route==='/api/change-password'||route==='/api/reset-password')&&method==='POST'){
    if(route==='/api/change-password'&&!user)fail('Please sign in to continue.',401);
    const row=authorization(req,user,sessionToken),password=body.password||body.newPassword;
    if(typeof password!=='string'||password.length<10||password.length>128)fail('Use a password of 10–128 characters.');
    if(verifyPassword(password,row.password))fail('Choose a password different from your current clinic password.');
    const newHash=hashPassword(password);
    db.exec('BEGIN IMMEDIATE');
    try{
      if(!db.prepare('DELETE FROM password_authorizations WHERE id=? AND expires>?').run(row.id,Date.now()).changes)fail('This password authorization has expired.',403);
      db.prepare('UPDATE users SET password=? WHERE id=?').run(newHash,row.user_id);
      db.prepare('DELETE FROM password_authorizations WHERE user_id=?').run(row.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.user_id);
      db.prepare('DELETE FROM resets WHERE user_id=?').run(row.user_id);
      db.prepare("DELETE FROM email_verifications WHERE email=? AND purpose='reset'").run(row.email);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    res.setHeader('Set-Cookie',[cookie('',0),`pearl_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${process.env.COOKIE_SECURE==='1'?'; Secure':''}`]);
    send({message:'Password updated. Please sign in with your new password.'});return true;
  }
  if(route.startsWith('/api/verification/')||route.startsWith('/api/google/')||route==='/api/register/complete')fail('This verification method is no longer used.',404);
  return false;
}
