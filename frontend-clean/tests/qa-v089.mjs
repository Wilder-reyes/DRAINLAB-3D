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
const index=JSON.parse(fs.readFileSync('dist/catalog/piura/index.json','utf8')),summary=JSON.parse(fs.readFileSync('dist/catalog/piura/summary.json','utf8'));
assert.equal(index.length,summary.total);assert.equal(new Set(index.map(e=>e.id)).size,summary.total);
const candidates=index.filter(e=>e.id==='way/397151583');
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
 await p.addInitScript(()=>{window.__timings=[];window.__longTasks=[];if(PerformanceObserver.supportedEntryTypes.includes('event'))new PerformanceObserver(list=>{for(const e of list.getEntries())if(e.interactionId)window.__timings.push({id:e.interactionId,duration:e.duration,processing:e.processingEnd-e.processingStart});}).observe({type:'event',buffered:true,durationThreshold:16});if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(list=>window.__longTasks.push(...list.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:true});});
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
 const decoded=actual.frames.map(f=>Buffer.from(f,'base64'));
 for(let t=0;t<decoded.length;t++){let max=0,wet=0,critical=0,volume=0;for(let i=0;i<n;i++)if(mask[i]){const v=decoded[t].readUInt16LE(i*2);max=Math.max(max,v);wet+=v>=50;critical+=v>=300;volume+=v*actual.cell_m**2/1000;}const m=actual.roi.metrics[t];assert(Math.abs(max/1000-m.maximum_m)<.000001);assert(Math.abs(wet*actual.cell_m**2/1e6-m.wet_km2)<1e-9);assert(Math.abs(critical*actual.cell_m**2/1e6-m.critical_km2)<1e-9);assert(Math.abs(volume-m.volume_m3)<1e-6);}
 const design=actual.comparison.design;if(design){const [r,c]=design.critical_cell;assert.equal(mask[r*actual.shape[1]+c],1);}
 assert(await p.getByLabel('Parámetros ejecutados').innerText().then(x=>x.includes(picked.id)));
 await p.getByText(/Copia Overture local · 3.231 huellas/).waitFor({timeout:60000});
 const meshBefore=await p.locator('.agent-map-legend p').innerText({timeout:10000}).catch(()=>null);
 console.log('MESH_BEFORE '+JSON.stringify({meshBefore,terrain:!!actual.terrain_mesh,shape:actual.shape}));
 await p.waitForFunction(()=>{const el=document.querySelector('.agent-map-frame');if(!el)return false;let f=el[Object.keys(el).find(k=>k.startsWith('__reactFiber'))];for(;f;f=f.return){for(let h=f.memoizedState,i=0;h&&i<180;h=h.next,i++){const r=h.memoizedState?.current;if(r&&typeof r.getMap==='function'){window.__qaMap=r.getMap();return !!window.__qaMap.getLayer('urban-buildings-3d');}}}return false;},{},{timeout:60000});
 await p.waitForFunction(()=>!!window.__qaMap.getLayer('agent-water-3d'),{},{timeout:45000}).catch(()=>{});
 const water=await p.evaluate(()=>({layer:!!window.__qaMap.getLayer('agent-water-3d'),raster:!!window.__qaMap.getLayer('agent-flood-layer'),legend:document.querySelector('.agent-map-legend p')?.textContent,styleLoaded:window.__qaMap.isStyleLoaded(),zoom:window.__qaMap.getZoom(),pitch:window.__qaMap.getPitch()}));
 console.log('WATER_3D '+JSON.stringify(water));
 await p.screenshot({path:'dist/qa-water-3d.jpg',type:'jpeg',quality:82});
 const controls=[['button','Ocultar capas'],['button','Mostrar capas'],['label','Edificaciones'],['label','Edificaciones'],['label','Agua acumulada'],['label','Agua acumulada'],['button','Híbrido'],['button','Mapa'],['button','2D'],['button','Relieve 3D']];
 await p.evaluate(()=>{window.__timings=[];window.__longTasks=[];});const actions=[];
 for(const [type,name] of controls){const start=Date.now();try{const b=type==='label'?p.getByLabel(name,{exact:true}).first():p.getByRole('button',{name,exact:true}).first();await b.click({timeout:20000});await p.waitForTimeout(700);actions.push({name,ok:true,driverWallMs:Date.now()-start});}catch(e){actions.push({name,ok:false,driverWallMs:Date.now()-start,error:String(e).slice(0,300)});}const sample=await p.evaluate(()=>window.__timings);console.log('INP_STEP '+JSON.stringify({action:actions.at(-1),maxMs:sample.length?Math.max(...sample.map(x=>x.duration)):null}));}
 await p.waitForTimeout(900);
 const raw=await p.evaluate(()=>({events:window.__timings,longTasks:window.__longTasks,ua:navigator.userAgent,meshAfter:document.querySelector('.agent-map-legend p')?.textContent}));const byId=new Map();for(const e of raw.events)byId.set(e.id,Math.max(byId.get(e.id)??0,e.duration));const values=[...byId.values()].sort((a,b)=>b-a);const inp={status:actions.some(a=>!a.ok)?'interaction_failure':!values.length?'unmeasured':values[0]<=200?'lab_target_met':'lab_target_not_met',actions,observedInteractions:values.length,maxInteractionMs:values[0]??null,durationsMs:values,longTasks:raw.longTasks,ua:raw.ua,meshAfter:raw.meshAfter,water,errors};fs.writeFileSync('dist/qa-v089.json',JSON.stringify(inp,null,2));console.log('QA_V089 '+JSON.stringify(inp));
 // Preserve the measurement report even when the visual/performance gate fails; status is explicit.
 await p.screenshot({path:'dist/qa-catalog-result.jpg',type:'jpeg',quality:82});
 const pdf=await fetch(origin+'/api/v13/jobs/'+resultJob+'/pdf',{signal:AbortSignal.timeout(45000)});assert(pdf.ok);const pdfBytes=Buffer.from(await pdf.arrayBuffer());assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');fs.writeFileSync('dist/qa-catalog-result.pdf',pdfBytes);
 const hydraulic={shape:actual.shape,cell_m:actual.cell_m,roi_cells:actual.roi.cells,metrics:actual.roi.metrics,source:actual.weather?.provider,design_scope:actual.comparison.design_scope,mass_relative_error:actual.mass_relative_error,pdf_bytes:pdfBytes.length};
 console.log('PASS CATALOG HYDRAULIC '+JSON.stringify(hydraulic));
 const evidence={status:'passed',summary,selected:{id:picked.id,name:picked.name,district:picked.district,width:picked.width,cell_m:sel.cell_m,geometry:g},boundaryCalls,hydraulic,pageErrors:errors};
 assert.equal(errors.length,0,errors.join(';'));fs.writeFileSync('dist/qa-catalog-selection.json',JSON.stringify(evidence,null,2));console.log('PASS CATALOG SELECTION '+JSON.stringify({...evidence,selected:{...evidence.selected,geometry:undefined}}));
}finally{await browser.close();proxy.close();}
