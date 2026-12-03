/* National territory selection and contextual weather HUD. Real polygons only. */
(function(){
'use strict';
const ID='dl56-', country=[[-81.5,-18.6],[-68.4,0.1]];
const empty=()=>({type:'FeatureCollection',features:[]});
const validCode=(s,n)=>typeof s==='string'&&s.length===n&&/^\d+$/.test(s);
function bbox(g){
 const ps=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
 let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;
 for(const p of ps)for(const r of p)for(const q of r){if(!Array.isArray(q)||!q.slice(0,2).every(Number.isFinite))throw Error('Coordenadas inválidas');w=Math.min(w,q[0]);e=Math.max(e,q[0]);s=Math.min(s,q[1]);n=Math.max(n,q[1]);}
 if(!(w<e&&s<n&&w>=-82&&e<=-68&&s>=-19&&n<=1))throw Error('Geometría fuera del territorio');
 return [[w,s],[e,n]];
}
function contains(r,p){let hit=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
function interior(g){
 const b=bbox(g),polys=g.type==='Polygon'?[g.coordinates]:g.coordinates;
 for(let i=0;i<21;i++)for(let j=0;j<21;j++){const x=(b[0][0]+b[1][0])/2+(Math.ceil(i/2)*(i%2?1:-1))*(b[1][0]-b[0][0])/21,y=(b[0][1]+b[1][1])/2+(Math.ceil(j/2)*(j%2?1:-1))*(b[1][1]-b[0][1])/21;const p=[x,y];if(polys.some(poly=>contains(poly[0],p)&&!poly.slice(1).some(r=>contains(r,p))))return {lon:+x.toFixed(4),lat:+y.toFixed(4)};}
 throw Error('No se encontró punto interior representativo');
}
function validateCollection(v,n,parent=''){
 if(v?.type!=='FeatureCollection'||!Array.isArray(v.features)||!v.features.length||v.features.length>2000)throw Error('Fuente administrativa incompleta');
 const codes=new Set();
 for(const f of v.features){const p=f.properties;if(!p||!validCode(p.code,n)||!p.code.startsWith(parent)||codes.has(p.code)||typeof p.name!=='string')throw Error('UBIGEO inválido o duplicado');codes.add(p.code);bbox(f.geometry);}
 return v;
}
function makeReq(code,mode,hours,rain,day){
 if(![2,4,6].includes(code?.length)||!validCode(code,code.length))throw Error('Selecciona un departamento, provincia o distrito.');
 if(!['manual','forecast','reanalysis'].includes(mode))throw Error('Para IMERG histórico usa el dominio metropolitano archivado.');
 if(![6,12,24].includes(hours))throw Error('Horizonte inválido');
 const q={ubigeo:code,mode,hours};
 if(mode==='manual'){if(!Number.isFinite(rain)||rain<0||rain>160||rain*hours>500)throw Error('Lluvia 0–160 mm/h; máximo acumulado 500 mm.');q.intensity_mmh=rain;}
 if(mode==='reanalysis'){if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))throw Error('Selecciona una fecha histórica.');q.day=day;}
 return q;
}
if(typeof module!=='undefined'&&module.exports){module.exports={bbox,interior,contains,validateCollection,makeReq};return;}
const fmt=(v,d=1)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('es-PE',{maximumFractionDigits:d,minimumFractionDigits:d}):'—';
const css=document.createElement('style');
css.textContent='.dl56-territory{display:grid;gap:7px;padding:10px;border:1px solid #d6e0e9;border-radius:10px;background:#f4f8fb}.dl56-territory label{display:grid!important;gap:3px}.dl56-territory select{width:100%;font-weight:600}.dl56-territory [hidden]{display:none!important}.dl56-legend{font-size:10px;color:#526478;display:flex;flex-wrap:wrap;gap:6px}.dl56-legend i{display:inline-block;width:19px;border-top:3px solid #b91c1c;vertical-align:middle}.dl56-legend i.p{border-top:2px dashed #dc2626}.dl56-legend i.d{border-top:1px solid #ef4444}.dl56-hud{position:absolute;z-index:11;top:8px;left:12px;right:64px;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;padding:7px;border:1px solid #d3dfe9;border-radius:12px;background:rgba(250,253,255,.96);box-shadow:0 5px 20px #1c385a22;color:#16324e;font:11px/1.25 system-ui;pointer-events:none}.dl56-hud div{min-width:0;border-right:1px solid #dae4ed;padding:2px 7px}.dl56-hud div:nth-child(6){border-right:0}.dl56-hud small{display:block;color:#536779;font-size:10px}.dl56-hud strong{display:block;font-size:16px;font-weight:720;white-space:nowrap;font-variant-numeric:tabular-nums}.dl56-hud footer{grid-column:1/-1;white-space:normal;color:#536779;font-size:9px;padding:1px 7px}.dl53-panel{top:91px!important;max-height:calc(100% - 120px)!important}.dl53-panel .dl53-body>label{min-width:0}.drainlab-target{display:none!important}@media(max-width:700px){.dl56-hud{grid-template-columns:repeat(3,minmax(0,1fr));right:44px;left:7px;gap:2px;padding:4px}.dl56-hud strong{font-size:12px}.dl56-hud small{font-size:8px}.dl56-hud footer{font-size:8px}.dl56-hud div{padding:1px 4px}.dl53-panel{top:112px!important;max-height:calc(100% - 145px)!important}}';
document.head.append(css);
function el(tag,attrs={},txt=''){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')e.className=v;else e.setAttribute(k,v);}e.textContent=txt;return e;}
function mount(st,h){
 const m=st.map,u=st.ui,box=el('section',{class:'dl56-territory'}),hud=el('div',{class:'dl56-hud','aria-live':'polite','aria-label':'Indicadores meteorológicos sobre el mapa'});
 const title=el('strong',{},'Territorio de análisis · Perú'),note=el('div',{class:'dl53-muted',role:'status'},'Cargando departamentos…');
 const make=(title,placeholder)=>{const label=el('label',{},title),s=el('select',{'aria-label':title});s.append(el('option',{value:''},placeholder));label.append(s);box.append(label);return s;};
 box.append(title);const dep=make('Departamento','Seleccionar'),prov=make('Provincia','Todo el departamento'),dist=make('Distrito','Toda la provincia');
 const row=el('div',{class:'dl53-row'}),peru=el('button',{type:'button'},'Ver Perú'),reload=el('button',{type:'button'},'Recargar límites'),toggle=el('input',{type:'checkbox',checked:''}),label=el('label');label.append(toggle,document.createTextNode(' Límites rojos'));row.append(peru,reload,label);box.append(row);
 const legend=el('div',{class:'dl56-legend'});legend.innerHTML='<span><i></i> Departamento</span><span><i class="p"></i> Provincia</span><span><i class="d"></i> Distrito</span>';box.append(legend,note);
 const rainLabel=el('label',{},'Lluvia impuesta (mm/h)'),rain=el('input',{type:'number',min:'0',max:'160',value:'20',step:'1'});rainLabel.append(rain);rainLabel.hidden=true;box.append(rainLabel);
 u.scope.closest('label').after(box);
 const cards=[['Temperatura','°C'],['Humedad relativa','%'],['Viento','km/h'],['Presión','hPa'],['Lluvia prevista','mm'],['Humedad suelo','m³/m³']].map(([name,unit])=>{const d=el('div'),cap=el('small',{},name),val=el('strong',{},'—');d.append(cap,val);hud.append(d);return {val,unit};});
 const foot=el('footer',{},'Selecciona un territorio para consultar meteorología.');hud.append(foot);m.getContainer().append(hud);
 const state={point:null,selected:null,levels:{2:empty(),4:empty(),6:empty()},cache:new Map(),generation:0,dead:false,drawPending:false};
 const options=(select,fc,placeholder)=>{select.replaceChildren(el('option',{value:''},placeholder));for(const f of [...fc.features].sort((a,b)=>a.properties.name.localeCompare(b.properties.name,'es')))select.append(el('option',{value:f.properties.code},f.properties.name));select.disabled=!fc.features.length;};
 function showWeather(v){
   const locs=v?.locations||[],first=locs[0],obs=v?.station_observation||((v?.kind==='station_observation_only')?first:null),c=obs?.current||first?.current;
   const avg=k=>{const a=locs.map(x=>x[k]).filter(x=>typeof x==='number'&&Number.isFinite(x));return a.length?a.reduce((a,b)=>a+b,0)/a.length:null;};
   const values=[c?.temperature_c,c?.humidity_pct,c?.wind_kmh,c?.altimeter_hpa??c?.sea_level_pressure_hpa??c?.surface_pressure_hpa,avg('forecast_or_history_rain_mm'),avg('initial_soil_m3_m3')];
   for(let i=0;i<cards.length;i++)cards[i].val.textContent=typeof values[i]==='number'&&Number.isFinite(values[i])?fmt(values[i],i===5?3:1)+' '+cards[i].unit:'—';
   if(!v){foot.textContent='Sin datos para la selección actual. No se sustituyen valores faltantes.';return;}
   const source=v.provider||'Fuente meteorológica',t=c?.time_utc||v.retrieved_at_utc,when=t?new Date(t).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'}):'sin hora';
   foot.textContent=(state.selected?.properties.name||'Punto de referencia')+' · '+source+' · '+when+(obs?.station?' · Observación '+obs.station+' / '+fmt(obs.distance_km)+' km · presión QNH':' · Meteorología de modelo · presión al nivel del mar')+(v.forecast_available===false?' · Pronóstico no disponible':'')+(locs.length>1?' · Lluvia y suelo: promedio de '+locs.length+' puntos':'')+(v.provider?.includes('MET Norway')?' · CC BY 4.0 · valores derivados por DRAINLAB':'');
 }
 function draw(){
  if(state.dead||!m.isStyleLoaded())return;
  const styles={2:{color:'#b91c1c',width:2.8,minzoom:0},4:{color:'#dc2626',width:1.8,minzoom:0},6:{color:'#ef4444',width:1.1,minzoom:0}};
  for(const n of [2,4,6]){
   const id=ID+'adm'+n,fc=state.levels[n],s=styles[n];
   if(!m.getSource(id))m.addSource(id,{type:'geojson',data:fc});else if(state.last?.[n]!==fc)m.getSource(id).setData(fc);
   if(!m.getLayer(id)){m.addLayer({id,type:'line',source:id,minzoom:n===6?6.5:n===4?5:0,paint:{'line-color':s.color,'line-width':s.width,'line-opacity':.95,...(n===4?{'line-dasharray':[3,1.5]}:{})}});}
   m.setLayoutProperty(id,'visibility',toggle.checked?'visible':'none');
  }
  state.last={...state.levels};
  const sel=ID+'selected',data=state.selected?{type:'FeatureCollection',features:[state.selected]}:empty();
  if(!m.getSource(sel))m.addSource(sel,{type:'geojson',data});else if(state.lastSelected!==state.selected)m.getSource(sel).setData(data);
  state.lastSelected=state.selected;
  if(!m.getLayer(sel+'-fill'))m.addLayer({id:sel+'-fill',type:'fill',source:sel,paint:{'fill-color':'#ef4444','fill-opacity':.045}});
  if(!m.getLayer(sel+'-line'))m.addLayer({id:sel+'-line',type:'line',source:sel,paint:{'line-color':'#991b1b','line-width':3.5,'line-opacity':1}});
  for(const id of [sel+'-fill',sel+'-line'])m.setLayoutProperty(id,'visibility',toggle.checked?'visible':'none');
 }
 function redrawSoon(){if(state.drawPending||state.dead)return;state.drawPending=true;setTimeout(()=>{state.drawPending=false;if(!state.dead){try{draw();}catch(e){note.textContent='No se pudieron dibujar límites: '+e.message;}}},100);}
 async function fetchLevel(n,parent=''){
  const key=n+':'+parent;if(state.cache.has(key))return state.cache.get(key);
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),24000);
  try{const r=await fetch('/api/v8/admin?'+new URLSearchParams({level:n,parent}),{signal:ctl.signal});const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:'No se pudieron consultar límites');const fc=validateCollection(v,n,parent);state.cache.set(key,fc);return fc;}
  finally{clearTimeout(timer);}
 }
 function find(n,code){return state.levels[n].features.find(f=>f.properties.code===code);}
 function selected(f){
  state.selected=f||null;state.point=null;h.clearArea(st);
  st.weatherAbort?.abort();st.weatherAbort=null;
  if(st.abort){st.abort.abort();st.abort=null;u.fcast.disabled=u.run.disabled=u.history.disabled=false;}
  showWeather(null);
  if(f){try{state.point=interior(f.geometry);m.fitBounds(bbox(f.geometry),{padding:{left:Math.min(340,m.getContainer().clientWidth*.37),right:50,top:110,bottom:55},duration:650,maxZoom:14});}catch(e){note.textContent=e.message;}}
  else m.fitBounds(country,{padding:{left:100,right:30,top:90,bottom:20},duration:500,maxZoom:5});
  redrawSoon();if(u.fmode.value==='forecast')h.refreshWeather(st);
 }
 async function setDepartment(code,requestedProvince='',requestedDistrict=''){
  const ticket=++state.generation;dep.value=code;state.levels[4]=empty();state.levels[6]=empty();state.allDistricts=empty();options(prov,state.levels[4],'Toda la provincia');options(dist,state.levels[6],'Todo el distrito');selected(find(2,code));
  if(!code){note.textContent='Selecciona un departamento';return;}
  note.textContent='Cargando provincias…';
  try{const fc=await fetchLevel(4,code);if(ticket!==state.generation||state.dead)return;state.levels[4]=fc;options(prov,fc,'Todo el departamento');note.textContent=fc.features.length+' provincias · INDECI / límites referenciales';redrawSoon();try{const districts=await fetchLevel(6,code);if(ticket!==state.generation||state.dead)return;state.allDistricts=districts;state.levels[6]=districts;note.textContent=fc.features.length+' provincias · '+districts.features.length+' distritos · INDECI';redrawSoon();}catch(e){if(ticket===state.generation)note.textContent+=' · Distritos: '+e.message;}if(requestedProvince&&find(4,requestedProvince))await setProvince(requestedProvince,requestedDistrict);}
  catch(e){if(ticket===state.generation)note.textContent='Provincias no disponibles: '+e.message;}
 }
 async function setProvince(code,requestedDistrict=''){
  const ticket=++state.generation;prov.value=code;state.levels[6]=state.allDistricts||empty();options(dist,empty(),'Toda la provincia');selected(code?find(4,code):find(2,dep.value));
  if(!code){note.textContent='Departamento seleccionado';return;}
  note.textContent='Cargando distritos…';
  try{const fc=await fetchLevel(6,code);if(ticket!==state.generation||state.dead)return;if(!state.allDistricts?.features.length)state.levels[6]=fc;options(dist,fc,'Toda la provincia');note.textContent=fc.features.length+' distritos · INDECI / límites referenciales';redrawSoon();if(requestedDistrict&&find(6,requestedDistrict)){dist.value=requestedDistrict;selected(find(6,requestedDistrict));}}
  catch(e){if(ticket===state.generation)note.textContent='Distritos no disponibles: '+e.message;}
 }
 async function start(){
  const ticket=++state.generation;note.textContent='Consultando departamentos…';try{const fc=await fetchLevel(2);if(ticket!==state.generation||state.dead)return;state.levels[2]=fc;options(dep,fc,'Seleccionar departamento');note.textContent=fc.features.length+' departamentos y Callao · INDECI / límites referenciales';redrawSoon();}
  catch(e){if(ticket===state.generation)note.textContent='Límites no disponibles: '+e.message+' · pulse Recargar límites.';}
 }
 function scopeChanged(){
  const admin=u.scope.value==='admin';box.hidden=!admin;
  for(const key of ['province','center'])u[key].hidden=admin||u.scope.value!=='local';
  u.lon.closest('.dl53-grid').hidden=admin||u.scope.value!=='local';
  if(admin)note.textContent=state.selected?state.selected.properties.name+' · UBIGEO '+state.selected.properties.code:'Selecciona el territorio en los menús o en el mapa.';
  modeChanged();
 }
 function modeChanged(){
  rainLabel.hidden=u.fmode.value!=='manual'||u.scope.value!=='admin';
  if(u.fmode.value!=='forecast'){st.weatherAbort?.abort();st.weatherAbort=null;showWeather(null);}
 }
 async function run(){
  const code=state.selected?.properties.code;let req;try{req=makeReq(code,u.fmode.value,Number(u.fhours.value),Number(rain.value),u.day.value);}catch(e){h.msg(st,e.message,true);return;}
  h.stop(st);st.abort?.abort();const ctl=new AbortController();st.abort=ctl;
  u.fcast.disabled=u.run.disabled=u.history.disabled=true;h.msg(st,'Obteniendo DEM y calculando '+state.selected.properties.name+'…');
  const timer=setTimeout(()=>ctl.abort(),115000);
  try{const r=await fetch('/api/v8/area/scenario',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req),signal:ctl.signal});const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:JSON.stringify(v.detail));if(st.abort!==ctl||state.selected?.properties.code!==code)return;
   h.setData(st,h.normalize(v),'admin',true);st.weatherAbort?.abort();st.weatherAbort=null;showWeather(v.weather);u.weather.textContent=h.formatWeather(v.weather);u.warning.textContent=v.warning+' · resolución '+v.cell_m+' m · altitud '+fmt(v.min_elevation_m,0)+'–'+fmt(v.max_elevation_m,0)+' m · '+v.dem_tile_count+' teselas DEM';for(const id of [ID+'adm2',ID+'adm4',ID+'adm6',ID+'selected-line'])if(m.getLayer(id))m.moveLayer(id);
  }catch(e){if(st.abort===ctl)h.msg(st,ctl.signal.aborted?'Tiempo límite de cálculo alcanzado; no se generaron datos ficticios.':'No se completó el cálculo: '+e.message,true);}
  finally{clearTimeout(timer);if(st.abort===ctl){st.abort=null;u.fcast.disabled=u.run.disabled=u.history.disabled=false;}}
 }
 dep.onchange=()=>setDepartment(dep.value);prov.onchange=()=>setProvince(prov.value);dist.onchange=()=>selected(dist.value?find(6,dist.value):find(4,prov.value));peru.onclick=()=>{dep.value='';setDepartment('');};reload.onclick=()=>{state.cache.clear();start();};toggle.onchange=()=>draw();
 m.on('click',e=>{if(u.scope.value!=='admin'||!toggle.checked)return;const p=[e.lngLat.lng,e.lngLat.lat];for(const n of [6,4,2]){const f=state.levels[n].features.find(x=>{const g=x.geometry,ps=g.type==='Polygon'?[g.coordinates]:g.coordinates;return ps.some(poly=>contains(poly[0],p)&&!poly.slice(1).some(r=>contains(r,p)));});if(!f)continue;const c=f.properties.code;if(n===2)setDepartment(c);else if(n===4)setProvince(c);else{if(prov.value!==c.slice(0,4)){setProvince(c.slice(0,4),c);}else{dist.value=c;selected(f);}}break;}});
 m.on('styledata',()=>{if(!m.getSource(ID+'adm2')||!m.getSource(ID+'selected'))redrawSoon();});
 m.on('remove',()=>{state.dead=true;state.generation++;});
 u.relief.disabled=false;scopeChanged();h.setTerrain(st,true);st.last3d=true;m.fitBounds(country,{padding:{top:95,left:70,right:30,bottom:30},duration:0,maxZoom:5});start();
 return {get point(){return state.point;},showWeather,scopeChanged,modeChanged,run};
}
window.DrainlabTerritory={mount};
})();