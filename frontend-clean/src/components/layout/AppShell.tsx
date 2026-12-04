import {useState,lazy,Suspense} from 'react';
const GeoCoupledLab=lazy(()=>import('@/components/views/GeoCoupledLab'));
const SyntheticLab=lazy(()=>import('@/components/views/SyntheticLab'));
import VistaAgente from '@/components/views/VistaAgente';
import {Droplets,ShieldCheck} from 'lucide-react';
export function AppShell(){
 const [lab,setLab]=useState<'map'|'lab'|'geo'>('map');
 return <div className="clean-shell"><header className="clean-header"><div className="clean-brand"><div className="brand-icon"><Droplets size={23} strokeWidth={1.8}/></div><div><div className="brand-name">DRAINLAB <span>3D</span></div><div className="brand-subtitle">Ingeniería preventiva · v0.92</div></div></div><div className="clean-header-center"><b>Evaluación territorial y urbana</b><span>Piura, Perú</span></div><div className="clean-header-status"><ShieldCheck size={17}/><span>Evaluación preliminar</span></div></header><nav className="lab-mode-switch" aria-label="Modo de trabajo" style={{display:"flex",gap:8,padding:"8px 16px"}}><button type="button" aria-pressed={lab==='map'} onClick={()=>setLab('map')} className="rounded-btn border border-line px-3 py-2 text-sm">Análisis geográfico</button><button type="button" aria-pressed={lab==='lab'} onClick={()=>setLab('lab')} className="rounded-btn border border-line px-3 py-2 text-sm">Laboratorio sintético</button><button type="button" aria-pressed={lab==='geo'} onClick={()=>setLab('geo')} className="rounded-btn border border-line px-3 py-2 text-sm">Acoplamiento geográfico</button></nav><main className="clean-main">{lab==='map'?<VistaAgente/>:<Suspense fallback={<p>Cargando laboratorio…</p>}>{lab==='geo'?<GeoCoupledLab/>:<SyntheticLab/>}</Suspense>}</main></div>;
}
