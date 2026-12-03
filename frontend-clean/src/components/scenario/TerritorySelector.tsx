import type {Admin} from '@/lib/agent-client';
import {territorialOptions} from '@/lib/territorial-hierarchy';
export function TerritorySelector({groups,code,disabled,onSelect,error}:{groups:Admin[];code:string;disabled:boolean;onSelect:(c:string)=>void;error:string}){
 const {provinces,province,districts,district}=territorialOptions(groups,code);
 const cls='h-10 w-full rounded-btn border border-line bg-white px-3 text-sm text-fg';
 return <section className="territorial-selector" aria-label="Jerarquía territorial">
  <label>País<select className={cls} aria-label="País" value="PE" disabled><option value="PE">Perú</option></select></label>
  <label>Departamento<select className={cls} aria-label="Departamento" value={code?'20':''} disabled={disabled} onChange={e=>onSelect(e.target.value)}><option value="">Seleccionar departamento</option><option value="20">Piura</option></select></label>
  <label>Provincia<select className={cls} aria-label="Provincia" value={province} disabled={disabled||!code||!provinces.length} onChange={e=>onSelect(e.target.value||'20')}><option value="">Todo el departamento</option>{provinces.map(f=><option key={f.properties.code} value={f.properties.code}>{f.properties.name}</option>)}</select></label>
  <label>Distrito<select className={cls} aria-label="Distrito" value={district} disabled={disabled||!province||!districts.length} onChange={e=>onSelect(e.target.value||province)}><option value="">Toda la provincia</option>{districts.map(f=><option key={f.properties.code} value={f.properties.code}>{f.properties.name}</option>)}</select></label>
  <p className="text-xs text-muted">Cobertura de cálculo habilitada: departamento de Piura. Límites referenciales INDECI; códigos UBIGEO. El último nivel seleccionado define el área completa.</p>
  {error&&<p role="alert" className="text-xs text-danger">Catálogo territorial incompleto: {error}. No se inventan límites.</p>}
  {code&&<div className="territorial-breadcrumb"><b>Área de análisis</b><span>Piura{province?' / '+(provinces.find(f=>f.properties.code===province)?.properties.name??province):''}{district?' / '+(districts.find(f=>f.properties.code===district)?.properties.name??district):''}</span><small>UBIGEO {code} · {code.length===2?'Departamental':code.length===4?'Provincial':'Distrital'}</small></div>}
 </section>;
}
