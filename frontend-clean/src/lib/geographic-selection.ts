import type {Point,RoiGeometry} from './agent-client';
export type XY=[number,number];
export type RoadFeature={geometry:GeoJSON.Geometry;properties?:Record<string,unknown>|null};
export function parseCoordinates(latText:string,lonText:string):Point|null{
  const parse=(s:string)=>/^[+-]?\d+(?:[.,]\d+)?$/.test(s.trim())?Number(s.trim().replace(',','.')):NaN;
  const lat=parse(latText),lon=parse(lonText);
  return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-6.45&&lat<=-4&&lon>=-81.4&&lon<=-79.15?{lat,lon}:null;
}
export function ringContains(ring:number[][],x:number,y:number){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j];
    if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }
  return inside;
}
export function polygonContains(g:RoiGeometry,p:XY){
  const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
  return polys.some(r=>ringContains(r[0],...p)&&!r.slice(1).some(h=>ringContains(h,...p)));
}
export function rings(g:RoiGeometry){return g.type==='Polygon'?g.coordinates:g.coordinates.flat();}
export function geometryBounds(g:RoiGeometry):[XY,XY]{
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
  for(const ring of rings(g))for(const p of ring){west=Math.min(west,p[0]);east=Math.max(east,p[0]);south=Math.min(south,p[1]);north=Math.max(north,p[1]);}
  return [[west,south],[east,north]];
}
function signedArea(points:XY[]){
  if(points.length<3)return 0;
  const x=points[0][0],y=points[0][1];
  let a=0;
  for(let i=0;i<points.length;i++){
    const p=points[i],q=points[(i+1)%points.length];
    a+=(p[0]-x)*(q[1]-y)-(q[0]-x)*(p[1]-y);
  }
  return a/2;
}
export function approximateAreaM2(points:XY[]){
  return Math.abs(signedArea(points))*111195**2*Math.cos(points[0][1]*Math.PI/180);
}
function segmentsIntersect(a:XY,b:XY,c:XY,d:XY){
  const cross=(p:XY,q:XY,r:XY)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
  const eps=1e-13;
  const on=(p:XY,q:XY,r:XY)=>Math.abs(cross(p,q,r))<=eps&&r[0]>=Math.min(p[0],q[0])-eps&&r[0]<=Math.max(p[0],q[0])+eps&&r[1]>=Math.min(p[1],q[1])-eps&&r[1]<=Math.max(p[1],q[1])+eps;
  const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
  return (x*y<0&&z*w<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
export function validateDrawnPolygon(vertices:XY[],domain:number[][],cellM:number):string|null{
  if(vertices.length<3)return 'Marca por lo menos tres vértices.';
  if(vertices.length>4000||vertices.some(p=>p.length!==2||!p.every(Number.isFinite)))return 'Geometría inválida.';
  if(new Set(vertices.map(p=>p.join(','))).size!==vertices.length)return 'No repitas vértices; el perímetro se cierra automáticamente.';
  if(vertices.some(([x,y])=>!ringContains(domain,x,y)))return 'El perímetro supera el margen interno de cálculo. Amplía el margen o dibuja una zona menor.';
  for(let i=0;i<vertices.length;i++)for(let j=i+1;j<vertices.length;j++){
    if(j===i+1||(i===0&&j===vertices.length-1))continue;
    if(segmentsIntersect(vertices[i],vertices[(i+1)%vertices.length],vertices[j],vertices[(j+1)%vertices.length]))return 'El perímetro cruza sus propios lados. Deshaz o modifica los vértices.';
  }
  if(approximateAreaM2(vertices)<cellM*cellM)return 'El área es menor que una celda del cálculo. Amplía el perímetro.';
  return null;
}
/**
 * Derive a closed face solely from loaded OSM road centerlines.
 * Nodes are snapped to 1e-6 degrees for tile seam consistency.
 * No synthetic edges, convex hulls, rectangular buffers or fabricated boundaries.
 * Fail closed if topology is incomplete or the clicked point is ambiguous.
 */
export function roadBlock(features:RoadFeature[],point:Point,domain:number[][],cellM:number):RoiGeometry|null{
  const coords=new Map<string,XY>(),adj=new Map<string,Set<string>>();
  const allowed=new Set(['motorway','trunk','primary','secondary','tertiary','minor','unclassified','residential','living_street']);
  const xs=domain.map(p=>p[0]),ys=domain.map(p=>p[1]);
  const bounds=[Math.min(...xs)-.003,Math.min(...ys)-.003,Math.max(...xs)+.003,Math.max(...ys)+.003];
  const key=(p:number[])=>[Math.round(p[0]*1e6),Math.round(p[1]*1e6)].join(',');
  function add(a:number[],b:number[]){
    if(!a.slice(0,2).every(Number.isFinite)||!b.slice(0,2).every(Number.isFinite))return;
    if([a,b].every(p=>p[0]<bounds[0])||[a,b].every(p=>p[0]>bounds[2])||[a,b].every(p=>p[1]<bounds[1])||[a,b].every(p=>p[1]>bounds[3]))return;
    const u=key(a),v=key(b);if(u===v)return;
    for(const [k,p] of [[u,a],[v,b]] as [string,number[]][])if(!coords.has(k)){coords.set(k,[Math.round(p[0]*1e6)/1e6,Math.round(p[1]*1e6)/1e6]);adj.set(k,new Set());}
    adj.get(u)!.add(v);adj.get(v)!.add(u);
  }
  for(const f of features){
    const t=f.properties??{};
    if(!allowed.has(String(t.class??''))||['bridge','tunnel','ford'].includes(String(t.brunnel??''))||Number(t.layer??0)!==0||Number(t.ramp??0)!==0)continue;
    const g=f.geometry,lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
    for(const line of lines)for(let i=1;i<line.length;i++){add(line[i-1],line[i]);if(coords.size>14000)return null;}
  }
  // Remove dangling roads before walking planar faces.
  const queue=[...adj].filter(([,v])=>v.size<2).map(([k])=>k);
  for(let i=0;i<queue.length;i++){
    const k=queue[i],a=adj.get(k);if(!a||a.size>=2)continue;
    for(const n of a){const s=adj.get(n);s?.delete(k);if(s&&s.size<2)queue.push(n);}
    adj.delete(k);
  }
  const sorted=new Map<string,string[]>();
  for(const [k,neighbors] of adj){
    const p=coords.get(k)!;
    sorted.set(k,[...neighbors].sort((a,b)=>{const x=coords.get(a)!,y=coords.get(b)!;return Math.atan2(x[1]-p[1],x[0]-p[0])-Math.atan2(y[1]-p[1],y[0]-p[0]);}));
  }
  const used=new Set<string>();let best:XY[]|null=null,bestArea=Infinity;
  for(const [a,neighbors] of sorted)for(const b of neighbors){
    if(used.has(a+'>'+b))continue;
    let u=a,v=b,closed=false;const face:string[]=[];
    for(let step=0;step<=4000;step++){
      const e=u+'>'+v;if(used.has(e)){closed=u===a&&v===b;break;}
      used.add(e);face.push(u);
      const n=sorted.get(v);if(!n||n.length<2)break;
      const j=n.indexOf(u);if(j<0)break;
      const w=n[(j+n.length-1)%n.length];u=v;v=w;
      if(u===a&&v===b){closed=true;break;}
    }
    if(!closed||face.length<3||new Set(face).size!==face.length)continue;
    const ring=face.map(k=>coords.get(k)!);
    if(signedArea(ring)<=0||!ringContains(ring,point.lon,point.lat))continue;
    const area=approximateAreaM2(ring);
    if(area>1000000||area>=bestArea||validateDrawnPolygon(ring,domain,cellM))continue;
    best=ring;bestArea=area;
  }
  return best?{type:'Polygon',coordinates:[[...best,best[0]]]}:null;
}
