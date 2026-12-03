export function numericalAgreement(a:string|undefined,b:string|undefined){
 if(!a||!b)return null;try{const x=atob(a),y=atob(b);if(x.length!==1152||y.length!==1152)return null;
 let tp=0,fp=0,tn=0,fn=0,abs=0,sq=0;
 for(let i=0;i<x.length;i+=2){const p=x.charCodeAt(i)+256*x.charCodeAt(i+1),r=y.charCodeAt(i)+256*y.charCodeAt(i+1),d=p-r;abs+=Math.abs(d);sq+=d*d;if(p>=50){if(r>=50)tp++;else fp++;}else{if(r>=50)fn++;else tn++;}}
 const n=tp+fp+tn+fn;const div=(a:number,b:number)=>b>0?a/b:null;return {n,tp,fp,tn,fn,accuracy:(tp+tn)/n,precision:div(tp,tp+fp),recall:div(tp,tp+fn),f1:div(2*tp,2*tp+fp+fn),iou:div(tp,tp+fp+fn),mae_mm:abs/n,rmse_mm:Math.sqrt(sq/n)};
 }catch{return null;}}