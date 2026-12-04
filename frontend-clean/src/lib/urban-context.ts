import type {StyleSpecification,LayerSpecification} from 'maplibre-gl';
import {buildingHeight} from './map-inspection';
type Collection=GeoJSON.FeatureCollection;
type Chunk={path:string;count:number;sha256:string;bytes:number};
type Manifest={release:string;bbox:number[];attribution:string;layers:Record<string,{count:number;chunks:Chunk[]}>};
export type UrbanContext={buildings:Collection;roads:Collection;places:Collection;manifest:Manifest};
const root='/urban-context/piura-chipe/';
export const pilotBounds=[-80.635,-5.185,-80.618,-5.168] as const;
export function pilotCovers(corners:readonly (readonly number[])[]|undefined){return !!corners?.length&&corners.every(p=>p[0]>=pilotBounds[0]&&p[0]<=pilotBounds[2]&&p[1]>=pilotBounds[1]&&p[1]<=pilotBounds[3]);}
async function loadChunk(c:Chunk,signal:AbortSignal):Promise<GeoJSON.Feature[]>{
 const r=await fetch(root+c.path,{signal});if(!r.ok)throw Error('Copia urbana no disponible');
 const b=await r.arrayBuffer();if(b.byteLength!==c.bytes)throw Error('Tamaño urbano incorrecto');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==c.sha256)throw Error('Integridad urbana incorrecta');
 const f=JSON.parse(new TextDecoder().decode(b)) as Collection;if(f.type!=='FeatureCollection'||f.features.length!==c.count)throw Error('Conteo urbano incorrecto');return f.features;
}
export async function loadUrbanContext(signal:AbortSignal):Promise<UrbanContext>{
 const r=await fetch(root+'manifest.json',{signal});if(!r.ok)throw Error('Manifiesto urbano no disponible');const m=await r.json() as Manifest;
 if(m.release!=='2026-11-18.0'||m.bbox.join(',')!==pilotBounds.join(','))throw Error('Versión de copia urbana inesperada');
 async function layer(name:string):Promise<Collection>{const l=m.layers[name],features:GeoJSON.Feature[]=[];for(let i=0;i<l.chunks.length;i+=6){const a=await Promise.all(l.chunks.slice(i,i+6).map(c=>loadChunk(c,signal)));features.push(...a.flat());}if(features.length!==l.count)throw Error('Copia urbana incompleta');return {type:'FeatureCollection',features};}
 const buildings=await layer('building'),roads=await layer('segment'),places=await layer('place');
 for(const f of buildings.features){const p=f.properties??{};const h=buildingHeight({...p,'building:levels':p.num_floors});f.properties={...p,'building:levels':p.num_floors,display_height:h.height,height_quality:p.height>0?'registered':p.num_floors>0?'floors':'default'};}
 return {buildings,roads,places,manifest:m};
}
export function applyUrbanContext(style:StyleSpecification,ctx:UrbanContext,opts:{buildings:boolean;roads:boolean;places:boolean;relief:boolean;mapMode:string;streetNames:boolean}){
 const attr=ctx.manifest.attribution+' · ODbL / CDLA Permissive 2.0';
 style.sources['urban-buildings']={type:'geojson',data:ctx.buildings,attribution:attr};
 style.sources['urban-roads']={type:'geojson',data:ctx.roads,attribution:attr};
 style.sources['urban-places']={type:'geojson',data:ctx.places,attribution:attr};
 for(const l of style.layers){if(['edificios','agent-building-2d','agent-roads','agent-roads-casing','agent-poi'].includes(l.id))l.layout={...l.layout,visibility:'none'} as typeof l.layout;}
 const layer:LayerSpecification[]=[
 {id:'urban-road-case',type:'line',source:'urban-roads',minzoom:12,layout:{visibility:opts.roads?'visible':'none','line-cap':'round','line-join':'round'},paint:{'line-color':'#a9a99d','line-width':['interpolate',['linear'],['zoom'],12,1,17,6,21,18]}},
 {id:'urban-road',type:'line',source:'urban-roads',minzoom:12,layout:{visibility:opts.roads?'visible':'none','line-cap':'round','line-join':'round'},paint:{'line-color':'#f9f7ed','line-width':['interpolate',['linear'],['zoom'],12,.5,17,4,21,14]}},
 {id:'urban-street-labels',type:'symbol',source:'urban-roads',minzoom:14,layout:{visibility:opts.streetNames?'visible':'none','symbol-placement':'line','text-field':['coalesce',['get','name'],''],'text-font':['Noto Sans Regular'],'text-size':12,'symbol-spacing':200},paint:{'text-color':'#253744','text-halo-color':'#fff','text-halo-width':1.6}},
 {id:'urban-buildings-2d',type:'fill',source:'urban-buildings',minzoom:13,layout:{visibility:opts.buildings&&!opts.relief?'visible':'none'},paint:{'fill-color':'#d3cabc','fill-outline-color':'#a39b8d'}},
 {id:'urban-buildings-3d',type:'fill-extrusion',source:'urban-buildings',minzoom:13,layout:{visibility:opts.buildings&&opts.relief?'visible':'none'},paint:{'fill-extrusion-height':['get','display_height'],'fill-extrusion-base':0,'fill-extrusion-color':['match',['get','height_quality'],'registered','#9da9b2','floors','#beb5a4','#e3d8c5'],'fill-extrusion-opacity':.97}},
 {id:'urban-place-points',type:'circle',source:'urban-places',minzoom:15,layout:{visibility:opts.places?'visible':'none'},paint:{'circle-radius':3.5,'circle-color':'#377d75','circle-stroke-color':'#fff','circle-stroke-width':1}},
 {id:'urban-place-labels',type:'symbol',source:'urban-places',minzoom:16,layout:{visibility:opts.places?'visible':'none','text-field':['coalesce',['get','name'],''],'text-font':['Noto Sans Regular'],'text-size':11,'text-offset':[0,.8]},paint:{'text-color':'#22493f','text-halo-color':'#fff','text-halo-width':1.5}}
 ];
 const ix=style.layers.findIndex(l=>l.id==='agent-street-labels');style.layers.splice(ix<0?style.layers.length:ix,0,...layer);return style;
}
