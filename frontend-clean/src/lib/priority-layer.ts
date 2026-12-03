import type {Field} from './agent-client';
import {clippedRaster} from './raster-clip.ts';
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
export function peakPriorityImage(field:Field,mask:Uint8Array|null=null){
 const [rows,cols]=field.shape,max=peakMillimeters(field.frames,rows*cols),canvas=document.createElement('canvas');
 if(mask&&mask.length!==max.length)throw Error('Máscara incompatible con prioridad');
 canvas.width=cols;canvas.height=rows;const ctx=canvas.getContext('2d');if(!ctx)return null;
 const img=ctx.createImageData(cols,rows);
 for(let i=0;i<max.length;i++){if(mask&&!mask[i])continue;const cl=priorityClass(max[i]);if(!cl)continue;const [r,g,b]=PRIORITY_SCALE[cl-1].rgb;img.data.set([r,g,b,180],i*4);}
 ctx.putImageData(img,0,0);return clippedRaster(canvas,field);
}
