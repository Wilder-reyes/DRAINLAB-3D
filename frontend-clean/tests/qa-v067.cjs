const assert=require('node:assert/strict');
(async()=>{
const {issueInstant,buildingHeight,inspectDepth}=await import('../src/lib/map-inspection.ts');
assert.equal(issueInstant('2026-11-29T00:00'),'2026-11-29T05:00:00.000Z');
assert.equal(issueInstant('2026-11-29T00:30'),null);
assert.equal(issueInstant('2026-02-30T00:00'),null);
assert.equal(buildingHeight({render_height:9}).height,9);
assert.equal(buildingHeight({'building:levels':3}).height,9);
assert.equal(buildingHeight({}).height,6);
const f={shape:[2,2],corners:[[0,1],[1,1],[1,0],[0,0]],frames:[Buffer.from([100,0,200,0,44,1,144,1]).toString('base64')]};
assert.equal(inspectDepth(f,0,.25,.75).depth,.1);assert.equal(inspectDepth(f,0,3,3),null);
console.log('PASS v0.67 time, building height, cell inspection');

})().catch(e=>{console.error(e);process.exitCode=1;});
