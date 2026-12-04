import {chromium as pw} from 'playwright-core';
import chromium from '@sparticuz/chromium';
import fs from 'node:fs';import {createHash} from 'node:crypto';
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



const p=await browser.newPage({viewport:{width:1440,height:900}});
p.setDefaultTimeout(50000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
let submitted=null,actual=null;
p.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/v10/jobs'))submitted=req.postDataJSON();});
p.on('response',async res=>{if(res.ok()&&/\/api\/v10\/jobs\/[^/]+\/result$/.test(res.url()))actual=await res.json();});
try{
 const cov=await fetch(origin+'/api/v7/history/coverage?day=2026-11-26&hours=24',{signal:AbortSignal.timeout(30000)});
 assert(cov.ok,'v0.98 backend coverage endpoint unavailable: '+cov.status);
 const coverage=await cov.json();
 assert.equal(coverage.required_hours,48);
 assert.equal(coverage.available_hours,48);
 assert.equal(coverage.missing_hours_local.length,0);assert.equal(coverage.archive_sha256,'e04b2dcea811e5297a384105fb7ab4f940919a17fe82bf6a19299fd443b97cc2');
 console.log('PASS actual IMERG archive coverage '+JSON.stringify(coverage));
 const mid=await fetch(origin+'/api/v7/history/coverage?day=2026-11-26&hours=24&start_hour=12',{signal:AbortSignal.timeout(30000)});assert(mid.ok);const noon=await mid.json();assert.equal(noon.available_hours,48);assert.equal(noon.missing_hours_local.length,0);assert.equal(noon.start_local,'2026-11-26T12:00:00-05:00');assert.equal(noon.end_local,'2026-11-27T12:00:00-05:00');
 await p.goto(url,{waitUntil:'domcontentloaded'});
 await p.getByRole('button',{name:'Sector local',exact:true}).click();
 await p.getByLabel('Buscar en catálogo',{exact:true}).fill('way/1424186117');
 await p.locator('.catalog-result').filter({hasText:'way/1424186117'}).click();
 await p.getByText('Área delimitada',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Histórico',exact:true}).click();
 const dateInput=p.locator('input[type=date]');await dateInput.fill('2026-11-26');await dateInput.blur();assert.equal(await dateInput.inputValue(),'2026-11-26');
 await p.getByRole('combobox',{name:'Hora de inicio (Perú)',exact:true}).selectOption('12');
 const horizon=p.getByRole('combobox',{name:'Horizonte de simulación',exact:true});
 await horizon.selectOption('24');assert.equal(await horizon.inputValue(),'24');
 await p.getByTestId('imerg-coverage').waitFor();assert.match(await p.getByTestId('imerg-coverage').innerText(),/48\/48 horas disponibles/);
 const source=p.getByRole('combobox',{name:'Fuente histórica',exact:true});
 await source.selectOption('default');assert.equal(await source.inputValue(),'default');
 await p.getByRole('button',{name:'Analizar zona',exact:true}).click();
 try{await p.getByLabel('Resultados del perímetro',{exact:true}).waitFor({timeout:210000});}
 catch(e){console.error('HISTORY REAL SOURCE FAILURE '+(await p.locator('body').innerText()).slice(-5000));throw e;}
 assert(actual&&submitted);assert.equal(submitted.history_source,undefined);assert.equal(submitted.history_start_hour,12);assert.equal(Date.parse(actual.start_utc),Date.parse('2026-11-26T17:00:00Z'));assert.equal(actual.roi.cells,188);assert.equal(actual.times_h.at(-1),24);assert.equal(actual.frames.length,25);
 assert.equal(actual.weather.kind,'satellite_precipitation_estimate');assert.equal(actual.weather.provider,'NASA GPM IMERG V07C Late');assert.equal(actual.weather.archive_hash,'e04b2dcea811e5297a384105fb7ab4f940919a17fe82bf6a19299fd443b97cc2');assert.equal(actual.weather.source_archive_sha256,'1cc3c5e736da86d3ef325dc63678e3d9158b7f1bdd0b98fb8566ba70efd5d3f3');assert.equal(actual.weather.smap.time_utc,'2026-11-25T13:30:00+00:00');assert.equal(actual.weather.smap.nominal_interval_end_utc,'2026-11-25T15:00:00+00:00');assert.deepEqual(actual.weather.smap.values,[.1078,.0586,.1154,.1295,.0683,.0852]);
 assert.equal(actual.rainfall.hourly_mm.length,24);assert(actual.rainfall.hourly_mm.every(h=>h.length>0&&h.every(x=>Number.isFinite(x)&&x>=0)));assert(actual.mass_relative_error<1e-6);assert.equal(errors.length,0,errors.join(';'));
 await p.getByLabel('Precipitación utilizada',{exact:true}).waitFor();
 const rain=actual.rainfall.hourly_mm,metrics=actual.roi.metrics;
 const report={status:'passed',source:actual.weather.provider,archive_sha256:actual.weather.archive_hash,forcing_report_sha256:createHash('sha256').update(JSON.stringify(rain)).digest('hex'),smap:actual.weather.smap,hours:24,roi_cells:actual.roi.cells,rain_mm:rain.reduce((s,h)=>s+h[0],0),max_intensity_mm_h:Math.max(...rain.flat()),peak_m:Math.max(...metrics.map(m=>m.maximum_m)),final:metrics.at(-1),mass_relative_error:actual.mass_relative_error,station_reference_comparison:{window_local:'2026-11-26 19:00 to 2026-11-27 05:00',model_mm_by_native_sample:rain[0].map((_,i)=>rain.slice(7,17).reduce((s,h)=>s+h[i],0)),model_max_mm_h_by_native_sample:rain[0].map((_,i)=>Math.max(...rain.slice(7,17).map(h=>h[i]))),reported_station_mm:117.6,reported_station_max_mm_h:44.5,spatial_equivalence_verified:false},empirical_validation:false,pageErrors:errors};
 fs.writeFileSync('dist/qa-history-imerg.json',JSON.stringify(report,null,2));console.log('PASS REAL HISTORICAL IMERG '+JSON.stringify(report));
}catch(e){console.error('QA HISTORY DIAGNOSTIC '+JSON.stringify({url:p.url(),dateValue:await p.locator('input[type=date]').inputValue().catch(()=>null),coverage:await p.getByTestId('imerg-coverage').innerText({timeout:1000}).catch(()=>null),controls:await p.locator('select').evaluateAll(els=>els.map(el=>({label:el.getAttribute('aria-label'),text:el.parentElement?.textContent?.slice(0,180),value:el.value,disabled:el.disabled}))),body:(await p.locator('body').innerText()).slice(-5000),errors}));throw e;}finally{await browser.close();proxy.close();}
