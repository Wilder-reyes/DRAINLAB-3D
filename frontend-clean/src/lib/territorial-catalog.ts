import type {Admin,Point,RoiGeometry} from './agent-client';
import {polygonContains} from './geographic-selection.ts';
import {fitsBoundary} from './stored-boundary.ts';
const ROOT='/catalog/piura/';
export type CatalogEntry={id:string;name:string;named:boolean;district:string|null;file:string;anchor:[number,number];width:number|null;reason:string|null;place:string|null;landuse:string|null;snapshot:string|null;duplicate_of?:string};
export type CatalogArea={entry:CatalogEntry;geometry:RoiGeometry;source:string};
export type CatalogSummary={total:number;named:number;local_candidates:number;excluded:number;snapshot:string;manifest_sha256:string;archive_sha256:string};
type Collection=GeoJSON.FeatureCollection<RoiGeometry,{source:string}>;
const cache=new Map<string,Promise<unknown>>();
function resource<T>(file:string):Promise<T>{
 if(!/^(index\.json|summary\.json|admin-[246]\.geojson|osm\/(?:20\d{4}|unassigned)\.geojson)$/.test(file))return Promise.reject(Error('Ruta de catálogo inválida'));
 if(!cache.has(file)){const pending=fetch(ROOT+file,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)}).then(async r=>{if(!r.ok)throw Error('Catálogo HTTP '+r.status);return r.json();});cache.set(file,pending);pending.catch(()=>cache.delete(file));}
 return cache.get(file) as Promise<T>;
}
export function catalogIndex(){return resource<CatalogEntry[]>('index.json').then(x=>{if(!Array.isArray(x)||!x.length)throw Error('Índice de catálogo vacío');return x;});}
export function catalogSummary(){return resource<CatalogSummary>('summary.json');}
export function catalogAdmin(){return Promise.all([resource<Admin>('admin-4.geojson'),resource<Admin>('admin-6.geojson')]).then(x=>{if(x.some(a=>a.type!=='FeatureCollection'||!a.features.length))throw Error('Catálogo administrativo inválido');return x;});}
export function catalogArea(entry:CatalogEntry):Promise<CatalogArea>{
 return resource<Collection>(entry.file).then(c=>{
   const f=c.features.find(x=>String(x.id)===entry.id);
   if(!f||!['Polygon','MultiPolygon'].includes(f.geometry?.type))throw Error('Polígono no encontrado en la copia versionada');
   return {entry,geometry:f.geometry,source:'© OpenStreetMap contributors · Geofabrik '+(entry.snapshot??'fecha no registrada')+' · ODbL 1.0 · '+entry.id};
 });
}
export async function catalogAt(point:Point,district:string,domain:number[][]):Promise<CatalogArea|null>{
 const entries=(await catalogIndex()).filter(x=>x.district===district&&!x.reason);
 if(!entries.length)return null;
 // Read the district once. Choose the smallest containing polygon, never nearest.
 const c=await resource<Collection>(entries[0].file),byId=new Map(entries.map(e=>[e.id,e]));
 const hits=c.features.flatMap(f=>{
  const entry=byId.get(String(f.id));if(!entry||!polygonContains(f.geometry,[point.lon,point.lat])||!fitsBoundary(f.geometry,domain))return [];
  const rings=f.geometry.type==='Polygon'?f.geometry.coordinates:f.geometry.coordinates.flat();
  const pts=rings.flat(),x=pts.map(p=>p[0]),y=pts.map(p=>p[1]);return [{entry,area:(Math.max(...x)-Math.min(...x))*(Math.max(...y)-Math.min(...y))}];
 }).sort((a,b)=>a.area-b.area);
 return hits.length?catalogArea(hits[0].entry):null;
}
export function normalized(s:string){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');}

// Audited near-duplicate from frozen snapshot: 96.57% sampled polygon IoU (400×400), same name/district. Preserve both source IDs; default to one representative.
export const catalogAliases:Record<string,string>={'way/1424186116':'way/1424186118'};
export function groupedCatalog(entries:CatalogEntry[],query=''){
 const exact=/^(way|relation)\/\d+$/.test(query.trim());const groups=new Map<string,CatalogEntry[]>();
 const ids=new Set(entries.map(e=>e.id));
 for(const e of entries){const alias=e.duplicate_of??catalogAliases[e.id];if(!exact&&alias&&ids.has(alias))continue;const key=normalized(e.name);const list=groups.get(key)??[];list.push(e);groups.set(key,list);}
 return [...groups.values()].map(items=>({name:items[0].name,items})).sort((a,b)=>Number(a.items.every(x=>!!x.reason))-Number(b.items.every(x=>!!x.reason))||a.name.localeCompare(b.name,'es'));
}
