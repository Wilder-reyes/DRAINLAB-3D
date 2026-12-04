// Synthetic research benchmark only. Run: node coupled-benchmark-v2.mjs
function syntheticLab(seedStart=202612030){
  const seed=(s)=>()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296};
  const N=6,L=300, F=12, P=N+F, M=P+F+3;
  // State: river and floodplain volumes, soil water volumes, cumulative input, output, rainfall.
  function scenario(id,type){
    const r=seed(id), slope=.0004+r()*.0006, width=24+r()*16, n=.032+r()*.012;
    const za=Array.from({length:N},(_,i)=>10-i*L*slope);
    const af=Array.from({length:F},()=>L*(100+100*r()));
    const crest=Array.from({length:F},(_,k)=>za[k>>1]+1.25+.8*r());
    const zf=crest.map(z=>z-.35-.35*r());
    const peak=type==="rain"?8+r()*12:type==="river"?120+r()*130:type==="compound"?90+r()*120:3+r()*5;
    const rain=type==="rain"?18+r()*35:type==="compound"?14+r()*32:type==="river"?r()*4:r()*2;
    const antecedent=type==="dry"?0:r()*.035;
    return {id,type,slope,width,n,za,af,crest,zf,peak,rain,antecedent,soilFraction:.15+.75*r(),infiltration:2+r()*5,capacity:.06};
  }
  function forcing(s,t){
    const h=t/3600;
    const q=3+(s.peak-3)*Math.max(0,1-Math.abs(h-2.5)/2.5);
    const rain=s.rain*Math.max(0,1-Math.abs(h-2)/2)/1000/3600;
    return [q,rain];
  }
  function initial(s){
    const y=new Float64Array(M);
    for(let i=0;i<N;i++)y[i]=.35*s.width*L;
    for(let j=0;j<F;j++){y[N+j]=s.antecedent*s.af[j];y[P+j]=s.soilFraction*s.capacity*s.af[j]}
    return y;
  }
  // Flux law shared by both implementations; independent time-integration and volume accounting.
  function rates(s,y,t,couple){
    const flows=[],[q,rain]=forcing(s,t), ar=s.width*L;
    const push=(a,b,v)=>{if(v>0)flows.push([a,b,v]);};
    const stage=Array.from({length:N},(_,i)=>s.za[i]+Math.max(0,y[i])/ar);
    const convey=(h)=>{const a=s.width*h,rad=a/(s.width+2*h);return a*Math.pow(rad,2/3)/s.n};
    push(-1,0,q);
    for(let i=0;i<N-1;i++){
      const d=stage[i]-stage[i+1],a=d>=0?i:i+1,b=d>=0?i+1:i;
      push(a,b,convey(Math.max(0,y[a])/ar)*Math.sqrt(Math.abs(d)/L));
    }
    push(N-1,-1,convey(Math.max(0,y[N-1])/ar)*Math.sqrt(s.slope));
    for(let j=0;j<F;j++){
      const a=N+j,soil=P+j,h=Math.max(0,y[a])/s.af[j],sat=Math.max(0,Math.min(1,y[soil]/(s.capacity*s.af[j])));
      push(-2,a,rain*s.af[j]);
      push(a,soil,Math.min(s.infiltration/1000/3600*s.af[j]*(1-sat),Math.max(0,y[a])/30));
      if(couple){
        const hr=Math.max(0,stage[j>>1]-s.crest[j]),hf=Math.max(0,s.zf[j]+h-s.crest[j]);
        const w=1.6*35*(Math.pow(hr,1.5)-Math.pow(hf,1.5));
        if(w>=0)push(j>>1,a,w);else push(a,j>>1,-w);
      }
      // Floodplain drainage through a local outlet; no invented measured capacity.
      push(a,-1,Math.max(0,h-.02)*s.af[j]/7200);
      if(j>=2){const b=a-2,sill=Math.max(s.zf[j],s.zf[j-2]);
        const ha=Math.max(0,s.zf[j]+h-sill),hb=Math.max(0,s.zf[j-2]+Math.max(0,y[b])/s.af[j-2]-sill);
        const f=8*(Math.pow(ha,1.5)-Math.pow(hb,1.5));
        if(f>0)push(a,b,f);else push(b,a,-f);
      }
    }
    return flows;
  }
  function derivative(s,y,t,couple){
    const d=new Float64Array(M);
    for(const [a,b,q] of rates(s,y,t,couple)){
      if(a>=0)d[a]-=q;else{d[M-3]+=q;if(a===-2)d[M-1]+=q}
      if(b>=0)d[b]+=q;else d[M-2]+=q;
    }return d;
  }
  function add(y,d,k){return Float64Array.from(y,(v,i)=>v+d[i]*k)}
  function solve(s,dt,method,couple=true){
    let y=initial(s),v0=y.slice(0,M-3).reduce((a,b)=>a+b,0),peak=new Float64Array(F),min=0,limited=0,maxMass=0;
    for(let t=0;t<21600;t+=dt){
      if(method==="rk4"){
        const a=derivative(s,y,t,couple),b=derivative(s,add(y,a,dt/2),t+dt/2,couple),c=derivative(s,add(y,b,dt/2),t+dt/2,couple),d=derivative(s,add(y,c,dt),t+dt,couple);
        y=Float64Array.from(y,(v,i)=>v+dt*(a[i]+2*b[i]+2*c[i]+d[i])/6);
      }else{
        const flows=rates(s,y,t+dt/2,couple),out=new Float64Array(M);
        for(const [a,b,q] of flows)if(a>=0)out[a]+=q*dt;
        const delta=new Float64Array(M);
        for(const [a,b,q] of flows){let v=q*dt;if(a>=0){const scale=out[a]>y[a]?Math.max(0,y[a])/out[a]:1;if(scale<1)limited++;v*=scale;delta[a]-=v}else{delta[M-3]+=v;if(a===-2)delta[M-1]+=v}if(b>=0)delta[b]+=v;else delta[M-2]+=v;}
        y=add(y,delta,1);
      }
      for(let i=0;i<M-3;i++)min=Math.min(min,y[i]);
      for(let j=0;j<F;j++)peak[j]=Math.max(peak[j],y[N+j]/s.af[j]);
      const mass=Math.abs(v0+y[M-3]-y[M-2]-y.slice(0,M-3).reduce((a,b)=>a+b,0))/Math.max(1,v0+y[M-3]);maxMass=Math.max(maxMass,mass);
    }
    return {depth:Array.from(y.slice(N,P),(v,j)=>v/s.af[j]),peak:Array.from(peak),min,maxMass,limited,input:y[M-3],output:y[M-2],rain:y[M-1],initialVolume:v0};
  }
  function metrics(pred,truth){
    let tp=0,fp=0,fn=0,tn=0,ae=0,se=0;
    for(let i=0;i<truth.length;i++){const p=pred[i]>=.05,t=truth[i]>=.05;if(p&&t)tp++;else if(p)fp++;else if(t)fn++;else tn++;const e=pred[i]-truth[i];ae+=Math.abs(e);se+=e*e;}
    const div=(a,b)=>b?a/b:null;return {tp,fp,fn,tn,precision:div(tp,tp+fp),recall:div(tp,tp+fn),f1:div(2*tp,2*tp+fp+fn),iou:div(tp,tp+fp+fn),accuracy:div(tp+tn,truth.length),mae_m:ae/truth.length,rmse_m:Math.sqrt(se/truth.length)};
  }
  const cases=[],pred=[],truth=[],base=[],types=["dry","rain","river","compound"];
  for(let i=0;i<32;i++){
    const s=scenario(seedStart+i*7919,types[i%4]), ref=solve(s,2,"rk4"), fine=solve(s,1,"rk4"), candidate=solve(s,10,"fv"), baseline=solve(s,10,"fv",false);
    const convergence=Math.max(...ref.peak.map((v,j)=>Math.abs(v-fine.peak[j])));
    pred.push(...candidate.peak);truth.push(...fine.peak);base.push(...baseline.peak);
    cases.push({id:s.id,type:s.type,inputs:{peak_m3_s:s.peak,peak_rain_mm_h:s.rain,soil_fraction:s.soilFraction,initial_floodplain_m:s.antecedent},reference_convergence_m:convergence,reference_min_volume_m3:Math.min(ref.min,fine.min),reference_mass_error:Math.max(ref.maxMass,fine.maxMass),candidate_mass_error:candidate.maxMass,candidate_min_volume_m3:candidate.min,limiter_activations:candidate.limited,candidate_peak_m:candidate.peak,reference_peak_m:fine.peak,pluvial_peak_m:baseline.peak,metrics:metrics(candidate.peak,fine.peak)});
  }
  const combined=metrics(pred,truth),pluvial=metrics(base,truth);
  const gates={both_classes:combined.tp+combined.fn>0&&combined.tn+combined.fp>0,conservation:cases.every(c=>c.candidate_mass_error<1e-8&&c.reference_mass_error<1e-8),nonnegative:cases.every(c=>c.candidate_min_volume_m3>=-1e-8&&c.reference_min_volume_m3>=-1e-8),reference_convergence:cases.every(c=>c.reference_convergence_m<.002),precision:combined.precision>=.9,recall:combined.recall>=.9,f1:combined.f1>=.9,depth_rmse:combined.rmse_m<=.02,beats_pluvial:combined.f1>pluvial.f1};
  const byType=Object.fromEntries(types.map(type=>{const cc=cases.filter(c=>c.type===type);return [type,{coupled:metrics(cc.flatMap(c=>c.candidate_peak_m),cc.flatMap(c=>c.reference_peak_m)),pluvial:metrics(cc.flatMap(c=>c.pluvial_peak_m),cc.flatMap(c=>c.reference_peak_m))}]}));
  return {status:Object.values(gates).every(Boolean)?"synthetic_gate_passed":"synthetic_gate_failed",scope:"Synthetic conceptual six-reach river and twelve floodplain reservoirs; no geolocation, no empirical validation, no neural network training. Shared flux laws; independent RK4 time integrator and convergence check, not independent physical model.",protocol:{scenarios:32,threshold_m:.05,horizon_h:6,dt_candidate_s:10,dt_reference_s:[2,1],seed_rule:seedStart+"+i*7919; no fit",metric:"maximum floodplain depth during 6h",gates},combined,pluvial,byType,maxMass:Math.max(...cases.map(c=>c.candidate_mass_error)),maxReferenceDifference:Math.max(...cases.map(c=>c.reference_convergence_m)),cases};
}
const report={development:syntheticLab(202612030),new_synthetic_set:syntheticLab(793501246)};console.log(JSON.stringify(report,null,2)); if(Object.values(report).some(x=>x.status!=='synthetic_gate_passed'))process.exitCode=1;
