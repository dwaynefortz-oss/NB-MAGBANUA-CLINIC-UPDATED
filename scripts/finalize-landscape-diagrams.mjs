import fs from 'node:fs/promises';
import sharp from 'sharp';
const names=['use-case-current-system','activity-a-account-access','activity-b-booking-availability','activity-c-status-followups','activity-d-history-reports'];
for(const name of names){
 const p='docs/diagrams/'+name+'.svg';let svg=await fs.readFile(p,'utf8');
 const view=svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
 const [x,y,w,h]=view;const nw=Math.max(w,h*16/9),nh=Math.max(h,w*9/16);const nx=x-(nw-w)/2,ny=y-(nh-h)/2;
 svg=svg.replace(/<svg\b[^>]*>/,root=>root.replace(/width="[^"]+"/,'width="'+Math.round(nw)+'"').replace(/height="[^"]+"/,'height="'+Math.round(nh)+'"').replace(/viewBox="[^"]+"/,'viewBox="'+[nx,ny,nw,nh].join(' ')+'"')+'<rect x="'+nx+'" y="'+ny+'" width="'+nw+'" height="'+nh+'" fill="white"/>');
 await fs.writeFile(p,svg);await sharp(Buffer.from(svg),{density:120}).flatten({background:'white'}).png().toFile('docs/diagrams/'+name+'.png');
 const meta=await sharp('docs/diagrams/'+name+'.png').metadata();console.log(name,meta.width+' x '+meta.height);
}
