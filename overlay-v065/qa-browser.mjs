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

const r={completed:false,errors:[],tests:[]};const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(35000);p.on('pageerror',e=>r.errors.push(e.message));
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByLabel('Buscar zona',{exact:true}).waitFor();
 await p.getByLabel('Buscar zona',{exact:true}).fill('Ignacio Merino');await p.getByRole('button',{name:'Buscar',exact:true}).click();const match=p.getByRole('button',{name:/Urbanización Ignacio Merino/}).first();await match.waitFor();await match.click();
 await p.getByText(/celdas · resolución de cálculo/).waitFor();await p.getByLabel('Hora de precipitación').waitFor({timeout:60000});await p.getByLabel('Hora de precipitación').fill('5');await p.getByText(/mm\/h · hora \+6/).waitFor();
 r.tests.push('Name search, automatic polygon, hourly forecast without simulation');
 await p.screenshot({path:'dist/qa-rain-preview.jpg',type:'jpeg',quality:75});
 await p.getByRole('button',{name:'Histórico',exact:true}).click();await p.locator('input[type=date]').fill('2023-04-03');
 const sent=p.waitForResponse(x=>x.url().endsWith('/api/v10/jobs')&&x.request().method()==='POST',{timeout:45000});await p.getByRole('button',{name:'Analizar zona',exact:true}).click();const ack=await sent;assert.equal(ack.status(),202);
 await p.getByText('Diagnóstico y recomendación',{exact:true}).waitFor({timeout:220000});
 const job=(await ack.json()).job_id;const rr=await p.request.get(url+'/api/v10/jobs/'+job+'/result',{timeout:45000});assert.equal(rr.status(),200);const f=await rr.json();assert.equal(f.rainfall.hourly_mm.length,6);assert.equal(f.rainfall.shape[0],100);assert.equal(f.comparison.alternatives.length,2);assert.equal(f.ai.status,'experimental_shadow');await p.getByText(/Precisión CNN-GRU: 98,16 %/).waitFor();assert.equal(await p.getByText('Consulta al agente',{exact:true}).count(),0);await p.getByText('Comparación de intervenciones',{exact:true}).waitFor();r.tests.push('Historical IMERG forcing, real hydraulic alternatives, correct model benchmark and no chat');
 const shot=await p.screenshot({path:'dist/qa-rain-result.jpg',type:'jpeg',quality:75});fs.writeFileSync('dist/qa-rain-result.b64',shot.toString('base64'));r.final=f.metrics.at(-1);r.rainfall=f.rainfall.hourly_mm;r.completed=true;
}catch(e){r.error=String(e).slice(0,600);await p.screenshot({path:'dist/qa-rain-error.jpg',type:'jpeg',quality:70}).catch(()=>{});}
finally{await browser.close();proxy.close();fs.writeFileSync('dist/qa-rain-report.json',JSON.stringify(r,null,2));console.log('RAIN_GATE '+JSON.stringify(r));}
