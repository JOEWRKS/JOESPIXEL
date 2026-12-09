'use strict';
// Object-coloured lines: which placed ink cells take a declared thin object's colour. Mechanics only.
const assert=require('node:assert/strict');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const {applyObjectLines,assertObjectLines}=require('./object-color-lines.cjs');
let passed=0;const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const BG='#FDF4E2',K='#150D0A',s='#FECAA5',G='#B9813D',g='#F4CB3A';
const palette=[BG,K,s,G,g].map(hex=>({hex,rgb:[1,3,5].map(o=>parseInt(hex.slice(o,o+2),16))}));
const plan={regions:[{material:'skin',colors:[s]},{material:'gold',colors:[G,g]}]};
const entry=extra=>({material:'gold',color:G,sourceRegion:[0,0,40,32],observation:'Gold rim between two dark lines.',...extra});
const policy=extra=>({layout:'joint-source-band',background:BG,colors:[K],objectLines:[entry()],...extra});
const hex=c=>parseInt(c.slice(1)+'ff',16);
// Grid 10x8 at 4 source px per cell (source 40x32). Background frame (row 0/7, col 0/9), ink contour
// (row 1/6, col 1/8), skin inside. Two interior ink lines: a rim at column 3 (source: ink, 2 px gold,
// ink across the cell) and a plain crease at column 6 (ink only). Row 1 is also crossed by gold so a
// contour cell has gold evidence too.
const rows=['..........','.KKKKKKKK.','.KsKssKsK.','.KsKssKsK.','.KsKssKsK.','.KsKssKsK.','.KKKKKKKK.','..........'];
const grid=()=>{const p=new PNG({width:10,height:8}),c={'.':BG,K,s};rows.forEach((r,y)=>[...r].forEach((ch,x)=>p.data.writeUInt32BE(hex(c[ch]),(y*10+x)*4)));return p;};
const source=()=>{const p=new PNG({width:40,height:32});for(let y=0;y<32;y++)for(let x=0;x<40;x++){const ch=rows[y>>2][x>>2];let c={'.':BG,K,s}[ch];
  if(ch==='K'&&(x>>2)===3&&y>=8&&y<24&&(x%4===1||x%4===2))c=g;if((y>>2)===1&&(x>>2)===3&&(x%4===1||x%4===2))c=g;p.data.writeUInt32BE(hex(c),(y*40+x)*4);}return p;};
const lines=()=>{const l=new Set();rows.forEach((r,y)=>[...r].forEach((ch,x)=>{if(ch==='K')l.add(y*10+x);}));return l;};
const at=(p,x,y)=>'#'+p.data.readUInt32BE((y*10+x)*4).toString(16).padStart(8,'0').slice(0,6).toUpperCase();
test('a rim line with gold source evidence takes the gold; a plain crease and the exterior contour stay ink',()=>{
 const p=grid(),r=applyObjectLines(p,source(),policy(),plan,palette,new Set(),lines());
 for(const y of [2,3,4,5])assert.equal(at(p,3,y),G,'rim row '+y);
 for(const y of [2,3,4,5])assert.equal(at(p,6,y),K,'crease row '+y);
 assert.equal(at(p,3,1),K,'contour cell beside background keeps ink even with gold evidence');
 assert.equal(r.cells.length,4);
});
test('cells outside the declared source rectangle, feature cells and non-line cells never change',()=>{
 const a=grid();applyObjectLines(a,source(),policy({objectLines:[entry({sourceRegion:[0,0,40,12]})]}),plan,palette,new Set(),lines());
 assert.equal(at(a,3,2),G);for(const y of [3,4,5])assert.equal(at(a,3,y),K,'outside rectangle row '+y);
 const b=grid();applyObjectLines(b,source(),policy(),plan,palette,new Set([3*10+3]),lines());assert.equal(at(b,3,3),K,'feature cell');
 const c=grid(),l=lines();l.delete(4*10+3);applyObjectLines(c,source(),policy(),plan,palette,new Set(),l);assert.equal(at(c,3,4),K,'filled mass cell');
 const d=grid();assert.equal(applyObjectLines(d,source(),{layout:'joint-source-band',background:BG,colors:[K]},plan,palette,new Set(),lines()),null);
 assert.deepEqual(d.data,grid().data,'no declaration: image untouched');
});
test('declarations are checked',()=>{
 const bad=[[{objectLines:[entry({material:'cloth'})]},/not a material region/],[{objectLines:[entry({color:s})]},/one of the material colours/],
  [{objectLines:[entry({observation:''})]},/source observation/],[{objectLines:[entry({sourceRegion:[0,0,0,4]})]},/\[x,y,w,h\]/],
  [{objectLines:[entry({sourceRegion:[30,0,20,4]})]},/leaves the source/],[{objectLines:[entry(),entry({sourceRegion:[10,10,5,5]})]},/overlap/],
  [{objectLines:[entry({cells:[1]})]},/entry is/],[{layout:'one-pixel'},/joint-source-band/],[{objectLines:[]},/non-empty/]];
 for(const [extra,re] of bad)assert.throws(()=>assertObjectLines(policy(extra),plan,palette,source()),re);
 assert.throws(()=>assertObjectLines(policy(),null,palette,source()),/material regions/);
 assert.throws(()=>applyObjectLines(grid(),source(),policy(),plan,palette,new Set()),/stroke-path cells/);
});
console.log(JSON.stringify({passed,scope:'Object-coloured line mechanics; visual review still required.'}));
