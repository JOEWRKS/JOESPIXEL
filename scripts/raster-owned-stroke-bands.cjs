'use strict';
const S=__dirname;
const {enclosedPixels}=require(S+'/source-detail-strokes.cjs');
const {thinMask}=require(S+'/refine-structure.cjs'),{traceStrokePaths,rasterPath,coalesceStrokeJunctions}=require(S+'/raster-source-ink-paths.cjs');
function exteriorOfStroke(width,height,barrier,isBackground){
 const outside=new Set(),q=[];const offer=p=>{if(!barrier.has(p)&&!outside.has(p)){outside.add(p);q.push(p);}};
 // A cropped portrait may meet the canvas edge. Only visible background is
 // an exterior seed; canvas-edge material is not a missing contour.
 const seed=p=>{if(isBackground(p))offer(p);};
 for(let x=0;x<width;x++){seed(x);seed((height-1)*width+x);}for(let y=0;y<height;y++){seed(y*width);seed(y*width+width-1);}
 for(let i=0;i<q.length;i++){const p=q[i],x=p%width,y=Math.floor(p/width);if(x)offer(p-1);if(x+1<width)offer(p+1);if(y)offer(p-width);if(y+1<height)offer(p+width);}return outside;
}
// A mixed pigment can be both a filled object and its rim. Its medial axis
// does not describe the object's exterior (in particular at filled tips).
// Plan that exterior from source coverage before routing interior strokes.
function sourceExteriorPlan(foreground,pigments,depth,sw,sh,w,h,roles){
 const step=sw/w,n=w*h,mixed=new Set(roles.filter(r=>r.kind==='mixed').map(r=>parseInt(r.color.slice(1)+'ff',16)));
 const assigned=new Uint8Array(sw*sh),objects=new Uint8Array(sw*sh);
 for(let start=0;start<assigned.length;start++)if(foreground[start]&&!assigned[start]){
  const part=[start];assigned[start]=1;let materialPixels=0;
  for(let i=0;i<part.length;i++){
   const p=part[i],x=p%sw,y=Math.floor(p/sw);materialPixels+=Number(!pigments[p]);
   for(const q of [x?p-1:-1,x+1<sw?p+1:-1,y?p-sw:-1,y+1<sh?p+sw:-1])if(q>=0&&foreground[q]&&!assigned[q]){assigned[q]=1;part.push(q);}
  }
  // An isolated ink seam/cross is a stroke, not a filled object's rim.
  if(materialPixels>=step*step)for(const p of part)objects[p]=1;
 }
 const fromFill=new Int16Array(sw*sh).fill(-1),queue=[];
 for(let p=0;p<fromFill.length;p++)if(objects[p]&&mixed.has(pigments[p])&&depth[p]>step){fromFill[p]=0;queue.push(p);}
 for(let i=0;i<queue.length;i++){
  const p=queue[i],x=p%sw,y=Math.floor(p/sw);if(fromFill[p]>=step*2)continue;
  for(const q of [x?p-1:-1,x+1<sw?p+1:-1,y?p-sw:-1,y+1<sh?p+sw:-1])if(q>=0&&fromFill[q]<0&&mixed.has(pigments[q])){fromFill[q]=fromFill[p]+1;queue.push(q);}
 }
 const occupied=new Uint8Array(n),votes=Array.from({length:n},()=>new Map()),fill=new Set();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=y*w+x;let count=0,filled=0;
  for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++){
   const q=yy*sw+xx;count+=foreground[q];filled+=Number(fromFill[q]>=0);if(objects[q]&&mixed.has(pigments[q]))votes[p].set(pigments[q],(votes[p].get(pigments[q])??0)+1);
  }
  occupied[p]=Number(count>step*step/2||count===step*step/2&&foreground[(y*step+Math.floor(step/2))*sw+x*step+Math.floor(step/2)]);
  if(filled>step*step/2)fill.add(p);
 }
 const neighbors=p=>{const x=p%w,y=Math.floor(p/w);return[x?p-1:-1,x+1<w?p+1:-1,y?p-w:-1,y+1<h?p+w:-1].filter(q=>q>=0);};
 const exterior=exteriorOfStroke(w,h,new Set([...occupied.keys()].filter(p=>occupied[p])),p=>!occupied[p]);
 const boundary=new Set();for(let p=0;p<n;p++)if(occupied[p]&&neighbors(p).some(q=>exterior.has(q))&&votes[p].size)boundary.add(p);
 const rim=new Map();for(const p of thinMask(boundary,w))rim.set(p,[...votes[p]].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0]);
 const domain=new Set(boundary);for(const p of boundary)for(const q of neighbors(p))domain.add(q);
 // Filled caps influence the exterior's two-cell neighbourhood only. An
 // object's deep interior seams are not reclassified by this boundary plan.
 const fillDomain=new Set(domain);for(const p of domain)for(const q of neighbors(p))fillDomain.add(q);
 for(let p=0;p<fromFill.length;p++)if(!fillDomain.has(Math.floor(p/sw/step)*w+Math.floor(p%sw/step)))fromFill[p]=-1;
 const occupancy=[...domain].filter(p=>!boundary.has(p)||rim.has(p)).map(p=>[p,occupied[p]]);
 return {occupied,rim,domain,boundary,fill,sourceFill:fromFill,occupancy,objects};
}
// The one-dot path is drawn on the cells its simplified polyline crosses, thinned and contracted by
// geometry; none of those steps reads how much of each cell the source line covers. Where a
// perpendicular neighbour holds at least `margin` more source ink (inkArea: share of the cell's pixels
// in the source ink mask), the dot moves there, but only when that changes no stroke or gap topology
// (in a 7x7 box and globally) and makes no 2x2 block. A vacated cell must have its own foreground fill
// pixels (openArea >= .25): a cell that is nearly all ink, or whose non-ink side is background, would be
// neither fill nor exterior. A dot with a background 4-neighbour is on the silhouette and stays: moving
// it inward exposes material. Neither cell may be background (isBackground: the region reference), or
// the region fingerprint changes.
// Round 4: 32 of 131 judge-flagged gap / off-centre cells were such dots one cell beside the ink.
// Round 7: the first version compared the narrow band (which holds the anti-aliased rim) with margin
// 0.25; judges still preferred the heavier cell in 13 interior off-centre cells with an ink difference
// of 0.11-0.24. The judges' tie zone is under 0.1, so the measure is now source ink with margin 0.1.
function pathGrid(w,h){
 const n=w*h,signature=require('./source-curve-flow.cjs').topologySignature;
 const near=(p,diag)=>{const x=p%w,y=Math.floor(p/w),a=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&(diag||!dx||!dy)&&x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h)a.push((y+dy)*w+x+dx);return a;};
 const count=(set,foreground)=>{const seen=new Uint8Array(n);let c=0;for(let s=0;s<n;s++){if(seen[s]||set.has(s)!==foreground)continue;c++;const q=[s];seen[s]=1;for(let i=0;i<q.length;i++)for(const r of near(q[i],foreground))if(!seen[r]&&set.has(r)===foreground){seen[r]=1;q.push(r);}}return c;};
 const solidAt=(set,p)=>[p,p-1,p-w,p-w-1].some(b=>b>=0&&b%w+1<w&&b+w+1<n&&[b,b+1,b+w,b+w+1].every(v=>set.has(v)));
 const box=(a,b)=>[Math.max(0,Math.min(a%w,b%w)-3),Math.max(0,Math.min(Math.floor(a/w),Math.floor(b/w))-3),Math.min(w-1,Math.max(a%w,b%w)+3),Math.min(h-1,Math.max(Math.floor(a/w),Math.floor(b/w))+3)];
 return {n,signature,near,count,solidAt,box};
}
// Shade tones in the ink class (a review warning; it changes no pixel). Segmentation sends every pixel
// to its nearest palette colour, so a shadow tone darker than the darkest fill of its material (a very
// dark green cloak band, a very dark brown collar wedge) becomes ink, and the solid-mass rule then
// draws it as a solid ink block. Eye-only judges read those blocks as doubled lines and lost shading
// (round 10: archer cloak band, courier collar wedge, gardener sleeve; 4-10 luminance above the
// source's own lines). A real black mass is as dark as the lines (+0..3), but a black shadow can be
// a little lighter (chef trouser wedges, +4.5), so no converter rule separates them: the reviewer
// decides per area whether the palette lacks a shade colour. Reported: broad ink cores (at least
// broadDepth deep, at least a quarter cell: a two-cell band drawn solid through filled branches) whose median luminance is >= margin above the median luminance
// of line pixels 2-3 px inside the ink edge.
function sourceShadeTones(source,mask,depth,broadDepth,step,{margin=4}={}){
 const sw=source.width,sh=source.height,lum=p=>.2126*source.data[p*4]+.7152*source.data[p*4+1]+.0722*source.data[p*4+2];
 const median=a=>{if(!a.length)return 0;const b=Float32Array.from(a).sort();return b[b.length>>1];};
 const lineLum=median([...mask].filter(p=>depth[p]>=2&&depth[p]<=3).map(lum)),seen=new Uint8Array(sw*sh),tones=[];
 for(const s0 of mask){if(seen[s0]||depth[s0]<broadDepth)continue;const comp=[s0];seen[s0]=1;
  for(let i=0;i<comp.length;i++){const p=comp[i],x=p%sw,y=Math.floor(p/sw);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy,r=Y*sw+X;if((dx||dy)&&X>=0&&Y>=0&&X<sw&&Y<sh&&!seen[r]&&mask.has(r)&&depth[r]>=broadDepth){seen[r]=1;comp.push(r);}}}
  if(comp.length<step*step/4)continue;const L=median(comp.map(lum));if(L<lineLum+margin)continue;
  const xs=comp.map(p=>p%sw),ys=comp.map(p=>Math.floor(p/sw)),mean=[0,1,2].map(k=>Math.round(comp.reduce((t,p)=>t+source.data[p*4+k],0)/comp.length));
  const bbox=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  tones.push({id:'shade-tone@'+Math.floor(bbox[0]/step)+','+Math.floor(bbox[1]/step),sourceBbox:bbox,nativeBbox:bbox.map(v=>Math.floor(v/step)),pixels:comp.length,
   luminance:+L.toFixed(1),aboveLines:+(L-lineLum).toFixed(1),meanColor:'#'+mean.map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase()});}
 const used=new Map();for(const t of tones){const n=used.get(t.id)??0;used.set(t.id,n+1);if(n)t.id+='#'+(n+1);}
 return {lineLuminance:+lineLum.toFixed(1),margin,tones};
}
function snapPathToSourceInk(input,w,h,{inkArea,openArea,fixed=()=>false,isBackground=()=>false,margin=.1,passes=4}){
 const {signature,near,count,solidAt}=pathGrid(w,h);
 let cells=new Set(input);const topology=[count(cells,true),count(cells,false)],snaps=[];
 for(let pass=0;pass<passes;pass++){let moved=0;
  for(const q of [...cells].sort((a,b)=>a-b)){
   if(!cells.has(q)||fixed(q)||openArea[q]<.25||isBackground(q))continue;const x=q%w,y=Math.floor(q/w);
   const options=near(q,false).filter(p=>!cells.has(p)&&!fixed(p)&&inkArea[p]>=inkArea[q]+margin&&!isBackground(p)).sort((a,b)=>inkArea[b]-inkArea[a]||a-b);
   for(const p of options){
    if(near(q,false).some(r=>r!==p&&!cells.has(r)&&isBackground(r)))continue;
    const px=p%w,py=Math.floor(p/w),box=[Math.max(0,Math.min(x,px)-3),Math.max(0,Math.min(y,py)-3),Math.min(w-1,Math.max(x,px)+3),Math.min(h-1,Math.max(y,py)+3)];
    const trial=new Set(cells);trial.delete(q);trial.add(p);
    if(solidAt(trial,p)||signature(trial,w,h,box)!==signature(cells,w,h,box))continue;
    if(count(trial,true)!==topology[0]||count(trial,false)!==topology[1])continue;
    cells=trial;snaps.push({from:q,to:p,gain:+(inkArea[p]-inkArea[q]).toFixed(3)});moved++;break;
   }
  }
  if(!moved)break;
 }
 return {cells,snaps};
}
// A junction drawn without its centre: three or more path branches reach the cell's 8-ring as separate
// runs and meet only corner to corner, so the branch reads detached although the graph is connected.
// Path cells come from rasterised polylines that are thinned and contracted by geometry; none of those
// steps keeps the cell where the source branches actually meet. A missing centre that the source ink
// covers (inkArea >= minArea, the share of the cell's pixels in the source ink mask) is inked, under the
// snap's topology guards: stroke and gap topology unchanged in a 7x7 box and globally, no 2x2 block.
// Background cells (the region reference) stay. The narrow band is not the measure: it also holds the
// anti-aliased rim, and at 0.5 it inked mage centres whose source ink was only 0.27-0.48.
// Round 5: 19 of 56 shared gap cells judged defects were such centres (inkShare 0.6-1.0).
function fillJunctionCentres(input,w,h,{inkArea,fixed=()=>false,isBackground=()=>false,minArea=.6}){
 const {signature,near,count,solidAt,box}=pathGrid(w,h),ring=[[-1,-1],[0,-1],[1,-1],[1,0],[1,1],[0,1],[-1,1],[-1,0]];
 let cells=new Set(input);const topology=[count(cells,true),count(cells,false)],centres=[];
 const runs=(set,p)=>{const x=p%w,y=Math.floor(p/w),r=ring.map(([dx,dy])=>x+dx>=0&&y+dy>=0&&x+dx<w&&y+dy<h&&set.has((y+dy)*w+x+dx));let k=0;for(let i=0;i<8;i++)if(r[i]&&!r[(i+7)%8])k++;return k;};
 const candidates=[...new Set([...cells].flatMap(q=>near(q,true)))].filter(p=>!cells.has(p)&&inkArea[p]>=minArea).sort((a,b)=>inkArea[b]-inkArea[a]||a-b);
 for(const p of candidates){
  if(fixed(p)||isBackground(p)||runs(cells,p)<3)continue;
  const trial=new Set(cells);trial.add(p);const b=box(p,p);
  if(solidAt(trial,p)||signature(trial,w,h,b)!==signature(cells,w,h,b))continue;
  if(count(trial,true)!==topology[0]||count(trial,false)!==topology[1])continue;
  cells=trial;centres.push({cell:p,inkArea:+inkArea[p].toFixed(3)});
 }
 return {cells,centres};
}
const SOURCE_CONTOUR_MIN=.6;
function joint(PNG,source,base,palette,policy,material,features,sharedLabels,trace=null,completeExterior=true,inkSnap=7){
 // inkSnap bits: 1 snaps dots onto source ink, 2 fills junction centres, 4 also snaps the region reference
 // (which decides the silhouette); 0 is none. Retries drop 4 first, then 2, then 1.
 inkSnap=inkSnap===true?7:inkSnap===false?0:inkSnap;
 const args=[PNG,source,base,palette,policy,material,features,sharedLabels,trace,completeExterior];
 assertOwnedStrokePolicy(policy,palette);
 const phase=policy.curveFlow?'outline-curve':'outline-reference';
 const emit=(stage,image,details)=>require('./conversion-trace.cjs').snapshot(PNG,trace,phase+'-'+stage,image,details);
 const sw=source.width,sh=source.height,w=base.width,h=base.height,step=sw/w,N=sw*sh,n=w*h;
 if(!Array.isArray(policy.sourceStrokeColors)||!policy.sourceStrokeColors.length)throw Error('Required rendered stroke audit needs explicit source ink colors');
 const entries=palette.map(p=>({...p,v:parseInt(p.hex.slice(1)+'ff',16)})),ink=new Set(policy.sourceStrokeColors.map(c=>parseInt(c.slice(1)+'ff',16))),bg=parseInt(policy.background.slice(1)+'ff',16),bgRGB=entries.find(p=>p.v===bg).rgb;
 const cache=new Map(),nearest=(r,g,b)=>{const key=(r<<16)|(g<<8)|b;if(cache.has(key))return cache.get(key);let best=Infinity,v;for(const p of entries){let d=(r-p.rgb[0])**2+(g-p.rgb[1])**2+(b-p.rgb[2])**2;if(d<best){best=d;v=p.v;}}cache.set(key,v);return v;};
 const adj=(p,W,H,diag=false)=>{const x=p%W,y=Math.floor(p/W),a=[];for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&(diag||!dx||!dy)&&x+dx>=0&&x+dx<W&&y+dy>=0&&y+dy<H)a.push((y+dy)*W+x+dx);return a;};
 const protectedSource=p=>features.mask[p]||(policy.protectedSourceRegions??[]).some(([x,y,a,b])=>p%sw>=x&&p%sw<x+a&&Math.floor(p/sw)>=y&&Math.floor(p/sw)<y+b);
 // A dark material and a contour may share an RGB. Reviewed source fill
 // ownership outranks the width heuristic, without hiding its boundary audit.
 const sourceFill=p=>Boolean(material?.sourceFills?.[p]);
 const surfaceLayout=require('./material-surface-layout.cjs').planMaterialSurfaces(source,base,sharedLabels,material,features,policy.sourceInkRoles);
 if(surfaceLayout.fills.size){const planned=new PNG({width:w,height:h});base.data.copy(planned.data);for(const[p,color]of surfaceLayout.fills)planned.data.writeUInt32BE(color,p*4);base=planned;}
 for(const[p,allowed]of material?.fillCells??[])if(!allowed.some(c=>parseInt(c.slice(1)+'ff',16)===base.data.readUInt32BE(p*4)))throw Error('Declared fill majority lost before stroke placement');
 const locked=new Set([...features.cells,...(material?.interior.keys()??[]),...(material?.fillCells?.keys()??[]),...surfaceLayout.reservedFill]);for(let p=0;p<n;p++){const x=p%w,y=Math.floor(p/w);if((policy.protectedSourceRegions??[]).some(([a,b,c,d])=>x*step<a+c&&(x+1)*step>a&&y*step<b+d&&(y+1)*step>b))locked.add(p);}
 const writeLocked=new Set([...locked,...(material?.fixedCells?.keys()??[])]);
 const shareSurfaceBoundary=set=>{
  if(!surfaceLayout.lines.size)return set;
  const removed=new Set([...set].filter(p=>surfaceLayout.replaceCells.has(p))),contacts=new Set([...set].filter(p=>!removed.has(p)&&adj(p,w,h,true).some(q=>removed.has(q)&&!surfaceLayout.layoutDomain?.has(q))));
  for(const p of removed)set.delete(p);for(const p of surfaceLayout.lines.keys())if(!locked.has(p))set.add(p);
  // Retained branches must reach the relocated shared boundary at a source-
  // supported junction. Leaving their old ends dangling opens false exterior.
  for(const start of contacts){
   if(adj(start,w,h,true).some(p=>surfaceLayout.lines.has(p)))continue;
   const queue=[start],parent=new Map([[start,null]]);let target=null;
   for(let i=0;i<queue.length&&target===null;i++)for(const q of adj(queue[i],w,h,true)){
    if(parent.has(q)||locked.has(q)||surfaceLayout.fills.has(q)||!surfaceLayout.replaceCells.has(q))continue;
    parent.set(q,queue[i]);if(surfaceLayout.lines.has(q)){target=q;break;}queue.push(q);
   }
   if(target===null)throw Error('Observed contact junction cannot reach its shared boundary');
   const pigment=surfaceLayout.lines.get(target);for(let p=target;p!==start;p=parent.get(p)){set.add(p);surfaceLayout.lines.set(p,pigment);}
  }
  return set;
 };
 const segmented=sharedLabels;if(!segmented||segmented.width!==sw||segmented.height!==sh)throw Error('Color planes and strokes must share the same source labels');
 const colors=new Uint32Array(N),strokePigment=new Uint32Array(N),fg=new Uint8Array(N),mask=new Set(),dist=(a,b)=>a.reduce((s,v,i)=>s+(v-b[i])**2,0);
 for(let p=0;p<N;p++){const k=p*4,rgb=[source.data[k],source.data[k+1],source.data[k+2]];colors[p]=segmented.data.readUInt32BE(k);const owner=material?.owners[p]??-1;
  // Reviewed ownership is categorical. Raw background texture must not turn
  // an explicitly assigned background sample back into foreground material.
  const foreground=owner>=0?material.plan.regions[owner].material!=='background':bgRGB.some((c,i)=>Math.abs(source.data[k+i]-c)>policy.backgroundTolerance);
  fg[p]=Number(source.data[k+3]>=128&&foreground);if(protectedSource(p)||sourceFill(p))continue;for(const role of policy.sourceInkRoles??[])if((!role.sourceRect||(p%sw>=role.sourceRect[0]&&p%sw<role.sourceRect[0]+role.sourceRect[2]&&Math.floor(p/sw)>=role.sourceRect[1]&&Math.floor(p/sw)<role.sourceRect[1]+role.sourceRect[3]))&&(role.paletteColors??[role.color]).some(c=>parseInt(c.slice(1)+'ff',16)===colors[p]))strokePigment[p]=parseInt(role.color.slice(1)+'ff',16);if(strokePigment[p])mask.add(p);}
 // The joint band draws the exterior contour from the declared source ink. A rendered or painted
 // source with no drawn contour holds that colour only in its shadows: the band would scatter
 // shading as line dots and leave the silhouette without a line. Measure how much of the source
 // silhouette has declared ink within half a cell before any placement.
 const contourCoverage=(()=>{const out=new Uint8Array(N),q=[];const offer=p=>{if(!fg[p]&&!out[p]){out[p]=1;q.push(p);}};
  for(let x=0;x<sw;x++){offer(x);offer((sh-1)*sw+x);}for(let y=0;y<sh;y++){offer(y*sw);offer(y*sw+sw-1);}
  for(let i=0;i<q.length;i++)for(const r of adj(q[i],sw,sh))offer(r);
  // Raw source colour, not the region-grown labels: growth can carry an ink label into dark shading,
  // which is the failure this guards. A declared fill drawn in the ink colour also closes the contour.
  const inkHex=new Set((policy.sourceInkRoles??[]).flatMap(r=>r.paletteColors??[r.color]).concat(policy.sourceStrokeColors).map(c=>parseInt(c.slice(1)+'ff',16)));
  const isInk=p=>{const k=p*4;return inkHex.has(nearest(source.data[k],source.data[k+1],source.data[k+2]));};
  const S=new Uint32Array((sw+1)*(sh+1));for(let y=0;y<sh;y++)for(let x=0,row=0;x<sw;x++){row+=fg[y*sw+x]&&isInk(y*sw+x)?1:0;S[(y+1)*(sw+1)+x+1]=S[y*(sw+1)+x+1]+row;}
  const R=Math.max(1,Math.ceil(step/2));let rim=0,covered=0;
  for(let p=0;p<N;p++){if(!fg[p])continue;const x=p%sw,y=Math.floor(p/sw);if(!adj(p,sw,sh).some(r=>out[r]))continue;rim++;
   const x0=Math.max(0,x-R),y0=Math.max(0,y-R),x1=Math.min(sw,x+R+1),y1=Math.min(sh,y+R+1);
   if(S[y1*(sw+1)+x1]-S[y0*(sw+1)+x1]-S[y1*(sw+1)+x0]+S[y0*(sw+1)+x0])covered++;}
  return {rimPixels:rim,coveredPixels:covered,ratio:rim?covered/rim:1};})();
 // Drawn sources measured 0.77-1.00 (lowest: a hair contour in a coloured line); rendered, photographic
 // and painted sources 0.01-0.23, a fur edge with a partial dark rim 0.55. Below the line the source is
 // not a stage-2 design source for this route: redraw it with a contour, do not convert its shading.
 // A silhouette shorter than the perimeter of a 2x2-cell block is too small to call a contour missing.
 if(contourCoverage.rimPixels>=8*step&&contourCoverage.ratio<SOURCE_CONTOUR_MIN)throw Error('Source has no drawn contour in the declared stroke ink: '+(contourCoverage.ratio*100).toFixed(1)+'% of the exterior silhouette ('+contourCoverage.coveredPixels+'/'+contourCoverage.rimPixels+' source pixels) has that ink within half a cell; minimum '+SOURCE_CONTOUR_MIN*100+'%. Stage 2 must supply a design source whose contour is drawn, or the observation must declare the ink that actually draws it.');
 if(trace){const im=new PNG({width:sw,height:sh});for(let p=0;p<N;p++)im.data.writeUInt32BE(mask.has(p)?0x00ff00ff:fg[p]?0x4466aaff:0xffffffff,p*4);emit('source-ownership',im,{legend:'green=ink blue=foreground white=background'});}
 // Recover source-label connectivity before medial tracing. Only a short
 // subcell interval with observed raw ink/antialias support may join two
 // distinct same-pigment components; no background or flat material bridge.
 // A connected source line may change pigment without changing geometry.
 // Keep its local colors; do not turn pigment transitions into false ends.
 const families=new Map(policy.sourceInkRoles.map(r=>[parseInt(r.color.slice(1)+'ff',16),r.family??r.color]));
 const sameFamily=(a,b)=>families.get(a)===families.get(b);
 const roleEntries=new Map(policy.sourceInkRoles.map(r=>[parseInt(r.color.slice(1)+'ff',16),entries.filter(e=>(r.paletteColors??[r.color]).includes(e.hex))])),allInk=new Set([...roleEntries.values()].flat().map(e=>e.v)),fills=entries.filter(e=>!allInk.has(e.v));
 const familyEntries=new Map([...roleEntries].map(([pigment])=>[pigment,[...roleEntries].filter(([other])=>sameFamily(other,pigment)).flatMap(([,colors])=>colors)]));
 const supportCache=new Map();const supported=(p,pigment)=>{if(protectedSource(p)||sourceFill(p))return false;const k=p*4,rgb=[source.data[k],source.data[k+1],source.data[k+2]],key=rgb.join(',')+':'+pigment;if(supportCache.has(key))return supportCache.get(key);const localInk=familyEntries.get(pigment),v=nearest(...rgb);let ok=localInk.some(e=>e.v===v);
   if(!ok&&Math.min(...fills.map(e=>Math.sqrt(dist(rgb,e.rgb))))>12)for(const a of localInk)for(const b of fills){const dv=a.rgb.map((c,i)=>c-b.rgb[i]),den=dv.reduce((s,c)=>s+c*c,0),t=rgb.reduce((s,c,i)=>s+(c-b.rgb[i])*dv[i],0)/(den||1);if(t>=.2&&t<=.85&&Math.sqrt(rgb.reduce((s,c,i)=>s+(c-b.rgb[i]-t*dv[i])**2,0))<=14)ok=true;}
   supportCache.set(key,ok);return ok;};
 // Ridge continuity uses the same raw-ink support as subcell bridges below.
 // A flat plane at least one cell large whose colour is nearest a fill entry is a material
 // surface, not an uncertain stroke interval, even when its tone sits on the ink/background
 // mixture line (a grey lamp ring band between two ink rings, a dark hair strand). Antialias
 // ramps and thin stroke cores are not flat over a whole cell, so real gaps still bridge.
 const flatPlane=new Uint8Array(N);{const seen=new Uint8Array(N),near4=p=>{const x=p%sw,y=Math.floor(p/sw),out=[];if(x>0)out.push(p-1);if(x<sw-1)out.push(p+1);if(y>0)out.push(p-sw);if(y<sh-1)out.push(p+sw);return out;},d=(p,q)=>Math.abs(source.data[p*4]-source.data[q*4])+Math.abs(source.data[p*4+1]-source.data[q*4+1])+Math.abs(source.data[p*4+2]-source.data[q*4+2]);
  const flat=new Uint8Array(N);for(let p=0;p<N;p++)flat[p]=near4(p).every(q=>d(p,q)<=12)?1:0;
  for(let s0=0;s0<N;s0++){if(!flat[s0]||seen[s0])continue;const area=[s0];seen[s0]=1;for(let i=0;i<area.length;i++)for(const q of near4(area[i]))if(flat[q]&&!seen[q]&&d(area[i],q)<=12){seen[q]=1;area.push(q);}
   if(area.length<step*step)continue;const mean=[0,1,2].map(c=>area.reduce((t,p)=>t+source.data[p*4+c],0)/area.length),v=nearest(...mean.map(Math.round));if(allInk.has(v))continue;for(const p of area)flatPlane[p]=1;}}
 const sourceInkEvidence=require('./source-ink-evidence.cjs').reconcileSourceInk(source,mask,strokePigment,step,p=>protectedSource(p)||sourceFill(p),(p,pigment)=>familyEntries.has(pigment)&&!flatPlane[p]&&supported(p,pigment));
 // Stand-alone thin lines. A drawn line narrower than about half a cell is anti-aliased into a tone
 // between the ink and the fill it sits on, so the palette segmentation gives it the fill's shadow
 // tone and no pixel of it reaches the ink mask; ridge continuity above only bridges gaps between
 // ink that is already there. Faces drawn at realistic proportions lose every lid, nose and mouth
 // line this way (2-3 px lines on a 6-8 px cell). A foreground pixel joins the ink when it is the
 // darkest point of a cross-section no wider than a cell in some direction (both flanks within a
 // cell at least 40 brighter, flanks within 95 of each other, nothing between darker than it by
 // more than 8), lies on the ink side (nearer the ink luminance than its flank), and its connected
 // run reaches at least two cells (shorter pieces drew dashed lines on a hoodie hem and skirt pleats)
 // without touching existing ink (gaps between ink are the ridge and
 // bridge steps' job, with their own pigment rules). Its colour must carry raw-ink support (the same test as subcell
 // bridges: an ink entry, or an ink/fill antialias mixture), so a darker line of another pigment
 // (the courier's dark-red seal rim) stays its own colour. Flat material planes and protected or
 // reviewed fill pixels never join.
 // Opt-in (outlinePolicy.standaloneLines:true). On already bold line art it picked up fragments of rims
 // (a buckle's inner edge, a brow's edge) that the outline had drawn acceptably without it.
 if(policy.standaloneLines!==undefined&&typeof policy.standaloneLines!=='boolean')throw Error('standaloneLines must be true or false');
 const standaloneLines=[];if(policy.standaloneLines){const lumS=new Float32Array(N);for(let p=0;p<N;p++)lumS[p]=.2126*source.data[p*4]+.7152*source.data[p*4+1]+.0722*source.data[p*4+2];
  const inkPigment=parseInt(policy.sourceInkRoles[0].color.slice(1)+'ff',16),inkLum=.2126*(inkPigment>>>24)+.7152*(inkPigment>>>16&255)+.0722*(inkPigment>>>8&255),reach=Math.max(2,Math.ceil(step));
  const ridge=new Uint8Array(N);
  // A line drawn over a material can anti-alias toward a dark fill of another material (a robe fold
  // nearest the beard grey): its colour is foreign to the material that owns the pixel, so it is line
  // support here. A dark colour the owning material lists (a seal's own dark-red rim) is not.
  const foreign=p=>{const o=material?.owners?.[p]??-1;if(o<0)return false;const k=p*4,v=nearest(source.data[k],source.data[k+1],source.data[k+2]),own=material.plan.regions[o].colors;return !own.some(c=>parseInt(c.slice(1)+'ff',16)===v)&&!fills.every(e=>e.v!==v);};
  for(let p=0;p<N;p++){if(!fg[p]||mask.has(p)||flatPlane[p]||protectedSource(p)||sourceFill(p)||!(supported(p,inkPigment)||foreign(p)))continue;const x=p%sw,y=Math.floor(p/sw);
   for(const[dx,dy]of [[1,0],[0,1],[1,1],[1,-1]]){let lowA=Infinity,lowB=Infinity,hit=false;for(let r=1;r<=reach;r++){const ax=x+dx*r,ay=y+dy*r,bx=x-dx*r,by=y-dy*r;if(Math.min(ax,bx)<0||Math.max(ax,bx)>=sw||Math.min(ay,by)<0||Math.max(ay,by)>=sh)break;
     if(Math.min(lowA,lowB)<lumS[p]-8)break;const A=lumS[ay*sw+ax],B=lumS[by*sw+bx],flank=Math.min(A,B);
     if(flank-lumS[p]>=40&&Math.abs(A-B)<95&&lumS[p]-inkLum<=flank-lumS[p]){hit=true;break;}lowA=Math.min(lowA,A);lowB=Math.min(lowB,B);}
    if(hit){ridge[p]=1;break;}}}
  const seen=new Uint8Array(N);for(let s0=0;s0<N;s0++){if(!ridge[s0]||seen[s0])continue;const part=[s0];seen[s0]=1;for(let i=0;i<part.length;i++)for(const q of adj(part[i],sw,sh,true))if(ridge[q]&&!seen[q]){seen[q]=1;part.push(q);}
   const xs=part.map(p=>p%sw),ys=part.map(p=>Math.floor(p/sw)),extent=Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys))+1;// A ridge that touches ink of the same family continues that line: a tapered fold whose middle
   // fades below the ink colour for several cells (img4's robe folds) is neither a sub-cell gap for the
   // bridge step nor a free line, and was lost as dashes. Ink of another pigment still stops it.
   if(extent<2*step||part.some(p=>adj(p,sw,sh,true).some(q=>mask.has(q)&&!sameFamily(strokePigment[q],inkPigment))))continue;
   // A ridge that touches ink and runs alongside it within half a cell (a lantern band under its brim
   // outline) would merge with it in medial tracing and pull the contour inward; only lines that meet
   // ink at their ends (a fold reaching a hem) extend it.
   if(part.some(p=>adj(p,sw,sh,true).some(q=>mask.has(q)))){const r=Math.max(1,Math.floor(step/2));let near=0;for(const p of part){const x=p%sw,y=Math.floor(p/sw);let hit=false;for(let dy=-r;dy<=r&&!hit;dy++)for(let dx=-r;dx<=r&&!hit;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&yy>=0&&xx<sw&&yy<sh&&mask.has(yy*sw+xx))hit=true;}if(hit)near++;}
    if(near*3>part.length)continue;}
   // A closed ring (a rivet, a buckle) is a shape, not a stand-alone line: gaps up to half a cell closed.
   if(enclosedPixels(part,sw,Math.floor(step/4))>=step*step/2)continue;
   for(const p of part){mask.add(p);strokePigment[p]=inkPigment;}standaloneLines.push({sourceBbox:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],pixels:part.length});}}
 const component=new Int32Array(N).fill(-1);let componentId=0;
 for(const start of mask)if(component[start]<0){const q=[start];component[start]=componentId;for(let i=0;i<q.length;i++)for(const p of adj(q[i],sw,sh,true))if(mask.has(p)&&component[p]<0&&sameFamily(strokePigment[p],strokePigment[start])){component[p]=componentId;q.push(p);}componentId++;}
 const candidates=new Map(),radius=Math.max(2,Math.floor(step));
 for(const p of mask){if(adj(p,sw,sh,true).every(q=>mask.has(q)))continue;const x=p%sw,y=Math.floor(p/sw);for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
   const xx=x+dx,yy=y+dy,q=yy*sw+xx;if(xx<0||yy<0||xx>=sw||yy>=sh||q<=p||!mask.has(q)||component[p]===component[q]||!sameFamily(strokePigment[p],strokePigment[q])||dx*dx+dy*dy>radius*radius)continue;
   const line=rasterPath([x+.5,y+.5],[xx+.5,yy+.5],false).map(([a,b])=>b*sw+a),missing=line.filter(r=>!mask.has(r));
   if(!missing.length||missing.length>Math.max(1,Math.floor(step/2))||!missing.every(r=>supported(r,strokePigment[p])))continue;
   const key=[component[p],component[q]].sort((a,b)=>a-b).join(':'),cost=dx*dx+dy*dy;
   if(!candidates.has(key)||cost<candidates.get(key).cost)candidates.set(key,{sourcePixels:missing,endpoints:[p,q],joinedComponents:[component[p],component[q]],color:strokePigment[p],cost});
 }}
 const sourceBridges=[...candidates.values()];for(const bridge of sourceBridges)for(const p of bridge.sourcePixels){mask.add(p);strokePigment[p]=bridge.color;}
 // Distance and medial ownership distinguish narrow source ink from a filled
 // dark material. A single palette RGB is not a declaration that all of it is line.
 const depth=new Int16Array(N),q=[];for(const p of mask)if(adj(p,sw,sh,true).some(r=>!mask.has(r))){depth[p]=1;q.push(p);}for(let i=0;i<q.length;i++)for(const r of adj(q[i],sw,sh,true))if(mask.has(r)&&!depth[r]){depth[r]=depth[q[i]]+1;q.push(r);}
 const skeleton=thinMask(mask,sw),owner=new Int32Array(N).fill(-1),queue=[];for(const p of skeleton){owner[p]=p;queue.push(p);}for(let i=0;i<queue.length;i++)for(const r of adj(queue[i],sw,sh,true))if(mask.has(r)&&owner[r]<0){owner[r]=owner[queue[i]];queue.push(r);}
 // A shared contact owns the original stroke's complete cross-section, not
 // an arbitrary-radius subset that leaves a parallel old medial path behind.
 const surfaceMedial=new Set([...surfaceLayout.sourceDomain].map(p=>owner[p]).filter(p=>p>=0));
 for(const p of mask)if(surfaceMedial.has(owner[p])){surfaceLayout.sourceDomain.add(p);surfaceLayout.replaceCells.add(Math.floor(p/sw/step)*w+Math.floor(p%sw/step));}
 const explicitStroke=new Set((policy.sourceInkRoles??[]).filter(r=>r.kind==='stroke').map(r=>parseInt(r.color.slice(1)+'ff',16)));
 // How deep a branch must be to count as a filled area rather than a line is measured from this
 // source, not fixed at two cells: twice the median medial depth of all its strokes (lines dominate
 // the skeleton; a high percentile lands inside the masses themselves), at least one cell and never
 // more than the former two cells. Outlines here run 8-12 px wide
 // (medial depth 4-6), so the fixed 16 px let 2-3 cell wide solid black masses (hair clumps,
 // shadow wedges, headbands) pass as lines: they were cut to one dot and the rest took the
 // neighbouring fill.
 const medialDepths=[...skeleton].map(p=>depth[p]).sort((a,b)=>a-b),p50=medialDepths.length?medialDepths[Math.floor(medialDepths.length*.5)]:step;
 const broadDepth=Math.min(step*2,Math.max(step,Math.ceil(2*p50)));
 const narrow=new Set(),filledBranches=[],broadStrokeAreas=[];
 for(const branch of traceStrokePaths(skeleton,sw,sh,p=>[p%sw+.5,Math.floor(p/sw)+.5],1,0)){
  const points=new Set();for(let i=1;i<branch.length;i++)for(const[x,y]of rasterPath(branch[i-1],branch[i],false))points.add(y*sw+x);
  const ends=[branch[0],branch.at(-1)].map(([x,y])=>Math.floor(y)*sw+Math.floor(x));
  const junctions=ends.filter(p=>adj(p,sw,sh,true).filter(q=>skeleton.has(q)).length>2);
  // A junction widens the source cross-section locally. It cannot turn
  // an entire long contour into fill and thereby exempt it from width QA.
  // Measure the branch away from junction influence; a compact filled
  // region without a junction still retains its actual measured radius.
  const measured=[...points].filter(p=>!junctions.some(q=>(p%sw-q%sw)**2+(Math.floor(p/sw)-Math.floor(q/sw))**2<=(step*2)**2));
  const radius=Math.max(0,...measured.map(p=>depth[p]));
  if(![...points].some(p=>surfaceMedial.has(p))&&measured.some(p=>!explicitStroke.has(strokePigment[p])&&depth[p]>broadDepth)){filledBranches.push({radius,sourcePoints:[...points]});continue;}
  for(const p of points)narrow.add(p);
 }
 // Solid masses are found per pixel, not per skeleton branch. A branch-level test ignores points
 // near junctions (so a thick junction cannot turn a long contour into fill), but a black wedge where
 // three outlines meet is nothing but junction neighbourhood: the courier's collar shadow (15 px deep)
 // stayed "line", its cells went to the exterior and the neighbouring fills. Core = stroke pixels
 // deeper than broadDepth, in connected cores of at least half a cell (a thick-line corner has a few
 // core pixels); grown back by broadDepth inside the stroke, the core covers the mass, which is fill
 // and never narrow band, whatever kind its colour was declared: a mass deeper than any line of this
 // source is not a line. Masses in a declared stroke colour are reported (broadStrokeAreas) so the
 // observer can check them; an earlier stop here made the adopted knight's neck shadow (radius 10,
 // already drawn mostly dark) demand a contract edit.
 const solidMass=new Uint8Array(N);{const core=new Uint8Array(N);for(const p of mask)if(depth[p]>broadDepth&&!surfaceLayout.sourceDomain.has(p))core[p]=1;
  const seen=new Uint8Array(N),dist=new Int16Array(N).fill(-1),q=[];
  for(let s0=0;s0<N;s0++){if(!core[s0]||seen[s0])continue;const comp=[s0];seen[s0]=1;for(let i=0;i<comp.length;i++)for(const r of adj(comp[i],sw,sh,true))if(core[r]&&!seen[r]){seen[r]=1;comp.push(r);}
   if(comp.length<step*step/2)continue;for(const p of comp){dist[p]=0;q.push(p);}}
  for(let i=0;i<q.length;i++){const p=q[i];solidMass[p]=1;if(dist[p]>=broadDepth)continue;for(const r of adj(p,sw,sh,true))if(mask.has(r)&&dist[r]<0&&!surfaceLayout.sourceDomain.has(r)){dist[r]=dist[p]+1;q.push(r);}}
  const done=new Uint8Array(N);for(let s0=0;s0<N;s0++){if(!solidMass[s0]||done[s0]||!explicitStroke.has(strokePigment[s0]))continue;const comp=[s0];done[s0]=1;for(let i=0;i<comp.length;i++)for(const r of adj(comp[i],sw,sh,true))if(solidMass[r]&&!done[r]&&explicitStroke.has(strokePigment[r])){done[r]=1;comp.push(r);}
   if(comp.length<step*step)continue;const xs=comp.map(p=>p%sw),ys=comp.map(p=>Math.floor(p/sw));broadStrokeAreas.push({radius:Math.max(...comp.map(p=>depth[p])),bbox:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],pixels:comp.length});}}
 const exteriorPlan=sourceExteriorPlan(fg,strokePigment,depth,sw,sh,w,h,policy.sourceInkRoles);
 const sourceBand=new Set([...mask].filter(p=>narrow.has(owner[p])&&!solidMass[p]&&exteriorPlan.sourceFill[p]<0));
 // Replace the whole source-owned cross-section of an exterior stroke, not
 // only a one-cell halo of the new rim. A halo leaves the old medial line's
 // inner half behind as detached dots and T-shaped branches.
 const nativeCell=p=>Math.floor(p/sw/step)*w+Math.floor(p%sw/step);
 const exteriorMedial=new Set([...sourceBand].filter(p=>exteriorPlan.boundary.has(nativeCell(p))).map(p=>owner[p]));
 const exteriorDistance=new Int32Array(N).fill(-1),exteriorQueue=[];
 const seedExterior=p=>{if(!fg[p]&&exteriorDistance[p]<0){exteriorDistance[p]=0;exteriorQueue.push(p);}};
 for(let x=0;x<sw;x++){seedExterior(x);seedExterior((sh-1)*sw+x);}for(let y=0;y<sh;y++){seedExterior(y*sw);seedExterior(y*sw+sw-1);}
 for(let i=0;i<exteriorQueue.length;i++)for(const p of adj(exteriorQueue[i],sw,sh))if(!fg[p]&&exteriorDistance[p]<0){exteriorDistance[p]=0;exteriorQueue.push(p);}
 for(let i=0;i<exteriorQueue.length;i++)for(const p of adj(exteriorQueue[i],sw,sh))if(exteriorDistance[p]<0){exteriorDistance[p]=exteriorDistance[exteriorQueue[i]]+1;exteriorQueue.push(p);}
 // Medial end branches at concave source corners can lie wholly inside a
 // native cell. Recognize their exterior-facing cross-section in SOURCE
 // space; native boundary-cell overlap alone misses those ends.
 const exteriorPigments=new Set(exteriorPlan.rim.values());
 for(const p of narrow)if(exteriorPlan.objects[p]&&exteriorPigments.has(strokePigment[p])&&depth[p]>0&&exteriorDistance[p]<=depth[p]*2)exteriorMedial.add(p);
 // Ink replacement and silhouette occupancy have different ownership.
 // Extending the former must not reclassify an internal gap as foreground.
 const replacementDomain=new Set(exteriorPlan.domain);
 if(completeExterior)for(const p of sourceBand)if(exteriorMedial.has(owner[p]))replacementDomain.add(nativeCell(p));
 // Resolve the source's region sides before transferring the complete ink
 // cross-section. Width allocation may replace ink with its adjacent fill,
 // but cannot use the moved line as evidence to re-flood a hair gap.
 const regionReference=completeExterior?joint(PNG,source,base,palette,policy,material,features,sharedLabels,null,false,inkSnap&4?1:0):null;
 const narrowStrokes=new Set([...narrow].filter(p=>exteriorPlan.sourceFill[p]<0));
 const rawPaths=traceStrokePaths(narrowStrokes,sw,sh,p=>[(p%sw+.5)/step,(Math.floor(p/sw)+.5)/step],1/step,.35);
 const flowTools=policy.curveFlow?require('./source-curve-flow.cjs'):null;
 // Protect gaps in the actual jointly assigned baseline, not only in the
 // pre-line area sampler. The final comparison below uses this same baseline.
 const curveReferenceResult=flowTools?joint(PNG,source,base,palette,{...policy,curveFlow:null},material,features,sharedLabels,trace,completeExterior,inkSnap):null;
 const curveReference=curveReferenceResult?.image??null;
 const curveGuards=flowTools?new Set([...flowTools.enclosedBackgroundGuards(base,bg),...flowTools.enclosedBackgroundGuards(curveReference,bg),...surfaceLayout.domain]):null;
 const inkSupport=flowTools?new Float32Array(n):null;if(inkSupport)for(const p of mask)inkSupport[Math.floor(Math.floor(p/sw)/step)*w+Math.floor((p%sw)/step)]++;
 const curveFlow=flowTools?flowTools.layoutCurveFlow(rawPaths,w,h,locked,policy.curveFlow,curveGuards,inkSupport):null;
 // Smoothing is a candidate, not permission to change the source layout's
 // topology. Reject the whole proposed displacement if its composed render
 // fails, retaining the independently rendered source layout only when all
 // of its ordinary saved-stroke checks also pass. The attempt remains recorded.
 const retainSourceLayout=(reason,rejectedTopology,retryReference=true)=>{
  // A curve rejected against a snapped region reference is first retried with the reference unsnapped
  // (round 9: courier kept its snaps but lost all six accepted curves to this fallback).
  if(retryReference&&inkSnap&4){const retry=joint(...args,inkSnap&3);(retry.report.inkSnapRejections??=[]).unshift({level:inkSnap,reason:'curve rejected with snapped region reference: '+reason});retry.report.inkSnapRejection=retry.report.inkSnapRejections[0];return retry;}
  const result=curveReferenceResult,referenceTopology=result.report.topology;
  result.report.curveFlowRequired=true;
  result.report.curveFlow={...curveFlow.report,attemptedAccepted:curveFlow.report.accepted,accepted:0,
   records:curveFlow.report.records.map(r=>r.accepted?{...r,accepted:false,reason:'composed render rejected: '+reason}:r),
   selection:'source-layout-after-rejected-curve',rejection:{reason,topology:rejectedTopology},
   finalTopology:{before:referenceTopology,after:referenceTopology,unchanged:true},
   background:policy.background,referenceRegionTopology:flowTools.regionTopologyFingerprint(result.image,bg),regionTopologyChecked:true};
  const audit=auditRenderedStrokeBands(result.image,result.report);
  if(audit.status!=='PASS')throw Error('Rejected curve has no valid source-layout alternative: '+JSON.stringify(audit));
  emit('selected-source-layout',result.image,{curveFlow:result.report.curveFlow});return result;
 };
 // A stroke tip that stops short of another stroke in the source stays short of it on the grid.
 // Rasterized end cells of two separate strokes can touch when their source gap is under a cell, and
 // the two lines then read as one longer line (ranger: the mouth's right tip, 7 px from the cheek line,
 // joined it and the mouth read a cell too long). A free tip (no other path ends there) whose end cell
 // touches another path's cells, with at least three quarters of a cell between them in the source,
 // gives up that end cell when the path rasterizes to at least two cells. The gap is measured on the
 // source ink, not only between centre lines: thick strokes whose centre lines are apart but whose ink
 // touches (laces, seams) are one joined line. The source ink must leave a clear run of a quarter cell
 // on the straight line from the tip to the nearest point of the other stroke.
 const lineCells=lines=>lines.map(line=>{const c=new Set();for(let i=1;i<line.length;i++)for(const[x,y]of rasterPath(line[i-1],line[i],false))if(x>=0&&y>=0&&x<w&&y<h&&!locked.has(y*w+x))c.add(y*w+x);if(line.length===1){const [x,y]=line[0].map(Math.floor);if(x>=0&&y>=0&&x<w&&y<h&&!locked.has(y*w+x))c.add(y*w+x);}return c;});
 // Decided once on the source paths; the same path ends are released in the curve layout, so the
 // curve and source layouts keep the same topology.
 const tipDecisions=(()=>{const own=lineCells(rawPaths),all=new Set(own.flatMap(c=>[...c])),out=[];
  const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]),seg=(p,a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)):0;return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);};
  rawPaths.forEach((line,i)=>{if(line.length<2||own[i].size<2)return;[0,1].forEach(end=>{const tip=end?line.at(-1):line[0];
   if(rawPaths.some((other,j)=>j!==i&&[other[0],other.at(-1)].some(e=>near(e,tip)*step<=2)))return;
   const cell=Math.floor(tip[1])*w+Math.floor(tip[0]);if(!own[i].has(cell)||replacementDomain.has(cell)||own.some((c,j)=>j!==i&&c.has(cell)))return;
   const touched=own.map((_,j)=>j).filter(j=>j!==i&&adj(cell,w,h,true).some(q=>own[j].has(q)));if(!touched.length)return;
   const gap=Math.min(...touched.map(j=>rawPaths[j].length<2?near(rawPaths[j][0],tip):Math.min(...rawPaths[j].slice(1).map((p,k)=>seg(tip,rawPaths[j][k],p)))))*step;if(gap<.75*step)return;
   const closest=(()=>{let best=null;for(const j of touched){const L=rawPaths[j];const pts=L.length<2?[[L[0],L[0]]]:L.slice(1).map((p,k)=>[L[k],p]);for(const[a,b]of pts){const dx=b[0]-a[0],dy=b[1]-a[1],LL=dx*dx+dy*dy,t=LL?Math.max(0,Math.min(1,((tip[0]-a[0])*dx+(tip[1]-a[1])*dy)/LL)):0,q=[a[0]+t*dx,a[1]+t*dy],d=near(q,tip);if(!best||d<best.d)best={q,d};}}return best.q;})();
   const steps=Math.max(1,Math.ceil(gap));let clear=0,run=0;for(let k=0;k<=steps;k++){const x=Math.floor((tip[0]+(closest[0]-tip[0])*k/steps)*step),y=Math.floor((tip[1]+(closest[1]-tip[1])*k/steps)*step);if(x<0||y<0||x>=sw||y>=sh||mask.has(y*sw+x))run=0;else{run++;clear=Math.max(clear,run);}}if(clear<Math.max(1,step/4))return;
   out.push({path:i,end,cell,sourceGap:+gap.toFixed(1),inkFreeGap:clear});});});return out;})();
 const separateTips=(set,lines)=>{if(lines.length!==rawPaths.length)return set;const own=lineCells(lines);
  for(const d of tipDecisions){const line=lines[d.path],tip=d.end?line.at(-1):line[0],cell=Math.floor(tip[1])*w+Math.floor(tip[0]);
   if(!set.has(cell)||own.some((c,j)=>j!==d.path&&c.has(cell)))continue;set.delete(cell);}
  return set;};
 const paths=curveFlow?.paths??rawPaths;let cells=new Set();for(const line of paths)for(let i=1;i<line.length;i++)for(const[x,y]of rasterPath(line[i-1],line[i],false))if(x>=0&&y>=0&&x<w&&y<h&&!locked.has(y*w+x))cells.add(y*w+x);
 cells=separateTips(cells,paths);
 cells=new Set(thinMask(cells,w));cells=shareSurfaceBoundary(coalesceStrokeJunctions(cells,paths,w,h,new Set()).cells);
 const componentCount=(set,foreground)=>{const pending=new Set();for(let p=0;p<n;p++)if(set.has(p)===foreground)pending.add(p);let count=0;while(pending.size){count++;const queue=[pending.values().next().value];pending.delete(queue[0]);for(let i=0;i<queue.length;i++)for(const r of adj(queue[i],w,h,foreground))if(pending.delete(r))queue.push(r);}return count;};
 const requiredSurfaceCells=new Set(surfaceLayout.reports.flatMap(r=>r.pathCells));
 const sharedJunctionSupport=new Set([...sourceBand].map(p=>Math.floor(p/sw/step)*w+Math.floor(p%sw/step)));
 const sharedJunctionChanges=[];
 const resolveSharedJunctions=(input,record=true)=>{
  const set=new Set(input),signature=require('./source-curve-flow.cjs').topologySignature;
  const solidBlock=(mask,p)=>p%w+1<w&&p+w+1<n&&[p,p+1,p+w,p+w+1].every(q=>mask.has(q));
  for(const p of [...set]){
   if(!solidBlock(set,p))continue;
   const block=[p,p+1,p+w,p+w+1],movable=block.filter(q=>!requiredSurfaceCells.has(q)&&!locked.has(q));
   if(!movable.length)continue;
   const topology=[componentCount(set,true),componentCount(set,false)];
   // Keep the existing single-cell contraction when it can satisfy both
   // topology and any required surface. Ordinary stroke junctions need the
   // same source-supported joint routing when single-cell removal fails.
   if(movable.some(q=>{const trial=new Set(set);trial.delete(q);return componentCount(trial,true)===topology[0]&&componentCount(trial,false)===topology[1];}))continue;
   const x=p%w,y=Math.floor(p/w),box=[Math.max(0,x-2),Math.max(0,y-2),Math.min(w-1,x+3),Math.min(h-1,y+3)],before=signature(set,w,h,box);
   const additions=[...new Set(block.flatMap(q=>adj(q,w,h,true)))].filter(q=>!set.has(q)&&sharedJunctionSupport.has(q)&&!locked.has(q)&&!surfaceLayout.fills.has(q));
   const options=[[]];for(let a=0;a<additions.length;a++){options.push([additions[a]]);for(let b=a+1;b<additions.length;b++)options.push([additions[a],additions[b]]);}
   let best=null;
   for(let bits=1;bits<(1<<movable.length);bits++){
    const removed=movable.filter((_,i)=>bits&(1<<i));
    for(const added of options){
     const cost=removed.length+added.length;if(best&&cost>=best.cost)continue;
     const trial=new Set(set);for(const q of removed)trial.delete(q);for(const q of added)trial.add(q);
     if(block.flatMap(q=>[q,q-1,q-w,q-w-1]).some(q=>q>=0&&solidBlock(trial,q)))continue;
     if(signature(trial,w,h,box)!==before)continue;
     best={trial,cost,removed,added};
    }
   }
   if(best){set.clear();for(const q of best.trial)set.add(q);if(record)sharedJunctionChanges.push({block,removed:best.removed,added:best.added,sourceSupported:true,requiredSurfacePreserved:true,localTopologyPreserved:true});}
  }
  return set;
 };
 cells=resolveSharedJunctions(cells);
 const topology=[componentCount(cells,true),componentCount(cells,false)],junctionContractions=[];
 let originalCurveCells=null;
 if(curveFlow){
  let baseline=new Set();for(const line of rawPaths)for(let i=1;i<line.length;i++)for(const[x,y]of rasterPath(line[i-1],line[i],false))if(x>=0&&y>=0&&x<w&&y<h&&!locked.has(y*w+x))baseline.add(y*w+x);
  baseline=separateTips(baseline,rawPaths);
  baseline=shareSurfaceBoundary(coalesceStrokeJunctions(new Set(thinMask(baseline,w)),rawPaths,w,h,new Set()).cells);
  baseline=resolveSharedJunctions(baseline,false);
  originalCurveCells=baseline;
  const originalTopology=[componentCount(baseline,true),componentCount(baseline,false)];
  if(JSON.stringify(originalTopology)!==JSON.stringify(topology))return retainSourceLayout('Curve layout changed final stroke connectivity or gaps',{before:originalTopology,after:topology});
  curveFlow.report.finalTopology={before:originalTopology,after:topology,unchanged:true};
 }
 for(const p of [...cells]){if(p%w+1>=w||p+w+1>=n)continue;const block=[p,p+1,p+w,p+w+1];if(!block.every(q=>cells.has(q)))continue;const candidates=block.filter(q=>!requiredSurfaceCells.has(q)).map(q=>{const x=(q%w+.5)*step,y=(Math.floor(q/w)+.5)*step;let distance=Infinity;for(let yy=Math.max(0,Math.floor(y-step));yy<Math.min(sh,y+step);yy++)for(let xx=Math.max(0,Math.floor(x-step));xx<Math.min(sw,x+step);xx++)if(narrow.has(yy*sw+xx))distance=Math.min(distance,(xx-x)**2+(yy-y)**2);return{q,distance};}).sort((a,b)=>b.distance-a.distance||a.q-b.q);for(const{q}of candidates){const trial=new Set(cells);trial.delete(q);if(componentCount(trial,true)===topology[0]&&componentCount(trial,false)===topology[1]){cells=trial;surfaceLayout.lines.delete(q);junctionContractions.push(q);break;}}}
 const inkSnaps=[],junctionCentres=[];let centreGuard=null;if(inkSnap){
  const inkArea=new Float32Array(n),openArea=new Float32Array(n);for(const p of mask)inkArea[nativeCell(p)]+=1/(step*step);
  for(let p=0;p<N;p++)if(fg[p]&&!mask.has(p)&&!ink.has(colors[p])&&colors[p]!==bg&&!protectedSource(p))openArea[nativeCell(p)]+=1/(step*step);
  // The region reference image decides which band cells are exterior. It is snapped only under bit 4:
  // left unsnapped, a silhouette dot drawn one cell inside the source line made the outer cell exterior,
  // and the guards below then kept the dot there (round 7: 15 silhouette cells judges placed outward).
  const sides=regionReference?.image??base;
  const isBackground=p=>sides.data.readUInt32BE(p*4)===bg,fixed=p=>locked.has(p)||writeLocked.has(p)||requiredSurfaceCells.has(p)||surfaceLayout.fills.has(p)||surfaceLayout.lines.has(p)||completeExterior&&replacementDomain.has(p);
  if(inkSnap&1){const snapped=snapPathToSourceInk(cells,w,h,{inkArea,openArea,isBackground,fixed});cells=snapped.cells;inkSnaps.push(...snapped.snaps);}
  centreGuard={isBackground,fixed:p=>locked.has(p)||writeLocked.has(p)||requiredSurfaceCells.has(p)||surfaceLayout.fills.has(p)||surfaceLayout.lines.has(p)};
 }
 // A proposal that fails only with its snapped dots is first retried without them, so a snap can cost at
 // most its own improvement, never the exterior ownership or the curve layout.
 const adjusted=()=>inkSnaps.length+junctionCentres.length+(inkSnap&4?1:0);
 // Centres are dropped first (snaps only), then snaps (centres only), then both: either may be the cause.
 // A curve rejection that recurs without the adjustments was not caused by them: keep this level's own
 // audited source layout (curveReferenceResult, computed with the same adjustments) instead.
 const withoutSnaps=(reason,curveRejection=null)=>{const level=inkSnap&4?inkSnap&3:inkSnap===3?(junctionCentres.length?1:2):inkSnap===1?2:0,retry=joint(...args,level);
  if(curveRejection&&retry.report.curveFlow?.selection==='source-layout-after-rejected-curve'){const kept=retainSourceLayout(reason+'; also rejected without ink adjustments',curveRejection,false);(kept.report.inkSnapRetries??=[]).push({level,reason:'curve rejected at every level; adjustments kept'});return kept;}
  (retry.report.inkSnapRejections??=[]).unshift({level:inkSnap,snaps:inkSnaps.length,junctionCentres:junctionCentres.length,reason});retry.report.inkSnapRejection=retry.report.inkSnapRejections[0];return retry;};
 // Native scope is the complete projected source band, not a partial
 // neighbourhood of newly allocated dots. This includes old residual ink.
 const exteriorContacts=new Set([...cells].filter(p=>!replacementDomain.has(p)&&adj(p,w,h,true).some(q=>cells.has(q)&&replacementDomain.has(q))));
 const oldMedialCells=new Set(cells),exteriorJoins=[];
 for(const p of replacementDomain)if(!writeLocked.has(p)){
  cells.delete(p);
  if(exteriorPlan.rim.has(p))cells.add(p);
 }
 // A real internal crease terminates at the rim. Replacing the rim must
 // transfer that contact, not cut the crease into a detached dot. Route only
 // through its observed source band and existing foreground, never a gap.
 const projectedBand=new Set([...sourceBand].map(nativeCell));
 for(const start of completeExterior?exteriorContacts:[]){
  if(adj(start,w,h,true).some(p=>exteriorPlan.rim.has(p)))continue;
  const queue=[start],parent=new Map([[start,null]]);let target=null;
  for(let i=0;i<queue.length&&target===null;i++){
   const next=adj(queue[i],w,h,true).sort((a,b)=>Number(oldMedialCells.has(b))-Number(oldMedialCells.has(a)));
   for(const p of next){
    if(parent.has(p)||writeLocked.has(p)||!replacementDomain.has(p)||!(regionReference?regionReference.image.data.readUInt32BE(p*4)!==bg:exteriorPlan.occupied[p])||!projectedBand.has(p)&&!exteriorPlan.rim.has(p))continue;
    const route=new Set([p]);for(let q=queue[i];q!==null;q=parent.get(q))route.add(q);
    const doubled=[p,p-1,p-w,p-w-1].some(q=>q>=0&&q%w+1<w&&q+w+1<n&&[q,q+1,q+w,q+w+1].every(v=>cells.has(v)||route.has(v)));
    if(doubled)continue;
    parent.set(p,queue[i]);if(exteriorPlan.rim.has(p)){target=p;break;}queue.push(p);
   }
  }
  // Proximity to the replacement domain alone is not an exterior contact:
  // nearby material seams and feature-locked ends must not be forced to it.
  if(target===null)continue;
  const joined=[];for(let p=target;p!==start;p=parent.get(p)){cells.add(p);joined.push(p);}exteriorJoins.push({start,target,cells:joined});
 }
 // Junction centres are filled on the final layout: the exterior replacement above deletes the medial
 // path in its domain and reconnects interior creases to the new rim by breadth-first routes, which
 // meet the rim corner to corner. Filling before it lost every rim junction (round 5: all 19).
 if(inkSnap&2&&centreGuard){const inkArea=new Float32Array(n);for(const p of mask)inkArea[nativeCell(p)]+=1/(step*step);
  const filled=fillJunctionCentres(cells,w,h,{inkArea,...centreGuard});cells=filled.cells;junctionCentres.push(...filled.centres);}
 const finalStrokeTopology=[componentCount(cells,true),componentCount(cells,false)];
 if(curveFlow){
  const before=curveReferenceResult.report.topology;
  if(JSON.stringify(before)!==JSON.stringify(finalStrokeTopology)&&adjusted())return withoutSnaps('curve layout changed joint connectivity',{before,after:finalStrokeTopology});
  if(JSON.stringify(before)!==JSON.stringify(finalStrokeTopology))return retainSourceLayout('Exterior and interior paths changed joint connectivity',{before,after:finalStrokeTopology});
  curveFlow.report.finalTopology={before,after:finalStrokeTopology,unchanged:true};
 }
 const band=new Set();for(const p of sourceBand)band.add(Math.floor(Math.floor(p/sw)/step)*w+Math.floor(p%sw/step));for(const p of cells)band.add(p);for(const p of replacementDomain)band.add(p);
 if(trace){const im=new PNG({width:w,height:h});base.data.copy(im.data);for(const p of cells)im.data.writeUInt32BE(0x00ff00ff,p*4);emit('planned-paths',im,{pathCells:[...cells],sourceBand:[...band],locked:[...locked],sourceBridges,filledBranchCount:filledBranches.length,surfaces:surfaceLayout.reports});}
 // Moving a curve also moves its two region sides. Original exterior samples
 // swept inside the new contour must not seed new enclosed background holes.
 // Genuine source-enclosed negative space retains its own background seeds.
 const curveSweep=new Set(),sourceExterior=new Uint8Array(N);
 if(curveFlow?.report.accepted){
  for(const p of new Set([...originalCurveCells,...cells]))if(originalCurveCells.has(p)!==cells.has(p)){curveSweep.add(p);for(const q of adj(p,w,h,true))curveSweep.add(q);}
  const q=[];const offer=p=>{if(!fg[p]&&!sourceExterior[p]){sourceExterior[p]=1;q.push(p);}};
  for(let x=0;x<sw;x++){offer(x);offer((sh-1)*sw+x);}for(let y=0;y<sh;y++){offer(y*sw);offer(y*sw+sw-1);}
  for(let i=0;i<q.length;i++)for(const p of adj(q[i],sw,sh))offer(p);
  curveFlow.report.sweptRegionCells=curveSweep.size;
 }
 // Protected features keep their own source RGB/role processing. They are
 // neither fill seeds nor transit regions for a neighbouring contour owner.
 // The color decision is already made. A vacated stroke cell may receive a
 // source-side fill, but that fill cannot cross a declared material contract.
 const mayFill=(seed,target)=>{
  if(!material)return true;
  // Once a source sample belongs to the narrow stroke's complete section,
  // its earlier palette/material guess cannot wall off the vacated band.
  // Actual observed fills are excluded from sourceBand above and remain
  // subject to their material family and native fill obligations.
  if(sourceBand.has(target))return true;
  const a=material.owners[seed],b=material.owners[target];
  return b<0 || a>=0&&material.materialGroups[a]===material.materialGroups[b];
 };
 const fillOwner=new Int32Array(N).fill(-1),fillQ=[];for(let p=0;p<N;p++)if(fg[p]&&!sourceBand.has(p)&&!protectedSource(p)){fillOwner[p]=p;fillQ.push(p);}for(let i=0;i<fillQ.length;i++)for(const r of adj(fillQ[i],sw,sh))if(fg[r]&&!protectedSource(r)&&fillOwner[r]<0&&mayFill(fillOwner[fillQ[i]],r)){fillOwner[r]=fillOwner[fillQ[i]];fillQ.push(r);}
 // Background-colored fringe is not an interior fill seed. The reference
 // and moved-curve allocators must agree here; otherwise the reference can
 // invent a cream pinhole that the curve allocator correctly refuses.
 const plainOwner=new Int32Array(N).fill(-1),plainQ=[];for(let p=0;p<N;p++)if(fg[p]&&!protectedSource(p)&&(!mask.has(p)&&!ink.has(colors[p])||sourceFill(p))&&colors[p]!==bg){plainOwner[p]=p;plainQ.push(p);}for(let i=0;i<plainQ.length;i++)for(const r of adj(plainQ[i],sw,sh))if(fg[r]&&!protectedSource(r)&&plainOwner[r]<0&&mayFill(plainOwner[plainQ[i]],r)){plainOwner[r]=plainOwner[plainQ[i]];plainQ.push(r);}
 // Write protection is not solid occupancy: a locked background cell remains
 // exterior space. It must not become a wall in foreground topology.
 // The jointly planned surface is foreground occupancy too. Partial edge
 // cells need not be write-locked, but exterior flood/fringe classification
 // must not erase their already allocated material side.
 const solidLocked=new Set([...locked,...surfaceLayout.fills.keys()].filter(p=>base.data.readUInt32BE(p*4)!==bg));
 const occupied=new Uint8Array(n),outside=new Uint8Array(n),oq=[],filledMaterialCells=[...(material?.fillCells?.keys()??[]),...surfaceLayout.fills.keys()];
 for(let p=0;p<n;p++){const x=p%w,y=Math.floor(p/w);let solid=0,bgs=0,broad=0,narrowArea=0,sourceClosedBackground=0,declared=0;for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++){const r=yy*sw+xx;if(fg[r]&&!sourceBand.has(r))solid++;if(mask.has(r)&&!sourceBand.has(r))broad++;if(sourceBand.has(r))narrowArea++;if(sourceFill(r))declared++;if(!fg[r]){bgs++;if(!sourceExterior[r])sourceClosedBackground++;}}if(broad>step*step*.5||(broad>0&&narrowArea===0)||declared>0&&narrowArea===0&&ink.has(base.data.readUInt32BE(p*4)))filledMaterialCells.push(p);occupied[p]=Number((solid>=step*step*.5&&!curveSweep.has(p))||solidLocked.has(p));if(!cells.has(p)&&!occupied[p]&&bgs>=step*step*.75&&(!curveSweep.has(p)||sourceClosedBackground>=step*step*.75)){outside[p]=1;oq.push(p);}}
 for(let i=0;i<oq.length;i++)for(const r of adj(oq[i],w,h))if(!outside[r]&&!cells.has(r)&&!occupied[r]){outside[r]=1;oq.push(r);}
 if(trace){const im=new PNG({width:w,height:h});for(let p=0;p<n;p++)im.data.writeUInt32BE(cells.has(p)?0x00ff00ff:outside[p]?0xffffffff:occupied[p]?0x4466aaff:0x222222ff,p*4);emit('region-sides',im,{legend:'green=path white=outside blue=material dark=unfilled band'});}
 // A closed outer stroke owns its exterior too. Antialias colors that had
 // been classified as material cannot leave specks outside the rebuilt rim.
 // Declared silhouette colors without a narrow-stroke role are solid
 // material boundaries (e.g. dark hair), not absent line ownership.
 const rolePalette=new Set(policy.sourceInkRoles.flatMap(r=>r.paletteColors??[r.color]));
 const solidExteriorColors=(policy.colors??[]).filter(c=>!rolePalette.has(c));
 const solidExteriorValues=new Set(solidExteriorColors.map(c=>parseInt(c.slice(1)+'ff',16)));
 const solidExteriorCells=[];for(let p=0;p<n;p++)if(solidExteriorValues.has(base.data.readUInt32BE(p*4)))solidExteriorCells.push(p);
 const lineExterior=exteriorOfStroke(w,h,new Set([...cells,...solidLocked,...filledMaterialCells,...solidExteriorCells]),p=>base.data.readUInt32BE(p*4)===bg),bandHalo=new Set(band);
 for(const p of band)for(const q of adj(p,w,h,true))bandHalo.add(q);
 // The planned rim is a one-dot raster of a source line that may be only partly
 // detected (a coloured or broken line). One missing rim cell would let the
 // cell flood above reach the whole figure, and every cell beside an interior
 // line would be repainted as background. A fringe cell must also hold source
 // background that is connected to the canvas edge at source resolution, where
 // the drawn silhouette is closed.
 const exteriorPixel=new Uint8Array(N);{const q=[];const offer=p=>{if(!fg[p]&&!exteriorPixel[p]){exteriorPixel[p]=1;q.push(p);}};
  for(let x=0;x<sw;x++){offer(x);offer((sh-1)*sw+x);}for(let y=0;y<sh;y++){offer(y*sw);offer(y*sw+sw-1);}
  for(let i=0;i<q.length;i++)for(const r of adj(q[i],sw,sh))offer(r);}
 const touchesSourceExterior=p=>{const x=p%w,y=Math.floor(p/w);for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++)if(exteriorPixel[yy*sw+xx])return true;return false;};
 const exteriorFringe=[],enclosedFringe=[];for(const p of lineExterior)if(bandHalo.has(p)&&!locked.has(p)){if(base.data.readUInt32BE(p*4)!==bg&&!touchesSourceExterior(p)){enclosedFringe.push(p);continue;}outside[p]=1;if(base.data.readUInt32BE(p*4)!==bg){band.add(p);exteriorFringe.push(p);}}
 for(const p of exteriorPlan.domain)outside[p]=Number(!exteriorPlan.occupied[p]);
 for(const p of exteriorPlan.boundary)if(!exteriorPlan.rim.has(p)&&lineExterior.has(p))outside[p]=1;
 if(regionReference)for(const p of band)outside[p]=Number(regionReference.image.data.readUInt32BE(p*4)===bg);
 if(trace){const im=new PNG({width:w,height:h});for(let p=0;p<n;p++)im.data.writeUInt32BE(cells.has(p)?0x00ff00ff:outside[p]?0xffffffff:occupied[p]?0x4466aaff:0x222222ff,p*4);emit('exterior-ownership',im,{exteriorFringe,enclosedFringe,filledMaterialCells,solidExteriorColors});}
 // A displaced curve's interior can only receive foreground material from
 // that same reconstructed region. Raw fringe pixels quantized to background
 // must not win the interior fill vote and make a new pinhole.
 let curveInteriorOwner=null;
 if(curveSweep.size){
  curveInteriorOwner=new Int32Array(N).fill(-1);const q=[];
  const inside=p=>{const cell=Math.floor(Math.floor(p/sw)/step)*w+Math.floor(p%sw/step);return !outside[cell]&&!cells.has(cell);};
  for(let p=0;p<N;p++)if(inside(p)&&fg[p]&&!protectedSource(p)&&(!mask.has(p)&&!ink.has(colors[p])||sourceFill(p))&&colors[p]!==bg){curveInteriorOwner[p]=p;q.push(p);}
  for(let i=0;i<q.length;i++)for(const p of adj(q[i],sw,sh))if(inside(p)&&!protectedSource(p)&&curveInteriorOwner[p]<0&&mayFill(curveInteriorOwner[q[i]],p)){curveInteriorOwner[p]=curveInteriorOwner[q[i]];q.push(p);}
 }
 const out=new PNG({width:w,height:h});base.data.copy(out.data);for(const[p,c]of material?.fixedCells??[])out.data.writeUInt32BE(c,p*4);const restored=[],unresolved=[];
 const broadFillCells=[];let massCells=null;
 // A solid ink feature thicker than this source's lines but under the broad-stroke depth (a two-cell
 // headband, the dark diamond between crossed laces, a heel wedge, a coat button, a sole cleat) is
 // still narrow band: it gets a one-dot path, or none, and its other cells were repainted with the fill
 // owner. A band cell off the path whose pixels are at least 0.9 source ink, and whose ink reaches a
 // medial depth of 1.5 times the median line half-width (p50), stays the ink the area placement gave
 // it. A cell of an ordinary-width line, however thick the source draws its lines, has no such depth
 // and keeps the thick-line rule: one dot on the heavier cell (one-dot contours).
 // Round 6: 40 of 41 judge-flagged lost-area cells were off-path cells of 0.88-1.0 source ink.
 const solidInkCore=new Set();{const inkArea=new Float32Array(n),deepest=new Float32Array(n);for(const p of mask){const c=nativeCell(p);inkArea[c]+=1/(step*step);if(depth[p]>deepest[c])deepest[c]=depth[p];}
  for(const p of band)if(!cells.has(p)&&!writeLocked.has(p)&&inkArea[p]>=.9&&deepest[p]>=1.5*p50&&ink.has(base.data.readUInt32BE(p*4)))solidInkCore.add(p);}
 const solidInkKept=[];
 for(const p of band){
  if(writeLocked.has(p)||cells.has(p))continue;
  const x=p%w,y=Math.floor(p/w);
  if(outside[p]){out.data.writeUInt32BE(bg,p*4);continue;}
  if(solidInkCore.has(p)&&ink.has(base.data.readUInt32BE(p*4))){out.data.writeUInt32BE(base.data.readUInt32BE(p*4),p*4);filledMaterialCells.push(p);solidInkKept.push(p);restored.push(p);continue;}
  if(surfaceLayout.fills.has(p)){out.data.writeUInt32BE(surfaceLayout.fills.get(p),p*4);restored.push(p);continue;}
  // Reuse the independently resolved region side when it is already fill.
  // Only a vacated ink cell needs a new source-side color allocation.
  const assignedFill=regionReference?.image.data.readUInt32BE(p*4);
  if(assignedFill!==undefined&&assignedFill!==bg&&!ink.has(assignedFill)){out.data.writeUInt32BE(assignedFill,p*4);restored.push(p);continue;}
  let broadArea=0;
  for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++){
   const r=yy*sw+xx;if(mask.has(r)&&!sourceBand.has(r))broadArea++;
  }
  if(exteriorPlan.domain.has(p)&&exteriorPlan.occupied[p]&&exteriorPlan.fill.has(p)){
   out.data.writeUInt32BE(base.data.readUInt32BE(p*4),p*4);filledMaterialCells.push(p);restored.push(p);continue;
  }
  const useBroad=broadArea>step*step*.5;if(useBroad)broadFillCells.push(p);
  const votes=new Map(),sourceOwners=useBroad?fillOwner:curveSweep.has(p)?curveInteriorOwner:plainOwner;
  for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++){
   const f=sourceOwners[yy*sw+xx];if(f>=0){const c=colors[f];votes.set(c,(votes.get(c)||0)+1);}
  }
  const winner=[...votes].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0]?.[0];
  // The outline's cross-section where it runs along a filled ink mass (hair painted in outline
  // black) has no fill owner: every source pixel belongs to the stroke band. Mostly-ink cells that
  // touch the filled mass are that mass, not a vacated stroke cell.
  if(winner===undefined){let inkArea=0;for(let yy=y*step;yy<(y+1)*step;yy++)for(let xx=x*step;xx<(x+1)*step;xx++)if(mask.has(yy*sw+xx))inkArea++;
   const filledSet=massCells??(massCells=new Set(filledMaterialCells));
   if(inkArea>=step*step*.75&&adj(p,w,h).some(q=>filledSet.has(q))&&ink.has(base.data.readUInt32BE(p*4))){out.data.writeUInt32BE(base.data.readUInt32BE(p*4),p*4);filledMaterialCells.push(p);filledSet.add(p);restored.push(p);continue;}
   unresolved.push(p);continue;}
  out.data.writeUInt32BE(winner,p*4);restored.push(p);
  // A vacated band cell whose fill vote is ink was won by an ink-coloured fill owner (a declared
  // `geometry: fill` area or a broad ink mass): it is that mass, not residual line ink.
  if(ink.has(winner))filledMaterialCells.push(p);
 }
 // A source stroke band cell left as material against canvas-connected
 // background is a gap in the drawn rim (a faint hair tip, a soft sleeve edge
 // whose line was only partly detected). It joins the path when that makes no
 // 2x2 stroke block. Beside a rim that would then double, it is the band's
 // exterior side and takes the background. A trimmed cell exposes the cell
 // behind it, so the pass repeats until no band cell touches the exterior.
 const rimGaps=[],rimTrims=[];for(let pass=0,changed=1;changed&&pass<16;pass++){changed=0;const outerBg=new Uint8Array(n),oq=[];const offer=p=>{if(!outerBg[p]&&!cells.has(p)&&out.data.readUInt32BE(p*4)===bg){outerBg[p]=1;oq.push(p);}};
  for(let x=0;x<w;x++){offer(x);offer((h-1)*w+x);}for(let y=0;y<h;y++){offer(y*w);offer(y*w+w-1);}
  for(let i=0;i<oq.length;i++)for(const r of adj(oq[i],w,h))offer(r);
  const block=p=>[p,p-1,p-w,p-w-1].some(q=>q>=0&&q%w+1<w&&q+w+1<n&&[q,q+1,q+w,q+w+1].every(v=>v===p||cells.has(v)));
  for(const p of band)if(!cells.has(p)&&!writeLocked.has(p)&&out.data.readUInt32BE(p*4)!==bg&&adj(p,w,h).some(q=>outerBg[q])){changed=1;if(!block(p)){cells.add(p);rimGaps.push(p);}else{out.data.writeUInt32BE(bg,p*4);outside[p]=1;rimTrims.push(p);}}}
 emit('fill-placement',out,{restored,unresolved,rimGaps,rimTrims});
 const expected=[];for(const p of cells){if(material?.fixedCells?.has(p))continue;const x=p%w,y=Math.floor(p/w),cx=(x+.5)*step,cy=(y+.5)*step;let best=Infinity,color;for(let yy=Math.max(0,Math.floor(cy-step*2));yy<Math.min(sh,cy+step*2);yy++)for(let xx=Math.max(0,Math.floor(cx-step*2));xx<Math.min(sw,cx+step*2);xx++){const r=yy*sw+xx;if(!sourceBand.has(r)&&!solidMass[r])continue;const dist=(xx-cx)**2+(yy-cy)**2;if(dist<best){best=dist;color=strokePigment[r];}}if(surfaceLayout.lines.has(p))color=parseInt(surfaceLayout.lines.get(p).slice(1)+'ff',16);if(exteriorPlan.rim.has(p))color=exteriorPlan.rim.get(p);if(color===undefined){unresolved.push(p);continue;}out.data.writeUInt32BE(color,p*4);expected.push([p,color]);}
 emit('rendered',out,{curveFlow:curveFlow?.report??null});
 if(curveFlow){
  const baseline=curveFlow.report.accepted?curveReference:out;
  curveFlow.report.background=policy.background;
  curveFlow.report.referenceRegionTopology=flowTools.regionTopologyFingerprint(baseline,bg);
  curveFlow.report.regionTopologyChecked=true;
  if(JSON.stringify(curveFlow.report.referenceRegionTopology)!==JSON.stringify(flowTools.regionTopologyFingerprint(out,bg)))return retainSourceLayout('Curve layout changed filled-region connectivity or an existing closed gap',{before:curveFlow.report.referenceRegionTopology,after:flowTools.regionTopologyFingerprint(out,bg)});
 }
 // A moved curve can vacate a stroke cell that has no fill owner at all (a hair tip where two
 // outlines converge: every source pixel of the cell is stroke band). The cell keeps its old ink
 // beside the moved path and the saved audit fails on a 2x2 block. That is a rejected proposal,
 // not a failed conversion: keep the audited source layout.
 if(curveFlow?.report.accepted&&unresolved.length&&adjusted())return withoutSnaps('curve layout vacated unowned cells',{unresolved:unresolved.map(p=>[p%w,Math.floor(p/w)])});
 if(curveFlow?.report.accepted&&unresolved.length)return retainSourceLayout('Curve layout vacated stroke cells that have no fill owner',{unresolved:unresolved.map(p=>[p%w,Math.floor(p/w)])});
 let residual=0,blocks=0;for(const p of band)if(!locked.has(p)&&!cells.has(p)&&ink.has(out.data.readUInt32BE(p*4)))residual++;for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){const p=y*w+x,a=[p,p+1,p+w,p+w+1];if(a.every(v=>cells.has(v)))blocks++;}
 const sourceExteriorEvidence={version:1,method:'source-coverage-mixed-material',occupancy:exteriorPlan.occupancy.filter(([p])=>!material?.fixedCells?.has(p)),rimColors:[...exteriorPlan.rim].filter(([p])=>!writeLocked.has(p)),scope:'Source-derived mixed-material exterior, independent of the rendered path and fill claims; thinned corner cells excluded from occupancy, not width/closure checks.'};
 const report={version:1,method:'joint-source-band',broadDepth,standaloneLines,sourceShadeTones:sourceShadeTones(source,mask,depth,broadDepth,step),solidMassPixels:solidMass.reduce((t,v)=>t+v,0),broadStrokeAreas,sourceExteriorRequired:true,sourceExterior:sourceExteriorEvidence,surfaceLayout:surfaceLayout.reports,sourceInkEvidence,solidExteriorColors,exteriorClosureRequired:true,background:policy.background,exteriorFringe,curveFlowRequired:Boolean(policy.curveFlow),curveFlow:curveFlow?.report??null,colors:policy.sourceStrokeColors,sourceBridges,sourceBandPixels:sourceBand.size,sourceBand:[...band],pathCells:[...cells],expectedColors:expected,expectedFillColors:[...band].filter(p=>!cells.has(p)&&!writeLocked.has(p)).map(p=>[p,out.data.readUInt32BE(p*4)]),protectedColors:[...writeLocked].map(p=>[p,material?.fixedCells?.get(p)??base.data.readUInt32BE(p*4)]),filledMaterialCells,sharedJunctionChanges,tipSeparationDecisions:tipDecisions.map(d=>({path:d.path,end:d.end?'last':'first',cell:[d.cell%w,Math.floor(d.cell/w)],sourceGap:d.sourceGap,inkFreeGap:d.inkFreeGap})),sourcePathCount:paths.length,restored:restored.length,unresolved,residual,blocks,filledBranches,broadFillCells,junctionContractions,inkSnaps,junctionCentres,solidInkKept,topology:finalStrokeTopology,sourceWidthLimit:step*2,scope:'Declared whole source stroke bands; broad source fill and locked features retain distinct ownership. Visual source completeness remains a separate review.'};
 report.exteriorReplacement={selection:completeExterior?'complete-source-ownership':'reference-source-layout',sourceMedialSamples:exteriorMedial.size,ownedCells:replacementDomain.size,regionSidesResolvedBeforeInk:Boolean(regionReference),contactJoins:exteriorJoins};
 if(material?.preservedOutline){
  const previous=material.preservedOutline,fixed=material.fixedCells;
  for(const key of ['expectedColors','expectedFillColors','protectedColors'])report[key]=[...report[key].filter(([p])=>!fixed.has(p)),...previous[key].filter(([p])=>fixed.has(p))];
  for(const key of ['pathCells','sourceBand','filledMaterialCells'])report[key]=[...report[key].filter(p=>!fixed.has(p)),...previous[key].filter(p=>fixed.has(p))];
  report.immutableColors=[...fixed];
  report.preservation={baseline:material.plan.preserveOutside.baseline,baselineRun:material.plan.preserveOutside.baselineRun,sourceRegions:material.plan.preserveOutside.sourceRegions,scope:'Write invariants only. Preserved stroke claims retain their original whole-PNG width checks.'};
 }
 // Ownership transfer is an atomic proposal. A width/material regression
 // must never be exported merely because its geometric plan is consistent.
 // Keep the rejection visible and retain a separately audited reference;
 // visual acceptance is still required for either selected image.
 if(completeExterior){
  const proposed=auditRenderedStrokeBands(out,report);
  const reference=regionReference;
  const fingerprint=require('./source-curve-flow.cjs').regionTopologyFingerprint;
  const referenceRegions=fingerprint(reference.image,bg),proposedRegions=fingerprint(out,bg);
  const regionsPreserved=JSON.stringify(referenceRegions)===JSON.stringify(proposedRegions);
  report.exteriorReplacement.regionTopology={reference:referenceRegions,proposed:proposedRegions,unchanged:regionsPreserved};
  // Snapped dots are part of this proposal. If it fails, the same proposal without them is tried before
  // the audited reference, so a snap can cost at most its own improvement, never the exterior ownership.
  if((proposed.status!=='PASS'||!regionsPreserved)&&inkSnap&&adjusted()){
   return withoutSnaps('exterior proposal '+(proposed.status!=='PASS'?'audit '+proposed.status+' exposed '+proposed.exposedMaterialPixels:'region topology changed'));
  }
  if(proposed.status!=='PASS'||!regionsPreserved){
   emit('rejected-exterior-proposal',out,{audit:proposed,regionsPreserved});
   requireRenderedStrokeAudit(auditRenderedStrokeBands(reference.image,reference.report));
   reference.report.exteriorReplacement={...reference.report.exteriorReplacement,selection:'retained-audited-reference',rejectedProposal:proposed,regionTopology:report.exteriorReplacement.regionTopology};
   return reference;
  }
 }
 return {image:out,report};
}
function assertOwnedStrokePolicy(policy,palette){
 const colors=new Set(palette.map(p=>p.hex)),roles=policy?.sourceInkRoles;
 if(policy?.layout!=='joint-source-band'||policy.width!==1||!Array.isArray(roles)||!roles.length)throw Error('Joint source-band ownership and one-dot width must be declared');
 for(const role of roles)if(role.family!==undefined&&(typeof role.family!=='string'||!role.family.trim()))throw Error('Source ink family must be a nonempty observed name');
 const claimed=new Set();for(const r of roles){if(r.sourceRect&&(!Array.isArray(r.sourceRect)||r.sourceRect.length!==4||!r.sourceRect.every(Number.isInteger)||r.sourceRect[0]<0||r.sourceRect[1]<0||r.sourceRect[2]<=0||r.sourceRect[3]<=0))throw Error('Invalid source role observation rectangle');if(!r.name||!r.observation||!['stroke','mixed'].includes(r.kind)||!colors.has(r.color))throw Error('Source ink role needs name, observation, kind and palette color');for(const c of r.paletteColors??[r.color]){if(!colors.has(c)||claimed.has(c))throw Error('Source pigment must have one explicit owner');claimed.add(c);}}
 if(!Array.isArray(policy.sourceStrokeColors)||JSON.stringify([...new Set(roles.map(r=>r.color))].sort())!==JSON.stringify([...policy.sourceStrokeColors].sort()))throw Error('Required saved-stroke audit colors must match declared source roles');
}
function auditRenderedStrokeBands(image,report){
 if(report?.method!=='joint-source-band'||report.version!==1||!Array.isArray(report.expectedColors)||!report.expectedColors.length||!Array.isArray(report.expectedFillColors)||!Array.isArray(report.protectedColors)||!Array.isArray(report.filledMaterialCells))return{status:'UNVERIFIED',renderedStrokeChecked:false,missingPathPixels:null,residualBandInk:null,solidRenderedStrokeBlocks:null};
 if(report.curveFlowRequired&&(!report.curveFlow?.executed||report.curveFlow?.finalTopology?.unchanged!==true))return {status:'UNVERIFIED',renderedStrokeChecked:false,reason:'Required curve layout/topology audit did not run',missingPathPixels:null,residualBandInk:null,solidRenderedStrokeBlocks:null};
 if(report.curveFlowRequired){
  const flow=report.curveFlow;
  if(!flow.regionTopologyChecked||!flow.referenceRegionTopology)return {status:'UNVERIFIED',renderedStrokeChecked:false,reason:'Filled-region topology audit missing'};
  if(JSON.stringify(require('./source-curve-flow.cjs').regionTopologyFingerprint(image,flow.background))!==JSON.stringify(flow.referenceRegionTopology))return {status:'FAIL',renderedStrokeChecked:true,reason:'Saved filled-region connectivity or closed negative space changed'};
 }
 const w=image.width,h=image.height,paths=new Set(report.pathCells),protectedCells=new Set(report.protectedColors.map(([p])=>p)),fill=new Set(report.filledMaterialCells),ink=new Set(report.colors.map(c=>parseInt(c.slice(1)+'ff',16))),scope=new Set(report.sourceBand),value=p=>image.data.readUInt32BE(p*4);
 for(const p of [...scope])for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const x=p%w+dx,y=Math.floor(p/w)+dy;if(x>=0&&x<w&&y>=0&&y<h)scope.add(y*w+x);}
 const changedImmutable=(report.immutableColors??[]).filter(([p,c])=>value(p)!==c);
 const exterior=report.sourceExterior;
 if(report.sourceExteriorRequired&&(exterior?.version!==1||exterior.method!=='source-coverage-mixed-material'||!Array.isArray(exterior.occupancy)||!Array.isArray(exterior.rimColors)))return {status:'UNVERIFIED',renderedStrokeChecked:false,reason:'Independent source exterior obligations did not run'};
 const background=report.background?parseInt(report.background.slice(1)+'ff',16):null;
 const changedSourceExterior=exterior?[...exterior.occupancy.filter(([p,filled])=>Number(value(p)!==background)!==filled).map(([p])=>p),...exterior.rimColors.filter(([p,c])=>value(p)!==c).map(([p])=>p)]:[];
 const missing=report.expectedColors.filter(([p,c])=>value(p)!==c),changedFills=report.expectedFillColors.filter(([p,c])=>value(p)!==c),changedProtected=report.protectedColors.filter(([p,c])=>value(p)!==c);
 let exposedMaterial=[],outsideDeclaredBand=0;if(report.exteriorClosureRequired){
  if(!report.sourceInkEvidence?.executed||!report.background)return {status:'UNVERIFIED',renderedStrokeChecked:false,reason:'Source continuity/exterior assignment did not execute'};
  const actualStroke=new Set([...paths].filter(p=>ink.has(value(p))));for(const p of [...protectedCells,...fill])actualStroke.add(p);
  const solidColors=new Set((report.solidExteriorColors??[]).map(c=>parseInt(c.slice(1)+'ff',16)));for(let p=0;p<w*h;p++)if(solidColors.has(value(p)))actualStroke.add(p);
  const background=parseInt(report.background.slice(1)+'ff',16),declaredBand=new Set(report.sourceBand);
  // Exterior is the background-coloured space connected to the canvas edge. A
  // material cell is exposed when it touches that space with no stroke between.
  // Flooding through unoutlined material instead marked every band cell beside
  // an interior line as exposed, which only repainting the figure as
  // background could satisfy.
  const outerBackground=exteriorOfStroke(w,h,new Set([...actualStroke,...[...Array(w*h).keys()].filter(p=>value(p)!==background)]),p=>value(p)===background);
  const reached=[...Array(w*h).keys()].filter(p=>!actualStroke.has(p)&&value(p)!==background&&[p%w?p-1:-1,p%w+1<w?p+1:-1,p>=w?p-w:-1,p+w<w*h?p+w:-1].some(q=>q>=0&&outerBackground.has(q)));
  // Closure is mandatory for the source stroke bands, not for unrelated
  // unoutlined material. Keep that unassessed extent visible in the report.
  exposedMaterial=reached.filter(p=>declaredBand.has(p));outsideDeclaredBand=reached.length-exposedMaterial.length;
 }
 const residual=[...scope].filter(p=>!paths.has(p)&&!fill.has(p)&&!protectedCells.has(p)&&ink.has(value(p))),stroke=p=>!fill.has(p)&&!protectedCells.has(p)&&ink.has(value(p));
 const blocks=[];for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){const p=y*w+x,a=[p,p+1,p+w,p+w+1];if(a.some(q=>paths.has(q))&&a.every(stroke))blocks.push([x,y]);}
 const failures=changedSourceExterior.length+changedImmutable.length+missing.length+changedFills.length+changedProtected.length+residual.length+blocks.length+exposedMaterial.length+(report.unresolved?.length??1);
 return{status:failures?'FAIL':'PASS',sourceExteriorChecked:Boolean(exterior),changedSourceExteriorPixels:new Set(changedSourceExterior).size,changedImmutablePixels:changedImmutable.length,renderedStrokeChecked:true,exteriorClosureChecked:report.exteriorClosureRequired===true,exposedMaterialPixels:exposedMaterial.length,outsideDeclaredBandPixels:outsideDeclaredBand,missingPathPixels:missing.length,residualBandInk:residual.length,solidRenderedStrokeBlocks:blocks.length,changedFillPixels:changedFills.length,changedProtectedPixels:changedProtected.length,checkedSourcePaths:report.sourcePathCount,checkedBandCells:scope.size,sourceSupportedFillCells:fill.size,locations:{sourceExterior:[...new Set(changedSourceExterior)].map(p=>[p%w,Math.floor(p/w)]),missing:missing.map(([p])=>[p%w,Math.floor(p/w)]),residual:residual.map(p=>[p%w,Math.floor(p/w)]),exposedMaterial:exposedMaterial.map(p=>[p%w,Math.floor(p/w)]),blocks},scope:report.scope};
}
function requireRenderedStrokeAudit(audit){if(audit?.renderedStrokeChecked!==true||audit.status!=='PASS')throw Error('Required actual saved-stroke audit did not pass: '+JSON.stringify(audit));}
module.exports={sourceShadeTones,snapPathToSourceInk,fillJunctionCentres,joint,assertOwnedStrokePolicy,auditRenderedStrokeBands,requireRenderedStrokeAudit};
