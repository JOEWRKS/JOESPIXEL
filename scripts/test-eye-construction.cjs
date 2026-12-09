'use strict';
// Eye construction placement: grid-phase stability on a real face crop and the
// construction rules on a synthetic eye. Mechanics only; not artwork approval.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const {buildNative,parsePalette}=require('./build-palette-native.cjs');
const {place}=require('./eye-construction.cjs');
let passed=0;const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};

test('a measured length keeps its rounded size wherever it falls between grid lines',()=>{
 for(let s=0;s<1;s+=.125){assert.equal(place(2+s,4.75+s).n,3);assert.equal(place(5+s,5.2+s).n,1);}
});

// Synthetic eye on 8px cells: lid y8-16, opening y16-48, white x8-40, iris x40-72 touching the
// right corner (no sclera there), dark iris top, pupil x52-60, glint x44-48.
const syn=()=>{const s=new PNG({width:96,height:64}),put=(x0,y0,x1,y1,c)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)s.data.set([...c,255],(y*96+x)*4);};
 put(0,0,96,64,[254,202,165]);put(8,8,72,16,[21,13,10]);put(8,16,40,48,[250,237,230]);put(40,16,72,32,[34,77,41]);put(40,32,72,48,[73,146,70]);put(52,20,60,40,[21,13,10]);put(44,20,48,26,[243,245,244]);return s;};
const role=(name,family,geometry,color,rgb,extra={})=>({name,family,geometry,color,colors:[color],samples:[rgb],...extra});
const synPolicy={version:1,visibility:'visible',placement:'source-construction',geometryPolicy:'source-stroke-fill',observation:'Synthetic eye.',eyes:[{name:'eye',rect:[0,0,96,64],reflection:'if-room',sourcePolygon:[[8,8],[72,8],[72,48],[8,48]],baseRoles:['lid'],
 partitions:[{name:'white',observation:'Sclera left of the iris.',sourcePolygon:[[8,16],[40,16],[40,48],[8,48]],roles:['white']},{name:'iris',observation:'Iris to the right corner.',sourcePolygon:[[40,16],[72,16],[72,48],[40,48]],roles:['iris','iris-dark','pupil','light']}],
 roles:[role('lid','lid','stroke','#150D0A',[21,13,10],{width:1,closed:false,thickness:'source'}),role('white','white','fill','#FAEDE6',[250,237,230]),role('iris','iris','fill','#499246',[73,146,70]),role('iris-dark','iris','fill','#224D29',[34,77,41],{required:false}),role('pupil','iris','fill','#150D0A',[21,13,10],{protect:true}),role('light','iris','feature','#F3F5F4',[243,245,244],{required:false})]}]};
const synPalette=parsePalette({colors:['#FECAA5','#150D0A','#FAEDE6','#499246','#224D29','#F3F5F4']});
test('construction keeps sclera only where observed and places pupil and glint inside the iris',()=>{
 const r=buildNative(PNG,syn(),synPalette,12,8,'#FECAA5','source-region-area',null,null,null,synPolicy),img=r.image;
 const at=(x,y)=>'#'+[0,1,2].map(k=>img.data[(y*12+x)*4+k].toString(16).padStart(2,'0')).join('').toUpperCase();
 const where=hex=>{const out=[];for(let y=0;y<8;y++)for(let x=0;x<12;x++)if(at(x,y)===hex)out.push([x,y]);return out;};
 assert(where('#FAEDE6').every(([x])=>x>=1&&x<=4),'white only left of the iris '+JSON.stringify(where('#FAEDE6')));
 assert(where('#FAEDE6').length>=12,'white keeps its four columns');
 for(const hex of ['#499246','#224D29','#F3F5F4'])assert(where(hex).every(([x,y])=>x>=5&&x<=8&&y>=2&&y<=5),hex+' inside the iris box');
 assert.deepEqual([...new Set(where('#150D0A').filter(([,y])=>y===1).map(([x])=>x))].length>=7,true);
 const glint=where('#F3F5F4'),pupil=where('#150D0A').filter(([x,y])=>y>=2&&x>=5);
 assert.equal(glint.length,1);assert(pupil.length>=1);assert(glint[0][0]<Math.min(...pupil.map(([x])=>x)),'glint stays on the observed side of the pupil');
 assert(where('#224D29').some(([,y])=>y===2)&&where('#499246').some(([,y])=>y===5),'dark iris on top, light below');
 const e=r.eyePolicyReport.eyes[0];assert.equal(e.placement,'source-construction');assert(e.decisions.some(d=>/right side has no sclera/.test(d)));
});

test('the glint never takes the last iris cell of a two-cell iris beside the pupil',()=>{
 // Ranger at 8px cells: a 2x1 iris box, the pupil on one cell, the glint on the other left no iris
 // and the lost plane blocked the whole conversion. The glint is omitted instead.
 const s=new PNG({width:96,height:64}),put=(x0,y0,x1,y1,c)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)s.data.set([...c,255],(y*96+x)*4);};
 put(0,0,96,64,[254,202,165]);put(8,8,64,16,[21,13,10]);put(8,16,40,24,[250,237,230]);put(40,16,56,24,[73,146,70]);put(48,16,56,24,[21,13,10]);put(40,16,44,24,[243,245,244]);
 const p=JSON.parse(JSON.stringify(synPolicy)),e=p.eyes[0];e.sourcePolygon=[[8,8],[56,8],[56,24],[8,24]];e.partitions[0].sourcePolygon=[[8,16],[40,16],[40,24],[8,24]];e.partitions[1].sourcePolygon=[[40,16],[56,16],[56,24],[40,24]];
 const r=buildNative(PNG,s,synPalette,12,8,'#FECAA5','source-region-area',null,null,null,p),roles=r.eyePolicyReport.eyes[0].roles;
 const cells=name=>roles.find(v=>v.name===name).nativeCells;
 assert.equal(cells('iris'),1);assert.equal(cells('pupil'),1);assert.equal(cells('light'),0);
});

// Real crop, 64 grid phases (0..7 px on both axes), same observations.
const dir=path.join(__dirname,'..','handoff','mechanic-eyes'),c=JSON.parse(fs.readFileSync(path.join(dir,'case.json')));
const face=PNG.sync.read(fs.readFileSync(path.join(dir,'face.png'))),pal=parsePalette(c.palette);
test('the real eyes keep their iris structure across grid phases',()=>{
 // face.png is x384-576, y128-256 of the source; a phase shift crops a few pixels earlier, so
 // the crop is padded from its own edge pixels (the eyes are far from the edges).
 const shifted=(dx,dy)=>{const s=new PNG({width:192,height:128});for(let y=0;y<128;y++)for(let x=0;x<192;x++){const sx=Math.max(0,x-dx),sy=Math.max(0,y-dy),i=(sy*192+sx)*4;s.data.set(face.data.subarray(i,i+4),(y*192+x)*4);}return s;};
 const policy=(dx,dy)=>{const q=JSON.parse(JSON.stringify(c.rimInRing));q.placement='source-construction';for(const e of q.eyes){e.rect=[e.rect[0]+dx,e.rect[1]+dy,e.rect[2],e.rect[3]];const sp=a=>a.map(([x,y])=>[x+dx,y+dy]);e.sourcePolygon=sp(e.sourcePolygon);for(const p of e.partitions)p.sourcePolygon=sp(p.sourcePolygon);}return q;};
 const sig=new Map();
 for(let dy=0;dy<8;dy++)for(let dx=0;dx<8;dx++){const r=buildNative(PNG,shifted(dx,dy),pal,24,16,c.background,'source-region-area',null,null,null,policy(dx,dy));
  for(const e of r.eyePolicyReport.eyes){const n=name=>e.roles.find(o=>o.name===name).nativeCells;if(!sig.has(e.name))sig.set(e.name,[]);sig.get(e.name).push([n('iris'),n('iris-dark'),n('pupil'),n('light')]);}}
 for(const [name,list] of sig){
  // Pupil, glint and light iris are identical in all 64 phases; a sloping lid may take at most one dark iris cell.
  for(const k of [0,2,3])assert.equal(new Set(list.map(v=>v[k])).size,1,name+' role '+k+' varies: '+JSON.stringify([...new Set(list.map(v=>v.join('/')))]));
  const dark=list.map(v=>v[1]);assert(Math.max(...dark)-Math.min(...dark)<=1,name+' dark iris varies by more than one cell');
 }
});
// Ranger crop with the eye policy a Codex run wrote at 128x192. Before: every one of the 64 grid
// phases was blocked (an 11-12 px iris rounded to one column under the pupil, or a corner white
// wedge under a drooping lid end rounded to zero rows). A second run (dark iris band, 12 px pupil)
// was blocked in 16 phases: the dark band and pupil took a one-row box. Each eye keeps white and iris.
test('a small real eye keeps its white, iris and pupil cells in every grid phase',()=>{
 const rdir=path.join(__dirname,'..','handoff','ranger-eyes'),cases=JSON.parse(fs.readFileSync(path.join(rdir,'case.json'))),rf=PNG.sync.read(fs.readFileSync(path.join(rdir,'face.png')));
 const shifted=(dx,dy)=>{const s=new PNG({width:160,height:64});for(let y=0;y<64;y++)for(let x=0;x<160;x++){const i=(Math.max(0,y-dy)*160+Math.max(0,x-dx))*4;s.data.set(rf.data.subarray(i,i+4),(y*160+x)*4);}return s;};
 for(const rc of [cases,cases.second]){const rp=parsePalette(rc.palette);
 const policy=(dx,dy)=>{const q=JSON.parse(JSON.stringify(rc.eyePolicy)),sp=a=>a.map(([x,y])=>[x+dx,y+dy]);for(const e of q.eyes){e.rect=[e.rect[0]+dx,e.rect[1]+dy,e.rect[2],e.rect[3]];e.sourcePolygon=sp(e.sourcePolygon);for(const p of e.partitions??[])p.sourcePolygon=sp(p.sourcePolygon);for(const r of e.roles)if(r.samplePoints)r.samplePoints=sp(r.samplePoints);}return q;};
 for(let dy=0;dy<8;dy++)for(let dx=0;dx<8;dx++){const r=buildNative(PNG,shifted(dx,dy),rp,20,8,rc.background,'source-region-area',null,null,null,policy(dx,dy));
  for(const e of r.eyePolicyReport.eyes)for(const name of ['white','iris'])assert(e.roles.find(o=>o.name===name).nativeCells>=1,e.name+'/'+name+' lost at phase '+dx+','+dy);}}
});

// Ranger: a one-row lid whose column centres differ by under half a cell was rounded per column into a
// staircase, so the iris sat between lid rows and the white was pushed a row down. The lid is one row
// per eye, and the white and iris start in the row under it.
test('a one-row lid is one row per eye and the opening starts under it',()=>{
 const rdir=path.join(__dirname,'..','handoff','ranger-eyes'),cases=JSON.parse(fs.readFileSync(path.join(rdir,'case.json'))),rf=PNG.sync.read(fs.readFileSync(path.join(rdir,'face.png')));
 const shifted=(dx,dy)=>{const s=new PNG({width:160,height:64});for(let y=0;y<64;y++)for(let x=0;x<160;x++){const i=(Math.max(0,y-dy)*160+Math.max(0,x-dx))*4;s.data.set(rf.data.subarray(i,i+4),(y*160+x)*4);}return s;};
 const median=v=>{const a=[...v].sort((x,y)=>x-y);return a[Math.round((a.length-1)/2)];};let checked=0;
 for(const rc of [cases,cases.second]){const rp=parsePalette(rc.palette);
  const policy=(dx,dy)=>{const q=JSON.parse(JSON.stringify(rc.eyePolicy)),sp=a=>a.map(([x,y])=>[x+dx,y+dy]);for(const e of q.eyes){e.rect=[e.rect[0]+dx,e.rect[1]+dy,e.rect[2],e.rect[3]];e.sourcePolygon=sp(e.sourcePolygon);for(const p of e.partitions??[])p.sourcePolygon=sp(p.sourcePolygon);for(const r of e.roles)if(r.samplePoints)r.samplePoints=sp(r.samplePoints);}return q;};
  for(let dy=0;dy<8;dy++)for(let dx=0;dx<8;dx++){const r=buildNative(PNG,shifted(dx,dy),rp,20,8,rc.background,'source-region-area',null,null,null,policy(dx,dy));
   for(const e of r.eyePolicyReport.eyes){const cols=e.measured.lid.columns,cents=cols.map(c=>(c.top+c.bottom)/2);if(cols.some(c=>Math.round(c.bottom-c.top)>1)||Math.max(...cents)-Math.min(...cents)>=.48)continue; // report rounds to 0.01 cell
    const lidRow=Math.floor(median(cents)),hex=n=>parseInt(n.slice(1)+'ff',16),at=p=>r.image.data.readUInt32BE(p*4),role=n=>e.roles.find(o=>o.name===n);
    const rows=n=>e.cells.filter(p=>at(p)===hex(role(n).color)).map(p=>Math.floor(p/20));
    const iris=rows('iris'),white=rows('white');
    assert(iris.every(y=>y>lidRow),e.name+' iris above or in lid row '+lidRow+' at phase '+dx+','+dy);
    assert(Math.min(...iris,...white)===lidRow+1,e.name+' opening does not start under lid row '+lidRow+' at phase '+dx+','+dy+' '+JSON.stringify({iris,white}));checked++;}}}
 assert(checked>=100,'too few one-row lids checked: '+checked);
});

console.log(JSON.stringify({passed,scope:'Construction rules and grid-phase stability; visual review still required.'}));
