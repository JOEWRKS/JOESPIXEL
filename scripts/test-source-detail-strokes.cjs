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

// The same eye with no room: its core lies in one cell beside the bar, so the dot would merge into
// the bar: the mark is released (not drawn, dropped or owned) and listed as skipped. So is its pair.
{const src=canvas(rect=>{rect(48,36,53,41,INK);rect(20,45,100,47,INK);});
 const r=detect(src);
 assert.deepStrictEqual([r.cores.length,r.merged.length,r.features.length,r.keptRims.length],[0,0,0,0]);
 assert.ok(r.skipped.some(s=>s.reason==='no room for its dot'),'the release is reported, not hidden');}
{const src=canvas(rect=>{rect(48,36,53,41,INK);rect(20,45,72,47,INK);rect(90,36,95,41,INK);});
 const r=detect(src);
 assert.strictEqual(r.skipped.filter(s=>s.reason==='no room for its dot').length,2,'a pair is released together');
 assert.strictEqual(r.merged.length+r.cores.length,0);}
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
// A figure whose only mark is an eye simplified to its dot has no form features; the dot is still placed
// as ink, reported, and claimed. Straddling four cells, the eye wins none of them by area.
{const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),{buildNative,parsePalette}=require('./build-palette-native.cjs');
 const build=(detail,mouth)=>{const c=canvas(rect=>{rect(12,12,107,107,INK);rect(18,18,101,101,SKIN);rect(45,45,50,50,INK);if(mouth)rect(48,79,71,81,INK);});
  const im=new PNG({width:c.width,height:c.height});c.data.copy(im.data);
  const outlinePolicy={version:1,layout:'joint-source-band',width:1,background:'#FAF8F0',backgroundTolerance:10,colors:['#050505'],sourceStrokeColors:['#050505'],sourceInkRoles:[{name:'ink',kind:'stroke',color:'#050505',paletteColors:['#050505'],observation:'fixture contour'}],...(detail?{detailStrokes:{version:1,method:'isolated-source-marks'}}:{})};
  return buildNative(PNG,im,parsePalette({colors:['#FAF8F0','#050505','#EBBEA5']}),20,20,'#FAF8F0','source-region-area',null,null,null,{version:1,visibility:'not-visible',observation:'fixture',eyes:[]},null,outlinePolicy);};
 for(const mouth of [false,true]){const r=build(true,mouth),core=r.formReport?.detailStrokes?.cores?.[0];
  assert.ok(core?.coreOnly,'the simplified eye is reported, mouth '+mouth);
  for(const [x,y] of core.cells)assert.strictEqual(r.image.data.readUInt32BE((y*20+x)*4),0x050505ff,'its dot is ink, mouth '+mouth);}
 assert.strictEqual(build(false,false).formReport,undefined,'nothing is reported when the option is off');}
// A detected mark the form step cannot place (a short 2 px bar here) is released: the result is the
// one with the option off, where the outline layout draws it, and the release is named in the report.
{const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),{buildNative,parsePalette}=require('./build-palette-native.cjs');
 const run=on=>{const c=canvas(rect=>{rect(12,12,107,107,INK);rect(18,18,101,101,SKIN);rect(48,44,55,45,INK);}),im=new PNG({width:c.width,height:c.height});c.data.copy(im.data);
  const outlinePolicy={version:1,layout:'joint-source-band',width:1,background:'#FAF8F0',backgroundTolerance:10,colors:['#050505'],sourceStrokeColors:['#050505'],sourceInkRoles:[{name:'ink',kind:'stroke',color:'#050505',paletteColors:['#050505'],observation:'fixture contour'}],...(on?{detailStrokes:{version:1,method:'isolated-source-marks'}}:{})};
  return buildNative(PNG,im,parsePalette({colors:['#FAF8F0','#050505','#EBBEA5']}),20,20,'#FAF8F0','source-region-area',null,null,null,{version:1,visibility:'not-visible',observation:'fixture',eyes:[]},null,outlinePolicy);};
 const off=run(false),on=run(true);
 assert.ok(on.image.data.equals(off.image.data),'an unplaced mark is drawn as with the option off');
 assert.deepStrictEqual(on.formReport.detailStrokes.released.map(r=>r.reason),['joint-geometry-unresolved']);
 assert.strictEqual(on.formReport.detailStrokes.used,0);
}
// A curved detected mark: its step goes to the cell with more of its ink, not where the simplified path
// put it (blind round, 2026-12-04: three such steps lost).
{const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),{buildNative,parsePalette}=require('./build-palette-native.cjs');
 const curve=(x,y)=>x>=34&&x<=80&&Math.abs(y-(51+0.082*(x-57)**2/3))<=1;
 const c=canvas(rect=>{rect(12,12,107,107,INK);rect(18,18,101,101,SKIN);for(let y=20;y<100;y++)for(let x=20;x<100;x++)if(curve(x,y))rect(x,y,x,y,INK);}),im=new PNG({width:c.width,height:c.height});c.data.copy(im.data);
 const outlinePolicy={version:1,layout:'joint-source-band',width:1,background:'#FAF8F0',backgroundTolerance:10,colors:['#050505'],sourceStrokeColors:['#050505'],sourceInkRoles:[{name:'ink',kind:'stroke',color:'#050505',paletteColors:['#050505'],observation:'fixture contour'}],detailStrokes:{version:1,method:'isolated-source-marks'}};
 const r=buildNative(PNG,im,parsePalette({colors:['#FAF8F0','#050505','#EBBEA5']}),20,20,'#FAF8F0','source-region-area',null,null,null,{version:1,visibility:'not-visible',observation:'fixture',eyes:[]},null,outlinePolicy);
 const snaps=r.formReport.features.flatMap(f=>f.inkSnaps??[]);assert.ok(snaps.length,'the step is moved');
 for(const s of snaps){assert.ok(s.gain>0);assert.strictEqual(r.image.data.readUInt32BE(s.to*4),0x050505ff);assert.notStrictEqual(r.image.data.readUInt32BE(s.from*4),0x050505ff);}}
// A hairline of fewer pixels than two cell sides is too little ink to stand for a line; one just above it is a mark.
for(const [len,kept] of [[11,false],[12,true]]){const r=detect(canvas(rect=>rect(40,60,40+len-1,60,INK)));
 assert.strictEqual(r.features.length,kept?1:0,len+' px');assert.strictEqual(r.skipped.some(s=>s.reason==='too little ink'),!kept);}
// Two lines whose cells touch are both drawn; a thin line whose cells touch an eye (an iris-like core)
// is left to the outline layout (listed, not dropped or owned).
{const r=detect(canvas(rect=>{rect(40,60,63,63,INK);rect(67,40,67,55,INK);}));assert.strictEqual(r.features.length,2,'two lines stay drawn');}
{const r=detect(canvas(rect=>{rect(50,58,63,66,INK);rect(67,40,67,55,INK);}));
 const left=r.skipped.filter(k=>k.reason==='grid contact, left to the outline');assert.strictEqual(left.length,1);
 assert.ok(!r.merged.some(m=>m.name===left[0].name));
 const owned=new Set([...r.merged,...r.keptRims].flatMap(m=>m.pixels));for(let y=40;y<=55;y++)assert.ok(!owned.has(y*120+67),'its pixels stay free '+y);}
// A stroke with a third or more of its cells beside another line's ink fuses with it: left to the outline.
{const r=detect(canvas(rect=>{rect(40,52,63,53,INK);rect(20,45,100,46,INK);}));
 assert.ok(r.skipped.some(k=>k.reason==='fuses with outline'));assert.strictEqual(r.features.length,0);}
// A drawn line beside a dark shade owns the dark pixels within 2 px, not the shade beyond.
{const shade=[90,60,40],r=detectDetailStrokes(canvas(rect=>{rect(30,58,69,60,INK);rect(30,61,69,75,shade);}),[...palette,{hex:'#5a3c28',rgb:shade}],'#050505','#faf8f0',step);
 assert.strictEqual(r.features.length,1);const rim=new Set(r.keptRims[0].pixels);
 for(let x=34;x<66;x++)assert.ok(rim.has(61*120+x)&&rim.has(62*120+x)&&!rim.has(64*120+x),'shade row '+x);}
// Two small dots whose footprints touch both stay dots (a dotted pattern).
{const r=detect(canvas(rect=>{rect(36,42,41,47,INK);rect(46,52,51,57,INK);}));assert.strictEqual(r.cores.length,2);assert.ok(!r.merged.some(m=>m.reason==='grid-contact'));}
console.log('source-detail-strokes: ok');
// Two detected lines meeting end to end in one grid cell (an apron fold broken in the source) both stay
// drawn, so they share that cell: the build must not stop on it (dark-skin smith source, 2026-12-04).
{const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),{buildNative,parsePalette}=require('./build-palette-native.cjs');
 const c=canvas(rect=>{rect(12,12,107,107,INK);rect(18,18,101,101,SKIN);rect(30,60,49,60,INK);rect(53,63,70,63,INK);}),im=new PNG({width:c.width,height:c.height});c.data.copy(im.data);
 const outlinePolicy={version:1,layout:'joint-source-band',width:1,background:'#FAF8F0',backgroundTolerance:10,colors:['#050505'],sourceStrokeColors:['#050505'],sourceInkRoles:[{name:'ink',kind:'stroke',color:'#050505',paletteColors:['#050505'],observation:'fixture contour'}],detailStrokes:{version:1,method:'isolated-source-marks'}};
 const r=buildNative(PNG,im,parsePalette({colors:['#FAF8F0','#050505','#EBBEA5']}),20,20,'#FAF8F0','source-region-area',null,null,null,{version:1,visibility:'not-visible',observation:'fixture',eyes:[]},null,outlinePolicy);
 assert.strictEqual(r.formReport.detailStrokes.used,2,'both lines are placed');}
// Stand-alone lines (outlinePolicy.standaloneLines) may extend ink they meet end-on: a thin fold whose
// colour is an ink/skin mixture, running from the contour into the face, was dropped as touching ink
// (img4's robe folds, 2026-12-17). A ridge that touches ink and runs alongside it within half a cell
// is still refused, so it cannot merge with the contour.
{const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),{buildNative,parsePalette}=require('./build-palette-native.cjs');
 const MIX=[110,88,78];// nearest the brown fill, on the ink/skin mixture line
 const run=paint=>{const c=canvas(rect=>{rect(12,12,107,107,INK);rect(18,18,101,101,SKIN);paint(rect);}),im=new PNG({width:c.width,height:c.height});c.data.copy(im.data);
  const outlinePolicy={version:1,layout:'joint-source-band',width:1,background:'#FAF8F0',backgroundTolerance:10,colors:['#050505'],sourceStrokeColors:['#050505'],standaloneLines:true,sourceInkRoles:[{name:'ink',kind:'stroke',color:'#050505',paletteColors:['#050505'],observation:'fixture contour'}]};
  return buildNative(PNG,im,parsePalette({colors:['#FAF8F0','#050505','#EBBEA5','#966E5F']}),20,20,'#FAF8F0','source-region-area',null,null,null,{version:1,visibility:'not-visible',observation:'fixture',eyes:[]},null,outlinePolicy);};
 const fold=run(rect=>rect(63,18,63,80,MIX)),inkCells=r=>{let n=0;for(let y=4;y<=13;y++)if(r.image.data.readUInt32BE((y*20+10)*4)===0x050505ff)n++;return n;};
 assert.ok(fold.outlineReport.standaloneLines.length===1,'the fold meeting the contour end-on is a stand-alone line');
 assert.ok(inkCells(fold)>=8,'and is drawn down the face');
 const beside=run(rect=>{rect(19,20,19,90,MIX);rect(18,90,19,90,MIX);});
 assert.strictEqual(beside.outlineReport.standaloneLines.length,0,'a ridge touching the contour and running beside it is refused');
}
