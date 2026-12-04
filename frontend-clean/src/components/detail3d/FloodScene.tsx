import {useEffect,useMemo,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {UrbanContext} from '@/lib/urban-context';
import './FloodScene.css';

export type SceneTerrain={shape:readonly number[];z:ArrayLike<number>;corners:readonly (readonly number[])[];cellM:number};
type Props={terrain:SceneTerrain;depth:ArrayLike<number>;rain:ArrayLike<number>|null;urban?:UrbanContext|null;rainVisible:boolean;waterVisible?:boolean;playing?:boolean;suspended?:boolean;label:string;mask?:Uint8Array|null};
type Engine={renderer:THREE.WebGLRenderer;scene:THREE.Scene;camera:THREE.PerspectiveCamera;controls:OrbitControls;water:THREE.Mesh;rain:THREE.LineSegments;rainBuffer:Float32Array;dropCells:number[];drops:Float32Array;terrain:SceneTerrain;minZ:number;scale:number;vertical:number;reset:()=>void;stats:{buildings:number;roads:number;labels:number};labels:MapLabel[]};
const merc=(p:readonly number[])=>[p[0]*Math.PI/180,Math.log(Math.tan(Math.PI/4+p[1]*Math.PI/360))];
function seed(i:number){return ((Math.imul(i+17,1664525)+1013904223)>>>0)/4294967296;}
function depthColor(h:number){return new THREE.Color(h>=.3?'#1263ad':h>=.15?'#168fbe':'#38c8df');}
function geometry(positions:number[],colors:number[]){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;}
function quad(v:number[],colors:number[],a:number[],b:number[],c:number[],d:number[],color:THREE.Color){for(const p of [a,b,c,a,c,d]){v.push(...p);colors.push(color.r,color.g,color.b);}}
function local(t:SceneTerrain,lon:number,lat:number){const a=merc(t.corners[0]),b=merc(t.corners[1]),d=merc(t.corners[3]),p=merc([lon,lat]),ex=b[0]-a[0],ey=b[1]-a[1],fx=d[0]-a[0],fy=d[1]-a[1],det=ex*fy-ey*fx;if(Math.abs(det)<1e-14)return null;const u=((p[0]-a[0])*fy-(p[1]-a[1])*fx)/det,v=(ex*(p[1]-a[1])-ey*(p[0]-a[0]))/det;return [u*t.shape[1]*t.cellM,v*t.shape[0]*t.cellM];}
// Bilinear interpolation of cell-centred DSM: rendering only, no hydraulic refinement.
function groundAt(t:SceneTerrain,x:number,z:number,min:number){const [r,c]=t.shape;const u=Math.max(0,Math.min(c-1,x/t.cellM-.5)),v=Math.max(0,Math.min(r-1,z/t.cellM-.5)),i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,i1=Math.min(c-1,i+1),j1=Math.min(r-1,j+1);return (1-b)*((1-a)*t.z[j*c+i]+a*t.z[j*c+i1])+b*((1-a)*t.z[j1*c+i]+a*t.z[j1*c+i1])-min;}
type MapLabel={name:string;point:THREE.Vector3;kind:'street'|'place';priority:number;el:HTMLDivElement};
function textLabel(host:HTMLDivElement,name:string,point:THREE.Vector3,kind:'street'|'place',priority:number):MapLabel{const el=document.createElement('div');el.className='flood-map-label '+kind;el.textContent=name;el.style.display='none';host.appendChild(el);return {name,point,kind,priority,el};}
function labelKey(s:string){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');}
function layoutLabels(labels:MapLabel[],camera:THREE.PerspectiveCamera,host:HTMLDivElement,show:boolean){const w=host.clientWidth,h=host.clientHeight,occupied:number[][]=[],seen=new Set<string>();for(const l of labels){const p=l.point.clone().project(camera);const x=(p.x+1)*w/2,y=(1-p.y)*h/2;const width=Math.min(180,Math.max(44,l.name.length*6.5+14)),height=24;const box=[x-width/2,y-height/2,x+width/2,y+height/2];const ok=show&&p.z>=-1&&p.z<=1&&box[0]>5&&box[1]>5&&box[2]<w-5&&box[3]<h-5&&!seen.has(labelKey(l.name))&&occupied.length<36&&!occupied.some(b=>box[0]<b[2]+5&&box[2]>b[0]-5&&box[1]<b[3]+4&&box[3]>b[1]-4);l.el.style.display=ok?'block':'none';if(ok){l.el.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,-50%)';occupied.push(box);seen.add(labelKey(l.name));}}return occupied.length;}

function urbanMeshes(t:SceneTerrain,urban:UrbanContext|null|undefined,minZ:number,scale:number,vertical:number,group:THREE.Group,host:HTMLDivElement){
 const [rows,cols]=t.shape,W=cols*t.cellM,D=rows*t.cellM,buildings:THREE.BufferGeometry[]=[],roads:number[]=[],roadColors:number[]=[],labels:MapLabel[]=[];let segments=0;
 const xy=(p:number[])=>local(t,p[0],p[1]);
 for(const f of urban?.buildings.features??[]){if(buildings.length>=3500)break;const g=f.geometry;if(g.type!=='Polygon'&&g.type!=='MultiPolygon')continue;const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
 for(const rings of polygons){const outer=rings[0]?.map(xy);if(!outer?.length||outer.some(p=>!p))continue;const a=outer as number[][],x=a.reduce((s,p)=>s+p[0],0)/a.length,z=a.reduce((s,p)=>s+p[1],0)/a.length;if(x<0||x>W||z<0||z>D||a.some(p=>p[0]<0||p[0]>W||p[1]<0||p[1]>D))continue;
 const h=Number(f.properties?.display_height);if(!Number.isFinite(h)||h<=0||h>150)continue;
 const path=new THREE.Shape();a.forEach((p,i)=>i?path.lineTo(p[0]*scale,-p[1]*scale):path.moveTo(p[0]*scale,-p[1]*scale));path.closePath();
 for(const ring of rings.slice(1)){const hole=new THREE.Path();const pts=ring.map(xy);if(pts.some(p=>!p))continue;(pts as number[][]).forEach((p,i)=>i?hole.lineTo(p[0]*scale,-p[1]*scale):hole.moveTo(p[0]*scale,-p[1]*scale));hole.closePath();path.holes.push(hole);}
 const geo=new THREE.ExtrudeGeometry(path,{depth:h*scale*vertical,bevelEnabled:false,steps:1});geo.rotateX(-Math.PI/2);
 // DSM may include roofs; use lowest local surface under footprint as an approximate base.
 const base=Math.min(...a.map(p=>groundAt(t,p[0],p[1],minZ)));geo.translate(-W*scale/2,base*scale*vertical,-D*scale/2);const colors=[];const normal=geo.getAttribute('normal');const roof=new THREE.Color('#c8b5a0'),wall=new THREE.Color('#e9e4d9');for(let j=0;j<normal.count;j++){const c=normal.getY(j)>.6?roof:wall;colors.push(c.r,c.g,c.b);}geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));buildings.push(geo);
 }}
 if(buildings.length){const merged=mergeGeometries(buildings,false);if(merged)group.add(new THREE.Mesh(merged,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92,side:THREE.DoubleSide})));buildings.forEach(g=>g.dispose());}
 // Roads are draped surface ribbons, not 1px lines. Width is a visual class estimate.
 const anchors:{name:string;point:THREE.Vector3;kind:'street'|'place';priority:number}[]=[];
 const inside=(p:number[])=>p[0]>=0&&p[0]<=W&&p[1]>=0&&p[1]<=D;
 const pos=(x:number,z:number,offset=.22)=>[(x-W/2)*scale,(groundAt(t,x,z,minZ)*vertical+offset)*scale,(z-D/2)*scale];
 for(const f of urban?.roads.features??[]){const g=f.geometry;if(g.type!=='LineString'&&g.type!=='MultiLineString')continue;const p=f.properties??{},cls=String(p.class??''),name=typeof p.name==='string'?p.name.trim():'';const wide=['primary','secondary','trunk','tertiary'].includes(cls),ped=['footway','path','steps','cycleway'].includes(cls);const width=wide?11:ped?2.5:6;const color=new THREE.Color(wide?'#626b73':ped?'#c5b9a3':'#879198');let best=0,bestPoint:number[]|null=null;
 for(const line of g.type==='LineString'?[g.coordinates]:g.coordinates)for(let i=1;i<line.length;i++){const a=xy(line[i-1]),b=xy(line[i]);if(!a||!b||!inside(a)||!inside(b))continue;const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<.1)continue;segments++;if(len>best){best=len;bestPoint=[(a[0]+b[0])/2,(a[1]+b[1])/2];}const nx=-dz/len*width/2,nz=dx/len*width/2,steps=Math.max(1,Math.ceil(len/5));for(let j=0;j<steps;j++){const u=j/steps,v=(j+1)/steps,x=a[0]+dx*u,z=a[1]+dz*u,X=a[0]+dx*v,Z=a[1]+dz*v;quad(roads,roadColors,pos(x+nx,z+nz),pos(x-nx,z-nz),pos(X-nx,Z-nz),pos(X+nx,Z+nz),color);}}
 if(name&&bestPoint)anchors.push({name,point:new THREE.Vector3().fromArray(pos(bestPoint[0],bestPoint[1],3)),kind:'street',priority:(wide?100:50)+Math.min(49,best)});
 }
 if(roads.length)group.add(new THREE.Mesh(geometry(roads,roadColors),new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1})));
 for(const f of urban?.places.features??[]){const p=f.properties??{},name=typeof p.name==='string'?p.name.trim():'';if(!name||f.geometry.type!=='Point')continue;const a=xy(f.geometry.coordinates);if(!a||!inside(a))continue;anchors.push({name,point:new THREE.Vector3().fromArray(pos(a[0],a[1],8)),kind:'place',priority:200});}
 anchors.sort((a,b)=>b.priority-a.priority);
 // Allocate anchor slots across distinct names before adding alternate positions.
 const groups=new Map<string,typeof anchors>();
 for(const a of anchors){const key=labelKey(a.name);const group=groups.get(key)??[];group.push(a);groups.set(key,group);}
 const candidates:typeof anchors=[];
 for(let i=0;i<12&&candidates.length<500;i++)for(const group of groups.values()){if(group[i]&&candidates.length<500)candidates.push(group[i]);}
 for(const a of candidates)labels.push(textLabel(host,a.name,a.point,a.kind,a.priority));
 return {buildings:buildings.length,roads:segments,labels};
}

function land(t:SceneTerrain,min:number,scale:number,vertical:number){
 const [r,c]=t.shape,W=c*t.cellM,D=r*t.cellM,sub=r*c<=10000?4:1,nx=c*sub,nz=r*sub,g=new THREE.PlaneGeometry(W*scale,D*scale,nx,nz);g.rotateX(-Math.PI/2);const p=g.attributes.position,colors=[];const hi=Array.from(t.z).reduce((s,x)=>Math.max(s,x),min),loColor=new THREE.Color('#a7b49b'),hiColor=new THREE.Color('#d7c9a8');
 for(let i=0;i<p.count;i++){const h=groundAt(t,p.getX(i)/scale+W/2,p.getZ(i)/scale+D/2,min);p.setY(i,h*scale*vertical);const col=loColor.clone().lerp(hiColor,h/Math.max(1,hi-min));colors.push(col.r,col.g,col.b);}g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;
}
function updateWater(e:Engine,depth:ArrayLike<number>,mask:Uint8Array|null|undefined,visible:boolean){
 const t=e.terrain,[r,c]=t.shape,dx=t.cellM*e.scale,W=c*dx,D=r*dx,v:number[]=[],cl:number[]=[];let wet=0;
 const at=(i:number)=>i>=0&&i<r*c&&(!mask||mask[i])&&Number.isFinite(depth[i])&&depth[i]>=.05?depth[i]:0;
 if(visible)for(let i=0;i<r*c;i++){const h=at(i);if(!h)continue;wet++;const x=i%c*dx-W/2,z=Math.floor(i/c)*dx-D/2,col=depthColor(h),sub=r*c<=10000?4:1;
 const point=(X:number,Z:number,water:boolean)=>[X,(groundAt(t,(X+W/2)/e.scale,(Z+D/2)/e.scale,e.minZ)+(water?h:0))*e.scale*e.vertical+(water?.00018:0),Z];
 for(let a=0;a<sub;a++)for(let b=0;b<sub;b++){const X=x+a*dx/sub,Z=z+b*dx/sub,d=dx/sub;quad(v,cl,point(X,Z,true),point(X,Z+d,true),point(X+d,Z+d,true),point(X+d,Z,true),col);}
 for(const [j,a,b] of [[i%c>0?i-1:-1,[x,z],[x,z+dx]],[i%c<c-1?i+1:-1,[x+dx,z+dx],[x+dx,z]],[i>=c?i-c:-1,[x+dx,z],[x,z]],[i<(r-1)*c?i+c:-1,[x,z+dx],[x+dx,z+dx]]] as [number,number[],number[]][]){if(at(j))continue;for(let k=0;k<sub;k++){const u=k/sub,vv=(k+1)/sub,A=[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u],B=[a[0]+(b[0]-a[0])*vv,a[1]+(b[1]-a[1])*vv];quad(v,cl,point(A[0],A[1],true),point(B[0],B[1],true),point(B[0],B[1],false),point(A[0],A[1],false),col);}}
 }

 e.water.geometry.dispose();e.water.geometry=geometry(v,cl);e.renderer.domElement.dataset.wetCells=String(wet);
}
function dispose(o:THREE.Object3D){o.traverse(x=>{if(x instanceof THREE.Mesh||x instanceof THREE.LineSegments){x.geometry.dispose();const m=Array.isArray(x.material)?x.material:[x.material];m.forEach(a=>a.dispose());}});}
export default function FloodScene({terrain,depth,rain,urban,rainVisible,waterVisible=true,playing=false,suspended=false,label,mask}:Props){
 const host=useRef<HTMLDivElement>(null),engine=useRef<Engine|null>(null),latest=useRef({rain,rainVisible,playing,mask,depth,suspended});latest.current={rain,rainVisible,playing,mask,depth,suspended};
 const [showLabels,setShowLabels]=useState(true);const labelsEnabled=useRef(true);labelsEnabled.current=showLabels;const [error,setError]=useState(''),[stats,setStats]=useState({buildings:0,roads:0,labels:0}),[ready,setReady]=useState(false),[vertical,setVertical]=useState(3);
 const reduced=useMemo(()=>typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,[]);
 useEffect(()=>{const el=host.current;if(!el)return;let renderer:THREE.WebGLRenderer|undefined,scene:THREE.Scene|undefined,controls:OrbitControls|undefined,resize:ResizeObserver|undefined,raf=0,disposed=false;setError('');setReady(false);
 try{
 const [r,c]=terrain.shape,n=r*c;if(!Number.isInteger(r)||!Number.isInteger(c)||n>100000||terrain.z.length!==n||terrain.corners.length!==4||Array.from(terrain.z).some(v=>!Number.isFinite(v)))throw Error('Malla 3D incompatible');
 const minZ=Array.from(terrain.z).reduce((s,v)=>Math.min(s,v),Infinity),scale=1/(Math.max(r,c)*terrain.cellM),W=c*terrain.cellM*scale,D=r*terrain.cellM*scale;
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer:false});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.domElement.setAttribute('aria-hidden','true');renderer.domElement.dataset.scene3d='true';el.appendChild(renderer.domElement);
 scene=new THREE.Scene();scene.background=new THREE.Color('#dce8ef');scene.add(new THREE.HemisphereLight('#f5faff','#7e8b82',2.1));const sun=new THREE.DirectionalLight('#fff8e7',2.2);sun.position.set(-1,2,1);scene.add(sun);
 const camera=new THREE.PerspectiveCamera(42,1,.001,20);controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.minDistance=.12;controls.maxDistance=4;controls.maxPolarAngle=Math.PI*.47;
 const maxY=Array.from(terrain.z).reduce((s,v)=>Math.max(s,v),minZ);const reset=()=>{controls!.target.set(0,(maxY-minZ)*scale*vertical*.35,0);camera.position.set(1.03,.85,1.12);controls!.update();};reset();
 scene.add(new THREE.Mesh(land(terrain,minZ,scale,vertical),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.95,side:THREE.DoubleSide})));
 const group=new THREE.Group();const urbanData=urbanMeshes(terrain,urban,minZ,scale,vertical,group,el);const counts={buildings:urbanData.buildings,roads:urbanData.roads,labels:urbanData.labels.length};scene.add(group);setStats(counts);renderer.domElement.dataset.roadSegments=String(counts.roads);renderer.domElement.dataset.labelCount=String(counts.labels);renderer.domElement.dataset.smoothTerrain='true';
 const water=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.24,metalness:.08,transparent:true,opacity:.82,depthWrite:false,side:THREE.DoubleSide}));water.renderOrder=2;scene.add(water);
 const rainBuffer=new Float32Array(900*6),drops=new Float32Array(900*3),rainGeo=new THREE.BufferGeometry();rainGeo.setAttribute('position',new THREE.BufferAttribute(rainBuffer,3).setUsage(THREE.DynamicDrawUsage));rainGeo.setDrawRange(0,0);
 const rainLines=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:'#3974b5',transparent:true,opacity:.85,depthWrite:false}));rainLines.frustumCulled=false;rainLines.renderOrder=3;scene.add(rainLines);
 const e:Engine={renderer,scene,camera,controls,water,rain:rainLines,rainBuffer,drops,dropCells:[],terrain,minZ,scale,vertical,reset,stats:counts,labels:urbanData.labels};engine.current=e;updateWater(e,latest.current.depth,latest.current.mask,waterVisible);
 const size=()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h){renderer!.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}};resize=new ResizeObserver(size);resize.observe(el);size();
 let previous=0,lastRain:ArrayLike<number>|null=null,lastMask:Uint8Array|null|undefined;let tick=0;
 const loop=(now:number)=>{if(disposed)return;raf=requestAnimationFrame(loop);if(latest.current.suspended||now-previous<33)return;const dt=Math.min(.06,(now-previous)/1000||.033);previous=now;
 const l=latest.current;if(l.rain!==lastRain||l.mask!==lastMask){lastRain=l.rain;lastMask=l.mask;e.dropCells=[];if(l.rain)for(let i=0;i<n;i++){const rate=l.rain[i];if(Number.isFinite(rate)&&rate>0){const weight=Math.max(1,Math.min(12,Math.ceil(rate/2)));for(let j=0;j<weight;j++)e.dropCells.push(i);}}
 for(let j=0;j<900;j++){drops[j*3]=seed(j*19+3);drops[j*3+1]=seed(j*41+5);drops[j*3+2]=seed(j*79+8);}}
 const mean=e.dropCells.length?e.dropCells.length/n:0,count=l.rainVisible&&e.dropCells.length?Math.min(900,Math.max(140,Math.round(400*Math.sqrt(mean)))):0;
 for(let j=0;j<count;j++){const cell=e.dropCells[Math.min(e.dropCells.length-1,Math.floor(seed(j*103+17)*e.dropCells.length))],x=(cell%c+drops[j*3])*terrain.cellM*scale-W/2,z=(Math.floor(cell/c)+drops[j*3+1])*terrain.cellM*scale-D/2;const surface=(groundAt(terrain,(x+W/2)/scale,(z+D/2)/scale,minZ)+((!l.mask||l.mask[cell])?Math.max(0,l.depth[cell]||0):0))*scale*vertical;const rate=l.rain?.[cell]??0;if(!reduced)drops[j*3+2]=(drops[j*3+2]+1-dt*(.85+Math.min(rate,30)*.025))%1;const y=surface+drops[j*3+2]*.26;const len=.012+Math.min(rate,30)*.0005;rainBuffer.set([x,y,z,x+.003,Math.max(surface,y-len),z+.002],j*6);}
 rainGeo.setDrawRange(0,count*2);rainGeo.attributes.position.needsUpdate=true;renderer!.domElement.dataset.rainDrops=String(count);renderer!.domElement.dataset.renderTick=String(++tick);renderer!.render(scene!,camera);if(tick%3===0){renderer!.domElement.dataset.visibleLabels=String(layoutLabels(e.labels,camera,el,labelsEnabled.current));}
 };raf=requestAnimationFrame(loop);setReady(true);
 const lost=(ev:Event)=>{ev.preventDefault();setError('Se perdió el contexto WebGL. Vuelve a abrir la vista o utiliza el mapa 2D.');};renderer.domElement.addEventListener('webglcontextlost',lost);
 return()=>{disposed=true;cancelAnimationFrame(raf);resize?.disconnect();controls?.dispose();renderer?.domElement.removeEventListener('webglcontextlost',lost);if(scene)dispose(scene);renderer?.dispose();renderer?.domElement.remove();el.querySelectorAll('.flood-map-label').forEach(x=>x.remove());engine.current=null;};
 }catch(e){setError(e instanceof Error?e.message:String(e));disposed=true;cancelAnimationFrame(raf);resize?.disconnect();controls?.dispose();if(scene)dispose(scene);renderer?.dispose();renderer?.domElement.remove();el.querySelectorAll('.flood-map-label').forEach(x=>x.remove());engine.current=null;}
 },[terrain,urban,vertical,reduced]);
 useEffect(()=>{if(engine.current)updateWater(engine.current,depth,mask,waterVisible);},[depth,mask,waterVisible,ready]);
 return <div className="flood-scene"><div className="flood-scene-tools"><button type="button" onClick={()=>engine.current?.reset()}>Restablecer cámara</button><label>Escala vertical <select value={vertical} onChange={e=>setVertical(+e.target.value)}><option value={1}>Real ×1</option><option value={3}>Ampliada ×3</option><option value={6}>Ampliada ×6</option></select></label><label><input type="checkbox" checked={showLabels} onChange={e=>setShowLabels(e.target.checked)}/> Nombres de calles y lugares</label><span>{stats.roads} segmentos · {stats.labels} rótulos · </span><span>{stats.buildings?stats.buildings.toLocaleString('es-PE')+' huellas extruidas':'Sin huellas locales cargadas'}</span></div><div className="flood-viewport" ref={host} role="img" aria-label={label}>{error&&<div className="flood-scene-error" role="alert">Vista 3D no disponible: {error}</div>}<div className="flood-compass" aria-hidden="true">N ↑</div></div><div className="flood-legend"><span><i style={{background:'#7f9d85'}}/>Terreno interpolado</span><span><i style={{background:'#879198'}}/>Calles y vías</span><span><i style={{background:'#38c8df'}}/>5–15 cm</span><span><i style={{background:'#168fbe'}}/>15–30 cm</span><span><i style={{background:'#1263ad'}}/>≥ 30 cm</span><span><i style={{background:'#2366b0'}}/>Lluvia ilustrativa</span></div><p className="flood-note">Arrastra para rotar; rueda o pellizco para acercar. Escala vertical ×{vertical} aplicada a terreno, agua y edificios; las cifras conservan unidades reales. Terreno suavizado solo para visualización: la resolución hidráulica no cambia. Ancho de vía, alturas y bases de edificios aproximados. Lluvia ilustrativa sobre el dominio. © OpenStreetMap contributors · Overture Maps Foundation.</p></div>;
}
