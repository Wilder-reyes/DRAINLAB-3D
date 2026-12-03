import {useState,useId} from 'react';
import type {Metrics} from '@/lib/agent-client';
const choices=[
  {id:'maximum_m',title:'Profundidad máxima',unit:'m',factor:1},
  {id:'wet_km2',title:'Superficie ≥ 5 cm',unit:'ha',factor:100},
  {id:'volume_m3',title:'Volumen de agua',unit:'m³',factor:1},
] as const;
export function ScenarioTrend({times,base,active,frame,label,onFrame}:{times:number[];base:Metrics[];active:Metrics[];frame:number;label:string;onFrame:(i:number)=>void}){
  const [kind,setKind]=useState<0|1|2>(0),id=useId(),raw=choices[kind];
  if(!times.length||base.length!==times.length||active.length!==times.length)return null;
  const depthPeak=Math.max(...base.map(m=>m.maximum_m),...active.map(m=>m.maximum_m));
  const k=kind===0&&depthPeak<.01?{...raw,unit:'mm',factor:1000}:kind===0&&depthPeak<1?{...raw,unit:'cm',factor:100}:raw;
  const values=base.map(m=>m[k.id]*k.factor),other=active.map(m=>m[k.id]*k.factor);
  const same=label==='Sin intervención',max=Math.max(...values,...other),limit=max>0?max*1.12:1;
  const w=320,h=154,left=37,right=10,top=12,bottom=25,x=(i:number)=>left+(times[i]-times[0])/(times.at(-1)!-times[0]||1)*(w-left-right),y=(n:number)=>top+(1-n/limit)*(h-top-bottom);
  const points=(a:number[])=>a.map((v,i)=>x(i)+','+y(v)).join(' ');
  const fmt=(n:number)=>n.toLocaleString('es-PE',{maximumFractionDigits:limit<.01?4:limit<.1?3:limit<1?2:1});
  return <section className="scenario-trend" aria-label="Evolución temporal del escenario"><div className="trend-header"><h3>Evolución temporal</h3><span>{k.unit}</span></div><div className="trend-switch" aria-label="Indicador de la gráfica">{choices.map((a,i)=><button key={a.id} type="button" aria-pressed={i===kind} onClick={()=>setKind(i as 0|1|2)}>{['Profundidad','Superficie','Volumen'][i]}</button>)}</div><svg viewBox={'0 0 '+w+' '+h} role="img" aria-labelledby={id}><title id={id}>{k.title+' por hora; base y '+label}</title>{[0,.5,1].map(f=><g key={f}><line x1={left} x2={w-right} y1={y(limit*f)} y2={y(limit*f)} stroke="#dce5ef"/><text x={left-5} y={y(limit*f)+3} textAnchor="end" fill="#53657a" fontSize="10">{fmt(limit*f)}</text></g>)}{kind===0&&limit>=.3*k.factor&&<g><line x1={left} x2={w-right} y1={y(.3*k.factor)} y2={y(.3*k.factor)} stroke="#a96a20" strokeDasharray="4 3"/><text x={w-right} y={y(.3*k.factor)-3} textAnchor="end" fill="#8b541b" fontSize="9">30 cm</text></g>}<line x1={x(frame)} x2={x(frame)} y1={top} y2={h-bottom} stroke="#9a5bd8" strokeDasharray="3 3"/><polyline points={points(values)} stroke="#1768b2" strokeWidth="2.3" fill="none" strokeLinejoin="round"/>{!same&&<polyline points={points(other)} stroke="#0b8577" strokeWidth="2.3" fill="none" strokeLinejoin="round"/>}<circle cx={x(frame)} cy={y(other[frame])} r="4" fill={same?'#1768b2':'#0b8577'} stroke="white" strokeWidth="1.5"/>{[0,Math.floor((times.length-1)/2),times.length-1].filter((v,i,a)=>a.indexOf(v)===i).map(i=><text key={i} x={x(i)} y={h-8} textAnchor="middle" fill="#53657a" fontSize="10">+{times[i]} h</text>)}</svg><div className="trend-key"><span><i style={{background:'#1768b2'}}/>Base</span>{!same&&<span><i style={{background:'#0b8577'}}/>{label}</span>}<b>{fmt(other[frame])} {k.unit} · +{times[frame]} h</b></div><input aria-label="Hora de evolución temporal" type="range" min={0} max={times.length-1} value={frame} onChange={e=>onFrame(+e.target.value)} className="w-full accent-blue-600"/><p className="text-xs text-muted">Datos horarios calculados para la misma área; no observaciones de campo.</p></section>;
}
