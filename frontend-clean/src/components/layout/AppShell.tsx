import {useState,lazy,Suspense} from 'react';
const ValidationReview=lazy(()=>import('@/components/views/ValidationReview'));
import VistaAgente from '@/components/views/VistaAgente';
import {Droplets,ShieldCheck} from 'lucide-react';
export function AppShell(){
 const [lab,setLab]=useState<'map'|'audit'>('map');
 return <div className="clean-shell"><header className="clean-header"><div className="clean-brand"><div className="brand-icon"><Droplets size={23} strokeWidth={1.8}/></div><div><div className="brand-name">DRAINLAB <span>3D</span></div><div className="brand-subtitle">Ingeniería preventiva · v0.98</div></div></div><div className="clean-header-center"><b>Evaluación territorial y urbana</b><span>Piura, Perú</span></div><div className="clean-header-status"><ShieldCheck size={17}/><span>Uso experimental</span></div></header><nav className="lab-mode-switch" aria-label="Modo de trabajo" style={{display:"flex",gap:8,padding:"8px 16px"}}><button type="button" aria-pressed={lab==='map'} onClick={()=>setLab('map')} className="rounded-btn border border-line px-3 py-2 text-sm">Análisis geográfico</button><button type="button" aria-pressed={lab==='audit'} onClick={()=>setLab('audit')} className="rounded-btn border border-line px-3 py-2 text-sm">Fuentes y validación científica</button></nav><main className="clean-main">{lab==='map'?<VistaAgente/>:<Suspense fallback={<p>Cargando evidencia…</p>}><ValidationReview/></Suspense>}</main></div>;
}
