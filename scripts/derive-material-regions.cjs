#!/usr/bin/env node
'use strict';
// Material regions from an observed material table. The agent observes WHICH palette colours
// form each material; this tool only decides WHERE: flat source pixels seed their material, and
// transition pixels (antialias between a fill and its outline) take the material of the nearest
// flat area instead of whichever palette colour happens to be closest in RGB. A connected flat
// area is assigned as a whole by the majority of its unshared colours. Output is the
// materialPlan.regions list (row runs in source space) plus a map PNG to compare with the source.
// It is a spatial helper, not semantic recognition: wrong tables give wrong regions.
// The output {regions, inventory} goes into materialPlan; every region is listed under its
// material so the inventory check stays executable.
// A material declared "line": true (the outline ink) continues along thin source lines before
// the plain flood: an unlabelled pixel whose nearest palette colour is that material's own
// (unshared) colour and which is darker by 24+ than both sides at 2-4 px in some direction (a
// line core, not the one-sided antialias edge of a thick stroke) joins its line neighbour. A
// 3-4 px pocket seam has no flat core, so without this the jacket flood takes it and the seam
// is gone before any line stage sees it. Other materials never get this priority: a dark
// cloth shadow next to the ink would otherwise eat the outline.
// Two observation gaps are surfaced instead of silently painted:
// - a flat area whose colours are all shared takes its surroundings; if the surrounding material
//   does not list that colour (a grey button centre inside its ink ring, where the grey is shared
//   by steel and cloth) the table is missing the area's own material. Areas of minArea px or more
//   stop with their position.
// - a flat area farther than farColor (RGB distance) from every palette colour is reported in
//   offPaletteFlatAreas (a brass button with no brass in the palette). Gradient mid-tones can also
//   appear there, so the observer reads the list; it does not stop.
//
// node scripts/derive-material-regions.cjs --source S.png --palette P.json --materials M.json
//   --out regions.json --map map.png [--flat 12]
// M.json: [{"material":"skin","colors":["#FECAA5","#A37158"],"baseColor":"#FECAA5","observation":"..."}]
// A line material may list observed lineMarks: thin source lines (a nose tick, a brow, a crease)
// whose core is never flat at this resolution, so flat seeding alone hands every pixel of them to
// the surrounding fill. Inside each declared sourceRegion, pixels nearer the observed line
// samples than the context samples seed the line material. The observer declares the marks;
// the tool never searches for them.
//   "lineMarks":[{"name":"nose","sourceRegion":[x,y,w,h],"samples":[[r,g,b]],"contextSamples":[[r,g,b]],"observation":"..."}]
const fs=require('node:fs');
const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,process.cwd()]}));
const {parsePalette}=require('./build-palette-native.cjs');
const {sourceStrokeClassifier}=require('./raster-observed-details.cjs');

function derive(source,palette,materials,{flat=12,minArea=32,farColor=16,ring=8,lineWidth=8}={}){
 // A colour may serve several materials (a white top and an eye white, a shirt shadow and
 // steel). Shared colours never seed: their pixels take the material of the surrounding
 // unshared seeds, so ownership follows position, not RGB.
 const hex=new Map(palette.map((p,i)=>[p.hex,i])),owners=palette.map(()=>[]);
 if(new Set(materials.map(m=>m.material)).size!==materials.length)throw Error('Duplicate material name');
 materials.forEach((m,mi)=>{if(!m.material||!Array.isArray(m.colors)||!m.colors.length||!m.colors.includes(m.baseColor))throw Error('Material needs name, colours and a base colour from them: '+JSON.stringify(m.material));
  for(const c of m.colors){const i=hex.get(c);if(i===undefined)throw Error('Material colour not in palette: '+c);owners[i].push(mi);}});
 const unowned=palette.filter((p,i)=>!owners[i].length).map(p=>p.hex);if(unowned.length)throw Error('Palette colours without a material: '+unowned.join(','));
 const owner=owners.map(o=>o.length===1?o[0]:-1);
 // A material whose colours are all shared (eye whites in the same white as armour highlights)
 // can only be seeded by position: its declared lineMarks.
 const unseeded=materials.filter((m,mi)=>m.lineMarks===undefined&&!m.colors.some(c=>owner[hex.get(c)]===mi)).map(m=>m.material);
 if(unseeded.length)throw Error('Material has no unshared colour or lineMarks to seed from: '+unseeded.join(','));
 const w=source.width,h=source.height,d=source.data,rgb=palette.map(p=>p.rgb),label=new Int16Array(w*h).fill(-1);
 const diff=(i,j)=>Math.abs(d[i]-d[j])+Math.abs(d[i+1]-d[j+1])+Math.abs(d[i+2]-d[j+2]);
 const nearest=i=>{let best=0,bd=Infinity;for(let k=0;k<rgb.length;k++){const c=rgb[k],e=(d[i]-c[0])**2+(d[i+1]-c[1])**2+(d[i+2]-c[2])**2;if(e<bd){bd=e;best=k;}}return best;};
 const isFlat=new Uint8Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;let ok=true;for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;if(diff(i,(b*w+a)*4)>flat){ok=false;break;}}isFlat[y*w+x]=ok?1:0;}
 // Each connected flat area votes once: neighbouring materials with nearly equal colours (a
 // leather pouch and a hair tone) cannot leave speckles of the wrong material inside it.
 const nearestRGB=c=>{let best=0,bd=Infinity;for(let k=0;k<rgb.length;k++){const e=(c[0]-rgb[k][0])**2+(c[1]-rgb[k][1])**2+(c[2]-rgb[k][2])**2;if(e<bd){bd=e;best=k;}}return best;};
 const box=area=>{let x0=w,y0=h,x1=0,y1=0;for(const p of area){const x=p%w,y=Math.floor(p/w);x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}return [x0,y0,x1,y1];};
 const offPalette=[],sharedOnly=[];
 const seen=new Uint8Array(w*h),queue=[];let areas=0;
 // A flat area never crosses between line-material tones and fill tones. A dark fill strip
 // (a shadowed cloak panel between two outlines) meets its outline through a smooth antialias
 // ramp whose single steps stay under the flat threshold, so the plain step test chains the strip
 // into the outline network, and the network's ink majority then paints the whole strip as ink.
 // The outline's own colour drifts along the figure, though (purple-black at the hood, brown-black
 // at a staff foot, nearer a shoe shadow than the declared ink). A fill-tone area that the flat
 // test chains to a line area and that is itself line-thin (half-width <= lineWidth/2) is that
 // line and joins it; a wider one stays a fill. Joined areas are reported (thinAreasJoinedToLine)
 const lineTone=palette.map((p,k)=>owners[k].length>0&&owners[k].every(i=>materials[i].line===true));
 const toneCache=new Int16Array(w*h).fill(-1),toneAt=p=>{if(toneCache[p]<0)toneCache[p]=nearest(p*4);return toneCache[p];};
 const areaOf=new Int32Array(w*h).fill(-1),flatAreas=[];
 for(let s=0;s<w*h;s++){if(!isFlat[s]||seen[s])continue;const area=[s],touch=new Map(),cls=lineTone[toneAt(s)];seen[s]=1;
  for(let q=0;q<area.length;q++){const p=area[q],x=p%w,y=Math.floor(p/w);areaOf[p]=flatAreas.length;for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;const n=b*w+a;if(!isFlat[n]||diff(p*4,n*4)>flat)continue;if(lineTone[toneAt(n)]!==cls){if(!cls)touch.set(n,1);continue;}if(!seen[n]){seen[n]=1;area.push(n);}}}
  flatAreas.push({area,line:cls,touch:[...touch.keys()]});}
 const halfWidthAtMost=(area,limit)=>{let cur=new Set(area);for(let r=0;r<=limit;r++){const next=new Set();for(const p of cur){const x=p%w,y=Math.floor(p/w);if(x>0&&x<w-1&&y>0&&y<h-1&&cur.has(p-1)&&cur.has(p+1)&&cur.has(p-w)&&cur.has(p+w))next.add(p);}if(!next.size)return true;cur=next;}return false;};
 const joined=[],joinTo=new Map();
  // ...and only when it is darker than what lies beside it, as a line is: of the non-line pixels
 // within 3 px that differ from it (lighter by 16+ or darker by 8+), 75% or more are lighter. A thin dark fill strip between two outlines
 // has ink and its darker ramps beside it, so it stays a fill.
 const lumOf=p=>.2126*d[p*4]+.7152*d[p*4+1]+.0722*d[p*4+2];
 const darkerThanSurround=area=>{const inA=new Set(area),mean=area.reduce((t,p)=>t+lumOf(p),0)/area.length,seenR=new Set(area);let front=area,n=0,lighter=0;
  for(let r=0;r<3;r++){const next=[];for(const p of front){const x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;const q=b*w+a;if(seenR.has(q))continue;seenR.add(q);next.push(q);if(inA.has(q)||lineTone[toneAt(q)])continue;const v=lumOf(q);if(v>=mean+16){lighter++;n++;}else if(v<=mean-8)n++;}}front=next;}
  return lighter>0&&lighter>=.75*n;};
 flatAreas.forEach((f,i)=>{if(f.line||!f.touch.length||!halfWidthAtMost(f.area,lineWidth>>1)||!darkerThanSurround(f.area))return;const c=new Map();for(const n of f.touch){const j=areaOf[n];if(j>=0&&flatAreas[j].line)c.set(j,(c.get(j)||0)+1);}if(!c.size)return;const j=[...c].sort((a,b)=>b[1]-a[1])[0][0];joinTo.set(i,j);joined.push({bbox:box(f.area),pixels:f.area.length});});
 const root=i=>{while(joinTo.has(i))i=joinTo.get(i);return i;};
 const merged=flatAreas.map(()=>[]);flatAreas.forEach((f,i)=>{for(const p of f.area)merged[root(i)].push(p);});
 // A joined area takes its line's material: the line area alone votes.
 merged.forEach((area,ai)=>{if(!area.length)return;const own=flatAreas[ai].area;
  const votes=new Map(),tones=new Map();for(const p of own){const k=nearest(p*4),o=owner[k];tones.set(k,(tones.get(k)||0)+1);if(o>=0)votes.set(o,(votes.get(o)||0)+1);}
  if(area.length>=minArea){const mean=[0,1,2].map(c=>area.reduce((t,p)=>t+d[p*4+c],0)/area.length),k=nearestRGB(mean),distance=Math.hypot(...mean.map((v,c)=>v-rgb[k][c]));
   if(distance>farColor)offPalette.push({bbox:box(area),pixels:area.length,meanColor:mean.map(Math.round),nearest:palette[k].hex,distance:Math.round(distance)});}
  // The area's dominant tone decides first. A white emblem whose antialiased edge and paler
  // pixels sit nearer the cream background must not be carried off by that minority vote
  // when most of it is the shared white.
  const dominant=[...tones].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];
  if(!votes.size||owner[dominant]<0){sharedOnly.push({area,color:dominant});return;}areas++;const m=[...votes].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];for(const p of area){label[p]=m;queue.push(p);}});
 const lineMarks=[];
 materials.forEach((m,mi)=>{if(m.lineMarks===undefined)return;if(!Array.isArray(m.lineMarks)||!m.lineMarks.length)throw Error('lineMarks must be a non-empty list: '+m.material);
  for(const mark of m.lineMarks){const [x0,y0,rw,rh]=mark.sourceRegion??[];
   if(!mark.name||!mark.observation||![x0,y0,rw,rh].every(Number.isSafeInteger)||x0<0||y0<0||rw<1||rh<1||x0+rw>w||y0+rh>h)throw Error('Line mark needs name, observation and a source region inside the source: '+JSON.stringify(mark.name));
   const isLine=sourceStrokeClassifier(mark);let pixels=0;
   for(let y=y0;y<y0+rh;y++)for(let x=x0;x<x0+rw;x++){const p=y*w+x;if(!isLine([d[p*4],d[p*4+1],d[p*4+2]]))continue;if(label[p]!==mi){label[p]=mi;queue.push(p);}pixels++;}
   if(!pixels)throw Error('Line mark has no source pixels nearer its samples than its context: '+mark.name);
   lineMarks.push({material:m.material,name:mark.name,pixels});}});
 if(!queue.length)throw Error('Source has no flat pixels to seed materials');
 const lum=p=>.2126*d[p*4]+.7152*d[p*4+1]+.0722*d[p*4+2];
 const ridge=p=>{const x=p%w,y=Math.floor(p/w),v=lum(p);for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1]])for(let r=2;r<=4;r++){const ax=x+dx*r,ay=y+dy*r,bx=x-dx*r,by=y-dy*r;if(ax<0||bx<0||ay<0||by<0||ax>=w||bx>=w||ay>=h||by>=h)continue;if(Math.min(lum(ay*w+ax),lum(by*w+bx))-v>=24)return true;}return false;};
 materials.forEach(m=>{if(m.line!==undefined&&m.line!==true)throw Error('line must be true when declared: '+m.material);});
 const enclosed=(p,m)=>{const x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)return false;if(owner[nearest((b*w+a)*4)]!==m)return false;}return true;};
 const lineIds=new Set(materials.flatMap((m,i)=>m.line?[i]:[]));let continued=0;
 // A line one or two pixels wide has no flat core, so nothing above seeds it and the continuation
 // below never reaches it: the fill floods take the whole contour (a thin-lined face met the
 // background directly). Its ridge pixels (the same test as the continuation) seed the line.
 let ridgeSeeds=0;if(lineIds.size)for(let p=0;p<w*h;p++){if(label[p]>=0)continue;const m=owner[nearest(p*4)];if(lineIds.has(m)&&ridge(p)){label[p]=m;queue.push(p);ridgeSeeds++;}}
 if(lineIds.size){for(let q=0;q<queue.length;q++){const p=queue[q];if(!lineIds.has(label[p]))continue;const x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;const n=b*w+a;if(label[n]<0&&owner[nearest(n*4)]===label[p]&&(ridge(n)||enclosed(n,label[p]))){label[n]=label[p];queue.push(n);continued++;}}}}
 for(let q=0;q<queue.length;q++){const p=queue[q],x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;const n=b*w+a;if(label[n]<0){label[n]=label[p];queue.push(n);}}}
 // A shared-colour flat area belongs to a material that lists its colour. The plain flood hands
 // it to whichever neighbour reaches it first, and an outline touching a highlight streak directly
 // beats the steel behind its antialias ramp. So it takes the most frequent listing material
 // reached within ring px through antialias (non-flat) pixels only: a flat band of another
 // material (an ink ring around a button centre) is a wall, and a centre enclosed that way stays
 // a contradiction for the observer.
 const relisted=[];
 for(const item of sharedOnly){const {area,color}=item,inArea=new Set(area),hexColor=palette[color].hex,count=new Map();let front=area;const dist=new Map(area.map(p=>[p,0]));
  for(let r=1;r<=ring&&!count.size;r++){const next=[];for(const p of front){const x=p%w,y=Math.floor(p/w);for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy;if(a<0||b<0||a>=w||b>=h)continue;const n=b*w+a;if(dist.has(n))continue;dist.set(n,r);const m=label[n];if(!inArea.has(n)&&m>=0&&materials[m].colors.includes(hexColor))count.set(m,(count.get(m)||0)+1);if(!isFlat[n])next.push(n);}}front=next;}
  if(!count.size)continue;const m=[...count].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];if(area.some(p=>label[p]!==m)){for(const p of area)label[p]=m;relisted.push({bbox:box(area),pixels:area.length,color:hexColor,material:materials[m].material});}}
 const contradictions=[];for(const {area,color} of sharedOnly.filter(a=>a.area.length>=minArea)){const got=new Map();for(const p of area)got.set(label[p],(got.get(label[p])||0)+1);const m=[...got].sort((a,b)=>b[1]-a[1])[0][0];
  if(m<0||!materials[m].colors.includes(palette[color].hex))contradictions.push({bbox:box(area),pixels:area.length,color:palette[color].hex,listedBy:owners[color].map(i=>materials[i].material),assigned:m<0?null:materials[m].material});}
 if(contradictions.length)throw Object.assign(Error('Shared-colour flat area took a material that does not list its colour; declare its material with an unshared colour, or a mark (lineMarks) over it: '+contradictions.map(c=>c.pixels+'px at '+c.bbox.join(',')+' '+c.color+' (listed by '+c.listedBy.join('/')+') -> '+c.assigned).join('; ')),{contradictions});
 const regions=[],counts=materials.map(()=>0);
 for(let y=0;y<h;y++){let x=0;while(x<w){const m=label[y*w+x];let e=x+1;while(e<w&&label[y*w+e]===m)e++;const mat=materials[m];
  regions.push({id:`${mat.material}-${counts[m]++}`,material:mat.material,polygon:[[x,y],[e,y],[e,y+1],[x,y+1]],colors:mat.colors,baseColor:mat.baseColor,boundaryRoles:[],observation:mat.observation??'Material table observation; each connected flat area votes once and transition pixels take the nearest area.'});x=e;}}
 const map=new PNG({width:w,height:h});for(let p=0;p<w*h;p++){const c=rgb[hex.get(materials[label[p]].baseColor)];map.data.set([...c,255],p*4);}
 const inventory=materials.map(m=>({id:m.material,decision:'assigned',regionIds:regions.filter(r=>r.material===m.material).map(r=>r.id),observation:m.observation??'Material table observation.'})).filter(i=>i.regionIds.length);
 return {regions,inventory,map,lineMarks,lineContinuityPixels:continued,lineRidgeSeeds:ridgeSeeds,thinAreasJoinedToLine:joined,sharedAreasToListingMaterial:relisted,offPaletteFlatAreas:offPalette.sort((a,b)=>b.distance-a.distance),summary:materials.map((m,i)=>({material:m.material,rows:counts[i],pixels:label.reduce((s,v)=>s+(v===i),0)}))};
}
module.exports={derive};

if(require.main===module){
 const a=process.argv.slice(2),o={};for(let i=0;i<a.length;i+=2)o[a[i].replace(/^--/,'')]=a[i+1];
 for(const k of ['source','palette','materials','out','map'])if(!o[k])throw Error('Missing --'+k);
 const r=derive(PNG.sync.read(fs.readFileSync(o.source)),parsePalette(JSON.parse(fs.readFileSync(o.palette))),JSON.parse(fs.readFileSync(o.materials)),{flat:o.flat?+o.flat:12});
 fs.writeFileSync(o.out,JSON.stringify({regions:r.regions,inventory:r.inventory})+'\n',{flag:'wx'});fs.writeFileSync(o.map,PNG.sync.write(r.map),{flag:'wx'});
 console.log(JSON.stringify({regions:r.regions.length,lineMarks:r.lineMarks,lineContinuityPixels:r.lineContinuityPixels,lineRidgeSeeds:r.lineRidgeSeeds,thinAreasJoinedToLine:r.thinAreasJoinedToLine.length,sharedAreasToListingMaterial:r.sharedAreasToListingMaterial,offPaletteFlatAreas:r.offPaletteFlatAreas,materials:r.summary},null,1));
}
