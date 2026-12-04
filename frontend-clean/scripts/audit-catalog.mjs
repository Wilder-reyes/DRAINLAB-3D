import fs from 'node:fs';
import path from 'node:path';
import clipping from 'polygon-clipping';
const root=path.resolve('public/catalog/piura'),file=path.join(root,'index.json');
const entries=JSON.parse(fs.readFileSync(file,'utf8')),groups=new Map(),cache=new Map(),audit=[];
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
const areaRing=r=>{const [x,y]=r[0];let a=0;for(let i=0;i+1<r.length;i++)a+=(r[i][0]-x)*(r[i+1][1]-y)-(r[i+1][0]-x)*(r[i][1]-y);return Math.abs(a/2);};
const area=m=>m.reduce((n,p)=>n+areaRing(p[0])-p.slice(1).reduce((z,r)=>z+areaRing(r),0),0);
function geometry(e){if(!cache.has(e.file)){const data=JSON.parse(fs.readFileSync(path.join(root,e.file),'utf8'));cache.set(e.file,new Map(data.features.map(f=>[String(f.id),f.geometry])));}const g=cache.get(e.file).get(e.id);if(!g)throw Error('Geometría ausente '+e.id);return g.type==='Polygon'?[g.coordinates]:g.coordinates;}
for(const e of entries){if(!e.named||!e.district)continue;const key=e.district+'|'+norm(e.name);const group=groups.get(key)??[];group.push(e);groups.set(key,group);}
let compared=0,failed=0;
for(const group of groups.values()){
 if(group.length<2)continue;
 group.sort((a,b)=>Number(!!a.reason)-Number(!!b.reason)||Number(b.id==='way/1424186118')-Number(a.id==='way/1424186118')||a.id.localeCompare(b.id,'en',{numeric:true}));
 for(let i=0;i<group.length;i++){
  const a=group[i];if(a.duplicate_of)continue;
  for(let j=i+1;j<group.length;j++){
   const b=group[j];if(b.duplicate_of)continue;
   try{const ga=geometry(a),gb=geometry(b),aa=area(ga),ab=area(gb);compared++;
    if(!aa||!ab||Math.min(aa,ab)/Math.max(aa,ab)<.95)continue;
    const inter=area(clipping.intersection(ga,gb)),iou=inter/(aa+ab-inter);
    if(iou>=.95){b.duplicate_of=a.id;audit.push({name:a.name,district:a.district,representative:a.id,alias:b.id,iou});}
   }catch(e){failed++;audit.push({a:a.id,b:b.id,error:String(e)});}
  }
 }
}
fs.writeFileSync(file,JSON.stringify(entries));
const report={threshold:.95,scope:'same normalized name and district, frozen catalog',compared,aliases:entries.filter(e=>e.duplicate_of).length,failed,audit};
fs.writeFileSync(path.join(root,'duplicate-audit.json'),JSON.stringify(report,null,2));
console.log('PASS CATALOG DUPLICATE AUDIT '+JSON.stringify({compared,aliases:report.aliases,failed}));
if(failed)throw Error('Geometric audit has unresolved comparisons');
