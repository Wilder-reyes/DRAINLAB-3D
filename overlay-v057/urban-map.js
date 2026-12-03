/* DRAINLAB v0.57: projected water geometry and independent evidence controls. */
(function(){
'use strict';
const ID='dl57-water-surface',WORLD=40075016.68557849;
function floats(text,count){
 const b=atob(text);if(b.length!==count*4)throw Error('Longitud de malla incompatible');
 const arr=new Uint8Array(b.length);for(let i=0;i<b.length;i++)arr[i]=b.charCodeAt(i);
 const v=new DataView(arr.buffer),out=new Float32Array(count);
 for(let i=0;i<count;i++){out[i]=v.getFloat32(i*4,true);if(!Number.isFinite(out[i]))throw Error('Coordenada de malla no finita');}
 return out;
}
function normalizeMesh(p){
 const [r,c]=p.shape||[],n=r*c;
 if(!Number.isInteger(r)||!Number.isInteger(c)||r<2||c<2||n>100000||!Array.isArray(p.origin)||p.origin.length!==2||!p.origin.every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('Malla inválida');
 const xy=floats(p.xy_local_f32,(r+1)*(c+1)*2),ground=floats(p.ground_m_f32,n);
 if(xy.some(v=>Math.abs(v)>.2)||ground.some(v=>v< -1000||v>10000))throw Error('Malla fuera de rango');
 return {r,c,n,xy,ground,origin:p.origin.slice(),vertices:new Float32Array(n*6*4)};
}
function build(mesh,h){
 if(h.length!==mesh.n)throw Error('Profundidad incompatible');
 const {r,c,xy,ground,origin,vertices}=mesh;let n=0;
 for(let i=0;i<r;i++)for(let j=0;j<c;j++){
   const index=i*c+j,d=h[index];if(!Number.isFinite(d)||d<0)throw Error('Profundidad inválida');if(d<.02)continue;
   const a=i*(c+1)+j,b=a+1,e=a+c+1,f=e+1,level=ground[index]+d;
   for(const k of [a,b,f,a,f,e]){
     const x=xy[k*2],y=xy[k*2+1],scale=Math.cosh(Math.PI*(1-2*(origin[1]+y)))/WORLD;
     vertices[n++]=x;vertices[n++]=y;vertices[n++]=level*scale;vertices[n++]=d;
   }
 }
 return vertices.subarray(0,n);
}
function translated(m,o){
 if(!m||m.length!==16)throw Error('Proyección no soportada');
 const a=new Float32Array(m);for(let i=0;i<4;i++)a[12+i]=m[12+i]+m[i]*o[0]+m[4+i]*o[1];return a;
}
if(typeof module!=='undefined'&&module.exports){module.exports={floats,normalizeMesh,build,translated};return;}
const VERT='#version 300 es\nprecision highp float;uniform mat4 u_matrix;in vec4 a_vertex;out float v_depth;out vec2 v_local;void main(){gl_Position=u_matrix*vec4(a_vertex.xyz,1.0);v_depth=a_vertex.w;v_local=a_vertex.xy;}';
const FRAG='#version 300 es\nprecision highp float;in float v_depth;in vec2 v_local;uniform float u_time;out vec4 color;void main(){float s=clamp(log(1.0+v_depth*4.0)/2.5,0.0,1.0);vec3 a=mix(vec3(.20,.72,.89),vec3(.025,.25,.57),s);float w=sin(v_local.x*900000.0+v_local.y*700000.0+u_time*.8)*.022;float alpha=.62+min(v_depth,.8)*.16;color=vec4((a+w)*alpha,alpha);}';
function shader(gl,type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const err=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(err);}return s;}
function mountMesh(st,note){
 const m=st.map,ctx={mesh:null,data:null,verts:null,enabled:true,visible:false,dirty:false,failed:false};
 function dispose(){if(m.getLayer(ID))m.removeLayer(ID);ctx.mesh=null;ctx.data=null;ctx.verts=null;ctx.dirty=false;ctx.failed=false;}
 const layer={id:ID,type:'custom',renderingMode:'3d',
   onAdd(map,gl){
     let vs,fs;try{vs=shader(gl,gl.VERTEX_SHADER,VERT);fs=shader(gl,gl.FRAGMENT_SHADER,FRAG);this.program=gl.createProgram();gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));this.buffer=gl.createBuffer();this.vao=gl.createVertexArray();gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);this.pos=gl.getAttribLocation(this.program,'a_vertex');gl.enableVertexAttribArray(this.pos);gl.vertexAttribPointer(this.pos,4,gl.FLOAT,false,16,0);gl.bindVertexArray(null);this.matrix=gl.getUniformLocation(this.program,'u_matrix');this.clock=gl.getUniformLocation(this.program,'u_time');ctx.dirty=true;}
     catch(e){ctx.failed=true;note.textContent='Superficie 3D no disponible: '+e.message+' · se mantiene el raster.';}
     finally{if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);}
   },
   render(gl,args){
     if(ctx.failed||!ctx.enabled||!ctx.visible||!ctx.verts?.length||!this.program)return;
     try{
       const mat=args.defaultProjectionData?.mainMatrix;if(!mat)throw Error('Matriz de proyección no disponible');
       gl.useProgram(this.program);gl.uniformMatrix4fv(this.matrix,false,translated(mat,ctx.mesh.origin));gl.uniform1f(this.clock,st.playing?performance.now()/1000:0);
       gl.bindVertexArray(this.vao);gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
       if(ctx.dirty){gl.bufferData(gl.ARRAY_BUFFER,ctx.verts,gl.DYNAMIC_DRAW);ctx.dirty=false;}
       const oldDepth=gl.getParameter(gl.DEPTH_WRITEMASK),oldCull=gl.isEnabled(gl.CULL_FACE);
       gl.disable(gl.CULL_FACE);gl.enable(gl.DEPTH_TEST);gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
       gl.drawArrays(gl.TRIANGLES,0,ctx.verts.length/4);gl.depthMask(oldDepth);if(oldCull)gl.enable(gl.CULL_FACE);gl.bindVertexArray(null);
       note.textContent='Superficie WebGL: z del DEM + profundidad calculada · sin exageración vertical.';
     }catch(e){ctx.failed=true;note.textContent='Superficie 3D no disponible: '+e.message+' · se conserva el raster.';}
   },
   onRemove(map,gl){if(this.vao)gl.deleteVertexArray(this.vao);if(this.buffer)gl.deleteBuffer(this.buffer);if(this.program)gl.deleteProgram(this.program);this.vao=this.buffer=this.program=null;}
 };
 function update(d,h,enabled){
   if(ctx.data!==d){dispose();ctx.data=d;if(d.terrain_mesh){try{ctx.mesh=normalizeMesh(d.terrain_mesh);}catch(e){note.textContent=e.message;ctx.failed=true;}}}
   ctx.enabled=enabled;ctx.visible=!!(st.relief&&st.ui.water.checked);
   if(!ctx.mesh||ctx.failed||!enabled||!ctx.visible){if(!ctx.mesh&&!ctx.failed)note.textContent='Este resultado conserva el raster 2D; no dispone de malla 3D.';return;}
   try{ctx.verts=build(ctx.mesh,h);ctx.dirty=true;if(!m.getLayer(ID)&&m.isStyleLoaded())m.addLayer(layer,m.getLayer('edificios')?'edificios':undefined);m.triggerRepaint();}catch(e){ctx.failed=true;note.textContent='No se pudo preparar el agua 3D: '+e.message;}
 }
 return {update,dispose};
}
function el(tag,attrs={},t=''){const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);n.textContent=t;return n;}
function install(st,h){
 const m=st.map,u=st.ui,body=u.scope.closest('.dl53-body');
 if(!body)return null;
 const details=el('details',{},''),head=el('summary',{},'Gemelo 3D · capas y evidencia'),block=el('div',{style:'display:grid;gap:6px;padding:6px 0'});
 details.append(head,block);body.insertBefore(details,u.scope.closest('label'));
 const note=el('div',{class:'dl53-muted'},'Superficie 3D: se habilita al calcular un escenario con relieve.');
 const toggle=(title,on)=>{const l=el('label'),c=el('input',{type:'checkbox'});c.checked=on;l.append(c,document.createTextNode(' '+title));block.append(l);return c;};
 const water=toggle('Superficie de agua 3D',true),sat=toggle('Imagen satelital',true),roads=toggle('Calles / vías OpenStreetMap',true),buildings=toggle('Edificios 3D OpenStreetMap',true),rivers=toggle('Ríos y canales cartografiados',true);block.append(note);
 const mesh=mountMesh(st,note);
 function layers(){
  if(!m.isStyleLoaded())return;
  const source=m.getSource('omt');
  try{
   if(source&&!m.getLayer('dl57-roads'))m.addLayer({id:'dl57-roads',type:'line',source:'omt','source-layer':'transportation',minzoom:11,paint:{'line-color':'#f6f1df','line-width':['interpolate',['linear'],['zoom'],11,.4,14,1.1,18,3],'line-opacity':.8}},m.getLayer('edificios')?'edificios':undefined);
   if(source&&!m.getLayer('dl57-rivers'))m.addLayer({id:'dl57-rivers',type:'line',source:'omt','source-layer':'waterway',minzoom:7,paint:{'line-color':'#5bc5eb','line-width':['interpolate',['linear'],['zoom'],7,.5,14,1.5,18,3],'line-opacity':.9}},m.getLayer('edificios')?'edificios':undefined);
   for(const [id,visible] of [['satelite',sat.checked],['dl57-roads',roads.checked],['dl57-rivers',rivers.checked],['edificios',buildings.checked&&st.relief]])if(m.getLayer(id)&&m.getLayoutProperty(id,'visibility')!==(visible?'visible':'none'))m.setLayoutProperty(id,'visibility',visible?'visible':'none');
  }catch(e){note.textContent='Capas vectoriales: '+e.message;}
 }
 for(const c of [sat,roads,buildings,rivers])c.onchange=layers;
 water.onchange=()=>{if(st.data&&st.depth)mesh.update(st.data,st.depth,water.checked);m.triggerRepaint();};
 let scheduled=false,dead=false;m.on('styledata',()=>{if(scheduled||dead)return;scheduled=true;setTimeout(()=>{scheduled=false;if(!dead)layers();},150);});
 const urban=el('details',{open:''}),us=el('summary',{},'Reconstrucción urbana por fecha'),ub=el('div',{style:'display:grid;gap:6px;padding:6px 0'});urban.append(us,ub);body.insertBefore(urban,u.scope.closest('label'));
 const pick=el('button',{type:'button'},'Caso Ignacio Merino · 3 abr 2023'),center=el('button',{type:'button'},'Usar centro del mapa'),region=el('button',{type:'button'},'Encuadrar departamento de Piura');
 const coord=el('div',{class:'dl53-muted'},'Ignacio Merino · referencia de barrio (OSM)');const input=el('input',{type:'date',value:'2023-04-03','aria-label':'Fecha histórica urbana'});input.value='2023-04-03';
 const width=el('select',{'aria-label':'Tamaño de área urbana'});for(const [v,l] of [[1500,'1,5 × 1,5 km'],[3000,'3 × 3 km'],[4500,'4,5 × 4,5 km']])width.append(el('option',{value:String(v)},l));width.value='3000';
 const hours=el('select',{'aria-label':'Horizonte urbano'});for(const v of [6,12,24])hours.append(el('option',{value:String(v)},v+' h'));hours.value='24';
 const run=el('button',{class:'primary',type:'button'},'Reconstruir con IMERG');const status=el('div',{class:'dl53-muted',role:'status'},'30 m · fecha UTC−5 · profundidad estimada, no medida.');
 ub.append(pick,center,region,coord,input,width,hours,run,status);
 let point={lon:-80.64123,lat:-5.17858};
 const fly=()=>m.easeTo({center:[point.lon,point.lat],zoom:14.5,pitch:st.relief?58:0,bearing:-18,duration:700});
 pick.onclick=()=>{point={lon:-80.64123,lat:-5.17858};input.value='2023-04-03';coord.textContent='Ignacio Merino · referencia OSM, no punto de medición de profundidad';fly();};
 center.onclick=()=>{const p=m.getCenter();point={lon:+p.lng.toFixed(5),lat:+p.lat.toFixed(5)};coord.textContent=point.lon+' / '+point.lat+' · ventana centrada';};
 region.onclick=()=>m.fitBounds([[-81.4,-6.45],[-79.15,-4.00]],{padding:{top:110,bottom:40,left:340,right:40},duration:650,maxZoom:8});
 run.onclick=async()=>{
   if(!input.value){status.textContent='Seleccione una fecha.';return;}
   h.stop(st);st.abort?.abort();const ctl=new AbortController();st.abort=ctl;const timeout=setTimeout(()=>ctl.abort(),115000);
   run.disabled=u.fcast.disabled=u.run.disabled=u.history.disabled=true;status.textContent='Calculando malla urbana con precipitación histórica y antecedentes…';
   try{const r=await fetch('/api/v9/urban/scenario',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...point,width_m:Number(width.value),hours:Number(hours.value),mode:'imerg',day:input.value}),signal:ctl.signal});const v=await r.json();if(!r.ok)throw Error(typeof v.detail==='string'?v.detail:JSON.stringify(v.detail));if(st.abort!==ctl)return;
     h.setData(st,h.normalize(v),'urban',true);st.weatherAbort?.abort();st.weatherAbort=null;st.territory?.showWeather(v.weather);u.weather.textContent=h.formatWeather(v.weather);
     status.textContent='Reconstrucción calculada: '+v.shape[0]+' × '+v.shape[1]+' celdas · '+v.area_km2.toFixed(2)+' km² · sin observación de profundidad.';
   }catch(e){if(st.abort===ctl)status.textContent='No completado: '+(ctl.signal.aborted?'tiempo agotado':e.message);}
   finally{clearTimeout(timeout);run.disabled=false;if(st.abort===ctl){st.abort=null;u.fcast.disabled=u.run.disabled=u.history.disabled=false;}}
 };
 const ev=el('details'),es=el('summary',{},'Evidencia hidrológica y validación'),eb=el('div',{style:'display:grid;gap:5px;padding:5px 0'});ev.append(es,eb);body.append(ev);
 const load=el('button',{type:'button'},'Consultar registros y métricas'),out=el('div',{class:'dl53-muted',style:'white-space:pre-wrap'},'Fuentes archivadas; no son caudal en tiempo real.');eb.append(load,out);
 load.onclick=async()=>{load.disabled=true;try{const [a,b]=await Promise.all(['/api/v9/hydrology','/api/v9/validation'].map(async p=>{const r=await fetch(p);if(!r.ok)throw Error('HTTP '+r.status);return r.json();}));const rows=a.records.filter(x=>x.date===a.latest_date);out.textContent='PECHP · '+a.latest_date+' · 07:00\n'+rows.map(x=>x.station+': '+x.q07_m3s+' m³/s').join('\n')+'\n\nMAE de caudal, prueba 2026 (24/48/72 h)\nPersistencia: '+b.pechp_daily_q07_mae_m3s.persistence.map(x=>x.toFixed(2)).join(' / ')+'\nGRU: '+b.pechp_daily_q07_mae_m3s.gru.map(x=>x.toFixed(2)).join(' / ')+'\nGRU no aprobada. Caudal no acoplado a profundidad.';}catch(e){out.textContent='No disponible: '+e.message;}finally{load.disabled=false;}};
 m.on('remove',()=>{dead=true;});layers();
 return {update:(d,z)=>mesh.update(d,z,water.checked),dispose:mesh.dispose,layers};
}
window.DrainlabUrban={install};
})();