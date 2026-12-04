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
try{await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Acoplamiento geográfico',exact:true}).click();const b=p.getByRole('button',{name:'Ejecutar acoplamiento geográfico'});await b.click();await p.getByLabel('Resultados acoplados geográficos').waitFor({timeout:180000});assert(await p.getByText('Controles numéricos aprobados',{exact:true}).isVisible());assert(await p.getByRole('img',{name:'Profundidad sobre DSM real'}).isVisible());const dl=p.waitForEvent('download');await p.getByRole('button',{name:'Exportar evidencia geográfica'}).click();await (await dl).saveAs('dist/qa-geo-coupled.json');const r=JSON.parse(fs.readFileSync('dist/qa-geo-coupled.json','utf8'));assert(r.pass&&!r.empirical);assert.equal(r.comparison.tp,543);assert.equal(r.comparison.fp,0);assert.equal(r.comparison.fn,0);assert(Math.abs(r.comparison.rmse_m-0.00001202640024595781)<1e-7);assert(Math.abs(Math.max(...r.model.peak)-3.040994346057839)<1e-7);assert.equal(errors.length,0);await p.screenshot({path:'dist/qa-geo-coupled.jpg',type:'jpeg',quality:82});console.log('PASS GEO COUPLED '+JSON.stringify({comparison:r.comparison,baseline:r.baseline,mass:r.model.mass,errors}));}finally{await browser.close();proxy.close();}
