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

const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(35000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 const source=fs.readFileSync('src/components/views/VistaAgente.tsx','utf8');
 assert(!source.includes('id="agent-compute-envelope"'));assert(!source.includes('Usar dominio completo'));
 assert(source.includes('geometry:activeBoundary!'));assert(source.includes('(!code&&!roi)'));
 // Real API availability is reported separately from the deterministic browser control test.
 const lon=-80.64123,lat=-5.17858;
 const live=await fetch(origin+'/api/v11/selection/boundary?lon='+lon+'&lat='+lat+'&width_m=3000',{signal:AbortSignal.timeout(35000)});
 assert(live.ok);const actual=await live.json();
 assert(['available','unavailable'].includes(actual.status));
 if(actual.status==='available'){assert.equal(actual.clipped,false);assert(['mapped_polygon','closed_road_block'].includes(actual.method));}
 console.log('LIVE_BOUNDARY '+JSON.stringify(actual).slice(0,1400));
 // Simulate unavailable provider only to verify fail-closed behavior; the geographic data of the live test is not replaced.
 await p.route('**/api/v11/selection/boundary?*',async route=>route.fulfill({json:{status:'unavailable',reason:'QA: sin límite cartográfico'}}));
 await p.goto(url,{waitUntil:'domcontentloaded'});
 await p.getByText('Coordenadas (opcional)',{exact:true}).click();
 await p.getByLabel('Latitud',{exact:true}).fill(String(lat));
 await p.getByLabel('Longitud',{exact:true}).fill(String(lon));
 await p.getByRole('button',{name:'Usar coordenadas',exact:true}).click();
 await p.getByText('QA: sin límite cartográfico',{exact:true}).waitFor();
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isDisabled());
 assert.equal(await p.getByRole('button',{name:'Usar dominio completo',exact:true}).count(),0);
 await p.screenshot({path:'dist/qa-no-boundary.jpg',type:'jpeg',quality:75});
 await p.getByRole('button',{name:'Delimitar zona',exact:true}).click();
 assert(await p.getByRole('button',{name:/Cerrar perímetro/}).isDisabled());
 await p.getByRole('button',{name:'Cancelar dibujo',exact:true}).click();
 // Use a known irregular fixture solely for the UI branch; no hydraulic accuracy claims.
 const fixture={status:'available',clipped:false,name:'QA perímetro irregular',source:'Fixture de interfaz',geometry:{type:'Polygon',coordinates:[[[-80.644,-5.179],[-80.641,-5.176],[-80.639,-5.178],[-80.642,-5.181],[-80.644,-5.179]]]}};
 await p.unroute('**/api/v11/selection/boundary?*');
 await p.route('**/api/v11/selection/boundary?*',async route=>route.fulfill({json:fixture}));
 await p.getByLabel('Longitud',{exact:true}).fill('-80.64122');
 await p.getByRole('button',{name:'Usar coordenadas',exact:true}).click();
 await p.locator('.agent-roi-status').getByText(fixture.name,{exact:true}).waitFor();
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isEnabled());
 assert.equal(await p.getByRole('button',{name:'Usar dominio completo',exact:true}).count(),0);
 assert.equal(errors.length,0,errors.join(';'));
 await p.screenshot({path:'dist/qa-polygon-selection.jpg',type:'jpeg',quality:75});
 const evidence={status:'passed',live:{status:actual.status,method:actual.method??null,name:actual.name??null,reason:actual.reason??null,geometry:actual.geometry??null},browser:['No polygon: analysis disabled','Polygon: analysis enabled','No square fallback','Manual drawing available'],pageErrors:errors};
 fs.writeFileSync('dist/qa-geographic-selection.json',JSON.stringify(evidence,null,2));
 console.log('PASS geographic selection gate '+JSON.stringify({...evidence,live:{...evidence.live,geometry:undefined}}));
}finally{await browser.close();proxy.close();}
