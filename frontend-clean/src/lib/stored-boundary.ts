import type {Point,RoiGeometry} from './agent-client';
import {ringContains,rings} from './geographic-selection.ts';
export type StoredBoundary={point:Point;geometry:RoiGeometry;name:string;source:string;method:string;date:string};
const KEY='drainlab-boundaries-v1';
const reference:StoredBoundary={point:{lat:-5.1971,lon:-80.64791},geometry:{type:'Polygon',coordinates:[[[-80.6479537,-5.1974845],[-80.6482365,-5.1973573],[-80.6486326,-5.1971986],[-80.6483788,-5.1963892],[-80.6480759,-5.1964898],[-80.647557,-5.1966641],[-80.6476444,-5.1968637],[-80.6479537,-5.1974845]]]},name:'Manzana registrada · prueba 1',source:'Geometría de la ejecución histórica del 03/04/2023, derivada de vías OSM/Overpass y reproducida en QA v0.81; no es consulta cartográfica actual ni límite catastral.',method:'archived_regression_geometry',date:'2026-12-03'};
function key(p:Point){return p.lat.toFixed(5)+','+p.lon.toFixed(5);}
export function fitsBoundary(g:RoiGeometry,domain:number[][]){
 try{
  if(!g||!['Polygon','MultiPolygon'].includes(g.type))return false;
  const rr=rings(g);let count=0;
  return rr.length>0&&rr.every(r=>Array.isArray(r)&&r.length>=4&&r[0][0]===r.at(-1)![0]&&r[0][1]===r.at(-1)![1]&&(count+=r.length)<=4000&&r.every(p=>p.length===2&&p.every(Number.isFinite)&&ringContains(domain,p[0],p[1])));
 }catch{return false;}
}
function read():StoredBoundary[]{try{const v=JSON.parse(localStorage.getItem(KEY)??'[]');return Array.isArray(v)?v.slice(0,20):[];}catch{return [];}}
export function recordedBoundary(p:Point,domain:number[][]):StoredBoundary|null{
 const candidates=[...read(),reference];return candidates.find(x=>{try{return key(x.point)===key(p)&&typeof x.name==='string'&&typeof x.source==='string'&&fitsBoundary(x.geometry,domain)}catch{return false}})??null;
}
export function saveBoundary(b:StoredBoundary,domain:number[][]){
 if(!fitsBoundary(b.geometry,domain))return;
 try{localStorage.setItem(KEY,JSON.stringify([b,...read().filter(x=>{try{return key(x.point)!==key(b.point)}catch{return false}})].slice(0,20)));}catch{/* private browsing or quota: do not block calculation */}
}
