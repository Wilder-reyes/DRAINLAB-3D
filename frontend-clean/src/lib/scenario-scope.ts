import type {Field,Metrics} from './agent-client';
import {mercator} from './map-inspection.ts';
import {ringContains} from './geographic-selection.ts';
export type MaskResult={mask:Uint8Array|null;count:number;status:'full'|'exact'|'derived_match'|'derived_mismatch'};
export function scopeMask(field:Field):MaskResult{
  const [rows,cols]=field.shape,n=rows*cols,roi=field.roi;
  if(!roi)return {mask:null,count:n,status:'full'};
  if(roi.mask_u8!==undefined){
    const s=atob(roi.mask_u8);
    if(roi.mask_encoding!=='uint8_row_major'||s.length!==n)throw Error('Máscara del perímetro incompatible');
    const m=Uint8Array.from(s,c=>c.charCodeAt(0));const count=m.reduce((a,b)=>a+b,0);
    if(m.some(v=>v!==0&&v!==1)||count!==roi.cells)throw Error('Máscara del perímetro no coincide con la evidencia');
    return {mask:m,count,status:'exact'};
  }
  // Compatibility with completed v0.73 jobs only; actual backend metrics remain authoritative.
  const polys=(roi.geometry.type==='Polygon'?[roi.geometry.coordinates]:roi.geometry.coordinates).map(p=>p.map(r=>r.map(v=>mercator(v[0],v[1]))));
  const corners=field.corners.map(p=>mercator(p[0],p[1])),mesh=field.terrain_mesh;
  let xy:DataView|null=null;
  if(mesh){const raw=atob(mesh.xy_local_f32);if(raw.length===(rows+1)*(cols+1)*8)xy=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer);}
  const mask=new Uint8Array(n);let count=0;
  for(let i=0;i<n;i++){
    const r=Math.floor(i/cols),c=i%cols;let x=0,y=0;
    if(xy&&mesh){const k=r*(cols+1)+c;for(const a of [k,k+1,k+cols+1,k+cols+2]){x+=xy.getFloat32(a*8,true)/4;y+=xy.getFloat32(a*8+4,true)/4;}x+=mesh.origin[0];y+=mesh.origin[1];}
    else{const u=(c+.5)/cols,v=(r+.5)/rows,w=[(1-u)*(1-v),u*(1-v),u*v,(1-u)*v];for(let j=0;j<4;j++){x+=corners[j][0]*w[j];y+=corners[j][1]*w[j];}}
    if(polys.some(p=>ringContains(p[0],x,y)&&!p.slice(1).some(h=>ringContains(h,x,y)))){mask[i]=1;count++;}
  }
  return {mask,count,status:count===roi.cells?'derived_match':'derived_mismatch'};
}
export function maskDepth(depth:Float32Array,mask:Uint8Array|null){
  if(!mask)return depth;
  if(mask.length!==depth.length)throw Error('Dimensiones de máscara incompatibles');
  const a=depth.slice();for(let i=0;i<a.length;i++)if(!mask[i])a[i]=0;return a;
}
export function scopedMetrics(field:Field,option='base'):Metrics[]{
  if(option==='base')return field.roi?.metrics??field.metrics;
  const a=field.comparison?.alternatives.find(x=>x.id===option);
  if(!a)throw Error('Alternativa no disponible');
  if(field.roi){const m=field.roi.alternatives[option];if(!m)throw Error('Alternativa sin métricas del perímetro');return m;}
  return a.metrics;
}
export function finalSummary(field:Field,option='base'){
  const series=scopedMetrics(field,option);
  return {series,final:series.at(-1)!,peakDepth:Math.max(...series.map(x=>x.maximum_m)),peakCritical:Math.max(...series.map(x=>x.critical_km2)),area:field.roi?.raster_area_km2??field.area_km2??null};
}
export function decision(field:Field){
  const b=finalSummary(field);
  if(b.peakDepth<.3)return 'No se detectaron profundidades de 30 cm o más en el área evaluada. Esto no descarta inundaciones reales ni acumulaciones inferiores al umbral.';
  const alternatives=(field.comparison?.alternatives??[]).map(a=>({a,summary:finalSummary(field,a.id)}));
  const best=alternatives.sort((a,b)=>a.summary.peakCritical-b.summary.peakCritical||a.summary.peakDepth-b.summary.peakDepth)[0];
  if(best&&best.summary.peakCritical<b.peakCritical)return 'Priorizar el estudio de '+best.a.title.toLowerCase()+': reduce la extensión crítica máxima del área evaluada bajo los supuestos ensayados. Requiere evaluación de factibilidad.';
  return 'Inspeccionar los puntos de acumulación y revisar capacidad de evacuación. No se demuestra una reducción de la extensión crítica máxima con las alternativas disponibles.';
}
