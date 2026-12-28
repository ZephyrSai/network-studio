// Visio import. Stencils (.vssx / .vssm) become shape packs, one shape per master. Drawings (.vsdx / .vsdm / .vstx)
// become editable pages: shapes keep their Visio look (geometry converted to SVG), connectors become links glued to
// their shapes, containers become zones, pictures stay pictures, text-only shapes become text, shape data becomes fields.
// Cell values follow Visio's inheritance: the shape, then its master shape, then its style sheets, then defaults.
// Legacy binary files (.vsd / .vss / .vst, Visio 2000–2003) are turned into the same package parts by js/vsdbin.js, and EMF /
// WMF pictures (most vendor stencils) are drawn as SVG by js/emf.js.
const Visio=(()=>{
const C=Core;
// Inches of the drawing per inch of paper on the page being read: 100 on a 1:100 plan. Shapes are measured in drawing inches; text, margins and line weights in paper inches.
let unit=1;
const XNS='http://schemas.microsoft.com/office/visio/2012/main';
const PALETTE=['#000000','#ffffff','#ff0000','#00ff00','#0000ff','#ffff00','#ff00ff','#00ffff','#800000','#008000','#000080','#808000','#800080','#008080','#c0c0c0','#e6e6e6','#cdcdcd','#b3b3b3','#9a9a9a','#808080','#666666','#4d4d4d','#333333','#1a1a1a'];

// ---------- package ----------
// An OLE compound file (D0 CF 11 E0) is a binary .vsd / .vss / .vst: read into package parts; a zip (PK) is a .vsdx package.
async function readPackage(blob){const head=new Uint8Array(await blob.slice(0,8).arrayBuffer()),binary=head[0]===0xd0&&head[1]===0xcf&&head[2]===0x11&&head[3]===0xe0;
  if(!binary&&!(head[0]===0x50&&head[1]===0x4b))throw Error(blob.size?'This is not a Visio file (.vsdx / .vssx / .vsd / .vss).':'This file is empty.');
  if(binary&&typeof VsdBin==='undefined')throw Error('Old binary Visio files (.vsd / .vss) need the legacy Visio reader, which is not loaded.');
  const files=binary?VsdBin.toParts(new Uint8Array(await blob.arrayBuffer())).parts:await Packs.unzip(blob,true),map=new Map(files.map(f=>[f.path.replace(/^\/+/,''),f.bytes]));
  const text=p=>{const b=map.get(p);return b?new TextDecoder().decode(b):null};
  const xml=p=>{const t=text(p);if(!t)return null;const d=new DOMParser().parseFromString(t,'application/xml');return d.querySelector('parsererror')?null:d};
  const norm=(base,target)=>{if(target.startsWith('/'))return target.slice(1);const parts=base.split('/').slice(0,-1);for(const seg of target.split('/')){if(seg==='..')parts.pop();else if(seg!=='.')parts.push(seg)}return parts.join('/')};
  const rels=part=>{const i=part.lastIndexOf('/'),rp=part.slice(0,i+1)+'_rels/'+part.slice(i+1)+'.rels',d=xml(rp),out={};if(d)for(const r of d.getElementsByTagName('Relationship'))out[r.getAttribute('Id')]={target:norm(part,r.getAttribute('Target')),type:r.getAttribute('Type')||''};return out};
  const root=xml('_rels/.rels');let docPart='visio/document.xml';if(root)for(const r of root.getElementsByTagName('Relationship'))if(/\/document$/.test(r.getAttribute('Type')||''))docPart=r.getAttribute('Target').replace(/^\/+/,'');
  if(!map.has(docPart))throw Error('This is not a Visio file (.vsdx / .vssx / .vsd / .vss).');
  return{map,text,xml,rels,docPart,bytes:p=>map.get(p)}}

// ---------- cells, sections, inheritance ----------
const kids=(el,tag)=>el?[...el.children].filter(c=>c.localName===tag):[];
const kid=(el,tag)=>el?[...el.children].find(c=>c.localName===tag)||null:null;
function cellsOf(el){const m={};for(const c of kids(el,'Cell'))m[c.getAttribute('N')]=c;return m}
function sectionsOf(el){const out={};for(const s of kids(el,'Section')){const n=s.getAttribute('N');(out[n]??=[]).push(s)}return out}
// A shape record: its own XML plus the master shape and style sheets it inherits from.
function rec(el,master,styles){return{el,master,cells:cellsOf(el),sections:sectionsOf(el),styles}}
// Tiny arithmetic evaluator for formula-only cells (Width*0.5, Height-0.1 in…).
function evalF(f,env){if(!f)return null;const s=String(f).replace(/\bTxtWidth\b/g,env.TW??'x').replace(/\bTxtHeight\b/g,env.TH??'x').replace(/\bWidth\b/g,env.W).replace(/\bHeight\b/g,env.H).replace(/(\d+(?:\.\d+)?)\s*(?:in|IN|"|pt|mm)\b/g,'$1').replace(/\s+/g,'');if(!/^[\d.+\-*/()eE]+$/.test(s))return null;
  try{let i=0;const num=()=>{let m=/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));if(!m)throw 0;i+=m[0].length;return+m[0]};const fac=()=>{if(s[i]==='('){i++;const v=add();i++;return v}if(s[i]==='-'){i++;return-fac()}return num()};
    const mul=()=>{let v=fac();while(s[i]==='*'||s[i]==='/'){const o=s[i++],r=fac();v=o==='*'?v*r:v/r}return v};const add=()=>{let v=mul();while(s[i]==='+'||s[i]==='-'){const o=s[i++],r=mul();v=o==='+'?v+r:v-r}return v};const v=add();return i===s.length&&isFinite(v)?v:null}catch{return null}}
function cellRaw(r,name,styleKind){for(let x=r;x;x=x.master){const c=x.cells[name];if(c)return c}
  if(styleKind&&r.styles){let id=styleId(r,styleKind);for(let guard=0;id!=null&&guard<12;guard++){const st=r.styles.get(id);if(!st)break;const c=st.cells[name];if(c)return c;id=st.el.getAttribute(styleKind)}}return null}
function styleId(r,kind){for(let x=r;x;x=x.master){const v=x.el.getAttribute(kind);if(v!=null)return v}return null}
// A cell inherited from the master carries the master's value; a simple formula (Width*0.5) is re-evaluated for this
// shape's own size, so instances resized without rewritten cells still draw right. Pins refer to the parent: never.
function num(r,name,def=0,kind,env){let c=null,inh=false;for(let x=r;x;x=x.master)if(x.cells[name]){c=x.cells[name];inh=x!==r;break}c??=cellRaw(r,name,kind);if(!c)return def;
  if(inh&&env&&!/^Pin/.test(name)){const e=evalF(c.getAttribute('F'),env);if(e!=null)return e}const v=c.getAttribute('V');if(v!=null&&v!==''&&!isNaN(+v))return+v;const e=evalF(c.getAttribute('F'),env||{W:1,H:1});return e==null?def:e}
function str(r,name,def='',kind){const c=cellRaw(r,name,kind);return c?c.getAttribute('V')??def:def}
function color(v,def){if(v==null||v==='')return def;if(/^#[0-9a-f]{6}$/i.test(v))return v.toLowerCase();if(/^\d+$/.test(v))return PALETTE[+v]||def;const m=/RGB\((\d+),\s*(\d+),\s*(\d+)\)/i.exec(v);if(m)return'#'+[m[1],m[2],m[3]].map(x=>(+x).toString(16).padStart(2,'0')).join('');return def}
// Sections merge by IX (geometry) or row name (data): the master's rows, overridden or deleted by the shape's own.
function mergedSections(r,name){const chain=[];for(let x=r;x;x=x.master)chain.unshift(x);const out=new Map();
  for(const x of chain){const cells=el=>{const m=cellsOf(el);if(x!==r)for(const k in m){const c=m[k];m[k]={inh:true,getAttribute:a=>c.getAttribute(a)}}return m};
   for(const s of x.sections[name]||[]){const key=s.getAttribute('IX')??'0';if(s.getAttribute('Del')==='1'){out.delete(key);continue}
    const prev=out.get(key)||{cells:{},rows:new Map()};const cur={cells:{...prev.cells,...cells(s)},rows:new Map(prev.rows)};
    for(const row of kids(s,'Row')){const rk=row.getAttribute('IX')??row.getAttribute('N');if(row.getAttribute('Del')==='1'){cur.rows.delete(rk);continue}const pr=cur.rows.get(rk);cur.rows.set(rk,{T:row.getAttribute('T')||pr?.T,N:row.getAttribute('N')||pr?.N,cells:{...(pr?.cells||{}),...cells(row)}})}out.set(key,cur)}}
  return[...out.entries()].sort((a,b)=>(+a[0]||0)-(+b[0]||0)).map(([,v])=>v)}
const cv=(cells,n,env,def=0)=>{const c=cells[n];if(!c)return def;if(c.inh){const e=evalF(c.getAttribute('F'),env);if(e!=null)return e}const v=c.getAttribute('V');if(v!=null&&v!==''&&!isNaN(+v))return+v;const e=evalF(c.getAttribute('F'),env);return e==null?def:e};

// ---------- geometry → SVG path (shape-local inches, y up) ----------
const fmt=v=>+(+v).toFixed(4);
// A cell's NURBS() / POLYLINE() text: the formula, or the stored value where the formula is only 'Inh' (on instances).
const fnText=(c,fn)=>[c?.getAttribute('F'),c?.getAttribute('V')].find(t=>new RegExp(fn+'\\s*\\(','i').test(t||''))||'';
function nurbsPoints(p0,row,env){const f=fnText(row.cells.E,'NURBS'),m=/NURBS\(([^)]*)\)/i.exec(f);const X=cv(row.cells,'X',env),Y=cv(row.cells,'Y',env);if(!m)return[[X,Y]];
  const a=m[1].split(',').map(Number),deg=Math.max(1,Math.round(a[1])),xT=a[2],yT=a[3],pts=[p0],w=[cv(row.cells,'D',env,1)];for(let i=4;i+3<a.length;i+=4){pts.push([xT===0?a[i]*env.W:a[i],yT===0?a[i+1]*env.H:a[i+1]]);w.push(a[i+3]||1)}pts.push([X,Y]);w.push(cv(row.cells,'B',env,1));
  // clamped uniform rational B-spline through the control points (close enough for icons)
  const n=pts.length-1,d=Math.min(deg,n),knots=[];for(let i=0;i<=n+d+1;i++)knots.push(i<=d?0:i>=n+1?1:(i-d)/(n-d+1));const out=[],steps=Math.max(8,n*6);
  for(let s=1;s<=steps;s++){const t=Math.min(s/steps,1-1e-9);let k=d;while(k<n&&knots[k+1]<=t)k++;const dP=[],dW=[];for(let j=0;j<=d;j++){const i=k-d+j;dW.push(w[i]);dP.push([pts[i][0]*w[i],pts[i][1]*w[i]])}
    for(let r=1;r<=d;r++)for(let j=d;j>=r;j--){const i=k-d+j,al=(t-knots[i])/((knots[i+d-r+1]-knots[i])||1);dP[j]=[(1-al)*dP[j-1][0]+al*dP[j][0],(1-al)*dP[j-1][1]+al*dP[j][1]];dW[j]=(1-al)*dW[j-1]+al*dW[j]}out.push([dP[d][0]/dW[d],dP[d][1]/dW[d]])}
  out[out.length-1]=[X,Y];return out}
function circleThrough(a,b,c){const d=2*(a[0]*(b[1]-c[1])+b[0]*(c[1]-a[1])+c[0]*(a[1]-b[1]));if(Math.abs(d)<1e-12)return null;const s=p=>p[0]*p[0]+p[1]*p[1];return[(s(a)*(b[1]-c[1])+s(b)*(c[1]-a[1])+s(c)*(a[1]-b[1]))/d,(s(a)*(c[0]-b[0])+s(b)*(a[0]-c[0])+s(c)*(b[0]-a[0]))/d]}
function ellArc(p0,p1,pc,angle,ratio){// ellipse through p0,p1 and control pc, major axis at `angle`, major/minor = ratio
  const rot=(p,t)=>[p[0]*Math.cos(t)-p[1]*Math.sin(t),p[0]*Math.sin(t)+p[1]*Math.cos(t)],sq=p=>{const q=rot(p,-angle);return[q[0]/(ratio||1),q[1]]};
  const A=sq(p0),B=sq(p1),Cc=sq(pc),ctr=circleThrough(A,B,Cc);if(!ctr)return`L${fmt(p1[0])} ${fmt(p1[1])}`;const r=Math.hypot(A[0]-ctr[0],A[1]-ctr[1]);
  const ang=p=>Math.atan2(p[1]-ctr[1],p[0]-ctr[0]),a0=ang(A),a1=ang(B),ac=ang(Cc),norm=x=>(x%(2*Math.PI)+2*Math.PI)%(2*Math.PI),ccw=norm(ac-a0)<norm(a1-a0),span=ccw?norm(a1-a0):norm(a0-a1);
  return`A${fmt(r*(ratio||1))} ${fmt(r)} ${fmt(angle*180/Math.PI)} ${span>Math.PI?1:0} ${ccw?1:0} ${fmt(p1[0])} ${fmt(p1[1])}`}
function geomPath(sec,env,info={}){let d='',cur=[0,0],start=[0,0];const W=env.W,H=env.H,c=(row,n,def=0)=>cv(row.cells,n,env,def);
  for(const row of sec.rows.values()){const T=row.T||'',X=c(row,'X'),Y=c(row,'Y');
    switch(T){
      case'MoveTo':d+=`M${fmt(X)} ${fmt(Y)}`;cur=start=[X,Y];break;
      case'RelMoveTo':cur=start=[X*W,Y*H];d+=`M${fmt(cur[0])} ${fmt(cur[1])}`;break;
      case'LineTo':d+=`L${fmt(X)} ${fmt(Y)}`;cur=[X,Y];break;
      case'RelLineTo':cur=[X*W,Y*H];d+=`L${fmt(cur[0])} ${fmt(cur[1])}`;break;
      case'ArcTo':{const A=c(row,'A'),ch=Math.hypot(X-cur[0],Y-cur[1]);if(Math.abs(A)<1e-9||ch<1e-9){d+=`L${fmt(X)} ${fmt(Y)}`}else{const r=(ch*ch/4+A*A)/(2*Math.abs(A));d+=`A${fmt(r)} ${fmt(r)} 0 ${Math.abs(A)>ch/2?1:0} ${A>0?1:0} ${fmt(X)} ${fmt(Y)}`}cur=[X,Y];break}
      case'EllipticalArcTo':d+=ellArc(cur,[X,Y],[c(row,'A'),c(row,'B')],c(row,'C'),c(row,'D',1));cur=[X,Y];break;
      case'RelEllipticalArcTo':{const p=[X*W,Y*H];d+=ellArc(cur,p,[c(row,'A')*W,c(row,'B')*H],c(row,'C'),c(row,'D',1));cur=p;break}
      case'RelCubBezTo':{const p=[X*W,Y*H];d+=`C${fmt(c(row,'A')*W)} ${fmt(c(row,'B')*H)} ${fmt(c(row,'C')*W)} ${fmt(c(row,'D')*H)} ${fmt(p[0])} ${fmt(p[1])}`;cur=p;break}
      case'RelQuadBezTo':{const p=[X*W,Y*H];d+=`Q${fmt(c(row,'A')*W)} ${fmt(c(row,'B')*H)} ${fmt(p[0])} ${fmt(p[1])}`;cur=p;break}
      case'NURBSTo':{for(const p of nurbsPoints(cur,row,env))d+=`L${fmt(p[0])} ${fmt(p[1])}`;cur=[X,Y];break}
      case'PolylineTo':{const f=fnText(row.cells.A,'POLYLINE'),m=/POLYLINE\(([^)]*)\)/i.exec(f);if(m){const a=m[1].split(',').map(Number);for(let i=2;i+1<a.length;i+=2)d+=`L${fmt(a[0]===0?a[i]*W:a[i])} ${fmt(a[1]===0?a[i+1]*H:a[i+1])}`}d+=`L${fmt(X)} ${fmt(Y)}`;cur=[X,Y];break}
      case'Ellipse':{const cx=X,cy=Y,a=[c(row,'A')-cx,c(row,'B')-cy],b=[c(row,'C')-cx,c(row,'D')-cy],rx=Math.hypot(...a),ry=Math.hypot(...b),rt=Math.atan2(a[1],a[0])*180/Math.PI;
        d+=`M${fmt(cx+a[0])} ${fmt(cy+a[1])}A${fmt(rx)} ${fmt(ry)} ${fmt(rt)} 1 1 ${fmt(cx-a[0])} ${fmt(cy-a[1])}A${fmt(rx)} ${fmt(ry)} ${fmt(rt)} 1 1 ${fmt(cx+a[0])} ${fmt(cy+a[1])}Z`;break}
      case'SplineStart':case'SplineKnot':d+=`L${fmt(X)} ${fmt(Y)}`;cur=[X,Y];break;
      default:break}}
  if(d&&!/^M/.test(d))d='M0 0'+d;info.closed=/Ellipse/.test([...sec.rows.values()].map(r=>r.T).join())||Math.hypot(cur[0]-start[0],cur[1]-start[1])<1e-6;return d}
// Points of a 1-D shape's path, in its local inches (for connectors). A curve gives points along it, and when the whole line is
// curved `smooth` is set: Port draws a smooth line through them. The small arcs where Visio hops over another line stay straight.
function geomPoints(r,env){const out=[];let lines=0,curves=0;for(const sec of mergedSections(r,'Geometry'))for(const row of sec.rows.values()){const T=row.T||'';if(!/To$/.test(T))continue;const p=/^Rel/.test(T)?[cv(row.cells,'X',env)*env.W,cv(row.cells,'Y',env)*env.H]:[cv(row.cells,'X',env),cv(row.cells,'Y',env)],a=out.at(-1);
    if(a&&!/(Line|Move)To$/.test(T)&&Math.hypot(p[0]-a[0],p[1]-a[1])>.3*unit){const mid=curvePoints(T,row,a,p,env);if(mid.length){if(T==='PolylineTo')lines++;else curves++;out.push(...mid)}else lines++}else if(/LineTo$/.test(T))lines++;out.push(p)}
  return Object.assign(out,{smooth:curves>0&&!lines})}
function curvePoints(T,row,a,p,env){const c=(n,d=0)=>cv(row.cells,n,env,d),rel=/^Rel/.test(T),W=rel?env.W:1,H=rel?env.H:1,A=[c('A')*W,c('B')*H],B=[c('C')*W,c('D')*H],ts=[1,2,3,4,5].map(i=>i/6),mix=(...w)=>ts.map(t=>[0,1].map(k=>w.reduce((s,f)=>s+f(t)[0]*f(t)[1][k],0)));
  if(T==='RelCubBezTo')return mix(t=>[(1-t)**3,a],t=>[3*t*(1-t)**2,A],t=>[3*t*t*(1-t),B],t=>[t**3,p]);
  if(T==='RelQuadBezTo')return mix(t=>[(1-t)**2,a],t=>[2*t*(1-t),A],t=>[t*t,p]);
  if(T==='NURBSTo'){const q=nurbsPoints(a,row,env).slice(0,-1),step=Math.max(1,Math.round(q.length/7));return q.filter((x,i)=>i%step===step-1&&i<q.length-step/2)}
  if(T==='PolylineTo'){const m=/POLYLINE\(([^)]*)\)/i.exec(fnText(row.cells.A,'POLYLINE')),v=m?m[1].split(',').map(Number):[],q=[];for(let i=2;i+1<v.length;i+=2)q.push([v[0]===0?v[i]*env.W:v[i],v[1]===0?v[i+1]*env.H:v[i+1]]);return q}
  const ch=Math.hypot(p[0]-a[0],p[1]-a[1]),bow=c('A');if(T==='ArcTo')return Math.abs(bow)<ch*.01?[]:arcPoints(a,p,[(a[0]+p[0])/2+bow*(p[1]-a[1])/ch,(a[1]+p[1])/2-bow*(p[0]-a[0])/ch],0,1);
  return/EllipticalArcTo$/.test(T)?arcPoints(a,p,A,c('C'),c('D',1)):[]}
// Points between p0 and p1 on the ellipse arc through pc (axis at `angle`, axes in `ratio`), about one every 30°.
function arcPoints(p0,p1,pc,angle,ratio){const rot=(q,t)=>[q[0]*Math.cos(t)-q[1]*Math.sin(t),q[0]*Math.sin(t)+q[1]*Math.cos(t)],k=ratio||1,sq=q=>{const v=rot(q,-angle);return[v[0]/k,v[1]]},A=sq(p0),B=sq(p1),M=sq(pc),o=circleThrough(A,B,M);if(!o)return[];
  const r=Math.hypot(A[0]-o[0],A[1]-o[1]),ang=q=>Math.atan2(q[1]-o[1],q[0]-o[0]),norm=x=>(x%(2*Math.PI)+2*Math.PI)%(2*Math.PI),a0=ang(A),ccw=norm(ang(M)-a0)<norm(ang(B)-a0),span=ccw?norm(ang(B)-a0):-norm(a0-ang(B)),n=Math.min(12,Math.max(2,Math.ceil(Math.abs(span)/(Math.PI/6)))),out=[];
  for(let i=1;i<n;i++){const t=a0+span*i/n;out.push(rot([(o[0]+r*Math.cos(t))*k,o[1]+r*Math.sin(t)],angle))}return out}

// ---------- shape → SVG ----------
function lineStyle(r,env){const pat=num(r,'LinePattern',1,'LineStyle'),w=num(r,'LineWeight',.01,'LineStyle')*unit,col=color(str(r,'LineColor','#000000','LineStyle'),'#000000'),tr=num(r,'LineColorTrans',0,'LineStyle');
  return{none:pat===0,stroke:col,width:Math.max(.003*unit,w),dash:pat>1?(pat%4===2?`${fmt(w*4)} ${fmt(w*3)}`:pat%4===3?`${fmt(w)} ${fmt(w*2)}`:`${fmt(w*6)} ${fmt(w*2)} ${fmt(w)} ${fmt(w*2)}`):'',opacity:1-tr}}
function fillStyle(r){const pat=num(r,'FillPattern',1,'FillStyle'),fg=color(str(r,'FillForegnd','#ffffff','FillStyle'),'#ffffff'),tr=num(r,'FillForegndTrans',0,'FillStyle');return{none:pat===0,fill:fg,opacity:1-tr}}
// Pictures inside the package: data URLs for PNG / JPEG / GIF / BMP / SVG; EMF / WMF are drawn as SVG by js/emf.js.
function foreignImage(r,ctx){for(let x=r;x;x=x.master){const fd=kid(x.el,'ForeignData');if(!fd)continue;const rel=kid(fd,'Rel'),rid=rel?.getAttribute('r:id')||rel?.getAttributeNS?.('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
    const part=rid&&(x.partRels||ctx.partRels)?.[rid]?.target,bytes=part&&ctx.pkg.bytes(part),ext=(part||'').split('.').pop().toLowerCase();
    if(!bytes){const b64=fd.textContent.trim();if(b64&&fd.getAttribute('ForeignType')==='Bitmap')return{url:'data:image/png;base64,'+b64.replace(/\s+/g,'')};return{unsupported:true}}
    if(typeof Emf!=='undefined'&&(Emf.isEmf(bytes)||Emf.isWmf?.(bytes))){const cache=ctx.pkg.pictures??=new Map();if(!cache.has(part))cache.set(part,metafile(bytes,part));return cache.get(part)||{unsupported:ext||'emf'}}
    const mime={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',bmp:'image/bmp',svg:'image/svg+xml',webp:'image/webp'}[ext];if(!mime)return{unsupported:ext||'image'};
    // binary pictures are padded to a multiple of 3 bytes (decoders ignore trailing bytes): base64 then has no '=' that could read as on…= markup
    const raw=mime==='image/svg+xml'?bytes:new Uint8Array(bytes.length+(3-bytes.length%3)%3);if(raw!==bytes)raw.set(bytes);let bin='';for(let i=0;i<raw.length;i+=8192)bin+=String.fromCharCode(...raw.subarray(i,i+8192));return{url:`data:${mime};base64,${btoa(bin)}`}}return null}
// A metafile (EMF / WMF) drawn by js/emf.js as one <svg> element; ids are prefixed by the picture's content hash.
function metafile(bytes,part){try{const e=Emf.toSvg(bytes,{idPrefix:'vp'+hashBytes(bytes)}),vb=e.viewBox;return/^<svg\b/.test(e.svg)&&vb?.[2]>0&&vb?.[3]>0&&e.svg.length<8e6?{svg:repad(e.svg).replace(/^<svg\b/,'<svg data-picture="emf"')}:null}catch(err){console.warn('Metafile picture',part,err);return null}}
// Bitmaps inside a metafile: base64 '=' padding can read as on…= to the markup filter, so their bytes are padded to a
// multiple of 3 instead (image decoders ignore trailing bytes).
const repad=svg=>svg.replace(/(data:image\/(?!svg)[\w.+-]+;base64,)([A-Za-z0-9+/]+)(=+)/g,(m,h,b,p)=>{const bin=atob(b+p);return h+btoa(bin+'\0'.repeat((3-bin.length%3)%3))});
function placement(r,env){const px=num(r,'PinX',0,null,env.parent),py=num(r,'PinY',0,null,env.parent),lx=num(r,'LocPinX',env.W/2,null,env),ly=num(r,'LocPinY',env.H/2,null,env),a=num(r,'Angle',0),fx=num(r,'FlipX',0),fy=num(r,'FlipY',0);
  return{px,py,lx,ly,a,fx,fy,svg:`translate(${fmt(px)} ${fmt(py)})${a?` rotate(${fmt(a*180/Math.PI)})`:''}${fx||fy?` scale(${fx?-1:1} ${fy?-1:1})`:''} translate(${fmt(-lx)} ${fmt(-ly)})`}}
function apply(p,pt){let x=pt[0]-p.lx,y=pt[1]-p.ly;if(p.fx)x=-x;if(p.fy)y=-y;const c=Math.cos(p.a),s=Math.sin(p.a);return[p.px+x*c-y*s,p.py+x*s+y*c]}
// SVG for a shape and its sub-shapes, in its own local inches (y up). stats collects unsupported content.
function shapeSvg(r,ctx,stats){const W=num(r,'Width',1),H=num(r,'Height',1),env={W,H};let out='';
  const ln=lineStyle(r,env),fl=fillStyle(r);
  for(const sec of mergedSections(r,'Geometry')){if(cv(sec.cells,'NoShow',env)===1)continue;const info={},d=geomPath(sec,env,info);if(!d)continue;if(/NURBSTo/.test([...sec.rows.values()].map(x=>x.T).join()))stats.nurbs++;
    const noFill=cv(sec.cells,'NoFill',env)===1||fl.none||!info.closed,noLine=cv(sec.cells,'NoLine',env)===1||ln.none;if(noFill&&noLine)continue;
    out+=`<path d="${d}" fill="${noFill?'none':fl.fill}"${!noFill&&fl.opacity<1?` fill-opacity="${fmt(fl.opacity)}"`:''} stroke="${noLine?'none':ln.stroke}" stroke-width="${fmt(ln.width)}"${ln.dash&&!noLine?` stroke-dasharray="${ln.dash}"`:''}${ln.opacity<1&&!noLine?` stroke-opacity="${fmt(ln.opacity)}"`:''} stroke-linejoin="round" fill-rule="evenodd"/>`}
  const img=foreignImage(r,ctx);if(img?.url){const iw=num(r,'ImgWidth',W,null,env),ih=num(r,'ImgHeight',H,null,env),ix=num(r,'ImgOffsetX',0,null,env),iy=num(r,'ImgOffsetY',0,null,env);out+=`<image href="${img.url}" x="${fmt(ix)}" y="${fmt(iy)}" width="${fmt(iw)}" height="${fmt(ih)}" preserveAspectRatio="none" transform="matrix(1 0 0 -1 0 ${fmt(2*iy+ih)})"/>`}
  else if(img?.svg){const iw=num(r,'ImgWidth',W,null,env),ih=num(r,'ImgHeight',H,null,env),ix=num(r,'ImgOffsetX',0,null,env),iy=num(r,'ImgOffsetY',0,null,env);stats.pictures=(stats.pictures||0)+1;// the metafile's <svg>, stretched over the image box (y-down inside)
    out+=`<g transform="matrix(1 0 0 -1 0 ${fmt(2*iy+ih)})">${img.svg.replace(/^<svg\b([^>]*)>/,(m,a)=>`<svg${a.replace(/\s(?:x|y|width|height)="[^"]*"/g,'')} x="${fmt(ix)}" y="${fmt(iy)}" width="${fmt(iw)}" height="${fmt(ih)}">`)}</g>`}
  else if(img?.unsupported){stats.emf++;const s=Math.min(W,H)*.45,cx=W/2,cy=H/2,sw=fmt(Math.min(W,H)*.02);// a picture that could not be drawn (js/emf.js missing or failed): a marked placeholder
    out+=`<rect x="0" y="0" width="${fmt(W)}" height="${fmt(H)}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="${sw}" stroke-dasharray="${fmt(W*.04)} ${fmt(W*.03)}"/><path d="M${fmt(cx-s/2)} ${fmt(cy-s/3)}L${fmt(cx-s/6)} ${fmt(cy+s/6)}L${fmt(cx+s/12)} ${fmt(cy-s/12)}L${fmt(cx+s/4)} ${fmt(cy+s/12)}L${fmt(cx+s/2)} ${fmt(cy-s/3)}Z" fill="#cbd5e1" stroke="#94a3b8" stroke-width="${sw}" stroke-linejoin="round"/><circle cx="${fmt(cx+s/4)}" cy="${fmt(cy+s/3)}" r="${fmt(s/10)}" fill="#cbd5e1"/>`}
  for(const c of children(r,ctx)){const cw=num(c,'Width',1),ch=num(c,'Height',1),p=placement(c,{W:cw,H:ch,parent:env});out+=`<g transform="${p.svg}">${shapeSvg(c,ctx,stats)}</g>`}
  return out}
// Sub-shapes: the shape's own, matched to the master's by MasterShape; the master's when the shape lists none.
// A sub-shape can also be an instance of another master (a vendor faceplate dropped into a group): it inherits from that.
function children(r,ctx){const own=kids(kid(r.el,'Shapes'),'Shape'),mkids=r.master?children(r.master,ctx):[];
  if(!own.length)return mkids;return own.map(el=>{const ms=el.getAttribute('MasterShape'),mid=el.getAttribute('Master'),m=mid!=null?ctx.v?.masters?.get(mid):null;
    const mm=m?(ms!=null&&m.shapes.find(k=>k.el.getAttribute('ID')===ms))||m.shapes[0]||null:ms!=null?mkids.find(k=>k.el.getAttribute('ID')===ms):null;const x=rec(el,mm,r.styles);x.partRels=r.partRels;return x})}
// A 1-D shape is a connector or line, unless it is a group or a picture (rack-mount devices are 1-D groups that snap to rails).
function isLine(r,ctx){if(!(cellRaw(r,'BeginX')&&cellRaw(r,'EndX')))return false;for(let x=r;x;x=x.master)if(kid(x.el,'ForeignData'))return false;return!children(r,ctx).length}
function textOf(r){for(let x=r;x;x=x.master){const t=kid(x.el,'Text');if(t){let s='';const walk=n=>{for(const c of n.childNodes){if(c.nodeType===3)s+=c.nodeValue;else if(c.nodeType===1&&c.localName==='fld')s+=c.textContent;else if(c.nodeType===1)walk(c)}};walk(t);return s.replace(/\r\n?/g,'\n').replace(/\n+$/,'').trim()}}return''}
// The field a piece of data belongs in: by its label or key, then by the names other tools use, else a field of its own.
const KEYS=[[/^(ip|ip ?address|ipv4)$/i,'ip'],[/host ?name|network name|^name$/i,'hostname'],[/manufacturer|vendor|make/i,'vendor'],[/model|product (number|name)/i,'model'],[/serial/i,'serial'],[/mac/i,'mac'],[/location|building|room|floor/i,'location'],[/operating system|^os$|firmware/i,'os'],[/asset/i,'asset'],[/owner|department/i,'owner'],[/^status$/i,'status'],[/power/i,'power']];
function fieldFor(lab,fields=C.FIELDS){const l=String(lab).trim().toLowerCase(),f=fields.find(x=>x.label.toLowerCase()===l)||fields.find(x=>x.key.toLowerCase()===l),key=f?.key||KEYS.find(([re])=>re.test(lab))?.[1]||l.replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');return key?{key,number:f?.type==='number'||key==='power'}:null}
function dataOf(r,fields=C.FIELDS){const out={};
  for(const sec of mergedSections(r,'Property'))for(const row of sec.rows.values()){const lab=row.cells.Label?.getAttribute('V')||row.N?.replace(/^Prop\./,'')||'',val=row.cells.Value?.getAttribute('V');if(!lab||val==null||val===''||row.cells.Invisible?.getAttribute('V')==='1')continue;
    const f=fieldFor(lab,fields);if(f&&out[f.key]==null)out[f.key]=f.number&&!isNaN(+val)?+val:val}return out}
// Data on the shapes inside a group (a faceplate in a labelled box): the group's own comes first, then theirs, outermost first.
function dataWithin(r,ctx){const out=dataOf(r);for(const c of children(r,ctx))for(const[k,v]of Object.entries(dataWithin(c,ctx)))if(out[k]==null)out[k]=v;return out}
// Hyperlinks of a shape, its default first: a web address, or another page of the drawing (by name).
function linksOf(r){const v=(c,n)=>(c[n]?.getAttribute('V')||'').trim(),out=[];for(const sec of mergedSections(r,'Hyperlink'))for(const row of sec.rows.values()){const c=row.cells,url=v(c,'Address'),sub=v(c,'SubAddress');if(url||sub)out[v(c,'Default')==='1'?'unshift':'push']({url,page:url?'':sub.replace(/\/.*$/,''),name:v(c,'Description')})}return out}
// First row of a text section (Character, Paragraph): the shape's, its master's, then its text style's.
function firstRow(r,name){for(const sec of mergedSections(r,name)){const row=[...sec.rows.values()][0];if(row)return row.cells}
  let id=styleId(r,'TextStyle');for(let g=0;id!=null&&g<12;g++){const st=r.styles?.get(id);if(!st)break;const sec=kids(st.el,'Section').find(x=>x.getAttribute('N')===name),row=sec&&kids(sec,'Row')[0];if(row)return cellsOf(row);id=st.el.getAttribute('TextStyle')}return{}}
function textStyle(r){const ch=firstRow(r,'Character'),pa=firstRow(r,'Paragraph'),v=(c,n)=>c[n]?.getAttribute('V'),st=+v(ch,'Style')||0,ha=v(pa,'HorzAlign');
  return{size:+v(ch,'Size')>0?+v(ch,'Size'):12/72,color:color(v(ch,'Color'),null),bold:!!(st&1),italic:!!(st&2),align:ha==='0'?'start':ha==='2'?'end':'middle',font:fontStack(v(ch,'Font'))}}
// Visio's font, with a close fallback where it is not installed (Cambria → Georgia, Calibri → sans…)
function fontStack(f){f=String(f||'').replace(/["'<>;{}]/g,'').trim();if(!f||/^\d+$/.test(f)||/^themed$/i.test(f))return null;
  return/cambria|times|georgia|garamond|book antiqua|palatino|century|serif$/i.test(f)?`"${f}", Georgia, "Times New Roman", serif`:`"${f}", ${C.FONT}`}
const charSize=r=>textStyle(r).size;
// The text block in the shape's local inches (y up), with its margins and vertical alignment.
function textBlock(r,env){const tw=num(r,'TxtWidth',env.W,null,env),th=num(r,'TxtHeight',env.H,null,env),te={...env,TW:tw,TH:th},m=n=>num(r,n,4/72,'TextStyle')*unit,px=num(r,'TxtPinX',env.W/2,null,env),py=num(r,'TxtPinY',env.H/2,null,env);
  return{px,py,a:num(r,'TxtAngle',0,null,env),x:px-num(r,'TxtLocPinX',tw/2,null,te),y:py-num(r,'TxtLocPinY',th/2,null,te),w:tw,h:th,ml:m('LeftMargin'),mr:m('RightMargin'),mt:m('TopMargin'),mb:m('BottomMargin'),valign:num(r,'VerticalAlign',1,'TextStyle')}}
// Lay a label out the way Visio lays out the shape's text: styled, aligned in its text block and wrapped to its width.
// The text turns with the shape (`turn`, the angle of everything around it included) and about its own pin by TxtAngle.
function placeLabel(l,r,env,p,X,Y,k,text,turn){const tb=textBlock(r,env),ts=textStyle(r);
  // Visio's text as drawn: its font and size, no halo; a little slack so browser fonts do not wrap where Visio did not
  Object.assign(l,{text,size:Math.max(1,Math.min(96,+(ts.size*unit*k).toFixed(2))),bold:ts.bold,italic:ts.italic,align:ts.align,rotation:0,halo:false});if(ts.color)l.color=ts.color;if(ts.font)l.font=ts.font;
  l.wrapWidth=Math.max(4,Math.max(.01,tb.w-tb.ml-tb.mr)*k*1.3);// a little slack: browser fonts run slightly wider than Visio's
  const hIn=C.labelMetrics(l,text).h/k,ax=ts.align==='start'?tb.x+tb.ml:ts.align==='end'?tb.x+tb.w-tb.mr:tb.x+tb.w/2,top=tb.valign===0?tb.y+tb.h-tb.mt:tb.valign===2?tb.y+tb.mb+hIn:tb.y+tb.h/2+hIn/2;
  const base=top-.95*l.size/k,c=Math.cos(tb.a),s=Math.sin(tb.a),at=[tb.px+(ax-tb.px)*c-(base-tb.py)*s,tb.py+(ax-tb.px)*s+(base-tb.py)*c],q=typeof p==='function'?p(at):apply(p,at);l.x=X(q[0]);l.y=Y(q[1]);l.rotation=degrees(turn+tb.a)}
// Visio's angle (counter-clockwise, radians) as Port's (clockwise, degrees, -180 to 180).
const degrees=a=>{const d=+(-a*180/Math.PI%360).toFixed(2);return(d>180?d-360:d<=-180?d+360:d)||0};
function userCell(r,name){for(const sec of mergedSections(r,'User'))for(const row of sec.rows.values())if(row.N===name||row.N==='User.'+name)return row.cells.Value?.getAttribute('V')||'';return''}
// Port's own description of an item (User.PortProps, written by Port's Visio export), checked field by field.
const portProps=(r,kind)=>propsFrom(userCell(r,'PortProps'),kind);
function propsFrom(json,kind){let o;try{o=JSON.parse(json||'{}')}catch{o={}}if(!o||typeof o!=='object')return{};const out={},is=(k,re)=>typeof o[k]==='string'&&re.test(o[k]);
  if(is('pin',/^(frame|[tblr]{1,2})$/))out.pin=o.pin;
  if(kind==='zone'){if(is('style',/^(plain|header|outline|tab)$/))out.style=o.style;for(const k of['contain','autoFit','showMeta'])if(typeof o[k]==='boolean')out[k]=o[k];if(is('dash',/^[\d. ]{0,24}$/))out.dash=o.dash}
  if(kind==='node'){if(is('display',/^(symbol|card|tile|circle|shape|none)$/))out.display=o.display;if(Array.isArray(o.ports)&&o.ports.length<=256&&o.ports.every(p=>Array.isArray(p)&&p[0]>=0&&p[0]<=1&&p[1]>=0&&p[1]<=1))out.ports=o.ports.map(p=>({id:C.uid(),x:+p[0],y:+p[1],name:String(p[2]??'').slice(0,60)}))}
  if(kind==='edge'){if(typeof o.linkType==='string'&&Shapes.linkTypes[o.linkType])out.linkType=o.linkType;for(const k of['fromIf','toIf'])if(typeof o[k]==='string')out[k]=o[k].slice(0,60);if(is('routing',/^(auto|hv|vh|free|straight)$/))out.routing=o.routing;for(const k of['fromPort','toPort'])if(Number.isInteger(o[k])&&o[k]>=0)out[k]=o[k]}
  return out}
const hashStr=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return(h>>>0).toString(36)};
const hashBytes=b=>{let h=2166136261^b.length;for(let i=0;i<b.length;i++){h^=b[i];h=Math.imul(h,16777619)}return(h>>>0).toString(36)};

// ---------- document parts ----------
async function load(blob){const pkg=await readPackage(blob),docRels=pkg.rels(pkg.docPart),doc=pkg.xml(pkg.docPart);
  const styles=new Map();for(const st of doc?.getElementsByTagName('StyleSheet')||[])styles.set(st.getAttribute('ID'),{el:st,cells:cellsOf(st)});
  const masters=new Map(),mastersPart=Object.values(docRels).find(r=>/\/masters$/.test(r.type))?.target;
  if(mastersPart){const mx=pkg.xml(mastersPart),mr=pkg.rels(mastersPart);for(const m of mx?.getElementsByTagName('Master')||[]){const rid=kid(m,'Rel')?.getAttribute('r:id'),part=rid&&mr[rid]?.target,content=part&&pkg.xml(part),partRels=part?pkg.rels(part):{};
      const shapes=content?kids(kid(content.documentElement,'Shapes'),'Shape').map(el=>{const x=rec(el,null,styles);x.partRels=partRels;return x}):[];
      masters.set(m.getAttribute('ID'),{id:m.getAttribute('ID'),name:m.getAttribute('NameU')||m.getAttribute('Name')||'Shape',hidden:m.getAttribute('Hidden')==='1',shapes,sheet:cellsOf(kid(m,'PageSheet'))})}}
  const pages=[],pagesPart=Object.values(docRels).find(r=>/\/pages$/.test(r.type))?.target;
  if(pagesPart){const px=pkg.xml(pagesPart),pr=pkg.rels(pagesPart);for(const p of px?.getElementsByTagName('Page')||[]){const rid=kid(p,'Rel')?.getAttribute('r:id'),part=rid&&pr[rid]?.target,content=part&&pkg.xml(part);
      const sheet=kid(p,'PageSheet'),cells=cellsOf(sheet),get=(n,d)=>{const c=cells[n];return c&&!isNaN(+c.getAttribute('V'))?+c.getAttribute('V'):d},ps=get('PageScale',1),ds=get('DrawingScale',1);const layers=[];for(const s of kids(sheet,'Section'))if(s.getAttribute('N')==='Layer')for(const row of kids(s,'Row')){const rc=cellsOf(row);layers.push({name:rc.Name?.getAttribute('V')||'Layer '+(layers.length+1),visible:rc.Visible?.getAttribute('V')!=='0',print:rc.Print?.getAttribute('V')!=='0',locked:rc.Lock?.getAttribute('V')==='1'})}
      pages.push({id:p.getAttribute('ID'),name:p.getAttribute('Name')||p.getAttribute('NameU')||'Page',nameU:p.getAttribute('NameU')||'',background:p.getAttribute('Background')==='1',backPage:p.getAttribute('BackPage'),W:get('PageWidth',11),H:get('PageHeight',8.5),scale:ps>0&&ds>0?ds/ps:1,layers,content,partRels:part?pkg.rels(part):{}})}}
  return{pkg,styles,masters,pages}}
const instance=(el,v,partRels)=>{const mid=el.getAttribute('Master'),m=mid!=null?v.masters.get(mid):null,ms=el.getAttribute('MasterShape');let base=null;
  if(m)base=(ms!=null&&m.shapes.find(s=>s.el.getAttribute('ID')===ms))||m.shapes[0]||null;
  const r=rec(el,base,v.styles);r.partRels=partRels;r.masterInfo=m;return r};

// ---------- stencil → pack ----------
function masterSvg(m,ctx,stats){if(!m.shapes.length)return null;let out='',bb=null;const grow=p=>{bb=bb?{x0:Math.min(bb.x0,p[0]),y0:Math.min(bb.y0,p[1]),x1:Math.max(bb.x1,p[0]),y1:Math.max(bb.y1,p[1])}:{x0:p[0],y0:p[1],x1:p[0],y1:p[1]}};
  for(const r of m.shapes){if(isLine(r,ctx))continue;const W=num(r,'Width',1),H=num(r,'Height',1),p=placement(r,{W,H,parent:{W:1,H:1}});for(const c of[[0,0],[W,0],[0,H],[W,H]])grow(apply(p,c));out+=`<g transform="${p.svg}">${shapeSvg(r,ctx,stats)}</g>`}
  if(!bb||!out)return null;const pad=Math.max(bb.x1-bb.x0,bb.y1-bb.y0)*.03,x=bb.x0-pad,y=bb.y0-pad,w=bb.x1-bb.x0+2*pad,h=bb.y1-bb.y0+2*pad;
  return{vb:`${fmt(x)} ${fmt(-(y+h))} ${fmt(w)} ${fmt(h)}`,svg:`<g transform="scale(1 -1)">${out}</g>`}}
async function stencilToPack(file){const v=await load(file),name=file.name.replace(/\.[^.]+$/,''),stats={nurbs:0,emf:0,skipped:0,lines:0,hidden:0};if(!v.masters.size)throw Error('No master shapes found in this stencil.');
  const pack={id:'u-'+hashStr(name+Date.now()),name,source:'visio',created:new Date().toISOString(),categories:[{id:'pack:vs-'+hashStr(name),name}],shapes:{}};const catId=pack.categories[0].id;
  for(const m of v.masters.values()){if(m.hidden){stats.skipped++;stats.hidden++;continue}const ctx={v,pkg:v.pkg,partRels:m.shapes[0]?.partRels||{}};
    if(m.shapes.length&&m.shapes.every(r=>isLine(r,ctx))){stats.skipped++;stats.lines++;continue}// connectors and lines become links, not shapes
    const s=masterSvg(m,ctx,stats);if(!s){stats.skipped++;continue}
    if(!Packs.isSafeMarkup(s.svg)){stats.skipped++;continue}
    pack.shapes['vs-'+hashStr(name+'|'+m.id+'|'+m.name)]=Packs.stencilFrom(m.name,s.vb,s.svg,{cat:catId,tags:'visio '+name,source:file.name,recolor:false})}
  if(!Object.keys(pack.shapes).length)throw Error(stats.lines&&stats.lines+stats.hidden===stats.skipped?'This stencil only has connectors and lines: in Port these are links, so there are no shapes to import.':'None of the masters in this stencil could be drawn.');
  return{pack,stats,count:Object.keys(pack.shapes).length}}

// ---------- drawing → document ----------
// Recognised network masters can become Port's own devices (with analysis); otherwise they keep the Visio look.
const DEVICES=[[/firewall|\basa|fortigate|palo ?alto/i,'firewall'],[/layer ?3|l3 ?switch|multilayer/i,'l3switch'],[/switch/i,'switch'],[/router/i,'router'],[/wireless ?(lan)? ?controller|wlc/i,'wlc'],[/access point|\bap\b|wifi|wireless/i,'wap'],[/load ?balancer/i,'loadbalancer'],
  [/server|blade/i,'server'],[/storage|\bsan\b|\bnas/i,'storage'],[/laptop|notebook/i,'laptop'],[/\bpcs?\b|workstation|desktop|computer/i,'workstation'],[/printer/i,'printer'],[/ip ?phone|phone/i,'ipphone'],[/ptz/i,'ptzcamera'],[/fish ?eye/i,'fisheyecamera'],[/turret|eye ?ball/i,'turretcamera'],[/bullet.*cam|cam.*bullet/i,'bulletcamera'],[/dome.*cam|cam.*dome/i,'domecamera'],[/camera|cctv/i,'camera'],[/door ?controller/i,'doorcontroller'],[/card ?reader/i,'cardreader'],[/cloud|internet/i,'internet'],[/modem/i,'modem'],[/\bups\b|smart-?ups/i,'ups']];
function deviceType(name){if(!name)return null;for(const[re,t]of DEVICES)if(re.test(name)&&Stencils.shapes[t])return t;return null}
async function drawingToDoc(file,opt={}){const v=await load(file),urls=[],stats={nurbs:0,emf:0,shapes:0,links:0,urls:0,zones:0,images:0,text:0,devices:0,restored:0,restoredLinks:0},doc=C.newDoc(file.name.replace(/\.[^.]+$/,'')),stencils={};doc.pages=[];
  const layerIds=new Map();const layerFor=(pv,idx)=>{const L=pv.layers[idx];if(!L)return doc.layers[0].id;if(!layerIds.has(L.name)){let l=doc.layers.find(x=>x.name===L.name);if(!l){l={id:C.uid(),name:L.name,visible:L.visible,locked:false,print:L.print};doc.layers.push(l)}layerIds.set(L.name,l.id)}return layerIds.get(L.name)};
  const pageMap=new Map(),addLinks=(n,r)=>{const list=linksOf(r);if(list.length)urls.push({n,list})};
  // a text box turned with its shape: its outline is the box around the turned text
  const turnBox=n=>{const a=(n.labels[0].rotation||0)*Math.PI/180;if(!a)return;const c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),w=n.w*c+n.h*s,h=n.w*s+n.h*c;n.x+=(n.w-w)/2;n.y+=(n.h-h)/2;n.w=w;n.h=h};
  try{for(const pv of v.pages){unit=pv.scale||1;const k=25.4*C.PX/unit,page=C.page(pv.name);page.paper='Custom';page.customW=Math.round(pv.W/unit*25.4);page.customH=Math.round(pv.H/unit*25.4);if(unit>1.001||unit<.999)stats.scaled=(stats.scaled||0)+1;page.orientation=pv.W>=pv.H?'landscape':'portrait';page.margin=0;page.autoSize=false;page.isBackground=pv.background;page.items=[];pageMap.set(pv.id,page);doc.pages.push(page);
    if(!pv.content)continue;const ctx={v,pkg:v.pkg,partRels:pv.partRels},X=x=>x*k,Y=y=>(pv.H-y)*k,idMap=new Map(),edges=[],shapes=kids(kid(pv.content.documentElement,'Shapes'),'Shape');
    for(const el of shapes){const r=instance(el,v,pv.partRels);const W=num(r,'Width',0),H=num(r,'Height',0),env={W,H},text=num(r,'HideText',0)===1?'':textOf(r),mname=r.masterInfo?.name||'',layerIdx=+(str(r,'LayerMember','').split(';')[0]);const layer=isNaN(layerIdx)?doc.layers[0].id:layerFor(pv,layerIdx);
      // 1-D: connectors and lines
      if(isLine(r,ctx)){const p=placement(r,{W,H,parent:{W:pv.W,H:pv.H}});const way=geomPoints(r,env);let pts=way.map(q=>apply(p,q));const b=[num(r,'BeginX'),num(r,'BeginY')],e=[num(r,'EndX'),num(r,'EndY')];if(pts.length<2)pts=[b,e];else{pts[0]=b;pts[pts.length-1]=e}
        const px=pts.map(q=>[X(q[0]),Y(q[1])]).filter((q,i,a)=>!i||Math.hypot(q[0]-a[i-1][0],q[1]-a[i-1][1])>.5);const edge=C.edge(px.length>1?px:[[X(b[0]),Y(b[1])],[X(e[0]),Y(e[1])]],null,null);
        const ln=lineStyle(r,env);edge.stroke=ln.stroke;edge.strokeWidth=Math.max(.25,+(ln.width*k).toFixed(2));edge.dash=ln.dash?'6 4':'';edge.endMarker=num(r,'EndArrow',0,'LineStyle')>0?'arrow':'none';edge.startMarker=num(r,'BeginArrow',0,'LineStyle')>0?'arrow':'none';
        const ortho=px.every((q,i)=>!i||Math.abs(q[0]-px[i-1][0])<.6||Math.abs(q[1]-px[i-1][1])<.6);const curved=way.smooth&&px.length>2&&!opt.reroute;if(curved)edge.curve='smooth';edge.routing=opt.reroute?'auto':ortho&&!curved?'hv':'free';edge.jumps=false;edge.layer=layer;edge.data=dataOf(r,C.LINK_FIELDS);
        if(userCell(r,'PortKind')==='edge'){const pp=portProps(r,'edge');Object.assign(edge,pp);delete edge.fromPort;delete edge.toPort;edge._ports=[pp.fromPort,pp.toPort];stats.restoredLinks++}
        if(text){const ts=textStyle(r),l=C.label(text,0,0,Math.max(2,Math.min(48,+(ts.size*unit*k).toFixed(1))));if(ts.color)l.color=ts.color;if(ts.font)l.font=ts.font;l.bold=ts.bold;l.anchor={t:.5,dx:0,dy:-9};l.background=true;edge.labels.push(l)}addLinks(edge,r);idMap.set(el.getAttribute('ID'),edge);edges.push(edge);page.items.push(edge);stats.links++;continue}
      if(!(W>0&&H>0))continue;const p=placement(r,{W,H,parent:{W:pv.W,H:pv.H}}),centre=apply(p,[W/2,H/2]),cx=X(centre[0]),cy=Y(centre[1]),w=W*k,h=H*k,rot=-p.a*180/Math.PI;
      const fl=fillStyle(r),ln=lineStyle(r,env),geom=mergedSections(r,'Geometry').filter(s=>cv(s.cells,'NoShow',env)!==1),
        drawn=geom.filter(s=>!((cv(s.cells,'NoFill',env)===1||fl.none)&&(cv(s.cells,'NoLine',env)===1||ln.none))),// text boxes carry an invisible rectangle
        img=foreignImage(r,ctx),subs=children(r,ctx).length,portKind=userCell(r,'PortKind'),portType=userCell(r,'PortType'),
        isContainer=portKind==='zone'||/container/i.test(userCell(r,'msvStructureType'))||/container/i.test(mname);
      if(portKind==='auto'){const o=idMap.get(userCell(r,'PortOwner'));if(o&&(o.kind==='zone'||o.kind==='edge'&&o._ports||o.kind==='node'&&!o.type.startsWith('vs-')&&o.type!=='image'))continue}// the restored item draws it again
      const asText=()=>{stats.text++;return C.text(text,cx-w/2,cy-h/2,w,h)};let n;
      if(isContainer){n=C.zone(text.split('\n').map(x=>x.trim()).filter(Boolean).join(' · ')||(portKind?'':mname||'Container'),cx-w/2,cy-h/2,w,h,fl.none?'none':fl.fill,ln.none?'#94a3b8':ln.stroke);n.style=n.labels[0].text?'header':'plain';if(portKind==='zone')Object.assign(n,portProps(r,'zone'));n.dash=ln.dash?'7 5':'';n.data=dataOf(r,C.ZONE_FIELDS);stats.zones++}
      else if(!drawn.length&&!img&&!subs){if(!text)continue;n=asText()}
      else if(img?.url&&!drawn.length&&!subs){n=C.node('image',cx-w/2,cy-h/2,text,w,h);n.image=img.url;n.display='symbol';n.ports=[];stats.images++}
      else{// drawings exported from Port carry the item's own type: they come back as real devices
        const own=portKind==='node'&&(Stencils.shapes[portType]||Shapes.basic[portType])?portType:null,dt=own||opt.devices&&deviceType(mname||text);
        if(dt){n=Shapes.make(dt,0,0,text);n.w=Math.max(w,12);n.h=Math.max(h,12);C.move(n,cx-n.w/2-n.x,cy-n.h/2-n.y);
          if(Shapes.basic[dt]){n.fill=fl.none?'none':fl.fill;n.stroke=ln.none?'none':ln.stroke;n.strokeWidth=Math.max(.5,+(ln.width*k).toFixed(2));n.dash=ln.dash?'6 4':''}if(own){Object.assign(n,portProps(r,'node'));stats.restored++}else stats.devices++}
        else{const body=shapeSvg(r,ctx,stats);if(!body&&!text)continue;
          if(!body)n=asText();else{const svg=`<g transform="matrix(1 0 0 -1 0 ${fmt(H)})">${body}</g>`,key='vs-'+hashStr((mname||'shape')+'|'+svg);
            if(!stencils[key])stencils[key]={name:mname||'Visio shape',cat:'doc-shapes',w:64,h:Math.round(64*H/W)||64,vb:`0 0 ${fmt(W)} ${fmt(H)}`,svg,tier:5,tags:'visio '+mname.toLowerCase(),source:file.name,recolor:false};
            n=C.node(key,cx-w/2,cy-h/2,text,w,h);n.display='symbol';stats.shapes++}}}
      if(n.kind==='node'){if(rot)n.rotation=+rot.toFixed(2);if(p.fx)n.flipX=true;if(p.fy)n.flipY=true}
      n.layer=layer;n.data={...(n.kind==='zone'?{}:dataWithin(r,ctx)),...(n.data||{})};addLinks(n,r);if(mname)n.data.visioMaster=mname;
      if(n.kind!=='zone'&&n.labels?.[0]){if(text){placeLabel(n.labels[0],r,env,p,X,Y,k,text,p.a||0);if(n.kind==='text')turnBox(n)}else n.labels=[]}
      // text on a group's inner shapes (titles and captions inside a grouped box) becomes more labels on the group
      if(n.kind==='node'&&subs&&n.labels){const walk=(par,f,penv,ang)=>{for(const c of children(par,ctx)){const cw=num(c,'Width',0),ch=num(c,'Height',0),pc=placement(c,{W:cw,H:ch,parent:penv}),fc=pt=>f(apply(pc,pt)),t=num(c,'HideText',0)===1?'':textOf(c);
          if(t&&cw>0&&ch>0){const l=C.label(t,0,0,10);placeLabel(l,c,{W:cw,H:ch},fc,X,Y,k,t,ang+(pc.a||0));n.labels.push(l)}walk(c,fc,{W:cw,H:ch},ang+(pc.a||0))}};walk(r,pt=>apply(p,pt),env,p.a||0)}
      idMap.set(el.getAttribute('ID'),n);page.items.push(n)}
    // glue connectors to what they connect (Connects: FromSheet = connector, ToSheet = shape)
    for(const c of pv.content.getElementsByTagName('Connect')){const e=idMap.get(c.getAttribute('FromSheet')),t=idMap.get(c.getAttribute('ToSheet'));if(!e||e.kind!=='edge'||!t||t.kind==='edge')continue;const cell=c.getAttribute('FromCell')||'',end=/^Begin/.test(cell)?0:/^End/.test(cell)?1:-1;if(end<0)continue;const ix=e._ports?.[end],port=ix!=null&&t.ports?.[ix]?.id||null;e[end?'to':'from']={node:t.id,port}}
    // One cable is often drawn as several lines end to end (Visio left them unglued too). The chains are worked out first: only a
    // chain's far ends may glue, so a joint lying on a shape does not tie the line to it. With join on, each chain becomes one link.
    const s=1;const chains=JoinLines.plan(edges,{mode:'page',tol:JoinLines.tolOf(page),items:page.items}),inner=new Set(),joined=new Set();
    if(opt.join!==false){const r=JoinLines.applyPage(doc,page,{chains});stats.pieces=(stats.pieces||0)+r.pieces;stats.joined=(stats.joined||0)+r.merged;stats.links-=r.pieces-r.merged;r.survivors.forEach(id=>joined.add(id))}
    else for(const ch of chains)ch.forEach((c,i)=>{if(i)inner.add(c.e.id+(c.rev?'|to':'|from'));if(i<ch.length-1)inner.add(c.e.id+(c.rev?'|from':'|to'))});
    const links=page.items.filter(n=>n.kind==='edge');for(const e of links)delete e._ports;
    // Visio files often leave connectors unglued, ending exactly on a device: glue such an end to the smallest shape under
    // it (not a background panel), at a connection point where the line ends — nothing moves, and moving the device now drags the link along
    const nodes=page.items.filter(n=>n.kind==='node'),panels=JoinLines.panelSet(nodes);
    for(const e of links)for(const end of[0,1]){const key=end?'to':'from';if(e[key]||inner.has(e.id+'|'+key))continue;const t=JoinLines.pickTarget(end?e.points.at(-1):e.points[0],nodes,{s,panels});if(!t)continue;JoinLines.glueEnd(e,end,t);stats.glued=(stats.glued||0)+1}
    if(opt.reroute)for(const e of links)if(joined.has(e.id))e.routing='auto';
    // the drawing keeps Visio's stacking order (links over panels, devices over links where Visio has them)
    page.stack='doc'}}finally{unit=1}
  // links to other pages, now that every page is there
  for(const{n,list}of urls){const web=l=>/^[a-z][\w+.-]*:/i.test(l.url)&&C.safeUrl(l.url)?l.url:null,to=l=>{const pv=l.page&&v.pages.find(p=>p.name===l.page||p.nameU===l.page);return pv?'#page:'+pageMap.get(pv.id).id:null};
    list.forEach((l,i)=>{const go=web(l)||to(l);if(go&&!n.url){n.url=go;stats.urls++}else{const key='link'+(i?'_'+(i+1):'');if(n.data[key]==null)n.data[key]=l.url||l.page}})}
  for(const pv of v.pages){const page=pageMap.get(pv.id);if(pv.backPage&&pageMap.get(pv.backPage))page.background=pageMap.get(pv.backPage).id}
  if(Object.keys(stencils).length)doc.stencils=stencils;doc.meta.description=`Imported from ${file.name}`;
  if(!doc.pages.length)throw Error('This Visio file has no pages.');if(!doc.pages.some(p=>!p.isBackground))doc.pages[0].isBackground=false;
  return{doc,stats}}

// File ▸ Open / drop of a Visio drawing: open it as a new drawing or add its pages to this one.
async function openDrawing(file){notify('Reading '+file.name+'…',2000);let peek;try{peek=await load(file)}catch(err){return notify(err.message,6000)}
  const fg=peek.pages.filter(p=>!p.background),count=tag=>peek.pages.reduce((s,p)=>s+(p.content?p.content.getElementsByTagName(tag).length:0),0),
    glued=peek.pages.reduce((s,p)=>s+new Set([...p.content?.getElementsByTagName('Connect')||[]].map(c=>c.getAttribute('FromSheet'))).size,0);
  const d=openDialog('Visio drawing',`<p><b>${html(file.name)}</b> — ${fg.length} page${fg.length===1?'':'s'}${peek.pages.length>fg.length?` + ${peek.pages.length-fg.length} background`:''} · ${count('Shape')} shapes · ${glued} glued connector${glued===1?'':'s'} · ${peek.masters.size} masters</p>
    <p class="muted">Shapes keep their Visio look, connectors stay glued to their shapes, containers become zones, shape data becomes fields, and layers and background pages carry over. Everything is editable.</p>
    <label class="check"><input type="checkbox" id="vsDev" ${S.prefs.visioDevices?'checked':''}>Use Port's device icons for recognised network shapes (router, switch, firewall, server…) — they then get ports, design checks and the legend</label>
    <label class="check"><input type="checkbox" id="vsJoin" ${S.prefs.visioJoin!==false?'checked':''}>Join lines drawn in pieces into single connectors — the look stays the same</label>
    <label class="check"><input type="checkbox" id="vsRoute">Re-route connectors around shapes (otherwise Visio's routes are kept)</label>
    <footer><button data-close>Cancel</button><span class="spacer"></span><button data-vs="add" ${items().length?'':'disabled'}>Add its pages to this drawing</button><button class="primary" data-vs="open">Open as a new drawing</button></footer>`);
  d.onclick=async e=>{if(e.target.closest('[data-close]'))return closeDialog();const b=e.target.closest('[data-vs]');if(!b)return;const opt={devices:$('vsDev').checked,reroute:$('vsRoute').checked,join:$('vsJoin').checked};S.prefs.visioDevices=opt.devices;S.prefs.visioJoin=opt.join;savePrefs();closeDialog();
    let res;try{res=await drawingToDoc(file,opt)}catch(err){console.error(err);return notify('Could not import: '+err.message,6000)}const{doc,stats}=res;
    if(b.dataset.vs==='open'){if(S.dirty&&!await askYes('Unsaved changes stay recoverable with Undo.',{title:'Open “'+file.name+'”?',ok:'Open'}))return;loadDocument(doc,{name:file.name})}
    else{Packs.installDoc(doc);const r=mutate(()=>Merge.insertPages(S.doc,doc,{after:S.pageIndex,avoidClash:false}));if(r)gotoPage(S.doc.pages.indexOf(r.pages[0]))}
    const bits=[`${stats.shapes+stats.devices+stats.restored} shapes`,`${stats.links} connectors`];if(stats.joined)bits.push(`${stats.pieces} line pieces joined into ${stats.joined} links`);if(stats.zones)bits.push(`${stats.zones} containers → zones`);if(stats.images)bits.push(`${stats.images} pictures`);if(stats.text)bits.push(`${stats.text} text blocks`);if(stats.devices)bits.push(`${stats.devices} as Port devices`);if(stats.urls)bits.push(`${stats.urls} hyperlink${stats.urls>1?'s':''}`);if(stats.scaled)bits.push(`${stats.scaled} scaled page${stats.scaled>1?'s':''} at paper size`);if(stats.restored)bits.push(`${stats.restored} restored as Port items`);
    notify(`Imported ${file.name}: ${bits.join(' · ')}.${stats.emf?` ${stats.emf} picture${stats.emf>1?'s':''} could not be drawn and appear${stats.emf>1?'':'s'} as dashed boxes.`:''}`,8000)}}
// .vss / .vsd / .vst are read by js/vsdbin.js; isLegacy is true only when that reader is missing.
const legacyOk=()=>typeof VsdBin!=='undefined',isStencil=name=>/\.(vssx|vssm)$/i.test(name)||legacyOk()&&/\.vss$/i.test(name),isDrawing=name=>/\.(vsdx|vsdm|vstx|vstm)$/i.test(name)||legacyOk()&&/\.(vsd|vst)$/i.test(name),isLegacy=name=>!legacyOk()&&/\.(vsd|vss|vst)$/i.test(name);
return{load,stencilToPack,drawingToDoc,openDrawing,isStencil,isDrawing,isLegacy,deviceType,fieldFor,propsFrom,repad,_:{geomPath,geomPoints,evalF,color,ellArc,degrees}};
})();
if(typeof module!=='undefined')module.exports=Visio;
