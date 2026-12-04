/** Native UI adapter to the existing v0.57 APIs. Never switches to mocks. */
import { API_URL } from './config';
export type Point = {lon:number;lat:number};
export type Mode = 'forecast'|'history';
export type Hours = 6|12|24;
export type Metrics = {wet_km2:number;critical_km2:number;maximum_m:number;volume_m3:number};
export type Mesh = {shape:[number,number];origin:[number,number];xy_local_f32:string;ground_m_f32:string;encoding:string};
export type Alternative = {id:'runoff'|'pump'|'retention';title:string;assumption:string;frames:string[];metrics:Metrics[];balance:{relative_mass_error:number;pumped_m3:number;initial_m3:number;runoff_input_m3:number;boundary_out_m3:number;final_m3:number};pump_cell:[number,number]|null;capacity_m3h?:number;storage_capacity_m3?:number|null};
export type Design={status:string;critical_cell:[number,number];excess_volume_m3:number;target_drain_hours:number;pump_m3h:number;storage_m3:number;reservoir_area_at_2m_m2:number;note:string};
export type Comparison = {design_scope?:'selected_polygon'|'hydraulic_domain';design_note?:string;design?:Design|null;status:'screening_only';alternatives:Alternative[];criteria:string;warning:string};
export type AI = {status:string;reason?:string;warning?:string;comparison_scope?:string;ai_metrics?:Metrics;reference_metrics?:Metrics;final_ai_frame?:string;final_reference_frame?:string;window_shape?:[number,number];window?:[number,number,number,number]};
export type Current = {time_utc?:string;temperature_c?:number|null;humidity_pct?:number|null;wind_kmh?:number|null;surface_pressure_hpa?:number|null;sea_level_pressure_hpa?:number|null};
export type Rainfall={shape:[number,number];indices_u8:string;hourly_mm:number[][];encoding:string;note:string};
export type Backtest={status:string;reason?:string;n?:number;tp?:number;fp?:number;fn?:number;tn?:number;precision?:number|null;recall?:number|null;f1?:number|null;iou?:number|null;accuracy?:number|null;observed_at_utc?:string;predicted_at_utc?:string;time_offset_min?:number;source?:string;warning?:string;threshold_m?:number};
export type RoiGeometry=GeoJSON.Polygon|GeoJSON.MultiPolygon;
export type RoiResult={geometry:RoiGeometry;vector_area_km2:number;raster_area_km2:number;cells:number;cell_m:number;mask_encoding?:string;mask_u8?:string;metrics:Metrics[];alternatives:Record<string,Metrics[]>;warning:string};
export type Field = {roi?:RoiResult;backtest?:Backtest;rainfall?:Rainfall;area_km2?:number;shape:[number,number];corners:[[number,number],[number,number],[number,number],[number,number]];cell_m:number;frames:string[];times_h:number[];metrics:Metrics[];weather?:Weather;warning:string;source:string;kind:string;scope?:string;ai?:AI;comparison?:Comparison|null;terrain_mesh?:Mesh;start_utc?:string|null;mass_relative_error?:number;encoding:string};
export type Weather = {model_run_utc?:string;issue_utc?:string;archive_status?:string;availability_assumption?:string;forcing_sha256?:string;warning?:string;hourly_rain_mm?:number[];kind?:string;provider?:string;start_utc?:string;end_utc?:string;locations?:{forecast_or_history_rain_mm?:number;antecedent_rain_mm?:number|null;initial_soil_m3_m3?:number|null;current?:Current|null}[];station_observation?:Record<string,unknown>;antecedent_hours?:number};
export type Step = {name:string;state:'waiting'|'running'|'done'|'warning'|'error';detail?:string};
export type Input = {history_start_hour?:number;history_source?:'ecmwf_ifs';catalog_ref?:{id:string;name:string;snapshot:string|null;source:string};roi_geometry?:RoiGeometry;issued_at?:string;width_m?:number;point:Point|null;ubigeo:string;mode:Mode;hours:Hours;day:string};
export type Result = {field:Field;weather:Weather|null;input:Input;endpoint:string;created:string;scopeLabel:string;observation:Weather|null};
export type AdminFeature = GeoJSON.Feature<GeoJSON.Polygon|GeoJSON.MultiPolygon,{code:string;name:string;province?:string}>;
export type Admin = GeoJSON.FeatureCollection<GeoJSON.Polygon|GeoJSON.MultiPolygon,{code:string;name:string;province?:string}>;

export async function getJson<T>(path:string,signal:AbortSignal,body?:unknown):Promise<T>{
 const res=await fetch(`${API_URL}${path}`,{signal,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
 const data:unknown=await res.json().catch(()=>null);
 if(!res.ok){const e=data as {detail?:unknown}|null;throw Error(typeof e?.detail==='string'?e.detail:`HTTP ${res.status}: ${path}`);}
 if(!data||typeof data!=='object')throw Error('Respuesta no válida del servidor');
 return data as T;
}
export function route(input:Input){
 const {point,ubigeo,mode,hours,day}=input;
 if(mode==='history'&&!/^\d{4}-\d{2}-\d{2}$/.test(day))throw Error('Selecciona la fecha histórica.');
 if(ubigeo){if(!/^20(?:\d{2}){0,2}$/.test(ubigeo))throw Error('UBIGEO inválido');return {path:'/api/v8/area/scenario',body:{ubigeo,hours,mode:mode==='forecast'?'forecast':'reanalysis',...(mode==='history'?{day}:{})},label:'Malla territorial adaptativa'};}
 if(!point||!Number.isFinite(point.lon)||!Number.isFinite(point.lat)||point.lon< -81.4||point.lon> -79.15||point.lat< -6.45||point.lat> -4)throw Error('Selecciona un punto dentro del ámbito de Piura.');
 // Keep the window inside the archived metropolitan DEM; other points use the existing local API.
 const metro=point.lon>=-80.70&&point.lon<=-80.59&&point.lat>=-5.24&&point.lat<=-5.14;
 if(metro)return {path:'/api/v9/urban/scenario',body:{...point,hours,compare:true,width_m:3000,mode:mode==='forecast'?'forecast':'imerg',...(mode==='history'?{day}:{})},label:'Ventana urbana 3 × 3 km / 30 m'};
 return {path:'/api/v7/forecast/scenario',body:{...point,hours,compare:true,scope:'local',mode:mode==='forecast'?'forecast':'reanalysis',...(mode==='history'?{day}:{})},label:'Detalle local 720 × 720 m / 30 m'};
}
export function decodeFrame(text:string,count:number){
 const b=atob(text);if(b.length!==count*2)throw Error('Longitud del raster incompatible');
 const out=new Float32Array(count);for(let i=0;i<count;i++)out[i]=(b.charCodeAt(i*2)+256*b.charCodeAt(i*2+1))/1000;return out;
}
export function validateField(x:Field):Field{
 if(x.encoding!=='uint16_le_mm'||!Array.isArray(x.shape)||x.shape.length!==2||!x.shape.every(v=>Number.isInteger(v)&&v>=2)||x.shape[0]*x.shape[1]>100000||!Number.isFinite(x.cell_m)||x.cell_m<=0)throw Error('Malla no compatible');
 if(!Array.isArray(x.corners)||x.corners.length!==4||!x.corners.every(p=>p.length===2&&p.every(Number.isFinite)))throw Error('Georreferenciación no válida');
 if(!Array.isArray(x.frames)||!x.frames.length||x.frames.length>100||x.frames.length!==x.times_h?.length||x.frames.length!==x.metrics?.length||!x.times_h.every((v,i)=>Number.isFinite(v)&&(i===0||v>x.times_h[i-1])))throw Error('Serie temporal no válida');
 for(let i=0;i<x.frames.length;i++){decodeFrame(x.frames[i],x.shape[0]*x.shape[1]);const m=x.metrics[i];if(!m||!['wet_km2','critical_km2','maximum_m','volume_m3'].every(k=>Number.isFinite(m[k as keyof Metrics])&&m[k as keyof Metrics]>=0))throw Error('Métricas no válidas');}
 if(typeof x.warning!=='string'||typeof x.source!=='string')throw Error('Sin procedencia del cálculo');
 if(x.roi){
  const r=x.roi,n=x.shape[0]*x.shape[1];
  if(!r.geometry||!['Polygon','MultiPolygon'].includes(r.geometry.type)||!Number.isInteger(r.cells)||r.cells<1||r.cells>n||!Number.isFinite(r.vector_area_km2)||r.vector_area_km2<=0||!Number.isFinite(r.raster_area_km2)||Math.abs(r.raster_area_km2-r.cells*x.cell_m*x.cell_m/1e6)>1e-8||r.cell_m!==x.cell_m)throw Error('Perímetro no verificable');
  const valid=(m:Metrics[])=>Array.isArray(m)&&m.length===x.frames.length&&m.every(v=>v&&(['wet_km2','critical_km2','maximum_m','volume_m3'] as const).every(k=>Number.isFinite(v[k])&&v[k]>=0)&&v.critical_km2<=v.wet_km2+1e-9&&v.wet_km2<=r.raster_area_km2+1e-9);
  if(!valid(r.metrics)||!r.alternatives||(x.comparison?.alternatives??[]).some(a=>!valid(r.alternatives[a.id])))throw Error('Métricas del perímetro incompatibles');
  if(r.mask_u8!==undefined){
   const b=atob(r.mask_u8);let count=0;
   if(r.mask_encoding!=='uint8_row_major'||b.length!==n)throw Error('Máscara de perímetro inválida');
   for(let i=0;i<b.length;i++){const v=b.charCodeAt(i);if(v>1)throw Error('Valor de máscara inválido');count+=v;}
   if(count!==r.cells)throw Error('Número de celdas del perímetro inconsistente');
  }
 }

 if(x.comparison){const c=x.comparison;if(c.status!=='screening_only'||!(c.design_scope==='selected_polygon'?[1,2,3]:[2,3]).includes(c.alternatives.length)||new Set(c.alternatives.map(a=>a.id)).size!==c.alternatives.length||!c.alternatives.some(a=>a.id==='runoff')||(c.design_scope!=='selected_polygon'&&!c.alternatives.some(a=>a.id==='pump')))throw Error('Comparación inválida');if(c.design_scope==='selected_polygon'&&x.roi?.mask_u8){const mask=atob(x.roi.mask_u8),inside=(p:[number,number])=>Number.isInteger(p[0])&&Number.isInteger(p[1])&&p[0]>0&&p[0]<x.shape[0]-1&&p[1]>0&&p[1]<x.shape[1]-1&&mask.charCodeAt(p[0]*x.shape[1]+p[1])===1;const critical=Math.max(...x.roi.metrics.map(m=>m.maximum_m));if(c.design&&!inside(c.design.critical_cell)||c.alternatives.some(a=>a.pump_cell&&!inside(a.pump_cell))||critical<=.3&&(c.design||c.alternatives.some(a=>a.id!=='runoff')))throw Error('Intervención ajena al perímetro');}for(const a of c.alternatives){if(!['runoff','pump','retention'].includes(a.id)||typeof a.assumption!=='string'||a.frames[0]!==x.frames[0]||a.frames.length!==x.frames.length||a.metrics.length!==x.metrics.length||!Number.isFinite(a.balance.relative_mass_error)||a.balance.relative_mass_error<0||a.balance.relative_mass_error>1e-6)throw Error('Intervención no verificable');validateField({...x,roi:undefined,frames:a.frames,metrics:a.metrics,comparison:null});}}
 return x;
}
export function recommendations(field:Field){
 const max=Math.max(...field.metrics.map(m=>m.maximum_m));const critical=Math.max(...field.metrics.map(m=>m.critical_km2));
 return max>=.3&&critical>0?[{title:'Inspección prioritaria de zonas con acumulación',detail:`El escenario alcanza ${critical.toFixed(3)} km² con profundidad ≥ 0,30 m. Verificar cotas, sumideros y salidas en campo.`},{title:'Evaluar retención y evacuación',detail:'Comparar capacidad de almacenamiento y descarga; requiere inventario y simulación específica. No se ha calculado su efectividad.'}]:[{title:'Verificar puntos bajos y mantener vigilancia',detail:'El escenario no muestra grandes acumulaciones bajo sus propios supuestos. No constituye una declaración de seguridad ni descarta inundación fluvial.'}];
}
export async function runAnalysis(input:Input,signal:AbortSignal,update:(index:number,state:Step['state'],detail?:string)=>void):Promise<Result>{
 const target=route(input);let weather:Weather|null=null;
 if(input.mode==='forecast'&&!input.ubigeo&&input.point){
  update(0,'running','Consultando pronóstico disponible');
  try{weather=await getJson<Weather>(`/api/v7/weather?lon=${input.point.lon}&lat=${input.point.lat}&hours=${input.hours}`,signal);update(0,weather.kind==='station_observation_only'?'warning':'done',weather.kind==='station_observation_only'?'Solo observación; el cálculo deberá obtener un pronóstico.':String(weather.provider??weather.kind??'Respuesta meteorológica recibida'));}
  catch(e){if(signal.aborted)throw e;update(0,'warning','Consulta inicial no disponible; el motor intentará su fuente propia.');}
 }else update(0,'running',input.mode==='history'?'Consultando lluvia de la fecha elegida mediante el motor.':'El motor consultará puntos representativos del territorio seleccionado.');
 update(1,'running',target.label);
 let field:Field;
 try{field=validateField(await getJson<Field>(target.path,signal,target.body));update(0,field.weather?'done':'warning',field.weather?String(field.weather.provider??field.weather.kind??'Datos usados por el cálculo'):'El cálculo no devolvió metadatos meteorológicos');update(1,'done',`${field.shape[0]} × ${field.shape[1]} celdas · ${field.cell_m} m`);}
 catch(e){if(!signal.aborted)update(1,'error',e instanceof Error?e.message:'Error del cálculo');throw e;}
 update(2,field.ai?.status==='experimental_shadow'?'done':'warning',field.ai?.status==='experimental_shadow'?'CNN-GRU ejecutada en comparación experimental; no es el pronóstico principal.':field.ai?.reason??'Sin resultado neuronal compatible');
 update(3,field.comparison?'done':'warning',field.comparison?'Dos alternativas recalculadas con balance de masa verificado.':'Selecciona un punto para evaluar intervenciones a escala local.');
 update(4,'done','Contrato y procedencia comprobados; recomendaciones calculadas.');
 return {field,weather:field.weather??weather,input,endpoint:target.path,created:new Date().toISOString(),scopeLabel:target.label,observation:weather};
}
