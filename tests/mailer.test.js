import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { sendRecoveryEmail } from '../server/mailer.js';

test('Password recovery email contains its expiring link',async()=>{
  let message='';
  const smtp=net.createServer(socket=>{
    socket.setEncoding('utf8');
    socket.write('220 local-test ESMTP\r\n');
    let buffer='',readingData=false;
    socket.on('data',chunk=>{
      if(readingData){
        message+=chunk;
        const end=message.indexOf('\r\n.\r\n');
        if(end!==-1){message=message.slice(0,end);readingData=false;socket.write('250 message accepted\r\n');}
        return;
      }
      buffer+=chunk;
      while(buffer.includes('\r\n')){
        const end=buffer.indexOf('\r\n'),line=buffer.slice(0,end);buffer=buffer.slice(end+2);
        if(/^EHLO|^HELO/i.test(line))socket.write('250 local-test\r\n');
        else if(/^MAIL FROM:/i.test(line)||/^RCPT TO:/i.test(line))socket.write('250 accepted\r\n');
        else if(/^DATA/i.test(line)){readingData=true;message='';socket.write('354 send message\r\n');}
        else if(/^QUIT/i.test(line)){socket.write('221 goodbye\r\n');socket.end();}
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise(resolve=>smtp.listen(0,'127.0.0.1',resolve));
  const original={host:process.env.SMTP_HOST,port:process.env.SMTP_PORT,from:process.env.SMTP_FROM,user:process.env.SMTP_USER,pass:process.env.SMTP_PASS,secure:process.env.SMTP_SECURE};
  try{
    process.env.SMTP_HOST='127.0.0.1';process.env.SMTP_PORT=String(smtp.address().port);process.env.SMTP_FROM='Clinic <clinic@example.test>';
    delete process.env.SMTP_USER;delete process.env.SMTP_PASS;delete process.env.SMTP_SECURE;
    await sendRecoveryEmail('patient@example.test','http://localhost:3000/?reset=one-time-token');
    assert.match(message,/To: patient@example\.test/i);
    assert.match(message,/Reset your password/);
    assert.match(message,/one-time-token/);
  }finally{
    for(const [key,value] of Object.entries({SMTP_HOST:original.host,SMTP_PORT:original.port,SMTP_FROM:original.from,SMTP_USER:original.user,SMTP_PASS:original.pass,SMTP_SECURE:original.secure}))if(value===undefined)delete process.env[key];else process.env[key]=value;
    await new Promise(resolve=>smtp.close(resolve));
  }
});
