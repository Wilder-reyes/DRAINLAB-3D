import {chromium as pw} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import http from 'node:http';import path from 'node:path';import {once} from 'node:events';
const origin='https://drainlab-3d-preview.vercel.app';
const root=path.resolve('dist');
const proxy=http.createServer(async(req,res)=>{
 try{const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/')){
   const chunks=[];for await(const chunk of req){chunks.push(chunk);if(chunks.reduce((a,b)=>a+b.length,0)>32768)throw Error('Request too large');}
   const upstream=await fetch(origin+u.pathname+u.search,{method:req.method,headers:{'content-type':'application/json','accept':'application/json'},...(req.method==='POST'?{body:Buffer.concat(chunks)}:{}),signal:AbortSignal.timeout(45000)});
   const data=Buffer.from(await upstream.arrayBuffer());res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')??'application/json','cache-control':'no-store'});res.end(data);return;
 }
 const p=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!p.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
 const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.json':'application/json'};
 res.writeHead(200,{'content-type':types[path.extname(p)]??'application/octet-stream'});fs.createReadStream(p).on('error',()=>res.destroy()).pipe(res);
 }catch(e){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({detail:'QA proxy: '+String(e).slice(0,180)}));}
});
proxy.listen(0,'127.0.0.1');await once(proxy,'listening');const url='http://127.0.0.1:'+proxy.address().port;
const browser=await pw.launch({executablePath:await chromium.executablePath(),args:[...chromium.args.filter(a=>!a.includes('disable-webgl')&&!a.includes('disable-gpu')), '--enable-unsafe-swiftshader'],headless:true});

const results={tests:[],completed:false,errors:[],warnings:[]};const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(30000);p.on('pageerror',e=>results.errors.push(e.message.slice(0,200)));
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByText('¿Qué área deseas evaluar?').waitFor();
 const select=async(lon,lat,name)=>{await p.getByLabel('Latitud',{exact:true}).fill(String(lat));await p.getByLabel('Longitud',{exact:true}).fill(String(lon));const pending=p.waitForResponse(r=>r.url().includes('/api/v11/selection?'));await p.getByRole('button',{name:'Delimitar área',exact:true}).click();const r=await pending;assert.equal(r.status(),200);const s=await r.json();await p.getByText(name,{exact:false}).first().waitFor();await p.getByText(/celdas · resolución de cálculo/).waitFor();assert.equal(s.area_km2,9);assert.equal(s.geometry.type,'Polygon');assert.equal(await p.getByLabel('Punto seleccionado').count(),0);return s;};
 const a=await select(-80.64123,-5.17858,'Entorno de PIURA');assert.deepEqual(a.shape,[100,100]);results.tests.push('Ignacio Merino: real polygon before analysis, 9 km², 30 m; no point marker');
 await p.waitForTimeout(2200);await p.screenshot({path:'dist/qa-area-piura.jpg',type:'jpeg',quality:78});
 const b=await select(-80.685,-4.89,'Entorno de SULLANA');assert.deepEqual(b.shape,[50,50]);results.tests.push('Sullana: real polygon before analysis, 9 km², 60 m');
 await p.waitForTimeout(1800);await p.screenshot({path:'dist/qa-area-sullana.jpg',type:'jpeg',quality:78});
 const submitted=p.waitForResponse(r=>r.url().endsWith('/api/v10/jobs')&&r.request().method()==='POST',{timeout:45000});await p.getByRole('button',{name:'Analizar zona',exact:true}).click();const ack=await submitted;assert.equal(ack.status(),202);const job=(await ack.json()).job_id;
 let status;
 for(let i=0;i<120;i++){await p.waitForTimeout(1500);const rr=await p.request.get(url+'/api/v10/jobs/'+job,{timeout:20000});assert.equal(rr.status(),200);status=await rr.json();if(status.state!=='running')break;}
 results.jobState=status?.state;
 if(status?.state==='done'){
  const rr=await p.request.get(url+'/api/v10/jobs/'+job+'/result',{timeout:45000});assert.equal(rr.status(),200);const d=await rr.json();assert.deepEqual(d.shape,[50,50]);assert.deepEqual(d.corners,b.corners);assert.equal(d.comparison.alternatives.length,2);assert.equal(d.selection.area_km2,9);assert.equal(d.ai.status,'out_of_domain');await p.getByText('Diagnóstico y próximos pasos',{exact:true}).waitFor({timeout:30000});results.regionalForecast={provider:d.weather.provider,metrics:d.metrics.at(-1),source:d.source,warning:d.warning};results.tests.push('Regional live forecast: real DEM, same area, two recalculated alternatives');await p.screenshot({path:'dist/qa-area-result.jpg',type:'jpeg',quality:78});
 }else results.warnings.push('Regional forecast unavailable: '+(status?.detail||status?.state||'timeout'));
 assert.equal(results.errors.length,0);results.completed=true;
}catch(e){results.error=String(e).slice(0,600);await p.screenshot({path:'dist/qa-area-error.jpg',type:'jpeg',quality:70}).catch(()=>{});}
finally{await browser.close();proxy.close();fs.writeFileSync('dist/qa-area-report.json',JSON.stringify(results,null,2));console.log('AREA_BROWSER_GATE '+JSON.stringify(results));}
