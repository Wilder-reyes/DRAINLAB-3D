const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const m=require('./metro-water.js');
const zero=Buffer.alloc(8).toString('base64'), raw=Buffer.alloc(8);
[0,50,300,1000].forEach((v,i)=>raw.writeUInt16LE(v,2*i));
const fixture={shape:[2,2],cell_m:90,corners:[[0,1],[1,1],[1,0],[0,0]],frames:[zero,raw.toString('base64')],times_h:[0,1],area_km2:.0324,kind:'scenario',warning:'fixture'};
const d=m.normalize(fixture), out=new Float32Array(4);
assert.equal(m.blend(d,.5,out)[3],.5);
assert.equal(m.blend(d,-1,out)[3],0);
assert.equal(m.blend(d,2,out)[3],1);
assert.equal(m.measures(d.frames[1],90,.3).high,.0162);
assert.equal(m.waterRGBA(0)[3],0);
assert.throws(()=>m.decode('AA==',4));
assert.throws(()=>m.normalize({...fixture,times_h:[0,0]}));
console.log('PASS 7 raster contracts');
const ui={},canvases=[];const parent={open:false};
class Element{
 constructor(tag){this.tagName=tag;this.children=[];this.style={};this.dataset={};this.classList={toggle(){}};this.checked=false;this.value='';this.width=0;this.height=0;this.textContent='';this.draws=0;}
 setAttribute(k,v){this[k]=v;}
 append(...a){this.children.push(...a);}
 appendChild(e){this.children.push(e);return e;}
 addEventListener(){}
 closest(){return parent;}
 querySelectorAll(){return Object.values(ui);}
 set innerHTML(s){for(const x of s.matchAll(/<(input|select|button|canvas|strong|div|label)[^>]*data-k="([^"]+)"[^>]*>/g)){const n=new Element(x[1]);n.dataset.k=x[2];n.checked=x[0].includes('checked');ui[x[2]]=n;}Object.assign(ui.rain,{value:'82'});Object.assign(ui.duration,{value:'1'});Object.assign(ui.speed,{value:'1'});Object.assign(ui.threshold,{value:'.3'});Object.assign(ui.preview,{width:280,height:260});}
 getContext(){return {createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:()=>this.draws++,drawImage:()=>this.draws++,clearRect(){},fillRect(){},fillStyle:'',imageSmoothingEnabled:false};}
}
const document={head:new Element('head'),createElement:t=>{const e=new Element(t);if(t==='canvas')canvases.push(e);return e;}};
const layers=new Map,sources=new Map,events={},container=new Element('div');container.clientWidth=1200;
let loaded=false,calls=0,frames=0,fail=false,forecastRequest=null;
const map={getContainer:()=>container,isStyleLoaded:()=>loaded,getLayer:id=>layers.get(id),getSource:id=>sources.get(id),addSource:(id,s)=>sources.set(id,{...s,play(){},pause(){}}),addLayer:l=>layers.set(l.id,l),removeLayer:id=>layers.delete(id),removeSource:id=>sources.delete(id),setLayoutProperty:(id,k,v)=>{layers.get(id)[k]=v},fitBounds(){},triggerRepaint(){frames++},on:(name,cb)=>{events[name]=cb},easeTo(){},setTerrain(){},getTerrain(){return null}};
let raf;
const window={DrainlabMap:{init(){},paint(){},select(){}},matchMedia:()=>({matches:true})};
const ctx={window,document,location:{origin:'https://example.test'},atob,Float32Array,Uint8ClampedArray,Math,Number,Array,Object,Map,WeakMap,AbortController,performance:{now:()=>100},fetch:async(url,opt)=>{calls++;if(url==='/api/v7/forecast/scenario'){forecastRequest=JSON.parse(opt.body);return {ok:true,json:async()=>({...fixture,kind:'historical_reconstruction',start_utc:'2017-03-27T05:00:00+00:00',weather:{provider:'NASA test fixture',locations:[{forecast_or_history_rain_mm:2,antecedent_rain_mm:1}]},ai:{status:'experimental_shadow',final_ai_frame:raw.toString('base64'),final_reference_frame:zero}})}}return {ok:!fail,json:async()=>fail?{detail:'test failure'}:fixture}},setTimeout:()=>1,clearTimeout(){},requestAnimationFrame:cb=>{raf=cb;return 1},cancelAnimationFrame(){}};
vm.runInNewContext(fs.readFileSync('metro-water.js','utf8'),ctx);
(async()=>{
 window.DrainlabMap.init(map);
 assert.equal(calls,0,'No implicit compute');
 await ui.run.onclick();
 assert.equal(calls,1);
 assert.ok(ui.preview.draws>0,'Fallback renders before map style');
 assert.ok(parent.open,'Fallback becomes visible');
 assert.equal(sources.size,0);
 loaded=true;events.idle();
 assert.equal(sources.size,3);
 ui.seek.value='1';ui.seek.oninput();
 assert.ok(ui.max.textContent.includes('1,00')||ui.max.textContent.includes('1.00'));
 loaded=false;const n=frames;ui.impact.checked=true;ui.impact.onchange();
 assert.ok(frames>n,'Existing animated sources must continue drawing while style reports busy');
 assert.equal(layers.get('dl53-impact').visibility,'visible');
 ui.water.checked=false;ui.water.onchange();assert.equal(layers.get('dl53-water').visibility,'none');
 ui.seek.value='.5';ui.seek.oninput();ui.speed.value='16';ui.play.onclick();assert.ok(raf);
 raf(250);assert.ok(Number(ui.seek.value)>.5);ui.play.onclick();
 fail=true;await ui.run.onclick();assert.ok(ui.status.textContent.includes('test failure'));assert.equal(ui.run.disabled,false);
 ui.local.onclick();assert.equal(sources.size,0);assert.equal(ui.max.textContent,'—');
 fail=false;ui.fmode.value='imerg';ui.scope.value='metro';ui.archive.value='2017-03-27';ui.fhours.value='6';await ui.fcast.onclick();assert.equal(forecastRequest.day,'2017-03-27');assert.equal(forecastRequest.mode,'imerg');assert.equal(ui.aiselect.disabled,false);ui.aiselect.value='ai';ui.aiselect.onchange();assert.ok(ui.clock.textContent.includes('CNN-GRU'));ui.aiselect.value='reference';ui.aiselect.onchange();assert.ok(ui.clock.textContent.includes('Física cerrada'));console.log('PASS forecast request, date, independent AI/reference views');
 events.remove();console.log('PASS 15 browser-controller regressions with mock DOM/MapLibre: explicit compute, fallback, style reload, frame drawing, layer toggles, speed, errors, reset');
})().catch(e=>{console.error(e);process.exitCode=1});
