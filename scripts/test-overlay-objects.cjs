'use strict';
// Overlay objects: separation band, figure underneath, one-cell object line. Mechanics only.
const assert=require('node:assert/strict');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const {assertOverlayObjects,planOverlayObjects,drawOverlayObjects,underneathSource}=require('./source-overlay-objects.cjs');
let passed=0;const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const BG='#FDF4E2',K='#150D0A',s='#FECAA5',G='#B9813D';
const palette=[BG,K,s,G].map(hex=>({hex,rgb:[1,3,5].map(o=>parseInt(hex.slice(o,o+2),16))}));
const plan={regions:[{material:'skin',colors:[s]},{material:'gold',colors:[G]}]};
const hex=c=>parseInt(c.slice(1)+'ff',16);
const circle=(cx,cy,r,n=24)=>Array.from({length:n},(_,k)=>[cx+r*Math.cos(2*Math.PI*k/n),cy+r*Math.sin(2*Math.PI*k/n)]);
const entry=extra=>({material:'gold',color:G,width:8,paths:[{points:circle(80,80,40),closed:true}],observation:'Round gold rim between two dark lines.',...extra});
const policy=extra=>({layout:'joint-source-band',background:BG,colors:[K],overlayObjects:[entry()],...extra});
// Source 160x160 (grid 20x20 at 8 px): skin face, a rim of radius 40 drawn ink/gold/ink, and a
// horizontal ink crease at y=60 that passes under the rim.
const source=()=>{const p=new PNG({width:160,height:160});for(let y=0;y<160;y++)for(let x=0;x<160;x++){const d=Math.hypot(x+.5-80,y+.5-80);
  let c=s;if(y===60)c=K;if(Math.abs(d-40)<=1.5)c=G;else if(Math.abs(d-40)<=3.5)c=K;p.data.writeUInt32BE(hex(c),(y*160+x)*4);}return p;};
const nb=(set,p,w)=>{let n=0;const x=p%w,y=(p-x)/w;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&set.has((y+dy)*w+x+dx))n++;return n;};
test('a closed rim becomes one closed one-cell line around its centre',()=>{
 const r=planOverlayObjects(source(),palette,policy(),plan,20,20),cells=new Set(r.objects[0].cells);
 assert.ok(cells.size>=16,'ring cells '+cells.size);
 for(const p of cells){const d=Math.hypot(p%20+.5-10,(p/20|0)+.5-10);assert.ok(Math.abs(d-5)<=1.2,'cell off the rim '+p);assert.ok(nb(cells,p,20)>=2,'open end at '+p);}
 const seen=new Set([[...cells][0]]),q=[[...cells][0]];for(let i=0;i<q.length;i++){const x=q[i]%20,y=q[i]/20|0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const t=(y+dy)*20+x+dx;if(cells.has(t)&&!seen.has(t)){seen.add(t);q.push(t);}}}
 assert.equal(seen.size,cells.size,'one connected line');
});
test('the figure underneath has no rim: band pixels take nearby non-ink colour, the crease stops at the rim',()=>{
 const src=source(),r=planOverlayObjects(src,palette,policy(),plan,20,20),u=underneathSource(PNG,src,r.band,palette,policy());
 for(let y=0;y<160;y++)for(let x=0;x<160;x++){const d=Math.hypot(x+.5-80,y+.5-80);if(Math.abs(d-40)<=3.5)assert.ok(r.band.has(y*160+x),'rim pixel outside band '+x+','+y);}
 for(const q of r.band)assert.equal(u.data.readUInt32BE(q*4),hex(s),'band pixel '+q);
 for(let x=0;x<160;x++){const d=Math.hypot(x+.5-80,60.5-80);if(Math.abs(d-40)>3.5+1)assert.equal(u.data.readUInt32BE((60*160+x)*4),hex(K),'crease outside band kept at '+x);}
 assert.deepEqual(src.data,source().data,'the original source is not modified');
});
test('drawing skips owned cells and reports them; an open path keeps its end cells',()=>{
 const r=planOverlayObjects(source(),palette,policy(),plan,20,20),img=new PNG({width:20,height:20});img.data.fill(0);
 const owned=new Set(r.objects[0].cells.slice(0,3)),d=drawOverlayObjects(img,r,owned);
 assert.equal(d.objects[0].interrupted,3);assert.equal(d.objects[0].cells,r.objects[0].cells.length-3);
 for(const p of owned)assert.equal(img.data.readUInt32BE(p*4),0);
 const o=planOverlayObjects(source(),palette,policy({overlayObjects:[entry({paths:[{points:[[10,100],[70,100]],closed:false}]})]}),plan,20,20);
 assert.ok(o.objects[0].cells.includes(12*20+1)&&o.objects[0].cells.includes(12*20+8),'end cells');
 assert.equal(planOverlayObjects(source(),palette,{layout:'joint-source-band',background:BG,colors:[K]},plan,20,20),null);
});
test('declarations are checked',()=>{
 const bad=[[{overlayObjects:[entry({material:'cloth'})]},/not a material region/],[{overlayObjects:[entry({color:s})]},/material colours/],
  [{overlayObjects:[entry({width:0})]},/width/],[{overlayObjects:[entry({paths:[]})]},/centreline paths/],
  [{overlayObjects:[entry({paths:[{points:[[1,1],[2,2]],closed:true}]})]},/\[x,y\]/],[{overlayObjects:[entry({paths:[{points:[[1,1],[200,2]],closed:false}]})]},/leaves the source/],
  [{overlayObjects:[entry({paths:[{points:[[1,1],[2,2]]}]})]},/\{points, closed\}/],[{overlayObjects:[entry({observation:' '})]},/source observation/],
  [{overlayObjects:[entry({cells:[1]})]},/entry is/],[{layout:'one-pixel'},/joint-source-band/],[{overlayObjects:[]},/non-empty/]];
 for(const [extra,re] of bad)assert.throws(()=>assertOverlayObjects(policy(extra),plan,palette,source()),re);
 assert.throws(()=>assertOverlayObjects(policy(),null,palette,source()),/material regions/);
});
console.log(JSON.stringify({passed,scope:'Overlay object mechanics; visual review still required.'}));
