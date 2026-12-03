import {existsSync} from 'node:fs';
if(existsSync('.env'))process.loadEnvFile('.env');
const {mailConfigurationErrors,verifyEmailConnection,emailFailureHint}=await import('../server/mailer.js');
const errors=mailConfigurationErrors();
if(errors.length){
  console.error('Email setup is incomplete:\n'+errors.map(error=>'  - '+error).join('\n'));
  console.error('Open .env, enter the clinic sender settings, then run npm run email:check again.');
  process.exitCode=1;
}else{
  try{await verifyEmailConnection();console.log('Email connection and sender sign-in succeeded. Register with a real email address to request a verification code.');}
  catch(error){console.error(emailFailureHint(error));process.exitCode=1;}
}
