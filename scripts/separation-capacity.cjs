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
//   REQUEST: {version:1, separations:[...], separationRims?:[...]} (separationRims: copy selection.separationRims)
//   --suggest: for each LIMIT, the largest canvas-dividing cell at which it FITS (fitsAt).
// node scripts/separation-capacity.cjs --packet CONTRACT.json [--out DIR]
//   one decision table: pairs at the selected grid, fitsAt, sourceTouching, and side coverage.
// node scripts/separation-capacity.cjs --trace SOURCE.png REQUEST.json RUN_DIR --cell 8
//   survival at every raster stage of a prepare run: the first stage where a pair merges.
// REQUEST: {"version":1,"separations":[{"id","observation","window":[x,y,w,h],"axis":"vertical"|"horizontal"}]}
//   window: source rectangle that holds both features and the gap between them.
//   axis: direction you cross from one feature to the other ("vertical" = stacked features).
//   polarity (optional): "light-gap" (default; a light gap between dark features) or "dark-gap"
//   (a dark gap between light features, e.g. the notch between two star arms).
const fs=require('node:fs');

const FITS_SHARE=0.75,MIN_CONTRAST=40;
const text=v=>typeof v==='string'&&v.trim().length>0;

function assertSeparation(s){
 if(!text(s?.id)||!text(s.observation))throw Error('Separation needs id and observation');
 if(!['vertical','horizontal'].includes(s.axis))throw Error('Separation axis must be vertical or horizontal: '+s.id);
 if(s.polarity!==undefined&&!['light-gap','dark-gap'].includes(s.polarity))throw Error('Separation polarity must be light-gap or dark-gap: '+s.id);
 if(!Array.isArray(s.window)||s.window.length!==4||!s.window.every(Number.isSafeInteger)||s.window[2]<2||s.window[3]<2||s.window[0]<0||s.window[1]<0)throw Error('Separation window must be integer [x,y,w,h]: '+s.id);
}

// polarity "dark-gap": the gap is darker than the two features (the notch between two star arms,
// a shadow between two light buttons). The luminance is inverted, so the same rule applies.
function luminance(source,polarity){
 const out=new Float64Array(source.width*source.height),dark=polarity==='dark-gap';
 for(let p=0;p<out.length;p++){const i=p*4,l=source.data[i+3]<128?255:(source.data[i]*299+source.data[i+1]*587+source.data[i+2]*114)/1000;out[p]=dark?255-l:l;}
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
  let a=0,b=0,own=[];for(let r=1;r<runs.length;r++)if(runs[r][0]-runs[r-1][1]>b-a){a=start+runs[r-1][1];b=start+runs[r][0];
   // a thin feature is drawn as a line in the cell holding its centre, so that cell is the feature's, not the gap's
   own=[runs[r-1],runs[r]].map(([p,q])=>Math.floor((start+(p+q-1)/2-o)/cell));}
  gaps.push(b-a);
  // A cell [o+j*cell, o+(j+1)*cell) keeps the gap colour when more than half of it lies in [a,b)
  // and it is not the centre cell of either feature.
  let ok=false;for(let j=Math.floor((a-o)/cell);o+j*cell<b;j++){const s=o+j*cell,overlap=Math.min(b,s+cell)-Math.max(a,s);if(overlap*2>cell&&!own.includes(j)){ok=true;break;}}
  if(ok)held++;
 }
 const share=crossing?held/crossing:0,sorted=[...gaps].sort((p,q)=>p-q);
 const contrast=lightMean-darkMean;
 const minCross=Math.max(3,Math.ceil(cell/2)),verdict=contrast<MIN_CONTRAST||crossing<minCross?'UNVERIFIED':share>=FITS_SHARE?'FITS':'LIMIT';
 // why a window cannot decide, so the redraw targets the cause
 const reason=verdict!=='UNVERIFIED'?undefined:contrast<MIN_CONTRAST?'low-contrast':crossing===0?'no-crossing: no scanline meets two features; the window must cross both (for a star, the arm between two notches is the gap)':'few-crossing';
 return {verdict,reason,darkMean,lightMean,crossingScanlines:crossing,singleRunScanlines:single,scanlinesHoldingGap:held,heldShare:Math.round(share*1000)/1000,
  gapPx:sorted.length?{min:sorted[0],median:sorted[Math.floor(sorted.length/2)],max:sorted.at(-1)}:null,threshold,contrast:Math.round(contrast)};
}

// The verdict must not depend on where the window edge happens to fall: half-cell shifts
// across the axis and a half-cell growth along it must agree, or the result is UNVERIFIED.
function measure(source,separation,grid){
 assertSeparation(separation);
 if(!Number.isSafeInteger(grid?.cell)||grid.cell<1)throw Error('Separation measurement needs the candidate cell');
 const origin=grid.origin??[0,0],lum=luminance(source,separation.polarity),half=Math.ceil(grid.cell/2),[x,y,w,h]=separation.window,v=separation.axis==='vertical';
 const variants=[[x,y,w,h],v?[x-half,y,w,h]:[x,y-half,w,h],v?[x+half,y,w,h]:[x,y+half,w,h],v?[x,y-half,w,h+2*half]:[x-half,y,w+2*half,h]]
  .filter(([a,b,c,d])=>a>=0&&b>=0&&a+c<=source.width&&b+d<=source.height);
 const results=variants.map(win=>measureWindow(lum,source.width,source.height,{...separation,window:win},{cell:grid.cell,origin}));
 const base=results[0],decided=results.filter(r=>r.verdict!=='UNVERIFIED').map(r=>r.verdict);
 const stable=new Set(decided).size<=1&&base.verdict!=='UNVERIFIED';
 return {id:separation.id,grid:{cell:grid.cell,origin},...base,verdict:stable?base.verdict:'UNVERIFIED',reason:base.reason??(stable?undefined:'window-unstable: shifted windows disagree'),
  windowCheck:{variants:results.length,verdicts:results.map(r=>r.verdict),stable},
  rule:'gap survives on a scanline only if a cell lies more than half inside it and is neither feature\'s centre cell; FITS when at least '+FITS_SHARE+' of crossing scanlines keep it, otherwise LIMIT'};
}

// Survival on a grid image: does the draft still show the two features apart where the source
// crosses both? Per cell line across the axis, the source gives each feature's extent (median over
// the line's crossing scanlines). In the draft a cell is dark when its colour is nearer the source's
// dark-class mean than its light-class mean (a grey iris drawn in a mid tone still counts). Separated: dark cells over both extents, in different dark runs. Merged: one
// run joins them. Absent: one extent has no dark cell (reported apart; not a merge). A source FITS
// pair that merges here was lost by conversion, not by capacity.
function survival(source,native,separation,grid,{areaPolygons=[]}={}){
 assertSeparation(separation);
 const cell=grid.cell,origin=grid.origin??[0,0],lum=luminance(source,separation.polarity),[x0,y0,w,h]=separation.window,vertical=separation.axis==='vertical';
 const base=measureWindow(lum,source.width,source.height,separation,{cell,origin});
 const lines=vertical?w:h,len=vertical?h:w,start=vertical?y0:x0,perp0=vertical?x0:y0,feat=new Map();
 for(let k=0;k<lines;k++){
  const runs=[];let i=0;while(i<len){const x=vertical?x0+k:x0+i,y=vertical?y0+i:y0+k;if(lum[y*source.width+x]<=base.threshold){const a=i;while(i<len){const u=vertical?x0+k:x0+i,v=vertical?y0+i:y0+k;if(lum[v*source.width+u]>base.threshold)break;i++;}runs.push([a,i]);}else i++;}
  if(runs.length<2)continue;
  let r=1;for(let q=2;q<runs.length;q++)if(runs[q][0]-runs[q-1][1]>runs[r][0]-runs[r-1][1])r=q;
  feat.set(perp0+k,[start+runs[r-1][0],start+runs[r-1][1],start+runs[r][0],start+runs[r][1]]);
 }
 const cut=(base.darkMean+base.lightMean)/2,nl=luminance(native,separation.polarity),po=vertical?origin[0]:origin[1],ao=vertical?origin[1]:origin[0],med=v=>{const t=[...v].sort((p,q)=>p-q);return t[Math.floor(t.length/2)];};
 const p0=Math.floor((perp0-po)/cell),p1=Math.ceil((perp0+lines-po)/cell);
 let separated=0,merged=0,absent=0,belowCell=0,counted=0;
 for(let j=p0;j<p1;j++){
  const rows=[];for(let t=po+j*cell;t<po+(j+1)*cell;t++)if(feat.has(t))rows.push(feat.get(t));
  if(rows.length*2<cell)continue;counted++;
  const [s1,e1,s2,e2]=[0,1,2,3].map(q=>med(rows.map(r=>r[q])));
  const c=v=>Math.floor((v-ao)/cell),r1=[c(s1),c(e1-1)],r2=[c(s2),c(e2-1)];
  const dark=i=>{const x=vertical?j:i,y=vertical?i:j;return x>=0&&y>=0&&x<native.width&&y<native.height&&nl[y*native.width+x]<=cut;};
  const runId=new Map();let id=0,prev=false;for(let i=r1[0];i<=r2[1];i++){const d=dark(i);if(d&&!prev)id++;if(d)runId.set(i,id);prev=d;}
  const ids=([a,b])=>{const o=new Set();for(let i=a;i<=b;i++)if(runId.has(i))o.add(runId.get(i));return o;};
  const i1=ids(r1),i2=ids(r2);
  // A feature with no cell it fills by majority, inside a region placed by area (an eye whose lid is
  // area-placed), is dropped by that region's rule, not by conversion: it is belowCell, not absent.
  const thin=(a,b)=>{for(let q=Math.floor((a-ao)/cell);ao+q*cell<b;q++){const s0=ao+q*cell;if((Math.min(b,s0+cell)-Math.max(a,s0))*2>cell)return false;}return true;};
  const perpMid=po+j*cell+cell/2,inArea=(a,b)=>{const along=(a+b)/2,pt=vertical?[perpMid,along]:[along,perpMid];return areaPolygons.some(poly=>inPolygon(pt,poly));};
  const missing=[[s1,e1,i1],[s2,e2,i2]].filter(f=>!f[2].size);
  if(missing.length&&missing.every(([a,b])=>thin(a,b)&&inArea(a,b)))belowCell++;
  else if(missing.length)absent++;else if([...i1].some(v=>i2.has(v)))merged++;else separated++;
 }
 const share=separated+merged?Math.round(separated/(separated+merged)*1000)/1000:null;
 return {id:separation.id,sourceVerdict:base.verdict,cellLines:counted,separated,merged,absent,belowCell,survivedShare:share};
}
function inPolygon([x,y],poly){
 let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;}
 return inside;
}
// Eyes whose lid roles are all area-placed (geometry fill): a thin lid line there is placed by cell
// majority on purpose (a stroke would make the eye heavy), so survival does not call its loss VANISHED.
function areaPlacedEyes(contract){
 return (contract.eyePolicy?.eyes??[]).filter(e=>(e.roles??[]).filter(r=>r.family==='lid').every(r=>r.geometry!=='stroke'))
  .map(e=>e.sourcePolygon??(([x,y,w,h])=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]])(e.rect));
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

// Side coverage: a declared separation inventory must not skip a neighbour. Each declared region
// (visible eye rect, mouth/nose source region) has four sides. A side's band reaches one cell inside
// the edge and two cells outside it. The side has a neighbour when the band holds two dark runs on
// enough scanlines (same rule as UNVERIFIED in measureWindow); such a side must be crossed by a
// declared separation on the matching axis. A side is exempt only when this measurement finds it
// empty - never by a reason text.
const SIDES={
 above:{axis:'vertical',band:([x,y,w],c)=>[x,y-2*c,w,3*c],crosses:([x,y,w],[a,b,ww,hh])=>b<y&&b+hh>y&&a<x+w&&a+ww>x},
 below:{axis:'vertical',band:([x,y,w,h],c)=>[x,y+h-c,w,3*c],crosses:([x,y,w,h],[a,b,ww,hh])=>b<y+h&&b+hh>y+h&&a<x+w&&a+ww>x},
 left:{axis:'horizontal',band:([x,y,,h],c)=>[x-2*c,y,3*c,h],crosses:([x,y,,h],[a,b,ww,hh])=>a<x&&a+ww>x&&b<y+h&&b+hh>y},
 right:{axis:'horizontal',band:([x,y,w,h],c)=>[x+w-c,y,3*c,h],crosses:([x,y,w,h],[a,b,ww,hh])=>a<x+w&&a+ww>x+w&&b<y+h&&b+hh>y}};
// A closed overlayObjects path (a lens rim) is a region too: its rect is the path's box grown by
// half the object width. The rim is drawn as one line, so in its bands the whole rim (ink edges and
// the coloured core) counts as one dark run; otherwise ink-gold-ink would read as two neighbours.
function coverageRegions(contract){
 const eyes=contract.eyePolicy?.visibility==='visible'?(contract.eyePolicy.eyes??[]).map(e=>({name:'eye-'+e.name,rect:e.rect})):[];
 // Every formPolicy line with a source region is covered, whatever it is called (a mouth named
 // "frown" or "smile" too). The stage-4 mouthRegion covers a mouth with no formPolicy line, such
 // as one hidden under a moustache, unless a formPolicy region already has the same rect.
 const forms=(contract.formPolicy?.features??[]).filter(f=>Array.isArray(f.sourceRegion)).map(f=>({name:f.name,rect:f.sourceRegion}));
 const mouth=contract.stageChecks?.stages?.[3]?.selection?.mouthRegion;
 if(Array.isArray(mouth)&&!forms.some(f=>f.rect.join()===mouth.join()))forms.push({name:'mouth-region',rect:mouth});
 const overlays=[];(contract.outlinePolicy?.overlayObjects??[]).forEach(o=>(o.paths??[]).forEach((p,pi)=>{
  if(!p.closed||!Array.isArray(p.points)||p.points.length<3||!(o.width>0))return;const h=o.width/2,xs=p.points.map(q=>q[0]),ys=p.points.map(q=>q[1]);
  const x0=Math.floor(Math.min(...xs)-h),y0=Math.floor(Math.min(...ys)-h);
  overlays.push({name:'overlay-'+o.material+'-'+pi,rect:[x0,y0,Math.ceil(Math.max(...xs)+h)-x0,Math.ceil(Math.max(...ys)+h)-y0],rim:{width:o.width,points:p.points}});}));
 return [...eyes,...forms,...overlays].filter(r=>Array.isArray(r.rect)&&r.rect.length===4);
}
// Every overlayObjects path (closed rims, bridges, temples) is drawn as one line, so separations
// are measured with each path's band painted solid black: the rim is one dark feature, not an
// ink-colour-ink sandwich. Stage 4 records these paths in selection.separationRims.
function rimsOf(contract){
 return (contract?.outlinePolicy?.overlayObjects??[]).flatMap(o=>(o.paths??[]).filter(p=>Array.isArray(p.points)&&p.points.length>=2&&o.width>0).map(p=>({width:o.width,closed:!!p.closed,points:p.points,color:o.color})));
}
function segsOf(r){const pts=r.points,s=[];for(let i=0;i+1<pts.length;i++)s.push([pts[i],pts[i+1]]);if(r.closed)s.push([pts.at(-1),pts[0]]);return s;}
function segDist(px,py,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((px-a[0])*dx+(py-a[1])*dy)/L));return Math.hypot(px-a[0]-t*dx,py-a[1]-t*dy);}
// The band takes the rim's own darkest ink colour, not pure black: black would pull the window's
// Otsu cut down and turn other ink lines near the rim into "light".
function bandPixels(png,r,fn){const segs=segsOf(r),hw=r.width/2,xs=r.points.map(q=>q[0]),ys=r.points.map(q=>q[1]);
 for(let y=Math.max(0,Math.floor(Math.min(...ys)-hw));y<=Math.min(png.height-1,Math.ceil(Math.max(...ys)+hw));y++)for(let x=Math.max(0,Math.floor(Math.min(...xs)-hw));x<=Math.min(png.width-1,Math.ceil(Math.max(...xs)+hw));x++)
  if(segs.some(([a,b])=>segDist(x+.5,y+.5,a,b)<=hw))fn((y*png.width+x)*4);}
function rimInk(png,r){let best=null,bl=Infinity;bandPixels(png,r,i=>{const l=png.data[i]*299+png.data[i+1]*587+png.data[i+2]*114;if(l<bl){bl=l;best=[png.data[i],png.data[i+1],png.data[i+2],255];}});return best??[0,0,0,255];}
function solidSource(png,rims){
 if(!rims?.length)return png;const out={width:png.width,height:png.height,data:Buffer.from(png.data)};
 for(const r0 of rims){const r={...r0,ink:rimInk(png,r0)},segs=segsOf(r),hw=r.width/2,xs=r.points.map(q=>q[0]),ys=r.points.map(q=>q[1]);
  for(let y=Math.max(0,Math.floor(Math.min(...ys)-hw));y<=Math.min(png.height-1,Math.ceil(Math.max(...ys)+hw));y++)for(let x=Math.max(0,Math.floor(Math.min(...xs)-hw));x<=Math.min(png.width-1,Math.ceil(Math.max(...xs)+hw));x++)
   if(segs.some(([a,b])=>segDist(x+.5,y+.5,a,b)<=hw)){const i=(y*png.width+x)*4;out.data.set(r.ink,i);}}
 return out;
}
// On a draft the rim is a one-cell line in the object's colour; paint those cells black too.
function solidNative(native,rims,grid){
 if(!rims?.length)return native;const out={width:native.width,height:native.height,data:Buffer.from(native.data)};
 const cell=grid.cell,[ox,oy]=grid.origin??[0,0];
 for(const r of rims){const segs=segsOf(r),reach=r.width/2+cell,hex=String(r.color??'').toUpperCase();
  for(let y=0;y<native.height;y++)for(let x=0;x<native.width;x++){const i=(y*native.width+x)*4,h='#'+[0,1,2].map(k=>native.data[i+k].toString(16).padStart(2,'0')).join('').toUpperCase();
   if(h===hex&&segs.some(([a,b])=>segDist(ox+(x+.5)*cell,oy+(y+.5)*cell,a,b)<=reach)){out.data[i]=out.data[i+1]=out.data[i+2]=0;}}}
 return out;
}
function coverage(source,regions,separations,grid){
 const raw=luminance(source),rims=regions.filter(r=>r.rim).map(r=>({...r.rim,closed:true})),solid=rims.length?luminance(solidSource(source,rims)):raw,cell=grid.cell,origin=grid.origin??[0,0],rows=[];
 for(const r of regions)for(const [side,d] of Object.entries(SIDES)){const lum=r.rim?solid:raw;
  let [bx,by,bw,bh]=d.band(r.rect,cell);const x1=Math.min(source.width,bx+bw),y1=Math.min(source.height,by+bh);bx=Math.max(0,bx);by=Math.max(0,by);bw=x1-bx;bh=y1-by;
  const band=[bx,by,bw,bh];let neighbour=false,crossing=0;
  if(bw>=2&&bh>=2){const m=measureWindow(lum,source.width,source.height,{window:band,axis:d.axis},{cell,origin});crossing=m.crossingScanlines;neighbour=m.contrast>=MIN_CONTRAST&&crossing>=Math.max(3,Math.ceil(cell/2));}
  const coveredBy=separations.filter(s=>s.axis===d.axis&&d.crosses(r.rect,s.window)).map(s=>s.id);
  rows.push({region:r.name,side,axis:d.axis,band,neighbour,crossingScanlines:crossing,coveredBy,status:!neighbour?'EMPTY':coveredBy.length?'COVERED':'MISSING'});
 }
 return rows;
}

// One decision for the user at a stage-4 stop: every declared pair at the selected grid, what grid
// would keep it, whether the source itself touches, and the sides still missing a declaration.
function decisionPacket(contract,raw){
 const source=solidSource(raw,rimsOf(contract));
 const sel=contract.stageChecks?.stages?.[3]?.selection,seps=sel?.separations??[];
 const chosen=(sel?.candidates??[]).find(c=>c.id===sel.selectedId)??sel?.candidates?.[0];
 const grid={cell:chosen?.grid?.cell??contract.scale,origin:chosen?.grid?.origin??[0,0]};
 const pairs=seps.map(s=>{const r=measure(source,s,grid),fit=r.verdict==='LIMIT'?suggestCell(source,s,grid):null;
  return {id:s.id,observation:s.observation,window:s.window,axis:s.axis,polarity:s.polarity??'light-gap',verdict:r.verdict,heldShare:r.heldShare,gapPx:r.gapPx,
   sourceTouching:fit?.sourceTouching??null,fitsAtCell:fit?.cell??null,fitsAtNative:fit?.native??null};});
 const sides=coverage(source,coverageRegions(contract),seps,grid);
 const limits=pairs.filter(p=>p.verdict==='LIMIT').map(p=>p.id);
 // Crop: the same native size over a smaller source box gives a finer cell. The box is the
 // coarsest cell that holds every LIMIT pair that is not touching in the source, centred on
 // their windows; it is offered only if all of those windows fit inside it.
 const native=[contract.width??source.width/grid.cell,contract.height??source.height/grid.cell],open=pairs.filter(p=>p.verdict==='LIMIT'&&p.fitsAtCell&&!p.sourceTouching);
 let crop=null;if(open.length){const fc=Math.min(...open.map(p=>p.fitsAtCell)),cw=native[0]*fc,ch=native[1]*fc;
  const x0=Math.min(...open.map(p=>p.window[0])),y0=Math.min(...open.map(p=>p.window[1])),x1=Math.max(...open.map(p=>p.window[0]+p.window[2])),y1=Math.max(...open.map(p=>p.window[1]+p.window[3]));
  if(x1-x0<=cw&&y1-y0<=ch&&cw<=source.width&&ch<=source.height){const bx=Math.max(0,Math.min(source.width-cw,Math.round((x0+x1-cw)/2))),by=Math.max(0,Math.min(source.height-ch,Math.round((y0+y1-ch)/2)));
   crop={cell:fc,box:[bx,by,cw,ch],holds:open.map(p=>p.id),stillTouching:pairs.filter(p=>p.verdict==='LIMIT'&&p.sourceTouching).map(p=>p.id)};}
  else crop={cell:fc,box:null,holds:[],note:'the LIMIT pairs are too far apart for one crop at this native size'};}
 return {version:1,grid,native:[source.width/grid.cell,source.height/grid.cell],pairs,crop,sides,missingSides:sides.filter(s=>s.status==='MISSING').length,
  unverified:pairs.filter(p=>p.verdict==='UNVERIFIED').map(p=>p.id),limits,
  acceptance:limits.length?{field:'stageChecks.stages[3].selection.acceptedSeparationLimits',ids:limits,note:'one user sentence accepting these merges at this grid; any other answer (another grid, a crop, a proportion change) changes the contract instead'}:null};
}
function packetMarkdown(p){
 const L=['# Separation decision at '+p.native.join('x')+' (cell '+p.grid.cell+'px)','','| Pair | Gap | Verdict | Gap median px | Held | Keeps apart at | Source touches |','|---|---|---|---|---|---|---|'];
 for(const q of p.pairs)L.push(`| ${q.id} | ${q.polarity==='dark-gap'?'dark':'light'} | ${q.verdict} | ${q.gapPx?.median??'-'} | ${q.heldShare} | ${q.fitsAtNative?q.fitsAtNative.join('x')+' (cell '+q.fitsAtCell+')':'-'} | ${q.sourceTouching===null?'-':q.sourceTouching?'yes':'no'} |`);
 if(p.crop)L.push('',p.crop.box?`Crop option: source box ${p.crop.box.join(',')} at the same native size (cell ${p.crop.cell}) keeps ${p.crop.holds.join(', ')} apart`+(p.crop.stillTouching.length?`; ${p.crop.stillTouching.join(', ')} touch in the source and stay merged.`:'.'):'Crop option: none; '+p.crop.note+'.');
 L.push('','| Region side | Status | Band | Covered by |','|---|---|---|---|');
 for(const s of p.sides)L.push(`| ${s.region} ${s.side} | ${s.status} | ${s.band.join(',')} | ${s.coveredBy.join(', ')||'-'} |`);
 L.push('');
 if(p.missingSides)L.push('Declare a separation across each MISSING side before asking the user.');
 if(p.unverified.length)L.push('Redraw the windows of UNVERIFIED pairs: '+p.unverified.join(', ')+'.');
 if(p.limits.length)L.push('Ask once: accept these merges at this grid ('+p.limits.join(', ')+'), or choose another grid, a crop, or a proportion change.');
 return L.join('\n')+'\n';
}

module.exports={measure,survival,areaPlacedEyes,inPolygon,suggestCell,assertSeparation,coverage,coverageRegions,decisionPacket,packetMarkdown,rimsOf,solidSource,solidNative,FITS_SHARE};

if(require.main===module&&process.argv[2]==='--packet'){
 // --packet CONTRACT.json [--out DIR]: the one-table decision for the user (JSON + Markdown).
 const [,cp,...rest]=process.argv.slice(2),path=require('node:path'),out=rest.includes('--out')?rest[rest.indexOf('--out')+1]:null;
 const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
 const contract=JSON.parse(fs.readFileSync(cp,'utf8')),packet=decisionPacket(contract,PNG.sync.read(fs.readFileSync(contract.source.path)));
 if(out){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'separation-packet.json'),JSON.stringify(packet,null,1));fs.writeFileSync(path.join(out,'separation-packet.md'),packetMarkdown(packet));}
 process.stdout.write(packetMarkdown(packet));
}
else if(require.main===module&&process.argv[2]==='--trace'){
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
 const request=JSON.parse(fs.readFileSync(req,'utf8')),source=solidSource(PNG.sync.read(fs.readFileSync(src)),request.separationRims);
 if(request.version!==1||!Array.isArray(request.separations))throw Error('Request needs version 1 and separations');
 const grid={cell:Number(arg('--cell')),origin:(arg('--origin')??'0,0').split(',').map(Number)};
 console.log(JSON.stringify(request.separations.map(s=>{const r=measure(source,s,grid);return r.verdict==='LIMIT'&&rest.includes('--suggest')?{...r,fitsAt:suggestCell(source,s,grid)}:r;}),null,1));
}
