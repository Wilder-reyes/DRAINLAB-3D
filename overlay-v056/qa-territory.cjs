const assert=require('node:assert/strict'),m=require('./territory-map.js');
const poly={type:'Polygon',coordinates:[[[-80.8,-5.4],[-80.4,-5.4],[-80.4,-5.0],[-80.8,-5.0],[-80.8,-5.4]],[[-80.65,-5.25],[-80.55,-5.25],[-80.55,-5.15],[-80.65,-5.15],[-80.65,-5.25]]]};
assert.deepEqual(m.bbox(poly),[[-80.8,-5.4],[-80.4,-5]]);
const p=m.interior(poly);assert(m.contains(poly.coordinates[0],[p.lon,p.lat]));assert(!m.contains(poly.coordinates[1],[p.lon,p.lat]));
const f={type:'Feature',properties:{code:'200104',name:'CASTILLA'},geometry:poly};assert.equal(m.validateCollection({type:'FeatureCollection',features:[f]},6,'20').features.length,1);
assert.throws(()=>m.validateCollection({type:'FeatureCollection',features:[f,f]},6,'20'));assert.throws(()=>m.validateCollection({type:'FeatureCollection',features:[f]},6,'15'));
assert.deepEqual(m.makeReq('20','manual',6,20),{ubigeo:'20',mode:'manual',hours:6,intensity_mmh:20});assert.deepEqual(m.makeReq('200104','reanalysis',6,0,'2017-03-27'),{ubigeo:'200104',mode:'reanalysis',hours:6,day:'2017-03-27'});
assert.throws(()=>m.makeReq('20','manual',24,100));assert.throws(()=>m.makeReq('200104','imerg',6));assert.throws(()=>m.makeReq('bad','forecast',6));
console.log('PASS 11 national polygon, interior, hierarchy, request and bounds checks');