// draw.io / diagrams.net drawings (.drawio, or .xml holding a drawing) → editable pages: boxes, text, pictures, containers and swimlanes (zones), groups, layers,
// connectors with their way points, arrowheads and labels, object data (fields), web and page links. The file only names the shapes of draw.io's own libraries
// (Cisco, AWS…) without their drawing, so network shapes become Port's devices and anything unknown a labelled box.
const Drawio=(()=>{
const C=Core;
const isDrawing=text=>/^\s*(<\?xml[^>]*\?>\s*)?(<!--[^]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<(mxfile|mxGraphModel)\b/.test(text);

// ---------- file ----------
async function inflate(b64){const bin=atob(b64.replace(/\s+/g,'')),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  const t=await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();return/^\s*</.test(t)?t:decodeURIComponent(t)}
function parse(t){const d=new DOMParser().parseFromString(t,'application/xml');if(d.querySelector('parsererror'))throw Error('This draw.io file is damaged and cannot be read.');return d.documentElement}
async function load(text){const root=parse(text);if(root.nodeName==='mxGraphModel')return{own:false,pages:[{id:'1',name:'Page-1',model:root}]};if(root.nodeName!=='mxfile')throw Error('This is not a draw.io drawing.');const pages=[];
  for(const d of root.getElementsByTagName('diagram')){let m=[...d.children].find(c=>c.nodeName==='mxGraphModel');if(!m){const raw=d.textContent.trim();if(!raw)continue;let x;try{x=raw[0]==='<'?raw:await inflate(raw)}catch{throw Error('This draw.io file is damaged and cannot be read.')}m=parse(x)}
    pages.push({id:d.getAttribute('id')||String(pages.length),name:d.getAttribute('name')||'Page-'+(pages.length+1),model:m})}
  if(!pages.length)throw Error('This draw.io file has no pages.');return{own:root.getAttribute('host')==='Port Network Studio',pages}}

// ---------- cells ----------
const styleOf=s=>{const out={},names=[];for(const part of String(s||'').split(';')){const i=part.indexOf('=');if(i>0)out[part.slice(0,i).trim()]=part.slice(i+1).trim();else if(part.trim())names.push(part.trim())}out._=names;return out};
const numOf=(v,d=0)=>{const x=parseFloat(v);return Number.isFinite(x)&&Math.abs(x)<1e6?x:d};
const point=el=>[numOf(el.getAttribute('x')),numOf(el.getAttribute('y'))];
function cellsOf(model){const out=new Map(),root=[...model.children].find(c=>c.nodeName==='root');
  for(const el of root?.children||[]){const wrap=el.nodeName!=='mxCell',c=wrap?[...el.children].find(x=>x.nodeName==='mxCell'):el;if(!c)continue;const id=(wrap?el:c).getAttribute('id')||c.getAttribute('id');if(id==null||out.has(id))continue;
    const g=[...c.children].find(x=>x.nodeName==='mxGeometry'),geo={x:0,y:0,w:0,h:0,relative:false,points:[]};
    if(g){geo.x=numOf(g.getAttribute('x'));geo.y=numOf(g.getAttribute('y'));geo.w=numOf(g.getAttribute('width'));geo.h=numOf(g.getAttribute('height'));geo.relative=g.getAttribute('relative')==='1';
      for(const k of g.children){const as=k.getAttribute('as');if(k.nodeName==='mxPoint'&&as)geo[as]=point(k);else if(k.nodeName==='Array'&&as==='points')geo.points=[...k.children].filter(p=>p.nodeName==='mxPoint').map(point);else if(k.nodeName==='mxRectangle'&&as==='alternateBounds')geo.alt={w:numOf(k.getAttribute('width')),h:numOf(k.getAttribute('height'))}}}
    const attrs={};if(wrap)for(const a of el.attributes)attrs[a.name]=a.value;
    out.set(id,{id,el:c,attrs,wrap,value:(wrap?attrs.label??attrs.value:c.getAttribute('value'))??'',st:styleOf(c.getAttribute('style')),vertex:c.getAttribute('vertex')==='1',edge:c.getAttribute('edge')==='1',parent:c.getAttribute('parent'),source:c.getAttribute('source'),target:c.getAttribute('target'),hidden:c.getAttribute('visible')==='0',collapsed:c.getAttribute('collapsed')==='1',geo,kids:[]})}
  for(const c of out.values()){const p=out.get(c.parent);if(p&&p!==c)p.kids.push(c)}return out}

// ---------- text ----------
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',bull:'•',middot:'·',hellip:'…',deg:'°',copy:'©',reg:'®',trade:'™',euro:'€',pound:'£',times:'×',rarr:'→',larr:'←',harr:'↔',uarr:'↑',darr:'↓',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',ensp:' ',emsp:' ',plusmn:'±',micro:'µ'};
const entities=s=>s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]+\d?);/gi,(m,e)=>{if(e[0]!=='#')return ENT[e]??ENT[e.toLowerCase()]??m;const n=e[1]==='x'||e[1]==='X'?parseInt(e.slice(2),16):+e.slice(1);return n>31&&n<=0x10ffff?String.fromCodePoint(n):' '});
// A label is HTML in most drawings. It is turned into plain text here and never put into the page as markup.
function plainText(v,isHtml){let s=String(v??'').replace(/\r\n?/g,'\n');if(isHtml&&/[<&]/.test(s))s=entities(s.replace(/<!--[^]*?-->/g,'').replace(/<(script|style)\b[^]*?<\/\1\s*>/gi,'').replace(/<\/t[dh]\s*>\s*<t[dh]\b[^>]*>/gi,'  ').replace(/<li\b[^>]*>/gi,'\n• ').replace(/<br\b[^>]*>/gi,'\n').replace(/<\/?(p|div|h[1-6]|tr|ul|ol|table|hr|li|blockquote|pre)\b[^>]*>/gi,'\n').replace(/<\/?[a-z][^>]*>/gi,''));
  return s.replace(/\u200b/g,'').replace(/[ \t\u00a0]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{2,}/g,'\n').trim()}
// What the whole label is set in, when its HTML opens with it.
function lead(v){const m=/^\s*((?:<[^>]+>\s*)+)/.exec(String(v??''));if(!m)return{};const t=m[1],size=/font-size:\s*([\d.]+)(px|pt)?/i.exec(t),col=/(?:^|[\s;"'])color(?:=|:)\s*["']?([^;"'>]+)/i.exec(t);return{bold:/<(b|strong|h[1-6])\b/i.test(t),italic:/<(i|em)\b/i.test(t),size:size?+size[1]*(size[2]==='pt'?4/3:1):0,color:col?.[1]}}
const NAMED={white:'#ffffff',black:'#000000',red:'#ff0000',green:'#008000',blue:'#0000ff',yellow:'#ffff00',orange:'#ffa500',gray:'#808080',grey:'#808080',lightgray:'#d3d3d3',lightgrey:'#d3d3d3',darkgray:'#a9a9a9',darkgrey:'#a9a9a9',silver:'#c0c0c0',purple:'#800080',navy:'#000080',teal:'#008080',maroon:'#800000',olive:'#808000',lime:'#00ff00',aqua:'#00ffff',cyan:'#00ffff',magenta:'#ff00ff',fuchsia:'#ff00ff',pink:'#ffc0cb',brown:'#a52a2a',lightblue:'#add8e6',darkblue:'#00008b',lightgreen:'#90ee90',darkgreen:'#006400',darkred:'#8b0000',gold:'#ffd700'};
function color(v,def){if(v==null||v===''||v==='default'||v==='inherit')return def;let s=String(v).trim().toLowerCase();const ld=/^light-dark\(\s*((?:rgba?\([^)]*\)|[^,()]+))\s*,/.exec(s);if(ld)s=ld[1].trim();if(s==='none'||s==='transparent')return'none';if(/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s))return s.slice(0,7);if(/^#[0-9a-f]{3}$/.test(s))return'#'+[...s.slice(1)].map(x=>x+x).join('');
  const m=/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(s);if(m)return'#'+m.slice(1,4).map(x=>Math.min(255,+x).toString(16).padStart(2,'0')).join('');return NAMED[s]||def}

// ---------- shapes ----------
const BASIC={ellipse:'ellipse',doubleEllipse:'ellipse',endState:'ellipse',startState:'ellipse',orEllipse:'ellipse',sumEllipse:'ellipse',lineEllipse:'ellipse',rhombus:'diamond',triangle:'triangle',hexagon:'hexagon',parallelogram:'parallelogram',trapezoid:'parallelogram',cylinder:'cylinder',cylinder2:'cylinder',cylinder3:'cylinder',datastore:'cylinder',document:'document',tape:'document',note:'note',note2:'note',cloud:'cloudshape',singleArrow:'arrow',step:'chevron',
  'mxgraph.flowchart.decision':'diamond','mxgraph.flowchart.document':'document','mxgraph.flowchart.document2':'document','mxgraph.flowchart.terminator':'pill','mxgraph.flowchart.start_1':'ellipse','mxgraph.flowchart.start_2':'ellipse','mxgraph.flowchart.on-page_reference':'ellipse','mxgraph.flowchart.database':'cylinder','mxgraph.flowchart.data':'parallelogram','mxgraph.flowchart.preparation':'hexagon','mxgraph.basic.document':'document'};
// Names used by draw.io's network libraries that Port's own list (visio.js) does not cover.
const NAMES=[[/layer ?3|multilayer|l3|core switch/,'l3switch'],[/patch panel/,'patchpanel'],[/file ?server/,'fileserver'],[/(web|www) ?server/,'webserver'],[/mail ?server|email server/,'mailserver'],[/proxy/,'proxy'],[/virtual (server|machine|pc)|^vm$/,'vm'],[/database|\bsql\b/,'database'],[/nas( filer)?$/,'nas'],[/tape/,'backup'],[/satellite dish/,'dish'],[/satellite/,'satellite'],[/radio tower|cell ?tower/,'tower'],[/security camera|video camera|surveillance camera/,'camera'],[/biometric/,'biometric'],[/vpn/,'vpn'],[/ups (enterprise|small)/,'ups'],
  [/tablet/,'tablet'],[/mobile|smart ?phone|cell ?phone|^phone 2$/,'smartphone'],[/telephone|ip phone|^phone/,'ipphone'],[/thin client|terminal/,'thinclient'],[/users|user group|men women|people/,'users'],[/^user|user (male|female)|^man$|^woman$|umlactor|^actor$/,'user'],[/branch office/,'branch'],[/home office|telecommuter/,'home'],[/data ?cent(er|re)/,'datacenter'],[/building|headquarters/,'building'],[/^(pc|virtual pc|desktop pc|desktop)$/,'workstation'],[/^hub|wireless hub/,'hub'],[/generator/,'generator']];
const NOT_NETWORK=/bpmn|flowchart|mockup|electrical|\bbasic\b|arrows|\bpid|lean|sysml|infographic|\beip\b|signs|android|ios|gmdl|archimate|er\./i;
const tidyName=s=>decodeName(s).replace(/^.*[/]/,'').replace(/\.(png|svg|jpe?g|gif)$/i,'').replace(/_?\d+x\d+$/,'').split('.').pop().replace(/[_-]+/g,' ').trim().toLowerCase();
const decodeName=s=>{try{return decodeURIComponent(s)}catch{return String(s)}};
// The library names a shape goes by, most telling first: its icon (cisco19, AWS, networks2), then the shape, then the picture file.
function libNames(st){const out=[];for(const k of['prIcon','resIcon','grIcon','network2Icon','shape'])if(st[k]&&!/^stencil\(/.test(st[k]))out.push(st[k]);if(st.image&&!/^data:/i.test(st.image))out.push(st.image);for(const n of st._)if(/^mxgraph\./.test(n)||n==='umlActor'||n==='actor')out.push(n);return out}
function deviceFor(st){for(const raw of libNames(st)){if(NOT_NETWORK.test(raw)||BASIC[raw])continue;const last=tidyName(raw);if(!last)continue;for(const[re,t]of NAMES)if(re.test(last)&&Stencils.shapes[t])return t;const t=Visio.deviceType(last);if(t)return t}
  return null}
function basicFor(st){for(const n of[st.shape,...st._])if(n&&BASIC[n])return BASIC[n];if(st.rounded==='1')return numOf(st.arcSize,15)>=40&&st.absoluteArcSize!=='1'?'pill':'roundrect';return'rect'}
// draw.io leaves ";base64" out of the pictures it embeds, and may write SVG as plain text.
function picture(st){const s=st.image;const m=/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml)([^,]*),([^]*)$/i.exec(s||'');if(!m)return null;let body=m[3];const type=m[1].toLowerCase().replace('jpg','jpeg');
  if(!/^[A-Za-z0-9+/=\s]+$/.test(decodeName(body))){try{body=btoa(unescape(encodeURIComponent(decodeName(body))))}catch{return null}}else body=decodeName(body).replace(/\s+/g,'');return body.length>8?`data:image/${type};base64,${body}`:null}

// ---------- labels ----------
// The label as draw.io lays it out: in the shape's box or beside it, aligned, wrapped, turned with the shape.
function placeLabel(l,text,c,b,{size=12,turn=0}={}){const st=c.st,html=st.html==='1',top=html?lead(c.value):{},fs=numOf(st.fontStyle),sp=numOf(st.spacing,2),pad=k=>numOf(st[k]),al=st.align||'center',va=st.verticalAlign||'middle',side=st.labelPosition,vside=st.verticalLabelPosition,tall=st.horizontal==='0';
  const x=b.x+(side==='left'?-b.w:side==='right'?b.w:0),y=b.y+(vside==='top'?-b.h:vside==='bottom'?b.h:0),cx=x+b.w/2,cy=y+b.h/2,w=tall?b.h:b.w,h=tall?b.w:b.h;
  Object.assign(l,{text,size:Math.max(4,Math.min(96,top.size||numOf(st.fontSize,size)||size)),bold:!!(fs&1)||!!top.bold,italic:!!(fs&2)||!!top.italic,align:al==='left'?'start':al==='right'?'end':'middle',halo:false,rotation:0});
  const col=color(top.color,null)||color(st.fontColor,'#000000');l.color=col==='none'?'#000000':col;const bg=color(st.labelBackgroundColor,'none');if(bg!=='none'){l.background=true;l.bgColor=bg}
  if(st.whiteSpace==='wrap')l.wrapWidth=Math.max(8,(w-2*sp-pad('spacingLeft')-pad('spacingRight'))*1.06);// browser fonts differ a little from what draw.io measured
  const lh=C.labelMetrics(l,text).h,lx=al==='left'?-w/2+sp+pad('spacingLeft'):al==='right'?w/2-sp-pad('spacingRight'):(pad('spacingLeft')-pad('spacingRight'))/2,ly=(va==='top'?-h/2+sp+pad('spacingTop')+2:va==='bottom'?h/2-sp-pad('spacingBottom')-lh-2:-lh/2+(pad('spacingTop')-pad('spacingBottom'))/2)+.95*l.size;
  const a=(tall?-90:0)*Math.PI/180,qx=lx*Math.cos(a)-ly*Math.sin(a),qy=lx*Math.sin(a)+ly*Math.cos(a),dx=cx+qx-(b.x+b.w/2),dy=cy+qy-(b.y+b.h/2),t=turn*Math.PI/180;l.x=b.x+b.w/2+dx*Math.cos(t)-dy*Math.sin(t);l.y=b.y+b.h/2+dx*Math.sin(t)+dy*Math.cos(t);
  let r=(turn+(tall?-90:0))%360;if(r>180)r-=360;if(r<=-180)r+=360;l.rotation=r||0;return l}

// A rack, legend, table or title block that Port wrote whole: checked like any drawing from outside, at the place and size it has now.
function portItem(text,b){try{const n=JSON.parse(decodeName(text));if(!n||!C.KINDS.includes(n.kind)||n.kind==='edge')return null;delete n.group;delete n.target;delete n.url;n.id=C.uid();for(const l of n.labels||[])l.id=C.uid();for(const p of n.ports||[])p.id=C.uid();n.labels??=[];C.validate({version:3,pages:[{...C.page(),items:[n]}]});C.move(n,b.x-n.x,b.y-n.y);if(Math.abs(n.w-b.w)>1)n.w=b.w;if(Math.abs(n.h-b.h)>1)n.h=b.h;return n}catch{return null}}

// ---------- drawing → document ----------
const MARK={classic:'arrow',classicThin:'arrow',block:'arrow',blockThin:'arrow',async:'arrow',open:'openArrow',openThin:'openArrow',openAsync:'openArrow',oval:'dot',circle:'circle',circlePlus:'circle',diamond:'diamond',diamondThin:'diamond',dash:'bar',cross:'bar',ERone:'bar',ERmandOne:'bar',ERmany:'openArrow',ERoneToMany:'openArrow',ERzeroToOne:'circle',ERzeroToMany:'circle'};
const marker=(v,fill,def)=>{const m=v==null||v===''?def:MARK[v]||'none';return m==='dot'&&fill==='0'?'circle':m};
const SKIP=new Set(['id','label','value','link','tooltip','placeholders','tags','as']);
function toDoc(src,name,{own=src.own}={}){
  const doc=C.newDoc(name),stats={shapes:0,devices:0,restored:0,links:0,zones:0,text:0,images:0,urls:0,boxes:0,opened:0},pageMap=new Map(),urls=[],layerIds=new Map();doc.pages=[];
  const layerFor=c=>{const nm=plainText(c?.value,true)||'',vis=!c?.hidden,locked=c?.st.locked==='1',key=[nm,vis,locked].join('|');if(layerIds.has(key))return layerIds.get(key);const first=doc.layers[0];let l;if(!layerIds.size&&vis&&!locked){l=first;if(nm)l.name=nm}else{l={id:C.uid(),name:nm||(c?.lost?'Hidden in draw.io':'Background'),visible:vis,locked,print:true};doc.layers.push(l)}layerIds.set(key,l.id);return l.id};
  for(const p of src.pages){const page=C.page(p.name),cells=cellsOf(p.model),m=p.model,made=new Map(),edges=[],items=[];pageMap.set(p.id,page);doc.pages.push(page);page.stack='doc';const bg=color(m.getAttribute('background'),'#ffffff');page.bg=bg==='none'?'#ffffff':bg;
    const top=[...cells.values()].find(c=>c.parent==null),layers=(top?.kids||[]).filter(c=>!c.vertex&&!c.edge),hiddenIn={lost:true,value:'',hidden:true,st:{}};if(layers.length)layerFor(layers.find(l=>!l.hidden&&l.st.locked!=='1')||layers[0]);
    // where every cell sits on the page, with folded containers opened again
    const box=new Map(),boxOf=(c,depth=0)=>{if(!c||!c.vertex||depth>60)return{x:0,y:0,w:0,h:0};if(box.has(c))return box.get(c);const par=cells.get(c.parent),o=par?.vertex?boxOf(par,depth+1):{x:0,y:0,w:0,h:0},g=c.geo,open=c.collapsed&&c.kids.length&&g.alt?.w>0;const b=g.relative?{x:o.x+g.x*o.w+(g.offset?.[0]||0),y:o.y+g.y*o.h+(g.offset?.[1]||0),w:g.w,h:g.h}:{x:o.x+g.x,y:o.y+g.y,w:open?g.alt.w:g.w,h:open?g.alt.h:g.h};if(open)stats.opened++;box.set(c,b);return b};
    const visible=c=>{const f=color(c.st.fillColor,c.st._.includes('text')||c.st._.includes('group')?'none':'#ffffff'),s=color(c.st.strokeColor,c.st._.includes('text')||c.st._.includes('group')?'none':'#000000');return{f,s:s!=='none'&&c.st.shape==='partialRectangle'&&['top','left','bottom','right'].every(k=>c.st[k]==='0')?'none':s,get any(){return this.f!=='none'||this.s!=='none'}}};
    const dataOf=(c,n,fields)=>{const d={};for(const[k,v]of Object.entries(c.attrs)){if(SKIP.has(k)||v==='')continue;const f=Visio.fieldFor(k.replace(/_+$/,''),fields);if(f&&d[f.key]==null)d[f.key]=f.number&&!isNaN(+v)?+v:v}if(c.attrs.tooltip&&d.notes==null)d.notes=plainText(c.attrs.tooltip,true);n.data={...(n.data||{}),...d};if(c.attrs.link)urls.push({n,link:c.attrs.link})};
    const textOf=c=>plainText(c.attrs.placeholders==='1'?String(c.value).replace(/%([\w.-]+)%/g,(m0,k)=>c.attrs[k]??m0):c.value,c.st.html==='1'||/^\s*<\w+[^>]*>/.test(c.value));
    const label=(n,c,b,text,opt)=>{if(!n.labels?.[0])n.labels=[C.label('',0,0)];if(!text){n.labels=n.kind==='zone'?[Object.assign(n.labels[0],{text:''})]:[];return}placeLabel(n.labels[0],text,c,b,opt)};
    const walk=(c,layer,group)=>{const st=c.st,b=boxOf(c),hid=c.hidden&&(c.vertex||c.edge)?layerFor(hiddenIn):layer;
      if(c.edge){edges.push({c,layer:hid,group});items.push(c);for(const k of c.kids)if(k.vertex&&!k.st._.includes('edgeLabel')&&!k.geo.relative)walk(k,hid,group);return}
      if(!c.vertex||st.shape==='tableRow'){for(const k of c.kids)walk(k,layer,group);return}
      const v=visible(c),text=textOf(c),kids=c.kids.filter(k=>k.vertex),names=st._,put=n=>{n.layer=hid;if(group)n.group=group;const o=numOf(st.opacity,100);if(o<100)n.opacity=Math.max(.05,o/100);made.set(c.id,n);items.push(n);return n},turn=((numOf(st.rotation)%360)+360)%360,sw=Math.max(.25,numOf(st.strokeWidth,1)),dash=st.dashed==='1'?(/^[\d. ]+$/.test(st.dashPattern||'')?st.dashPattern:'6 4'):'';
      const swim=names.includes('swimlane')||st.shape==='swimlane'||st.shape==='table',pic=picture(st),dev=!swim&&!pic&&deviceFor(st),holds=kids.length>0||st.container==='1';
      if(own&&st.portType&&b.w>0&&b.h>0&&(Stencils.shapes[st.portType]||Shapes.basic[st.portType])){const n=Shapes.make(st.portType,0,0,text);n.w=b.w;n.h=b.h;C.move(n,b.x-n.x,b.y-n.y);if(Shapes.basic[st.portType]){n.fill=v.f;n.stroke=v.s;n.strokeWidth=sw;n.dash=dash}Object.assign(n,Visio.propsFrom(decodeName(st.portProps||''),'node'));if(turn)n.rotation=turn;label(n,c,b,text);put(n);dataOf(c,n);stats.restored++;return}
      const it=own&&st.portItem&&b.w>0&&b.h>0&&portItem(st.portItem,b);if(it){if(it.kind==='node'&&turn)it.rotation=turn;put(it);dataOf(c,it);stats.restored++;return}
      // a group, or a container without a box of its own: its members stay together
      if(!(b.w>0&&b.h>0)||(holds&&!text&&!pic&&!dev&&!v.any)||(names.includes('group')&&!text&&!v.any)){const g=group||(kids.length>1?C.uid():null);for(const k of c.kids)walk(k,hid,g);return}
      if(swim||(holds&&!pic&&!dev)||(own&&st.portZone)){const head=swim?Math.max(0,numOf(st.startSize,23)):0,body=color(st.swimlaneFillColor,'none'),n=C.zone(text,b.x,b.y,b.w,b.h,swim?body:v.f,v.s);n.style='plain';n.rx=st.rounded==='1'?8:0;n.strokeWidth=sw;n.dash=dash;if(own&&st.portZone)Object.assign(n,Visio.propsFrom(decodeName(st.portProps||''),'zone'));
        else if(swim&&text&&st.horizontal!=='0'){n.style='header';const f=v.f;if(f!=='none')n.headerFill=f}
        if(own&&st.portZone)label(n,c,b,text);else if(swim){const tall=st.horizontal==='0';label(n,{...c,st:{...st,verticalAlign:'middle'}},tall?{...b,w:Math.max(head,16)}:{...b,h:n.style==='header'?Math.min(36,b.h/3):Math.max(head,16)},text)}else label(n,c,b,text);
        put(n);dataOf(c,n,C.ZONE_FIELDS);stats.zones++;for(const k of c.kids)walk(k,hid,group);return}
      if(names.includes('line')||st.shape==='line'){const up=/^(north|south)$/.test(st.direction||''),e=C.edge(up?[[b.x+b.w/2,b.y],[b.x+b.w/2,b.y+b.h]]:[[b.x,b.y+b.h/2],[b.x+b.w,b.y+b.h/2]]);e.routing='free';e.stroke=v.s==='none'?'#000000':v.s;e.strokeWidth=sw;e.dash=dash;e.jumps=false;put(e);stats.links++;return}
      if(!v.any&&!pic&&!dev||names.includes('text')){if(!text)return;const n=C.text(text,b.x,b.y,b.w,b.h);if(v.f!=='none')n.fill=v.f;if(v.s!=='none')n.stroke=v.s;label(n,c,b,text,{turn});put(n);dataOf(c,n);stats.text++;return}
      let n;
      if(pic){n=C.node('image',b.x,b.y,text,b.w,b.h);n.image=pic;n.ports=C.defaultPorts();stats.images++}
      else if(dev){n=Shapes.make(dev,0,0,text);n.w=Math.max(12,b.w);n.h=Math.max(12,b.h);C.move(n,b.x+b.w/2-n.w/2-n.x,b.y+b.h/2-n.h/2-n.y);stats.devices++}
      else{const kind=basicFor(st),lib=libNames(st).find(x=>!BASIC[x]&&/^mxgraph\.|\//.test(x)),dir=kind==='triangle'?{north:0,east:90,south:180,west:270}[st.direction||'east']??90:0;n=C.node(kind,b.x,b.y,text,b.w,b.h);n.display='shape';if(dir%180){n.w=b.h;n.h=b.w;n.x=b.x+(b.w-n.w)/2;n.y=b.y+(b.h-n.h)/2}n._dir=dir;
        n.fill=v.f;n.stroke=v.s;n.strokeWidth=sw;n.dash=dash;if(lib){n.data.drawioShape=tidyName(lib);stats.boxes++}else stats.shapes++}
      const r=(turn+(n._dir||0))%360;delete n._dir;if(r)n.rotation=r>180?r-360:r;if(st.flipH==='1')n.flipX=true;if(st.flipV==='1')n.flipY=true;
      // under a device the name starts right below it, as draw.io shows it
      label(n,dev&&!st.verticalLabelPosition&&!st.labelPosition&&st.verticalAlign!=='middle'?{...c,st:{...st,verticalLabelPosition:'bottom',verticalAlign:'top'}}:c,b,text,{turn});put(n);dataOf(c,n);
      for(const k of c.kids)walk(k,hid,group)};
    for(const l of top?.kids||[])walk(l,layerFor(l.vertex||l.edge?null:l),null);
    // a plain box drawn behind other shapes, with no connector of its own, is an area: it becomes a zone, so what is in it moves with it
    const wired=new Set(edges.flatMap(({c})=>[c.source,c.target]).map(id=>made.get(id)?.id));items.forEach((n,i)=>{if(n.kind!=='node'||!/^(rect|roundrect)$/.test(n.type)||n.rotation||n.group||wired.has(n.id)||n.data.drawioShape)return;let k=0;for(let j=i+1;j<items.length&&k<2;j++){const m=items[j];if(m.kind&&m.kind!=='edge'&&m.w*m.h<n.w*n.h*.7&&m.x>=n.x-1&&m.y>=n.y-1&&m.x+m.w<=n.x+n.w+1&&m.y+m.h<=n.y+n.h+1&&m.kind!=='text')k++}if(k<2)return;
      n.kind='zone';n.style='plain';n.rx=n.type==='rect'?0:8;delete n.type;delete n.ports;delete n.display;if(!n.labels.length)n.labels=[C.label('',n.x+16,n.y+26,14)];stats.zones++;stats.shapes--});
    // connectors, now that every shape is there
    const ends=(e,c)=>{const a=cells.get(c.source),z=cells.get(c.target);return[a,z].map(x=>x?.vertex?{c:x,n:made.get(x.id)?.kind==='edge'?null:made.get(x.id),b:boxOf(x)}:null)};
    for(const{c,layer,group}of edges){const st=c.st,par=cells.get(c.parent),o=par?.vertex?boxOf(par):{x:0,y:0},off=q=>[q[0]+o.x,q[1]+o.y],[a,z]=ends(null,c),way=c.geo.points.map(off),mid=e=>[e.b.x+e.b.w/2,e.b.y+e.b.h/2],ortho=/^(orthogonal|elbow|entityRelation|isometric|segment|sideToSide|topToBottom|loop)/.test(st.edgeStyle||'')||st._.some(x=>/^elbow|EdgeStyle$/.test(x)),fixed=[st.exitX,st.entryX].map(x=>x!=null&&x!=='');
      const at=(e,k)=>{const x=numOf(st[k+'X'],.5),y=numOf(st[k+'Y'],.5);return[e.b.x+x*e.b.w+numOf(st[k+'Dx']),e.b.y+y*e.b.h+numOf(st[k+'Dy'])]};
      let s=a?(fixed[0]?at(a,'exit'):null):c.geo.sourcePoint&&off(c.geo.sourcePoint),t=z?(fixed[1]?at(z,'entry'):null):c.geo.targetPoint&&off(c.geo.targetPoint);
      if((!a&&!s)||(!z&&!t))continue;// not drawn in draw.io either
      // a floating end leaves its shape towards the next point: straight up, down or across where that point is level with the shape
      const side=(e,to,free)=>{const b=e.b,m=mid(e);if(free){const inX=to[0]>=b.x&&to[0]<=b.x+b.w,inY=to[1]>=b.y&&to[1]<=b.y+b.h;if(inX&&!inY)return[to[0],to[1]<b.y?b.y:b.y+b.h];if(inY&&!inX)return[to[0]<b.x?b.x:b.x+b.w,to[1]];if(!inX&&!inY)return Math.abs(to[0]-m[0])>Math.abs(to[1]-m[1])?[to[0]<m[0]?b.x:b.x+b.w,m[1]]:[m[0],to[1]<m[1]?b.y:b.y+b.h]}
        const dx=to[0]-m[0],dy=to[1]-m[1],k=Math.min(b.w/2/Math.abs(dx||1e-9),b.h/2/Math.abs(dy||1e-9),1);return[m[0]+dx*k,m[1]+dy*k]};
      const loose=[!!a&&!s,!!z&&!t];s??=side(a,way[0]||t||mid(z),ortho&&way.length>0);t??=side(z,way.at(-1)||s,ortho&&way.length>0);
      let pts=[s,...way,t];if(ortho&&way.length&&st.curved!=='1'){const out=[pts[0]];for(let i=1;i<pts.length;i++){const p0=out.at(-1),q=pts[i],pv=out.at(-2);if(Math.abs(p0[0]-q[0])>1&&Math.abs(p0[1]-q[1])>1){const b=a?.b,flat=pv?Math.abs(pv[1]-p0[1])>1:!b||Math.min(Math.abs(p0[0]-b.x),Math.abs(p0[0]-b.x-b.w))<=Math.min(Math.abs(p0[1]-b.y),Math.abs(p0[1]-b.y-b.h));out.push(flat?[q[0],p0[1]]:[p0[0],q[1]])}out.push(q)}pts=out}
      pts=pts.filter((q,i)=>!i||Math.hypot(q[0]-pts[i-1][0],q[1]-pts[i-1][1])>.5);if(pts.length<2)pts=[s,[t[0]+(a&&z?0:.5),t[1]]];
      const e=C.edge(pts.map(q=>[+q[0].toFixed(2),+q[1].toFixed(2)]));e.layer=layer;if(group)e.group=group;const stroke=color(st.strokeColor,'#000000');e.stroke=stroke==='none'?'#94a3b8':stroke;if(stroke==='none')e.opacity=0;e.strokeWidth=Math.max(.25,numOf(st.strokeWidth,1));const op=numOf(st.opacity,100);if(op<100&&stroke!=='none')e.opacity=Math.max(.05,op/100);
      e.dash=st.dashed==='1'?(/^[\d. ]+$/.test(st.dashPattern||'')?st.dashPattern:'6 4'):'';e.startMarker=marker(st.startArrow,st.startFill,'none');e.endMarker=marker(st.endArrow,st.endFill,st.shape==='link'?'none':'arrow');e.jumps=/^(arc|gap|sharp|line)$/.test(st.jumpStyle||'');if(st.shape==='link')e.double=true;if(st.curved==='1')e.curve='smooth';
      const own2=own&&st.portLink?Visio.propsFrom(decodeName(st.portProps||''),'edge'):null;e.routing=ortho&&!way.length&&st.curved!=='1'?'auto':ortho&&st.curved!=='1'?'hv':!way.length&&st.curved!=='1'?'straight':'free';
      [a,z].forEach((x,i)=>{if(!x?.n)return;const key=i?'to':'from';if(way.length||fixed[i]){const r0=x.n.rotation;if(r0){const c0=C.center(x.n),j=i?e.points.length-1:0,q=C.rotateVec([e.points[j][0]-c0[0],e.points[j][1]-c0[1]],-r0);e.points[j]=[c0[0]+q[0],c0[1]+q[1]]}JoinLines.glueEnd(e,i,x.n);if(loose[i]&&!way.length)e[key].port=null}else e[key]={node:x.n.id,port:null}});
      if(own2){const{fromPort,toPort,...rest}=own2;Object.assign(e,rest);[[a,fromPort,'from'],[z,toPort,'to']].forEach(([x,ix,key])=>{const p=ix!=null&&x?.n?.ports?.[ix];if(p)e[key]={node:x.n.id,port:p.id};else if(x?.n&&ix==null)e[key]={node:x.n.id,port:null}});stats.restored++}
      const say=(cell,text,geo)=>{if(!text)return;const l=C.label(text,0,0,11),t0=Math.max(0,Math.min(1,(geo.relative===false?0:geo.x||0)/2+.5));placeLabel(l,text,cell,{x:0,y:0,w:0,h:0},{size:11});delete l.wrapWidth;l.align='middle';l.anchor={t:t0,dx:geo.offset?.[0]||0,dy:(geo.offset?.[1]||0)+(Math.abs(geo.y||0)>1?-geo.y:0)-C.labelMetrics(l,text).h/2+.95*l.size};l.x=e.points[0][0];l.y=e.points[0][1];l.background=true;l.bgColor??=page.bg;e.labels.push(l)};
      say(c,textOf(c),c.geo);for(const k of c.kids)if(k.vertex&&(k.geo.relative||k.st._.includes('edgeLabel')))say(k,textOf(k),k.geo);
      dataOf(c,e,C.LINK_FIELDS);made.set(c.id,e);stats.links++}
    page.items=items.map(x=>x.edge&&x.kids?made.get(x.id):x).filter(Boolean);paper(page,m)}
  for(const{n,link}of urls){const to=/^data:page\/id,(.+)$/.exec(link),pg=to&&pageMap.get(decodeName(to[1]).split(',')[0]);if(pg){n.url='#page:'+pg.id;stats.urls++}else if(/^[a-z][\w+.-]*:/i.test(link)&&C.safeUrl(link)){n.url=link;stats.urls++}else if(!/^data:/i.test(link)&&n.data.link==null)n.data.link=link}
  doc.meta.description=own?'':`Imported from ${name}`;C.clean(doc);C.validate(doc);return{doc,stats}}
// draw.io drawings run over several sheets and off to the left; here the content goes onto one page of the size it needs.
function paper(page,m){const W=numOf(m.getAttribute('pageWidth'),827),H=numOf(m.getAttribute('pageHeight'),1169),near=(a,b)=>Math.abs(a-b)<=3,sizes=Object.entries(C.PAPERS),land=W>H,PX=C.PX,ownFit=sizes.find(([,s])=>near(Math.min(W,H),Math.round(s[0]*PX))&&near(Math.max(W,H),Math.round(s[1]*PX))),fit=sizes.find(([,s])=>near(Math.min(W,H),s[0]/.254)&&near(Math.max(W,H),s[1]/.254));
  const b=page.items.length?C.bounds(page.items,true):{x:0,y:0,w:0,h:0},set=(p,o)=>{page.paper=p;page.orientation=o},[pw,ph]=[W,H],inside=b.x>=0&&b.y>=0&&b.x+b.w<=pw&&b.y+b.h<=ph;
  if(ownFit||fit)set((ownFit||fit)[0],land?'landscape':'portrait');else{set('Custom',land?'landscape':'portrait');page.customW=Math.max(50,Math.min(5000,Math.round(W/PX)));page.customH=Math.max(50,Math.min(5000,Math.round(H/PX)))}
  const size=C.pageSize(page),pad=40;if(!page.items.length||inside&&b.x+b.w<=size.w&&b.y+b.h<=size.h)return;
  // moved by whole grid steps, so shapes stay on the grid
  const g=10,dx=Math.ceil((pad-b.x)/g)*g,dy=Math.ceil((pad-b.y)/g)*g,need=[b.w+2*pad+g,b.h+2*pad+g];if(!inside)for(const n of page.items)C.move(n,dx,dy);else need[0]=b.x+b.w+pad,need[1]=b.y+b.h+pad;
  const o=need[0]>need[1]?'landscape':'portrait',std=['A4','A3','A2','A1','A0'].find(k=>{const s=C.PAPERS[k].map(x=>x*PX),[w,h]=o==='landscape'?[s[1],s[0]]:s;return need[0]<=w&&need[1]<=h});
  if(std)set(std,o);else{set('Custom',o);page.customW=Math.min(5000,Math.ceil(need[0]/PX));page.customH=Math.min(5000,Math.ceil(need[1]/PX))}}

async function openDrawing(file,text){let src;try{src=await load(text??await file.text())}catch(err){return notify(err.message,6000)}
  const name=file.name.replace(/\.(drawio|xml)$/i,'').replace(/\.drawio$/i,''),n=src.pages.length;let res;try{res=toDoc(src,name)}catch(err){console.error(err);return notify('Could not import: '+err.message,6000)}const{doc,stats}=res,things=stats.shapes+stats.devices+stats.restored+stats.boxes;
  const done=()=>{const bits=[`${things+stats.images} shapes`,`${stats.links} connectors`];if(stats.zones)bits.push(`${stats.zones} containers → zones`);if(stats.text)bits.push(`${stats.text} text blocks`);if(stats.devices)bits.push(`${stats.devices} as Port devices`);if(stats.opened)bits.push(`${stats.opened} folded container${stats.opened>1?'s':''} opened`);
    notify(`Imported ${file.name}: ${bits.join(' · ')}.${stats.boxes?` ${stats.boxes} shape${stats.boxes>1?'s come':' comes'} from draw.io libraries that are not in the file and show${stats.boxes>1?'':'s'} as labelled boxes.`:''}`,8000)};
  const open=async()=>{if(S.dirty&&!await askYes('Unsaved changes stay recoverable with Undo.',{title:'Open “'+file.name+'”?',ok:'Open'}))return;loadDocument(doc,{name:file.name});done()};
  if(!S.doc.pages.some(p=>p.items.length))return open();
  const d=openDialog('draw.io drawing',`<p><b>${html(file.name)}</b> — ${n} page${n===1?'':'s'} · ${things+stats.images} shapes · ${stats.links} connectors${stats.zones?` · ${stats.zones} containers`:''}${stats.text?` · ${stats.text} text blocks`:''}</p>
    <p class="muted">Containers become zones, data on shapes becomes fields, and layers, groups and links carry over. Network shapes become Port devices. Everything is editable.</p>${stats.boxes?`<p class="muted">${stats.boxes} shape${stats.boxes>1?'s come':' comes'} from draw.io libraries that are not in the file: they show as labelled boxes, and Change shape gives them a new look.</p>`:''}
    <footer><button data-close>Cancel</button><span class="spacer"></span><button data-dio="add">Add its pages to this drawing</button><button class="primary" data-dio="open">Open as a new drawing</button></footer>`);
  d.onclick=async e=>{if(e.target.closest('[data-close]'))return closeDialog();const b=e.target.closest('[data-dio]');if(!b)return;closeDialog();if(b.dataset.dio==='open')return open();const r=mutate(()=>Merge.insertPages(S.doc,doc,{after:S.pageIndex,avoidClash:false}));if(r)gotoPage(S.doc.pages.indexOf(r.pages[0]));done()}}
return{isDrawing,load,toDoc,openDrawing,_:{plainText,color,deviceFor,styleOf,picture,lead}};
})();
if(typeof module!=='undefined')module.exports=Drawio;
