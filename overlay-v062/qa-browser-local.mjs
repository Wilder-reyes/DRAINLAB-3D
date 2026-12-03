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
const results={url,apiOrigin:origin,fixtures:false,tests:[]};const page=await browser.newPage({viewport:{width:1440,height:960},deviceScaleFactor:1});page.setDefaultTimeout(30000);
const errors=[];page.on('pageerror',e=>errors.push((e.stack??e.message).slice(0,800)));
const failed=[];page.on('requestfailed',r=>{if(failed.length<15)failed.push({url:r.url().slice(0,160),error:r.failure()?.errorText})});
const start=Date.now();let jobId;
try{
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:45000});await page.getByText('¿Qué zona deseas evaluar?').waitFor();
 results.tests.push('Native React workspace loaded');results.webgl2=await page.evaluate(()=>{try{let c=document.createElement('canvas'),gl=c.getContext('webgl2');return !!gl;}catch{return false;}});
 await page.getByLabel('Latitud',{exact:true}).fill('-5.17858');await page.getByLabel('Longitud',{exact:true}).fill('-80.64123');await page.getByRole('button',{name:'Usar coordenadas'}).click();
 await page.getByRole('button',{name:'Histórico',exact:true}).click();await page.locator('input[type=date]').fill('2023-04-03');await page.getByLabel('Horizonte').selectOption('24');
 const submitted=page.waitForResponse(r=>r.url().endsWith('/api/v10/jobs')&&r.request().method()==='POST',{timeout:45000});
 await page.getByRole('button',{name:'Analizar zona',exact:true}).click();const ack=await submitted;results.ack=ack.status();assert.equal(ack.status(),202);jobId=(await ack.json()).job_id;assert.match(jobId,/^[A-Za-z0-9_-]{32}$/);
 await page.getByText('Diagnóstico y próximos pasos',{exact:true}).waitFor({timeout:150000});
 const r=await page.request.get(url+'/api/v10/jobs/'+jobId+'/result',{timeout:40000});assert.equal(r.status(),200);const field=await r.json();assert.deepEqual(field.shape,[100,100]);assert.equal(field.comparison.alternatives.length,2);assert.equal(field.ai.status,'experimental_shadow');results.realMetrics=field.metrics.at(-1);
 results.tests.push('Live POST 202, poll and result via Vercel proxy using real archived data');
 await page.getByRole('button',{name:'Bombeo localizado',exact:true}).first().click();await page.getByText(/Extraído:/).first().waitFor();await page.getByRole('button',{name:'Sin intervención',exact:true}).click();results.tests.push('Live scenario switching');
 await page.getByRole('button',{name:'¿Qué reduce más la profundidad?',exact:true}).click();await page.getByText(/Profundidad máxima final: base/).waitFor({timeout:30000});results.tests.push('Live grounded conversation');
 let status=await page.locator('body').innerText();results.gpuDraw=status.includes('Agua 3D dibujada');
 if(results.webgl2&&!results.gpuDraw){await page.getByRole('button',{name:'Relieve 3D',exact:true}).click().catch(()=>{});await page.getByText(/Agua 3D dibujada/).waitFor({timeout:20000}).catch(()=>{});results.gpuDraw=(await page.locator('body').innerText()).includes('Agua 3D dibujada');}
 results.rasterFallback=await page.getByAltText('Raster de profundidad calculada de la zona seleccionada').isVisible().catch(()=>false);
 results.visibleMapCanvas=await page.locator('canvas.maplibregl-canvas').isVisible().catch(()=>false);
 const shot=await page.screenshot({path:'dist/qa-historico.jpg',type:'jpeg',quality:75,fullPage:false});fs.writeFileSync('dist/qa-historico.b64',shot.toString('base64'));results.tests.push('Screenshot of live historical analysis');
 await page.setViewportSize({width:390,height:844});const mobile=await page.screenshot({path:'dist/qa-mobile.jpg',type:'jpeg',quality:75});fs.writeFileSync('dist/qa-mobile.b64',mobile.toString('base64'));results.mobileOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
 if(results.gpuDraw)results.tests.push('Real WebGL draw status confirmed; screenshot captured');else if(results.rasterFallback)results.tests.push('Raster fallback shown in browser');
 results.completed=true;
}catch(e){results.completed=false;results.error=String(e).slice(0,600);const shot=await page.screenshot({path:'dist/qa-error.jpg',type:'jpeg',quality:70}).catch(()=>null);if(shot)fs.writeFileSync('dist/qa-error.b64',shot.toString('base64'));}
finally{results.seconds=(Date.now()-start)/1000;results.pageErrors=errors;results.failedRequests=failed;await browser.close();proxy.close();fs.writeFileSync('dist/qa-report.json',JSON.stringify(results,null,2));console.log('BROWSER_GATE '+JSON.stringify(results));}
