const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8'),write=(p,s)=>fs.writeFileSync(p,s);
function rep(s,a,b){if(!s.includes(a))throw Error('v0.69 missing anchor: '+a.slice(0,140));return s.replace(a,()=>b);}
const f='src/components/views/VistaAgente.tsx';
let s=read(f);
s=rep(s,'export default function VistaAgente(){','export default function VistaAgente(){\n const [dockOpen,setDockOpen]=useState(false);\n const configRef=useRef<HTMLElement>(null),resultsRef=useRef<HTMLDivElement>(null);');
s=rep(s,'<div className="agent-live surface shrink-0 p-3"','<div className="agent-live surface shrink-0 p-3"');
s=rep(s,'<p className="mt-1 text-xs text-muted">{latest?.data?.kind==="station_observation_only"','<details className="agent-weather-sources"><summary>Fuentes y hora de actualización</summary><p className="mt-1 text-xs text-muted">{latest?.data?.kind==="station_observation_only"');
s=rep(s,'{metricText(observed.current.wind_kmh,"km/h")}</p>}</>','{metricText(observed.current.wind_kmh,"km/h")}</p>}</details></>');
s=rep(s,'<span className="font-semibold text-sm">Gemelo territorial 3D</span>','<span className="agent-map-title"><b>Gemelo territorial 3D</b><small>{field?"Escenario calculado":selection?"Área seleccionada":"Selecciona un lugar"}</small></span>');
s=rep(s,'<div className="flex flex-wrap gap-2">{selection&&!code&&!busy','<div className="agent-map-actions flex flex-wrap gap-2"><button type="button" className="agent-map-button" aria-expanded={dockOpen} aria-controls="agent-map-dock" onClick={()=>setDockOpen(v=>!v)}>{dockOpen?"Ocultar capas":"Capas y leyenda"}</button>{selection&&!code&&!busy');
s=rep(s,'<div className="agent-map-dock" aria-label="Controles y leyendas del mapa">','<div id="agent-map-dock" className="agent-map-dock" hidden={!dockOpen} aria-label="Controles y leyendas del mapa">');
s=rep(s,'</div>{field&&<div className="agent-map-timeline">','</div>{field&&<div className="agent-compact-legend" aria-label="Escala de profundidad"><b>Profundidad · m</b>{ESCALA.slice(1).map(x=><span key={x.label}><i style={{background:x.hex}}/>{x.rango}</span>)}</div>}{field&&<div className="agent-map-timeline">');
s=rep(s,'<div className="surface grid grid-cols-3 gap-3 p-3" aria-label="Indicadores del escenario">','<div className="surface agent-kpis grid grid-cols-3 gap-3 p-3" aria-label="Indicadores del escenario"><div className="agent-kpi-heading col-span-3"><b>{roiMetric?"Indicadores del perímetro":"Indicadores del dominio hidráulico"}</b><span>{field?"Hora +"+field.times_h[frame]+" h · "+(option==="base"?"Sin intervención":alternative?.title??"Intervención"):"Sin escenario calculado"}</span></div>');
s=rep(s,'metric?','metric?'); // main values remain full-domain unless the ROI is present
const k=s.indexOf('aria-label="Indicadores del escenario"'),end=s.indexOf('</section>',k);
if(k<0||end<0)throw Error('KPI section missing');
let block=s.slice(k,end);
block=block.replaceAll('metric?','(roiMetric??metric)?').replaceAll('metric.maximum_m','(roiMetric??metric)!.maximum_m').replaceAll('metric.wet_km2','(roiMetric??metric)!.wet_km2').replaceAll('metric.volume_m3','(roiMetric??metric)!.volume_m3');
s=s.slice(0,k)+block+s.slice(end);
s=rep(s,'<aside className="surface flex w-[400px] shrink-0 flex-col overflow-hidden"','<aside className="surface agent-sidebar flex w-[400px] shrink-0 flex-col overflow-hidden"');
s=rep(s,'<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">','<nav className="agent-section-nav" aria-label="Navegación del análisis"><button type="button" onClick={()=>configRef.current?.scrollIntoView({block:"start",behavior:"smooth"})}>01 · Configuración</button><button type="button" disabled={!result} onClick={()=>resultsRef.current?.scrollIntoView({block:"start",behavior:"smooth"})}>02 · Resultados</button></nav><div className="agent-sidebar-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-4">');
s=rep(s,'<section className="space-y-3"><h3>¿Qué área deseas evaluar?</h3>','<section ref={configRef} className="space-y-3"><h3>Área de estudio</h3>');
s=rep(s,'{result&&<>{roiResult&&roiMetric&&<section','{result&&<><div ref={resultsRef} className="agent-results-divider"><span>Resultados del análisis</span><small>Evaluación preliminar</small></div>{roiResult&&roiMetric&&<section');
s=rep(s,'<footer className="border-t border-line bg-elevated p-4 text-xs text-muted">Alturas de edificios aproximadas cuando no existen datos. El diagnóstico es preliminar; la decisión final corresponde al profesional.</footer>','<footer className="agent-sidebar-footer border-t border-line bg-elevated p-4 text-xs text-muted"><details><summary>Alcance y responsabilidad profesional</summary><p>Alturas de edificios aproximadas cuando no existen datos. El diagnóstico es preliminar; la decisión final corresponde al profesional.</p></details></footer>');
write(f,s.replaceAll('v0.68-candidate','v0.69-candidate'));
for(const p of ['src/components/layout/AppShell.tsx','src/components/layout/Shell.tsx'])write(p,read(p).replaceAll('v0.68-candidate','v0.69-candidate'));
fs.appendFileSync('src/theme/tokens.css',read('v069-ui.css'));
console.log('PASS v0.69 visual integration anchors');
