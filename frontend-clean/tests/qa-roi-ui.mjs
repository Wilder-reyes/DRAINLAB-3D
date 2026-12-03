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

const polygon={type:'Polygon',coordinates:[[[-80.6479537,-5.1974845],[-80.6482365,-5.1973573],[-80.6486326,-5.1971986],[-80.6483788,-5.1963892],[-80.6480759,-5.1964898],[-80.647557,-5.1966641],[-80.6476444,-5.1968637],[-80.6479537,-5.1974845]]]};

const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(50000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
const source=fs.readFileSync('src/components/views/VistaAgente.tsx','utf8');
assert(source.includes('const visibleMask=selectedMask?.mask??null'));assert(!source.includes('Mostrar entorno hidráulico'));
try{
 // Use the exact recorded geographic polygon as a boundary fixture; no simulated hydraulic responses.
 let boundaryCalls=0;await p.route('**/api/v11/selection/boundary?*',route=>{boundaryCalls++;return route.abort();});
 let submitted=null,actual=null;
 p.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/v10/jobs'))submitted=req.postDataJSON();});
 p.on('response',async res=>{if(res.url().match(/\/api\/v10\/jobs\/[^/]+\/result$/)&&res.ok())actual=await res.json();});
 await p.addInitScript(()=>{window.__rasterQA=[];const original=HTMLCanvasElement.prototype.toDataURL;HTMLCanvasElement.prototype.toDataURL=function(...args){if(window.__watchRaster&&this.width===800&&this.height===800){const ctx=this.getContext('2d');if(ctx){const bytes=ctx.getImageData(0,0,this.width,this.height).data;let nontransparent=0;for(let i=3;i<bytes.length;i+=4)if(bytes[i])nontransparent++;window.__rasterQA.push(nontransparent);}}return original.apply(this,args);};});
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Sector local',exact:true}).click();await p.getByText('Herramientas avanzadas · búsqueda externa y coordenadas',{exact:true}).click();
 await p.getByLabel('Tamaño del área',{exact:true}).selectOption('1500');
 await p.getByRole('button',{name:'Histórico',exact:true}).click();
 await p.locator('input[type=date]').fill('2023-04-03');
 await p.getByLabel('Latitud',{exact:true}).fill('-5.19710');
 await p.getByLabel('Longitud',{exact:true}).fill('-80.64791');
 await p.getByRole('button',{name:'Delimitar área',exact:true}).click();
 await p.locator('.agent-roi-status').getByText('Manzana registrada · prueba 1',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Analizar zona',exact:true}).click();
 await p.getByLabel('Resultados del perímetro',{exact:true}).waitFor({timeout:120000});
 assert(submitted?.roi_design===true);assert.equal(submitted.lat,-5.19710);assert.equal(submitted.lon,-80.64791);assert.equal(submitted.width_m,1500);assert.deepEqual(submitted.roi_geometry,polygon);
 assert.equal(boundaryCalls,0);assert(actual);assert.equal(actual.roi.cells,9);assert.equal(actual.roi.metrics.at(-1).maximum_m,.003);assert.equal(Math.max(...actual.roi.metrics.map(m=>m.maximum_m)),.007);assert.equal(actual.comparison.design_scope,'selected_polygon');assert.equal(actual.comparison.design,null);assert.deepEqual(actual.comparison.alternatives.map(a=>a.id),['runoff']);
 const scope=p.getByLabel('Resultados del perímetro',{exact:true});assert((await scope.innerText()).includes('3 mm'));assert((await scope.innerText()).includes('7 mm'));assert((await scope.innerText()).includes('Cobertura espacial muy pequeña'));
 assert.equal(await p.getByText('Dimensionamiento preliminar · celda crítica del área evaluada',{exact:true}).count(),0);
 assert(await p.getByText('Sin excedente sobre 30 cm en celdas interiores del perímetro; no se dimensiona bombeo ni almacenamiento.',{exact:true}).isVisible());
 await p.evaluate(()=>{window.__watchRaster=true;window.__rasterQA=[];});
 await p.getByLabel('Zonas prioritarias',{exact:true}).check();
 await p.getByLabel('Ver límite de cálculo (sin resultados exteriores)',{exact:true}).check();
 await p.getByText('Sin celdas prioritarias ≥ 10 cm en el área.',{exact:true}).waitFor();
 await p.waitForFunction(()=>window.__rasterQA.length>0);
 const raster=await p.evaluate(()=>window.__rasterQA);assert(raster.every(n=>n===0),'Priority raster contains pixels in dry ROI: '+JSON.stringify(raster));
 const mask=Buffer.from(actual.roi.mask_u8,'base64'),peak=new Uint16Array(mask.length);
 for(const frame of actual.frames){const b=Buffer.from(frame,'base64');for(let i=0;i<mask.length;i++)peak[i]=Math.max(peak[i],b.readUInt16LE(i*2));}
 const counts={inside:0,outside:0};for(let i=0;i<mask.length;i++)if(peak[i]>=100)counts[mask[i]?'inside':'outside']++;
 assert.deepEqual(counts,{inside:0,outside:79});
 await p.screenshot({path:'dist/qa-roi-fixed.jpg',type:'jpeg',quality:80});
 const evidence={status:'passed',boundaryCalls,coordinate:submitted,roi_cells:actual.roi.cells,peak_mm:7,final_mm:3,priority:counts,transparent_rasters:raster,design:actual.comparison.design,alternatives:actual.comparison.alternatives.map(a=>a.id),pageErrors:errors};
 await p.reload({waitUntil:'domcontentloaded'});await p.getByRole('button',{name:'Sector local',exact:true}).click();await p.getByText('Herramientas avanzadas · búsqueda externa y coordenadas',{exact:true}).click();await p.getByLabel('Tamaño del área',{exact:true}).selectOption('1500');await p.getByLabel('Latitud',{exact:true}).fill('-5.1971');await p.getByLabel('Longitud',{exact:true}).fill('-80.64791');await p.getByRole('button',{name:'Delimitar área',exact:true}).click();await p.locator('.agent-roi-status').getByText('Manzana registrada · prueba 1',{exact:true}).waitFor();assert.equal(boundaryCalls,0);evidence.reloaded=true;assert.equal(errors.length,0,errors.join(';'));fs.writeFileSync('dist/qa-roi-ui.json',JSON.stringify(evidence,null,2));console.log('PASS actual ROI UI '+JSON.stringify(evidence));
}finally{await browser.close();proxy.close();}
