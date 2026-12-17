'use strict';
// Synthetic control-flow/evidence fixtures only. Never artwork approval.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const gate=require('./stage-gates.cjs');
const historical=(ledger,milestone,expected={})=>gate.assertStages(ledger,milestone==='capacity'?2:milestone===1?1:milestone+1,expected);
const {fixtureLedger}=require('./test-stage-gates.cjs');
const observation='Synthetic fixture only; no character or visual-quality approval.';
const pass=()=>({status:'PASS',observation});
function fixtureSixLedger(source,palette,native,grid,through=6){
 const dir=path.dirname(source.path),stem='capacity-fixture-'+grid.cell;
 const asset=(name,b)=>{const p=path.join(dir,stem+'-'+name);fs.writeFileSync(p,b);return {path:p,sha256:crypto.createHash('sha256').update(b).digest('hex')};};
 const colors=require('./build-palette-native.cjs').parsePalette(JSON.parse(fs.readFileSync(palette.path)));
 if(colors.length<2)throw Error('Capacity fixture needs background and ink');
 const bg=colors[0],ink=colors[1];
 const makeCandidate=cell=>{
  const g={canvas:grid.canvas,native:grid.native&&cell===grid.cell?grid.native:grid.canvas.map(v=>Math.floor(v/cell)),cell,origin:cell===grid.cell?(grid.origin??[0,0]):[0,0]};
  const im=new PNG({width:g.native[0],height:g.native[1]}),mask=new PNG({width:im.width,height:im.height}),expanded=new PNG({width:g.canvas[0],height:g.canvas[1]});
  const left=Math.max(0,Math.ceil(-g.origin[0]/cell)),top=Math.max(0,Math.ceil(-g.origin[1]/cell)),right=Math.min(im.width-1,Math.floor((g.canvas[0]-g.origin[0])/cell)-1),bottom=Math.min(im.height-1,Math.floor((g.canvas[1]-g.origin[1])/cell)-1);
  for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){
   const border=x>=left&&x<=right&&y>=top&&y<=bottom&&(x===left||y===top||x===right||y===bottom),p=(y*im.width+x)*4;
   im.data.set([...(border?ink:bg).rgb,255],p);mask.data.set(border?[255,255,255,255]:[0,0,0,255],p);
  }
  for(let y=0;y<expanded.height;y++)for(let x=0;x<expanded.width;x++){
   const nx=Math.floor((x-g.origin[0])/cell),ny=Math.floor((y-g.origin[1])/cell),p=(y*expanded.width+x)*4;
   expanded.data.set(nx>=0&&ny>=0&&nx<im.width&&ny<im.height?im.data.subarray((ny*im.width+nx)*4,(ny*im.width+nx)*4+4):[...bg.rgb,255],p);
  }
  return {id:'cell-'+cell,grid:g,native:asset(cell+'-native.png',PNG.sync.write(im)),expanded:asset(cell+'-expanded.png',PNG.sync.write(expanded)),outlineMask:asset(cell+'-mask.png',PNG.sync.write(mask)),outlineWidth:1,outlineColors:[ink.hex],status:'PASS',observation,
   separations:[],checks:Object.fromEntries(gate.CAPACITY_CHECKS.map(k=>[k,pass()])),boundaries:[{id:'synthetic-contour',...Object.fromEntries(['coverage','width','continuity','flow','clearance'].map(k=>[k,pass()]))}]};
 };
 const candidates=[makeCandidate(grid.cell),makeCandidate(grid.cell===1?2:grid.cell-1)];
 const locked=candidates[0].grid;
 const legacy=fixtureLedger(source,palette,native,locked,5);
 const capacity={stage:2,name:'pixel-capacity',status:'PASS',reviewer:observation,input:source,output:source,reference:source,palette,grid:locked,evidence:candidates.flatMap(c=>[c.native,c.expanded,c.outlineMask]),checks:Object.fromEntries(gate.CAPACITY_CHECKS.map(k=>[k,pass()])),
  selection:{version:1,source,reference:source,background:bg.hex,reason:observation,selectedId:candidates[0].id,requiredBoundaries:[{id:'synthetic-contour',kind:'exterior',observation}],separations:[],noSeparationReason:observation,candidates}};
 legacy.stages[0].grid={canvas:grid.canvas};legacy.stages.splice(1,0,capacity);
 legacy.stages.forEach((s,i)=>{s.stage=i+1;s.name=gate.SIX_NAMES[i];});
 return {version:2,stages:legacy.stages.slice(0,through)};
}
module.exports={fixtureSixLedger};
if(require.main===module){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pixel-capacity-test-'));
 const asset=(name,b)=>{const p=path.join(dir,name);fs.writeFileSync(p,b);return {path:p,sha256:crypto.createHash('sha256').update(b).digest('hex')};};
 const im=new PNG({width:12,height:12});im.data.fill(255);
 const source=asset('source.png',PNG.sync.write(im)),palette=asset('palette.json',JSON.stringify({colors:['#FFFFFF','#222222']}));
 const make=()=>fixtureSixLedger(source,palette,source,{canvas:[12,12],cell:3});
 let passed=0;const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
 test('six stages permit records without automatic visual truth',()=>assert.equal(historical(make(),5).visualTruth,'NOT_AUTOMATICALLY_DETERMINED'));
 test('stage one can leave pixel size undecided',()=>assert.equal(historical(make(),1).next,2));
 test('capacity can finish before design',()=>assert.equal(historical(make(), 'capacity').next,3));
 test('legacy production is blocked',()=>assert.throws(()=>gate.assertProductionStages({version:1},2),/Eight-stage/));
 test('missing capacity cannot be skipped',()=>{const l=make();l.stages.splice(1,1);assert.throws(()=>historical(l,2),/Stage 2/);});
 const reject=(name,mutate,pattern)=>test(name,()=>{const l=make();mutate(l);assert.throws(()=>historical(l,5),pattern);});
 reject('one grid is not a comparison',l=>l.stages[1].selection.candidates.pop(),/at least two/);
 test('explicit fixed size tests capacity without manufacturing an alternative',()=>{const l=make();l.stages[0].execution.fixedGridUserRequest='User explicitly requires 3px';l.stages[1].selection.mode='user-fixed';l.stages[1].selection.candidates.pop();assert.equal(historical(l,2).status,'PASS');});
 reject('fixed size without user evidence is blocked',l=>{l.stages[1].selection.mode='user-fixed';l.stages[1].selection.candidates.pop();},/explicit user grid/);
 test('unspecified size compares candidates without an invented user request',()=>{const l=make();delete l.stages[0].execution.fixedGridUserRequest;l.stages[0].execution.sizeRequest='unspecified';assert.equal(historical(l,2).status,'PASS');});
 reject('unspecified size cannot claim a user-fixed grid',l=>{delete l.stages[0].execution.fixedGridUserRequest;l.stages[0].execution.sizeRequest='unspecified';l.stages[1].selection.mode='user-fixed';l.stages[1].selection.candidates.pop();},/explicit user grid|unspecified size must compare/);
 reject('unspecified size cannot accompany a user request',l=>{l.stages[0].execution.fixedGridUserRequest='User requires 3px';l.stages[0].execution.sizeRequest='unspecified';},/sizeRequest may only/);
 reject('fixed size cannot hide failed boundary capacity',l=>{l.stages[0].execution.fixedGridUserRequest='User requires 3px';l.stages[1].selection.mode='user-fixed';l.stages[1].selection.candidates.pop();l.stages[1].selection.candidates[0].boundaries[0].continuity.status='FAIL';},/unresolved boundary/);
 reject('a failed selected candidate blocks work',l=>l.stages[1].selection.candidates[0].status='FAIL',/selected grid/);
 reject('coverage failure cannot hide in PASS',l=>l.stages[1].selection.candidates[0].boundaries[0].coverage.status='FAIL',/unresolved boundary/);
 reject('lost feature capacity cannot hide in PASS',l=>l.stages[1].selection.candidates[0].checks.requiredForms.status='FAIL',/unresolved capacity/);
 reject('missing boundary scope is blocked',l=>l.stages[1].selection.requiredBoundaries.push({id:'other',kind:'contact',observation}),/omitted/);
 reject('mask must identify saved ink',l=>l.stages[1].selection.candidates[0].outlineColors=['#FFFFFF'],/ink colors/);
 reject('stale probe PNG blocks work',l=>l.stages[1].selection.candidates[0].native.sha256='0'.repeat(64),/file changed/);
 const replacePng=(l,key,mutate)=>{const c=l.stages[1].selection.candidates[0],im=PNG.sync.read(fs.readFileSync(c[key].path));mutate(im);c[key]=asset('mutated-'+key+'.png',PNG.sync.write(im));};
 reject('preview subpixels cannot impersonate the selected grid',l=>replacePng(l,'expanded',im=>im.data.set([255,255,255,255],0)),/exact square grid/);
 reject('extra colors cannot enter a candidate',l=>replacePng(l,'native',im=>im.data.set([1,2,3,255],(im.width+1)*4)),/fixed palette/);
 reject('a forged mask cannot label a fill pixel as ink',l=>replacePng(l,'outlineMask',im=>im.data.set([255,255,255,255],(im.width+1)*4)),/does not match saved ink/);
 reject('clipped ink is not acceptable spare canvas',l=>{l.stages[1].selection.candidates[0].grid.origin=[-1,0];},/crops foreground/);
 test('a rejected alternative does not invalidate a fully reviewed selected candidate',()=>{const l=make(),c=l.stages[1].selection.candidates[1];c.status='FAIL';c.checks.requiredForms.status='FAIL';assert.equal(historical(l,2).status,'PASS');});
 reject('post-selection origin change is forbidden',l=>l.stages[3].grid={...l.stages[3].grid,origin:[1,0]},/grid origin/);
 reject('post-selection size change is forbidden',l=>l.stages[3].grid={...l.stages[3].grid,cell:2},/predecessor/);
 reject('same dot count at another zoom is not another candidate',l=>{const s=l.stages[1].selection;s.candidates[1]={...structuredClone(s.candidates[0]),id:'duplicate-grid'};},/same grid/);
 reject('characterization cannot change during selection',l=>l.stages[1].output=l.stages[1].selection.candidates[0].native,/preserve characterization/);
 test('actual conversion native and origin must match selection',()=>{
  const l=make();assert.throws(()=>historical(l,2,{grid:{canvas:[12,12],cell:3,native:[3,4],origin:[0,0]}}),/selected grid native/);
  assert.throws(()=>historical(l,2,{grid:{canvas:[12,12],cell:3,native:[4,4],origin:[1,0]}}),/selected grid origin/);
 });
 reject('separation inventory cannot be omitted',l=>delete l.stages[1].selection.separations,/separation inventory/);
 reject('an empty separation inventory needs a reason',l=>delete l.stages[1].selection.noSeparationReason,/noSeparationReason/);
 // Two dark bars stacked in a 12x12 source; only the light gap between them changes.
 const barSource=gap=>{const b=new PNG({width:12,height:12});b.data.fill(255);for(let y=0;y<12;y++)for(let x=0;x<12;x++)if((y>=2&&y<5)||(y>=5+gap&&y<8+gap))b.data.set([20,20,20,255],(y*12+x)*4);return asset('bars-'+gap+'.png',PNG.sync.write(b));};
 const sep={id:'bar-gap',observation,window:[2,0,8,12],axis:'vertical'};
 const withBars=(gap,mutate=()=>{})=>{const src=barSource(gap),l=fixtureSixLedger(src,palette,src,{canvas:[12,12],cell:3}),sel=l.stages[1].selection;
  sel.separations=[sep];delete sel.noSeparationReason;
  const {PNG:P}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]})),im=P.sync.read(fs.readFileSync(src.path));
  for(const c of sel.candidates)c.separations=[require('./separation-capacity.cjs').measure(im,sep,c.grid)];mutate(l);return l;};
 test('a source gap wider than half a cell passes capacity',()=>{const l=withBars(4);assert.equal(l.stages[1].selection.candidates[0].separations[0].verdict,'FITS');assert.equal(historical(l,2).status,'PASS');});
 test('a one-pixel source gap cannot pass the selected grid',()=>{const l=withBars(1);assert.equal(l.stages[1].selection.candidates[0].separations[0].verdict,'LIMIT');assert.throws(()=>historical(l,2),/hides separation bar-gap LIMIT/);});
 test('a forged FITS record is replayed from the source',()=>{const l=withBars(1,l=>{l.stages[1].selection.candidates[0].separations[0].verdict='FITS';});assert.throws(()=>historical(l,2),/differs from source replay/);});
 test('a candidate must record every declared separation',()=>{const l=withBars(4,l=>{l.stages[1].selection.candidates[0].separations=[];});assert.throws(()=>historical(l,2),/every declared separation/);});
 test('only the user can accept a capacity-limited separation',()=>{
  const l=withBars(1,l=>{l.stages[1].selection.acceptedSeparationLimits={userRequest:'',ids:['bar-gap']};});assert.throws(()=>historical(l,2),/acceptedSeparationLimits/);
  const ok=withBars(1,l=>{l.stages[1].selection.acceptedSeparationLimits={userRequest:'User accepts the merged bars at this size',ids:['bar-gap']};});assert.equal(historical(ok,2).status,'PASS');
 });
 // Survival on a 4x4 draft of the 12x12 bar source (cell 3): rows 0-1 hold bar one, bar two follows the gap.
 test('survival separates kept, merged and missing features on the draft',()=>{
  const m=require('./separation-capacity.cjs'),src=PNG.sync.read(fs.readFileSync(barSource(4).path)),g={cell:3};
  const draft=rows=>{const n=new PNG({width:4,height:4});n.data.fill(255);for(const y of rows)for(let x=0;x<4;x++)n.data.set([20,20,20,255],(y*4+x)*4);return n;};
  assert.equal(m.measure(src,sep,g).verdict,'FITS');
  const kept=m.survival(src,draft([0,3]),sep,g),merged=m.survival(src,draft([0,1,2,3]),sep,g),gone=m.survival(src,draft([0]),sep,g);
  assert.equal(kept.survivedShare,1);assert.equal(merged.survivedShare,0);assert.equal(gone.survivedShare,null);assert(gone.absent>0);
 });
 test('dark-gap polarity measures a dark notch between light parts like a light gap',()=>{
  const m=require('./separation-capacity.cjs'),src=PNG.sync.read(fs.readFileSync(barSource(4).path)),inv=new PNG({width:12,height:12});
  for(let i=0;i<src.data.length;i+=4){inv.data[i]=255-src.data[i];inv.data[i+1]=255-src.data[i+1];inv.data[i+2]=255-src.data[i+2];inv.data[i+3]=255;}
  const light=m.measure(src,sep,{cell:3}),dark=m.measure(inv,{...sep,polarity:'dark-gap'},{cell:3});
  assert.equal(dark.verdict,light.verdict);assert.equal(dark.heldShare,light.heldShare);
  assert.throws(()=>m.assertSeparation({...sep,polarity:'grey'}),/polarity/);
 });
 test('a gap cell that is a thin feature\'s centre cell does not hold the gap',()=>{
  // cell 8: thick feature rows 0-11, gap 12-20, thin 3 px line 21-23. Cell [16,24) is 5/8 gap, but the line's
  // centre (row 22) is in it, so the line is drawn there: LIMIT. Moving the line to 24-26 frees the cell: FITS.
  const m=require('./separation-capacity.cjs'),make=(a,b)=>{const im=new PNG({width:32,height:40});for(let y=0;y<40;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4,d=y<12||(y>=a&&y<b);im.data[i]=im.data[i+1]=im.data[i+2]=d?0:255;im.data[i+3]=255;}return im;};
  const s={id:'thin',observation:'thick part over a thin line',window:[0,0,32,40],axis:'vertical'};
  assert.equal(m.measure(make(21,24),s,{cell:8}).verdict,'LIMIT');
  assert.equal(m.measure(make(24,27),s,{cell:8}).verdict,'FITS');
 });
 test('a thin line missing inside an area-placed eye is belowCell, not absent; outside it stays absent',()=>{
  // cell 8: thick band rows 0-11, gap 12-21, 2 px line 22-23 (no cell it fills by majority). The draft keeps only the band.
  const m=require('./separation-capacity.cjs'),src=new PNG({width:32,height:40}),nat=new PNG({width:4,height:5});
  for(let y=0;y<40;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4,d=y<12||(y>=22&&y<24);src.data[i]=src.data[i+1]=src.data[i+2]=d?0:255;src.data[i+3]=255;}
  for(let y=0;y<5;y++)for(let x=0;x<4;x++){const i=(y*4+x)*4,d=y<1;nat.data[i]=nat.data[i+1]=nat.data[i+2]=d?0:255;nat.data[i+3]=255;}
  const s={id:'lid',observation:'thick lid over a thin lower lid',window:[0,0,32,40],axis:'vertical'},eye=[[0,0],[32,0],[32,40],[0,40]];
  const out=m.survival(src,nat,s,{cell:8}),inEye=m.survival(src,nat,s,{cell:8},{areaPolygons:[eye]});
  assert(out.absent>0&&out.belowCell===0);assert.equal(inEye.absent,0);assert.equal(inEye.belowCell,out.absent);
  const contract={eyePolicy:{eyes:[{rect:[0,0,32,40],roles:[{family:'lid',geometry:'fill'}]},{rect:[40,0,8,8],roles:[{family:'lid',geometry:'stroke'}]}]}};
  assert.equal(m.areaPlacedEyes(contract).length,1,'a stroke lid is drawn as a line, so its eye is not exempt');
 });
 test('an UNVERIFIED window says why: a window that crosses only one feature is no-crossing',()=>{
  const m=require('./separation-capacity.cjs'),im=new PNG({width:32,height:32});
  for(let y=0;y<32;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4,d=x>=12&&x<20;im.data[i]=im.data[i+1]=im.data[i+2]=d?0:255;im.data[i+3]=255;}
  const r=m.measure(im,{id:'one',observation:'one bar only',window:[0,0,32,32],axis:'horizontal'},{cell:8});
  assert.equal(r.verdict,'UNVERIFIED');assert.match(r.reason,/^no-crossing/);
  const two=new PNG({width:32,height:32});for(let y=0;y<32;y++)for(let x=0;x<32;x++){const i=(y*32+x)*4,d=x<8||x>=24;two.data[i]=two.data[i+1]=two.data[i+2]=d?0:255;two.data[i+3]=255;}
  const f=m.measure(two,{id:'two',observation:'two bars',window:[0,0,32,32],axis:'horizontal'},{cell:8});assert.equal(f.verdict,'FITS');assert.equal(f.reason,undefined);
 });
 test('every formPolicy region and the stage-4 mouthRegion are covered; visible eyes need a mouthRegion',()=>{
  const m=require('./separation-capacity.cjs'),w=require('./run-pixel-workflow.cjs');
  const sel={separations:[],selectedId:'c',candidates:[{id:'c',grid:{cell:3,origin:[0,0]}}]},stages=[0,0,0,{selection:sel}];
  const contract={scale:3,eyePolicy:{visibility:'visible',eyes:[{name:'left',rect:[2,2,4,4]}]},formPolicy:{features:[{name:'frown',sourceRegion:[4,14,8,3]}]},stageChecks:{stages}};
  assert.deepEqual(m.coverageRegions(contract).map(r=>r.name),['eye-left','frown'],'a mouth named frown is covered');
  sel.mouthRegion=[4,14,8,3];assert.deepEqual(m.coverageRegions(contract).map(r=>r.name),['eye-left','frown'],'same rect is not counted twice');
  sel.mouthRegion=[6,18,6,3];assert.deepEqual(m.coverageRegions(contract).map(r=>r.name),['eye-left','frown','mouth-region']);
  const blank=new PNG({width:24,height:24});blank.data.fill(255);
  delete sel.mouthRegion;assert.throws(()=>w.separationCoverageGate(contract,blank),/mouthRegion/);
  sel.mouthRegion=[6,18,6,3];w.separationCoverageGate(contract,blank);
  w.separationCoverageGate({...contract,eyePolicy:{visibility:'not-visible'}},blank);
  const lens={...contract,outlinePolicy:{overlayObjects:[{material:'gold',color:'#DAAD62',width:2,paths:[{points:[[8,2],[14,2],[14,8],[8,8]],closed:true}],observation:'x'}]}};
  assert.throws(()=>w.separationCoverageGate(lens,blank),/separationRims/);
  sel.separationRims=m.rimsOf(lens);w.separationCoverageGate(lens,blank);delete sel.separationRims;
  const inked=new PNG({width:24,height:24});inked.data.fill(255);inked.data.set([30,20,10,255],(2*24+8)*4);
  const solid=m.solidSource(inked,m.rimsOf(lens));assert.deepEqual([...solid.data.subarray((2*24+11)*4,(2*24+11)*4+3)],[30,20,10],'the band takes the rim\'s darkest ink, not pure black');assert.equal(inked.data[(2*24+11)*4],255,'the source itself is not changed');
  const nat=new PNG({width:8,height:8});nat.data.fill(255);nat.data.set([0xDA,0xAD,0x62,255],(0*8+4)*4);nat.data.set([0xDA,0xAD,0x62,255],(7*8+7)*4);
  const sn=m.solidNative(nat,m.rimsOf(lens),{cell:3});assert.equal(sn.data[(0*8+4)*4],0,'rim-coloured cell on the path turns solid');assert.equal(sn.data[(7*8+7)*4],0xDA,'same colour away from the path stays');
 });
 test('a lens rim is a coverage region and counts as one dark line',()=>{
  // 48x48, cell 4: a square rim (ink 1px, gold 2px, ink 1px) around [12,12]-[35,35]; optionally a dark bar right of it.
  const m=require('./separation-capacity.cjs'),img=bar=>{const b=new PNG({width:48,height:48});b.data.fill(255);
   for(let y=0;y<48;y++)for(let x=0;x<48;x++){const d=Math.min(Math.abs(x-12),Math.abs(x-35),Math.abs(y-12),Math.abs(y-35)),inBox=x>=10&&x<=37&&y>=10&&y<=37,ring=inBox&&!(x>=14&&x<=33&&y>=14&&y<=33);
    if(ring)b.data.set(d===2||x===10||x===37||y===10||y===37||x===14||x===33||y===14||y===33?[20,20,20,255]:[218,173,98,255],(y*48+x)*4);
    if(bar&&x>=40&&x<42&&y>=14&&y<34)b.data.set([20,20,20,255],(y*48+x)*4);}return b;};
  const contract={outlinePolicy:{overlayObjects:[{material:'gold',color:'#DAAD62',width:5,paths:[{points:[[12,12],[35,12],[35,35],[12,35]],closed:true}],observation:'x'}]}};
  const regions=m.coverageRegions(contract);assert.equal(regions.length,1);assert.equal(regions[0].name,'overlay-gold-0');
  const plain=m.coverage(img(false),regions,[],{cell:4});assert.deepEqual(plain.map(r=>r.status),['EMPTY','EMPTY','EMPTY','EMPTY'],'ink-gold-ink alone is one line, not two neighbours');
  const withBar=m.coverage(img(true),regions,[],{cell:4});assert.equal(withBar.find(r=>r.side==='right').status,'MISSING');
  const covered=m.coverage(img(true),regions,[{id:'rim-bar',axis:'horizontal',window:[30,16,14,12]}],{cell:4});assert.equal(covered.find(r=>r.side==='right').status,'COVERED');
 });
 test('coverage requires a declared separation on each side with a dark neighbour',()=>{
  // 24x24, cell 3: a dark eye box rows 10-15 cols 6-17, a brow bar rows 5-7 above it; nothing else.
  const m=require('./separation-capacity.cjs'),b=new PNG({width:24,height:24});b.data.fill(255);
  for(let y=0;y<24;y++)for(let x=0;x<24;x++)if((y>=5&&y<8&&x>=6&&x<18)||(y>=10&&y<16&&x>=6&&x<18&&(y===10||y===15||x===6||x===17)))b.data.set([20,20,20,255],(y*24+x)*4);
  const regions=[{name:'eye-left',rect:[6,10,12,6]}],g={cell:3};
  const none=m.coverage(b,regions,[],g),by=k=>r=>r.find(q=>q.side===k).status;
  assert.equal(by('above')(none),'MISSING');for(const k of ['below','left','right'])assert.equal(by(k)(none),'EMPTY');
  const across={id:'brow-lid',observation:'brow over lid',window:[6,3,12,10],axis:'vertical'};
  assert.equal(by('above')(m.coverage(b,regions,[across],g)),'COVERED');
  assert.equal(by('above')(m.coverage(b,regions,[{...across,axis:'horizontal'}],g)),'MISSING','wrong axis does not cover');
  assert.equal(by('above')(m.coverage(b,regions,[{...across,window:[6,0,12,5]}],g)),'MISSING','a window that does not cross the edge does not cover');
  const contract={scale:3,eyePolicy:{visibility:'visible',eyes:[{name:'left',rect:[6,10,12,6]}]},stageChecks:{stages:[0,0,0,{selection:{separations:[across],selectedId:'c',candidates:[{id:'c',grid:{cell:3,origin:[0,0]}}]}}]}};
  const p=m.decisionPacket(contract,b);assert.equal(p.missingSides,0);assert.deepEqual(p.pairs.map(q=>q.verdict),[m.measure(b,across,g).verdict]);
  assert.match(m.packetMarkdown(p),/eye-left above \| COVERED/);
  assert.equal(p.pairs[0].verdict,'LIMIT');assert.equal(p.pairs[0].polarity,'light-gap');
  const fc=p.pairs[0].fitsAtCell;assert(fc<3);
  if(12<=8*fc){const [bx,by,bw,bh]=p.crop.box;assert.deepEqual([bw,bh],[8*fc,8*fc]);assert(bx<=6&&by<=3&&bx+bw>=18&&by+bh>=13,'crop holds the pair window');assert.match(m.packetMarkdown(p),/Crop option: source box/);}
  else{assert.equal(p.crop.box,null);assert.match(m.packetMarkdown(p),/Crop option: none/);}
 });
 test('design execution reads stage three snapshot',()=>assert.equal(gate.assertExecution(make(),'measured',{sampling:'measured-cell-centers'}).status,'MATCH'));
 test('failed capacity blocks production before artifact creation',()=>{
  const l=make();l.stages=l.stages.slice(0,3);l.stages[1].status='FAIL';
  const cp=path.join(dir,'contract.json'),jp=path.join(dir,'job.json'),out=path.join(dir,'forbidden-output');
  fs.writeFileSync(cp,JSON.stringify({source,palette,width:4,height:4,scale:3,stageChecks:l}));fs.writeFileSync(jp,JSON.stringify({contract:cp}));
  assert.throws(()=>require('./run-pixel-workflow.cjs').prepare(jp,out,PNG),/Eight-stage/);assert(!fs.existsSync(out));
 });
 console.log(JSON.stringify({passed,scope:'Synthetic records, actual PNG consistency and entry blocking only; no artwork visual approval',directory:dir}));
}
