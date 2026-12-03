'use strict';
// Synthetic checks for source-detail-strokes.cjs: core-only eyes, eye pairing, the dropped mark's
// antialiased rim, and moving a core dot away from adjacent outline ink.
const assert=require('assert');
const {detectDetailStrokes}=require('./source-detail-strokes.cjs');
const BG=[250,248,240],SKIN=[235,190,165],INK=[5,5,5],RIM=[150,115,100],step=6;
const palette=[['#faf8f0',BG],['#050505',INK],['#ebbea5',SKIN]].map(([hex,rgb])=>({hex,rgb}));
function canvas(paint){const w=120,h=120,data=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const c=x>=12&&x<108&&y>=12&&y<108?SKIN:BG;data.set([...c,255],(y*w+x)*4);}
 const set=(x,y,c)=>data.set([...c,255],(y*w+x)*4),rect=(x0,y0,x1,y1,c)=>{for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)set(x,y,c);};
 paint(rect);return {width:w,height:h,data};}
const detect=src=>detectDetailStrokes(src,palette,'#050505','#faf8f0',step);

// Two small solid eyes at the same height, each with a one-pixel antialiased rim.
{const src=canvas(rect=>{for(const x0 of [36,72]){rect(x0-1,41,x0+6,48,RIM);rect(x0,42,x0+5,47,INK);}});
 const r=detect(src);
 assert.strictEqual(r.cores.length,2,'both eyes keep a core');
 for(const c of r.cores){assert.ok(c.coreOnly,'a two-row eye is simplified to its iris dot');assert.ok(c.pairedWith,'the eyes are paired');assert.strictEqual(c.cells.length,1);}
 const dropped=new Set(r.merged.flatMap(m=>m.pixels));
 assert.ok(dropped.has(41*120+35)&&dropped.has(48*120+78),'a dropped eye owns its antialiased rim');
 assert.ok(!dropped.has(30*120+30),'rim ownership stays near the mark');}

// One eye whose strongest core cell sits next to a long outline bar: the dot moves up into its own
// weaker core cell, which has no outline ink beside it.
{const src=canvas(rect=>{rect(48,33,53,41,INK);rect(20,45,100,47,INK);});
 const r=detect(src);
 assert.strictEqual(r.cores.length,1);const c=r.cores[0];
 assert.ok(c.outlineContact?.moved,'the dot leaves the cell beside the outline bar');
 assert.deepStrictEqual(c.cells,[[8,5]]);assert.deepStrictEqual(c.outlineContact.from,[[8,6]]);}

// The same eye with no room: its core lies in one cell beside the bar, so the contact is reported.
{const src=canvas(rect=>{rect(48,36,53,41,INK);rect(20,45,100,47,INK);});
 const r=detect(src);
 assert.strictEqual(r.cores.length,1);const c=r.cores[0];
 assert.strictEqual(c.outlineContact?.moved,false,'no free core cell is reported, not hidden');
 assert.deepStrictEqual(c.cells,[[8,6]]);}
// Counterexample: the same eyes on a dark fill. The rim rule must own the antialiased pixels and leave
// the flat fill alone (a fixed luminance limit took a 2 px band of plain dark skin).
for(const [fill,rim] of [[[90,60,45],[45,30,24]],[[60,40,32],[30,21,17]],[SKIN,RIM]]){
 const pal=[...palette.filter(p=>p.hex!=='#ebbea5'),{hex:'#'+fill.map(v=>v.toString(16).padStart(2,'0')).join(''),rgb:fill}];
 for(const withRim of [false,true]){
  const src=canvas(rect=>{rect(12,12,107,107,fill);for(const x0 of [36,72]){if(withRim)rect(x0-1,41,x0+6,48,rim);rect(x0,42,x0+5,47,INK);}});
  const r=detectDetailStrokes(src,pal,'#050505','#faf8f0',step),px=r.merged.flatMap(m=>m.pixels);
  assert.strictEqual(r.cores.length,2,'both eyes are found on fill '+fill);
  assert.ok(px.every(q=>{const k=q*4;return fill.some((v,i)=>src.data[k+i]!==v);}),'no flat fill pixel is owned on '+fill);
  if(withRim)assert.strictEqual(new Set(px).size,128,'the whole rim is owned on '+fill);}}

// A flat darker patch (a shadow) beginning right beside a mark is fill, not rim.
{const shade=[120,90,78],src=canvas(rect=>{rect(42,30,70,60,shade);rect(36,42,41,47,INK);rect(84,42,89,47,INK);});
 const r=detectDetailStrokes(src,[...palette,{hex:'#785a4e',rgb:shade}],'#050505','#faf8f0',step);
 const eyes=r.merged.filter(m=>m.reason==='core-only');assert.strictEqual(eyes.length,2);
 for(const q of eyes.flatMap(m=>m.pixels))assert.notDeepStrictEqual([...src.data.subarray(q*4,q*4+3)],shade,'shadow patch is not owned');}

// Corners of flat patches are not marks: square, 45-degree and diamond patches, on light and dark fill.
// A real faint line of the same tone, straight or diagonal, still is.
for(const [fill,shade] of [[SKIN,[120,90,78]],[[200,170,120],[60,50,40]]]){
 const pal=[palette[0],palette[1],{hex:'#'+fill.map(v=>v.toString(16).padStart(2,'0')).join(''),rgb:fill},{hex:'#'+shade.map(v=>v.toString(16).padStart(2,'0')).join(''),rgb:shade}];
 const run=inside=>{const src=canvas(rect=>{rect(12,12,107,107,fill);for(let y=30;y<90;y++)for(let x=30;x<90;x++)if(inside(x,y))rect(x,y,x,y,shade);});
  const r=detectDetailStrokes(src,pal,'#050505','#faf8f0',step);return [...r.features.map(f=>f.name),...r.merged.map(m=>m.name)];};
 for(const [name,inside] of [['square',(x,y)=>x>=40&&x<80&&y>=40&&y<80],['triangle',(x,y)=>x>=40&&y>=40&&x+y<125],['diamond',(x,y)=>Math.abs(x-60)+Math.abs(y-60)<=20]])
  assert.deepStrictEqual(run(inside),[],name+' corners are not marks on '+fill);
 for(const [name,inside] of [['straight',(x,y)=>x>=45&&x<70&&y>=58&&y<61],['diagonal',(x,y)=>x>=45&&x<70&&Math.abs(y-x)<=1],['tapered',(x,y)=>x>=45&&x<70&&Math.abs(y-60)<=(x-45)/10]])
  assert.strictEqual(run(inside).length,1,name+' line is kept on '+fill);}

// A very large black mass (a connected cloak) must not overflow the call stack.
{const w=800,h=800,data=Buffer.alloc(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set([...(x>=50&&x<750&&y>=50&&y<750?INK:BG),255],(y*w+x)*4);
 assert.strictEqual(detect({width:w,height:h,data}).features.length,0);}
// A closed ring (a button) is not a mark; the same ring with a wide gap (an open arc) is.
{const ring=gap=>canvas(rect=>{for(let y=40;y<64;y++)for(let x=40;x<64;x++){const r=Math.hypot(x-51.5,y-51.5);if(r<=11&&r>=8&&!(gap&&y>51&&Math.abs(x-51.5)<8))rect(x,y,x,y,INK);}});
 const closed=detect(ring(false));assert.deepStrictEqual([closed.features.length,closed.merged.length,closed.cores.length],[0,0,0]);assert.ok(closed.skipped.some(s=>s.reason==='closed ring'));
 const open=detect(ring(true));assert.ok(open.features.length+open.merged.length>0,'an open arc is still a mark');}

// A smile whose middle is thicker is a line, not an eye.
{const src=canvas(rect=>{for(let x=30;x<70;x++){const y=60+Math.round(6-((x-50)/20)**2*6);rect(x,y,x,y+(Math.abs(x-50)<7?3:1),INK);}});
 const r=detect(src);assert.strictEqual(r.cores.length,0,'a thick stretch is not a core');assert.strictEqual(r.features.length,1,'the smile stays a stroke');}

// A reserved region (a declared eye) keeps its marks: nothing of them is drawn, dropped or owned here.
{const src=canvas(rect=>{for(const x0 of [36,72])rect(x0,42,x0+5,47,INK);});
 const r=detectDetailStrokes(src,palette,'#050505','#faf8f0',step,{reserved:[[34,40,10,10]]});
 assert.strictEqual(r.cores.length,1);assert.ok(r.merged.flatMap(m=>m.pixels).every(q=>q%120>60));assert.ok(r.skipped.some(s=>s.reason==='reserved region'));}
// A uniformly thick line, straight or diagonal, is a line too, not an eye.
for(const inside of [(x,y)=>x>=30&&x<70&&y>=58&&y<62,(x,y)=>x>=40&&x<70&&Math.abs(x-y)<=3]){
 const src=canvas(rect=>{for(let y=20;y<100;y++)for(let x=20;x<100;x++)if(inside(x,y))rect(x,y,x,y,INK);}),r=detect(src);
 assert.strictEqual(r.cores.length,0);assert.strictEqual(r.features.length,1);}

// A drawn line owns its antialiased rim, and only that (no flat fill).
{const src=canvas(rect=>{rect(30,58,69,62,RIM);rect(30,59,69,61,INK);});
 const r=detect(src);assert.strictEqual(r.features.length,1);const rim=new Set(r.keptRims[0].pixels);
 for(let x=34;x<66;x++)assert.ok(rim.has(58*120+x)&&rim.has(62*120+x),'rim '+x);
 for(const q of rim)assert.notDeepStrictEqual([...src.data.subarray(q*4,q*4+3)],SKIN,'fill is not rim');}
console.log('source-detail-strokes: ok');
