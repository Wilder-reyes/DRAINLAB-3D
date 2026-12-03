import type {Admin,AdminFeature,Point} from './agent-client';
import {polygonContains} from './geographic-selection.ts';
export function territorialOptions(groups:Admin[],code:string){
 const all=groups.flatMap(a=>a.features);
 const provinces=all.filter(f=>/^20\d{2}$/.test(f.properties.code)).sort((a,b)=>a.properties.name.localeCompare(b.properties.name,'es'));
 const province=code.length>=4?code.slice(0,4):'';
 const districts=all.filter(f=>province&&f.properties.code.length===6&&f.properties.code.startsWith(province)).sort((a,b)=>a.properties.name.localeCompare(b.properties.name,'es'));
 return {provinces,province,districts,district:code.length===6?code:''};
}
export function territoryAt(groups:Admin[],code:string,p:Point):AdminFeature|null{
 const {provinces,districts,province}=territorialOptions(groups,code);
 const within=(fs:AdminFeature[])=>fs.filter(f=>polygonContains(f.geometry,[p.lon,p.lat]));
 const hits=province?within(districts):within(provinces);
 // On overlapping or ambiguous reference borders, do not auto-select.
 return hits.length===1?hits[0]:null;
}
