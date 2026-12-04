// Geographic DSM + explicitly synthetic channel. Port of verified Python volume-transfer research kernel.
export function solve(z,rows,cols,p,dt,coupled=true,report){
 const n=rows*cols,nn=n+rows,A=900,RA=600,cap=.06*A,bank=Float64Array.from({length:rows},(_,r)=>z[r*cols]),bed=bank.map(v=>v-1.5);
 if(z.length!==n||!z.every(Number.isFinite)||rows!==50||cols!==50||![.5,1,2].includes(dt)||![p.peak,p.rain,p.saturation,p.initial].every(Number.isFinite)||p.peak<.3||p.peak>40||p.rain<0||p.rain>50||p.saturation<0||p.saturation>1||p.initial<0||p.initial>.025)throw Error('Fuera del contrato del ensayo');
 const v=new Float64Array(nn),soil=new Float64Array(n);v.fill(p.initial*A,0,n);v.fill(.35*RA,n);soil.fill(p.saturation*cap);
 const sum=a=>a.reduce((s,x)=>s+x,0);const v0=sum(v)+sum(soil),ea=[],eb=[],sill=[],coef=[];
 function edge(a,b,s,c){ea.push(a);eb.push(b);sill.push(s);coef.push(c);}
 for(let r=0;r<rows;r++){for(let c=0;c<cols;c++){const a=r*cols+c;if(c<cols-1)edge(a,a+1,Math.max(z[a],z[a+1]),7.5);if(r<rows-1)edge(a,a+cols,Math.max(z[a],z[a+cols]),7.5);}if(r<rows-1)edge(n+r,n+r+1,Math.max(bed[r],bed[r+1]),24);if(coupled)edge(n+r,r*cols,bank[r],48);}
 const k=ea.length,edgeA=Int32Array.from(ea),edgeB=Int32Array.from(eb),edgeSill=Float64Array.from(sill),edgeCoef=Float64Array.from(coef),stage=new Float64Array(nn),out=new Float64Array(nn),flow=new Float64Array(k),drain=new Float64Array(nn),delta=new Float64Array(nn),inf=new Float64Array(n),boundary=Uint8Array.from({length:n},(_,a)=>Math.floor(a/cols)===0||Math.floor(a/cols)===rows-1||a%cols===cols-1?1:0);let vi=0,vo=0,err=0,minv=0,ex=0,rev=0;
 const frame=()=>Array.from(v.slice(0,n),x=>x/A),frames=[frame()],pk=Float64Array.from(frames[0]);
 for(let step=0;step<21600/dt;step++){
  const t=(step+.5)*dt/3600,q=.3+(p.peak-.3)*Math.max(0,1-Math.abs(t-2.5)/2.5),rr=p.rain*Math.max(0,1-Math.abs(t-2)/2)/1000/3600;
  v[n]+=q*dt;const rvol=rr*A*dt;vi+=(q+rr*A*n)*dt;
  for(let a=0;a<n;a++){v[a]+=rvol;stage[a]=z[a]+v[a]/A;}for(let r=0;r<rows;r++)stage[n+r]=bed[r]+v[n+r]/RA;
  out.fill(0);delta.fill(0);drain.fill(0);
  for(let i=0;i<k;i++){const a=edgeA[i],b=edgeB[i],s=edgeSill[i],ha=stage[a]-s,hb=stage[b]-s;if(ha<=0&&hb<=0){flow[i]=0;continue;}const h1=Math.max(0,ha),h2=Math.max(0,hb),f=edgeCoef[i]*(h1*Math.sqrt(h1)-h2*Math.sqrt(h2))*dt;flow[i]=f;if(f>0)out[a]+=f;else out[b]-=f;}
  for(let a=0;a<n;a++){const h=Math.max(0,v[a]/A);if(boundary[a]){drain[a]=7.5*h*Math.sqrt(h)*dt;out[a]+=drain[a];}inf[a]=Math.min(Math.max(0,v[a]),Math.max(0,cap-soil[a]),4/1000/3600*A*(1-soil[a]/cap)*dt);out[a]+=inf[a];}
  const h=Math.max(0,v[nn-1]/RA);drain[nn-1]=24*h*Math.sqrt(h)*dt;out[nn-1]+=drain[nn-1];
  for(let a=0;a<nn;a++)out[a]=out[a]>0?Math.min(1,Math.max(0,v[a])/out[a]):1;
  for(let i=0;i<k;i++){const raw=flow[i];if(raw===0)continue;const a=edgeA[i],b=edgeB[i],f=raw*(raw>=0?out[a]:out[b]);delta[a]-=f;delta[b]+=f;if(a>=n&&b<n){if(f>0)ex+=f;else rev-=f;}}
  for(let a=0;a<nn;a++){const d=drain[a]*out[a];delta[a]-=d;vo+=d;if(a<n){const f=inf[a]*out[a];delta[a]-=f;soil[a]+=f;}v[a]+=delta[a];if(!Number.isFinite(v[a])||v[a]<-1e-8)throw Error('Estado inválido');minv=Math.min(minv,v[a]);if(v[a]<0)v[a]=0;}
  for(let a=0;a<n;a++)pk[a]=Math.max(pk[a],v[a]/A);
  if((step+1)*dt%3600===0){report?.((step+1)*dt/3600);frames.push(frame());err=Math.max(err,Math.abs(v0+vi-vo-sum(v)-sum(soil))/Math.max(1,v0+vi));}
 }
 return {frames,peak:Array.from(pk),mass:err,minVolume:minv,exchangeM3:ex,reverseM3:rev};
}
export function metrics(p,y){let tp=0,fp=0,fn=0,tn=0,ae=0,se=0;for(let i=0;i<y.length;i++){const a=p[i]>=.05,b=y[i]>=.05;if(a&&b)tp++;else if(a)fp++;else if(b)fn++;else tn++;const d=p[i]-y[i];ae+=Math.abs(d);se+=d*d;}const div=(a,b)=>b?a/b:null;return {tp,fp,fn,tn,precision:div(tp,tp+fp),recall:div(tp,tp+fn),f1:div(2*tp,2*tp+fp+fn),iou:div(tp,tp+fp+fn),accuracy:div(tp+tn,y.length),mae_m:ae/y.length,rmse_m:Math.sqrt(se/y.length)};}
export function runGeo(terrain,p,report){const {z,shape}=terrain;const [r,c]=shape;const run=(label,dt,coupled=true)=>{report?.(label+' · 0/6 h');return solve(z,r,c,p,dt,coupled,h=>report?.(label+' · '+h+'/6 h'));};const model=run('Modelo acoplado (2 s)',2),reference=run('Referencia (0,5 s)',.5),pluvial=run('Solo lluvia (2 s)',2,false),convergence=run('Convergencia (1 s)',1);const m=metrics(model.peak,reference.peak),b=metrics(pluvial.peak,reference.peak),conv=metrics(convergence.peak,reference.peak);const pass=[model,reference,pluvial,convergence].every(x=>x.mass<1e-8&&x.minVolume>=-1e-8)&&m.rmse_m<=.02&&conv.rmse_m<=.002&&[m.precision,m.recall,m.f1].every(x=>x!==null&&x>=.9);return {kind:'real_DSM_synthetic_channel',empirical:false,parameters:p,provenance:{source:terrain.source,corners:terrain.corners,sha256:terrain.sha256,shape,cell_m:30,datum:terrain.datum},model,reference,pluvial,comparison:m,baseline:b,convergence:conv,pass};}
