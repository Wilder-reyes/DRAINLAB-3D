import {useEffect,useMemo,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {UrbanContext} from '@/lib/urban-context';
import './FloodScene.css';

export type SceneTerrain={shape:readonly number[];z:ArrayLike<number>;corners:readonly (readonly number[])[];cellM:number};
type Props={terrain:SceneTerrain;depth:ArrayLike<number>;rain:ArrayLike<number>|null;urban?:UrbanContext|null;rainVisible:boolean;waterVisible?:boolean;playing?:boolean;label:string;mask?:Uint8Array|null};
type Engine={renderer:THREE.WebGLRenderer;scene:THREE.Scene;camera:THREE.PerspectiveCamera;controls:OrbitControls;water:THREE.Mesh;rain:THREE.LineSegments;rainBuffer:Float32Array;dropCells:number[];drops:Float32Array;terrain:SceneTerrain;minZ:number;scale:number;vertical:number;reset:()=>void;stats:{buildings:number;roads:number}};
const merc=(p:readonly number[])=>[p[0]*Math.PI/180,Math.log(Math.tan(Math.PI/4+p[1]*Math.PI/360))];
function seed(i:number){return ((Math.imul(i+17,1664525)+1013904223)>>>0)/4294967296;}
function depthColor(h:number){return new THREE.Color(h>=.3?'#1263ad':h>=.15?'#168fbe':'#38c8df');}
function geometry(positions:number[],colors:number[]){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();return g;}
function quad(v:number[],colors:number[],a:number[],b:number[],c:number[],d:number[],color:THREE.Color){for(const p of [a,b,c,a,c,d]){v.push(...p);colors.push(color.r,color.g,color.b);}}
function local(t:SceneTerrain,lon:number,lat:number){const a=merc(t.corners[0]),b=merc(t.corners[1]),d=merc(t.corners[3]),p=merc([lon,lat]),ex=b[0]-a[0],ey=b[1]-a[1],fx=d[0]-a[0],fy=d[1]-a[1],det=ex*fy-ey*fx;if(Math.abs(det)<1e-14)return null;const u=((p[0]-a[0])*fy-(p[1]-a[1])*fx)/det,v=(ex*(p[1]-a[1])-ey*(p[0]-a[0]))/det;return [u*t.shape[1]*t.cellM,v*t.shape[0]*t.cellM];}
function groundAt(t:SceneTerrain,x:number,z:number,min:number){const [r,c]=t.shape,i=Math.max(0,Math.min(r-1,Math.floor(z/t.cellM)))*c+Math.max(0,Math.min(c-1,Math.floor(x/t.cellM)));return t.z[i]-min;}
function urbanMeshes(t:SceneTerrain,urban:UrbanContext|null|undefined,minZ:number,scale:number,vertical:number,group:THREE.Group){
 const [rows,cols]=t.shape,W=cols*t.cellM,D=rows*t.cellM,buildings:THREE.BufferGeometry[]=[],roads:number[]=[];
 const xy=(p:number[])=>local(t,p[0],p[1]);
 for(const f of urban?.buildings.features??[]){if(buildings.length>=3500)break;const g=f.geometry;if(g.type!=='Polygon'&&g.type!=='MultiPolygon')continue;const polygons=g.type==='Polygon'?[g.coordinates]:g.coordinates;
 for(const rings of polygons){const outer=rings[0]?.map(xy);if(!outer?.length||outer.some(p=>!p))continue;const a=outer as number[][],x=a.reduce((s,p)=>s+p[0],0)/a.length,z=a.reduce((s,p)=>s+p[1],0)/a.length;if(x<0||x>W||z<0||z>D||a.some(p=>p[0]<0||p[0]>W||p[1]<0||p[1]>D))continue;
 const h=Number(f.properties?.display_height);if(!Number.isFinite(h)||h<=0||h>150)continue;
 const path=new THREE.Shape();a.forEach((p,i)=>i?path.lineTo(p[0]*scale,-p[1]*scale):path.moveTo(p[0]*scale,-p[1]*scale));path.closePath();
 for(const ring of rings.slice(1)){const hole=new THREE.Path();const pts=ring.map(xy);if(pts.some(p=>!p))continue;(pts as number[][]).forEach((p,i)=>i?hole.lineTo(p[0]*scale,-p[1]*scale):hole.moveTo(p[0]*scale,-p[1]*scale));hole.closePath();path.holes.push(hole);}
 const geo=new THREE.ExtrudeGeometry(path,{depth:h*scale*vertical,bevelEnabled:false,steps:1});geo.rotateX(-Math.PI/2);
 // DSM may include roofs; use lowest local surface under footprint as an approximate base.
 const base=Math.min(...a.map(p=>groundAt(t,p[0],p[1],minZ)));geo.translate(-W*scale/2,base*scale*vertical,-D*scale/2);buildings.push(geo);
 }}
 if(buildings.length){const merged=mergeGeometries(buildings,false);if(merged)group.add(new THREE.Mesh(merged,new THREE.MeshStandardMaterial({color:'#c7c2b5',roughness:.92,side:THREE.DoubleSide})));buildings.forEach(g=>g.dispose());}
 for(const f of urban?.roads.features??[]){const g=f.geometry;if(g.type!=='LineString'&&g.type!=='MultiLineString')continue;for(const line of g.type==='LineString'?[g.coordinates]:g.coordinates)for(let i=1;i<line.length;i++){const a=xy(line[i-1]),b=xy(line[i]);if(!a||!b||[a,b].some(p=>p[0]<0||p[0]>W||p[1]<0||p[1]>D))continue;for(const p of [a,b])roads.push((p[0]-W/2)*scale,(groundAt(t,p[0],p[1],minZ)*vertical+.3)*scale,(p[1]-D/2)*scale);}}
 if(roads.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(roads,3));group.add(new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:'#697987',transparent:true,opacity:.9})));}
 return {buildings:buildings.length,roads:roads.length/6};
}
function land(t:SceneTerrain,min:number,scale:number,vertical:number){
 const [r,c]=t.shape,dx=t.cellM*scale,W=c*dx,D=r*dx,v:number[]=[],cl:number[]=[],hi=Array.from(t.z).reduce((s,x)=>Math.max(s,x),min);
 for(let i=0;i<r*c;i++){const x=(i%c)*dx-W/2,z=Math.floor(i/c)*dx-D/2,h=(t.z[i]-min)*scale*vertical,f=(t.z[i]-min)/Math.max(hi-min,1),col=new THREE.Color().lerpColors(new THREE.Color('#7f9d85'),new THREE.Color('#d4c5a0'),f);quad(v,cl,[x,h,z],[x,h,z+dx],[x+dx,h,z+dx],[x+dx,h,z],col);
 for(const [j,a,b] of [[i%c>0?i-1:-1,[x,z],[x,z+dx]],[i%c<c-1?i+1:-1,[x+dx,z+dx],[x+dx,z]],[i>=c?i-c:-1,[x+dx,z],[x,z]],[i<(r-1)*c?i+c:-1,[x,z+dx],[x+dx,z+dx]]] as [number,number[],number[]][]){const low=j>=0?(t.z[j]-min)*scale*vertical:-.025;if(h>low+.000001)quad(v,cl,[a[0],h,a[1]],[b[0],h,b[1]],[b[0],low,b[1]],[a[0],low,a[1]],col);}
 }
 return geometry(v,cl);
}
function updateWater(e:Engine,depth:ArrayLike<number>,mask:Uint8Array|null|undefined,visible:boolean){
 const t=e.terrain,[r,c]=t.shape,dx=t.cellM*e.scale,W=c*dx,D=r*dx,v:number[]=[],cl:number[]=[];let wet=0;
 const at=(i:number)=>i>=0&&i<r*c&&(!mask||mask[i])&&Number.isFinite(depth[i])&&depth[i]>=.05?depth[i]:0;
 if(visible)for(let i=0;i<r*c;i++){const h=at(i);if(!h)continue;wet++;const x=i%c*dx-W/2,z=Math.floor(i/c)*dx-D/2,g=(t.z[i]-e.minZ)*e.scale*e.vertical,y=g+h*e.scale*e.vertical+.00012,col=depthColor(h);quad(v,cl,[x,y,z],[x,y,z+dx],[x+dx,y,z+dx],[x+dx,y,z],col);
 for(const [j,a,b] of [[i%c>0?i-1:-1,[x,z],[x,z+dx]],[i%c<c-1?i+1:-1,[x+dx,z+dx],[x+dx,z]],[i>=c?i-c:-1,[x+dx,z],[x,z]],[i<(r-1)*c?i+c:-1,[x,z+dx],[x+dx,z+dx]]] as [number,number[],number[]][]){const other=at(j),low=other?Math.max(g,(t.z[j]-e.minZ+other)*e.scale*e.vertical):g;if(y>low)quad(v,cl,[a[0],y,a[1]],[b[0],y,b[1]],[b[0],low,b[1]],[a[0],low,a[1]],col);}
 }
 e.water.geometry.dispose();e.water.geometry=geometry(v,cl);e.renderer.domElement.dataset.wetCells=String(wet);
}
function dispose(o:THREE.Object3D){o.traverse(x=>{if(x instanceof THREE.Mesh||x instanceof THREE.LineSegments){x.geometry.dispose();const m=Array.isArray(x.material)?x.material:[x.material];m.forEach(a=>a.dispose());}});}
export default function FloodScene({terrain,depth,rain,urban,rainVisible,waterVisible=true,playing=false,label,mask}:Props){
 const host=useRef<HTMLDivElement>(null),engine=useRef<Engine|null>(null),latest=useRef({rain,rainVisible,playing,mask,depth});latest.current={rain,rainVisible,playing,mask,depth};
 const [error,setError]=useState(''),[stats,setStats]=useState({buildings:0,roads:0}),[ready,setReady]=useState(false),[vertical,setVertical]=useState(3);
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
 const group=new THREE.Group();const counts=urbanMeshes(terrain,urban,minZ,scale,vertical,group);scene.add(group);setStats(counts);
 const water=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.24,metalness:.08,transparent:true,opacity:.82,depthWrite:false,side:THREE.DoubleSide}));water.renderOrder=2;scene.add(water);
 const rainBuffer=new Float32Array(900*6),drops=new Float32Array(900*3),rainGeo=new THREE.BufferGeometry();rainGeo.setAttribute('position',new THREE.BufferAttribute(rainBuffer,3).setUsage(THREE.DynamicDrawUsage));rainGeo.setDrawRange(0,0);
 const rainLines=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:'#2366b0',transparent:true,opacity:.65,depthWrite:false}));rainLines.frustumCulled=false;rainLines.renderOrder=3;scene.add(rainLines);
 const e:Engine={renderer,scene,camera,controls,water,rain:rainLines,rainBuffer,drops,dropCells:[],terrain,minZ,scale,vertical,reset,stats:counts};engine.current=e;updateWater(e,latest.current.depth,latest.current.mask,waterVisible);
 const size=()=>{const w=el.clientWidth,h=el.clientHeight;if(w&&h){renderer!.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}};resize=new ResizeObserver(size);resize.observe(el);size();
 let previous=0,lastRain:ArrayLike<number>|null=null,lastMask:Uint8Array|null|undefined;let tick=0;
 const loop=(now:number)=>{if(disposed)return;raf=requestAnimationFrame(loop);if(now-previous<33)return;const dt=Math.min(.06,(now-previous)/1000||.033);previous=now;
 const l=latest.current;if(l.rain!==lastRain||l.mask!==lastMask){lastRain=l.rain;lastMask=l.mask;e.dropCells=[];if(l.rain)for(let i=0;i<n;i++){if(l.mask&&!l.mask[i])continue;const rate=l.rain[i];if(Number.isFinite(rate)&&rate>0){const weight=Math.max(1,Math.min(12,Math.ceil(rate/2)));for(let j=0;j<weight;j++)e.dropCells.push(i);}}
 for(let j=0;j<900;j++){drops[j*3]=seed(j*19+3);drops[j*3+1]=seed(j*41+5);drops[j*3+2]=seed(j*79+8);}}
 const mean=e.dropCells.length?e.dropCells.length/n:0,count=l.rainVisible&&e.dropCells.length?Math.min(900,Math.max(40,Math.round(220*Math.sqrt(mean)))):0;
 for(let j=0;j<count;j++){const cell=e.dropCells[Math.min(e.dropCells.length-1,Math.floor(seed(j*103+17)*e.dropCells.length))],x=(cell%c+drops[j*3])*terrain.cellM*scale-W/2,z=(Math.floor(cell/c)+drops[j*3+1])*terrain.cellM*scale-D/2;const surface=(terrain.z[cell]-minZ+((!l.mask||l.mask[cell])?Math.max(0,l.depth[cell]||0):0))*scale*vertical;const rate=l.rain?.[cell]??0;if(!reduced)drops[j*3+2]=(drops[j*3+2]+1-dt*(.85+Math.min(rate,30)*.025))%1;const y=surface+drops[j*3+2]*.26;const len=.012+Math.min(rate,30)*.0005;rainBuffer.set([x,y,z,x+.003,Math.max(surface,y-len),z+.002],j*6);}
 rainGeo.setDrawRange(0,count*2);rainGeo.attributes.position.needsUpdate=true;renderer!.domElement.dataset.rainDrops=String(count);renderer!.domElement.dataset.renderTick=String(++tick);renderer!.render(scene!,camera);
 };raf=requestAnimationFrame(loop);setReady(true);
 const lost=(ev:Event)=>{ev.preventDefault();setError('Se perdió el contexto WebGL. Vuelve a abrir la vista o utiliza el mapa 2D.');};renderer.domElement.addEventListener('webglcontextlost',lost);
 return()=>{disposed=true;cancelAnimationFrame(raf);resize?.disconnect();controls?.dispose();renderer?.domElement.removeEventListener('webglcontextlost',lost);if(scene)dispose(scene);renderer?.dispose();renderer?.domElement.remove();engine.current=null;};
 }catch(e){setError(e instanceof Error?e.message:String(e));disposed=true;cancelAnimationFrame(raf);resize?.disconnect();controls?.dispose();if(scene)dispose(scene);renderer?.dispose();renderer?.domElement.remove();engine.current=null;}
 },[terrain,urban,vertical,reduced]);
 useEffect(()=>{if(engine.current)updateWater(engine.current,depth,mask,waterVisible);},[depth,mask,waterVisible,ready]);
 return <div className="flood-scene"><div className="flood-scene-tools"><button type="button" onClick={()=>engine.current?.reset()}>Restablecer cámara</button><label>Escala vertical <select value={vertical} onChange={e=>setVertical(+e.target.value)}><option value={1}>Real ×1</option><option value={3}>Ampliada ×3</option><option value={6}>Ampliada ×6</option></select></label><span>{stats.buildings?stats.buildings.toLocaleString('es-PE')+' huellas extruidas':'Sin huellas locales cargadas'}</span></div><div className="flood-viewport" ref={host} role="img" aria-label={label}>{error&&<div className="flood-scene-error" role="alert">Vista 3D no disponible: {error}</div>}<div className="flood-compass" aria-hidden="true">N ↑</div></div><div className="flood-legend"><span><i style={{background:'#7f9d85'}}/>Terreno DSM</span><span><i style={{background:'#38c8df'}}/>5–15 cm</span><span><i style={{background:'#168fbe'}}/>15–30 cm</span><span><i style={{background:'#1263ad'}}/>≥ 30 cm</span><span><i style={{background:'#2366b0'}}/>Lluvia ilustrativa</span></div><p className="flood-note">Arrastra para rotar; rueda o pellizco para acercar. Escala vertical ×{vertical} aplicada a terreno, agua y edificios; las cifras conservan unidades reales. Profundidad por celda calculada, no detalle subcelular. Alturas y bases de edificios aproximadas; lluvia visual, no trayectorias físicas medidas.</p></div>;
}
