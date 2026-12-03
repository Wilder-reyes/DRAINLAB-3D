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
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});
 assert(await p.getByLabel('Departamento',{exact:true}).isVisible());
 assert.equal(await p.getByLabel('Latitud',{exact:true}).count(),0);
 await p.getByLabel('Departamento',{exact:true}).selectOption('20');
 await p.waitForFunction(()=>document.querySelector('[aria-label="Provincia"]').options.length>1);
 const provinces=await p.getByLabel('Provincia',{exact:true}).locator('option').evaluateAll(a=>a.map(o=>({value:o.value,name:o.textContent})));
 assert(provinces.some(x=>x.value==='2001'));await p.getByLabel('Provincia',{exact:true}).selectOption('2001');
 await p.waitForFunction(()=>document.querySelector('[aria-label="Distrito"]').options.length>1);
 const districts=await p.getByLabel('Distrito',{exact:true}).locator('option').evaluateAll(a=>a.map(o=>({value:o.value,name:o.textContent})));
 assert(districts.slice(1).every(x=>x.value.startsWith('2001')));
 const candidate=districts.find(x=>x.name.includes('VEINTISEIS')||x.name.includes('VEINTISÉIS'));
 assert(candidate,'Distrito no presente en fuente real');
 await p.getByLabel('Distrito',{exact:true}).selectOption(candidate.value);
 await p.getByText('Área delimitada',{exact:true}).waitFor();
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isEnabled());
 assert.equal(await p.getByLabel('Latitud',{exact:true}).count(),0);
 await p.screenshot({path:'dist/qa-hierarchy.jpg',type:'jpeg',quality:82});
 const r=await fetch(origin+'/api/v11/selection/admin?ubigeo='+candidate.value,{signal:AbortSignal.timeout(40000)});assert(r.ok);const sel=await r.json();assert.equal(sel.ubigeo,candidate.value);assert(['Polygon','MultiPolygon'].includes(sel.geometry.type));
 await p.getByLabel('Provincia',{exact:true}).selectOption('');assert.equal(await p.getByLabel('Distrito',{exact:true}).isDisabled(),true);
 await p.getByRole('button',{name:'Sector local',exact:true}).click();await p.getByText('Herramientas avanzadas · búsqueda externa y coordenadas',{exact:true}).click();assert(await p.getByLabel('Latitud',{exact:true}).isVisible());
 await p.getByRole('button',{name:'Territorio',exact:true}).click();assert.equal(await p.getByLabel('Latitud',{exact:true}).count(),0);
 assert.equal(errors.length,0,errors.join(';'));
 const evidence={status:'passed',provinces,districts,selected:{ubigeo:candidate.value,name:sel.name,shape:sel.shape,cell_m:sel.cell_m,source:sel.source},pageErrors:errors};
 fs.writeFileSync('dist/qa-hierarchy.json',JSON.stringify(evidence,null,2));console.log('PASS TERRITORY HIERARCHY '+JSON.stringify(evidence));
}finally{await browser.close();proxy.close();}
