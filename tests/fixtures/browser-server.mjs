process.env.NODE_ENV='test';
const {server}=await import('../../server/server.js');
server.listen(Number(process.env.PORT),'127.0.0.1',()=>console.log('Test clinic server running'));
