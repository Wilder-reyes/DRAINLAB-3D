import type {Field,RoiGeometry} from './agent-client';
import {mercator} from './map-inspection.ts';
export function drawPolygon(ctx:CanvasRenderingContext2D,g:RoiGeometry,project:(p:number[])=>[number,number]){
 const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
 ctx.beginPath();
 for(const poly of polygons)for(const ring of poly){
   if(!ring.length)continue;
   ring.forEach((p,i)=>{const [x,y]=project(p);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);});
   ctx.closePath();
 }
}
export function clippedRaster(canvas:HTMLCanvasElement,field:Pick<Field,'corners'|'roi'>){
 if(!field.roi)return canvas.toDataURL('image/png');
 const c=document.createElement('canvas'),scale=Math.max(1,Math.min(16,Math.floor(1536/Math.max(canvas.width,canvas.height))));
 c.width=canvas.width*scale;c.height=canvas.height*scale;const ctx=c.getContext('2d');if(!ctx)return null;
 const [a,b,,d]=field.corners.map(p=>mercator(p[0],p[1])),ux=b[0]-a[0],uy=b[1]-a[1],vx=d[0]-a[0],vy=d[1]-a[1],det=ux*vy-uy*vx;
 if(Math.abs(det)<1e-18)return null;
 drawPolygon(ctx,field.roi.geometry,p=>{const q=mercator(p[0],p[1]),x=q[0]-a[0],y=q[1]-a[1];return [(x*vy-y*vx)/det*c.width,(y*ux-x*uy)/det*c.height];});
 ctx.clip('evenodd');ctx.imageSmoothingEnabled=false;ctx.drawImage(canvas,0,0,c.width,c.height);
 return c.toDataURL('image/png');
}
