/* DRAINLAB 0.53: metropolitan lab, blue water, independent impact and satellite masks.
   No fabricated historical frames. Render interpolation does not change the solver. */
(function(){
'use strict';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
function decode(b64,n,wide=true){
 const s=atob(b64),stride=wide?2:1;if(s.length!==n*stride)throw Error('Dimensión de raster inválida');
 const out=new Float32Array(n);for(let i=0;i<n;i++)out[i]=wide?(s.charCodeAt(i*2)+256*s.charCodeAt(i*2+1))/1000:s.charCodeAt(i);return out;
}
function frameAt(d,h){
 const ts=d.times_h;if(ts.length===1)return [d.frames[0],d.frames[0],0];
 h=clamp(h,ts[0],ts.at(-1));let i=0;while(i<ts.length-2&&ts[i+1]<h)i++;
 return [d.frames[i],d.frames[i+1],(h-ts[i])/(ts[i+1]-ts[i])];
}
function blend(d,h,out){
 const [a,b,t]=frameAt(d,h);for(let i=0;i<a.length;i++)out[i]=a[i]+(b[i]-a[i])*t;return out;
}
function measures(a,cell,threshold){
 let wet=0,high=0,max=0,vol=0;for(const x of a){if(x>=.05-1e-7)wet++;if(x>=threshold-1e-7)high++;max=Math.max(max,x);vol+=x;}
 return {wet:wet*cell*cell/1e6,high:high*cell*cell/1e6,max,vol:vol*cell*cell};
}
function waterRGBA(depth,ripple=0){
 if(depth<.02-1e-7)return [0,0,0,0];const q=clamp(Math.log1p(depth*7)/Math.log(15),0,1);
 return [Math.round(clamp(38-28*q+ripple,0,255)),Math.round(clamp(170-102*q+ripple,0,255)),Math.round(clamp(220-58*q+ripple,0,255)),Math.round(110+115*q)];
}
function normalize(r){
 const n=r.shape?.[0]*r.shape?.[1];if(!Number.isInteger(n)||n<4||n>100000||r.cell_m<=0||!Array.isArray(r.corners)||r.corners.length!==4||!r.corners.every(p=>p.length===2&&p.every(Number.isFinite))||!Array.isArray(r.frames)||!r.frames.length||r.frames.length!==r.times_h?.length||!r.times_h.every((t,i)=>Number.isFinite(t)&&(i===0||t>r.times_h[i-1])))throw Error('Contrato territorial inválido');
 return {...r,frames:r.frames.map(x=>decode(x,n)),observed:r.observed?decode(r.observed,n,false):null,aiFrames:r.ai?.status==="experimental_shadow"?{ai:decode(r.ai.final_ai_frame,n),reference:decode(r.ai.final_reference_frame,n)}:null};
}
if(typeof module!=='undefined'&&module.exports){module.exports={decode,frameAt,blend,measures,waterRGBA,normalize};return;}
const bridge=window.DrainlabMap;if(!bridge)return;
const previous={init:bridge.init.bind(bridge),paint:bridge.paint.bind(bridge),select:bridge.select.bind(bridge)};
const states=new WeakMap(), ID='dl53', BOUNDS=[-80.721,-5.262,-80.568,-5.119];
const fmt=(n,d=2)=>Number(n).toLocaleString('es-PE',{minimumFractionDigits:d,maximumFractionDigits:d});
const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
let autoStarted=false;
const css=document.createElement('style');
css.textContent='.dl53-panel{position:absolute;z-index:12;top:62px;left:12px;width:min(320px,calc(100% - 28px));max-height:calc(100% - 180px);overflow:auto;border:1px solid #d4e0ea;border-radius:14px;background:rgba(250,253,255,.97);box-shadow:0 8px 32px #0c29452b;color:#172f48;font:12px/1.45 system-ui,sans-serif;pointer-events:auto}.dl53-panel [hidden]{display:none!important}.dl53-panel summary{cursor:pointer;padding:12px 14px;font-weight:750;color:#123b62;list-style:none}.dl53-panel summary::after{content:"▾";float:right}.dl53-panel:not([open]) summary::after{content:"▸"}.dl53-body{padding:0 13px 12px;display:grid;gap:9px}.dl53-panel button,.dl53-panel select,.dl53-panel input[type=number],.dl53-panel input[type=date]{min-width:0;border:1px solid #c9d8e3;border-radius:7px;background:#fff;color:#173954;padding:6px 8px;font:inherit}.dl53-panel button{cursor:pointer;font-weight:650}.dl53-panel button:disabled{opacity:.55;cursor:wait}.dl53-panel .primary{background:#0b69a5;color:white;border-color:#0b69a5}.dl53-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.dl53-row>*{min-width:0}.dl53-panel label{display:flex;gap:5px;align-items:center}.dl53-panel input[type=range]{width:100%;accent-color:#0b69a5}.dl53-panel input[type=checkbox]{accent-color:#0874af}.dl53-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}.dl53-grid label{display:grid;gap:3px}.dl53-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px}.dl53-metrics div{background:#edf5fb;border-radius:8px;padding:6px}.dl53-metrics strong{display:block;color:#0e4777;font-size:14px}.dl53-muted{font-size:10px;color:#50667c}.dl53-status{color:#0b4770;font-weight:650}.dl53-error{color:#a32727!important}.dl53-legend{display:flex;align-items:center;gap:6px;font-size:10px}.dl53-swatch{width:65px;height:7px;border-radius:7px;background:linear-gradient(90deg,#29a6dc,#1c80bc,#083e88)}@media(max-width:700px){.dl53-panel{width:min(290px,calc(100% - 28px));max-height:55%}}';
document.head.append(css);
function el(tag,attrs={},content=''){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else e.setAttribute(k,v);}if(content)e.textContent=content;return e;}
function msg(st,s,error=false){st.ui.status.textContent=s;st.ui.status.classList.toggle('dl53-error',error);}
function stop(st){st.playing=false;cancelAnimationFrame(st.raf);st.raf=0;st.ui.play.textContent='▶ Reproducir';}
function setLayers(st){
 const m=st.map;for(const [name,shown] of [['water',st.ui.water.checked],['impact',st.ui.impact.checked],['observed',st.ui.obs.checked&&!!st.data?.observed]]){if(m.getLayer(ID+'-'+name))m.setLayoutProperty(ID+'-'+name,'visibility',shown?'visible':'none');}
}
function clearSources(st){
 const m=st.map;for(const k of ['water','impact','observed']){const id=ID+'-'+k;if(m.getLayer(id))m.removeLayer(id);if(m.getSource(id))m.removeSource(id);}
 st.attached=null;
}
function setTerrain(st,on){
 const m=st.map;
 try{
  if(on){
   if(!m.getSource(ID+'-dem'))m.addSource(ID+'-dem',{type:'raster-dem',tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],tileSize:256,encoding:'terrarium',minzoom:0,maxzoom:15,attribution:'Relieve: Mapzen/AWS Terrain Tiles · https://github.com/tilezen/joerd/blob/master/docs/attribution.md'});
   m.setTerrain({source:ID+'-dem',exaggeration:1.0});
   if(m.getLayer('edificios'))m.setLayoutProperty('edificios','visibility','visible');
   m.easeTo({pitch:58,bearing:-18,duration:reduced?0:650});
  }else{
   if(m.getTerrain?.()?.source===ID+'-dem')m.setTerrain(null);
   if(m.getLayer('edificios'))m.setLayoutProperty('edificios','visibility','none');
   m.easeTo({pitch:0,bearing:0,duration:reduced?0:450});
  }
  st.relief=on;st.ui.relief.textContent=on?'Relieve 3D ✓':'Relieve 3D';st.urban?.layers();if(st.data)render(st);
 }catch(e){st.relief=false;st.ui.relief.textContent='Relieve 3D';msg(st,'No se pudo activar el relieve: '+e.message,true);}
}
function fit(st){
 if(!st.data)return;const c=st.data.corners,x=c.map(p=>p[0]),y=c.map(p=>p[1]);
 st.map.fitBounds([[Math.min(...x),Math.min(...y)],[Math.max(...x),Math.max(...y)]],{padding:{top:100,bottom:45,left:Math.min(335,st.map.getContainer().clientWidth*.38),right:35},maxZoom:16,duration:reduced?0:700});
}
function attach(st){
 if(!st.data)return false;
 const m=st.map,d=st.data;if(st.attached===d&&['water','impact','observed'].every(k=>m.getSource(ID+'-'+k)&&m.getLayer(ID+'-'+k)))return true;
 if(!m.isStyleLoaded())return false;
 clearSources(st);const [rows,cols]=d.shape;st.depth=new Float32Array(rows*cols);
 for(const k of ['water','impact','observed']){
  const c=document.createElement('canvas');c.width=cols;c.height=rows;st.canvases[k]=c;const id=ID+'-'+k;
  m.addSource(id,{type:'canvas',canvas:c,coordinates:d.corners,animate:true});
  const before=m.getLayer('edificios')?'edificios':undefined;
  m.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':1,'raster-fade-duration':0,'raster-resampling':k==='water'?'linear':'nearest'}},before);
 }
 st.attached=d;setLayers(st);return true;
}
function render(st,t=performance.now()){
 const d=st.data;if(!d)return;const [rows,cols]=d.shape; if(!st.depth||st.depth.length!==rows*cols)st.depth=new Float32Array(rows*cols);const attached=attach(st);const depth=st.aiView&&d.aiFrames?.[st.aiView]?d.aiFrames[st.aiView]:blend(d,st.hour,st.depth),th=Number(st.ui.threshold.value);
 const pixels={};for(const k of ['water','impact','observed']){if(!st.canvases[k]||st.canvases[k].width!==cols||st.canvases[k].height!==rows){st.canvases[k]=document.createElement('canvas');st.canvases[k].width=cols;st.canvases[k].height=rows;}const ctx=st.canvases[k].getContext('2d');pixels[k]={ctx,img:ctx.createImageData(cols,rows)};}
 const a=pixels.water.img.data,b=pixels.impact.img.data,c=pixels.observed.img.data;
 for(let i=0;i<depth.length;i++){
  const z=depth[i],x=i%cols,y=Math.floor(i/cols),j=4*i;
  const ripple=st.playing&&!reduced?5*Math.sin(x*.82+y*.53+t*.006)+3*Math.sin(x*.4-y*.95+t*.004):0;
  const rgba=waterRGBA(z,ripple);a[j]=rgba[0];a[j+1]=rgba[1];a[j+2]=rgba[2];a[j+3]=rgba[3];
  if(z>=th-1e-7){b[j]=255;b[j+1]=z>=.5?76:163;b[j+2]=z>=.5?50:42;b[j+3]=150;}
  if(d.observed?.[i]){c[j]=201;c[j+1]=64;c[j+2]=255;c[j+3]=180;}
 }
 for(const k of Object.keys(pixels)){const p=pixels[k];p.ctx.putImageData(p.img,0,0);if(attached)st.map.getSource(ID+'-'+k)?.play?.();}
 const preview=st.ui.preview,pc=preview.getContext('2d');pc.clearRect(0,0,preview.width,preview.height);pc.fillStyle='#dbe6e8';pc.fillRect(0,0,preview.width,preview.height);pc.imageSmoothingEnabled=true;for(const [k,visible] of [['water',st.ui.water.checked],['impact',st.ui.impact.checked],['observed',st.ui.obs.checked]])if(visible)pc.drawImage(st.canvases[k],0,0,preview.width,preview.height);
 st.ui.previewnote.textContent=attached?'Malla calculada · vista auxiliar':'Malla calculada · mapa pendiente de cargar';if(!attached)st.ui.preview.closest('details').open=true;
 clearTimeout(st.sleep);st.sleep=setTimeout(()=>{if(!st.playing)for(const k of Object.keys(pixels))st.map.getSource(ID+'-'+k)?.pause?.();},180);
 if(attached){setLayers(st);st.map.triggerRepaint();}st.urban?.update(d,depth);
 const q=measures(depth,d.cell_m,th);st.ui.wet.textContent=fmt(q.wet)+' km²';st.ui.high.textContent=fmt(q.high)+' km²';st.ui.max.textContent=fmt(q.max)+' m';st.ui.seek.value=st.hour;
 st.ui.clock.textContent=st.aiView?(st.aiView==='ai'?'IA CNN-GRU · comparación cerrada a 6 h':'Física cerrada de referencia · 6 h'):d.start_utc?new Date(Date.parse(d.start_utc)+st.hour*3600000).toLocaleString('es-PE',{timeZone:'America/Lima',dateStyle:'short',timeStyle:'short'})+' · '+fmt(st.hour,1)+' / '+fmt(d.times_h.at(-1),0)+' h (Perú)':d.kind==='historical'?'Campo final · '+d.event:'t = '+fmt(st.hour,2)+' / '+fmt(d.times_h.at(-1),1)+' h';
}
function play(st){
 if(!st.data||st.data.frames.length<2)return;
 if(st.aiView){st.aiView=null;st.ui.aiselect.value='timeline';}
 if(st.playing){stop(st);render(st);return;}
 if(st.hour>=st.data.times_h.at(-1))st.hour=st.data.times_h[0];
 st.playing=true;st.ui.play.textContent='Ⅱ Pausar';let last=performance.now(),draw=0;
 function tick(t){
  if(!st.playing||!st.data)return;
  const dt=clamp(t-last,0,150);last=t;st.hour=Math.min(st.data.times_h.at(-1),st.hour+dt/8000*Number(st.ui.speed.value));
  if(t-draw>=80||st.hour>=st.data.times_h.at(-1)){render(st,t);draw=t;}
  if(st.hour>=st.data.times_h.at(-1)){stop(st);render(st,t);return;}
  st.raf=requestAnimationFrame(tick);
 }
 st.raf=requestAnimationFrame(tick);
}
function clearArea(st){
 st.urban?.dispose();stop(st);clearSources(st);st.data=null;st.mode='none';st.aiView=null;st.ui.aiselect.disabled=true;st.ui.seek.disabled=true;st.ui.play.disabled=true;st.ui.clock.textContent='Sin escenario para el territorio actual';st.ui.wet.textContent=st.ui.high.textContent=st.ui.max.textContent='—';st.ui.preview.getContext('2d').clearRect(0,0,st.ui.preview.width,st.ui.preview.height);st.ui.previewnote.textContent='Sin resultado';st.ui.warning.textContent='Seleccione y ejecute un escenario territorial.';for(const id of ['drainlab-depth-fill','drainlab-depth-3d','drainlab-depth-outline'])if(st.map.getLayer(id))st.map.setLayoutProperty(id,'visibility','none');
}
function setData(st,d,mode,animate=false){
 stop(st);clearSources(st);st.canvases={};st.depth=null;st.data=d;st.mode=mode;st.aiView=null;st.ui.aiselect.value='timeline';st.ui.aiselect.disabled=!d.aiFrames;st.ui.aistatus.textContent=d.ai?.status==='experimental_shadow'?'CNN-GRU ejecutada con pesos congelados. Comparar campos finales (no pronóstico operacional).':d.ai?.reason||'IA local: seleccione 6 horas y terreno archivado.';st.hour=d.kind==='historical'?d.times_h.at(-1):d.times_h[0];
 st.ui.seek.min=d.times_h[0];st.ui.seek.max=d.times_h.at(-1);st.ui.seek.step='0.01';st.ui.seek.disabled=d.frames.length<2;st.ui.play.disabled=d.frames.length<2;
 st.ui.obs.disabled=!d.observed;st.ui.obs.checked=false;st.ui.warning.textContent=d.warning;
 st.ui.title.textContent=(d.kind==='forecast'?'Predicción pluvial · ':d.kind==='historical_reconstruction'?'Reconstrucción por fecha · ':'')+(mode==='admin'?d.name+' · '+fmt(d.area_km2,1)+' km²':mode==='metro'?'Piura metropolitana · '+fmt(d.area_km2,1)+' km²':mode==='urban'?'Área urbana '+fmt(d.area_km2,2)+' km² · 30 m':mode==='forecast-local'?'Detalle experimental de 30 m':'Detalle local · SWE');
 st.ui.local.textContent=mode==='local'?'Modo de detalle activo':'Volver al detalle local anterior';st.ui.relief.disabled=false;
 for(const id of ['drainlab-depth-fill','drainlab-depth-3d','drainlab-depth-outline'])if(st.map.getLayer(id))st.map.setLayoutProperty(id,'visibility','none');
 render(st);fit(st);msg(st,d.kind==='historical'?'Resultado histórico final cargado':d.kind==='forecast'?'Predicción condicional cargada · '+d.shape[0]*d.shape[1]+' celdas':d.kind==='historical_reconstruction'?'Reconstrucción meteorológica cargada · '+d.shape[0]*d.shape[1]+' celdas':'Cálculo físico cargado · '+d.shape[0]*d.shape[1]+' celdas · '+d.cell_m+' m');
 if(animate&&!reduced&&d.frames.length>1)play(st);
}
async function load(st,history){
 stop(st);st.abort?.abort();const ctl=new AbortController();st.abort=ctl;const intensity=Number(st.ui.rain.value),hours=Number(st.ui.duration.value);
 if(!history&&(!Number.isFinite(intensity)||intensity<0||intensity>160||intensity*hours>500)){st.abort=null;msg(st,'Ingrese 0–160 mm/h y máximo 500 mm acumulados.',true);return;}
 st.ui.run.disabled=true;st.ui.history.disabled=true;st.ui.fcast.disabled=true;const deadline=setTimeout(()=>ctl.abort('timeout'),115000);msg(st,history?'Cargando reconstrucción archivada…':'Calculando toda la malla metropolitana…');
 try{
  const path='/api/v6/metro/'+(history?'history/'+history:'scenario');
  const r=await fetch(path,history?{signal:ctl.signal}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({intensity_mmh:intensity,hours}),signal:ctl.signal});
  const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:JSON.stringify(v.detail));
  if(st.abort!==ctl)return;setData(st,normalize(v),'metro',!history);
 }catch(e){if(st.abort===ctl)msg(st,ctl.signal.aborted?'Solicitud interrumpida o tiempo agotado. Reintente; no se inventaron resultados.':'No se completó el cálculo: '+e.message,true);}
 finally{clearTimeout(deadline);if(st.abort===ctl){st.abort=null;st.ui.run.disabled=false;st.ui.history.disabled=false;st.ui.fcast.disabled=false;}}
}
const capitals={"Piura":[-80.632,-5.194],"Sullana":[-80.685,-4.903],"Paita":[-81.114,-5.089],"Talara":[-81.271,-4.578],"Sechura":[-80.822,-5.557],"Morropón (Chulucanas)":[-80.162,-5.096],"Ayabaca":[-79.714,-4.64],"Huancabamba":[-79.45,-5.239]};
function locationOf(st){
 const lon=Number(st.ui.lon.value),lat=Number(st.ui.lat.value);
 if(!st.ui.lon.value.trim()||!st.ui.lat.value.trim()||!Number.isFinite(lon)||!Number.isFinite(lat)||lon < -82||lon > -78||lat < -7||lat > -3)throw Error('Seleccione coordenadas válidas dentro de la ventana regional.');
 return {lon,lat};
}
function formatWeather(w){
 if(!w?.locations?.length)return 'Sin meteorología disponible.';
 const a=w.locations,one=a[0],c=one.current;
 const value=(x,s)=>x===null||x===undefined||!Number.isFinite(Number(x))?'sin dato':fmt(x,1)+' '+s;
 const temps=a.map(x=>x.current?.temperature_c).filter(x=>typeof x==='number'&&Number.isFinite(x));
 const rain=a.map(x=>x.forecast_or_history_rain_mm).filter(x=>typeof x==='number'&&Number.isFinite(x));
 const mean=xs=>xs.length?xs.reduce((s,x)=>s+x,0)/xs.length:null;
 let lines=[w.provider||'Fuente meteorológica'];
 if(w.kind==='station_observation_only')lines.push('Estación '+one.station+' · distancia '+value(one.distance_km,'km')+' · solo observación; pronóstico no disponible.');
 if(c){lines.push('Temperatura '+value(mean(temps),'°C')+' · HR '+value(c.humidity_pct,'%')+' · viento '+value(c.wind_kmh,'km/h'));lines.push('Presión '+value(c.surface_pressure_hpa,'hPa')+' · precip. actual '+value(c.precipitation_mm,'mm'));if(c.altimeter_hpa!=null)lines.push('QNH '+value(c.altimeter_hpa,'hPa'));if(c.sea_level_pressure_hpa!=null)lines.push('Presión nivel del mar '+value(c.sea_level_pressure_hpa,'hPa'));lines.push('Hora de referencia: '+new Date(c.time_utc).toLocaleString('es-PE',{timeZone:'America/Lima'}));}
 else lines.push('Temperatura actual: no disponible para esta fuente/fecha.');
 lines.push('Humedad de suelo inicial '+value(one.initial_soil_m3_m3,'m³/m³')+' · lluvia previa '+value(one.antecedent_rain_mm,'mm'));
 lines.push('Precipitación del horizonte '+value(mean(rain),'mm')+(a.length>1?' · promedio de '+a.length+' puntos':''));
 if(w.retrieved_at_utc)lines.push('Consulta '+new Date(w.retrieved_at_utc).toLocaleString('es-PE',{timeZone:'America/Lima'}));
 if(w.forecast_available===false)lines.push('Pronóstico bloqueado: '+(w.forecast_error||'fuente no disponible'));else lines.push('Precipitación: entrada hidráulica. Humedad: proxy de infiltración. Temperatura, HR, viento y presión: contexto.');if(w.warning)lines.push(w.warning);
 return lines.join('\n');
}
async function refreshWeather(st){
 st.weatherAbort?.abort();const ctl=new AbortController();st.weatherAbort=ctl;
 if(st.ui.fmode.value!=='forecast'){st.ui.weather.textContent='Modo histórico o manual; no se muestra clima actual como histórico.';st.territory?.showWeather(null);return;}
 try{
  const p=st.ui.scope.value==='admin'?st.territory?.point:st.ui.scope.value==='metro'?{lon:-80.632,lat:-5.194}:locationOf(st),hours=Number(st.ui.fhours.value);if(!p){st.ui.weather.textContent='Seleccione un territorio';st.territory?.showWeather(null);return;}
  st.ui.weather.textContent='Consultando meteorología de referencia…';
  const deadline=setTimeout(()=>ctl.abort(),22000);
  try{const r=await fetch('/api/v7/weather?'+new URLSearchParams({...p,hours}),{signal:ctl.signal});const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:'Meteorología no disponible');if(st.weatherAbort===ctl){st.ui.weather.textContent=formatWeather(v)+(v.kind==='station_observation_only'?'':'\nPunto de referencia, no observación de estación.');st.territory?.showWeather(v);}}
  finally{clearTimeout(deadline);}
 }catch(e){if(st.weatherAbort===ctl){st.ui.weather.textContent='Meteorología no disponible: '+e.message;st.territory?.showWeather(null);}}
}
async function archiveDates(st){
 if(st.archiveLoaded)return;
 try{const r=await fetch('/api/v7/history/dates');if(!r.ok)throw Error('Catálogo no disponible');const v=await r.json();if(!Array.isArray(v.dates))throw Error('Catálogo inválido');
 st.ui.archive.replaceChildren();for(const d of v.dates){if(/^\d{4}-\d{2}-\d{2}$/.test(d))st.ui.archive.append(el('option',{value:d},d));}
 st.ui.archive.value=v.dates.includes('2017-03-27')?'2017-03-27':v.dates.at(-1);st.archiveLoaded=true;
 st.ui.archiveNote.textContent=v.dates.length+' fechas con 24 h previas + 24 h de precipitación completas (UTC−5).';
 }catch(e){st.ui.archiveNote.textContent=e.message;}
}
function modeChanged(st){
 const m=st.ui.fmode.value;
 st.territory?.modeChanged();
 st.ui.archive.hidden=m!=='imerg';st.ui.day.hidden=m!=='reanalysis';st.ui.archiveNote.hidden=m!=='imerg';
 st.ui.dateLabel.hidden=m==='forecast'||m==='manual';st.ui.fhours.disabled=false;
 st.ui.fcast.textContent=m==='forecast'?'Predecir inundación':m==='manual'?'Simular territorio':'Reconstruir inundación por fecha';
 st.ui.weather.textContent=m==='forecast'?'Consulte la meteorología de referencia.':'Fecha histórica: los datos disponibles se consultarán al calcular.';
 if(m==='imerg')archiveDates(st);if(m==='forecast')refreshWeather(st);
}
function scopeChanged(st){
 const local=st.ui.scope.value==='local';st.territory?.scopeChanged();
 for(const k of ['province','lon','lat','center'])st.ui[k].disabled=!local;
 st.ui.scopeNote.textContent=st.ui.scope.value==='admin'?'Selecciona departamento, provincia o distrito. La malla se adapta a la extensión.':local?'Modo de investigación de detalle: 576 celdas de 30 m. Para áreas completas usa Territorio administrativo.':'Malla metropolitana de 90 m, 259 km². No cubre toda la provincia ni el departamento.';
 if(st.ui.fmode.value==='manual'&&st.ui.scope.value!=='admin'){st.ui.fmode.value='forecast';modeChanged(st);}if(st.ui.fmode.value==='forecast')refreshWeather(st);
}
async function loadForecast(st){
 if(st.ui.scope.value==='admin'){return st.territory?.run();}
 if(st.ui.fmode.value==='manual'){msg(st,'La simulación manual territorial requiere un UBIGEO.',true);return;}
 stop(st);st.abort?.abort();const ctl=new AbortController();st.abort=ctl;
 const deadline=setTimeout(()=>ctl.abort('timeout'),115000);
 st.ui.run.disabled=st.ui.history.disabled=st.ui.fcast.disabled=true;
 try{
  const mode=st.ui.fmode.value,scope=st.ui.scope.value;
  const p=scope==='local'?locationOf(st):{lon:-80.632,lat:-5.194};
  const req={mode,scope,...p,hours:Number(st.ui.fhours.value)};
  if(mode!=='forecast'){req.day=mode==='imerg'?st.ui.archive.value:st.ui.day.value;if(!req.day)throw Error('Seleccione una fecha disponible');}
  msg(st,mode==='forecast'?'Adquiriendo pronóstico y calculando evolución hidráulica…':'Leyendo precipitación fechada y reconstruyendo inundación…');
  const r=await fetch('/api/v7/forecast/scenario',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req),signal:ctl.signal});const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:Array.isArray(v.detail)?v.detail.map(x=>x.msg).join('; '):'Error del motor');
  if(st.abort!==ctl)return;
  /* national terrain persists at every scale */
  setData(st,normalize(v),scope==='metro'?'metro':'forecast-local',true);
  st.weatherAbort?.abort();st.weatherAbort=null;st.ui.weather.textContent=formatWeather(v.weather);st.territory?.showWeather(v.weather);
  st.ui.warning.textContent=v.warning+' '+(v.soil_assumption||'');
 }catch(e){if(st.abort===ctl)msg(st,ctl.signal.aborted?'Tiempo agotado; no se reemplazaron datos faltantes.':'Cálculo no completado: '+e.message,true);}
 finally{clearTimeout(deadline);if(st.abort===ctl){st.abort=null;st.ui.run.disabled=st.ui.history.disabled=st.ui.fcast.disabled=false;}}
}
function localData(geo){
 const f=geo?.features;if(!f?.length||f.length!==576||!f.every(x=>x.properties.id.startsWith('CELL-')))return null;
 const a=f[0].geometry.coordinates[0],b=f[23].geometry.coordinates[0],c=f[575].geometry.coordinates[0],d=f[552].geometry.coordinates[0],n=f[0].properties.serie_m?.length??1;
 const frames=Array.from({length:n},(_,i)=>Float32Array.from(f,x=>n===1?x.properties.profundidad_m:x.properties.serie_m[i]));
 if(frames.some(a=>a.some(x=>!Number.isFinite(x)||x<0)))return null;
 return {kind:'local',shape:[24,24],cell_m:30,corners:[a[0],b[1],c[2],d[3]],frames,times_h:Array.from({length:n},(_,i)=>i*.5),warning:'SWE local · 720 × 720 m. Agua interpolada visualmente; no validación operativa.'};
}
function mount(map){
 if(states.has(map))return states.get(map);const st={map,mode:'none',canvases:{},data:null,local:null,localId:null,hour:0,raf:0,playing:false,relief:false,lastHour:null,last3d:false};states.set(map,st);
 const panel=el('details',{class:'dl53-panel',open:''}),summary=el('summary',{},'DRAINLAB · Perú 3D · v0.57'),body=el('div',{class:'dl53-body'});
 body.innerHTML='<strong data-k="title">DRAINLAB · Predicción pluvial experimental</strong><div class="dl53-grid"><label>Modalidad<select data-k="fmode"><option value="forecast" selected>Predicción futura</option><option value="manual">Simulación territorial</option><option value="imerg">Histórico NASA IMERG</option><option value="reanalysis">Histórico reanálisis</option></select></label><label>Horizonte<select data-k="fhours"><option value="6">6 h</option><option value="12">12 h</option><option value="24">24 h</option></select></label></div><label>Dominio<select data-k="scope"><option value="admin" selected>Territorio administrativo</option><option value="metro">Piura metropolitana · histórico</option><option value="local">Detalle local de investigación</option></select></label><select data-k="province" aria-label="Provincia, capital referencial" disabled><option value="Piura">Piura</option><option value="Sullana">Sullana</option><option value="Paita">Paita</option><option value="Talara">Talara</option><option value="Sechura">Sechura</option><option value="Morropón (Chulucanas)">Morropón (Chulucanas)</option><option value="Ayabaca">Ayabaca</option><option value="Huancabamba">Huancabamba</option><option value="custom">Coordenadas propias</option></select><div class="dl53-grid"><label>Longitud<input data-k="lon" type="number" step="0.0001" value="-80.632" disabled></label><label>Latitud<input data-k="lat" type="number" step="0.0001" value="-5.194" disabled></label></div><button data-k="center" disabled>Usar centro del mapa</button><div data-k="scopeNote" class="dl53-muted">Selecciona un territorio en el mapa o en los menús.</div><label data-k="dateLabel" hidden>Fecha histórica (Perú)</label><select data-k="archive" hidden aria-label="Fecha IMERG"></select><input data-k="day" type="date" hidden aria-label="Fecha del reanálisis"><div data-k="archiveNote" class="dl53-muted" hidden></div><button class="primary" data-k="fcast">Predecir inundación</button><button data-k="refresh">Actualizar meteorología</button><div data-k="weather" class="dl53-muted" style="white-space:pre-wrap;background:#edf5fb;padding:8px;border-radius:7px">Consultando datos al cargar el panel…</div><label>Comparación de IA<select data-k="aiselect" disabled><option value="timeline">Secuencia física principal</option><option value="reference">Física cerrada (6 h)</option><option value="ai">CNN-GRU residual (6 h)</option></select></label><div data-k="aistatus" class="dl53-muted">IA experimental: 6 h en malla archivada de 30 m.</div><details><summary>Simulación manual y mapas observados</summary><div class="dl53-grid"><label>Lluvia (mm/h)<input data-k="rain" type="number" min="0" max="160" value="82"></label><label>Duración<select data-k="duration"><option value="1">1 hora</option><option value="3">3 horas</option><option value="6">6 horas</option><option value="12">12 horas</option><option value="24">24 horas</option></select></label></div><button data-k="run" class="primary">Simular toda Piura metropolitana</button><div class="dl53-row"><select data-k="history" aria-label="Reconstrucciones históricas"><option value="">Histórico · campo final</option><option value="2017">2017 · Niño Costero</option><option value="2023">2023 · Yaku</option><option value="2026">2026 · noviembre</option></select><button data-k="local">Volver al detalle anterior</button></div></details><div data-k="status" class="dl53-status" role="status">Seleccione Predicción futura o fecha histórica; el cálculo se ejecuta al pulsar el botón.</div><div class="dl53-row"><button data-k="play" disabled>▶ Reproducir</button><button data-k="reset">↺</button><select data-k="speed" aria-label="Velocidad de reproducción"><option value=".25">0,25×</option><option value=".5">0,5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option></select><button data-k="fit">Encuadrar</button></div><div data-k="clock" class="dl53-muted">Sin escenario</div><input data-k="seek" type="range" min="0" max="1" step=".01" value="0" disabled aria-label="Tiempo simulado"><div class="dl53-row"><label><input data-k="water" type="checkbox" checked>Agua</label><label><input data-k="impact" type="checkbox">Impacto</label><label><input data-k="obs" type="checkbox" disabled>Satélite</label></div><div class="dl53-row"><label>Impacto ≥ <select data-k="threshold"><option value=".15">15 cm</option><option value=".3" selected>30 cm</option><option value=".5">50 cm</option><option value="1">1 m</option></select></label><button data-k="relief" disabled>Relieve 3D</button></div><div class="dl53-legend"><span class="dl53-swatch"></span>Agua: somera → profunda <span style="color:#df572d">■ impacto</span></div><div class="dl53-metrics"><div>Área ≥5 cm<strong data-k="wet">—</strong></div><div>Impacto<strong data-k="high">—</strong></div><div>Máximo<strong data-k="max">—</strong></div></div><details><summary style="padding:4px 0">Vista auxiliar de la malla</summary><canvas data-k="preview" width="280" height="260" style="width:100%;height:auto;border-radius:8px;border:1px solid #c9d8e3" aria-label="Raster de profundidad calculada"></canvas><div data-k="previewnote" class="dl53-muted">Sin resultado</div></details><div data-k="warning" class="dl53-muted">Modo territorial independiente del panel local. 1× = 8 s por hora simulada. Profundidad por color; relieve DSM, superficie visual drapeada. No es un pronóstico ni alerta oficial.</div>';
 panel.append(summary,body);map.getContainer().appendChild(panel);st.ui={};for(const x of body.querySelectorAll('[data-k]'))st.ui[x.dataset.k]=x;
 for(const event of ['pointerdown','dblclick','wheel','touchstart'])panel.addEventListener(event,e=>e.stopPropagation(),{passive:true});
 st.ui.fcast.onclick=()=>loadForecast(st);st.ui.refresh.onclick=()=>refreshWeather(st);st.ui.fmode.onchange=()=>modeChanged(st);st.ui.scope.onchange=()=>scopeChanged(st);st.ui.fhours.onchange=()=>{if(st.ui.fmode.value==='forecast')refreshWeather(st);};st.ui.province.onchange=()=>{const p=capitals[st.ui.province.value];if(p){st.ui.lon.value=p[0];st.ui.lat.value=p[1];st.map.easeTo({center:p,zoom:13,duration:reduced?0:600});}if(st.ui.fmode.value==='forecast')refreshWeather(st);};st.ui.center.onclick=()=>{const p=st.map.getCenter();st.ui.lon.value=p.lng.toFixed(4);st.ui.lat.value=p.lat.toFixed(4);st.ui.province.value='custom';if(st.ui.fmode.value==='forecast')refreshWeather(st);};for(const k of ['lon','lat'])st.ui[k].onchange=()=>{st.ui.province.value='custom';if(st.ui.fmode.value==='forecast')refreshWeather(st);};st.ui.aiselect.onchange=()=>{if(st.data){stop(st);st.aiView=st.ui.aiselect.value==='timeline'?null:st.ui.aiselect.value;if(st.aiView)st.hour=st.data.times_h.at(-1);render(st);}};st.ui.run.onclick=()=>load(st,null);st.ui.history.onchange=()=>{if(st.ui.history.value)load(st,st.ui.history.value);};st.ui.play.onclick=()=>play(st);st.ui.reset.onclick=()=>{if(st.data){stop(st);st.aiView=null;st.ui.aiselect.value='timeline';st.hour=st.data.times_h[0];render(st);}};st.ui.fit.onclick=()=>fit(st);
 st.ui.seek.oninput=()=>{if(st.data){stop(st);st.aiView=null;st.ui.aiselect.value='timeline';st.hour=Number(st.ui.seek.value);render(st);}};
 for(const k of ['water','impact','obs','threshold'])st.ui[k].onchange=()=>render(st);
 st.ui.relief.onclick=()=>setTerrain(st,!st.relief);
 st.ui.local.onclick=()=>{st.abort?.abort();st.abort=null;st.ui.fcast.disabled=false;st.aiView=null;st.ui.aiselect.disabled=true;st.ui.run.disabled=false;st.ui.history.disabled=false;stop(st);if(st.local)setData(st,st.local,'local');else{clearSources(st);st.data=null;st.mode='local';st.ui.title.textContent='Recorte local · SWE';st.ui.seek.disabled=true;st.ui.play.disabled=true;st.ui.relief.disabled=false;st.ui.preview.getContext('2d').clearRect(0,0,st.ui.preview.width,st.ui.preview.height);st.ui.previewnote.textContent='Sin resultado';st.ui.wet.textContent=st.ui.high.textContent=st.ui.max.textContent='—';msg(st,'Ejecute la predicción local en el panel original.');}};
 map.on('idle',()=>{if(st.data&&!map.getSource(ID+'-water'))render(st);});map.on('styledata',()=>{if(st.data&&!st.playing&&!map.getSource(ID+'-water')&&!st.recover){st.recover=setTimeout(()=>{st.recover=0;if(states.has(map)&&map.isStyleLoaded())render(st);},250);}});map.on('remove',()=>{stop(st);st.abort?.abort();clearTimeout(st.sleep);clearTimeout(st.auto);clearTimeout(st.recover);clearTimeout(st.weatherTimer);st.weatherAbort?.abort();states.delete(map);});
 /* Refresh weather, not the hydraulic computation. */
 const poll=()=>{if(!states.has(map))return;if(panel.open&&st.ui.fmode.value==='forecast'&&!st.abort&&st.data?.kind!=='historical_reconstruction'&&st.data?.kind!=='historical')refreshWeather(st);st.weatherTimer=setTimeout(poll,300000);};
 if(window.DrainlabTerritory){st.territory=window.DrainlabTerritory.mount(st,{normalize,setData,clearArea,msg,stop,refreshWeather,setTerrain,formatWeather});}if(window.DrainlabUrban)st.urban=window.DrainlabUrban.install(st,{normalize,setData,stop,formatWeather});st.weatherTimer=setTimeout(poll,1000);
 return st;
}
bridge.init=function(map){previous.init(map);mount(map);};
bridge.paint=function(map,geo,after,hour,is3d,id,fitFlag){
 const st=states.get(map);
 if(!st){previous.paint(map,geo,after,hour,is3d,id,fitFlag);return;}
 if(st.last3d!==is3d){st.last3d=is3d;setTerrain(st,is3d);}
 if(id&&(id!==st.localId||st.lastLocalAfter!==Boolean(after))){ const d=localData(after||geo);if(d){st.localId=id;st.lastLocalAfter=Boolean(after);st.local=d;st.abort?.abort();st.abort=null;st.ui.run.disabled=false;st.ui.history.disabled=false;st.ui.fcast.disabled=false;setData(st,d,'local');st.hour=hour??d.times_h.at(-1);render(st);}}
 if(st.mode==='local'&&st.data&&hour!==st.lastHour&&!st.playing){st.hour=hour??st.data.times_h.at(-1);render(st);}
 st.lastHour=hour;
 if(!st.data&&st.ui.scope.value!=='admin')previous.paint(map,geo,after,hour,is3d,id,fitFlag);
};
})();
