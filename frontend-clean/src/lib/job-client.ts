import {getJson,route,validateField,type Input,type Result,type Field,type Step} from './agent-client';
export type ChatAnswer={answer:string;focus:string;engine:string;verified_metrics:boolean;llm_used:boolean};
export type AgentStatus={llm_configured:boolean;llm_model:string|null;mode:string;retention_minutes:number};
export type JobResult=Result&{jobId:string};
function wait(ms:number,signal:AbortSignal){return new Promise<void>((resolve,reject)=>{if(signal.aborted)return reject(new DOMException('Cancelado','AbortError'));const done=()=>{signal.removeEventListener('abort',cancel);resolve();};const timer=setTimeout(done,ms);function cancel(){clearTimeout(timer);signal.removeEventListener('abort',cancel);reject(new DOMException('Cancelado','AbortError'));}signal.addEventListener('abort',cancel,{once:true});});}
async function request<T>(path:string,signal:AbortSignal,body?:unknown,ms=20000):Promise<T>{
 const ctl=new AbortController(),abort=()=>ctl.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();const timer=setTimeout(abort,ms);
 try{return await getJson<T>(path,ctl.signal,body);}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
export async function analyzeJob(input:Input,signal:AbortSignal,update:(index:number,state:Step['state'],detail?:string)=>void):Promise<JobResult>{
 const target=route(input);const scope=input.ubigeo?'admin':'auto';
 const body={scope,mode:input.mode,hours:input.hours,...(scope==='admin'?{ubigeo:input.ubigeo}:{...input.point,width_m:input.width_m??3000,design:true}),...(input.mode==='history'?{day:input.day,...(input.history_start_hour?{history_start_hour:input.history_start_hour}:{}),...(input.history_source?{history_source:input.history_source}:{})}:{}),...(input.issued_at?{issued_at:input.issued_at}:{}),...(input.roi_geometry?{roi_geometry:input.roi_geometry,roi_design:true}:{})};
 update(0,'running','Consultando fuentes meteorológicas según la ubicación y fecha.');
 const job=await request<{job_id:string;state:string}>('/api/v10/jobs',signal,body,35000);
 if(!/^[A-Za-z0-9_-]{32}$/.test(job.job_id))throw Error('El servidor no devolvió un identificador de trabajo válido.');
 const path='/api/v10/jobs/'+job.job_id;let failures=0;let field:Field|undefined;
 update(1,'running','Trabajo aceptado por el servidor. Consultando su estado.');
 for(let i=0;i<180;i++){
   await wait(i===0?250:1500,signal);
   let status:{state:string;elapsed_s:number;detail?:string};
   try{status=await request(path,signal);failures=0;}
   catch(e){if(signal.aborted)throw e;if(++failures>=5)throw Error('No se pudo recuperar el estado. El servidor puede seguir calculando; no se ha inventado un resultado.');update(1,'warning','Conexión interrumpida; recuperando el estado del mismo trabajo.');continue;}
   if(status.state==='error')throw Error(status.detail||'El motor no completó el cálculo.');
   if(status.state==='done'){field=validateField(await request<Field>(path+'/result',signal,undefined,40000));break;}
   if(status.state!=='running')throw Error('Estado de trabajo desconocido.');
   update(1,'running','Cálculo en servidor · '+Math.round(status.elapsed_s)+' s transcurridos.');
 }
 if(!field)throw Error('El trabajo no completó dentro de la ventana de seguimiento.');
 if(input.roi_geometry&&(!field.roi?.mask_u8||field.comparison?.design_scope!=='selected_polygon'))throw Error('El servidor aún no ofrece el contrato de intervenciones del perímetro. No se presenta un diagnóstico incompatible.');
 update(0,field.weather?'done':'warning',field.weather?.provider??'Meteorología no documentada en la respuesta.');
 update(1,'done',field.shape.join(' × ')+' celdas · '+field.cell_m+' m');
 update(2,field.ai?.status==='experimental_shadow'?'done':'warning',field.ai?.status==='experimental_shadow'?'CNN-GRU: comparación experimental independiente.':field.ai?.reason??'Sin inferencia compatible.');
 update(3,field.comparison?'done':'warning',field.comparison?field.comparison.alternatives.length+' alternativas recalculadas, balances verificados.':'Para comparar intervenciones, selecciona un área automática.');
 update(4,'done','Resultados comprobados; diagnóstico disponible.');
 return {field,input,jobId:job.job_id,endpoint:path+'/result',created:new Date().toISOString(),scopeLabel:input.ubigeo?target.label:field.roi?'Perímetro seleccionado · '+field.roi.vector_area_km2.toFixed(3)+' km² (vectorial)':'Dominio hidráulico local',weather:field.weather??null,observation:null};
}
export function askAgent(jobId:string,message:string,signal:AbortSignal){return request<ChatAnswer>('/api/v10/agent/chat',signal,{job_id:jobId,message},25000);}
export function getAgentStatus(signal:AbortSignal){return request<AgentStatus>('/api/v10/agent/status',signal);}

export type Selection={kind:'automatic_area'|'administrative_area';name:string;geometry:GeoJSON.Polygon|GeoJSON.MultiPolygon;corners:Field['corners'];shape:[number,number];cell_m:number;area_km2:number|null;warning:string;source:string;district?:{code:string;name:string;province?:string};roi_cells?:number;roi_area_km2?:number;roi_raster_km2?:number;catalog_status?:string};
export function resolveArea(point:Input['point'],code:string,signal:AbortSignal,width=3000){const path=code?'/api/v11/selection/admin?ubigeo='+encodeURIComponent(code):'/api/v11/selection?lon='+point?.lon+'&lat='+point?.lat+'&width_m='+width;return request<Selection>(path,signal,undefined,35000).then(s=>{if(!s.geometry||!['Polygon','MultiPolygon'].includes(s.geometry.type)||!s.corners?.every(p=>p.every(Number.isFinite))||!s.shape?.every(Number.isInteger)||!Number.isFinite(s.cell_m))throw Error('Delimitación no válida');return s;});}

export function resolveCatalogArea(point:NonNullable<Input['point']>,width:number,geometry:NonNullable<Input['roi_geometry']>,signal:AbortSignal){
 const body={...point,width_m:width,roi_geometry:geometry};
 if(new TextEncoder().encode(JSON.stringify(body)).length>30000)return Promise.reject(Error('Perímetro demasiado complejo para el contrato actual; no se recortará automáticamente.'));
 return request<Selection>('/api/v11/selection/catalog',signal,body,35000).then(s=>{
   if(s.catalog_status!=='rasterizable'||!Number.isInteger(s.roi_cells)||(s.roi_cells??0)<=0||!s.corners?.every(p=>p.every(Number.isFinite))||!s.shape?.every(Number.isInteger)||!Number.isFinite(s.cell_m))throw Error('Prevalidación cartográfica inválida');
   return s;
 });
}
