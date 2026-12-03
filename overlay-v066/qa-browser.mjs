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

const r={completed:false,tests:[],errors:[]};const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true});p.setDefaultTimeout(35000);p.on('pageerror',e=>r.errors.push(e.message));try{
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByLabel('Buscar zona',{exact:true}).fill('Ignacio Merino');await p.getByRole('button',{name:'Buscar',exact:true}).click();await p.getByRole('button',{name:/Urbanización Ignacio Merino/}).first().click();await p.getByText(/celdas · resolución de cálculo/).waitFor();
 await p.getByLabel('Tamaño del área',{exact:true}).selectOption('1500');await p.getByText(/50 × 50 celdas · resolución de cálculo 30 m/).waitFor();r.tests.push('Variable area selected; exact 50 x 50 footprint');
 await p.getByText('Capas y visibilidad',{exact:true}).click();const sat=p.waitForResponse(x=>x.url().endsWith('/api/v13/satellite'),{timeout:60000});await p.getByLabel('Precipitación satelital reciente NASA').check();const sr=await sat;r.satelliteStatus=sr.status();if(sr.ok()){const d=await sr.json();r.satellite={time:d.time_utc,age:d.age_hours,source:d.source};await p.getByText('NASA IMERG · 30 min',{exact:true}).waitFor();r.tests.push('NASA satellite layer with actual published time');}await p.getByLabel('Precipitación satelital reciente NASA').uncheck();await p.getByText('Capas y visibilidad',{exact:true}).click();
 await p.getByRole('button',{name:'Histórico',exact:true}).click();await p.locator('input[type=date]').fill('2023-04-03');const submitted=p.waitForResponse(x=>x.url().endsWith('/api/v10/jobs')&&x.request().method()==='POST',{timeout:45000});await p.getByRole('button',{name:'Analizar zona',exact:true}).click();const ack=await submitted;assert.equal(ack.status(),202);const id=(await ack.json()).job_id;await p.getByText('Diagnóstico y recomendación',{exact:true}).waitFor({timeout:180000});
 const d=await (await p.request.get(url+'/api/v10/jobs/'+id+'/result')).json();assert.deepEqual(d.shape,[50,50]);assert.equal(d.comparison.alternatives.length,3);assert.equal(d.comparison.design.storage_m3,300);r.design=d.comparison.design;r.final=d.metrics.at(-1);r.tests.push('Three physically recalculated interventions, 300 m3 retention');
 const again=await p.request.post(url+'/api/v10/jobs',{data:{scope:'auto',mode:'history',hours:6,lon:-80.64123,lat:-5.17858,width_m:1500,design:true,day:'2023-04-03'}});const reuse=await again.json();r.cache={status:again.status(),reused:reuse.reused,sameId:reuse.job_id===id};assert.equal(reuse.job_id,id);assert.equal(reuse.reused,true);r.tests.push('Same scenario reuses completed calculation');
 const pdf=await p.request.get(url+'/api/v13/jobs/'+id+'/pdf');assert.equal(pdf.status(),200);const pdfbuf=await pdf.body();assert.equal(pdfbuf.subarray(0,5).toString(),'%PDF-');fs.writeFileSync('dist/qa-informe.pdf',pdfbuf);r.pdfBytes=pdfbuf.length;r.tests.push('Direct PDF from real job');
 // Inventory fetch is independent and must fail closed if unavailable. Wait for UI to finish.
 await p.getByText('Infraestructura potencialmente expuesta',{exact:true}).scrollIntoViewIfNeeded();await p.waitForFunction(()=>!document.body.innerText.includes('Consultando cartografía pública…'),{timeout:65000}).catch(()=>{});
 r.inventoryText=(await p.locator('body').innerText()).split('Infraestructura potencialmente expuesta').at(-1).slice(0,550);
 if(r.inventoryText.includes('elementos cartografiados'))r.tests.push('Actual OSM inventory displayed');
 await p.screenshot({path:'dist/qa-v066.jpg',type:'jpeg',quality:78});assert.equal(r.errors.length,0);r.completed=true;
}catch(e){r.error=String(e).slice(0,600);await p.screenshot({path:'dist/qa-error.jpg',type:'jpeg',quality:72}).catch(()=>{});}
finally{await browser.close();proxy.close();fs.writeFileSync('dist/qa-v066.json',JSON.stringify(r,null,2));console.log('V066_GATE '+JSON.stringify(r));}
