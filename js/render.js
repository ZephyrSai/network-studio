// Scene rendering. One renderer serves the editor canvas, background pages, exports, print and thumbnails.
let RCTX=null; // context of the scene currently being drawn (for {{field}} substitution)

function layerOf(n,doc=S.doc){return doc.layers.find(l=>l.id===n.layer)||doc.layers[0]}
function itemVisible(n,ctx){const L=layerOf(n,ctx.doc);if(L&&L.visible===false)return false;if(ctx.print&&L&&L.print===false)return false;return true}
// Files that keep layers (Visio, AutoCAD, draw.io) get everything, each hidden layer switched off there too (`all`).
const exported=(n,ctx)=>ctx.all||itemVisible(n,ctx);
function makeCtx(page,{doc=S.doc,interactive=false,print=false,all=false,prefix='v',tag=false,fieldPage=null,lite=false}={}){
  const pageIndex=doc.pages.findIndex(p=>p.id===page.id),fg=doc.pages.filter(p=>!p.isBackground),fp=fieldPage||page;
  return{doc,page,fieldPage:fp,interactive,lite,print,all,prefix,tag,pageIndex,pageNumber:Math.max(1,fg.findIndex(p=>p.id===fp.id)+1),pageCount:fg.length,byId:new Map(page.items.map(n=>[n.id,n])),colors:colorMap(doc,page),bg:page.bg||'#ffffff',dim:interactive?S.filterFn:null,analysis:interactive?S.analysis:null}}

// ---------- {{field}} substitution ----------
function resolveLabel(owner,l,ctx=RCTX){
  const text=l.text??'';if(!text.includes('{{'))return text;ctx??=makeCtx(pg());const d=ctx.doc,p=ctx.fieldPage||ctx.page;
  return Core.fillFields(text,k=>{
    if(k==='date')return new Date().toLocaleDateString('en-GB');
    if(k.startsWith('doc.')){const key=k.slice(4);return key==='name'?d.name:d.meta?.[key]??''}
    if(k.startsWith('page.')){const key=k.slice(5);return key==='name'?p.name:key==='number'?ctx.pageNumber:key==='count'?ctx.pageCount:p[key]}
    if(!owner)return null;if(k==='type')return Shapes.nameOf(owner.type);if(k==='name')return owner.labels?.[0]&&owner.labels[0]!==l?resolveLabel(owner,owner.labels[0],ctx):owner.data?.hostname??'';
    if(k==='rackU'){const r=rackOf(owner,ctx.page);return r?Racks.isZeroU(owner)?Racks.position(r,owner):'U'+Shapes.rackU(r,owner):''}
    // rack units linked to a drawing device: {{asset}} is its name, {{asset.ip}} its data; plain {{ip}} falls back to it
    const asset=owner.ref&&d.pages.flatMap(x=>x.items).find(x=>x.id===owner.ref);
    if(k==='asset')return asset?(asset.labels?.[0]?.text||asset.data?.hostname||Shapes.nameOf(asset.type)).split('\n')[0]:'(device removed)';if(k.startsWith('asset.'))return asset?.data?.[k.slice(6)]??'';
    return owner.data?.[k]??asset?.data?.[k]??''})}
Core.setResolver((owner,l)=>resolveLabel(owner,l,RCTX));
// data lines shown under device names count as part of the label when routing around it
Conn.setLabelExtra(n=>{const d=(RCTX?.doc||S.doc)?.display,keys=shownFields(n,d);if(!keys.length||!Shapes.isDevice(n)||Shapes.rackItems[n.type])return 0;const k=keys.filter(f=>n.data?.[f]!==undefined&&String(n.data[f]).trim()!=='').length;return k?k*(n.labels[0].size*.84*1.22)+2:0});

// ---------- icon outlines: where connectors meet the drawing ----------
// Symbol icons are fitted ("meet") into the device box and often have padding, so a connector ending on the box edge
// looks like it stops short. Measure each icon's drawn outline once (per type and line width) and expose it to
// Core.portPoint, so connection points sit on the icon itself.
const glyphCache=new Map();let glyphHost=null;
function glyphFrac(type,sw){const key=type+'|'+sw;if(glyphCache.has(key))return glyphCache.get(key);let out=null;
  try{const s=Stencils?.shapes?.[type],tpl=s&&iconTemplate(type);if(tpl&&typeof document!=='undefined'){
    if(!glyphHost){glyphHost=document.createElementNS('http://www.w3.org/2000/svg','svg');glyphHost.setAttribute('style','position:absolute;left:-9999px;top:0;width:10px;height:10px;visibility:hidden;pointer-events:none');document.body.append(glyphHost)}
    const g=tpl.cloneNode(true);g.setAttribute('stroke-width',sw);glyphHost.replaceChildren(g);const bb=g.getBBox(),[vx,vy,vw,vh]=s.vb.split(/[\s,]+/).map(Number),pad=sw/2;
    if(bb.width>0&&bb.height>0)out={vb:[vx,vy,vw,vh],x:bb.x-pad,y:bb.y-pad,w:bb.width+2*pad,h:bb.height+2*pad}}}catch{}
  glyphCache.set(key,out);return out}
Core.setGlyph(n=>{if((n.display||'symbol')!=='symbol'||n.image||!Shapes.isDevice(n)||Shapes.rackItems[n.type]||n.type==='rack')return null;const f=glyphFrac(n.type,n.strokeWidth??2);if(!f)return null;
  const[vx,vy,vw,vh]=f.vb,k=Math.min(n.w/vw,n.h/vh),ox=(n.w-vw*k)/2,oy=(n.h-vh*k)/2,x=Math.max(0,ox+(f.x-vx)*k),y=Math.max(0,oy+(f.y-vy)*k);
  return{x,y,w:Math.min(n.w-x,f.w*k),h:Math.min(n.h-y,f.h*k)}});

// ---------- colour by data ("data graphics") ----------
function colorMap(doc,page){const key=doc.display?.colorBy;if(!key)return null;const map=new Map();
  if(key==='_category'){for(const[k,v]of Object.entries(Shapes.CATEGORY))map.set(k,v);return{key,map}}
  if(key==='vlan')for(const v of doc.vlans||[])if(v.color)map.set(String(v.id),v.color);
  if(key==='status')for(const[k,v]of Object.entries(Shapes.STATUS))map.set(k,v);
  for(const[k,v]of Object.entries(doc.display?.colorMap?.[key]||{}))map.set(k,v);
  const values=[...new Set(doc.pages.flatMap(p=>p.items).filter(n=>n.kind==='node').map(n=>String(n.data?.[key]??'')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  let i=0;for(const v of values)if(!map.has(v))map.set(v,Shapes.PALETTE[i++%Shapes.PALETTE.length]);return{key,map}}
function colorFor(n,ctx){const c=ctx.colors;if(!c||!Shapes.isDevice(n))return null;if(c.key==='_category')return c.map.get(Stencils?.shapes?.[n.type]?.cat)||null;const v=String(n.data?.[c.key]??'');return v?c.map.get(v)||null:'#cbd5e1'}

// ---------- icon templates (parsed once, cloned per render) ----------
const iconCache=new Map();
function iconTemplate(type){let t=iconCache.get(type);if(t)return t;const s=Stencils?.shapes?.[type];if(!s)return null;t=el('g');t.innerHTML=s.svg;iconCache.set(type,t);return t}

// stacking: by kind (zones at the back, links under devices) — or, on pages that keep it (Visio imports), the items' own order
function sceneOrder(list,page){if(page.stack==='doc')return list;const band=n=>n.kind==='zone'?0:n.kind==='node'&&n.type==='rack'?1:n.kind==='edge'?2:n.kind==='node'&&Shapes.rackItems[n.type]?3:4,area=n=>n.kind==='zone'?-(n.w*n.h):0;return list.map((n,i)=>[n,i]).sort((a,b)=>band(a[0])-band(b[0])||area(a[0])-area(b[0])||a[1]-b[1]).map(a=>a[0])}
function sceneBg(list,ctx){const zones=list.filter(n=>n.kind==='zone'&&n.fill&&n.fill!=='none').sort((a,b)=>a.w*a.h-b.w*b.h);ctx.bgAt=(x,y)=>{for(const z of zones)if(x>=z.x&&x<=z.x+z.w&&y>=z.y&&y<=z.y+z.h)return z.fill;return ctx.bg}}
function itemG(n,ctx,parent){const dim=ctx.dim&&!ctx.dim(n);return el('g',{'data-id':ctx.interactive||ctx.tag?n.id:null,opacity:dim?.16:n.opacity??null},parent)}
function drawItem(n,g,ctx,page,defs,before,d){
  if(n.kind==='edge')drawEdge(n,g,defs,ctx,before,d);
  else if(n.kind==='zone')drawZone(n,g,ctx);
  else if(n.kind==='node')drawNode(n,g,ctx);
  else if(n.kind==='text')drawTextItem(n,g,ctx);
  else if(n.kind==='table')drawTable(n,g,ctx);
  else if(n.kind==='legend')drawLegend(n,g,ctx,page);
  for(const l of n.labels||[])if(!Shapes.labelHidden(n,l))drawLabel(n,l,g,ctx);
  if(n.kind==='node'){drawDataLines(n,g,ctx);drawCount(n,g,ctx)}}
function drawScene(parent,page,ctx){
  RCTX=ctx;const list=page.items.filter(n=>exported(n,ctx)),ordered=sceneOrder(list,page),defs=el('defs',{},parent),style=ctx.doc.display?.jumpStyle||'arc',jumps=style==='none'?null:Conn.jumpIndex();sceneBg(list,ctx);
  for(const n of ordered){const g=itemG(n,ctx,parent);let path;if(n.kind==='edge'){Conn.placeLabels(n);path=Conn.path(n,jumps?jumps.near(n):[],style);jumps?.add(n)}drawItem(n,g,ctx,page,defs,null,path)}
  RCTX=null}

// ---------- the live canvas: only what changed is drawn again ----------
// Each item's drawing is kept with a signature of everything it depends on. A legend draws the page, a table its cells and {{fields}} other items, so those are always drawn.
const live={key:'',items:new Map()};
// colours and paint of a shape's picture, as drawNode and drawFace give them
function artPaint(n,ctx){const c=colorFor(n,ctx);if(Shapes.rackItems[n.type])return{fill:n.fill||'#e2e8f0',color:c||n.stroke||'#475569',sw:n.strokeWidth??2};const m=n.display||'symbol',solid=m==='tile'||m==='circle',a=c||n.stroke||'#2f5ea8';return{fill:solid?a:n.fill||'#fff',color:solid?'#ffffff':a,sw:n.strokeWidth??2}}
function liveSig(n,ctx,d){if(n.kind==='table'||n.kind==='legend'||n.target)return null;let bg='';for(const l of n.labels||[]){if(String(l.text??'').includes('{{'))return null;bg+=ctx.bgAt(l.x,l.y)+';'}
  const{image,...rest}=n,dim=ctx.dim&&!ctx.dim(n)?1:0;let more='';
  if(n.kind==='edge'){more=d+'|'+(ctx.analysis?.loads?.get(n.id)?.color||'')+'|'+Math.max(14,((n.strokeWidth||2)+6)*(S.view?.zoom||1));
    // the names at a link's ends sit clear of the device's own label
    for(const[k,t]of[['from',n.fromIf],['to',n.toIf]]){if(!t)continue;const a=n[k]&&ctx.byId.get(n[k].node),l=a?.labels?.[0];if(a)more+='|'+[a.x,a.y,a.w,a.h,l?.x,l?.y,l?.size,l?.text,l?.rotation].join()}}
  else if(n.type==='rack'){const all=ctx.page.items,inside=[...Racks.contents(n,all),...Racks.extras(n,all)];for(const it of inside)for(const l of it.labels||[])if(String(l.text??'').includes('{{'))return null;more=JSON.stringify(inside.map(it=>{const{image:_,...r}=it;return r}))+(colorFor(n,ctx)||'')}
  else if(n.kind==='node'){const s=Stencils.shapes[n.type];more=(colorFor(n,ctx)||'')+'|'+(s?s.vb+s.svg.length+'|'+Raster.stateOf(n,n.type,artPaint(n,ctx)):'')}
  return JSON.stringify(rest)+'|'+(image?image.length+image.slice(-24):'')+'|'+bg+'|'+dim+'|'+more}
function drawLive(parent,page,ctx){RCTX=ctx;const list=page.items.filter(n=>itemVisible(n,ctx)),d=ctx.doc,ordered=sceneOrder(list,page);sceneBg(list,ctx);
  const key=JSON.stringify([page.id,page.bg,page.stack,d.display,d.fields,d.layers,d.theme,d.linkStyles,document.documentElement.dataset.theme]);if(key!==live.key){parent.replaceChildren();live.items.clear();live.key=key}
  const style=d.display?.jumpStyle||'arc',jumps=style==='none'?null:Conn.jumpIndex(),next=[];
  for(const n of ordered){let path;if(n.kind==='edge'){Conn.placeLabels(n);path=Conn.path(n,jumps?jumps.near(n):[],style);jumps?.add(n)}const sig=liveSig(n,ctx,path),was=live.items.get(n.id);next.push({n,sig,path,keep:was&&sig!==null&&was.sig===sig?was:null})}
  // what changed or went comes out first, so what stays doesn't have to move
  const kept=new Set(next.filter(x=>x.keep).map(x=>x.keep.g));for(const[id,c]of live.items)if(!kept.has(c.g)){c.g.remove();live.items.delete(id)}
  let cur=parent.firstChild;for(const x of next){let g=x.keep?.g;if(!g){g=itemG(x.n,ctx);drawItem(x.n,g,ctx,page,g,null,x.path)}if(g===cur)cur=cur.nextSibling;else parent.insertBefore(g,cur);live.items.set(x.n.id,{sig:x.sig,g})}
  while(cur){const nx=cur.nextSibling;cur.remove();cur=nx}RCTX=null}

function hitRect(n,parent,ctx,x=0,y=0,w=n.w,h=n.h){if(ctx.interactive)el('rect',{x,y,width:w,height:h,fill:'transparent','data-id':n.id,'data-role':'object'},parent)}

function drawNode(n,g,ctx){
  const t=el('g',{transform:`translate(${n.x+n.w/2} ${n.y+n.h/2})${n.rotation?` rotate(${n.rotation})`:''}${n.flipX||n.flipY?` scale(${n.flipX?-1:1} ${n.flipY?-1:1})`:''} translate(${-n.w/2} ${-n.h/2})`},g);
  const kind=Shapes.kindOf(n.type),accent=colorFor(n,ctx)||n.stroke||'#2f5ea8',w=n.w,h=n.h;
  if(n.image){if(n.display==='card')el('rect',{x:0,y:0,width:w,height:h,rx:8,fill:n.fill||'#fff',stroke:accent,'stroke-width':1},t);el('image',{href:n.image,x:n.display==='card'?6:0,y:n.display==='card'?6:0,width:n.display==='card'?w-12:w,height:n.display==='card'?h-12:h,preserveAspectRatio:'xMidYMid meet'},t)}
  else if(kind==='basic'){const b=Shapes.basic[n.type];for(const p of b.paths(w,h))el('path',{d:p.d,fill:p.open||n.fill==='none'?'none':n.fill||'#fff',stroke:accent,'stroke-width':n.strokeWidth??1.75,'stroke-dasharray':n.dash||null,'stroke-linejoin':'round'},t)}
  else if(kind==='rack')Shapes.drawRack(n,t,Racks.contents(n,ctx.page.items),it=>resolveLabel(it,it.labels?.find(l=>l.view!=='rear')||{text:''},ctx),Racks.extras(n,ctx.page.items),{interactive:ctx.interactive});
  else if(kind==='rackitem')Shapes.drawFace({...n,stroke:colorFor(n,ctx)||n.stroke,_live:ctx.interactive,_lite:ctx.lite},t);
  else{
    const s=Stencils?.shapes?.[n.type],mode=n.display||'symbol';
    if(mode==='card')el('rect',{x:0,y:0,width:w,height:h,rx:Math.min(10,w*.15),fill:n.fill||'#fff',stroke:accent,'stroke-width':1.2,'stroke-opacity':.55},t);
    else if(mode==='tile')el('rect',{x:0,y:0,width:w,height:h,rx:Math.min(w,h)*.2,fill:accent},t);
    else if(mode==='circle')el('ellipse',{cx:w/2,cy:h/2,rx:w/2,ry:h/2,fill:accent},t);
    const inset=mode==='card'?.15:mode==='tile'?.16:mode==='circle'?.22:0,tpl=iconTemplate(n.type);
    if(tpl&&s){const box=el('svg',{x:w*inset,y:h*inset,width:w*(1-2*inset),height:h*(1-2*inset),viewBox:s.vb,preserveAspectRatio:'xMidYMid meet',overflow:'visible'},t);const solid=mode==='tile'||mode==='circle';if(ctx.lite&&Raster.isHeavy(n.type))Raster.plate(n.type,box);else if(!(ctx.interactive&&Raster.pick(n,n.type,artPaint(n,ctx),box))){const ig=tpl.cloneNode(true);ig.setAttribute('fill',solid?accent:n.fill||'#fff');ig.setAttribute('stroke','currentColor');ig.setAttribute('color',solid?'#ffffff':accent);ig.setAttribute('stroke-width',n.strokeWidth??2);ig.setAttribute('stroke-linecap','round');ig.setAttribute('stroke-linejoin','round');box.append(ig)}}
    else el('rect',{x:2,y:2,width:w-4,height:h-4,rx:6,fill:n.fill||'#fff',stroke:accent,'stroke-width':1.5,'stroke-dasharray':'4 3'},t);
    if(n.data?.status==='To remove'&&ctx.doc.display?.statusMarks!==false)el('path',{d:`M4 4L${w-4} ${h-4}M${w-4} 4L4 ${h-4}`,stroke:'#dc2626','stroke-width':2.5,'stroke-linecap':'round',opacity:.85},t);
  }
  if(n.data?.status==='Planned'&&ctx.doc.display?.statusMarks!==false&&kind==='device')el('rect',{x:-4,y:-4,width:w+8,height:h+8,rx:8,fill:'none',stroke:'#2563eb','stroke-width':1.2,'stroke-dasharray':'4 3'},t);
  // unfilled shapes (revision clouds, frames, open lines) are picked on their outline — with a fixed on-screen
  // tolerance — so what is inside them stays clickable; everything else on its box
  if(kind==='basic'&&ctx.interactive&&(n.fill==='none'||Shapes.basic[n.type].paths(w,h).every(q=>q.open)))for(const q of Shapes.basic[n.type].paths(w,h))el('path',{d:q.d,fill:'none',stroke:'transparent','stroke-width':14,'vector-effect':'non-scaling-stroke','pointer-events':'stroke','data-id':n.id,'data-role':'object'},t);
  else hitRect(n,t,ctx);
  // equipment seen in a rack's rear view picks (and drags) the unit itself
  if(kind==='rack'&&ctx.interactive&&Shapes.rackDims(n).rear!=null)for(const it of[...Racks.contents(n,ctx.page.items),...Racks.extras(n,ctx.page.items)])hitRect(it,t,ctx,Shapes.rearX(n,it),it.y-n.y)
  if(ctx.interactive&&n.url){const b=el('g',{transform:`translate(${n.x+n.w-4} ${n.y-2})`,'pointer-events':'none'},g);el('circle',{cx:0,cy:0,r:6.5,fill:'#fff',stroke:'#376be5'},b);el('path',{d:'M-2.5 1.5l5-5M-1 -3.5h3.5V0',stroke:'#376be5','stroke-width':1.3,fill:'none'},b)}
}
function rackOf(n,page){return Shapes.rackItems[n.type]?Racks.rackOf(n,page.items):null}

// Fields shown under a device label: the document-wide ones plus the device's own (Show on drawing).
function shownFields(n,display){const g=display?.fields||[],own=n.showFields;return own?.length?[...new Set([...g,...own])]:g}
// A shape that stands for several devices says so, unless its name already does.
function drawCount(n,g,ctx){const k=Core.countOf(n);if(k<2||Core.nameCount(n)===k||!Shapes.isDevice(n)||Shapes.rackItems[n.type])return;const b=Core.box(n),t='×'+k,size=11,w=Core.textWidth(t,size,true)+10,x=b.x+b.w-w*.45,y=b.y-6;
  el('rect',{x,y,width:w,height:17,rx:8.5,fill:'#334155',stroke:ctx.bg||'#ffffff','stroke-width':1.5,'pointer-events':'none'},g);const s=el('text',{x:x+w/2,y:y+12.5,'text-anchor':'middle','font-family':Core.FONT,'font-size':size,'font-weight':700,fill:'#ffffff','pointer-events':'none'},g);s.textContent=t}
function drawDataLines(n,g,ctx){
  const keys=shownFields(n,ctx.doc.display);if(!keys.length||!Shapes.isDevice(n)||Shapes.rackItems[n.type]||!n.labels?.length)return;
  const named=ctx.doc.display?.prefixFields,vals=keys.filter(k=>n.data?.[k]!==undefined&&n.data[k]!==null&&String(n.data[k]).trim()!=='').map(k=>named?`${ctx.doc.fields?.find(f=>f.key===k)?.label||k}: ${n.data[k]}`:n.data[k]);if(!vals.length)return;
  const l=n.labels[0],m=Core.labelMetrics(l,resolveLabel(n,l,ctx)),size=Math.max(7,l.size*.84),lh=size*1.22,y=l.y+m.top+m.h+size*.95;
  const hb=ctx.bgAt?ctx.bgAt(l.x,y):ctx.bg,dw=Math.max(...vals.map(v=>Core.textWidth(String(v),size))),dl=l.align==='start'?l.x:l.align==='end'?l.x-dw:l.x-dw/2;el('rect',{x:dl-2,y:y-size,width:dw+4,height:(vals.length-1)*lh+size*1.25,rx:2,fill:hb,'pointer-events':'none'},g);const t=el('text',{x:l.x,y,'text-anchor':l.align||'middle','font-family':Core.FONT,'font-size':size,fill:l.color||'#34465e','fill-opacity':.75,'pointer-events':'none'},g);
  vals.forEach((v,i)=>{const s=el('tspan',{x:l.x,dy:i?lh:0},t);s.textContent=String(v)})}

function drawZone(n,g,ctx){
  const r=n.rx??8,st=n.style||'plain',common={stroke:n.stroke,'stroke-width':n.strokeWidth??1.5,'stroke-dasharray':n.dash||null};
  if(st==='tab'){const tw=Math.min(n.w*.6,Math.max(120,Core.textWidth(resolveLabel(n,n.labels?.[0]||{text:''},ctx),15,true)+36)),th=30;el('path',{d:`M${n.x} ${n.y+th}V${n.y+6}Q${n.x} ${n.y} ${n.x+6} ${n.y}H${n.x+tw-8}L${n.x+tw+6} ${n.y+th}`,fill:n.headerFill||n.stroke,'fill-opacity':.22,...common},g);el('rect',{x:n.x,y:n.y+th,width:n.w,height:n.h-th,rx:4,fill:n.fill||'none',...common},g)}
  else{el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:r,fill:st==='outline'?'none':n.fill||'#eef4fb',...common},g);
    if(st==='header'){const hh=Math.min(36,n.h/3);el('path',{d:`M${n.x} ${n.y+hh}V${n.y+r}Q${n.x} ${n.y} ${n.x+r} ${n.y}H${n.x+n.w-r}Q${n.x+n.w} ${n.y} ${n.x+n.w} ${n.y+r}V${n.y+hh}Z`,fill:n.headerFill||n.stroke,'fill-opacity':n.headerFill?1:.3,stroke:'none'},g)}}
  if(ctx.interactive)el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:r,fill:'transparent',stroke:'transparent','stroke-width':10,'data-id':n.id,'data-role':'object'},g);
  if(n.showMeta!==false&&(n.data?.subnet||n.data?.vlan)){const t=el('text',{x:n.x+n.w-12,y:n.y+22,'text-anchor':'end','font-family':Core.FONT,'font-size':11,fill:n.labels?.[0]?.color||'#475569','fill-opacity':.8,'pointer-events':'none'},g);t.textContent=[n.data.vlan?'VLAN '+n.data.vlan:'',n.data.subnet||''].filter(Boolean).join(' · ')}
}

function drawTextItem(n,g,ctx){
  if(n.target){const tgt=ctx.byId.get(n.target);if(tgt&&(itemVisible(tgt,ctx)||ctx.all&&tgt.layer===n.layer)){const c=[n.x+n.w/2,n.y+n.h/2],tb=Core.box(tgt),tc=[tb.x+tb.w/2,tb.y+tb.h/2];const a=Conn.boundaryPoint({...n,display:''},tc),b=Conn.boundaryPoint(tgt,c);el('path',{d:`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`,stroke:n.stroke||'#64748b','stroke-width':1.3,fill:'none'},g);el('circle',{cx:b[0],cy:b[1],r:3,fill:n.stroke||'#64748b'},g)}}
  if(n.fill||n.stroke)el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:n.rx??6,fill:n.fill||'none',stroke:n.stroke||'none','stroke-width':n.strokeWidth??1,'stroke-dasharray':n.dash||null},g);
  hitRect(n,g,ctx,n.x,n.y)}

function tableLayout(n){n.w=n.cols.reduce((a,b)=>a+b,0);n.h=Math.max(1,n.rows.length)*n.rowH}
function fitText(s,size,max,bold){if(Core.textWidth(s,size,bold)<=max)return s;let lo=0,hi=s.length;while(lo<hi){const mid=(lo+hi+1)>>1;if(Core.textWidth(s.slice(0,mid)+'…',size,bold)<=max)lo=mid;else hi=mid-1}return s.slice(0,lo)+'…'}
function drawTable(n,g,ctx){
  tableLayout(n);const s=n.stroke||'#94a3b8',size=n.size||11;el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,fill:n.fill||'#fff',stroke:s,'stroke-width':1},g);
  n.rows.forEach((row,r)=>{const y=n.y+r*n.rowH,head=n.header!==false&&r===0;if(head)el('rect',{x:n.x,y,width:n.w,height:n.rowH,fill:n.headerFill||'#eef2f7'},g);if(r)el('line',{x1:n.x,y1:y,x2:n.x+n.w,y2:y,stroke:s,'stroke-width':.7},g);
    let x=n.x;n.cols.forEach((cw,c)=>{if(c)el('line',{x1:x,y1:n.y,x2:x,y2:n.y+n.h,stroke:s,'stroke-width':.7},g);const v=resolveLabel(null,{text:String(row[c]??'')},ctx),t=el('text',{x:x+6,y:y+n.rowH/2+size*.36,'font-family':Core.FONT,'font-size':size,'font-weight':head||(n.boldFirstCol&&c===0)?650:400,fill:n.color||'#1e293b','pointer-events':'none'},g);t.textContent=fitText(v,size,cw-10,head);x+=cw})});
  if(ctx.interactive){el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,fill:'transparent','data-id':n.id,'data-role':'object'},g)}}

// Rough colour names for legend rows that need telling apart.
const COLOUR_NAMES=[['black','#111827'],['grey','#64748b'],['silver','#cbd5e1'],['white','#ffffff'],['red','#dc2626'],['orange','#ea580c'],['amber','#d97706'],['yellow','#eab308'],['lime','#65a30d'],['green','#16a34a'],['teal','#0d9488'],['cyan','#0891b2'],['blue','#2563eb'],['navy','#1e3a8a'],['indigo','#4f46e5'],['purple','#7c3aed'],['pink','#db2777'],['brown','#92400e']];
function colourName(c){const m=/^#?([0-9a-f]{6})$/i.exec(String(c||'').trim());if(!m)return String(c||'');const v=parseInt(m[1],16),rgb=[v>>16,v>>8&255,v&255];let best='',bd=1e9;for(const[n,h]of COLOUR_NAMES){const w=parseInt(h.slice(1),16),d=(rgb[0]-(w>>16))**2+(rgb[1]-(w>>8&255))**2+(rgb[2]-(w&255))**2;if(d<bd){bd=d;best=n}}return best}
function legendRows(n,page,ctx){
  const rows=[],count=new Map(),sample=new Map(),links=new Map(),src=n.scope==='doc'?ctx.doc.pages.filter(p=>!p.isBackground).flatMap(p=>p.items):page.items,items=src.filter(i=>itemVisible(i,ctx));
  if(n.devices!==false)for(const i of items)if(i.kind==='node'&&Shapes.isDevice(i)&&i.type!=='image'){const k=i.type;count.set(k,(count.get(k)||0)+1);if(!sample.has(k))sample.set(k,i)}
  if(n.links!==false)for(const i of items)if(i.kind==='edge'){const look=i.stroke+'|'+(i.dash||'')+'|'+(i.strokeWidth||2)+'|'+(i.double?1:0),k=(Shapes.linkTypes[i.linkType]?i.linkType:'_')+'#'+look;const e=links.get(k)||{n:0,e:i};e.n++;links.set(k,e)}
  for(const[k,c]of[...count].sort((a,b)=>Shapes.nameOf(a[0]).localeCompare(Shapes.nameOf(b[0]))))rows.push({kind:'device',key:'device:'+k,type:k,text:ctx.doc.typeStyles?.[k]?.label||Shapes.nameOf(k),count:c,sample:sample.get(k)});
  // one row per look: if links of one type are styled differently, each look gets its own row (the legend never lies)
  const byType=new Map();for(const[k,v]of links){const t=k.split('#')[0];if(!byType.has(t))byType.set(t,[]);byType.get(t).push([k,v])}
  for(const[t,list]of byType){list.sort((a,b)=>b[1].n-a[1].n);const lt=Shapes.linkTypes[t],base=ctx.doc.linkStyles?.[t]?.label||lt?.short||lt?.name||'Connector';
    list.forEach(([k,v],i)=>{const e=v.e,others=list.filter((_,j)=>j!==i).map(([,o])=>o.e),cn=colourName(e.stroke),sameName=others.some(o=>colourName(o.stroke)===cn&&o.stroke!==e.stroke),sameLook=others.some(o=>o.stroke===e.stroke&&(o.dash||'')===(e.dash||''));
      const extra=i===0?'':' ('+[sameName?e.stroke:cn,e.dash?'dashed':'',sameLook?(e.strokeWidth||2)+' px':'',e.double?'double':''].filter(Boolean).join(', ')+')';rows.push({kind:'link',key:'link:'+k,edge:e,text:base+extra,count:v.n})})}
  if(n.zones)for(const z of items.filter(i=>i.kind==='zone'&&i.fill&&i.fill!=='none'&&!i.pin))rows.push({kind:'zone',key:'zone:'+z.id,zone:z,text:(resolveLabel(z,z.labels?.[0]||{text:''},ctx)||'Zone').replace(/\n/g,' ')+(z.data?.vlan?' · VLAN '+z.data.vlan:'')});
  if(n.status!==false&&ctx.doc.display?.statusMarks!==false){const st=new Set(items.filter(i=>i.kind==='node').map(i=>i.data?.status));if(st.has('Planned'))rows.push({kind:'mark',key:'mark:planned',mark:'planned',text:'Planned'});if(st.has('To remove'))rows.push({kind:'mark',key:'mark:remove',mark:'remove',text:'To be removed'})}
  if(n.colors!==false&&ctx.colors&&ctx.colors.key!=='_category'){const used=new Set(ctx.doc.pages.flatMap(p=>p.items).map(i=>String(i.data?.[ctx.colors.key]??'')));for(const[k,v]of ctx.colors.map)if(used.has(k))rows.push({kind:'swatch',key:'swatch:'+ctx.colors.key+'='+k,color:v,text:(ctx.doc.fields.find(f=>f.key===ctx.colors.key)?.label||ctx.colors.key)+': '+k})}
  return rows}
// Legend layout: rows flow into columns of maxRows; each column is as wide as its longest entry.
function legendMeasure(n,page,ctx){const rows=legendRows(n,page,ctx),size=11.5,rh=22,counts=n.counts!==false;
  const layout=per=>{const cols=Math.max(1,Math.ceil(rows.length/per)),inCol=Math.ceil(rows.length/cols)||1,colX=[],colW=[];for(let c=0;c<cols;c++){const part=rows.slice(c*inCol,(c+1)*inCol);colW.push(Math.max(120,...part.map(r=>Core.textWidth(r.text,size)+(counts&&r.count?Core.textWidth(' ×'+r.count,size)+14:0)+64)));colX.push(c?colX[c-1]+colW[c-1]:0)}return{inCol,colX,colW,w:colX.at(-1)+colW.at(-1)+12}};
  // a pinned legend wraps into taller columns rather than run under a title block on the same edge
  let per=Math.max(3,n.maxRows||8),L=layout(per);const avail=typeof Constraints!=='undefined'&&n.pin?Constraints.availableWidth(page,ctx.doc,n):Infinity;while(L.w>avail&&per<rows.length){per++;L=layout(per)}
  const titleW=Core.textWidth(n.title||'LEGEND',13,true)+30;n.w=Math.max(n.minW||0,titleW,L.w);n.h=40+L.inCol*rh+6;return{rows,size,rh,counts,inCol:L.inCol,colX:L.colX,colW:L.colW}}
function drawLegend(n,g,ctx,page){
  const{rows,size,rh,counts,inCol,colX,colW}=legendMeasure(n,page,ctx),hits=[];
  el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:6,fill:n.fill||ctx.bg,stroke:n.stroke||'#a2b2c6','stroke-width':1},g);
  const title=el('text',{x:n.x+14,y:n.y+24,'font-family':Core.FONT,'font-size':13,'font-weight':700,fill:n.color||'#34465e','letter-spacing':.6},g);title.textContent=n.title||'LEGEND';
  rows.forEach((r,i)=>{const col=Math.floor(i/inCol),x0=n.x+6+colX[col],cw=colW[col],y=n.y+36+(i%inCol)*rh,cy=y+rh/2;
    if(col&&i%inCol===0)el('line',{x1:x0-2,y1:n.y+38,x2:x0-2,y2:n.y+n.h-8,stroke:n.stroke||'#a2b2c6','stroke-opacity':.45},g);
    if(r.kind==='device'){const s=r.sample,holder=el('g',{transform:`translate(${x0+8} ${y+1})`},g);holder.innerHTML=Shapes.iconSvg(r.type,{size:26,display:s?.display==='card'?'symbol':s?.display||'symbol',accent:(s&&colorFor(s,ctx))||s?.stroke||'#2f5ea8',fill:s?.fill&&s.fill!=='none'?s.fill:ctx.bg})}
    else if(r.kind==='zone')el('rect',{x:x0+12,y:cy-7,width:24,height:14,rx:3,fill:r.zone.fill,stroke:r.zone.stroke,'stroke-dasharray':r.zone.dash?'3 2':null},g);
    else if(r.kind==='mark'){el('rect',{x:x0+14,y:cy-8,width:20,height:16,rx:3,fill:'none',stroke:r.mark==='planned'?'#2563eb':'#94a3b8','stroke-dasharray':r.mark==='planned'?'3 2':null},g);if(r.mark==='remove')el('path',{d:`M${x0+17} ${cy-5}l14 10m0 -10l-14 10`,stroke:'#dc2626','stroke-width':1.8},g)}
    else if(r.kind==='link'){const e=r.edge,d=`M${x0+8} ${cy}H${x0+40}`;if(e.double){el('path',{d,stroke:e.stroke,'stroke-width':(e.strokeWidth||2)*2.6},g);el('path',{d,stroke:ctx.bg,'stroke-width':(e.strokeWidth||2)*1.05},g)}else el('path',{d,stroke:e.stroke,'stroke-width':e.strokeWidth||2,'stroke-dasharray':e.dash||null},g)}
    else el('rect',{x:x0+12,y:cy-6,width:22,height:12,rx:3,fill:r.color},g);
    const t=el('text',{x:x0+50,y:cy+4,'font-family':Core.FONT,'font-size':size,fill:n.color||'#34465e'},g);t.textContent=r.text;
    if(counts&&r.count){const c=el('text',{x:x0+cw-10,y:cy+4,'text-anchor':'end','font-family':Core.FONT,'font-size':size-1,fill:n.color||'#34465e','fill-opacity':.55},g);c.textContent='×'+r.count}
    if(ctx.interactive&&r.key&&r.kind!=='mark')hits.push({x:x0+2,y,w:cw-4,key:r.key,tip:`Double-click to restyle ${r.kind==='link'?'every link like this':r.kind==='device'?'every '+r.text:r.kind==='zone'?'this zone':'this colour'}`})});
  if(ctx.interactive){el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,fill:'transparent','data-id':n.id,'data-role':'object'},g);
    // rows on top: still select / drag the legend, and double-click restyles the row
    for(const h of hits)el('title',{},el('rect',{x:h.x,y:h.y,width:h.w,height:rh,rx:4,class:'lgRow','data-id':n.id,'data-role':'object','data-legend-row':h.key},g)).textContent=h.tip}}

function markerDef(e,type,side,defs,ctx,color){if(!type||type==='none')return null;const id=`${ctx.prefix}-m-${e.id}-${side}`,m=el('marker',{id,viewBox:'-8 -6 12 12',refX:0,refY:0,markerWidth:7,markerHeight:7,markerUnits:'strokeWidth',orient:'auto-start-reverse',overflow:'visible'},defs);
  if(type==='dot')el('circle',{cx:-2,cy:0,r:3.2,fill:color},m);else if(type==='circle')el('circle',{cx:-3,cy:0,r:3,fill:ctx.bg,stroke:color,'stroke-width':1.3},m);else if(type==='diamond')el('path',{d:'M0 0L-4 -3L-8 0L-4 3Z',fill:color},m);else if(type==='openArrow')el('path',{d:'M-7 -4L0 0L-7 4',fill:'none',stroke:color,'stroke-width':1.4},m);else if(type==='bar')el('path',{d:'M-1 -4.5V4.5',stroke:color,'stroke-width':1.6},m);else el('path',{d:'M1 0L-7 -4L-7 4Z',fill:color},m);return`url(#${id})`}
function drawEdge(e,g,defs,ctx,before,path){
  const d=path??Conn.path(e,before,ctx.doc.display?.jumpStyle||'arc'),w=e.strokeWidth||2,load=ctx.analysis?.loads?.get(e.id),color=load?load.color:e.stroke||'#4a6fa5';
  // pick tolerance stays ~14 px on screen at any zoom
  if(ctx.interactive)el('path',{d,fill:'none',stroke:'transparent','stroke-width':Math.max(14,(w+6)*(S.view?.zoom||1)),'vector-effect':'non-scaling-stroke','pointer-events':'stroke','data-id':e.id,'data-role':'edge'},g);
  const ms=markerDef(e,e.startMarker,'s',defs,ctx,color),me=markerDef(e,e.endMarker,'e',defs,ctx,color);
  if(e.double){el('path',{d,fill:'none',stroke:color,'stroke-width':w*2.6,'stroke-linejoin':'round','pointer-events':'none'},g);el('path',{d,fill:'none',stroke:ctx.bg,'stroke-width':w*1.05,'stroke-linejoin':'round','pointer-events':'none'},g);if(ms||me)el('path',{d,fill:'none',stroke:'transparent','stroke-width':w*1.6,'marker-start':ms,'marker-end':me,'pointer-events':'none'},g)}
  else el('path',{d,fill:'none',stroke:color,'stroke-width':w,'stroke-dasharray':e.dash||null,'stroke-linejoin':'round','stroke-linecap':e.dash?'butt':'round','marker-start':ms,'marker-end':me,'pointer-events':'none'},g);
  if(ctx.doc.display?.showIfLabels!==false)for(const[key,txt]of[['from',e.fromIf],['to',e.toIf]]){if(!txt)continue;const att=e[key]&&ctx.byId.get(e[key].node);let off=18;if(att?.labels?.[0]){const end=key==='from'?e.points[0]:e.points.at(-1),l0=att.labels[0];if(l0.y>att.y+att.h&&end[1]>=att.y+att.h-1){const lm=Core.labelMetrics(l0,resolveLabel(att,l0,ctx));off=Math.max(off,l0.y+lm.top+lm.h-(att.y+att.h)+16)}}const p=Conn.endLabelPos(e,key,off,att?Core.center(att):null);if(!p)continue;const t=el('text',{x:p.x,y:p.y,'text-anchor':p.anchor,'font-family':Core.FONT,'font-size':9,fill:ctx.doc.theme==='noc'||ctx.doc.theme==='blueprint'?'#e2e8f0':'#334155',stroke:ctx.bg,'stroke-width':3,'paint-order':'stroke','stroke-linejoin':'round','pointer-events':'none'},g);t.textContent=txt}
}

function drawLabel(owner,l,parent,ctx){
  const text=resolveLabel(owner,l,ctx);if(!text&&!ctx.interactive)return;const m=Core.labelMetrics(l,text||' ');
  const g=el('g',{transform:l.rotation?`rotate(${l.rotation} ${l.x} ${l.y})`:null,'data-id':ctx.interactive?owner.id:null,'data-role':ctx.interactive?'label':null,'data-label':ctx.interactive||ctx.tag?l.id:null,cursor:ctx.interactive?'move':null},parent);
  if(l.background)el('rect',{x:l.x+m.left-4,y:l.y+m.top-3,width:m.w+8,height:m.h+6,rx:3,fill:l.bgColor||ctx.bg,'fill-opacity':.94},g);
  // an empty label stays clickable (double-click to type) — except on rack equipment, where it would hide the unit's own grip
  else if(ctx.interactive&&!text&&!Shapes.rackItems[owner?.type])el('rect',{x:l.x-20,y:l.y-l.size,width:40,height:l.size*1.3,fill:'transparent'},g);
  // a name over a unit's own picture stays readable on a light pill
  else if(text&&Shapes.rackItems[owner?.type]?.face==='art')el('rect',{x:l.x+m.left-3,y:l.y+m.top-1.5,width:m.w+6,height:m.h+3,rx:2.5,fill:'#f8fafc','fill-opacity':.92,stroke:'#475569','stroke-opacity':.35,'stroke-width':.5},g);
  const halo=!l.background&&l.halo!==false&&owner&&(owner.kind==='node'||owner.kind==='edge')&&!Shapes.rackItems[owner.type]&&!(owner.kind==='node'&&Shapes.kindOf(owner.type)==='basic')?(ctx.bgAt?ctx.bgAt(l.x,l.y):ctx.bg):null;
  if(halo&&text)el('rect',{x:l.x+m.left-2,y:l.y+m.top-1,width:m.w+4,height:m.h+2,rx:2,fill:halo},g);
  const t=el('text',{x:l.x,y:l.y,'text-anchor':l.align||'middle','font-family':l.font||Core.FONT,'font-size':l.size,'font-weight':l.bold?650:null,'font-style':l.italic?'italic':null,'text-decoration':l.underline?'underline':null,fill:l.color||'#34465e'},g);
  m.lines.forEach((line,i)=>{const s=el('tspan',{x:l.x,dy:i?m.lh:null},t);s.textContent=line||' '})}

// ---------- standalone SVG (export, print, thumbnails) ----------
function sceneSvg(page,{doc=S.doc,print=true,pad=15,area=null,prefix='o',lite=false}={}){
  const root=document.createElementNS(NS,'svg');root.setAttribute('xmlns',NS);
  const ctx=makeCtx(page,{doc,print,prefix,lite}),bgSrc=page.background&&doc.pages.find(p=>p.id===page.background),bgPage=bgSrc&&bgSrc!==page?Constraints.bgView(bgSrc,page):null;
  RCTX=ctx;for(const n of page.items)if(n.kind==='legend')legendMeasure(n,page,ctx);RCTX=null;
  const all=[...page.items,...(bgPage?bgPage.items:[])].filter(n=>itemVisible(n,ctx));
  const b=area||(all.length?Core.bounds(all,true):{x:0,y:0,...Core.pageSize(page)});const vb=[b.x-pad,b.y-pad,b.w+pad*2,b.h+pad*2];
  root.setAttribute('viewBox',vb.map(v=>+v.toFixed(2)).join(' '));root.setAttribute('width',+vb[2].toFixed(2));root.setAttribute('height',+vb[3].toFixed(2));
  el('rect',{x:vb[0],y:vb[1],width:vb[2],height:vb[3],fill:page.bg||'#fff'},root);
  if(bgPage)drawScene(el('g',{},root),bgPage,makeCtx(bgPage,{doc,print,prefix:prefix+'b',fieldPage:page,lite}));
  drawScene(el('g',{},root),page,ctx);return root}

// ---------- editor canvas ----------
const need={scene:true,page:true,overlay:true,panel:true,rulers:false};let frame=0,frameTimer=0,settleTimer=0,viewSize=null,rulerDims=null,pageSig='',rulerSig='',rulerInk=null;
// rAF pauses in background tabs, so a timer backs it up
function render(part){if(part)need[part]=true;else{need.scene=need.page=need.overlay=need.panel=true}if(!frame){frame=requestAnimationFrame(renderNow);frameTimer=setTimeout(renderNow,150)}}
function renderNow(){
  cancelAnimationFrame(frame);clearTimeout(frameTimer);frame=0;const svg=$('canvas');if(!svg||!S.doc)return;if(!Number.isFinite(S.view.x+S.view.y+S.view.zoom)){if(!(S.view.zoom>0&&S.view.zoom<=ZOOM.max))S.view.zoom=1;clampView()}
  // sizes are read here, before anything below dirties the layout: reading them later would force the browser to lay out the whole drawing, mid-frame
  const cw=svg.clientWidth||800,ch=svg.clientHeight||600,z=S.view.zoom,rx=$('rulerX'),ry=$('rulerY');viewSize=[cw,ch];rulerDims=S.prefs.rulers&&rx&&ry&&!rx.hidden&&!ry.hidden?{x:[rx.clientWidth,rx.clientHeight],y:[ry.clientWidth,ry.clientHeight]}:null;
  // setting it, even to the same value, makes the browser lay out and repaint every shape
  const vb=`${S.view.x} ${S.view.y} ${cw/z} ${ch/z}`;if(svg.getAttribute('viewBox')!==vb){svg.setAttribute('viewBox',vb);Raster.touched();clearTimeout(settleTimer);settleTimer=setTimeout(settle,240)}
  // zooming only needs the page sheet (grid density, hairlines) and the overlay — not every shape
  if(need.scene||need.page)drawPageLayer(z);
  if(need.scene){
    Conn.sync(items(),{pageId:pg().id});const world=$('scene'),bgl=$('bgLayer');
    const bgPage=pg().background&&S.doc.pages.find(p=>p.id===pg().background),v=bgPage&&bgPage!==pg()?Constraints.bgView(bgPage,pg()):null,bgSig=v?JSON.stringify([pg().id,pg().name,v,S.doc.display,S.doc.layers,S.doc.theme]):'';
    if(bgSig!==live.bg||bgSig.includes('{{')||v&&(S.doc.display?.colorBy||v.items.some(n=>n.kind==='legend'||n.kind==='table'))){bgl.replaceChildren();if(v)drawScene(el('g',{opacity:.9},bgl),v,makeCtx(v,{prefix:'bg',fieldPage:pg()}));live.bg=bgSig}
    drawLive(world,pg(),makeCtx(pg(),{interactive:true}));scheduleMinimap();
  }
  if(need.scene||need.page||need.overlay||need.panel||!need.rulers)renderOverlay();
  renderRulers();updateMinimapView();
  if(need.panel){updatePanel();renderChrome()}
  rulerDims=null;need.scene=need.page=need.overlay=need.panel=need.rulers=false}
// once the view has rested: detailed pictures now large on screen go back to vectors, and the ones far off to images
function settle(){if(S.drag||S.dragSymbol){settleTimer=setTimeout(settle,240);return}render('scene')}
function drawPageLayer(z){const pl=$('pageLayer'),b=Core.pageSize(pg()),m=pg().margin*Core.PX,dark=document.documentElement.dataset.theme==='dark',sig=[z,b.w,b.h,m,dark,pg().bg,S.prefs.grid,gridStep(),S.prefs.guides,JSON.stringify(pg().guideLines||[])].join('|');if(sig===pageSig&&pl.firstChild)return;pageSig=sig;pl.replaceChildren();
    el('rect',{x:-50000,y:-50000,width:100000,height:100000,fill:'transparent','data-role':'background'},pl);
    el('rect',{x:4,y:5,width:b.w,height:b.h,fill:dark?'#00000055':'#c9d3e055','pointer-events':'none'},pl);
    el('rect',{x:0,y:0,width:b.w,height:b.h,fill:pg().bg||'#fff','data-role':'background'},pl);
    if(S.prefs.grid){const step=gridStep(),k=step*z<7?5:1,gs=step*k,p=el('pattern',{id:'gridPattern',width:gs,height:gs,patternUnits:'userSpaceOnUse'},el('defs',{},pl));const light=isDarkColor(pg().bg);el('path',{d:`M${gs} 0H0V${gs}`,fill:'none',stroke:light?'#ffffff':'#3b5b8c','stroke-opacity':light?.08:.09,'stroke-width':1/z},p);el('rect',{x:0,y:0,width:b.w,height:b.h,fill:'url(#gridPattern)','pointer-events':'none'},pl)}
    el('rect',{x:m,y:m,width:b.w-2*m,height:b.h-2*m,fill:'none',stroke:'#93a9c6','stroke-opacity':.7,'stroke-dasharray':'5 5','stroke-width':1/z,'pointer-events':'none'},pl);
    if(S.prefs.guides)for(const gl of pg().guideLines||[])el('line',{x1:gl.axis==='x'?gl.pos:-5000,y1:gl.axis==='y'?gl.pos:-5000,x2:gl.axis==='x'?gl.pos:5000,y2:gl.axis==='y'?gl.pos:5000,stroke:'#9b70c6','stroke-width':1.2/z,'stroke-dasharray':`${8/z} ${5/z}`,'data-role':'guide','data-guide':gl.id,cursor:gl.axis==='x'?'ew-resize':'ns-resize'},pl);
}
const isDarkColor=c=>{const m=/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(c||'#fff');if(!m)return false;const[r,g,b]=m.slice(1).map(h=>parseInt(h,16));return(r*299+g*587+b*114)/1000<110};
const gridStep=()=>Math.max(1,+S.prefs.gridStep||10);

// ---------- overlay: selection, handles, previews ----------
function renderOverlay(){
  const o=$('overlay');o.replaceChildren();const z=S.view.zoom,hs=8/z,sw=1/z,blue='#3774e8';
  // analysis overlays
  const A=S.analysis;
  if(A){for(const id of A.edges||[]){const e=find(id);if(e)el('path',{d:Conn.path(e),fill:'none',stroke:A.color||'#16a34a','stroke-width':(e.strokeWidth||2)+8/z,'stroke-opacity':.35,'stroke-linecap':'round','pointer-events':'none'},o)}
    for(const id of A.nodes||[]){const n=find(id);if(n){const b=Core.box(n);el('rect',{x:b.x-6/z,y:b.y-6/z,width:b.w+12/z,height:b.h+12/z,rx:8/z,fill:A.color||'#16a34a','fill-opacity':.12,stroke:A.color||'#16a34a','stroke-width':2/z,'pointer-events':'none'},o)}}
    if(A.loads)for(const[id,L]of A.loads){const e=find(id);if(!e)continue;const q=Conn.pointAt(e,.5),txt=L.text,w=Core.textWidth(txt,10.5)/1+12;const g=el('g',{transform:`translate(${q[0]} ${q[1]}) scale(${1/z})`,'pointer-events':'none'},o);el('rect',{x:-w/2,y:-9,width:w,height:18,rx:9,fill:L.color},g);const t=el('text',{x:0,y:4,'text-anchor':'middle','font-size':10.5,'font-family':Core.FONT,fill:'#fff','font-weight':650},g);t.textContent=txt}}
  if(S.dropGhost?.slot)drawRackSlot(S.dropGhost,o,z);
  else if(S.dropGhost){const g=S.dropGhost;el('rect',{x:g.x,y:g.y,width:g.w,height:g.h,rx:6/z,fill:blue,'fill-opacity':.07,stroke:blue,'stroke-width':1.5/z,'stroke-dasharray':`${6/z} ${4/z}`,'pointer-events':'none'},o);const t=el('text',{x:g.x+4/z,y:g.y-7/z,fill:blue,'font-size':12/z,'font-family':Core.FONT,'font-weight':600,'pointer-events':'none'},o);t.textContent=`${g.label} · ${Math.round(g.w/Core.PX)} × ${Math.round(g.h/Core.PX)} mm`}
  for(const id of S.highlights){const n=find(id);if(n){const b=Core.bounds([n],n.kind!=='edge');el('rect',{x:b.x-5/z,y:b.y-5/z,width:b.w+10/z,height:b.h+10/z,rx:4/z,fill:'#f59e0b','fill-opacity':.12,stroke:'#f59e0b','stroke-width':2/z,'pointer-events':'none'},o)}}
  // broken endpoints
  const byIdAll=new Map(items().map(n=>[n.id,n]));for(const e of items())if(e.kind==='edge')for(const k of['from','to'])if(e[k]&&!Conn.resolveEnd(e,k,byIdAll)){const p=k==='from'?e.points[0]:e.points.at(-1);el('circle',{cx:p[0],cy:p[1],r:5/z,fill:'#fff4e6',stroke:'#e49a25','stroke-width':2/z,'pointer-events':'none'},o)}
  // hover preview: outline what a click would select
  const hi=!S.drag&&S.mode==='select'&&S.hoverItem&&!S.selected.has(S.hoverItem)&&find(S.hoverItem);
  if(hi){const st={fill:'none',stroke:blue,'stroke-opacity':.55,'pointer-events':'none'};
    if(hi.kind==='edge')el('path',{...st,d:Conn.path(hi),'stroke-width':(hi.strokeWidth||2)+5/z,'stroke-opacity':.28,'stroke-linecap':'round'},o);
    else if(hi.kind==='node'&&Shapes.basic[hi.type]&&(hi.fill==='none')){const g2=el('g',{transform:`translate(${hi.x} ${hi.y})`},o);for(const q of Shapes.basic[hi.type].paths(hi.w,hi.h))el('path',{...st,d:q.d,'stroke-width':4/z,'stroke-opacity':.35},g2)}
    else if(hi.kind!=='node'){const b=Core.box(hi);el('rect',{...st,x:b.x-3/z,y:b.y-3/z,width:b.w+6/z,height:b.h+6/z,rx:4/z,'stroke-width':1.5/z,'stroke-dasharray':`${5/z} ${3/z}`},o)}}
  // hover
  const hov=S.hoverId&&find(S.hoverId);
  if(hov&&!S.drag&&hov.kind==='node'&&!isLocked(hov)&&['select','connect','port'].includes(S.mode)&&!S.reviewMode){const b=Core.box(hov);el('rect',{x:b.x-3/z,y:b.y-3/z,width:b.w+6/z,height:b.h+6/z,rx:4/z,fill:'none',stroke:blue,'stroke-opacity':.45,'stroke-width':sw,'pointer-events':'none'},o);
    if(S.mode==='select'&&!S.selected.has(hov.id)||S.mode==='select'&&S.selected.size===1)drawPorts(hov,o,z,false,true);
    if(S.mode==='select'&&S.prefs.autoConnect&&Shapes.kindOf(hov.type)==='device')drawAutoArrows(hov,o,z)}
  if(S.mode==='connect'||S.mode==='port'||S.drag?.kind==='bend'||S.drag?.kind==='connect')for(const n of items())if(n.kind==='node'&&itemVisible(n,{doc:S.doc})&&!isLocked(n))drawPorts(n,o,z);
  // selection
  const sel=picked();
  if(sel.length){
    // the first selected item is the primary one (Align ▸ relative to first selected, Same size): a stronger outline
    if(sel.length>1){const prim=[...S.selected][0];for(const n of sel){const pr=n.id===prim;if(n.kind==='edge')el('path',{d:Conn.path(n),fill:'none',stroke:blue,'stroke-width':(n.strokeWidth||2)+(pr?5:3)/z,'stroke-opacity':pr?.5:.35,'pointer-events':'none'},o);else{const b=Core.box(n);el('rect',{x:b.x-(pr?2:0)/z,y:b.y-(pr?2:0)/z,width:b.w+(pr?4:0)/z,height:b.h+(pr?4:0)/z,fill:'none',stroke:pr?'#c026d3':blue,'stroke-opacity':pr?.85:.6,'stroke-width':(pr?2:1)*sw,'pointer-events':'none'},o)}}}
    if(sel.length===1&&sel[0].kind==='edge'&&!S.reviewMode)drawEdgeHandles(sel[0],o,z);
    else if(sel.length===1&&sel[0].kind==='edge')el('path',{d:Conn.path(sel[0]),fill:'none',stroke:blue,'stroke-width':(sel[0].strokeWidth||2)+3/z,'stroke-opacity':.25,'pointer-events':'none'},o);
    else{const b=Core.bounds(sel);el('rect',{x:b.x-4/z,y:b.y-4/z,width:b.w+8/z,height:b.h+8/z,fill:'none',stroke:blue,'stroke-dasharray':`${4/z} ${3/z}`,'stroke-width':sw,'pointer-events':'none'},o);
      // racks and rack units take their size from U counts (inspector / right-click), never from handles
      const ed=editable(),rackish=sel.some(x=>x.type==='rack'||Shapes.rackItems[x.type]);if(ed.length===sel.length&&!S.drag&&!rackish&&!S.reviewMode){for(const[hx,hy]of[[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5]]){if((hx===.5&&b.w*z<44)||(hy===.5&&b.h*z<44))continue;el('rect',{x:b.x+b.w*hx-hs/2,y:b.y+b.h*hy-hs/2,width:hs,height:hs,rx:1.5/z,fill:'#fff',stroke:blue,'stroke-width':1.2/z,'data-role':'resize','data-hx':hx,'data-hy':hy,cursor:(hx===.5?'ns':hy===.5?'ew':hx===hy?'nwse':'nesw')+'-resize'},o)}
        if(sel.length===1&&sel[0].kind==='node'&&sel[0].type!=='rack'&&!Shapes.rackItems[sel[0].type]){const cx=b.x+b.w/2,cy=b.y-24/z;el('line',{x1:cx,y1:b.y-4/z,x2:cx,y2:cy,stroke:blue,'stroke-width':sw,'pointer-events':'none'},o);el('circle',{cx,cy,r:5/z,fill:'#fff',stroke:blue,'stroke-width':1.2/z,'data-role':'rotate',cursor:'grab'},o)}}
      // one unit in a rack: top and bottom handles change its height in whole U
      const un=sel.length===1&&Racks.isU(sel[0])?rackOf(sel[0],pg()):null;if(un&&!isLocked(sel[0])&&!isLocked(un)&&!Racks.isLocked(sel[0],un)&&!S.drag&&!S.reviewMode&&b.h*z>=10)for(const[edge,hy]of[['top',0],['bottom',1]])el('rect',{x:b.x+b.w/2-hs/2,y:b.y+b.h*hy-hs/2,width:hs,height:hs,rx:1.5/z,fill:'#fff',stroke:blue,'stroke-width':1.2/z,'data-role':'resize','data-edge':edge,cursor:'ns-resize'},o);
      // a picture unit: side handles change its width, never past the rails
      if(un&&Racks.isArtUnit(sel[0])&&!isLocked(sel[0])&&!isLocked(un)&&!Racks.isLocked(sel[0],un)&&!S.drag&&!S.reviewMode&&b.h*z>=10)for(const[edge,hx]of[['left',0],['right',1]])el('rect',{x:b.x+b.w*hx-hs/2,y:b.y+b.h/2-hs/2,width:hs,height:hs,rx:1.5/z,fill:'#fff',stroke:blue,'stroke-width':1.2/z,'data-role':'resize','data-edge':edge,cursor:'ew-resize'},o);
      for(const n of sel){const r=Shapes.rackItems[n.type]&&rackOf(n,pg());if(r&&Shapes.rackDims(r).rear!=null)el('rect',{x:r.x+Shapes.rearX(r,n)-2/z,y:n.y-2/z,width:n.w+4/z,height:n.h+4/z,fill:'none',stroke:blue,'stroke-dasharray':`${4/z} ${3/z}`,'stroke-width':sw,'pointer-events':'none'},o)}
      if(sel.some(isLocked)){const t=el('text',{x:b.x,y:b.y-9/z,fill:'#8c97a8','font-size':11/z,'font-family':Core.FONT,'pointer-events':'none'},o);t.textContent='🔒 Locked'}}
    if(S.prefs.showPorts&&sel.length===1&&sel[0].kind==='node')drawPorts(sel[0],o,z,true)}
  // active label
  if(S.activeLabel){const n=find(S.activeLabel.owner),l=n?.labels?.find(x=>x.id===S.activeLabel.id);if(l){const m=Core.labelMetrics(l,resolveLabel(n,l,makeCtx(pg())));const g=el('g',{transform:l.rotation?`rotate(${l.rotation} ${l.x} ${l.y})`:null},o);el('rect',{x:l.x+m.left-4,y:l.y+m.top-3,width:m.w+8,height:m.h+6,fill:'none',stroke:blue,'stroke-dasharray':`${3/z} ${3/z}`,'stroke-width':sw,'pointer-events':'none'},g)}}
  // trace / connect preview
  if(S.trace){let pts=[...S.trace.points];if(S.hover)pts.push(...routeTo(pts.at(-1),S.hover));el('polyline',{points:pts.map(p=>p.join(',')).join(' '),fill:'none',stroke:blue,'stroke-width':2/z,'stroke-dasharray':`${5/z} ${4/z}`,'pointer-events':'none'},o)}
  if(S.drag?.kind==='connect'&&S.drag.preview)el('polyline',{points:S.drag.preview.map(p=>p.join(',')).join(' '),fill:'none',stroke:S.drag.stroke||blue,'stroke-width':(S.drag.width||2),'stroke-dasharray':S.drag.dash||null,'stroke-opacity':.85,'pointer-events':'none'},o);
  if(S.dropTarget){const n=find(S.dropTarget);if(n){const b=Core.box(n);el('rect',{x:b.x-4/z,y:b.y-4/z,width:b.w+8/z,height:b.h+8/z,rx:6/z,fill:'#25b889','fill-opacity':.08,stroke:'#159c70','stroke-width':2/z,'pointer-events':'none'},o)}}
  if(S.snapPort){const q=S.snapPort.p,r=9/z;el('circle',{cx:q[0],cy:q[1],r,fill:'#25b889','fill-opacity':.18,stroke:'#159c70','stroke-width':2/z,'pointer-events':'none'},o);const t=el('text',{x:q[0]+r+5/z,y:q[1]-r,fill:'#128461','font-size':11/z,'font-family':Core.FONT,'pointer-events':'none',stroke:'#fff','stroke-width':3/z,'paint-order':'stroke'},o);t.textContent=hoverPortLabel(S.snapPort)}
  for(const gl of S.guideLines)el('line',{x1:gl[0],y1:gl[1],x2:gl[2],y2:gl[3],stroke:'#e0559b','stroke-width':sw,'stroke-dasharray':`${4/z} ${3/z}`,'pointer-events':'none'},o);
  if(S.spacing)for(const s of S.spacing){el('line',{x1:s[0],y1:s[1],x2:s[2],y2:s[3],stroke:'#e0559b','stroke-width':sw,'pointer-events':'none'},o)}
  const d=S.drag;if(d&&['box','zone','textbox','rackdraw'].includes(d.kind)){const p=d.current||d.start,touch=d.kind==='box'&&d.touch,col=touch?'#16a34a':blue,x=Math.min(p[0],d.start[0]),y=Math.min(p[1],d.start[1]),w=Math.abs(p[0]-d.start[0]),h=Math.abs(p[1]-d.start[1]);
    el('rect',{x,y,width:w,height:h,fill:col,'fill-opacity':.07,stroke:col,'stroke-dasharray':touch?`${5/z} ${3/z}`:null,'stroke-width':sw,'pointer-events':'none'},o);
    // live preview of what the window will select
    if(d.kind==='box'&&Math.max(w,h)*z>3)for(const id of Select.windowSelect({x,y,w,h},!!touch)){const n=find(id);if(!n||S.selected.has(id))continue;if(n.kind==='edge')el('path',{d:Conn.path(n),fill:'none',stroke:col,'stroke-width':(n.strokeWidth||2)+4/z,'stroke-opacity':.3,'pointer-events':'none'},o);else{const b=Core.box(n);el('rect',{x:b.x-2/z,y:b.y-2/z,width:b.w+4/z,height:b.h+4/z,rx:3/z,fill:col,'fill-opacity':.1,stroke:col,'stroke-width':sw,'pointer-events':'none'},o)}}
    if(d.kind==='box'&&w*z>40){const t=el('text',{x:x+4/z,y:y-5/z,'font-size':11/z,'font-family':Core.FONT,fill:col,'font-weight':600,'pointer-events':'none'},o);t.textContent=touch?`Touching (${ALTK})`:`Fully inside · hold ${ALTK} for touching`}}
  if(d?.kind==='lasso'&&d.pts.length>2)for(const id of Select.lassoSelect(d.pts,!!d.touch)){const n=find(id);if(!n||S.selected.has(id)||n.kind==='edge')continue;const b=Core.box(n);el('rect',{x:b.x-2/z,y:b.y-2/z,width:b.w+4/z,height:b.h+4/z,rx:3/z,fill:d.touch?'#16a34a':blue,'fill-opacity':.1,stroke:d.touch?'#16a34a':blue,'stroke-width':sw,'pointer-events':'none'},o)}
  if(d?.kind==='lasso'&&d.pts.length>1){const col=d.touch?'#16a34a':blue;el('path',{d:'M'+d.pts.map(q=>q.join(' ')).join('L')+'Z',fill:col,'fill-opacity':.07,stroke:col,'stroke-width':sw,'stroke-dasharray':d.touch?`${5/z} ${3/z}`:null,'pointer-events':'none'},o)}
  // where a dragged rack unit will land; a ghost slot also adds the side channels / roof it needs, a full one says so
  if((d?.kind==='move'||d?.kind==='uresize')&&d.rackSlot)drawRackSlot(d.rackSlot,o,z);
  ReviewUI.drawOverlay(o,z)}
function drawRackSlot(r,o,z){const sw=1/z,bad=r.full,col=bad?'#dc2626':'#159c70';el('rect',{x:r.x,y:r.y,width:r.w,height:r.h,fill:bad?'#dc2626':'#25b889','fill-opacity':bad?.08:.25,stroke:col,'stroke-width':sw,'stroke-dasharray':r.ghost||bad?`${4/z} ${3/z}`:null,'pointer-events':'none'},o);
  if(r.text){const t=el('text',{x:r.x+r.w+6/z,y:r.y+12/z,fill:bad?'#b91c1c':'#128461','font-size':11/z,'font-weight':600,'font-family':Core.FONT,'pointer-events':'none',stroke:'#fff','stroke-width':3/z,'paint-order':'stroke'},o);t.textContent=r.text}}
// hover: the points a press would start a link from. In select mode a press on a point inside a faceplate moves it (Racks.innerPort).
function drawPorts(n,o,z,named=false,hover=false){for(const p of n.ports||[]){const inner=S.mode==='select'&&Racks.innerPort(n,p);if(hover&&inner)continue;const q=Core.portPoint(n,p);const c=el('circle',{cx:q[0],cy:q[1],r:4/z,fill:'#fff',stroke:'#3779db','stroke-width':1.5/z,'data-id':n.id,'data-role':'port','data-port':p.id,cursor:inner?null:'crosshair'},o);const t=el('title',{},c);t.textContent=p.name||'Port';if(named&&p.name){const tx=el('text',{x:q[0]+6/z,y:q[1]-6/z,'font-size':9/z,fill:'#3779db','font-family':Core.FONT,'pointer-events':'none'},o);tx.textContent=p.name}}}
function drawAutoArrows(n,o,z){const b=Core.box(n),gap=14/z,s=7/z;for(const[dir,x,y,rot]of[['up',b.x+b.w/2,b.y-gap,0],['right',b.x+b.w+gap,b.y+b.h/2,90],['down',b.x+b.w/2,b.y+b.h+gap+(n.labels?.length?Core.labelMetrics(n.labels[0],resolveLabel(n,n.labels[0])).h+8/z:0),180],['left',b.x-gap,b.y+b.h/2,270]]){const g=el('g',{transform:`translate(${x} ${y}) rotate(${rot})`,'data-role':'autoconnect','data-id':n.id,'data-dir':dir,cursor:'pointer'},o);el('circle',{cx:0,cy:0,r:s*1.5,fill:'transparent'},g);el('path',{d:`M${-s} ${s*.5}L0 ${-s*.7}L${s} ${s*.5}Z`,fill:'#3774e8','fill-opacity':.55},g);const t=el('title',{},g);t.textContent='Click: add a connected copy · Drag: connect'}}
function drawEdgeHandles(e,o,z){const blue='#3774e8',hs=8/z,locked=isLocked(e);el('path',{d:Conn.path(e),fill:'none',stroke:blue,'stroke-width':(e.strokeWidth||2)+3/z,'stroke-opacity':.25,'pointer-events':'none'},o);if(locked)return;
  const manual=e.routing!=='auto'&&e.routing!=='straight';
  e.points.slice(1).forEach((p,i)=>{const a=e.points[i],act=S.segment?.id===e.id&&S.segment.index===i;if(!manual&&!act){el('line',{x1:a[0],y1:a[1],x2:p[0],y2:p[1],stroke:'transparent','stroke-width':10/z,'data-id':e.id,'data-role':'segment','data-index':i,cursor:a[0]===p[0]?'ew-resize':'ns-resize'},o);return}el('line',{x1:a[0],y1:a[1],x2:p[0],y2:p[1],stroke:act?'#e39a33':blue,'stroke-width':(act?4:1.5)/z,'stroke-dasharray':`${5/z} ${3/z}`,'data-id':e.id,'data-role':'segment','data-index':i,cursor:a[0]===p[0]?'ew-resize':a[1]===p[1]?'ns-resize':'move'},o);if(manual){const m=[(a[0]+p[0])/2,(a[1]+p[1])/2];el('rect',{x:m[0]-hs*.35,y:m[1]-hs*.35,width:hs*.7,height:hs*.7,fill:blue,'fill-opacity':.5,'data-id':e.id,'data-role':'segment','data-index':i,cursor:'move','pointer-events':'all'},o)}});
  e.points.forEach((p,i)=>{const end=i===0||i===e.points.length-1;if(!manual&&!end)return;const att=end&&(i===0?e.from:e.to);if(end)el('circle',{cx:p[0],cy:p[1],r:hs*.65,fill:att?'#25b889':'#fff',stroke:att?'#0f7a57':blue,'stroke-width':1.4/z,'data-id':e.id,'data-role':'bend','data-index':i,cursor:'move'},o);else el('rect',{x:p[0]-hs/2,y:p[1]-hs/2,width:hs,height:hs,fill:S.bend?.id===e.id&&S.bend.index===i?'#ffb14c':'#fff',stroke:blue,'stroke-width':1.2/z,'data-id':e.id,'data-role':'bend','data-index':i,cursor:'move'},o)})}

// ---------- rulers ----------
function renderRulers(){
  // nothing it shows has changed: leave them
  const selNow=picked(),selBox=selNow.length?Core.bounds(selNow):null,theme=document.documentElement.dataset.theme+'|'+S.prefs.theme,sigNow=[S.prefs.rulers,S.view.x,S.view.y,S.view.zoom,rulerDims?JSON.stringify(rulerDims):'',S.cursor,selBox?.x,selBox?.y,selBox?.w,selBox?.h,theme].join('|');if(sigNow===rulerSig&&rulerDims)return;rulerSig=sigNow;
  if(rulerInk?.theme!==theme){const css=getComputedStyle(document.documentElement);rulerInk={theme,bg:css.getPropertyValue('--ruler').trim()||'#f6f8fb',tick:css.getPropertyValue('--ruler-tick').trim()||'#9aabc1',muted:css.getPropertyValue('--muted').trim()||'#7c8da4'}}
  for(const axis of['x','y']){const c=$(axis==='x'?'rulerX':'rulerY');if(!c)continue;if(!S.prefs.rulers){c.hidden=true;continue}c.hidden=false;const dpr=devicePixelRatio||1,w=rulerDims?rulerDims[axis][0]:c.clientWidth,h=rulerDims?rulerDims[axis][1]:c.clientHeight;if(c.width!==w*dpr||c.height!==h*dpr){c.width=w*dpr;c.height=h*dpr}const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);
    g.fillStyle=rulerInk.bg;g.fillRect(0,0,w,h);g.strokeStyle=rulerInk.tick;g.fillStyle=rulerInk.muted;g.font='9px '+Core.FONT;
    const z=S.view.zoom,ppm=Core.PX*z,origin=axis==='x'?S.view.x:S.view.y,len=axis==='x'?w:h;let step=[1,2,5,10,20,50,100,200,500,1000].find(s=>s*ppm>=48)||1000;const minor=step/(String(step)[0]==='2'?4:5);
    // selection band
    if(selBox){const b=selBox,a0=((axis==='x'?b.x:b.y)-origin)*z,a1=a0+(axis==='x'?b.w:b.h)*z;g.fillStyle='#3774e833';if(axis==='x')g.fillRect(a0,0,a1-a0,h);else g.fillRect(0,a0,w,a1-a0);g.fillStyle=rulerInk.muted}
    const startMM=Math.floor(origin/Core.PX/minor)*minor;g.beginPath();
    for(let mm=startMM;;mm+=minor){const pos=(mm*Core.PX-origin)*z;if(!(pos<=len))break;if(pos<0)continue;const major=Math.abs(mm/step-Math.round(mm/step))<1e-6,tk=major?(axis==='x'?h:w)*.55:(axis==='x'?h:w)*.25;if(axis==='x'){g.moveTo(pos+.5,h);g.lineTo(pos+.5,h-tk)}else{g.moveTo(w,pos+.5);g.lineTo(w-tk,pos+.5)}
      if(major){const label=String(Math.round(mm));if(axis==='x')g.fillText(label,pos+3,9);else{g.save();g.translate(9,pos+3);g.rotate(-Math.PI/2);g.textAlign='right';g.fillText(label,0,0);g.restore()}}}
    g.stroke();if(S.cursor){const pos=((axis==='x'?S.cursor[0]:S.cursor[1])-origin)*z;g.strokeStyle='#e0559b';g.beginPath();if(axis==='x'){g.moveTo(pos,0);g.lineTo(pos,h)}else{g.moveTo(0,pos);g.lineTo(w,pos)}g.stroke()}}}

// ---------- minimap ----------
let miniTimer=null;
function scheduleMinimap(){clearTimeout(miniTimer);miniTimer=setTimeout(drawMinimap,180)}
let miniBounds=null;
function drawMinimap(){const m=$('minimap');if(!m||!S.prefs.minimap){if(m)m.hidden=true;return}m.hidden=false;const svg=$('miniSvg'),b=Core.pageSize(pg()),all=items(),ext=miniBounds=drawingBounds(),x0=ext.x-40,y0=ext.y-40,x1=ext.x+ext.w+40,y1=ext.y+ext.h+40;
  svg.setAttribute('viewBox',`${x0} ${y0} ${x1-x0} ${y1-y0}`);svg.dataset.vb=JSON.stringify([x0,y0,x1-x0,y1-y0]);const g=$('miniScene');g.replaceChildren();el('rect',{x:0,y:0,width:b.w,height:b.h,fill:pg().bg||'#fff',stroke:'#94a3b8','stroke-width':4},g);
  for(const n of all){if(!itemVisible(n,{doc:S.doc}))continue;if(n.kind==='zone')el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,fill:n.fill||'#eef4fb',stroke:n.stroke,'stroke-width':3},g);else if(n.kind==='edge')el('polyline',{points:n.points.map(p=>p.join(',')).join(' '),fill:'none',stroke:n.stroke,'stroke-width':4},g);else if(n.kind==='node')el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,rx:6,fill:n.display==='tile'||n.display==='circle'?n.stroke:'#fff',stroke:n.stroke,'stroke-width':4},g);else el('rect',{x:n.x,y:n.y,width:n.w,height:n.h,fill:'#94a3b833'},g)}updateMinimapView()}
function updateMinimapView(){const r=$('miniView'),svg=$('canvas');if(!r||!S.prefs.minimap)return;const z=S.view.zoom,vw=(viewSize?viewSize[0]:svg.clientWidth)/z,vh=(viewSize?viewSize[1]:svg.clientHeight)/z;r.setAttribute('x',S.view.x);r.setAttribute('y',S.view.y);r.setAttribute('width',vw);r.setAttribute('height',vh);r.setAttribute('stroke-width',Math.max(3,vw/90));
  // only worth showing once part of the drawing is out of view
  const b=miniBounds||drawingBounds(),t=2/z;$('minimap').classList.toggle('away',b.x>=S.view.x-t&&b.y>=S.view.y-t&&b.x+b.w<=S.view.x+vw+t&&b.y+b.h<=S.view.y+vh+t)}

// ---------- thumbnails ----------
function thumbnail(doc,page,w=260,h=170){const svg=sceneSvg(page,{doc,print:true,pad:20,lite:true});svg.setAttribute('width',w);svg.setAttribute('height',h);svg.setAttribute('preserveAspectRatio','xMidYMid meet');return svg}
