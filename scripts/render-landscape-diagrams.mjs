import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import sharp from 'sharp';
const {instance}=await import(pathToFileURL(path.join(process.env.TEMP,'clinic-diagram-tools/node_modules/@viz-js/viz/dist/viz.js')));
const viz=await instance();
const graphs=JSON.parse(await fs.readFile('docs/diagrams/landscape-flows.json','utf8'));
const q=JSON.stringify;
for(const g of graphs){
 let dot='digraph G { graph [rankdir=LR, splines=polyline, nodesep=0.44, ranksep=1.0, bgcolor=white, pad=0.4, fontname=Arial, fontsize=24, labelloc=t, label='+q(g.title+'\n\n')+']; node [shape=box, style=rounded, fontname=Arial, fontsize=14, margin="0.18,0.13", color=black]; edge [fontname=Arial, fontsize=11, arrowsize=0.65, color=black];\n';
 const groups=new Map();
 for(const [id,n] of Object.entries(g.nodes)){
  const block=Math.floor(n.row/3); if(!groups.has(block))groups.set(block,[]);groups.get(block).push(id);
  let attrs;
  if(n.kind==='start')attrs='shape=circle,style=filled,fillcolor=black,width=0.18,height=0.18,fixedsize=true,label=""';
  else if(n.kind==='end')attrs='shape=doublecircle,style=filled,fillcolor=black,width=0.20,height=0.20,fixedsize=true,label=""';
  else attrs='shape='+(n.kind==='decision'?'diamond':'box')+',label='+q(g.lanes[n.lane]+'\n────────────\n'+n.label);
  dot+=q(id)+' ['+attrs+'];\n';
 }
 for(const ids of groups.values())dot+='{ rank=same; '+ids.map(q).join('; ')+'; }\n';
 for(const ids of groups.values()){ ids.sort((a,b)=>g.nodes[a].row-g.nodes[b].row || g.nodes[a].lane-g.nodes[b].lane); for(let i=1;i<ids.length;i++)dot+=q(ids[i-1])+' -> '+q(ids[i])+' [style=invis,weight=100];\n'; }
 for(const [a,b,label] of g.edges){
  const forward=Math.floor(g.nodes[b].row/3)>Math.floor(g.nodes[a].row/3);
  dot+=q(a)+' -> '+q(b)+' [label='+q(label)+',constraint='+(forward?'true':'false')+'];\n';
 }
 dot+='}';
 const svg=viz.renderString(dot,{format:'svg'});
 await fs.writeFile('docs/diagrams/'+g.name+'.dot',dot);
 await fs.writeFile('docs/diagrams/'+g.name+'.svg',svg);
 await sharp(Buffer.from(svg),{density:150}).png().toFile('docs/diagrams/'+g.name+'.png');
 const m=await sharp('docs/diagrams/'+g.name+'.png').metadata(); console.log(g.name,m.width,m.height);
}

