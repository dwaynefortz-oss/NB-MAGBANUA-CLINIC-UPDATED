import nodemailer from 'nodemailer';

export function mailSettings(env=process.env) {
  const host=String(env.SMTP_HOST||'').trim();
  const gmail=host.toLowerCase()==='smtp.gmail.com';
  const user=String(env.SMTP_USER||'').trim();
  const password=gmail?String(env.SMTP_PASS||'').replace(/\s/g,''):String(env.SMTP_PASS||'');
  return {
    host,user,password,
    port:Number(env.SMTP_PORT||(gmail?465:587)),
    secure:env.SMTP_SECURE===undefined?(gmail||Number(env.SMTP_PORT)===465):env.SMTP_SECURE==='1',
    from:String(env.SMTP_FROM||(gmail&&user?`NB Magbanua Dental Clinic <${user}>`:'')).trim()
  };
}

export function mailConfigurationErrors(env=process.env) {
  const settings=mailSettings(env),errors=[];
  if(!settings.host)errors.push('Set SMTP_HOST in .env.');
  if(!settings.from)errors.push('Set SMTP_FROM, or use SMTP_USER with smtp.gmail.com.');
  if(!Number.isInteger(settings.port)||settings.port<1||settings.port>65535)errors.push('SMTP_PORT must be between 1 and 65535.');
  if(settings.host==='smtp.gmail.com'&&!settings.user)errors.push('Set SMTP_USER to the clinic sender Gmail address.');
  if((settings.user||settings.host==='smtp.gmail.com')&&!settings.password)errors.push('Set SMTP_PASS to the sender account app password.');
  if([settings.host,settings.user,settings.password,settings.from].some(value=>/your-provider\.example|your-clinic-domain\.example|your-smtp-username|replace-with-|sender@gmail\.com/i.test(value)))errors.push('Replace the example email settings with your real sender settings.');
  return errors;
}

function transport() {
  const errors=mailConfigurationErrors();
  if(errors.length)throw Object.assign(new Error(errors.join(' ')),{code:'EMAIL_CONFIG'});
  const {host,user,password,port,secure}=mailSettings();
  return nodemailer.createTransport({host,port,secure,requireTLS:host==='smtp.gmail.com'&&!secure,
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,
    auth:user?{user,pass:password}:undefined});
}

export async function verifyEmailConnection(){await transport().verify();}

export function emailFailureHint(error){
  if(error.code==='EMAIL_CONFIG')return error.message;
  if(error.code==='EAUTH')return 'Email sign-in failed. Check SMTP_USER and SMTP_PASS. Gmail requires a sender app password, not the normal Gmail password.';
  if(['ECONNECTION','ECONNREFUSED','ETIMEDOUT','EDNS','ESOCKET'].includes(error.code))return 'Cannot connect to the email provider. Check SMTP_HOST, SMTP_PORT, SMTP_SECURE and your network.';
  return 'Email delivery failed. Check the sender account and email provider settings.';
}

export function recoveryEmailConfigured() {
  return mailConfigurationErrors().length===0;
}

export async function sendRecoveryEmail(email, resetUrl) {
  const port=Number(process.env.SMTP_PORT||587);
  const transporter=nodemailer.createTransport({
    host:process.env.SMTP_HOST,
    port,
    secure:process.env.SMTP_SECURE==='1'||port===465,
    connectionTimeout:10000,
    greetingTimeout:10000,
    socketTimeout:20000,
    auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS||''}:undefined
  });
  await transporter.sendMail({
    from:process.env.SMTP_FROM,
    to:email,
    subject:'Reset your NB Magbanua Dental Clinic password',
    text:`Use this link to reset your password. It expires in 15 minutes and can be used once:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html:`<p>Use this link to reset your password. It expires in 15 minutes and can be used once.</p><p><a href="${resetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p>`
  });
}

export async function sendVerificationEmail(email, code, purpose) {
  if(!/^\d{6}$/.test(String(code)))throw new Error('Verification codes must contain six digits.');
  const transporter=transport();
  const action=purpose==='register'?'create your clinic account':'change your clinic password';
  const result=await transporter.sendMail({from:mailSettings().from,to:email,
    subject:'Your NB Magbanua Dental Clinic verification code',
    text:`Your verification code is ${code}. Use it to ${action}. It expires in 10 minutes and can be used once. Never share this code. If you did not request it, ignore this email.`,
    html:`<p>Use this code to ${action}:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>It expires in 10 minutes and can be used once. Never share this code. If you did not request it, ignore this email.</p>`});
  if(result.rejected?.length||!result.accepted?.length)throw Object.assign(new Error('The email provider rejected the recipient.'),{code:'ERECIPIENT'});
}
