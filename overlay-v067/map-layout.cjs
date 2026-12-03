/* v0.67 candidate: independent map panels and expanded map, preserves mounted map. */
let v67=read(file);
v67=replace(v67,'export default function VistaAgente(){','export default function VistaAgente(){\n const [expandedMap,setExpandedMap]=useState(false);\n useEffect(()=>{if(!expandedMap)return;const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setExpandedMap(false);};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[expandedMap]);\n useEffect(()=>{const t=window.setTimeout(()=>map.current?.resize(),80);return()=>window.clearTimeout(t);},[expandedMap]);');
v67=replace(v67,'className="agent-map-frame relative min-h-[320px] flex-1 overflow-hidden','data-expanded={expandedMap} className="agent-map-frame relative min-h-[320px] flex-1 overflow-hidden');
v67=replace(v67,'className="agent-map-info glass absolute','className="agent-map-info glass absolute');
v67=replace(v67,'<details className="mt-2" aria-label="Capas del mapa">','<details className="mt-2" aria-label="Capas del mapa">');
v67=replace(v67,'{satVisible&&satellite&&<div className="absolute right-12 bottom-10','{satVisible&&satellite&&<div className="agent-rain-panel absolute right-12 bottom-10');
v67=replace(v67,'{rainVisible&&!satVisible&&selection&&<div className="absolute right-12 bottom-10','{rainVisible&&!satVisible&&selection&&<div className="agent-rain-panel absolute right-12 bottom-10');
v67=replace(v67,'{field&&<div className="agent-map-legend','<button type="button" className="agent-expand-map" aria-pressed={expandedMap} onClick={()=>setExpandedMap(v=>!v)}>{expandedMap?"Salir de vista ampliada (Esc)":"Ampliar mapa"}</button>{field&&<div className="agent-map-legend');
write(file,v67);
fs.appendFileSync('src/theme/tokens.css',`
.agent-map-frame {container-type:size;isolation:isolate;}
.agent-map-frame[data-expanded="true"] {position:fixed!important;inset:0!important;z-index:9999!important;width:100vw!important;height:100dvh!important;border-radius:0!important;background:#e7edf4;}
.agent-expand-map {position:absolute;right:54px;top:12px;z-index:6;background:white;color:#172235;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:600;box-shadow:0 2px 6px #0002;}
.agent-map-frame .agent-map-info {top:12px!important;left:12px!important;width:min(320px,calc(100% - 145px));max-height:calc(55% - 18px);overflow:auto;z-index:3;}
.agent-map-frame .agent-map-legend {bottom:28px!important;left:12px!important;width:min(260px,calc(100% - 90px));max-height:calc(45% - 24px);overflow:auto;z-index:3;}
.agent-map-frame .agent-rain-panel {right:12px!important;bottom:28px!important;max-height:calc(45% - 24px);overflow:auto;z-index:3;}
@container (max-width:620px){.agent-map-frame .agent-map-info{width:calc(100% - 150px);max-height:38%;}.agent-map-frame .agent-map-legend{width:calc(50% - 18px);max-height:35%;}.agent-map-frame .agent-rain-panel{width:calc(50% - 18px);max-height:35%;}.agent-expand-map{right:48px;max-width:100px;}}
`);
console.log('PASS v0.67 candidate map layout source anchors');
