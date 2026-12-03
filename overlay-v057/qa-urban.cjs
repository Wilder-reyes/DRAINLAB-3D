const assert=require('node:assert/strict'),m=require('./urban-map.js');
const f32=a=>{const b=Buffer.alloc(a.length*4);a.forEach((x,i)=>b.writeFloatLE(x,4*i));return b.toString('base64')};
const p={shape:[2,2],origin:[.28,.514],xy_local_f32:f32([0,0,1e-6,0,2e-6,0,0,1e-6,1e-6,1e-6,2e-6,1e-6,0,2e-6,1e-6,2e-6,2e-6,2e-6]),ground_m_f32:f32([20,21,22,23])};
const mesh=m.normalizeMesh(p);assert.equal(mesh.n,4);
assert.equal(m.build(mesh,[0,0,0,0]).length,0);
const h=m.build(mesh,[1,0,0,0]);assert.equal(h.length,24);
for(let i=0;i<h.length;i+=4){assert.equal(h[i+3],1);const scale=Math.cosh(Math.PI*(1-2*(p.origin[1]+h[i+1])))/40075016.68557849;assert.ok(Math.abs(h[i+2]/scale-21)<.00001);}
assert.equal(m.build(mesh,[0,1,1,1]).length,72);
assert.throws(()=>m.build(mesh,[1,2]));
assert.throws(()=>m.build(mesh,[1,-1,0,0]));
assert.throws(()=>m.normalizeMesh({...p,ground_m_f32:f32([20,21,NaN,23])}));
assert.throws(()=>m.normalizeMesh({...p,xy_local_f32:f32([0,0])}));
const i=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];const t=m.translated(i,[.28,.514]);assert.ok(Math.abs(t[12]-.28)<1e-6&&Math.abs(t[13]-.514)<1e-6);assert.throws(()=>m.translated(null,[0,0]));
console.log('PASS water mesh: projected vertices, terrain + depth, dry cells, invalid inputs, matrix translation');