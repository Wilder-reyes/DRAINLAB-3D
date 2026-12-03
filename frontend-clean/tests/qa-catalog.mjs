import {chromium as pw} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import http from 'node:http';import path from 'node:path';import {once} from 'node:events';
const origin='https://drainlab-3d-preview.onrender.com',root=path.resolve('dist');
const proxy=http.createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/')){
   const chunks=[];for await(const chunk of req){chunks.push(chunk);if(chunks.reduce((a,b)=>a+b.length,0)>32768)throw Error('Request too large');}
   const upstream=await fetch(origin+u.pathname+u.search,{method:req.method,headers:{'content-type':'application/json','accept':'application/json'},...(req.method==='POST'?{body:Buffer.concat(chunks)}:{}),signal:AbortSignal.timeout(45000)});
   const data=Buffer.from(await upstream.arrayBuffer());res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')??'application/json','cache-control':'no-store'});res.end(data);return;
 }
 const p=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
 if(!fs.existsSync(p)){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'content-type':types[path.extname(p)]??'application/octet-stream'});fs.createReadStream(p).on('error',()=>res.destroy()).pipe(res);
 }catch(e){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({detail:'QA proxy: '+String(e).slice(0,180)}));}
});
proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const url='http://127.0.0.1:'+proxy.address().port;
const browser=await pw.launch({executablePath:await chromium.executablePath(),args:[...chromium.args.filter(a=>!a.includes('disable-webgl')&&!a.includes('disable-gpu')), '--enable-unsafe-swiftshader'],headless:true});



const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(45000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
const index=JSON.parse(fs.readFileSync('dist/catalog/piura/index.json','utf8')),summary=JSON.parse(fs.readFileSync('dist/catalog/piura/summary.json','utf8'));
assert.equal(index.length,summary.total);assert.equal(new Set(index.map(e=>e.id)).size,summary.total);
const candidates=index.filter(e=>!e.reason&&e.named&&['200101','200104','200115'].includes(e.district)&&e.width===1500);
assert(candidates.length,'No named Piura candidate');
let picked,sel,g;
for(const e of candidates.slice(0,20)){
 const r=await fetch(origin+'/api/v11/selection?lon='+e.anchor[0].toFixed(5)+'&lat='+e.anchor[1].toFixed(5)+'&width_m='+e.width,{signal:AbortSignal.timeout(40000)});
 if(!r.ok)continue;
 const v=await r.json();if(v.cell_m!==30)continue;
 const f=JSON.parse(fs.readFileSync('dist/catalog/piura/'+e.file,'utf8')).features.find(f=>f.id===e.id);
 const points=(f.geometry.type==='Polygon'?f.geometry.coordinates:f.geometry.coordinates.flat()).flat();
 const coords=v.corners;
 function inside(x,y){let b=false;for(let i=0,j=coords.length-1;i<coords.length;j=i++){const a=coords[i],c=coords[j];if((a[1]>y)!==(c[1]>y)&&x<(c[0]-a[0])*(y-a[1])/(c[1]-a[1])+a[0])b=!b;}return b;}
 if(points.every(([x,y])=>inside(x,y))){picked=e;sel=v;g=f.geometry;break;}
}
assert(picked,'No usable new catalog geometry');
let boundaryCalls=0;await p.route('**/api/v11/selection/boundary?*',r=>{boundaryCalls++;return r.abort();});
await p.route('**/api/v8/admin?*',r=>r.abort());
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});
 await p.getByRole('button',{name:'Sector local',exact:true}).click();
 await p.getByLabel('Buscar en catálogo',{exact:true}).fill(picked.id);
 const item=p.locator('.catalog-result').filter({hasText:picked.id});
 await item.click();
 await p.getByText('Área delimitada',{exact:true}).waitFor();
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isEnabled());assert.equal(boundaryCalls,0);
 assert(await p.locator('.agent-roi-status').innerText().then(x=>x.includes(picked.id)));
 await p.screenshot({path:'dist/qa-catalog-selection.jpg',type:'jpeg',quality:82});
 const evidence={status:'passed',summary,selected:{id:picked.id,name:picked.name,district:picked.district,width:picked.width,cell_m:sel.cell_m,geometry:g},boundaryCalls,pageErrors:errors};
 assert.equal(errors.length,0,errors.join(';'));fs.writeFileSync('dist/qa-catalog-selection.json',JSON.stringify(evidence,null,2));console.log('PASS CATALOG SELECTION '+JSON.stringify({...evidence,selected:{...evidence.selected,geometry:undefined}}));
}finally{await browser.close();proxy.close();}
