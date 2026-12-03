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

const r={completed:false,tests:[],errors:[]};const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(35000);p.on('pageerror',e=>r.errors.push(e.message));try{
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByLabel('Buscar zona',{exact:true}).fill('Ignacio Merino');await p.getByRole('button',{name:'Buscar',exact:true}).click();await p.getByRole('button',{name:/Urbanización Ignacio Merino/}).first().click();await p.getByText(/celdas · resolución de cálculo/).waitFor();
 await p.getByLabel('Tamaño del área',{exact:true}).selectOption('1500');await p.getByText(/50 × 50 celdas · resolución de cálculo 30 m/).waitFor();
 await p.getByRole('button',{name:'Histórico',exact:true}).click();await p.locator('input[type=date]').fill('2023-04-03');const sent=p.waitForResponse(x=>x.url().endsWith('/api/v10/jobs')&&x.request().method()==='POST',{timeout:45000});await p.getByRole('button',{name:'Analizar zona',exact:true}).click();const ack=await sent;assert.equal(ack.status(),202);const id=(await ack.json()).job_id;
 await p.getByText('Métricas calculadas para esta comparación',{exact:true}).waitFor({timeout:220000});const result=await p.request.get(url+'/api/v10/jobs/'+id+'/result');assert.equal(result.status(),200);const f=await result.json();
 assert.equal(f.ai.status,'experimental_shadow');const x=Buffer.from(f.ai.final_ai_frame,'base64'),y=Buffer.from(f.ai.final_reference_frame,'base64');assert.equal(x.length,1152);assert.equal(y.length,1152);
 let tp=0,fp=0,tn=0,fn=0,mae=0,mse=0;for(let i=0;i<x.length;i+=2){const a=x.readUInt16LE(i),b=y.readUInt16LE(i);mae+=Math.abs(a-b);mse+=(a-b)**2;if(a>=50&&b>=50)tp++;else if(a>=50)fp++;else if(b>=50)fn++;else tn++;}
 const n=576;const div=(a,b)=>b?a/b:null;const expected={Precisión:div(tp,tp+fp),Recall:div(tp,tp+fn),F1:div(2*tp,2*tp+fp+fn),Exactitud:(tp+tn)/n,IoU:div(tp,tp+fp+fn)};
 r.metrics={...expected,mae_mm:mae/n,rmse_mm:Math.sqrt(mse/n),tp,fp,tn,fn};for(const [k,v] of Object.entries(expected)){const s=await p.locator('[data-metric="'+k+'"]').innerText();if(v===null)assert.equal(s,'No definida');else assert.ok(Math.abs(parseFloat(s.replace(',','.'))-v*100)<.011,k+': '+s);}
 for(const [k,v] of [['MAE',mae/n],['RMSE',Math.sqrt(mse/n)]]){const s=await p.locator('[data-metric="'+k+'"]').innerText();assert.ok(Math.abs(parseFloat(s.replace(',','.'))-v)<.011,k+': '+s);}
 assert.equal(r.errors.length,0);r.tests.push('All seven per-scenario metrics match independent binary decoding; confusion matrix totals 576');r.completed=true;await p.getByText('Métricas calculadas para esta comparación',{exact:true}).scrollIntoViewIfNeeded();await p.screenshot({path:'dist/qa-metrics.jpg',type:'jpeg',quality:80});
}catch(e){r.error=String(e).slice(0,500);await p.screenshot({path:'dist/qa-error.jpg',type:'jpeg',quality:75}).catch(()=>{});}
finally{await browser.close();proxy.close();fs.writeFileSync('dist/qa-metrics.json',JSON.stringify(r,null,2));console.log('METRICS_GATE '+JSON.stringify(r));}
