/* DRAINLAB adapter: original DUO BINARIO UI -> actual v0.5.0 Render API.
   Browser-local scenario and recommendation IDs; no notification or approval of construction. */
(() => {
  'use strict';
  const network = window.fetch.bind(window);
  const scenario = new Map(), recommendations = new Map(), calculations = new Map();
  const ROW=260, COL=313, SIZE=24, AREA=900, TOTAL=SIZE*SIZE*AREA;
  let geometryPromise;
  const uid=()=>crypto.randomUUID();
  const sum=a=>a.reduce((x,y)=>x+y,0);
  const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
  const collection=features=>({type:'FeatureCollection',features});
  const fail=msg=>{throw Error(msg)};
  function status(message) {
    let el=document.getElementById('duo-backend-status');
    if(!el){el=document.createElement('div');el.id='duo-backend-status';el.setAttribute('role','status');el.style.cssText='position:fixed;z-index:55;left:50%;bottom:12px;transform:translateX(-50%);max-width:min(680px,88vw);padding:8px 14px;background:#fff;color:#334155;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 2px 12px #0002;font:12px/1.4 system-ui;pointer-events:none';document.body.appendChild(el)}
    el.textContent=message;
  }
  async function call(path,body) {
    const r=await network(path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok){let msg;try{const j=await r.json();msg=typeof j.detail==='string'?j.detail:JSON.stringify(j.detail||j)}catch{msg=await r.text()}throw Error('Motor HTTP '+r.status+': '+msg)}
    return r.json();
  }
  const geometry=()=>geometryPromise||(geometryPromise=call('/cells.json').catch(e=>{geometryPromise=null;throw e}));
  const risk=d=>d>=.5?'CRITICO':d>=.3?'ALTO':d>=.05?'MEDIO':'BAJO';
  function depthArray(grid) {
    if(!Array.isArray(grid)||grid.length!==SIZE||grid.some(row=>!Array.isArray(row)||row.length!==SIZE))fail('Dimensión inesperada del modelo');
    const a=grid.flat();if(a.some(x=>!Number.isFinite(x)||x<0))fail('El motor devolvió una profundidad inválida');return a;
  }
  function get(id){return scenario.get(id)||fail('Escenario no encontrado en esta sesión. Ejecute de nuevo la predicción.');}
  function rec(id){return recommendations.get(id)||fail('Recomendación no encontrada. Genere nuevamente el análisis.');}
  function keep(map,key,value){map.set(key,value);if(map.size>64)map.delete(map.keys().next().value);return value;}
  function summary(h){return {sectoresCriticos:h.filter(d=>d>=.3).length,areaAfectada_km2:h.filter(d=>d>=.05).length*AREA/1e6,volumen_m3:sum(h)*AREA};}
  function sectors(s){return collection(s.h.map((d,i)=>({type:'Feature',geometry:{type:'Polygon',coordinates:[s.g[i]]},properties:{id:'CELL-'+i,nombre:'Celda '+(i+1)+' · 30 m',distrito:'Área de estudio Piura',riesgo:Math.min(1,d/.5),nivel:risk(d),profundidad_m:d,volumen_m3:d*AREA,area_km2:AREA/1e6}})));}
  const center=ring=>[sum(ring.slice(0,4).map(q=>q[0]))/4,sum(ring.slice(0,4).map(q=>q[1]))/4];
  function input(q){const intensity=Number(q.intensidad_mmh),hours=Number(q.horizonte_h),loss=Number(q.obstruccionPct??45)/100;if(!Number.isFinite(intensity)||intensity<0||intensity>160||![1,3,6,24].includes(hours)||!Number.isFinite(loss)||loss<0||loss>.9)fail('Parámetros fuera del rango experimental');if(intensity*hours>500)fail('Límite del laboratorio: 500 mm acumulados. Reduzca lluvia u horizonte.');return{intensity,hours,loss};}
  async function run(q){
    const p=input(q),g=await geometry();if(g.length!==SIZE*SIZE)fail('Geometría del DEM inválida');
    let h,model,rain,hydro,physics;
    if(q.estadoSumideros==='CON_INTERVENCION'){
      const r=rec(q.recomendacionId), base=get(r.baseId);
      if(p.intensity!==base.p.intensity||p.hours!==base.p.hours||p.loss!==base.p.loss)fail('Cambió el escenario; ejecute otra predicción antes de comparar.');
      h=base.h.slice();rain=base.rain;hydro=base.hydro;model='Cribado de extracción local al final del escenario (sin red ni repropagación 2D)';
      for(const a of r.acciones){const i=Number(a.sectorId.slice(5));h[i]=Math.max(0,h[i]-Math.min(h[i]*AREA,a.reduccionVolumen_m3)/AREA);}
      physics=base.physics;
      const id=uid();keep(scenario,id,{h,g,p,rain,hydro,model,physics,actions:r.acciones.map(a=>({...a}))});status(model+'. Capacidad y receptor supuestos; no constituye diseño.');return{escenarioId:id,resumen:summary(h)};
    }
    if(q.tipo!=='DISENO')fail('La predicción meteorológica en vivo no está configurada. Utilice el escenario de diseño.');
    const eligible=p.hours<=6&&p.intensity*p.hours<=160&&p.intensity/2<=50;
    if(eligible){
      rain=Array.from({length:12},(_,i)=>i<p.hours*2?p.intensity/2:0);
      const r=await call('/api/v3/ai/scenario',{row:ROW,col:COL,rain_mm:rain,runoff:.65,roughness:.05,reference:false,variant:'candidate'});
      h=depthArray(r.ai);physics=depthArray(r.physics);model='CNN-GRU residual · resultado a 6 h (lluvia '+p.hours+' h; resto sin lluvia)';
      hydro=rain.map((mm,i)=>({t_h:i*.5,caudal_m3s:mm/1000*TOTAL*.65/1800}));
    }else{
      rain=Array.from({length:p.hours*2},()=>p.intensity/2);
      const r=await call('/api/v2/scenario',{row:ROW,col:COL,size:SIZE,rain_mm:rain,edge:'east',initial_soil_fraction:.5,pervious_fraction:.5});
      h=depthArray(r.pluvial.depth_m);physics=h;model='SWE hidráulico · '+p.hours+' h (fuera del dominio neuronal)';
      hydro=r.effective_rain_mm.map((mm,i)=>({t_h:i*.5,caudal_m3s:mm/1000*TOTAL/1800}));
    }
    hydro.push({t_h:rain.length*.5,caudal_m3s:0});
    const id=uid();keep(scenario,id,{h,g,p,rain,hydro,model,physics,actions:[]});status(model+' · 576 celdas DEM de 30 m; sin inventario de drenaje. Obstrucción solo en las propuestas.');return{escenarioId:id,resumen:summary(h)};
  }
  async function action(s,i,index,kind='Rejilla de calzada',count=1){
    if(!['Rejilla de calzada','Sumidero de ventana','Sumidero mixto'].includes(kind)||!Number.isInteger(count)||count<1||count>12)fail('Tipo o número de unidades fuera de rango');
    const type=kind==='Rejilla de calzada'?'rejilla':kind==='Sumidero de ventana'?'lateral':'mixto';
    // Backend capacity and storage model for an explicitly hypothetical 900 m2 control volume.
    const head=Math.min(1,Math.max(.05,s.h[i]));
    const design=await call('/api/v3/design',{area_m2:AREA,rain_mm_h:s.p.intensity,duration_h:s.p.hours,runoff_fraction:.65,outlet_lps:100,existing_lps:0,loss:s.p.loss,head_m:head,max_count:count});
    // Use the same documented orifice law as engine.py; Pareto filtering may omit the requested option.
    const openArea=type==='rejilla'?.16:type==='lateral'?.20:.30;
    const nominal=.6*openArea*Math.sqrt(2*9.81*head)*count;
    const effective=Math.min(.1,nominal*(1-s.p.loss));
    const option=design.pareto.find(a=>a.type===type&&a.count===count);
    if(option&&Math.abs(option.nominal_lps/1000-nominal)>1e-7)fail('Capacidad incompatible con el backend');
    const removed=Math.min(s.h[i]*AREA,effective*s.p.hours*3600);
    const id='A'+index,calculoId=uid();
    keep(calculations,calculoId,{nombre:'Capacidad condicional de captación',formula_latex:'Q=\\min(Q_{salida},nC_dA\\sqrt{2gh}(1-o))',entradas:[{variable:'n',valor:count,unidad:'unidades'},{variable:'C_d',valor:.6,unidad:'adim.'},{variable:'A',valor:openArea,unidad:'m²'},{variable:'h',valor:head,unidad:'m'},{variable:'o',valor:s.p.loss,unidad:'fracción'},{variable:'Q salida',valor:.1,unidad:'m³/s'}],supuestos:['Receptor hipotético de 100 L/s; no inventario verificado.','Cribado local a profundidad final, sin transferencia hidráulica 2D.','No es una ubicación constructiva ni cotización.'],resultado:effective,unidad:'m³/s',fuente:'Motor /api/v3/design; ecuación de orificio y límite de receptor'});
    return{id,tipo:'CONSTRUIR',prioridad:Math.min(index+1,5),sectorId:'CELL-'+i,sectorNombre:'Celda '+(i+1),distrito:'Área de estudio Piura',justificacion:'Ubicación sugerida por profundidad calculada. Capacidad condicional: receptor supuesto 100 L/s. Requiere inspección de campo y verificación del punto de descarga.',ubicacion:center(s.g[i]),cantidad:count,tipoSumidero:kind,dimensiones:'Abertura útil '+openArea+' m² (supuesto)',capacidadGanada_m3s:effective,reduccionVolumen_m3:removed,calculoId};
  }
  async function analyze(id){const s=get(id),indices=s.h.map((d,i)=>({d,i})).filter(x=>x.d>=.05).sort((a,b)=>b.d-a.d).slice(0,3);const actions=[];for(const x of indices)actions.push(await action(s,x.i,actions.length));const key=uid();return keep(recommendations,key,{recomendacionId:key,baseId:id,resumen:actions.length?'Cribado preliminar por profundidad calculada; receptor y capacidades hipotéticos. No son obras aprobadas.':'No se identifican celdas con 5 cm o más en este resultado.',acciones:actions});}
  function compare(a,b){const x=get(a),y=get(b);const A=summary(x.h),B=summary(y.h);const ind=(clave,nombre,unidad,antes,despues,decimales=2)=>({clave,nombre,unidad,antes,despues,reduccionPct:antes>0?(antes-despues)/antes*100:0,decimales});return{antes:a,despues:b,indicadores:[ind('area','Área con ≥5 cm','ha',A.areaAfectada_km2*100,B.areaAfectada_km2*100),ind('profundidad','Profundidad máxima','m',Math.max(...x.h),Math.max(...y.h)),ind('volumen','Volumen final (cribado)','m³',A.volumen_m3,B.volumen_m3)],intervencion:y.actions.map(a=>({tipo:a.tipoSumidero,unidades:a.cantidad,dimensiones:a.dimensiones}))};}
  async function dispatch(path,url,init){const method=init?.method||'GET',body=init?.body?JSON.parse(init.body):{};let m;
    if(path==='/api/escenarios/simular'&&method==='POST')return run(body);
    if((m=path.match(/^\/api\/escenarios\/([^/]+)\/(sectores|hidrograma)$/))){const s=get(decodeURIComponent(m[1]));return m[2]==='sectores'?sectors(s):s.hydro;}
    if(path==='/api/sumideros'){const id=url.searchParams.get('escenarioId');if(!id)return collection([]);const s=get(id);return collection(s.actions.map((a,i)=>({type:'Feature',geometry:{type:'Point',coordinates:a.ubicacion},properties:{id:'PROP-'+a.id+'-'+i,tipo:a.tipoSumidero,estado:'PROPUESTO',obstruccion:s.p.loss,capacidadTeorica_m3s:a.capacidadGanada_m3s/Math.max(.01,1-s.p.loss),capacidadEfectiva_m3s:a.capacidadGanada_m3s,sectorId:a.sectorId,esPrueba:true}})));}
    if(path==='/api/agente/analizar'&&method==='POST')return analyze(body.escenarioId);
    if((m=path.match(/^\/api\/calculos\/([^/]+)$/)))return calculations.get(decodeURIComponent(m[1]))||fail('Cálculo no disponible');
    if((m=path.match(/^\/api\/recomendaciones\/([^/]+)\/acciones\/([^/]+)$/))&&method==='PUT'){const r=rec(decodeURIComponent(m[1])),i=r.acciones.findIndex(a=>a.id===decodeURIComponent(m[2]));if(i<0)fail('Acción no encontrada');const a=r.acciones[i];return r.acciones[i]=await action(get(r.baseId),Number(a.sectorId.slice(5)),i,body.tipoSumidero??a.tipoSumidero,Number(body.cantidad??a.cantidad));}
    if((m=path.match(/^\/api\/recomendaciones\/([^/]+)\/aprobar$/))&&method==='POST'){rec(decodeURIComponent(m[1]));return{enviadoTelegram:false,pdfUrl:null};}
    if(path==='/api/comparacion')return compare(url.searchParams.get('antes'),url.searchParams.get('despues'));
    if(path==='/api/pronostico')fail('Pronóstico en vivo no habilitado en este prototipo.');
    return undefined;
  }
  const legacy=/^\/api\/(?:escenarios(?:\/|$)|sumideros$|agente\/analizar$|calculos\/|recomendaciones\/|comparacion$|pronostico$)/;
  window.fetch=async (resource,init)=>{const url=new URL(typeof resource==='string'?resource:resource.url,location.origin);if(url.origin!==location.origin||!legacy.test(url.pathname))return network(resource,init);try{return json(await dispatch(url.pathname,url,init))}catch(e){status(e.message);return json({detail:e.message},422);}};
  window.addEventListener('DOMContentLoaded',()=>{if(localStorage.getItem('drainlab:modo-demo')!=='1')status('Backend real · Ejecuta una lluvia de prueba. DEM 30 m, recorte de 720 × 720 m. Validación empírica pendiente.');});
})();
