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

const r={completed:false,errors:[],tests:[],glyphs:[],weather:[]};const p=await browser.newPage({viewport:{width:1440,height:960}});p.setDefaultTimeout(30000);p.on('pageerror',e=>r.errors.push(e.message));p.on('response',x=>{if(x.url().includes('/fonts/')&&r.glyphs.length<25)r.glyphs.push({status:x.status(),url:x.url()});});
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByText('¿Qué área deseas evaluar?').waitFor();
 const pick=async(lon,lat,name)=>{await p.getByLabel('Latitud',{exact:true}).fill(String(lat));await p.getByLabel('Longitud',{exact:true}).fill(String(lon));const w=p.waitForResponse(x=>x.url().includes('/api/v7/weather?')&&x.url().includes('lon='+lon.toFixed(4)),{timeout:60000});await p.getByRole('button',{name:'Delimitar área',exact:true}).click();await p.getByText(name,{exact:false}).first().waitFor();const res=await w;const d=await res.json();assert.equal(res.status(),200);r.weather.push({name,provider:d.provider,kind:d.kind,current:d.locations?.[0]?.current,rain:d.locations?.[0]?.forecast_or_history_rain_mm});await p.getByText('Actualización automática cada 5 min',{exact:false}).waitFor();};
 await pick(-80.64123,-5.17858,'Entorno de PIURA');r.tests.push('Live weather retrieved on selection before simulation');await p.waitForTimeout(4000);
 const shot=await p.screenshot({path:'dist/qa-navigation.jpg',type:'jpeg',quality:78});fs.writeFileSync('dist/qa-navigation.b64',shot.toString('base64'));
 await p.getByText('Capas y visibilidad',{exact:true}).click();await p.getByRole('button',{name:'Mapa',exact:true}).click();await p.waitForTimeout(1800);await p.getByLabel('Nombres de calles',{exact:true}).uncheck();assert.equal(await p.getByLabel('Nombres de calles',{exact:true}).isChecked(),false);await p.getByLabel('Nombres de calles',{exact:true}).check();await p.getByRole('button',{name:'Satélite',exact:true}).click();await p.getByRole('button',{name:'Híbrido',exact:true}).click();await p.getByLabel('Límites',{exact:true}).uncheck();await p.getByLabel('Límites',{exact:true}).check();await p.getByText('Capas y visibilidad',{exact:true}).click();r.tests.push('Three map modes and visibility controls interact');
 await pick(-80.685,-4.89,'Entorno de SULLANA');r.tests.push('Weather refreshed for different area without running hydraulics');await p.waitForTimeout(2000);await p.screenshot({path:'dist/qa-sullana.jpg',type:'jpeg',quality:75});assert.equal(r.errors.length,0);r.completed=true;
}catch(e){r.error=String(e).slice(0,600);await p.screenshot({path:'dist/qa-error.jpg',type:'jpeg',quality:70}).catch(()=>{});}
finally{await browser.close();proxy.close();fs.writeFileSync('dist/qa-navigation.json',JSON.stringify(r,null,2));console.log('NAV_GATE '+JSON.stringify(r));}
