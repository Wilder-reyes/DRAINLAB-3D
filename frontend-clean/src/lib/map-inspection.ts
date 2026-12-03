import type {Field} from './agent-client';
export function issueInstant(local:string):string|null{
 if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):00$/.test(local))return null;
 const parsed=new Date(local+':00-05:00');
 if(!Number.isFinite(parsed.valueOf()))return null;
 return new Date(parsed.valueOf()-5*3600000).toISOString().slice(0,16)===local?parsed.toISOString():null;
}
export function buildingHeight(p:Record<string,unknown>){
 const val=(k:string)=>{const x=Number(p[k]);return Number.isFinite(x)&&x>0?x:0;};
 const h=val('render_height')||val('height'),levels=val('building:levels');
 return {height:Math.max(2,Math.min(250,h||levels*3||6)),source:h?'Altura cartográfica (no verificada en campo)':levels?'Estimación de 3 m por nivel':'Estimación por defecto de 6 m'};
}
export function mercator(lon:number,lat:number):[number,number]{const r=lat*Math.PI/180;return [(lon+180)/360,(1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2];}
export function inspectDepth(field:Field,frame:number,lon:number,lat:number){
 const [rows,cols]=field.shape,p=mercator(lon,lat),c=field.corners.map(q=>mercator(q[0],q[1]));
 const a=c[0],x=[c[1][0]-a[0],c[1][1]-a[1]],y=[c[3][0]-a[0],c[3][1]-a[1]],dx=p[0]-a[0],dy=p[1]-a[1],det=x[0]*y[1]-x[1]*y[0];
 if(!Number.isFinite(det)||Math.abs(det)<1e-20)return null;
 const u=(dx*y[1]-dy*y[0])/det,v=(x[0]*dy-x[1]*dx)/det;
 if(u<0||u>=1||v<0||v>=1)return null;
 const row=Math.floor(v*rows),col=Math.floor(u*cols),i=row*cols+col,b=atob(field.frames[frame]);
 if(b.length!==rows*cols*2)return null;
 const depth=(b.charCodeAt(i*2)+256*b.charCodeAt(i*2+1))/1000;
 let surface:number|null=null;
 if(field.terrain_mesh){const r=atob(field.terrain_mesh.ground_m_f32);if(r.length===rows*cols*4){const bytes=Uint8Array.from(r.slice(i*4,i*4+4),v=>v.charCodeAt(0));const g=new DataView(bytes.buffer).getFloat32(0,true);if(Number.isFinite(g))surface=g+depth;}}
 return {row,col,depth,surface};
}
