'use strict';
// Region derivation and capacity probe mechanics. Not artwork approval.
const assert=require('node:assert/strict');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const {parsePalette}=require('./build-palette-native.cjs');
const {derive}=require('./derive-material-regions.cjs');
const {probe}=require('./capacity-probe.cjs');
let passed=0;const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const W=24,H=12;
const image=paint=>{const s=new PNG({width:W,height:H});for(let y=0;y<H;y++)for(let x=0;x<W;x++)s.data.set([...paint(x,y),255],(y*W+x)*4);return s;};
const palette=parsePalette({colors:['#FFFFFF','#202020','#A05A36','#9E4A28','#F0F0F0']});
const materials=[
 {material:'background',colors:['#FFFFFF'],baseColor:'#FFFFFF'},
 {material:'ink',colors:['#202020'],baseColor:'#202020'},
 {material:'leather',colors:['#A05A36','#F0F0F0'],baseColor:'#A05A36'},
 {material:'hair',colors:['#9E4A28','#F0F0F0'],baseColor:'#9E4A28'}];
const nearestIsHair=(s,x,y)=>{const i=(y*W+x)*4,d=c=>(s.data[i]-c[0])**2+(s.data[i+1]-c[1])**2+(s.data[i+2]-c[2])**2;return d([158,74,40])<d([160,90,54]);};
const label=(r,x,y)=>r.regions.find(g=>{const[[x0,yy],[x1]]=g.polygon;return yy===y&&x>=x0&&x<x1;}).material;

test('a flat area is assigned as a whole, not pixel by nearest colour',()=>{
 // Leather pouch whose flat body drifts smoothly toward the hair tone on its right third; the
 // drifted pixels are nearer the hair colour but belong to the same connected flat area.
 const s=image((x,y)=>x<2||x>21||y<2||y>9?[255,255,255]:x===2||x===21||y===2||y===9?[32,32,32]:x<12?[160,90,54]:[160-Math.round((x-11)/9),90-Math.round((x-11)*10/9),54-Math.round((x-11)*8/9)]);
 const r=derive(s,palette,materials,{flat:12});
 assert(nearestIsHair(s,20,5),'fixture must contain hair-nearest pixels');
 for(let x=3;x<21;x++)assert.equal(label(r,x,5),'leather','cell '+x);
});
test('a colour shared by two materials follows its surroundings',()=>{
 const s=image((x,y)=>x<12?(x>4&&x<7&&y>4&&y<7?[240,240,240]:[160,90,54]):(x>16&&x<19&&y>4&&y<7?[240,240,240]:[158,74,40]));
 const r=derive(s,palette,materials,{flat:6});
 assert.equal(label(r,5,5),'leather');assert.equal(label(r,17,5),'hair');
});
test('every region is listed in the generated inventory',()=>{
 const s=image(x=>x<12?[160,90,54]:[158,74,40]),r=derive(s,palette,materials);
 const listed=new Set(r.inventory.flatMap(i=>i.regionIds));assert.equal(listed.size,r.regions.length);
});
test('a colour without a material is rejected',()=>{
 assert.throws(()=>derive(image(()=>[255,255,255]),palette,materials.slice(0,3)),/without a material/);
});
test('a declared thin line mark seeds its line material; undeclared it goes to the fill',()=>{
 // Antialiased 3px stroke inside leather: its darkest pixels are never flat, so flat seeding alone
 // gives the whole stroke to leather. The observer declares it as a line mark of ink.
 const s=image((x,y)=>y===5?[60,40,30]:y===4||y===6?[120,80,50]:[160,90,54]);
 const plain=derive(s,palette,materials,{flat:12});assert.equal(label(plain,10,5),'leather');
 const marked=materials.map(m=>m.material==='ink'?{...m,lineMarks:[{name:'seam',sourceRegion:[2,3,20,5],samples:[[60,40,30]],contextSamples:[[160,90,54]],observation:'Thin dark seam across the pouch.'}]}:m);
 const r=derive(s,palette,marked,{flat:12});assert.equal(label(r,10,5),'ink');assert.equal(label(r,10,8),'leather');assert.deepEqual(r.lineMarks,[{material:'ink',name:'seam',pixels:20}]);
 assert.throws(()=>derive(s,palette,materials.map(m=>m.material==='ink'?{...m,lineMarks:[{name:'none',sourceRegion:[2,8,5,2],samples:[[60,40,30]],contextSamples:[[160,90,54]],observation:'x'}]}:m)),/no source pixels/);
});
test('a shared-colour area enclosed by a material that does not list it stops; a mark resolves it',()=>{
 // A 6x6 light disc (shared by leather and hair) inside a 3px ink band: following the surroundings
 // would paint it ink. The observer must say whose it is.
 const s=image((x,y)=>x>=8&&x<14&&y>=3&&y<9?[240,240,240]:x>=5&&x<17?[32,32,32]:[160,90,54]);
 assert.throws(()=>derive(s,palette,materials,{flat:6,minArea:16}),e=>/does not list its colour/.test(e.message)&&e.contradictions[0].bbox.join(',')==='9,4,12,7'&&e.contradictions[0].assigned==='ink');
 assert.doesNotThrow(()=>derive(s,palette,materials,{flat:6,minArea:64}),'smaller than minArea is left to the surroundings');
 const marked=materials.map(m=>m.material==='leather'?{...m,lineMarks:[{name:'button',sourceRegion:[8,3,6,6],samples:[[240,240,240]],contextSamples:[[32,32,32]],observation:'Light button centre inside its ink ring.'}]}:m);
 const r=derive(s,palette,marked,{flat:6,minArea:16});assert.equal(label(r,10,5),'leather');
});
test('a flat area far from every palette colour is reported, not painted silently',()=>{
 const s=image((x,y)=>x>=6&&x<12&&y>=3&&y<9?[228,183,119]:[160,90,54]),r=derive(s,palette,materials,{flat:6,minArea:16});
 assert.equal(r.offPaletteFlatAreas.length,1);assert.deepEqual(r.offPaletteFlatAreas[0].bbox,[7,4,10,7]);assert(r.offPaletteFlatAreas[0].distance>40);
});
test('a flat tone about 20 from its nearest palette colour is reported',()=>{
 // A missing shade (a darker hair or steel tone) sits 19-34 from the nearest entry; the old 40
 // threshold let it fall silently onto the nearest colour, often the outline ink.
 const s=image((x,y)=>x>=6&&x<12&&y>=3&&y<9?[178,100,54]:[255,255,255]),r=derive(s,palette,materials,{flat:6,minArea:16});
 assert.equal(r.offPaletteFlatAreas.length,1);assert.equal(r.offPaletteFlatAreas[0].distance,21);
});
test('a declared line material continues along a thin seam; its thick edges do not grow',()=>{
 // Thick flat ink band x0-5 (seeds ink) with a soft one-sided edge at x6, then leather; a 3px
 // seam at y5-7 runs from the band into the leather. Its core is never flat.
 const s=image((x,y)=>x<6?[32,32,32]:y===6&&x<20?[34,32,32]:(y===5||y===7)&&x<20?[70,50,40]:x===6?[96,64,48]:[160,90,54]);
 const plain=derive(s,palette,materials,{flat:6});assert.equal(label(plain,14,6),'leather','undeclared: the fill takes the seam');
 const r=derive(s,palette,materials.map(m=>m.material==='ink'?{...m,line:true}:m),{flat:6});
 for(let x=7;x<20;x++)assert.equal(label(r,x,6),'ink','seam core '+x);
 assert.equal(label(r,6,2),label(plain,6,2),'one-sided edge of the thick band is unchanged');assert.equal(label(r,14,9),'leather');assert(r.lineContinuityPixels>0);
 assert.throws(()=>derive(s,palette,materials.map(m=>m.material==='ink'?{...m,line:'yes'}:m)),/line must be true/);
});
test('a one-pixel contour with no flat ink anywhere seeds the line material itself',()=>{
 // Background x<10, a one-pixel ink line at x10 (no flat ink core anywhere), leather beyond.
 // Without ridge seeding the floods meet at the line and the contour vanishes (a thin-lined face).
 const s=image(x=>x<10?[255,255,255]:x===10?[34,32,32]:[160,90,54]);
 const r=derive(s,palette,materials.map(m=>m.material==='ink'?{...m,line:true}:m),{flat:6});
 for(let y=0;y<H;y++)assert.equal(label(r,10,y),'ink','contour row '+y);
 assert.equal(label(r,13,5),'leather');assert.equal(label(r,6,5),'background');assert(r.lineRidgeSeeds>0);
});
test('a shared-colour streak touching an outline joins the listing material behind its ramp',()=>{
 // Flat ink band x0-8, a light streak (shared by leather and hair) x9-11 directly against it, one
 // antialias ramp column, then leather. The plain flood reaches the streak from the ink first.
 const s=image((x,y)=>x<9?[32,32,32]:x<12?[240,240,240]:x===12?[200,165,145]:[160,90,54]);
 const r=derive(s,palette,materials,{flat:6});
 assert.equal(label(r,10,5),'leather');assert.equal(r.sharedAreasToListingMaterial.length,1);assert.equal(r.sharedAreasToListingMaterial[0].material,'leather');
});
test('a flat area whose dominant tone is shared is not carried off by a minority unshared vote',()=>{
 // Light disc inside leather: three quarters nearest the shared #F0F0F0, one quarter nearer the
 // white background. Voting only unshared pixels would hand the disc to the background.
 const s=image((x,y)=>x>=8&&x<14&&y>=3&&y<9?((x+y)%4===0?[249,249,249]:[244,244,244]):[160,90,54]);
 const r=derive(s,palette,materials,{flat:16});
 for(const [x,y] of [[9,4],[10,5],[12,7]])assert.equal(label(r,x,y),'leather',x+','+y);
});
test('a material whose colours are all shared needs position marks',()=>{
 const s=image((x,y)=>x>=8&&x<14&&y>=3&&y<9?[240,240,240]:x>=16&&x<20&&y>=3&&y<9?[240,240,240]:[160,90,54]);
 const eye={material:'eye-white',colors:['#F0F0F0'],baseColor:'#F0F0F0'};
 assert.throws(()=>derive(s,palette,[...materials,eye],{flat:6}),/no unshared colour or lineMarks/);
 const marked={...eye,lineMarks:[{name:'eye white',sourceRegion:[8,3,6,6],samples:[[240,240,240]],contextSamples:[[160,90,54]],observation:'Eye white the same white as a highlight elsewhere.'}]};
 const r=derive(s,palette,[...materials,marked],{flat:6});
 assert.equal(label(r,10,5),'eye-white');assert.equal(label(r,17,5),'leather','the same white elsewhere follows its surroundings');
});
test('a dark fill strip is not chained into the outline through its smooth antialias ramp',()=>{
 // ink x0-9 | six-step ramp (each step under the flat threshold) | dark green strip x16-39.
 // The old step-only flood made one area of all three and its ink majority painted the strip ink.
 const pal=parsePalette({colors:['#FFFFFF','#0E1209','#1D301A']}),ramp=t=>[14,18,9].map((v,c)=>Math.round(v+([29,48,26][c]-v)*t));
 const wide=paint=>{const s=new PNG({width:40,height:H});for(let y=0;y<H;y++)for(let x=0;x<40;x++)s.data.set([...paint(x,y),255],(y*40+x)*4);return s;};
 const s=wide(x=>x<10?ramp(0):x<16?ramp((x-9)/7):ramp(1));
 const mats=[{material:'background',colors:['#FFFFFF'],baseColor:'#FFFFFF'},{material:'ink',colors:['#0E1209'],baseColor:'#0E1209',line:true},{material:'cloak',colors:['#1D301A'],baseColor:'#1D301A'}];
 const r=derive(s,pal,mats,{flat:12});
 for(const x of [18,28,38])assert.equal(label(r,x,5),'cloak','strip '+x);assert.equal(label(r,3,5),'ink');assert.equal(r.thinAreasJoinedToLine.length,0);
});
test('a line-thin stretch of outline whose colour drifts nearer a fill tone stays with the line',()=>{
 // A 4 px outline on white whose colour drifts from the ink (x<8) to a shoe-shadow brown-black
 // (x>=14) in small steps: the brown stretch is the same line, not a shoe.
 const pal=parsePalette({colors:['#FFFFFF','#160A15','#26110F','#65372D']}),drift=t=>[22,10,21].map((v,c)=>Math.round(v+([38,17,15][c]-v)*t));
 const s=image((x,y)=>y<4||y>7?[255,255,255]:x<8?drift(0):x<14?drift((x-7)/7):drift(1));
 const mats=[{material:'background',colors:['#FFFFFF'],baseColor:'#FFFFFF'},{material:'ink',colors:['#160A15'],baseColor:'#160A15',line:true},{material:'shoes',colors:['#26110F','#65372D'],baseColor:'#65372D'}];
 const r=derive(s,pal,mats,{flat:12});
 for(const x of [2,16,22])assert.equal(label(r,x,5),'ink','line '+x);assert.equal(r.thinAreasJoinedToLine.length,1);
});
test('a thin dark fill strip between two outlines stays a fill',()=>{
 // ink x0-5 | ramp | 5 px dark brown strip x9-13 | ramp | ink x17-23: thin and chained to the ink,
 // but not darker than what lies beside it, so it is not an outline stretch.
 const pal=parsePalette({colors:['#FFFFFF','#1A120E','#291913','#653F31']}),mix=t=>[26,18,14].map((v,c)=>Math.round(v+([41,25,19][c]-v)*t));
 const s=image(x=>x<6||x>16?mix(0):x<9?mix((x-5)/3):x>13?mix((17-x)/3):mix(1));
 const mats=[{material:'background',colors:['#FFFFFF'],baseColor:'#FFFFFF'},{material:'ink',colors:['#1A120E'],baseColor:'#1A120E',line:true},{material:'brown',colors:['#291913','#653F31'],baseColor:'#653F31'}];
 const r=derive(s,pal,mats,{flat:12});
 for(const x of [10,12])assert.equal(label(r,x,5),'brown','strip '+x);assert.equal(r.thinAreasJoinedToLine.length,0);
});
test('capacity probe keeps the same canvas and writes one-dot ink on the exterior',()=>{
 const s=image((x,y)=>x>=6&&x<18&&y>=3&&y<9?[160,90,54]:[255,255,255]);
 const [a,b]=probe(s,palette,{background:'#FFFFFF',ink:['#202020'],candidates:[[12,6],[6,3]]});
 assert.deepEqual(a.grid,{canvas:[24,12],native:[12,6],cell:2,origin:[0,0]});assert.equal(b.grid.cell,4);
 assert.equal(a.images.expanded.width,24);assert(a.inkCells>0);
 assert.throws(()=>probe(s,palette,{background:'#FFFFFF',ink:['#202020'],candidates:[[7,3]]}),/not divisible/);
});
console.log(JSON.stringify({passed,scope:'Spatial helper and probe mechanics only; the material table and the probe verdicts remain observations.'}));
