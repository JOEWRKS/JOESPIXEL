'use strict';
// Detail strokes: short, isolated ink marks inside a figure (lid lines, irises, nose and mouth lines,
// small folds) found in the source and routed through the source-path stroke placement as optional
// form features. Long contours go through the joint outline layout, whose simplification, snapping
// and curve flow are built for lines many cells long; a 1-8 cell face line run through it is cut
// into pieces or moved (realistic faces at 6-8 px cells lost or scrambled every feature). The
// source-path planner follows the observed centreline and keeps the line's endpoints and its one
// extremum, which is what a small mark needs.
//
// A pixel is a detail candidate when its nearest palette entry is the ink, or when it is the darkest
// point of a cross-section no wider than a cell (both flanks at least 40 brighter, within 95 of each
// other) and lies on the ink side (nearer the ink luminance than its flank). A connected candidate
// run is a detail when it spans 3/4 cell to maxCells cells, no other candidate lies within `margin`
// px of its box (it is isolated: anything touching other ink belongs to the joint layout), and every
// pixel of that margin ring is foreground (the mark sits inside the figure, not on its silhouette).
// Declared per contract: outlinePolicy.detailStrokes = {version:1, method:'isolated-source-marks', maxCells}.
// Pixels enclosed by a connected set (its holes), 4-connected; `grow` px of dilation first closes small
// gaps. A closed ring (a button, a buckle, a goggle rim) is a small shape with a fill, not a stroke:
// a centreline with two ends cannot draw it, and its dropped or moved pieces leave a broken ring.
function enclosedPixels(part,width,grow=0){
 let x0=Infinity,y0=Infinity,x1=-1,y1=-1;for(const p of part){const x=p%width,y=Math.floor(p/width);if(x<x0)x0=x;if(y<y0)y0=y;if(x>x1)x1=x;if(y>y1)y1=y;}
 const pad=grow+1,W=x1-x0+1+2*pad,H=y1-y0+1+2*pad,b=new Uint8Array(W*H);
 for(const p of part){const x=p%width-x0+pad,y=Math.floor(p/width)-y0+pad;for(let dy=-grow;dy<=grow;dy++)for(let dx=-grow;dx<=grow;dx++)if(dx*dx+dy*dy<=grow*grow)b[(y+dy)*W+x+dx]=1;}
 const q=[0];b[0]=1;for(let i=0;i<q.length;i++){const p=q[i],x=p%W;for(const r of [x?p-1:-1,x<W-1?p+1:-1,p-W,p+W])if(r>=0&&r<W*H&&!b[r]){b[r]=1;q.push(r);}}
 let n=0;for(const v of b)if(!v)n++;return n;
}
const lumOf=(r,g,b)=>.2126*r+.7152*g+.0722*b;
function detectDetailStrokes(source,palette,inkHex,background,step,{maxCells=8,margin=3,backgroundTolerance=12,curveLandmarks=false,reserved=[]}={}){
 const w=source.width,h=source.height,N=w*h,d=source.data,lum=new Float32Array(N);
 for(let p=0;p<N;p++)lum[p]=lumOf(d[p*4],d[p*4+1],d[p*4+2]);
 const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),ink=rgb(inkHex),bg=rgb(background),inkLum=lumOf(...ink);
 const entries=palette.map(p=>({hex:p.hex,rgb:p.rgb})),cache=new Map();
 const nearest=(r,g,b)=>{const k=(r<<16)|(g<<8)|b;if(cache.has(k))return cache.get(k);let best=Infinity,v=null;for(const e of entries){const q=(r-e.rgb[0])**2+(g-e.rgb[1])**2+(b-e.rgb[2])**2;if(q<best){best=q;v=e.hex;}}cache.set(k,v);return v;};
 const isBg=p=>bg.every((c,i)=>Math.abs(d[p*4+i]-c)<=backgroundTolerance);
 const cand=new Uint8Array(N),reach=Math.max(2,Math.ceil(step));
 for(let p=0;p<N;p++){if(isBg(p))continue;if(nearest(d[p*4],d[p*4+1],d[p*4+2])===inkHex){cand[p]=1;continue;}
  const x=p%w,y=Math.floor(p/w);
  for(const[dx,dy]of [[1,0],[0,1],[1,1],[1,-1]]){let lowA=Infinity,lowB=Infinity,hit=false;
   for(let r=1;r<=reach;r++){const ax=x+dx*r,ay=y+dy*r,bx=x-dx*r,by=y-dy*r;if(Math.min(ax,bx)<0||Math.max(ax,bx)>=w||Math.min(ay,by)<0||Math.max(ay,by)>=h)break;
    if(Math.min(lowA,lowB)<lum[p]-8)break;const A=lum[ay*w+ax],B=lum[by*w+bx],flank=Math.min(A,B);
    if(flank-lum[p]>=40&&Math.abs(A-B)<95&&lum[p]-inkLum<=flank-lum[p]){hit=true;break;}lowA=Math.min(lowA,A);lowB=Math.min(lowB,B);}
   if(hit){cand[p]=1;break;}}}
 // Loops, not argument spread: a black mass connected to the outline can hold hundreds of thousands
 // of pixels, which overflows the call stack.
 const boxOf=part=>{let a=w,b=h,c=-1,e=-1;for(const p of part){const x=p%w,y=Math.floor(p/w);if(x<a)a=x;if(y<b)b=y;if(x>c)c=x;if(y>e)e=y;}return [a,b,c,e];};
 // A mark absorbs candidate pieces closer than `margin` px that are at most a quarter of its size (a
 // mouth line with the small lip-edge flick above it is one mark; two comparable lines such as an eye
 // lid and a bang strand stay apart, or the bang pulled the lid out of the face; judged apart, each failed the isolation test and the
 // whole mouth fell through to the long-contour layout).
 const seen=new Uint8Array(N),features=[],skipped=[],pieces=[],cut=[];
 for(let s0=0;s0<N;s0++){if(!cand[s0]||seen[s0])continue;const part=[s0];seen[s0]=1;
  for(let i=0;i<part.length;i++){const x=part[i]%w,y=Math.floor(part[i]/w);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy,q=Y*w+X;if(X>=0&&Y>=0&&X<w&&Y<h&&cand[q]&&!seen[q]){seen[q]=1;part.push(q);}}}
  
  // A piece that is cut out of a wider area is not a mark. At a convex corner of a flat patch (a shadow,
  // a cloth panel) the diagonal cross-section is short with brighter flanks, so the corner alone passed
  // the ridge test. Its inner edge continues into pixels of the same tone, while the sides of a
  // real line all face brighter pixels. Pieces continuing over more than a quarter of their edge are dropped;
  // pixels nearest the ink always count as line.
  let edge=0,open=0;if(part.some(p=>nearest(d[p*4],d[p*4+1],d[p*4+2])!==inkHex))for(const p of part){const x=p%w;let e=false,o=false;
   for(const q of [x>0?p-1:-1,x<w-1?p+1:-1,p-w,p+w]){if(q<0||q>=N||cand[q])continue;e=true;if(lum[q]<=lum[p]+8)o=true;}
   if(e)edge++;if(o&&nearest(d[p*4],d[p*4+1],d[p*4+2])!==inkHex)open++;}
  if(open*4>edge){cut.push(part);continue;}
  pieces.push({part,box:boxOf(part)});}
 for(const part of cut)for(const p of part)if(nearest(d[p*4],d[p*4+1],d[p*4+2])!==inkHex)cand[p]=0;
 const parent=pieces.map((_,i)=>i),root=i=>parent[i]===i?i:(parent[i]=root(parent[i]));
 const byCell=new Map(),G=Math.max(8,margin*4);for(let i=0;i<pieces.length;i++){const[b0,b1,b2,b3]=pieces[i].box;for(let gy=Math.floor((b1-margin)/G);gy<=Math.floor((b3+margin)/G);gy++)for(let gx=Math.floor((b0-margin)/G);gx<=Math.floor((b2+margin)/G);gx++){const k=gx+','+gy;if(!byCell.has(k))byCell.set(k,[]);byCell.get(k).push(i);}}
 const markSized=i=>Math.max(pieces[i].box[2]-pieces[i].box[0],pieces[i].box[3]-pieces[i].box[1])+1<=maxCells*step;
 const near=(a,b)=>a.box[0]-margin<=b.box[2]&&b.box[0]-margin<=a.box[2]&&a.box[1]-margin<=b.box[3]&&b.box[1]-margin<=a.box[3];
 for(const list of byCell.values())for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const a=list[i],b=list[j];if(root(a)!==root(b)&&markSized(a)&&markSized(b)&&near(pieces[a],pieces[b])&&Math.min(pieces[a].part.length,pieces[b].part.length)*4<=Math.max(pieces[a].part.length,pieces[b].part.length))parent[root(a)]=root(b);}
 const groups=new Map();for(let i=0;i<pieces.length;i++){const r=root(i);if(!groups.has(r))groups.set(r,[]);for(const p of pieces[i].part)groups.get(r).push(p);}
 for(const part of groups.values()){
  const [x0,y0,x1,y1]=boxOf(part),extent=Math.max(x1-x0,y1-y0)+1;
  if(extent<step*.75||extent>maxCells*step)continue;
  // `reserved` source rectangles belong to another owner (declared eyes, observed forms). A mark within
  // one cell of the grid cells they cover is that owner's: not drawn, simplified or dropped here.
  if(reserved.some(([a,b,c,e])=>Math.floor(x0/step)<=Math.floor((a+c-1)/step)+1&&Math.floor(a/step)-1<=Math.floor(x1/step)&&Math.floor(y0/step)<=Math.floor((b+e-1)/step)+1&&Math.floor(b/step)-1<=Math.floor(y1/step))){skipped.push({bbox:[x0,y0,x1,y1],reason:'reserved region'});continue;}
  if(enclosedPixels(part,w)>=step*step){skipped.push({bbox:[x0,y0,x1,y1],reason:'closed ring'});continue;}
  // Too little ink to stand for a line: fewer pixels than two cell sides (a hairline fold of 6 px drew a
  // 2-cell black dash on a coat). Left to the outline layout, as if undetected.
  if(part.length<2*step){skipped.push({bbox:[x0,y0,x1,y1],reason:'too little ink'});continue;}
  const rx=x0-margin,ry=y0-margin,rx1=x1+margin,ry1=y1+margin;if(rx<0||ry<0||rx1>=w||ry1>=h)continue;
  const own=new Set(part);let isolated=true,inside=true;const ring=new Map();
  for(let y=ry;y<=ry1&&isolated;y++)for(let x=rx;x<=rx1;x++){const q=y*w+x;if(own.has(q))continue;if(cand[q]){isolated=false;break;}
   if(x<x0||x>x1||y<y0||y>y1){if(isBg(q)){inside=false;}else{const n=nearest(d[q*4],d[q*4+1],d[q*4+2]);ring.set(n,(ring.get(n)||0)+1);}}}
  if(!isolated||!inside){skipped.push({bbox:[x0,y0,x1,y1],reason:isolated?'touches background':'not isolated'});continue;}
  // Major axis and ordinate profile: the planner keeps the endpoints and one declared extremum.
  const horizontal=x1-x0>=y1-y0,major=p=>horizontal?p%w:Math.floor(p/w),minor=p=>horizontal?Math.floor(p/w):p%w;
  const byMajor=new Map();for(const p of part){const k=major(p);if(!byMajor.has(k))byMajor.set(k,[]);byMajor.get(k).push(minor(p));}
  const keys=[...byMajor.keys()].sort((a,b)=>a-b),prof=keys.map(k=>byMajor.get(k).reduce((a,b)=>a+b,0)/byMajor.get(k).length);
  const at=(k,o)=>horizontal?[k,Math.round(o)]:[Math.round(o),k],first=at(keys[0],prof[0]),last=at(keys.at(-1),prof.at(-1));
  const landmarks=[{name:'start',kind:'endpoint',sourceRegion:[first[0]-2,first[1]-2,5,5]}];
  let hi=0,lo=0;for(let i=1;i<keys.length-1;i++){if(prof[i]>prof[hi]||!hi)hi=i;if(prof[i]<prof[lo]||!lo)lo=i;}
  const ends=Math.max(prof[0],prof.at(-1)),endsLow=Math.min(prof[0],prof.at(-1));
  const dip=keys.length>2?prof[hi]-ends:0,rise=keys.length>2?endsLow-prof[lo]:0;
  if(Math.max(dip,rise)>=2){const i=dip>=rise?hi:lo,c=at(keys[i],prof[i]);landmarks.push({name:dip>=rise?'max':'min',kind:dip>=rise?'max':'min',sourceRegion:[c[0]-3,c[1]-2,7,5]});}
  landmarks.push({name:'end',kind:'endpoint',sourceRegion:[last[0]-2,last[1]-2,5,5]});
  const context=[...ring].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([hex])=>rgb(hex)).filter(c=>c.join()!==ink.join());
  if(!context.length)continue;
  // The allocator classifies a pixel as stroke when it is nearer the ink than every context colour;
  // a margin pixel of that kind (a dark hair tone beside a bang strand) makes the placed region clip.
  // Such a mark is not isolated: it belongs to the surrounding dark shape, not to the detail pass.
  const d2=(c,q)=>(d[q*4]-c[0])**2+(d[q*4+1]-c[1])**2+(d[q*4+2]-c[2])**2;let dark=false;
  for(let y=ry;y<=ry1&&!dark;y++)for(let x=rx;x<=rx1;x++){if(x>=x0&&x<=x1&&y>=y0&&y<=y1)continue;const q=y*w+x;if(own.has(q))continue;if(context.every(c=>d2(ink,q)<d2(c,q))){dark=true;break;}}
  if(dark){skipped.push({bbox:[x0,y0,x1,y1],reason:'dark margin'});continue;}
  const ink_=part.reduce((t,p)=>t+255-lum[p],0);
  // A mark drawn with a break (a nose line in two dashes) is one observed mark: place its pieces together.
  const ringLum=[];for(let y=ry;y<=ry1;y++)for(let x=rx;x<=rx1;x++)if(x<x0||x>x1||y<y0||y>y1)ringLum.push(lum[y*w+x]);ringLum.sort((a,b)=>a-b);
  features.push({components:'all',_bbox:[x0,y0,x1,y1],_pixels:part,_ink:ink_,_ringLum:ringLum[ringLum.length>>1],_horizontal:horizontal,name:'detail@'+x0+','+y0,kind:'stroke',priority:'optional',sourceRegion:[rx,ry,rx1-rx+1,ry1-ry+1],color:inkHex,samples:[ink],contextSamples:context,
   observation:'Isolated source mark '+[x0,y0,x1,y1].join(',')+' ('+part.length+' px) found by detail-stroke detection.',
   // Optional marks follow the plain source centreline (compact marks allowed). Declared curve
   // landmarks made most small marks unplaceable (ordered extrema, turns, ambiguous ends).
   ...(curveLandmarks?{curve:{version:1,axis:horizontal?'y':'x',observation:'Endpoints and the larger extremum of the mark\'s centreline profile.',landmarks}}:{})});
 }
 // Near marks. Two parallel marks stacked less than one cell apart (a smile line and the lower-lip
 // line under it, two lip edges) fall into the same or adjacent grid rows and draw one jagged band.
 // Only the mark with more ink is drawn; the other is returned as `merged` so the caller owns its
 // source pixels (no later outline step redraws them) and the cells keep the surrounding fill.
 // Marks at an angle to each other (a vertical nose line beside a horizontal eye) are both kept.
 const merged=[],drop=new Set();
 const overlap=(a0,a1,b0,b1)=>Math.max(0,Math.min(a1,b1)-Math.max(a0,b0)+1);
 for(let i=0;i<features.length;i++)for(let j=i+1;j<features.length;j++){const a=features[i],b=features[j];if(drop.has(i)||drop.has(j)||a._horizontal!==b._horizontal)continue;
  const [ax0,ay0,ax1,ay1]=a._bbox,[bx0,by0,bx1,by1]=b._bbox,h=a._horizontal;
  const gap=h?Math.max(by0-ay1,ay0-by1):Math.max(bx0-ax1,ax0-bx1),shared=h?overlap(ax0,ax1,bx0,bx1):overlap(ay0,ay1,by0,by1),shorter=h?Math.min(ax1-ax0,bx1-bx0)+1:Math.min(ay1-ay0,by1-by0)+1;
  if(gap>=step||shared<shorter/2)continue;const weak=a._ink>=b._ink?j:i,strong=weak===i?j:i;drop.add(weak);
  merged.push({name:features[weak].name,keptFor:features[strong].name,bbox:features[weak]._bbox,gap,pixels:features[weak]._pixels});}
 // Simplify instead of drawing clutter. Small marks that cannot keep one empty cell between them at
 // this grid read as one tangled shape (a nose line touching an eye lid drew a cross). Each mark's
 // grid footprint is the cells its pixels fall in; when two footprints touch (overlap or 8-adjacent),
 // the mark with the weaker solid core is dropped: core = its dark pixels (within 40 luminance of the
 // ink) whose four neighbours are dark too, i.e. a filled blob rather than a 2-3 px line. An eye
 // (solid iris) outranks a thin nose or fold line, so a crowded face keeps its eyes.
 // A thin mark (no solid core) whose footprint is under 2 cells is dropped too: one stray cell
 // reads as a speck, not as the line it stood for. Dropped marks join `merged` (their pixels owned).
 const cellOf=p=>Math.floor(Math.floor(p/w)/step)*100000+Math.floor((p%w)/step);
 const darkPx=p=>lum[p]<=inkLum+40,info=features.map((f,i)=>{const cells=new Set(f._pixels.map(cellOf)),own=new Set(f._pixels),core=f._pixels.filter(p=>darkPx(p)&&[p-1,p+1,p-w,p+w].every(q=>own.has(q)&&darkPx(q))).length;return {i,cells,core,size:f._pixels.length};});
 const touch=(A,B)=>{for(const c of A.cells){const cy=Math.floor(c/100000),cx=c%100000;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(B.cells.has((cy+dy)*100000+cx+dx))return true;}return false;};
 for(const m of info){if(drop.has(m.i))continue;if(m.core===0&&m.cells.size<2){drop.add(m.i);merged.push({name:features[m.i].name,reason:'below-two-cells',bbox:features[m.i]._bbox,pixels:features[m.i]._pixels});}}
// An iris-like solid core: at least a quarter cell and a quarter of the mark's dark pixels, and not
 // spread along one axis more than three times across it (that is the middle of a thick line).
 const irisCore=f=>{const own=new Set(f._pixels),px=f._pixels.filter(p=>darkPx(p)&&[p-1,p+1,p-w,p+w].every(q=>own.has(q)&&darkPx(q)));
  if(px.length<step*step/4||px.length*4<f._pixels.filter(darkPx).length)return null;
  const mx=px.reduce((t,p)=>t+p%w,0)/px.length,my=px.reduce((t,p)=>t+Math.floor(p/w),0)/px.length;let xx=0,yy=0,xy=0;
  for(const p of px){const X=p%w-mx,Y=Math.floor(p/w)-my;xx+=X*X;yy+=Y*Y;xy+=X*Y;}
  // 1/12 per axis: a pixel is a unit square, so a one-pixel-wide core has a finite width.
  xx=xx/px.length+1/12;yy=yy/px.length+1/12;xy/=px.length;const mid=(xx+yy)/2,r=Math.hypot((xx-yy)/2,xy);
  return mid+r>9*Math.max(mid-r,1e-9)?null:px;};
 const leftPx=new Set(); const order=[...info].sort((a,b)=>b.core-a.core||b.size-a.size);
 for(let x=0;x<order.length;x++){const A=order[x];if(drop.has(A.i))continue;for(let y=x+1;y<order.length;y++){const B=order[y];if(drop.has(B.i)||!touch(A,B))continue;
  // A thin line of two or more cells is released to the outline layout instead of dropped: dropping
  // it lost a real stroke (the upper of two crow's-foot wrinkles; blind 2:1 for the side that kept it).
  // Specks and marks with an iris-like core (the same test as below) are still dropped.
  // Two lines (neither with an iris-like core) both stay drawn: each is a stroke of its own, and handing
  // the weaker one to the outline layout drew it as a kinked blob joined to the other (crow's-foot
  // wrinkles; blind 3:0). The contact rule is for a line crowding an eye.
  if(B.cells.size>=2&&!irisCore(features[B.i])&&!irisCore(features[A.i]))continue;
  // Two small solid dots (each no taller than three rows, so each becomes one dot below) both stay: a
  // pattern of dots lost every dot that touched a neighbour's footprint (a polka-dot can; blind 3:3).
  {const rows=m=>new Set([...m.cells].map(c=>Math.floor(c/100000))).size;if(rows(A)<=3&&rows(B)<=3&&irisCore(features[A.i])&&irisCore(features[B.i]))continue;}
  if(B.cells.size>=2&&!irisCore(features[B.i])){drop.add(B.i);skipped.push({bbox:features[B.i]._bbox,name:features[B.i].name,reason:'grid contact, left to the outline'});for(const q of features[B.i]._pixels)leftPx.add(q);continue;}
  drop.add(B.i);merged.push({name:features[B.i].name,keptFor:features[A.i].name,reason:'grid-contact',bbox:features[B.i]._bbox,pixels:features[B.i]._pixels});}}
 // A kept mark with a solid core (an iris under a lid) reports the core's centroid: the placed
 // centreline alone draws only the lid, and an eye without its iris reads as closed.
 const cores=[];for(const m of info){if(drop.has(m.i)||!m.core)continue;const f=features[m.i];
  // The thickest stretch of a line also has a few such pixels (a smile had a sixth of its dark pixels
  // and became a dot; irises under lids have a third or more), and a uniformly thick line's core runs
  // along it: neither is an iris (irisCore above).
  const px=irisCore(f);if(!px)continue;
  // Cells holding at least a quarter cell of core pixels; the centroid cell when none does.
  const per=new Map();for(const p of px){const c=cellOf(p);per.set(c,(per.get(c)||0)+1);}
  const centroid=[px.reduce((t,p)=>t+p%w,0)/px.length,px.reduce((t,p)=>t+Math.floor(p/w),0)/px.length];
  let cells=[...per].filter(([,n])=>n>=step*step/4).map(([c])=>c);if(!cells.length)cells=[cellOf(Math.round(centroid[1])*w+Math.round(centroid[0]))];
  // A cored mark no taller than three grid rows has no room for a lid line apart from its iris: the
  // lid and iris fall in adjacent rows (or one) and draw a jagged bar or a lone dot (6 px cells:
  // 2-row eyes drew bars; 3-row eyes drew one bar and one dot). It is simplified to its core
  // (the iris dot); the rest of the mark is dropped like a merged mark.
  const rows=new Set([...m.cells].map(c=>Math.floor(c/100000))).size;
  cores.push({i:m.i,name:f.name,centroid,pixels:px.length,coreOnly:rows<=3,per,ranked:[...per].sort((a,b)=>b[1]-a[1]).map(([c])=>c),cells});}
 // Pairs. Two cored marks at about the same height (core centroids within 1.5 cells vertically) with
 // core sizes within a factor of 3 are drawn alike: if either is simplified to its core, both are,
 // and both use the smaller core cell count (each its own strongest cells). One eye as a dot and the
 // other as a lid bar read as two different features (a wink), not as a pair of eyes.
 const paired=new Set();
 for(let a=0;a<cores.length;a++)for(let b=a+1;b<cores.length;b++){const A=cores[a],B=cores[b];if(paired.has(a)||paired.has(b))continue;
  if(Math.abs(A.centroid[1]-B.centroid[1])>1.5*step||Math.max(A.pixels,B.pixels)>3*Math.min(A.pixels,B.pixels))continue;
  paired.add(a);paired.add(b);const only=A.coreOnly||B.coreOnly,n=Math.max(1,Math.min(A.cells.length,B.cells.length));
  for(const C of [A,B]){C.coreOnly=only;C.cells=C.ranked.slice(0,n);C.pairedWith=(C===A?B:A).name;}}
 // Outline contact. A core dot drawn in a cell 8-adjacent to another line's ink (a fringe edge just
 // above an eye) merges into that line and reads as a blob or a hanging speck. Foreign ink = dark
 // pixels nearest the ink entry (dark skin or cloth is not ink) belonging to no detected mark; a neighbour cell holding at least a quarter cell of it is
 // where the outline will run. The dot moves to the strongest cell of its own core (at least one
 // pixel row of core pixels) with no such neighbour. When no core cell is free, the grid has no
 // room to separate the dot from the line and the core reports `outlineContact`. A mark drawn as its
 // stroke keeps the core cells; a mark that would be replaced by that dot is released instead.
 const markPx=new Set(features.flatMap(f=>f._pixels)),inkCount=new Map();
 const foreign=c=>{if(inkCount.has(c))return inkCount.get(c);const cy=Math.floor(c/100000),cx=c%100000;let n=0;
  for(let sy=Math.floor(cy*step);sy<Math.floor((cy+1)*step)&&sy<h;sy++)for(let sx=Math.floor(cx*step);sx<Math.floor((cx+1)*step)&&sx<w;sx++){const p=sy*w+sx;if(darkPx(p)&&!markPx.has(p)&&nearest(d[p*4],d[p*4+1],d[p*4+2])===inkHex)n++;}
  inkCount.set(c,n);return n;};
 const blocked=c=>{const cy=Math.floor(c/100000),cx=c%100000;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dy||dx)&&foreign((cy+dy)*100000+cx+dx)>=step*step/4)return true;return false;};
 for(const C of cores){const n=C.cells.length;if(!C.cells.some(blocked))continue;
  const free=C.ranked.filter(c=>C.per.get(c)>=step&&!blocked(c));
  if(free.length>=n){C.outlineContact={moved:true,from:C.cells.map(c=>[c%100000,Math.floor(c/100000)])};C.cells=free.slice(0,n);}
  else C.outlineContact={moved:false,reason:'no core cell clear of adjacent outline ink at this grid size'};}
 // Release: replacing a mark by a dot is only a gain when the dot reads as one. With no room beside the
 // line (a dark crescent inside a large eye under its lid), the dot merged into that line and blackened
 // the iris. The mark, its pair, and the marks dropped in its favour go back to area placement and the
 // outline layout, as if undetected. It is listed in `skipped`, never silently.
 const names=new Set();
 // A stroke with a third or more of its grid cells beside another line's ink fuses with it into one thick line or
 // blob (a button's shadow arc against the coat edge; blind 2:1 for leaving it to the outline). Such a
 // stroke is left to the outline layout, like a dot with no room (below).
 const fused=[];for(const m of info){if(drop.has(m.i)||cores.some(C=>C.i===m.i&&C.coreOnly))continue;let b=0;for(const c of m.cells)if(blocked(c))b++;
  if(b*3>=m.cells.size)fused.push(m.i);}
 for(const i of fused){drop.add(i);skipped.push({bbox:features[i]._bbox,name:features[i].name,reason:'fuses with outline'});for(const q of features[i]._pixels)leftPx.add(q);}
 for(const C of cores)if(C.coreOnly&&C.outlineContact?.moved===false){names.add(C.name);if(C.pairedWith)names.add(C.pairedWith);}
 for(let grown=names.size>0;grown;){grown=false;for(const m of merged)if(names.has(m.keptFor)&&!names.has(m.name)){names.add(m.name);grown=true;}}
 if(names.size){features.forEach((f,i)=>{if(names.has(f.name)){drop.add(i);skipped.push({bbox:f._bbox,name:f.name,reason:'no room for its dot'});}});
  for(let i=merged.length;i--;)if(names.has(merged[i].name))merged.splice(i,1);
  for(let i=cores.length;i--;)if(names.has(cores[i].name))cores.splice(i,1);}
 for(const C of cores)if(C.coreOnly){const f=features[C.i];drop.add(C.i);merged.push({name:f.name,reason:'core-only',bbox:f._bbox,pixels:f._pixels});}
 for(const C of cores){C.cells=C.cells.map(c=>[c%100000,Math.floor(c/100000)]);delete C.i;delete C.ranked;delete C.per;}
 // A dropped mark owns its antialiased rim too; otherwise the outline layout traces the leftover
 // fringe of a simplified eye as a ring around its iris dot. A rim pixel lies within 2 px of the mark
 // and is at least a quarter of the way from the fill beyond it to the ink. That fill is read locally:
 // the darker of the two pixels 3 and 4 px out, past the rim, in the same direction. A fixed
 // luminance limit took plain dark skin or cloth. A flat fill of any tone equals its own outer
 // sample, so it is never rim, and neither is a pixel with another line beyond it. Where the outward
 // direction runs back into the mark (between a lid and an iris) the mark's median outer fill is used.
 const keptPx=new Set(features.filter((_,i)=>!drop.has(i)).flatMap(f=>f._pixels));
 // A drawn mark owns its rim for the same reason: left over, it was traced again beside the placed line
 // (a smile planned in 6 cells was saved with 8).
 const rimOf=pixels=>{const own=new Set(pixels),near=new Map();
  for(const p of pixels){const x=p%w,y=Math.floor(p/w);for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const X=x+dx,Y=y+dy,q=Y*w+X;
   if(X<0||Y<0||X>=w||Y>=h||own.has(q)||keptPx.has(q)||leftPx.has(q))continue;const e=dx*dx+dy*dy,v=near.get(q);if(!v||e<v.e)near.set(q,{e,x,y,dx,dy});}}
  const outer=new Map();for(const[q,v]of near){const k=Math.max(Math.abs(v.dx),Math.abs(v.dy));let fill=Infinity,enclosed=false;
   for(const r of [3,4]){const X=v.x+Math.round(v.dx*r/k),Y=v.y+Math.round(v.dy*r/k);if(X<0||Y<0||X>=w||Y>=h)continue;const o=Y*w+X;if(own.has(o)||near.has(o))enclosed=true;else fill=Math.min(fill,lum[o]);}
   outer.set(q,enclosed?null:fill);}
  const open=[...outer.values()].filter(v=>v!==null&&v!==Infinity).sort((a,b)=>a-b),median=open.length?open[Math.floor(open.length/2)]:null;
  const rim=[];for(const[q,f]of outer){const fill=f===null?median:f;if(fill!==null&&fill!==Infinity&&lum[q]<=fill-.25*(fill-inkLum))rim.push(q);}
  return rim;};
 for(const m of merged)m.pixels=[...m.pixels,...rimOf(m.pixels)];
 // A drawn mark also owns every pixel within 2 px darker than the median of its surrounding ring. Next
 // to a dark shade the local-fill test above sees no rim, and the outline traced the leftover edge as a
 // nub beside the placed line (a log-end curve). Isolation (no other candidate within the margin)
 // keeps this from taking another line.
 const nearDark=f=>{const own=new Set(f._pixels),out=new Set();for(const p of f._pixels){const x=p%w,y=Math.floor(p/w);for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const X=x+dx,Y=y+dy,q=Y*w+X;
  if(X>=0&&Y>=0&&X<w&&Y<h&&!own.has(q)&&!keptPx.has(q)&&!leftPx.has(q)&&lum[q]<f._ringLum-8)out.add(q);}}return [...out];};
 const keptRims=features.filter((_,i)=>!drop.has(i)).map(f=>({name:f.name,pixels:[...new Set([...rimOf(f._pixels),...nearDark(f)])]}));
 const kept=features.filter((_,i)=>!drop.has(i)).map(({_bbox,_pixels,_ink,_horizontal,_ringLum,...f})=>f);
 return {features:kept,skipped,merged,cores,keptRims};
}
module.exports={detectDetailStrokes,enclosedPixels};
