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
try{await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Fuentes y validación científica',exact:true}).click();await p.getByText('Validación operativa no aprobada',{exact:true}).waitFor();assert(await p.getByText('Controles numéricos aprobados',{exact:true}).isVisible());assert(await p.getByText('No supera el criterio empírico.',{exact:true}).isVisible());const r=await p.request.get(url+'/validation-v093.json');assert(r.ok());const d=await r.json();assert.equal(d.operationalApproved,false);assert(d.numerical.passed);assert(d.empirical.coupled.f1<d.empirical.min_f1);assert.equal(d.routing.passed,false);await p.screenshot({path:'dist/qa-validation-v093.jpg',type:'jpeg',quality:82});await p.getByRole('button',{name:'Análisis geográfico',exact:true}).click();await p.getByRole('button',{name:'Sector local',exact:true}).waitFor();assert.equal(errors.length,0);console.log('PASS v0.93 SCIENTIFIC GATE '+JSON.stringify({numerical:d.numerical.passed,empirical:d.empirical.passed,operational:d.operationalApproved,errors}));}finally{await browser.close();proxy.close();}
