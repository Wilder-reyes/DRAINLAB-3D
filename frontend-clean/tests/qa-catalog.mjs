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



const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(45000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
const index=JSON.parse(fs.readFileSync('dist/catalog/piura/index.json','utf8')),summary=JSON.parse(fs.readFileSync('dist/catalog/piura/summary.json','utf8'));
assert.equal(index.length,summary.total);assert.equal(new Set(index.map(e=>e.id)).size,summary.total);
const candidates=index.filter(e=>e.id==='way/397151583'&&!e.reason);
assert(candidates.length,'No named Piura candidate');
let picked,sel,g;
for(const e of candidates.slice(0,20)){
 const r=await fetch(origin+'/api/v11/selection?lon='+e.anchor[0].toFixed(5)+'&lat='+e.anchor[1].toFixed(5)+'&width_m='+e.width,{signal:AbortSignal.timeout(40000)});
 if(!r.ok)continue;
 const v=await r.json();if(v.cell_m!==30)continue;
 const f=JSON.parse(fs.readFileSync('dist/catalog/piura/'+e.file,'utf8')).features.find(f=>f.id===e.id);
 const points=(f.geometry.type==='Polygon'?f.geometry.coordinates:f.geometry.coordinates.flat()).flat();
 const coords=v.corners;
 function inside(x,y){let b=false;for(let i=0,j=coords.length-1;i<coords.length;j=i++){const a=coords[i],c=coords[j];if((a[1]>y)!==(c[1]>y)&&x<(c[0]-a[0])*(y-a[1])/(c[1]-a[1])+a[0])b=!b;}return b;}
 if(points.every(([x,y])=>inside(x,y))){picked=e;sel=v;g=f.geometry;break;}
}
assert(picked,'No usable new catalog geometry');
let preflight=null; p.on('response',async res=>{if(res.ok()&&res.url().endsWith('/api/v11/selection/catalog'))preflight=await res.json();});let boundaryCalls=0,submitted=null,actual=null,resultJob=null; p.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/v10/jobs'))submitted=req.postDataJSON();});p.on('response',async res=>{const match=res.url().match(/\/api\/v10\/jobs\/([^/]+)\/result$/);if(res.ok()&&match){actual=await res.json();resultJob=match[1];}});await p.route('**/api/v11/selection/boundary?*',r=>{boundaryCalls++;return r.abort();});
await p.route('**/api/v8/admin?*',r=>r.abort());
try{
 await p.goto(url,{waitUntil:'domcontentloaded'});
 await p.getByRole('button',{name:'Sector local',exact:true}).click();
 await p.getByLabel('Buscar en catálogo',{exact:true}).fill(picked.id);
 const item=p.locator('.catalog-result').filter({hasText:picked.id});
 await item.click();
 await p.getByText('Área delimitada',{exact:true}).waitFor();
 assert(await p.getByRole('button',{name:'Analizar zona',exact:true}).isEnabled());assert.equal(boundaryCalls,0);
 assert(await p.locator('.agent-roi-status').innerText().then(x=>x.includes(picked.id)));
 await p.screenshot({path:'dist/qa-catalog-selection.jpg',type:'jpeg',quality:82});
 await p.getByRole('button',{name:'Histórico',exact:true}).click();await p.locator('input[type=date]').fill('2023-04-03');
 await p.getByRole('button',{name:'Analizar zona',exact:true}).click();
 await p.getByLabel('Resultados del perímetro',{exact:true}).waitFor({timeout:180000});
 assert(actual&&submitted&&preflight);assert.equal(preflight.roi_cells,actual.roi.cells);assert.deepEqual(submitted.roi_geometry,g);assert.equal(submitted.roi_design,true);assert.deepEqual(actual.roi.geometry,g);assert.equal(actual.comparison.design_scope,'selected_polygon');assert.equal(boundaryCalls,0);
 const mask=Buffer.from(actual.roi.mask_u8,'base64'),n=actual.shape[0]*actual.shape[1];assert.equal(mask.length,n);assert(mask.every(v=>v===0||v===1));assert.equal(mask.reduce((a,b)=>a+b,0),actual.roi.cells);assert(actual.roi.cells>0&&actual.roi.cells<n);
 const terrain=Buffer.from(actual.terrain_mesh.ground_m_f32,'base64');const sha256=createHash('sha256').update(terrain).digest('hex');assert.equal(sha256,'59b5a4c0028c71380888cdcc0d56e9d0b0c5925e80813b9f4b65e3d29bb35c61');assert.deepEqual(actual.shape,[50,50]);assert.equal(actual.cell_m,30);fs.writeFileSync('dist/geo-terrain.json',JSON.stringify({z:Array.from({length:2500},(_,i)=>terrain.readFloatLE(i*4)),shape:actual.shape,corners:actual.corners,source:actual.source,datum:actual.terrain_mesh.vertical_datum,sha256}));
 const decoded=actual.frames.map(f=>Buffer.from(f,'base64'));
 for(let t=0;t<decoded.length;t++){let max=0,wet=0,critical=0,volume=0;for(let i=0;i<n;i++)if(mask[i]){const v=decoded[t].readUInt16LE(i*2);max=Math.max(max,v);wet+=v>=50;critical+=v>=300;volume+=v*actual.cell_m**2/1000;}const m=actual.roi.metrics[t];assert(Math.abs(max/1000-m.maximum_m)<.000001);assert(Math.abs(wet*actual.cell_m**2/1e6-m.wet_km2)<1e-9);assert(Math.abs(critical*actual.cell_m**2/1e6-m.critical_km2)<1e-9);assert(Math.abs(volume-m.volume_m3)<1e-6);}
 const design=actual.comparison.design;if(design){const [r,c]=design.critical_cell;assert.equal(mask[r*actual.shape[1]+c],1);}
 assert(await p.getByLabel('Parámetros ejecutados').innerText().then(x=>x.includes(picked.id)));await p.screenshot({path:'dist/qa-catalog-result.jpg',type:'jpeg',quality:82});
 const pdf=await fetch(origin+'/api/v13/jobs/'+resultJob+'/pdf',{signal:AbortSignal.timeout(45000)});assert(pdf.ok);const pdfBytes=Buffer.from(await pdf.arrayBuffer());assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');fs.writeFileSync('dist/qa-catalog-result.pdf',pdfBytes);
 await p.getByRole('button',{name:'Presentar simulación 3D',exact:true}).click();
 const dialog=p.getByRole('dialog',{name:'Presentación de resultados 3D'});await dialog.waitFor();
 const canvas=dialog.locator('canvas[data-scene3d=true]');await canvas.waitFor({timeout:60000});
 await dialog.getByRole('button',{name:'Ver final',exact:true}).click();
 await p.waitForFunction(()=>{const c=document.querySelector('canvas[data-scene3d=true]');return Number(c?.getAttribute('data-wet-cells'))>0&&Number(c?.getAttribute('data-render-tick'))>1;},{},{timeout:60000});
 assert.equal(Number(await canvas.getAttribute('data-wet-cells')),Math.round(actual.roi.metrics.at(-1).wet_km2*1e6/(actual.cell_m**2)));
 await dialog.getByRole('slider',{name:'Hora de la animación 3D'}).fill('1');
 const rainRates=actual.rainfall.hourly_mm[0];assert(rainRates.some(v=>v>0),'Test rainfall must be positive');
 await p.waitForFunction(()=>Number(document.querySelector('canvas[data-scene3d=true]')?.getAttribute('data-rain-drops'))>0,{},{timeout:60000});
 const tick=Number(await canvas.getAttribute('data-render-tick'));await p.waitForFunction(n=>Number(document.querySelector('canvas[data-scene3d=true]')?.getAttribute('data-render-tick'))>n+2,tick,{timeout:60000});
 await dialog.getByRole('button',{name:'Ver final',exact:true}).click();
 await p.waitForFunction(()=>{const c=document.querySelector('canvas[data-scene3d=true]');return Number(c?.getAttribute('data-road-segments'))>0&&Number(c?.getAttribute('data-visible-labels'))>0&&c?.getAttribute('data-smooth-terrain')==='true';},{},{timeout:60000});
 const streetNames=await dialog.locator('.flood-map-label.street').allTextContents();assert(streetNames.some(n=>n.length>3));assert(Number(await canvas.getAttribute('data-label-count'))>0);
 const labels=dialog.getByLabel('Nombres de calles y lugares');await labels.uncheck();await p.waitForFunction(()=>Number(document.querySelector('canvas[data-scene3d=true]')?.getAttribute('data-visible-labels'))===0);await labels.check();
 console.log('PASS URBAN LABELS '+JSON.stringify({streets:streetNames.slice(0,20),roads:await canvas.getAttribute('data-road-segments')}));
 await p.screenshot({path:'dist/qa-presentation-v095.jpg',type:'jpeg',quality:85});
 await dialog.getByRole('button',{name:'Condiciones de diseño sintéticas',exact:true}).click();await dialog.getByRole('button',{name:'Simular condiciones de diseño',exact:true}).click();
 const exportButton=dialog.getByRole('button',{name:'Exportar escenario de diseño',exact:true});const progress=dialog.locator('.flood-design-form [role=status]'),designAlert=dialog.locator('.flood-design-form [role=alert]');let lastProgress='';const diagnostics=setInterval(async()=>{try{const s=await progress.textContent({timeout:1000});if(s&&s!==lastProgress){lastProgress=s;console.log('DESIGN PROGRESS '+s);}}catch{}},5000);try{await exportButton.or(designAlert).first().waitFor({timeout:180000});assert.equal(await designAlert.count(),0,await designAlert.allTextContents().then(x=>x.join('; ')));assert(await exportButton.isVisible());}catch(e){console.error('DESIGN DIAGNOSTIC '+JSON.stringify({progress:lastProgress,alert:await designAlert.allTextContents(),errors}));await p.screenshot({path:'dist/qa-design-failure.jpg',type:'jpeg',quality:75}).catch(()=>{});throw e;}finally{clearInterval(diagnostics);}assert(await dialog.getByText('ESCENARIO DE DISEÑO · FORZAMIENTOS SINTÉTICOS',{exact:true}).isVisible());assert(await dialog.getByText('Controles numéricos aprobados',{exact:true}).isVisible());
 const dl=p.waitForEvent('download');await dialog.getByRole('button',{name:'Exportar escenario de diseño',exact:true}).click();await(await dl).saveAs('dist/qa-design-v095.json');const ds=JSON.parse(fs.readFileSync('dist/qa-design-v095.json','utf8'));assert(ds.result.pass&&ds.result.empirical===false);assert.equal(ds.result.provenance.sha256,sha256);assert.equal(ds.result.comparison.tp,543);assert.equal(ds.result.comparison.fp,0);assert.equal(ds.result.comparison.fn,0);
 await dialog.getByRole('button',{name:'Volver al escenario calculado',exact:true}).click();assert(await dialog.getByText('SIMULACIÓN CALCULADA · NO ALERTA OFICIAL',{exact:true}).isVisible());
 console.log('PASS INTEGRATED DESIGN '+JSON.stringify({comparison:ds.result.comparison,mass:ds.result.model.mass}));
 await dialog.getByRole('button',{name:'Volver al análisis (Esc)',exact:true}).click();assert.equal(await dialog.count(),0);
 console.log('PASS FLOOD PRESENTATION '+JSON.stringify({rain:true,water:true,animated:true,roiCells:actual.roi.cells,errors}));
 const hydraulic={shape:actual.shape,cell_m:actual.cell_m,roi_cells:actual.roi.cells,metrics:actual.roi.metrics,source:actual.weather?.provider,design_scope:actual.comparison.design_scope,mass_relative_error:actual.mass_relative_error,pdf_bytes:pdfBytes.length};
 console.log('PASS CATALOG HYDRAULIC '+JSON.stringify(hydraulic));
 const evidence={status:'passed',summary,selected:{id:picked.id,name:picked.name,district:picked.district,width:picked.width,cell_m:sel.cell_m,geometry:g},boundaryCalls,hydraulic,pageErrors:errors};
 assert.equal(errors.length,0,errors.join(';'));fs.writeFileSync('dist/qa-catalog-selection.json',JSON.stringify(evidence,null,2));console.log('PASS CATALOG SELECTION '+JSON.stringify({...evidence,selected:{...evidence.selected,geometry:undefined}}));
}finally{await browser.close();proxy.close();}
