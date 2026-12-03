import fs from 'node:fs';import assert from 'node:assert/strict';
const base='https://drainlab-3d-preview.vercel.app';const out={tests:[],completed:false};
const sleep=t=>new Promise(r=>setTimeout(r,t));
try{
 const req={scope:'auto',mode:'history',hours:6,lon:-80.64123,lat:-5.17858,width_m:1500,design:true,day:'2023-04-03'};
 let start;for(let i=0;i<8;i++){start=await fetch(base+'/api/v10/jobs',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req),signal:AbortSignal.timeout(45000)});if(start.status!==429)break;await sleep(3000);}
 assert.equal(start.status,202);const id=(await start.json()).job_id;let state;
 for(let i=0;i<100;i++){await sleep(1200);const res=await fetch(base+'/api/v10/jobs/'+id,{signal:AbortSignal.timeout(20000)});assert.equal(res.status,200);state=await res.json();if(state.state!=='running')break;}
 assert.equal(state?.state,'done');const rr=await fetch(base+'/api/v10/jobs/'+id+'/result');assert.equal(rr.status,200);const data=await rr.json();assert.deepEqual(data.shape,[50,50]);assert.equal(data.comparison.alternatives.length,3);
 const exp=await fetch(base+'/api/v13/jobs/'+id+'/exposure',{signal:AbortSignal.timeout(45000)});out.inventoryStatus=exp.status;out.inventory=await exp.json();
 if(exp.ok){assert.equal(out.inventory.status,'mapped_inventory');out.tests.push('Live OSM geometry intersection and inventory');}
 const pdf=await fetch(base+'/api/v13/jobs/'+id+'/pdf',{signal:AbortSignal.timeout(30000)});assert.equal(pdf.status,200);const bytes=Buffer.from(await pdf.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-');out.pdfBytes=bytes.length;out.tests.push('Production PDF after inventory attempt');out.completed=true;
}catch(e){out.error=String(e).slice(0,500)}
finally{fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/index.html','<!doctype html><title>QA DRAINLAB 0.66</title><a href="/qa.json">Evidence</a>');fs.writeFileSync('dist/qa.json',JSON.stringify(out,null,2));console.log('INVENTORY_GATE '+JSON.stringify({...out,inventory:out.inventory&&{...out.inventory,named:out.inventory.named?.slice(0,5)}}));}
