import net from 'node:net';
export async function createMailbox(){
  const messages=[];
  const server=net.createServer(socket=>{
    socket.setEncoding('utf8');socket.write('220 local-test ESMTP\r\n');
    let buffer='',data=false,recipient='';
    socket.on('data',chunk=>{
      buffer+=chunk;
      if(data){
        const end=buffer.indexOf('\r\n.\r\n');if(end<0)return;
        messages.push({recipient,raw:buffer.slice(0,end)});buffer=buffer.slice(end+5);data=false;socket.write('250 message accepted\r\n');
      }
      while(buffer.includes('\r\n')){
        const end=buffer.indexOf('\r\n'),line=buffer.slice(0,end);buffer=buffer.slice(end+2);
        if(/^EHLO|^HELO/i.test(line))socket.write('250 local-test\r\n');
        else if(/^RCPT TO:/i.test(line)){recipient=line.match(/<([^>]+)>/)?.[1];socket.write('250 accepted\r\n');}
        else if(/^DATA/i.test(line)){data=true;socket.write('354 send message\r\n');break;}
        else if(/^QUIT/i.test(line)){socket.end('221 goodbye\r\n');}
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {messages,port:server.address().port,code(email){const message=messages.filter(m=>m.recipient===email).at(-1);const code=message?.raw.match(/verification code is (\d{6})/)?.[1];if(!code)throw Error('No verification email for '+email);return code;},close:()=>new Promise(r=>server.close(r))};
}
export async function useTestMailbox(){
 const mailbox=await createMailbox();
 Object.assign(process.env,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(mailbox.port),SMTP_SECURE:'0',SMTP_FROM:'Clinic <clinic@example.test>',SMTP_USER:'',SMTP_PASS:''});
 return mailbox;
}
export async function registerViaApi(base,details,mailbox){
 const response=await fetch(base+'/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(details)});
 if(response.status===202&&mailbox){
  const verified=await fetch(base+'/api/verification/check',{method:'POST',headers:{'Content-Type':'application/json',Cookie:response.headers.get('set-cookie').split(';')[0]},body:JSON.stringify({code:mailbox.code(details.email.toLowerCase().trim())})});
  return {status:verified.status,data:await verified.json(),cookie:verified.headers.get('set-cookie')?.split(';')[0]};
 }
 return {status:response.status,data:await response.json()};
}
