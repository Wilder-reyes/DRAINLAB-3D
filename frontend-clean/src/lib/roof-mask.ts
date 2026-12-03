import {buildingHeight,mercator} from './map-inspection';
type Mesh={xy:Float32Array;origin:[number,number]};
type Feature={geometry:GeoJSON.Geometry;properties?:Record<string,unknown>|null};
export function roofMask(mesh:Mesh,features:Feature[]){
 if(!features.length)return null;
 let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
 for(let i=0;i<mesh.xy.length;i+=2){minX=Math.min(minX,mesh.xy[i]);minY=Math.min(minY,mesh.xy[i+1]);maxX=Math.max(maxX,mesh.xy[i]);maxY=Math.max(maxY,mesh.xy[i+1]);}
 const dx=maxX-minX,dy=maxY-minY;if(!(dx>0&&dy>0))return null;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=1024;const ctx=canvas.getContext('2d');if(!ctx)return null;
 const point=(p:number[])=>{const m=mercator(p[0],p[1]);return [(m[0]-mesh.origin[0]-minX)/dx*canvas.width,(m[1]-mesh.origin[1]-minY)/dy*canvas.height];};
 const items=features.filter(f=>f.geometry.type==='Polygon'||f.geometry.type==='MultiPolygon').map(f=>({f,h:buildingHeight(f.properties??{}).height})).sort((a,b)=>a.h-b.h);
 let count=0;
 for(const {f,h} of items.slice(0,12000)){
  const g=f.geometry;if(g.type!=='Polygon'&&g.type!=='MultiPolygon')continue;
  const polys=g.type==='Polygon'?[g.coordinates]:g.coordinates,n=Math.round(h*100);
  ctx.fillStyle='rgb('+Math.floor(n/256)+','+(n%256)+',0)';
  for(const poly of polys){if(!poly.length)continue;const outer=poly[0].map(point);if(!outer.length||outer.every(p=>p[0]<0)||outer.every(p=>p[0]>1024)||outer.every(p=>p[1]<0)||outer.every(p=>p[1]>1024))continue;ctx.beginPath();for(const ring of poly){ring.forEach((p,i)=>{const q=point(p);if(i===0)ctx.moveTo(q[0],q[1]);else ctx.lineTo(q[0],q[1]);});ctx.closePath();}ctx.fill('evenodd');count++;}
 }
 return count?{canvas,bounds:[minX,minY,dx,dy],count}:null;
}
