const assert=require('node:assert/strict');
(async()=>{const {priorityClass,waterClass,peakMillimeters}=await import('../src/lib/priority-layer.ts');
assert.deepEqual([0,99,100,299,300,499,500,65535].map(priorityClass),[0,0,1,1,2,2,3,3]);
assert.deepEqual([0,.05,.15,.3,.5].map(waterClass),[0,1,2,3,4]);
const encode=a=>{const b=Buffer.alloc(a.length*2);a.forEach((x,i)=>b.writeUInt16LE(x,i*2));return b.toString('base64')};
assert.deepEqual([...peakMillimeters([encode([0,501,100,299]),encode([300,0,50,500])],4)],[300,501,100,500]);
assert.throws(()=>peakMillimeters([encode([1])],2));
console.log('PASS v0.72 priority thresholds, peak across time and malformed frame rejection');
})().catch(e=>{console.error(e);process.exitCode=1;});
