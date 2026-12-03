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

const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(50000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 const sizes=[];
 for(const viewport of [{width:1440,height:900},{width:1024,height:768},{width:390,height:844}]){
  await p.setViewportSize(viewport);await p.goto(url,{waitUntil:'domcontentloaded'});await p.locator('.agent-map-stage').waitFor({state:'visible'});
  const info=await p.evaluate(()=>({viewport:innerWidth,page:document.documentElement.scrollWidth,map:document.querySelector('.agent-map-stage').getBoundingClientRect().height}));
  assert(info.page<=info.viewport+2,'Horizontal overflow '+JSON.stringify(info));assert(info.map>=280,'Map too small '+JSON.stringify(info));sizes.push(info);
  await p.getByRole('button',{name:'Ver meteorología',exact:true}).click();await p.getByRole('button',{name:'Ocultar datos',exact:true}).click();
 }
 await p.setViewportSize({width:1440,height:900});
 console.log('PASS responsive '+JSON.stringify(sizes));
 const source=fs.readFileSync('src/components/views/VistaAgente.tsx','utf8');
 assert(!source.includes('agent-compute-envelope'));assert(!source.includes('showContext?null'));assert(source.includes('const visibleMask=selectedMask?.mask??null'));assert(!source.includes('Usar dominio completo'));
 assert(source.includes('agent-geographic-stroke'));assert(source.includes('agent-coordinate-anchor'));
 const lon=-80.64123,lat=-5.17858;
 const r=await fetch(origin+'/api/v11/selection?lon='+lon+'&lat='+lat+'&width_m=3000',{signal:AbortSignal.timeout(35000)});assert(r.ok);const sel=await r.json();assert(sel.district?.code);
 const dr=await fetch(origin+'/api/v11/selection/admin?ubigeo='+sel.district.code,{signal:AbortSignal.timeout(35000)});assert(dr.ok);const district=await dr.json();
 const rings=district.geometry.type==='Polygon'?district.geometry.coordinates:district.geometry.coordinates.flat();
 assert(rings[0].length>5,'District must be actual mapped geography, not box');
 console.log('LIVE_DISTRICT '+JSON.stringify({code:sel.district.code,name:district.name,vertices:rings.reduce((a,r)=>a+r.length,0),source:district.source}));
 await p.goto(url,{waitUntil:'domcontentloaded'});await p.locator('.agent-map-stage').waitFor({state:'visible'});
 if(!await p.getByLabel('Latitud',{exact:true}).isVisible()) await p.getByText('Coordenadas (opcional)',{exact:true}).click();
 await p.getByLabel('Latitud',{exact:true}).fill('-5,17858');
 await p.getByLabel('Longitud',{exact:true}).fill('-80,64123');
 await p.getByRole('button',{name:'Delimitar área',exact:true}).click();
 const status=p.locator('.agent-roi-status');await status.waitFor();
 await p.waitForFunction(()=>{const b=document.querySelector('.agent-roi-status b');return b&&!b.textContent.includes('Buscando límite')&&document.querySelector('.agent-roi-status').textContent.includes('Violeta: perímetro seleccionado')||document.querySelector('.agent-roi-status')?.textContent.includes('El contorno violeta corresponde al distrito real');},{},{timeout:65000});
 const summary=await status.innerText();console.log('COORDINATE_UI '+summary.replace(/\s+/g,' ').slice(0,500));
 const fallback=await p.getByRole('button',{name:'Ver límite distrital',exact:true}).count();
 if(fallback){await p.getByRole('button',{name:'Ver límite distrital',exact:true}).click();}
 await p.waitForTimeout(3000);
 const stage=p.locator('.agent-map-stage');
 const img=await stage.screenshot({type:'png'});
 const pixels=await p.evaluate(async data=>{const i=new Image();i.src='data:image/png;base64,'+data;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);const b=ctx.getImageData(0,0,c.width,c.height).data;let n=0;for(let k=0;k<b.length;k+=4)if(b[k]>95&&b[k]<190&&b[k+1]<95&&b[k+2]>160&&b[k+2]>b[k]+35)n++;return {violet_pixels:n,width:i.width,height:i.height};},img.toString('base64'));
 assert(pixels.violet_pixels>80,'No visible geographic outline '+JSON.stringify(pixels));assert.equal(errors.length,0,errors.join(';'));
 fs.writeFileSync('dist/qa-coordinate-map.png',img);
 await p.screenshot({path:'dist/qa-coordinate-ui.jpg',type:'jpeg',quality:82});
 if(fallback){await p.getByRole('button',{name:/Evaluar distrito ·/}).click();await p.waitForFunction(()=>!document.querySelector('.agent-roi-status'),{},{timeout:35000});}
 const evidence={status:'passed',responsive:sizes,input:{lat,lon},district:{code:sel.district.code,name:district.name,vertices:rings.reduce((a,r)=>a+r.length,0)},local_boundary_available:!fallback,summary,pixels,pageErrors:errors};
 fs.writeFileSync('dist/qa-coordinate.json',JSON.stringify(evidence,null,2));console.log('PASS COORDINATE_GATE '+JSON.stringify(evidence));
}finally{await browser.close();proxy.close();}


// The actual reported case; exact submitted polygon, no synthetic weather or terrain.
const polygon={type:'Polygon',coordinates:[[[-80.6479537,-5.1974845],[-80.6482365,-5.1973573],[-80.6486326,-5.1971986],[-80.6483788,-5.1963892],[-80.6480759,-5.1964898],[-80.647557,-5.1966641],[-80.6476444,-5.1968637],[-80.6479537,-5.1974845]]]};
const body={scope:'auto',mode:'history',hours:6,lon:-80.64791,lat:-5.19710,width_m:1500,design:true,day:'2023-04-03',roi_geometry:polygon,roi_design:true};
const api=async(path,body)=>{const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(45000)});if(!r.ok)throw Error(path+' '+r.status+' '+(await r.text()).slice(0,300));return r.json()};
const job=await api('/api/v10/jobs',body);let state;
for(let i=0;i<100;i++){state=await api('/api/v10/jobs/'+job.job_id);if(state.state==='done')break;if(state.state==='error')throw Error(JSON.stringify(state));await new Promise(r=>setTimeout(r,1200));}
assert.equal(state.state,'done');const result=await api('/api/v10/jobs/'+job.job_id+'/result');const roi=result.roi;
assert.equal(roi.cells,9);assert.equal(Math.max(...roi.metrics.map(m=>m.maximum_m)),.007);assert.equal(roi.metrics.at(-1).maximum_m,.003);assert.equal(result.comparison.design_scope,'selected_polygon');assert.equal(result.comparison.design,null);assert.deepEqual(result.comparison.alternatives.map(a=>a.id),['runoff']);
const mask=Buffer.from(roi.mask_u8,'base64'),peak=new Uint16Array(mask.length);
for(const frame of result.frames){const b=Buffer.from(frame,'base64');for(let i=0;i<mask.length;i++)peak[i]=Math.max(peak[i],b.readUInt16LE(i*2));}
const counts={inside:0,outside:0};for(let i=0;i<mask.length;i++)if(peak[i]>=100)counts[mask[i]?'inside':'outside']++;
assert.equal(counts.inside,0);assert.equal(counts.outside,79);
const pdf=await fetch(origin+'/api/v13/jobs/'+job.job_id+'/pdf',{signal:AbortSignal.timeout(45000)});assert(pdf.ok);const pdfBytes=Buffer.from(await pdf.arrayBuffer());assert.equal(pdfBytes.subarray(0,5).toString(),'%PDF-');fs.writeFileSync('dist/qa-roi-regression.pdf',pdfBytes);
const evidence={status:'passed',input:body,roi_cells:roi.cells,peak_mm:7,final_mm:3,priority:counts,design:result.comparison.design,alternatives:result.comparison.alternatives.map(a=>a.id),source:result.weather.provider,pdf_bytes:pdfBytes.length};
fs.writeFileSync('dist/qa-roi-regression.json',JSON.stringify(evidence,null,2));console.log('PASS LIVE v0.81 '+JSON.stringify(evidence));
