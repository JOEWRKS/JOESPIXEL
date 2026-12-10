'use strict';
// Observer-declared overlay objects: a thin worn object (spectacles) that lies over the figure.
// At 8 px cells a spectacle rim (ink, 2-3 px gold, ink) is one cell wide in total. Traced as part of
// the figure, its dark edges become ink lines tangled with the lids and brows, and the gold has no
// cell of its own. Colour alone cannot find the rim either: anti-aliased gold sits between skin shade
// and unrelated browns. So the observer gives the object's centreline, as lineLayouts paths do, and
// the object is separated from the figure:
//  1. band: source pixels within half the declared width of the centreline. The figure is laid out from
//     a copy of the source whose band pixels take the nearest non-band, non-ink pixel's colour: the
//     face under the spectacles. Lines crossing under the rim stop at it, as the rim hides them.
//  2. line: the centreline is sampled densely, mapped to grid cells and thinned to one 8-connected
//     cell line, drawn in the declared colour over the figure.
// Eye and required-form cells keep their owner (reported as interruptions); cells touching
// background keep the figure's exterior contour.
//   outlinePolicy.overlayObjects: [{material, color, width, paths:[{points:[[x,y],...], closed}], observation}]
function materialColors(plan){const m=new Map();for(const r of plan.regions){if(!m.has(r.material))m.set(r.material,new Set());for(const c of r.colors??[])m.get(r.material).add(c);}return m;}
function assertOverlayObjects(policy,materialPlan,palette,source){
 const list=policy?.overlayObjects;if(list===undefined)return [];
 if(!Array.isArray(list)||!list.length)throw Error('overlayObjects must be a non-empty list');
 if(policy.layout!=='joint-source-band')throw Error('overlayObjects runs inside the joint-source-band outline layout');
 if(!materialPlan?.regions?.length)throw Error('overlayObjects needs material regions to know the object colours');
 const colors=materialColors(materialPlan),hexes=new Set(palette.map(p=>p.hex)),ink=new Set(policy.colors??[]);
 for(const e of list){
  if(!e||typeof e!=='object'||Object.keys(e).some(k=>!['material','color','width','paths','observation'].includes(k)))throw Error('overlayObjects entry is {material, color, width, paths, observation}');
  if(!colors.has(e.material))throw Error('overlayObjects material is not a material region: '+e.material);
  if(!hexes.has(e.color)||!colors.get(e.material).has(e.color)||ink.has(e.color))throw Error('overlayObjects colour must be one of the material colours and not an outline ink: '+e.material+' '+e.color);
  if(typeof e.width!=='number'||!(e.width>0))throw Error('overlayObjects width is the observed source width of the object, ink edges included: '+e.material);
  if(!Array.isArray(e.paths)||!e.paths.length)throw Error('overlayObjects needs centreline paths: '+e.material);
  for(const p of e.paths){
   if(!p||typeof p!=='object'||Object.keys(p).some(k=>!['points','closed'].includes(k))||typeof p.closed!=='boolean')throw Error('overlayObjects path is {points, closed}');
   if(!Array.isArray(p.points)||p.points.length<(p.closed?3:2)||p.points.some(q=>!Array.isArray(q)||q.length!==2||q.some(v=>typeof v!=='number'||!Number.isFinite(v))))throw Error('overlayObjects path points are [x,y] source coordinates');
   if(source&&p.points.some(([x,y])=>x<0||y<0||x>=source.width||y>=source.height))throw Error('overlayObjects path leaves the source: '+e.material);
  }
  if(typeof e.observation!=='string'||!e.observation.trim())throw Error('overlayObjects needs a source observation: '+e.material);
 }
 return list;
}
// Zhang-Suen thinning of a point set on a w x h lattice; returns the kept points.
function thin(points,w,h){
 const on=new Uint8Array(w*h);for(const p of points)on[p]=1;const at=(x,y)=>x>=0&&y>=0&&x<w&&y<h?on[y*w+x]:0;
 for(let changed=true;changed;){changed=false;
  for(const pass of [0,1]){const kill=[];
   for(let p=0;p<w*h;p++){if(!on[p])continue;const x=p%w,y=(p-x)/w;
    const n=[at(x,y-1),at(x+1,y-1),at(x+1,y),at(x+1,y+1),at(x,y+1),at(x-1,y+1),at(x-1,y),at(x-1,y-1)];
    const b=n.reduce((a,v)=>a+v,0);if(b<2||b>6)continue;let a=0;for(let i=0;i<8;i++)if(!n[i]&&n[(i+1)%8])a++;if(a!==1)continue;
    if(pass===0?(n[0]&&n[2]&&n[4])||(n[2]&&n[4]&&n[6]):(n[0]&&n[2]&&n[6])||(n[0]&&n[4]&&n[6]))continue;kill.push(p);}
   for(const p of kill)on[p]=0;if(kill.length)changed=true;}}
 const out=[];for(let p=0;p<w*h;p++)if(on[p])out.push(p);return out;
}
const segments=p=>{const s=[];for(let i=0;i+1<p.points.length;i++)s.push([p.points[i],p.points[i+1]]);if(p.closed)s.push([p.points.at(-1),p.points[0]]);return s;};
function segDist(x,y,[[ax,ay],[bx,by]]){const dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l)):0;return Math.hypot(x-ax-t*dx,y-ay-t*dy);}
// Source-side separation and grid line. Decided from the declaration and the source size only.
function planOverlayObjects(source,palette,policy,materialPlan,width,height){
 const list=assertOverlayObjects(policy,materialPlan,palette,source);if(!list.length)return null;
 const sw=source.width,sh=source.height,sx=sw/width,sy=sh/height,band=new Set(),objects=[];
 for(const e of list){
  const segs=e.paths.flatMap(segments),half=e.width/2;
  for(const g of segs){const x0=Math.max(0,Math.floor(Math.min(g[0][0],g[1][0])-half)),x1=Math.min(sw-1,Math.ceil(Math.max(g[0][0],g[1][0])+half)),y0=Math.max(0,Math.floor(Math.min(g[0][1],g[1][1])-half)),y1=Math.min(sh-1,Math.ceil(Math.max(g[0][1],g[1][1])+half));
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(segDist(x+.5,y+.5,g)<=half)band.add(y*sw+x);}
  // One cell line per path: dense samples to cells, then thinning inside the path's cell box.
  const cells=new Set();
  for(const p of e.paths){const raw=new Set();
   for(const [[ax,ay],[bx,by]] of segments(p)){const n=Math.max(1,Math.ceil(Math.hypot(bx-ax,by-ay)/(Math.min(sx,sy)/4)));for(let i=0;i<=n;i++){const x=ax+(bx-ax)*i/n,y=ay+(by-ay)*i/n;raw.add(Math.min(height-1,Math.floor(y/sy))*width+Math.min(width-1,Math.floor(x/sx)));}}
   const xs=[...raw].map(c=>c%width),ys=[...raw].map(c=>c/width|0),cx0=Math.min(...xs)-1,cy0=Math.min(...ys)-1,cw=Math.max(...xs)-cx0+2,ch=Math.max(...ys)-cy0+2;
   const kept=thin([...raw].map(c=>((c/width|0)-cy0)*cw+(c%width-cx0)),cw,ch);
   // Thinning may shorten an open line's ends; keep the end cells so the declared extent stays.
   const ends=p.closed?[]:[p.points[0],p.points.at(-1)].map(([x,y])=>Math.floor(y/sy)*width+Math.floor(x/sx));
   for(const q of kept)cells.add((cy0+(q/cw|0))*width+cx0+q%cw);for(const c of ends)cells.add(c);
  }
  objects.push({material:e.material,color:e.color,paths:e.paths.length,cells:[...cells].sort((a,b)=>a-b)});
 }
 return {version:1,rule:'source-overlay-objects',band,objects};
}
// Draw the planned lines over the built figure. Owned cells (features, exterior contour) are skipped.
function drawOverlayObjects(image,plan,ownedCells){
 const rgba=c=>parseInt(c.slice(1)+'ff',16),drawn=[],objects=[];
 for(const o of plan.objects){let kept=0,skipped=0;for(const p of o.cells){if(ownedCells?.has(p)){skipped++;continue;}image.data.writeUInt32BE(rgba(o.color),p*4);kept++;drawn.push([p,rgba(o.color)]);}
  objects.push({material:o.material,paths:o.paths,cells:kept,interrupted:skipped});}
 return {version:1,rule:plan.rule,protectedBandPixels:plan.band.size,objects,cells:drawn};
}
// The figure underneath: band pixels take the colour of the nearest non-band pixel that is not outline
// ink (multi-source breadth-first fill), so the layout neither traces the object nor its ink edges.
function underneathSource(PNG,source,band,palette,policy){
 const w=source.width,h=source.height,out=new PNG({width:w,height:h});source.data.copy(out.data);
 const ink=(policy.colors??[]).map(c=>[1,3,5].map(o=>parseInt(c.slice(o,o+2),16))),rgb=palette.map(p=>p.rgb??[1,3,5].map(o=>parseInt(p.hex.slice(o,o+2),16)));
 const inkIdx=new Set(ink.map(c=>rgb.findIndex(r=>r.every((v,i)=>v===c[i]))));
 const isInk=q=>{const r=source.data[q*4],g=source.data[q*4+1],b=source.data[q*4+2];let m=Infinity,k=-1;rgb.forEach((c,i)=>{const d=(r-c[0])**2+(g-c[1])**2+(b-c[2])**2;if(d<m){m=d;k=i;}});return inkIdx.has(k);};
 const from=new Int32Array(w*h).fill(-1),queue=[];
 for(const q of band){const x=q%w,y=(q-x)/w;for(const [u,v] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){if(u<0||v<0||u>=w||v>=h)continue;const t=v*w+u;if(band.has(t)||from[t]>=0||isInk(t))continue;from[t]=t;queue.push(t);}}
 for(let i=0;i<queue.length;i++){const q=queue[i],x=q%w,y=(q-x)/w;for(const [u,v] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){if(u<0||v<0||u>=w||v>=h)continue;const t=v*w+u;if(!band.has(t)||from[t]>=0)continue;from[t]=from[q];queue.push(t);}}
 for(const q of band)if(from[q]>=0)out.data.writeUInt32BE(source.data.readUInt32BE(from[q]*4),q*4);
 return out;
}
module.exports={assertOverlayObjects,planOverlayObjects,drawOverlayObjects,underneathSource,thin};
