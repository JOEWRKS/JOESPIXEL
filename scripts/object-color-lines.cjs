'use strict';
// Observer-declared object-coloured lines (selective outline for one thin object).
// A thin coloured object drawn between two dark lines (a gold spectacle rim: ink, 2-3 px gold,
// ink) is about one 8 px cell wide in total. One cell holds one colour, so the joint layout keeps
// the ink and the object's colour disappears. Inside the declared source rectangle only, a placed
// ink line cell whose source block - widened by half a cell on every side - holds at least half a
// cell's width of pixels nearest to the declared material's colours takes the declared colour.
// A cell touching background keeps the ink: it closes the figure's exterior contour.
// Cells outside the rectangle, feature cells (eyes, required forms) and filled ink masses never
// change, so a run without this declaration, and every cell outside it, is unchanged.
//   outlinePolicy.objectLines: [{material, color, sourceRegion:[x,y,w,h], observation}]
function assertObjectLines(policy,materialPlan,palette,source){
 const list=policy?.objectLines;if(list===undefined)return [];
 if(!Array.isArray(list)||!list.length)throw Error('objectLines must be a non-empty list');
 if(policy.layout!=='joint-source-band')throw Error('objectLines runs inside the joint-source-band outline layout');
 if(!materialPlan?.regions?.length)throw Error('objectLines needs material regions to know the object colours');
 const colors=new Map();for(const r of materialPlan.regions){if(!colors.has(r.material))colors.set(r.material,new Set());for(const c of r.colors??[])colors.get(r.material).add(c);}
 const hexes=new Set(palette.map(p=>p.hex)),boxes=[];
 for(const e of list){
  if(!e||typeof e!=='object'||Object.keys(e).some(k=>!['material','color','sourceRegion','observation'].includes(k)))throw Error('objectLines entry is {material, color, sourceRegion, observation}');
  if(!colors.has(e.material))throw Error('objectLines material is not a material region: '+e.material);
  if(!hexes.has(e.color)||!colors.get(e.material).has(e.color))throw Error('objectLines colour must be one of the material colours: '+e.material+' '+e.color);
  if((policy.colors??[]).includes(e.color)||[...colors.get(e.material)].some(c=>(policy.colors??[]).includes(c)))throw Error('objectLines material cannot share an outline ink colour: '+e.material);
  const b=e.sourceRegion;
  if(!Array.isArray(b)||b.length!==4||b.some(v=>!Number.isInteger(v))||b[2]<1||b[3]<1||b[0]<0||b[1]<0)throw Error('objectLines sourceRegion is [x,y,w,h] in source pixels');
  if(source&&(b[0]+b[2]>source.width||b[1]+b[3]>source.height))throw Error('objectLines sourceRegion leaves the source: '+e.material);
  for(const o of boxes)if(b[0]<o[0]+o[2]&&o[0]<b[0]+b[2]&&b[1]<o[1]+o[3]&&o[1]<b[1]+b[3])throw Error('objectLines source regions overlap');boxes.push(b);
  if(typeof e.observation!=='string'||!e.observation.trim())throw Error('objectLines needs a source observation: '+e.material);
 }
 return list;
}
// lineCells: the placed stroke-path cells this pass may recolour (see lineCellsForShade).
function applyObjectLines(image,source,policy,materialPlan,palette,featureCells,lineCells){
 if(!(lineCells instanceof Set))throw Error('objectLines needs the placed stroke-path cells it may recolour');
 const list=assertObjectLines(policy,materialPlan,palette,source);if(!list.length)return null;
 const W=image.width,H=image.height,sx=source.width/W,sy=source.height/H,rgba=c=>parseInt(c.slice(1)+'ff',16),ink=new Set((policy.colors??[]).map(rgba)),bg=rgba(policy.background);
 const rgb=palette.map(p=>[p.hex,...(p.rgb??[1,3,5].map(o=>parseInt(p.hex.slice(o,o+2),16)))]);
 const nearest=q=>{const r=source.data[q*4],g=source.data[q*4+1],b=source.data[q*4+2];let m=Infinity,h=null;for(const [x,R,G,B] of rgb){const d=(r-R)**2+(g-G)**2+(b-B)**2;if(d<m){m=d;h=x;}}return h;};
 const colorsOf=m=>new Set(materialPlan.regions.filter(r=>r.material===m).flatMap(r=>r.colors??[]));
 const changes=[],entries=[];
 for(const e of list){
  const own=colorsOf(e.material),[bx,by,bw,bh]=e.sourceRegion,mx=Math.max(1,Math.round(sx/2)),my=Math.max(1,Math.round(sy/2)),need=Math.max(1,Math.round(Math.min(sx,sy)/2));let n=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const cx=(x+.5)*sx,cy=(y+.5)*sy;if(cx<bx||cx>=bx+bw||cy<by||cy>=by+bh)continue;
   const p=y*W+x;if(!lineCells.has(p)||featureCells?.has(p)||!ink.has(image.data.readUInt32BE(p*4)))continue;
   // The figure's exterior contour stays ink: a cell touching background (or the canvas edge) keeps closing the silhouette.
   let exterior=false;for(let dy=-1;dy<=1&&!exterior;dy++)for(let dx=-1;dx<=1;dx++){const u=x+dx,v=y+dy;if(u<0||v<0||u>=W||v>=H||image.data.readUInt32BE((v*W+u)*4)===bg){exterior=true;break;}}
   if(exterior)continue;
   let hits=0;const u0=Math.max(0,Math.floor(x*sx)-mx),u1=Math.min(source.width,Math.floor((x+1)*sx)+mx),v0=Math.max(0,Math.floor(y*sy)-my),v1=Math.min(source.height,Math.floor((y+1)*sy)+my);
   for(let v=v0;v<v1&&hits<need;v++)for(let u=u0;u<u1;u++)if(own.has(nearest(v*source.width+u))&&++hits>=need)break;
   if(hits>=need){changes.push([p,rgba(e.color),e.material]);n++;}
  }
  entries.push({material:e.material,sourceRegion:e.sourceRegion,cells:n,evidencePixels:need,margin:[mx,my]});
 }
 // Decide on the placed lines first, then write, so one change never decides another.
 for(const [p,c] of changes)image.data.writeUInt32BE(c,p*4);
 return {version:1,rule:'object-color-lines',declared:entries,cells:changes.map(([p,c])=>[p,c])};
}
module.exports={assertObjectLines,applyObjectLines};
