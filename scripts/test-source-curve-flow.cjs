'use strict';
const assert=require('node:assert/strict'),{layoutCurveFlow,fitSourceCurve,topologySignature}=require('./source-curve-flow.cjs'),{rasterPath}=require('./raster-source-ink-paths.cjs');
const config={version:1,method:'anchored-source-curve'},W=96,H=96,locked=new Set();let tests=0;
const cells=paths=>{const set=new Set();for(const path of paths)for(let i=1;i<path.length;i++)for(const[x,y]of rasterPath(path[i-1],path[i],false))set.add(y*W+x);return set;};
const test=(name,fn)=>{fn();tests++;console.log('PASS '+name);};
const stairs=[[20.5,5.5],[20.5,13.5],[22.5,13.5],[22.5,21.5],[24.5,21.5],[24.5,29.5],[27.5,29.5],[27.5,36.5],[30.5,36.5],[30.5,44.5],[34.5,44.5],[34.5,50.5],[39.5,56.5]];
test('rounded staircase changes with lower elbow energy',()=>{const r=layoutCurveFlow([stairs],W,H,locked,config);assert(r.report.accepted>0);assert.notDeepEqual([...cells(r.paths)],[...cells([stairs])]);assert(r.report.records.filter(r=>r.accepted).every(r=>r.after<r.before&&r.maxMove<=.80000001));assert.deepEqual(r.paths[0][0],stairs[0]);assert.deepEqual(r.paths[0].at(-1),stairs.at(-1));});
test('actual right-angle corner remains byte-identical',()=>{const path=[[10.5,10.5],[10.5,35.5],[40.5,35.5]];const r=layoutCurveFlow([path],W,H,locked,config);assert.deepEqual([...cells(r.paths)],[...cells([path])]);});
test('short acute tip is not rounded away',()=>{const path=[[20.5,20.5],[23.5,16.5],[25.5,21.5]],r=layoutCurveFlow([path],W,H,locked,config);assert.deepEqual(r.paths[0],path);});
test('junction endpoints remain shared',()=>{const other=[stairs.at(-1),[55.5,56.5]],r=layoutCurveFlow([stairs,other],W,H,locked,config);assert.deepEqual(r.paths[0].at(-1),r.paths[1][0]);assert.equal(topologySignature(cells(r.paths),W,H,[0,0,95,95]),topologySignature(cells([stairs,other]),W,H,[0,0,95,95]));});
test('nearby contour and negative-space connectivity survive',()=>{const other=stairs.map(([x,y])=>[x+3,y]),r=layoutCurveFlow([stairs,other],W,H,locked,config);assert.equal(topologySignature(cells(r.paths),W,H,[0,0,95,95]),topologySignature(cells([stairs,other]),W,H,[0,0,95,95]));});
test('closed contour keeps its inside and outside',()=>{const path=[[20.5,20.5],[20.5,50.5],[50.5,50.5],[50.5,20.5],[20.5,20.5]],r=layoutCurveFlow([path],W,H,locked,config);assert.deepEqual([...cells(r.paths)],[...cells([path])]);});
test('rotation does not defeat corner and topology guards',()=>{for(let k=0;k<4;k++){let p=stairs;for(let i=0;i<k;i++)p=p.map(([x,y])=>[95-y,x]);const r=layoutCurveFlow([p],W,H,locked,config);assert(r.report.accepted>0);assert.equal(topologySignature(cells(r.paths),W,H,[0,0,95,95]),topologySignature(cells([p]),W,H,[0,0,95,95]));}});
const {regionTopologyFingerprint,enclosedBackgroundGuards}=require('./source-curve-flow.cjs');
const fixture=()=>{const im={width:12,height:12,data:Buffer.alloc(12*12*4)};for(let y=0;y<12;y++)for(let x=0;x<12;x++)im.data.writeUInt32BE(x>1&&x<10&&y>1&&y<10?0x884422ff:0xffffffff,(y*12+x)*4);return im;};
test('actual filled-region fingerprint detects a new pinhole',()=>{const a=fixture(),b=fixture();b.data.writeUInt32BE(0xffffffff,(5*12+5)*4);assert.notDeepEqual(regionTopologyFingerprint(a,'#ffffff'),regionTopologyFingerprint(b,'#ffffff'));});
test('closed gap location is protected even when component counts agree',()=>{const a=fixture(),b=fixture();a.data.writeUInt32BE(0xffffffff,(5*12+5)*4);b.data.writeUInt32BE(0xffffffff,(5*12+6)*4);const fa=regionTopologyFingerprint(a,'#ffffff'),fb=regionTopologyFingerprint(b,'#ffffff');assert.equal(fa.connectivity,fb.connectivity);assert.notEqual(fa.closedGaps,fb.closedGaps);assert(enclosedBackgroundGuards(a,0xffffffff).has(5*12+6));assert(!enclosedBackgroundGuards(a,0xffffffff).has(0));});
test('protected negative space rejects an otherwise improving displacement',()=>{const first=layoutCurveFlow([stairs],W,H,locked,config),guard=new Set([...cells(first.paths),...cells([stairs])]),blocked=layoutCurveFlow([stairs],W,H,locked,config,guard);assert(first.report.accepted>0);assert.equal(blocked.report.accepted,0);assert(blocked.report.records.some(r=>r.reason==='source negative-space clearance'));});
const {digitizeCurve}=require('./source-curve-flow.cjs');
test('steep smooth line uses one cell per row instead of crossing spurs',()=>{const p=[[10.5,4.5],[15.5,25.5]],out=digitizeCurve(p),rows=new Map();for(const [x,y]of out){if(!rows.has(y))rows.set(y,new Set());rows.get(y).add(x);}assert([...rows.values()].every(r=>r.size===1));assert.equal(rows.size,22);});
test('curve allocation does not depend on artificial segment count',()=>{const a=[10.5,4.5],b=[15.5,25.5],dense=Array.from({length:43},(_,i)=>[a[0]+(b[0]-a[0])*i/42,a[1]+(b[1]-a[1])*i/42]);assert.deepEqual(digitizeCurve(dense),digitizeCurve([a,b]));});
test('digital allocation is reversible and remains eight-connected',()=>{const p=fitSourceCurve(stairs).fitted,a=digitizeCurve(p),b=digitizeCurve([...p].reverse()).reverse();assert.deepEqual(a,b);for(let i=1;i<a.length;i++)assert(Math.max(Math.abs(a[i][0]-a[i-1][0]),Math.abs(a[i][1]-a[i-1][1]))<=1);});
test('smoothing never moves the line onto a cell with no source ink',()=>{
 // A bulging contour pulled onto its chord leaves the source stroke; the vacated cell is then
 // refilled with the neighbouring material (chef sleeve, watering-can rim in the 10-case control).
 const free=layoutCurveFlow([stairs],W,H,locked,config);assert(free.report.accepted>0);
 const onlyOriginal=new Float32Array(W*H);for(const p of cells([stairs]))onlyOriginal[p]=1;
 const guarded=layoutCurveFlow([stairs],W,H,locked,config,new Set(),onlyOriginal);
 assert.equal(guarded.report.accepted,0);assert(guarded.report.records.some(r=>r.reason==='source support'));assert.deepEqual([...cells(guarded.paths)],[...cells([stairs])]);
 const band=new Float32Array(W*H).fill(1),wide=layoutCurveFlow([stairs],W,H,locked,config,new Set(),band);
 assert.equal(wide.report.accepted,free.report.accepted,'inside the source band smoothing is unchanged');
});
console.log(JSON.stringify({tests,status:'PASS',scope:'Curve geometry and guards, not automatic visual approval'}));
