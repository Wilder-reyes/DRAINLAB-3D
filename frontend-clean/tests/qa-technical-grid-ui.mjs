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

const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(55000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 await p.route('**/api/v11/selection/boundary?*',r=>r.abort());await p.route('**/api/v8/admin?*',r=>r.abort());
 // Use a real rural point, disable only external boundary service. Backend preflight remains live.
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Sector local',exact:true}).click();
 await p.getByLabel('Buscar en catálogo').fill('Ignacio Merino 1ª Etapa');await p.locator('.catalog-result').first().waitFor();assert.equal(await p.locator('.catalog-result').count(),1);
 await p.getByLabel('Buscar en catálogo').fill('Los Algarrobos');await p.waitForFunction(()=>document.querySelectorAll('.catalog-name-group').length===1&&document.querySelectorAll('.catalog-result').length===2);
 await p.getByText('Herramientas avanzadas · búsqueda externa y coordenadas',{exact:true}).click();await p.getByLabel('Tamaño del área',{exact:true}).selectOption('1500');
 await p.getByRole('button',{name:'Histórico',exact:true}).click();await p.locator('input[type=date]').fill('2023-04-03');
 await p.getByLabel('Latitud',{exact:true}).fill('-5.40000');await p.getByLabel('Longitud',{exact:true}).fill('-80.20000');
 await p.getByRole('button',{name:'Delimitar área',exact:true}).click();await p.locator('.agent-roi-status b').filter({hasText:'Sector técnico MT-'}).waitFor({timeout:90000});
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isEnabled());
 let preflight=[];for(const [lon,lat] of [[-80.626,-5.181],[-80.69,-5.22],[-80.2,-5.4],[-81.1,-5.1]]){
 const t=.003,ix=Math.floor(Number((lon/t).toFixed(9))),iy=Math.floor(Number((lat/t).toFixed(9))),f=i=>Number((i*t).toFixed(6));const w=f(ix),e=f(ix+1),s=f(iy),n=f(iy+1);const geometry={type:'Polygon',coordinates:[[[w,s],[e,s],[e,n],[w,n],[w,s]]]};
 const res=await p.request.post(url+'/api/v11/selection/catalog',{data:{lon,lat,width_m:1500,roi_geometry:geometry},timeout:60000});assert(res.ok(),await res.text());const j=await res.json();assert(j.roi_cells>0&&j.catalog_status==='rasterizable');preflight.push({lon,lat,roi_cells:j.roi_cells,cell_m:j.cell_m,district:j.district});
 }
 const audit=JSON.parse(fs.readFileSync('dist/catalog/piura/duplicate-audit.json','utf8'));assert.equal(audit.failed,0);assert(audit.aliases>=1);assert(await p.locator('.agent-roi-status').innerText().then(t=>t.includes('intersección con límite referencial distrital')));const result={status:'passed',preflight,grouped:true,duplicateAudit:{aliases:audit.aliases,compared:audit.compared},fallback:await p.locator('.agent-roi-status').innerText(),errors};assert.equal(errors.length,0);fs.writeFileSync('dist/qa-technical-grid-v096.json',JSON.stringify(result,null,2));console.log('PASS TERRITORIAL FALLBACK '+JSON.stringify(result));await p.screenshot({path:'dist/qa-technical-grid-v096.jpg',type:'jpeg',quality:82});
}finally{await browser.close();proxy.close();}