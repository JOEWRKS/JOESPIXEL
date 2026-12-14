#!/usr/bin/env node
'use strict';
// Stage-4 separation capacity: can a chosen grid keep the source's light gap between two
// neighbouring dark features (brow/lash, lash/rim, moustache/mouth, finger/finger) without
// moving either feature? Measured from the source only; no draft is involved.
//
// Rule (area-vote sampling): a gap survives on a scanline only if some grid cell along that
// scanline lies more than half inside the gap. Otherwise the cell majority is dark and the two
// features meet. Keeping them apart would need displacement (a proportion change) or another
// grid. The separation FITS when at least 3/4 of the scanlines that cross both features keep
// the gap; otherwise it is a LIMIT of this grid. FITS only says capacity does not exclude the
// separation - placement can still lose it later.
//
// node scripts/separation-capacity.cjs SOURCE.png REQUEST.json --cell 8 [--origin 0,0] [--suggest]
//   --suggest: for each LIMIT, the largest canvas-dividing cell at which it FITS (fitsAt).
// node scripts/separation-capacity.cjs --trace SOURCE.png REQUEST.json RUN_DIR --cell 8
//   survival at every raster stage of a prepare run: the first stage where a pair merges.
// REQUEST: {"version":1,"separations":[{"id","observation","window":[x,y,w,h],"axis":"vertical"|"horizontal"}]}
//   window: source rectangle that holds both features and the gap between them.
//   axis: direction you cross from one feature to the other ("vertical" = stacked features).
const fs=require('node:fs');

const FITS_SHARE=0.75,MIN_CONTRAST=40;
const text=v=>typeof v==='string'&&v.trim().length>0;

function assertSeparation(s){
 if(!text(s?.id)||!text(s.observation))throw Error('Separation needs id and observation');
 if(!['vertical','horizontal'].includes(s.axis))throw Error('Separation axis must be vertical or horizontal: '+s.id);
 if(!Array.isArray(s.window)||s.window.length!==4||!s.window.every(Number.isSafeInteger)||s.window[2]<2||s.window[3]<2||s.window[0]<0||s.window[1]<0)throw Error('Separation window must be integer [x,y,w,h]: '+s.id);
}

function luminance(source){
 const out=new Float64Array(source.width*source.height);
 for(let p=0;p<out.length;p++){const i=p*4;out[p]=source.data[i+3]<128?255:(source.data[i]*299+source.data[i+1]*587+source.data[i+2]*114)/1000;}
 return out;
}

// Otsu split inside the window, so no colour list decides what counts as ink.
function otsu(values){
 const hist=new Float64Array(256);for(const v of values)hist[Math.min(255,Math.round(v))]++;
 const n=values.length;let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
 let wB=0,sB=0,best=-1,t=128,mB=0,mF=0;
 for(let i=0;i<256;i++){wB+=hist[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*hist[i];
  const b=sB/wB,f=(sum-sB)/wF,between=wB*wF*(b-f)**2;if(between>best){best=between;t=i;mB=b;mF=f;}}
 return {threshold:t,darkMean:mB,lightMean:mF};
}

function measureWindow(lum,width,height,{window,axis},{cell,origin}){
 const [x0,y0,w,h]=window;if(x0+w>width||y0+h>height)throw Error('Separation window leaves the source');
 const values=[];for(let y=y0;y<y0+h;y++)for(let x=x0;x<x0+w;x++)values.push(lum[y*width+x]);
 const {threshold,darkMean,lightMean}=otsu(values);
 const vertical=axis==='vertical',lines=vertical?w:h,len=vertical?h:w,start=vertical?y0:x0,o=vertical?origin[1]:origin[0];
 const gaps=[];let crossing=0,held=0,single=0;
 for(let k=0;k<lines;k++){
  const dark=i=>{const x=vertical?x0+k:x0+i,y=vertical?y0+i:y0+k;return lum[y*width+x]<=threshold;};
  const runs=[];let i=0;while(i<len){if(dark(i)){const a=i;while(i<len&&dark(i))i++;runs.push([a,i]);}else i++;}
  if(runs.length===1)single++;
  if(runs.length<2)continue;
  crossing++;
  // The window holds two features, so their gap is the widest light run between dark runs;
  // one-pixel holes inside a feature (anti-aliasing, texture) are never chosen over it.
  let a=0,b=0;for(let r=1;r<runs.length;r++)if(runs[r][0]-runs[r-1][1]>b-a){a=start+runs[r-1][1];b=start+runs[r][0];}
  gaps.push(b-a);
  // A cell [o+j*cell, o+(j+1)*cell) keeps the gap colour when more than half of it lies in [a,b).
  let ok=false;for(let j=Math.floor((a-o)/cell);o+j*cell<b;j++){const s=o+j*cell,overlap=Math.min(b,s+cell)-Math.max(a,s);if(overlap*2>cell){ok=true;break;}}
  if(ok)held++;
 }
 const share=crossing?held/crossing:0,sorted=[...gaps].sort((p,q)=>p-q);
 const contrast=lightMean-darkMean;
 const verdict=contrast<MIN_CONTRAST||crossing<Math.max(3,Math.ceil(cell/2))?'UNVERIFIED':share>=FITS_SHARE?'FITS':'LIMIT';
 return {verdict,darkMean,lightMean,crossingScanlines:crossing,singleRunScanlines:single,scanlinesHoldingGap:held,heldShare:Math.round(share*1000)/1000,
  gapPx:sorted.length?{min:sorted[0],median:sorted[Math.floor(sorted.length/2)],max:sorted.at(-1)}:null,threshold,contrast:Math.round(contrast)};
}

// The verdict must not depend on where the window edge happens to fall: half-cell shifts
// across the axis and a half-cell growth along it must agree, or the result is UNVERIFIED.
function measure(source,separation,grid){
 assertSeparation(separation);
 if(!Number.isSafeInteger(grid?.cell)||grid.cell<1)throw Error('Separation measurement needs the candidate cell');
 const origin=grid.origin??[0,0],lum=luminance(source),half=Math.ceil(grid.cell/2),[x,y,w,h]=separation.window,v=separation.axis==='vertical';
 const variants=[[x,y,w,h],v?[x-half,y,w,h]:[x,y-half,w,h],v?[x+half,y,w,h]:[x,y+half,w,h],v?[x,y-half,w,h+2*half]:[x-half,y,w+2*half,h]]
  .filter(([a,b,c,d])=>a>=0&&b>=0&&a+c<=source.width&&b+d<=source.height);
 const results=variants.map(win=>measureWindow(lum,source.width,source.height,{...separation,window:win},{cell:grid.cell,origin}));
 const base=results[0],decided=results.filter(r=>r.verdict!=='UNVERIFIED').map(r=>r.verdict);
 const stable=new Set(decided).size<=1&&base.verdict!=='UNVERIFIED';
 return {id:separation.id,grid:{cell:grid.cell,origin},...base,verdict:stable?base.verdict:'UNVERIFIED',
  windowCheck:{variants:results.length,verdicts:results.map(r=>r.verdict),stable},
  rule:'gap survives on a scanline only if a cell lies more than half inside it; FITS when at least '+FITS_SHARE+' of crossing scanlines keep it, otherwise LIMIT'};
}

// Survival on a grid image: does the draft still show the two features apart where the source
// crosses both? Per cell line across the axis, the source gives each feature's extent (median over
// the line's crossing scanlines). In the draft a cell is dark when its colour is nearer the source's
// dark-class mean than its light-class mean (a grey iris drawn in a mid tone still counts). Separated: dark cells over both extents, in different dark runs. Merged: one
// run joins them. Absent: one extent has no dark cell (reported apart; not a merge). A source FITS
// pair that merges here was lost by conversion, not by capacity.
function survival(source,native,separation,grid){
 assertSeparation(separation);
 const cell=grid.cell,origin=grid.origin??[0,0],lum=luminance(source),[x0,y0,w,h]=separation.window,vertical=separation.axis==='vertical';
 const base=measureWindow(lum,source.width,source.height,separation,{cell,origin});
 const lines=vertical?w:h,len=vertical?h:w,start=vertical?y0:x0,perp0=vertical?x0:y0,feat=new Map();
 for(let k=0;k<lines;k++){
  const runs=[];let i=0;while(i<len){const x=vertical?x0+k:x0+i,y=vertical?y0+i:y0+k;if(lum[y*source.width+x]<=base.threshold){const a=i;while(i<len){const u=vertical?x0+k:x0+i,v=vertical?y0+i:y0+k;if(lum[v*source.width+u]>base.threshold)break;i++;}runs.push([a,i]);}else i++;}
  if(runs.length<2)continue;
  let r=1;for(let q=2;q<runs.length;q++)if(runs[q][0]-runs[q-1][1]>runs[r][0]-runs[r-1][1])r=q;
  feat.set(perp0+k,[start+runs[r-1][0],start+runs[r-1][1],start+runs[r][0],start+runs[r][1]]);
 }
 const cut=(base.darkMean+base.lightMean)/2,nl=luminance(native),po=vertical?origin[0]:origin[1],ao=vertical?origin[1]:origin[0],med=v=>{const t=[...v].sort((p,q)=>p-q);return t[Math.floor(t.length/2)];};
 const p0=Math.floor((perp0-po)/cell),p1=Math.ceil((perp0+lines-po)/cell);
 let separated=0,merged=0,absent=0,counted=0;
 for(let j=p0;j<p1;j++){
  const rows=[];for(let t=po+j*cell;t<po+(j+1)*cell;t++)if(feat.has(t))rows.push(feat.get(t));
  if(rows.length*2<cell)continue;counted++;
  const [s1,e1,s2,e2]=[0,1,2,3].map(q=>med(rows.map(r=>r[q])));
  const c=v=>Math.floor((v-ao)/cell),r1=[c(s1),c(e1-1)],r2=[c(s2),c(e2-1)];
  const dark=i=>{const x=vertical?j:i,y=vertical?i:j;return x>=0&&y>=0&&x<native.width&&y<native.height&&nl[y*native.width+x]<=cut;};
  const runId=new Map();let id=0,prev=false;for(let i=r1[0];i<=r2[1];i++){const d=dark(i);if(d&&!prev)id++;if(d)runId.set(i,id);prev=d;}
  const ids=([a,b])=>{const o=new Set();for(let i=a;i<=b;i++)if(runId.has(i))o.add(runId.get(i));return o;};
  const i1=ids(r1),i2=ids(r2);
  if(!i1.size||!i2.size)absent++;else if([...i1].some(v=>i2.has(v)))merged++;else separated++;
 }
 const share=separated+merged?Math.round(separated/(separated+merged)*1000)/1000:null;
 return {id:separation.id,sourceVerdict:base.verdict,cellLines:counted,separated,merged,absent,survivedShare:share};
}

// For a LIMIT pair: the largest square cell below the current one that divides the canvas and
// FITS. This is the grid the user would have to choose to keep the pair apart without moving it.
// sourceTouching: not even a 2 px cell keeps the gap - the features touch in the source itself,
// so a merged draft is faithful and only acceptance (not a retry or another grid) resolves it.
function suggestCell(source,separation,grid){
 const touching=measure(source,separation,{cell:2,origin:grid.origin??[0,0]}).verdict!=='FITS';
 if(touching)return {sourceTouching:true};
 for(let c=grid.cell-1;c>=1;c--){if(source.width%c||source.height%c)continue;
  const r=measure(source,separation,{cell:c,origin:grid.origin??[0,0]});if(r.verdict==='FITS')return {sourceTouching:false,cell:c,native:[source.width/c,source.height/c],heldShare:r.heldShare};}
 return {sourceTouching:false,cell:null};
}

module.exports={measure,survival,suggestCell,assertSeparation,FITS_SHARE};

if(require.main===module&&process.argv[2]==='--trace'){
 // --trace SOURCE.png REQUEST.json RUN_DIR --cell N: survival at every raster stage of a prepare run,
 // to find the first stage where a pair merges.
 const [,src,req,run,...rest]=process.argv.slice(2),path=require('node:path');
 const arg=k=>{const i=rest.indexOf(k);return i<0?undefined:rest[i+1];};
 const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
 const source=PNG.sync.read(fs.readFileSync(src)),request=JSON.parse(fs.readFileSync(req,'utf8')),grid={cell:Number(arg('--cell')),origin:(arg('--origin')??'0,0').split(',').map(Number)};
 const raster=/area-placement|required-forms|eye-placement|fill-placement|rendered|overlay-objects|stroke-audit|material-audit|eye-contact/;
 const stages=fs.readdirSync(path.join(run,'diagnostics')).filter(f=>f.endsWith('.png')&&raster.test(f)).sort().map(f=>path.join(run,'diagnostics',f)).concat([path.join(run,'candidate.native.png')]);
 const rows=request.separations.map(s=>{const trail=stages.map(f=>{const n=PNG.sync.read(fs.readFileSync(f));return n.width*grid.cell===source.width?{stage:path.basename(f,'.png'),...survival(source,n,s,grid)}:null;}).filter(Boolean);
  const first=trail.find(t=>t.survivedShare!==null&&t.survivedShare<FITS_SHARE);return {id:s.id,sourceVerdict:trail[0]?.sourceVerdict,firstMerge:first?.stage??null,trail:trail.map(t=>t.stage.replace(/^\d+-/,'')+' '+t.survivedShare)};});
 console.log(JSON.stringify(rows,null,1));
}
else if(require.main===module){
 const [src,req,...rest]=process.argv.slice(2);
 const arg=k=>{const i=rest.indexOf(k);return i<0?undefined:rest[i+1];};
 if(!src||!req||!arg('--cell')){console.error('usage: separation-capacity.cjs SOURCE.png REQUEST.json --cell N [--origin X,Y]');process.exit(2);}
 const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
 const source=PNG.sync.read(fs.readFileSync(src)),request=JSON.parse(fs.readFileSync(req,'utf8'));
 if(request.version!==1||!Array.isArray(request.separations))throw Error('Request needs version 1 and separations');
 const grid={cell:Number(arg('--cell')),origin:(arg('--origin')??'0,0').split(',').map(Number)};
 console.log(JSON.stringify(request.separations.map(s=>{const r=measure(source,s,grid);return r.verdict==='LIMIT'&&rest.includes('--suggest')?{...r,fitsAt:suggestCell(source,s,grid)}:r;}),null,1));
}
