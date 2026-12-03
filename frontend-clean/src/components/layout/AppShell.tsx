import VistaAgente from '@/components/views/VistaAgente';
import {Droplets,ShieldCheck} from 'lucide-react';
export function AppShell(){
 return <div className="clean-shell"><header className="clean-header"><div className="clean-brand"><div className="brand-icon"><Droplets size={23} strokeWidth={1.8}/></div><div><div className="brand-name">DRAINLAB <span>3D</span></div><div className="brand-subtitle">Ingeniería preventiva · v0.81</div></div></div><div className="clean-header-center"><b>Evaluación territorial y urbana</b><span>Piura, Perú</span></div><div className="clean-header-status"><ShieldCheck size={17}/><span>Evaluación preliminar</span></div></header><main className="clean-main"><VistaAgente/></main></div>;
}
