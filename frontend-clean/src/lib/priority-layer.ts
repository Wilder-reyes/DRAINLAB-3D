import type {Field} from './agent-client';
export const WATER_SCALE=[
 {min:0,label:'Sin lámina visible',rango:'< 0,05 m',hex:'#DCECF4',rgb:[220,236,244]},
 {min:.05,label:'Somera',rango:'0,05–0,15 m',hex:'#81D4F5',rgb:[129,212,245]},
 {min:.15,label:'Moderada',rango:'0,15–0,30 m',hex:'#3699DB',rgb:[54,153,219]},
 {min:.30,label:'Profunda',rango:'0,30–0,50 m',hex:'#1768B2',rgb:[23,104,178]},
 {min:.50,label:'Muy profunda',rango:'≥ 0,50 m',hex:'#123C80',rgb:[18,60,128]},
];
export function waterClass(m:number){const mm=Math.round(m*1000);return mm>=500?4:mm>=300?3:mm>=150?2:mm>=50?1:0;}
export const PRIORITY_SCALE=[
 {min:100,label:'Atención',range:'0,10–<0,30 m',hex:'#FACC15',rgb:[250,204,21]},
 {min:300,label:'Alta',range:'0,30–<0,50 m',hex:'#F97316',rgb:[249,115,22]},
 {min:500,label:'Urgente (preliminar)',range:'≥ 0,50 m',hex:'#DC2626',rgb:[220,38,38]},
];
export function priorityClass(mm:number){return mm>=500?3:mm>=300?2:mm>=100?1:0;}
export function peakMillimeters(frames:string[],count:number){
 const max=new Uint16Array(count);
 for(const encoded of frames){const b=atob(encoded);if(b.length!==count*2)throw Error('Campo de prioridad incompatible');for(let i=0;i<count;i++){const n=b.charCodeAt(2*i)+256*b.charCodeAt(2*i+1);if(n>max[i])max[i]=n;}}
 return max;
}
type XY=[number,number];
function merc(p:number[]):XY{const phi=p[1]*Math.PI/180;return [(p[0]+180)/360,(1-Math.log(Math.tan(phi)+1/Math.cos(phi))/Math.PI)/2];}
function inside(ring:XY[],x:number,y:number){let hit=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
export function peakPriorityImage(field:Field){
 const [rows,cols]=field.shape,max=peakMillimeters(field.frames,rows*cols),canvas=document.createElement('canvas');canvas.width=cols;canvas.height=rows;const ctx=canvas.getContext('2d');if(!ctx)return null;
 const img=ctx.createImageData(cols,rows),g=field.roi?.geometry;
 const polys=g?(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(p=>p.map(r=>r.map(merc))):null;
 const corners=field.corners.map(merc),mesh=field.terrain_mesh;
 let xy:DataView|null=null;
 if(polys&&mesh){const raw=atob(mesh.xy_local_f32);if(raw.length===(rows+1)*(cols+1)*8)xy=new DataView(Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer);}
 for(let i=0;i<max.length;i++){
  const cl=priorityClass(max[i]);if(!cl)continue;
  if(polys){const r=Math.floor(i/cols),c=i%cols;let x=0,y=0;
   if(xy&&mesh){const k=r*(cols+1)+c;for(const a of [k,k+1,k+cols+1,k+cols+2]){x+=xy.getFloat32(a*8,true)/4;y+=xy.getFloat32(a*8+4,true)/4;}x+=mesh.origin[0];y+=mesh.origin[1];}
   else{const u=(c+.5)/cols,v=(r+.5)/rows,w=[(1-u)*(1-v),u*(1-v),u*v,(1-u)*v];for(let j=0;j<4;j++){x+=corners[j][0]*w[j];y+=corners[j][1]*w[j];}}
   if(!polys.some(p=>inside(p[0],x,y)&&!p.slice(1).some(h=>inside(h,x,y))))continue;
  }
  const [r,g,b]=PRIORITY_SCALE[cl-1].rgb;img.data.set([r,g,b,180],i*4);
 }
 ctx.putImageData(img,0,0);return canvas.toDataURL('image/png');
}
