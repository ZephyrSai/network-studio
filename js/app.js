// Editor state, history, pointer/keyboard interaction and the action registry.
const $=id=>document.getElementById(id);
const DEFAULT_PREFS={grid:true,snap:true,guides:true,rulers:true,showPorts:false,minimap:true,autoConnect:true,wheelZoom:false,gridStep:10,theme:'auto',paletteDisplay:'symbol',newDisplay:'symbol',leftOpen:true,rightOpen:true,jumpStyle:'arc',deleteConnectors:true,liveCheck:true,showComments:true};
const S={doc:null,pageIndex:0,selected:new Set(),activeLabel:null,segment:null,bend:null,mode:'select',view:{x:-40,y:-40,zoom:.8},drag:null,trace:null,hover:null,hoverId:null,snapPort:null,dropTarget:null,history:[],future:[],clipboard:[],space:false,dirty:false,guideLines:[],spacing:null,library:[],copiedStyle:null,highlights:new Set(),analysis:null,filterFn:null,filter:null,cursor:null,fileHandle:null,activeLayer:null,linkType:'eth',routeStyle:'auto',painter:false,lastClick:null,prefs:{...DEFAULT_PREFS}};
const pg=()=>S.doc.pages[S.pageIndex],items=()=>pg().items,find=id=>items().find(n=>n.id===id),picked=()=>items().filter(n=>S.selected.has(n.id));
const isLocked=n=>!!n.locked||!!layerOf(n)?.locked,editable=()=>picked().filter(n=>!isLocked(n));
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C=Core;

// ---------- history ----------
let autosaveTimer=null;
// The shapes a drawing embeds are the bulk of it, and never change with an edit: each undo step would otherwise hold its own megabytes.
// Each step also says which drawing it is, and the file that drawing is saved to: undoing past the opening of another one must not save the first over the second.
const fileOf=new Map();
function snapshot(){const{stencils,...doc}=S.doc;fileOf.set(S.docId,S.fileHandle||null);return JSON.stringify({doc,pageIndex:S.pageIndex,docId:S.docId})}
const HISTORY_MAX=96e6;
function remember(){S.history.push(snapshot());let total=0;for(const h of S.history)total+=h.length;while(S.history.length>1&&(S.history.length>150||total>HISTORY_MAX)){total-=S.history.shift().length;if(S.reviewFloor>0)S.reviewFloor--}S.future=[]}
function changed(){const r=Constraints.sync(pg(),S.doc);if(r?.shift){S.view.x+=r.shift[0];S.view.y+=r.shift[1]}if(r?.resized&&!S.quietResize)notify(`Page resized to ${pg().paper==='Custom'?pg().customW+' × '+pg().customH+' mm':pg().paper+' '+pg().orientation} to fit the drawing (Page ▸ Auto-size).`,2600);S.dirty=true;S.doc.meta.modified=new Date().toISOString();setSaveState('Unsaved changes');scheduleCheck();Quick.revInfo();clearTimeout(autosaveTimer);autosaveTimer=setTimeout(autosaveIdle,900)}
// Review mode locks the layout: an edit stops here (the global handler swallows the error); review data changes pass.
class ReviewLock extends Error{constructor(){super('Review mode: the layout is locked');this.name='ReviewLock'}}
function mutate(fn){if(S.reviewMode&&!S.reviewEdit){ReviewUI.blocked();throw new ReviewLock()}remember();const r=fn();changed();render();return r}
let checkTimer=null;
// Design-rule check runs quietly after edits; the status bar shows the count and opens the full list.
// Findings accepted as intentional or marked resolved do not count.
// On a large drawing it waits longer, in proportion to what it takes, and never runs during a gesture.
let checkCost=0;
function scheduleCheck(){clearTimeout(checkTimer);if(!S.prefs.liveCheck){const b=$('issueCount');if(b)b.hidden=true;if(!S.side)return}checkTimer=setTimeout(()=>{if(S.drag)return scheduleCheck();try{const t0=performance.now(),issues=Analysis.check(S.doc);checkCost=performance.now()-t0;const open=issues.filter(i=>i.status==='open'),e=open.filter(i=>i.severity==='error').length,w=open.filter(i=>i.severity==='warning').length,b=$('issueCount');ReviewUI.update(issues);if(!b||!S.prefs.liveCheck)return;b.hidden=false;b.className='issueBtn '+(e?'err':w?'warn':'ok');b.textContent=e||w?`${e?e+' error'+(e>1?'s':''):''}${e&&w?' · ':''}${w?w+' warning'+(w>1?'s':''):''}`:'✓ No issues';b.title='Design-rule check — click for details'}catch(err){console.warn('live check',err)}},Math.max(900,Math.min(6000,checkCost*8)))}
function clearTransient(){S.selected.clear();S.activeLabel=null;S.segment=null;S.bend=null;S.trace=null;S.drag=null;S.snapPort=null;S.highlights.clear();S.findMark=null}
function restore(s){const r=JSON.parse(s),st=S.doc?.stencils;if(st&&!r.doc.stencils)r.doc.stencils=st;const id=Workspace.idNow(r.docId);if(id&&id!==S.docId){S.docId=id;S.fileHandle=fileOf.get(r.docId)||fileOf.get(id)||null}S.doc=r.doc;S.pageIndex=Math.min(r.pageIndex,S.doc.pages.length-1);const keep=new Set([...S.selected].filter(id=>items().some(n=>n.id===id)));clearTransient();S.selected=keep;Conn.reset();changed();render()}
// in review mode only what was done during the review can be undone
function undo(){if(!S.history.length||S.reviewMode&&S.history.length<=S.reviewFloor)return notify(S.reviewMode?'Nothing to undo in this review.':'Nothing to undo.');S.future.push(snapshot());restore(S.history.pop())}
function redo(){if(!S.future.length||S.reviewMode&&S.future.length<=S.reviewFutureFloor)return;S.history.push(snapshot());restore(S.future.pop())}
function setSaveState(t){const e=$('saveState');if(e)e.textContent=t}
// Saving a large drawing takes a moment: never in the middle of a gesture.
function autosaveIdle(){if(S.drag){autosaveTimer=setTimeout(autosaveIdle,600);return}if(typeof requestIdleCallback==='function')requestIdleCallback(autosave,{timeout:1800});else autosave()}
// The quick copy is the fallback for when the browser's database isn't there. Writing a large one to localStorage blocks the page, so it stops, but only once the database has confirmed it holds this drawing.
const RECOVERY_MAX=1.2e6;let recoveryBig=null;
function autosave(){try{Packs.embedUsed(S.doc);if(recoveryBig===S.docId&&Workspace.saved(S.docId))throw 0;const json=JSON.stringify(S.doc);if(json.length>RECOVERY_MAX&&Workspace.saved(S.docId)){recoveryBig=S.docId;try{localStorage.removeItem('port-v3-recovery')}catch{}throw 0}recoveryBig=null;localStorage.setItem('port-v3-recovery',json);localStorage.setItem('port-v3-recovery-id',S.docId||'');setSaveState(S.fileHandle?'Unsaved · recovery copy kept':'Recovery copy saved in this browser')}catch{setSaveState('Quick recovery copy too large — kept in browser storage only')}Workspace.saveCurrent()}
function savePrefs(){try{localStorage.setItem('port-v3-prefs',JSON.stringify(S.prefs))}catch{}}

let toastTimer=null;
function notify(text,ms=3800){const t=$('toast');t.textContent=text;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,ms)}

// ---------- modes ----------
const IS_MAC=/Mac|iPhone|iPad/.test(navigator.platform||navigator.userAgent),MODK=IS_MAC?'⌘':'Ctrl',ALTK=IS_MAC?'⌥':'Alt';
const HINTS={select:`Click to select · Shift/${MODK}-click adds · drag on empty space for a window (fully inside; ${ALTK} = touching) · ${ALTK}-click picks what is underneath · Tab steps · ${MODK}/${ALTK}-drag duplicates`,lasso:`Draw round what to select (fully inside; ${ALTK} = touching) · Shift adds · Esc returns to the pointer`,connect:'Drag from a device to another to connect · or click a point, then click bends, Enter to finish (manual styles) · Alt = free point',zone:'Drag a rectangle to create a network zone (container). Members move with the zone.',text:'Click to add text, or drag to set the text box width.',port:'Click a device edge to add a connection point · drag existing points to move them.',pan:'Drag to pan · wheel / pinch to zoom.',comment:'Click a device, a link or a spot to pin a comment · drag round an area · Esc returns to the pointer'};
function setMode(m){if(S.reviewMode&&!['select','pan','comment','lasso'].includes(m)){ReviewUI.blocked();m='select'}S.mode=m;S.trace=null;S.hover=null;S.snapPort=null;S.dropTarget=null;S.painter=false;document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===m));$('canvas').style.cursor=m==='pan'?'grab':m==='select'?'default':'crosshair';$('hint').textContent=HINTS[m]||'';render('overlay');render('panel')}

// ---------- coordinates & snapping ----------
function point(e){const r=$('canvas').getBoundingClientRect();return[S.view.x+(e.clientX-r.left)/S.view.zoom,S.view.y+(e.clientY-r.top)/S.view.zoom]}
function grid(v,e){return S.prefs.snap&&!(e&&(e.ctrlKey||e.metaKey))?Math.round(v/gridStep())*gridStep():v}
function routeTo(a,b){if(!a)return[b];const st=S.routeStyle;if(!['hv','vh'].includes(st)||Math.abs(a[0]-b[0])<.01||Math.abs(a[1]-b[1])<.01)return[b];return[st==='hv'?[b[0],a[1]]:[a[0],b[1]],b]}
const genericPort=name=>!name||/^(top|right|bottom|left|edge \d+|port \d+)$/i.test(name);
function endpointName(r){const n=find(r?.node);if(!n)return'Missing device';const p=r.port&&n.ports?.find(q=>q.id===r.port);return(resolveLabel(n,n.labels?.[0]||{text:''},makeCtx(pg()))||Shapes.nameOf(n.type))+(r.port?' / '+(p?.name||'Missing port'):' (auto)')}
function hoverPortLabel(t){return t.candidate?'Click to connect here':t.glue?'Connect to '+(resolveLabel(find(t.ref.node),find(t.ref.node)?.labels?.[0]||{text:''})||'device'):'Snap · '+endpointName(t.ref)}
function edgeCandidate(n,p){const[u,v]=C.localPoint(n,p);let x=Math.max(0,Math.min(1,u)),y=Math.max(0,Math.min(1,v));const d=[Math.abs(u),Math.abs(1-u),Math.abs(v),Math.abs(1-v)],side=d.indexOf(Math.min(...d));if(side===0)x=0;if(side===1)x=1;if(side===2)y=0;if(side===3)y=1;x=Math.round(x*40)/40;y=Math.round(y*40)/40;const q=C.portPoint(n,{x,y});return{p:q,ref:null,candidate:{node:n.id,x,y},distance:Math.hypot(q[0]-p[0],q[1]-p[1])}}
function nodesAt(p,pad=0){return[...items()].reverse().filter(n=>n.kind==='node'&&n.type!=='rack'&&itemVisible(n,{doc:S.doc})&&!isLocked(n)).filter(n=>{const b=C.box(n);return p[0]>=b.x-pad&&p[0]<=b.x+b.w+pad&&p[1]>=b.y-pad&&p[1]<=b.y+b.h+pad})}
function snapTarget(p,e,{exclude=null,glue=true}={}){
  S.snapPort=null;S.dropTarget=null;if(e?.altKey)return{p,ref:null};const z=S.view.zoom;
  const t=e?.target?.closest?.('[data-role="port"]');if(t&&t.dataset.id!==exclude){const n=find(t.dataset.id),port=n?.ports.find(q=>q.id===t.dataset.port);if(port){S.snapPort={p:C.portPoint(n,port),ref:{node:n.id,port:port.id}};return S.snapPort}}
  let best=14/z,res=null;for(const n of items())if(n.kind==='node'&&n.id!==exclude&&!isLocked(n)&&itemVisible(n,{doc:S.doc}))for(const port of n.ports||[]){const q=C.portPoint(n,port),d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(d<best){best=d;res={p:q,ref:{node:n.id,port:port.id}}}}
  if(res){S.snapPort=res;return res}
  for(const n of nodesAt(p,12/z)){if(n.id===exclude)continue;const c=edgeCandidate(n,p);if(c.distance<=11/z&&!(glue&&insideBox(n,p,12/z))){S.snapPort=c;return c}if(glue&&insideBox(n,p,0)){S.dropTarget=n.id;return{p:C.center(n),ref:{node:n.id,port:null},glue:true}}if(c.distance<=11/z){S.snapPort=c;return c}}
  return{p:[grid(p[0],e),grid(p[1],e)],ref:null}}
function insideBox(n,p,inset){const b=C.box(n);return p[0]>b.x+inset&&p[0]<b.x+b.w-inset&&p[1]>b.y+inset&&p[1]<b.y+b.h-inset}
function commitPort(t){if(!t?.candidate)return t;const c=t.candidate,n=find(c.node);if(!n)return t;let ex=n.ports.find(q=>Math.hypot(q.x-c.x,q.y-c.y)<.002);if(!ex){ex={id:C.uid(),name:'Edge '+(n.ports.length+1),x:c.x,y:c.y};n.ports.push(ex)}return{p:C.portPoint(n,ex),ref:{node:n.id,port:ex.id}}}

// ---------- selection ----------
function selection(id,add=false,individual=false){const n=find(id);if(!n)return;const ids=n.group&&!individual?items().filter(x=>x.group===n.group).map(x=>x.id):[id];if(!add)S.selected.clear();const remove=add&&ids.every(i=>S.selected.has(i));ids.forEach(i=>remove?S.selected.delete(i):S.selected.add(i));S.activeLabel=null;S.segment=null;S.bend=null}
function select(ids){S.selected=new Set(ids);S.activeLabel=null;S.segment=null;S.bend=null;render('overlay');render('panel')}
function ensureEditable(){if(!S.selected.size){notify('Select an element first.');return false}if(picked().some(isLocked)){notify('Unlock the selection (or its layer) before editing.');return false}return true}
// Everything that moves with the selection: container members, internal links.
function moveSet(ids){
  const all=items(),set=new Set(ids);let grew=true;
  while(grew){grew=false;for(const z of all.filter(n=>set.has(n.id)&&(n.kind==='zone'&&n.contain!==false||n.type==='rack'))){const zb=C.box(z);for(const n of all)if(!set.has(n.id)&&!isLocked(n)&&n.kind!=='edge'&&C.inside(C.box(n),zb,1)&&!(n.kind==='zone'&&n.w*n.h>=z.w*z.h)){set.add(n.id);grew=true}}}
  for(const n of all)if(set.has(n.id)&&Racks.isItem(n)){const r=Racks.rackOf(n,all);if(r&&(isLocked(r)||Racks.isLocked(n,r)&&!set.has(r.id)))set.delete(n.id)}
  const nodes=new Set(all.filter(n=>set.has(n.id)&&n.kind!=='edge').map(n=>n.id)),zones=all.filter(n=>set.has(n.id)&&(n.kind==='zone'||n.type==='rack')).map(C.box);
  for(const e of all.filter(n=>n.kind==='edge')){const endOk=k=>e[k]?nodes.has(e[k].node):zones.some(b=>C.inside({x:(k==='from'?e.points[0]:e.points.at(-1))[0],y:(k==='from'?e.points[0]:e.points.at(-1))[1],w:0,h:0},b));const inner=endOk('from')&&endOk('to');if(set.has(e.id)&&!inner&&(e.from&&!nodes.has(e.from.node)||e.to&&!nodes.has(e.to.node)))set.delete(e.id);else if(!set.has(e.id)&&inner&&(e.from||e.to||zones.length))set.add(e.id)}
  return all.filter(n=>set.has(n.id)&&!isLocked(n))}

// ---------- pointer ----------
function beginPointer(e){
  // on a Mac, Ctrl+click is the right-click: leave it to the context menu (⌘ takes Ctrl's role there)
  if(e.button===2||IS_MAC&&e.ctrlKey&&!e.metaKey)return;if(!$('inlineText').hidden){$('inlineText').blur();return}
  // middle button: drag pans; a double-click zooms to the whole drawing (AutoCAD's zoom extents)
  if(e.button===1){e.preventDefault();const t0=performance.now();if(t0-(S.midClick||0)<400){S.midClick=0;fit();return}S.midClick=t0}
  hideMenus();const p=point(e),t=e.target.closest('[data-role]'),now=Date.now();let role=t?.dataset.role,id=t?.dataset.id,n=id&&find(id);const key=role+':'+id+':'+(t?.dataset.label||t?.dataset.index||'');
  if(S.lastClick&&now-S.lastClick.time<380&&S.lastClick.key===key&&Math.hypot(e.clientX-S.lastClick.x,e.clientY-S.lastClick.y)<6&&S.mode==='select'){S.lastClick=null;onDoubleClick(e,p,t,n);return}
  S.lastClick={time:now,key,x:e.clientX,y:e.clientY};
  if(S.pickHandler){const h=S.pickHandler;S.pickHandler=null;const msg=S.pickCancel||'Path trace cancelled.';S.pickCancel=null;if(n?.kind==='node'){h(n.id);return}notify(msg,1500)}
  const capture=()=>{try{$('canvas').setPointerCapture(e.pointerId)}catch{}};
  if(role==='pin'){ReviewUI.focusComment(t.dataset.comment);return}
  if(S.mode==='comment'&&e.button===0&&!S.space){S.drag={kind:'comment',start:p,startClient:[e.clientX,e.clientY],target:n&&n.kind!=='legend'&&!n.pin?n.id:null};capture();return}
  // review: a click selects, a drag pans — nothing moves
  if(S.reviewMode&&S.mode!=='lasso'){if(n&&!n.pin&&!S.space&&e.button===0)selection(id,e.shiftKey||e.ctrlKey||e.metaKey);else if(!n&&!e.shiftKey&&e.button===0)S.selected.clear();S.activeLabel=null;S.findMark=null;
    S.drag={kind:'pan',start:[e.clientX,e.clientY],view:{...S.view}};$('canvas').style.cursor='grabbing';capture();render('overlay');render('panel');ReviewUI.onSelect();return}
  if(role==='guide'&&S.mode==='select'){remember();S.drag={kind:'guide',guide:t.dataset.guide};capture();return}
  if(S.space||S.mode==='pan'||e.button===1){e.preventDefault();S.drag={kind:'pan',start:[e.clientX,e.clientY],view:{...S.view}};$('canvas').style.cursor='grabbing';capture();return}
  if(S.painter){if(n){applyPainter(n);if(!S.painterSticky){S.painter=false;$('canvas').style.cursor='default'}}else{S.painter=false;$('canvas').style.cursor='default'}render();return}
  if(role==='autoconnect'){S.drag={kind:'autoconn',id,dir:t.dataset.dir,start:p,startClient:[e.clientX,e.clientY]};capture();return}
  if(role==='rotate'&&editable().length===1){remember();const m=picked()[0];S.drag={kind:'rotate',id:m.id,center:C.center(m),original:C.copy(m)};capture();return}
  if(role==='port'&&(S.mode==='select'||S.mode==='connect')&&n&&!isLocked(n)&&!(S.mode==='select'&&Racks.innerPort(n,n.ports.find(q=>q.id===t.dataset.port)))){const port=n.ports.find(q=>q.id===t.dataset.port);startConnect({p:C.portPoint(n,port),ref:{node:n.id,port:port.id}},p,e);capture();return}
  if(S.mode==='connect'){
    if(S.trace){let c=snapTarget(p,e);if(c.candidate){remember();c=commitPort(c);changed()}if(c.glue)c={p:c.p,ref:c.ref};S.trace.steps.push(S.trace.points.length);S.trace.points.push(...routeTo(S.trace.points.at(-1),c.p));S.trace.to=c.ref;if(c.ref){finishTrace();return}S.hover=null;render('overlay');return}
    const c=snapTarget(p,e);startConnect(c,p,e);capture();return}
  if(S.mode==='lasso'){const add=e.shiftKey||e.ctrlKey||e.metaKey;if(!add)S.selected.clear();S.drag={kind:'lasso',pts:[p],add,touch:e.altKey};capture();render('overlay');render('panel');return}
  if(S.mode==='zone'){S.drag={kind:'zone',start:[grid(p[0]),grid(p[1])]};S.drag.current=S.drag.start;capture();return}
  if(S.mode==='text'){S.drag={kind:'textbox',start:p,current:p};capture();return}
  if(S.mode==='port'&&n?.kind==='node'&&!isLocked(n)){if(role==='port'){remember();S.drag={kind:'port',id:n.id,port:t.dataset.port};capture()}else{const c=edgeCandidate(n,p);mutate(()=>n.ports.push({id:C.uid(),name:'Port '+(n.ports.length+1),x:c.candidate.x,y:c.candidate.y}))}return}
  if(role==='resize'&&t.dataset.edge){const m=picked()[0],r=m&&Racks.isU(m)?Racks.rackOf(m,items()):null;if(!r||picked().length!==1||isLocked(m)||isLocked(r)||Racks.isLocked(m,r))return;remember();S.drag={kind:'uresize',id:m.id,rackId:r.id,edge:t.dataset.edge,u0:Racks.uOf(r,m),h0:Racks.heightU(m),x0:m.x,w0:m.w};capture();render('overlay');return}
  if(role==='resize'){if(!editable().length||picked().some(x=>x.type==='rack'||Shapes.rackItems[x.type]))return;remember();S.drag={kind:'resize',start:p,original:C.copy(editable()),box:C.bounds(picked()),hx:+t.dataset.hx,hy:+t.dataset.hy};capture();return}
  const face=role==='edge'&&faceUnder(n,p);if(face){n=face;id=n.id;role='object'}
  if(n){
    if(n.kind==='node'&&n.url&&(e.ctrlKey||e.metaKey)){followLink(n.url);return}
    const mod=e.ctrlKey||e.metaKey;
    if(e.shiftKey){selection(id,true);render('overlay');render('panel');return}
    // the empty inside of a zone: a click selects the zone, a drag draws a selection window over what is in it
    if(n.kind==='zone'&&role==='object'&&!S.selected.has(id)&&!mod&&zoneInterior(n,p)){S.selected.clear();S.activeLabel=null;S.segment=null;S.bend=null;S.drag={kind:'box',start:p,current:p,add:false,touch:e.altKey,zoneClick:id,startClient:[e.clientX,e.clientY]};capture();render('overlay');render('panel');return}
    const prevSel=[...S.selected],wasSel=S.selected.has(id),groupSel=!!n.group&&items().filter(x=>x.group===n.group).every(x=>S.selected.has(x.id));
    // Ctrl adds now; released without dragging, a Ctrl-click on something already selected removes it
    if(mod){if(!wasSel)selection(id,true)}else if(!wasSel)selection(id,false);
    if(isLocked(n)){render('overlay');render('panel');return}
    // a zone's title is part of its heading: dragging it moves the zone (Visio containers); device labels drag on their own
    const kind=role==='label'&&n.kind!=='zone'?'label':role==='segment'?'segment':role==='bend'?'bend':'move';
    S.activeLabel=kind==='label'?{owner:id,id:t.dataset.label}:null;S.segment=kind==='segment'?{id,index:+t.dataset.index}:null;S.bend=kind==='bend'?{id,index:+t.dataset.index}:null;
    remember();
    const set=kind==='move'?moveSet([...S.selected].filter(i=>!isLocked(find(i)))):editable();
    if(kind==='move'&&Racks.isItem(n)&&!set.some(x=>x.id===n.id)){const r=Racks.rackOf(n,items());notify(isLocked(r)?`${Analysis.nameOf(r)||'This rack'} is locked — unlock it to move its equipment.`:Racks.isZeroU(n)?`${Analysis.nameOf(n)||Shapes.nameOf(n.type)} is locked in place (${Racks.position(r,n)}) — right-click ▸ Unlock to move it.`:`${Analysis.nameOf(n)} is locked at U${Racks.uOf(r,n)} — right-click ▸ Unlock U position to move it.`,2600)}
    // Ctrl- or Alt-drag duplicates (once the pointer really moves); Alt-click reaches what is underneath; clicking a
    // member of an already selected group picks just that member
    S.drag={kind,start:p,startClient:[e.clientX,e.clientY],id,label:t.dataset.label,index:+t.dataset.index,original:C.copy(set),box:C.bounds(set.filter(x=>x.kind!=='edge').length?set.filter(x=>x.kind!=='edge'):set),
      dupPending:kind==='move'&&(e.altKey||mod),altClick:e.altKey&&!mod,prevSel,ctrlClick:mod?(wasSel?'remove':'added'):null,subselect:kind==='move'&&!mod&&!e.altKey&&groupSel?id:null};
  }else{const add=e.shiftKey||e.ctrlKey||e.metaKey;if(!add)S.selected.clear();S.activeLabel=null;S.segment=null;S.bend=null;S.drag={kind:'box',start:p,current:p,add,touch:e.altKey,startClient:[e.clientX,e.clientY]}}
  capture();render('overlay');render('panel')}

// The stretch of a link lying over the faceplate whose jack it lands on counts as the faceplate: with a link on every jack, there would be nothing left to grab. A selected link keeps its handles.
function faceUnder(l,p){if(l?.kind!=='edge'||S.mode!=='select'||S.reviewMode||S.selected.has(l.id))return null;for(const k of['from','to']){const m=l[k]?.node&&find(l[k].node);if(m&&!isLocked(m)&&itemVisible(m,{doc:S.doc})&&Racks.innerPort(m,m.ports?.find(q=>q.id===l[k].port))&&C.inside({x:p[0],y:p[1],w:0,h:0},C.box(m)))return m}return null}
function startConnect(c,p,e){
  if(c.candidate){remember();c=commitPort(c);changed()}else remember();
  const lt=Shapes.linkTypes[S.linkType]||{};
  S.drag={kind:'connect',from:c.ref,fromP:c.p,start:p,startClient:[e.clientX,e.clientY],preview:[c.p,c.p],stroke:lt.stroke,width:lt.width,dash:lt.dash}}

let panTimer=null;
function autoPan(e){const d=S.drag;if(!d||['pan','guide','autoconn'].includes(d.kind)){clearInterval(panTimer);panTimer=null;return}const r=$('canvas').getBoundingClientRect(),edge=28,vx=e.clientX<r.left+edge?-1:e.clientX>r.right-edge?1:0,vy=e.clientY<r.top+edge?-1:e.clientY>r.bottom-edge?1:0;S.lastMove=e;if(!vx&&!vy){clearInterval(panTimer);panTimer=null;return}S.panVec=[vx,vy];if(!panTimer)panTimer=setInterval(()=>{if(!S.drag){clearInterval(panTimer);panTimer=null;return}S.view.x+=S.panVec[0]*12/S.view.zoom;S.view.y+=S.panVec[1]*12/S.view.zoom;clampView();pointerMove(S.lastMove,true)},16)}
function pointerMove(e,fromPan=false){
  if(!fromPan)autoPan(e);const p=point(e);S.cursor=p;updateCursorReadout(p);const d=S.drag;
  if(!d){
    if(S.mode==='connect'){if(S.trace){const t=snapTarget(p,e);S.hover=t.p}else snapTarget(p,e);S.hoverId=nodesAt(p)[0]?.id||null;render('overlay')}
    else if(S.mode==='select'||S.mode==='port'){const tgt=e.target.closest('[data-id]'),id=tgt?.dataset.id;let n=id&&find(id);if(tgt?.dataset.role==='edge')n=faceUnder(n,p)||n;const hv=n&&Select.selectable(n)&&!n.pin?n.id:null;if(hv!==S.hoverItem){S.hoverItem=hv;render('overlay')}let h=n?.kind==='node'?n.id:null;if(!h&&S.hoverId){const o=find(S.hoverId);if(o){const b=C.box(o),pad=46/S.view.zoom;if(p[0]>b.x-pad&&p[0]<b.x+b.w+pad&&p[1]>b.y-pad&&p[1]<b.y+b.h+pad+30/S.view.zoom)h=o.id}}if(h!==S.hoverId){S.hoverId=h;render('overlay')}}
    else render('overlay');
    if(S.prefs.rulers)render('rulers');return}
  if(d.kind==='guide'){const g=pg().guideLines.find(x=>x.id===d.guide);g.pos=grid(p[g.axis==='x'?0:1]);d.moved=true;render('scene');return}
  if(d.kind==='pan'){S.view.x=d.view.x-(e.clientX-d.start[0])/S.view.zoom;S.view.y=d.view.y-(e.clientY-d.start[1])/S.view.zoom;clampView();render('overlay');return}
  if(d.kind==='comment'){d.current=p;render('overlay');return}
  if(['box','zone','textbox'].includes(d.kind)){d.current=d.kind==='zone'?[grid(p[0]),grid(p[1])]:p;if(d.kind==='box')d.touch=e.altKey;render('overlay');return}
  if(d.kind==='lasso'){const l=d.pts.at(-1);if(Math.hypot(p[0]-l[0],p[1]-l[1])*S.view.zoom>3)d.pts.push(p);d.touch=e.altKey;render('overlay');return}
  if(d.kind==='autoconn'){if(Math.hypot(e.clientX-d.startClient[0],e.clientY-d.startClient[1])>5){const n=find(d.id);startConnect({p:C.center(n),ref:{node:n.id,port:null}},p,e);S.drag.autoFrom=true}return}
  if(d.kind==='connect'){const t=snapTarget(p,e,{exclude:d.from?.node});d.target=t;d.moved=d.moved||Math.hypot(e.clientX-d.startClient[0],e.clientY-d.startClient[1])>4;d.preview=previewRoute(d,t);render('overlay');return}
  // a unit's top or bottom edge: the other edge stays, the slot shows the new height, the unit changes on release
  if(d.kind==='uresize'&&(d.edge==='left'||d.edge==='right')){const n=find(d.id),r=find(d.rackId);if(!n||!r)return;const i=Racks.seatRect(r,Racks.seatOf(r,n)),z=S.view.zoom,min=i.w*.2,end=d.x0+d.w0;let a=d.x0,b=end;if(d.edge==='left')a=Math.max(i.x,Math.min(end-min,p[0]));else b=Math.min(i.x+i.w,Math.max(d.x0+min,p[0]));
    // the rails and the middle of the slot catch the edge
    for(const q of[i.x,i.x+i.w/2,i.x+i.w]){if(d.edge==='left'&&Math.abs(a-q)<6/z&&end-q>=min)a=q;if(d.edge==='right'&&Math.abs(b-q)<6/z&&q-d.x0>=min)b=q}
    const pct=Math.round((b-a)/i.w*100);d.rackSlot={x:a,y:n.y,w:b-a,h:n.h,mount:'u',u:d.u0,hU:d.h0,side:[(a-i.x)/i.w,(i.x+i.w-b)/i.w],text:pct>=100?'End to end':pct+'% of the slot'};d.moved=true;render('overlay');return}
  if(d.kind==='uresize'){const n=find(d.id),r=find(d.rackId);if(!n||!r)return;const seat=Racks.seatOf(r,n),i=Racks.seatRect(r,seat),RU=Shapes.RU,units=r.units||42,top=d.u0+d.h0-1,line=Math.round((i.y+i.h-p[1])/RU);let u=d.u0,h=d.h0;if(d.edge==='top')h=Math.max(1,Math.min(units-d.u0+1,line-d.u0+1));else{u=Math.max(1,Math.min(top,line+1));h=top-u+1}
    const full=!Racks.fits(r,items(),u,h,new Set([n.id]),seat);d.rackSlot={x:i.x,y:i.y+i.h-(u-1+h)*RU,w:i.w,h:h*RU,mount:'u',u,hU:h,full,text:Racks.span(u,h)+(full?' is taken':''),why:`${Racks.span(u,h)} is taken — ${Analysis.nameOf(n)||Shapes.nameOf(n.type)} stays as it was.`};d.moved=true;render('overlay');return}
  // a press that moves less than 4 px is a click, not a drag (no accidental nudges)
  if(d.startClient&&!d.moved&&['move','label','segment','bend'].includes(d.kind)&&Math.hypot(e.clientX-d.startClient[0],e.clientY-d.startClient[1])<4)return;
  if(d.kind==='move'&&d.dupPending&&d.original.length){const live=d.original.map(o=>find(o.id)).filter(Boolean),dup=C.duplicate(live,0,0);items().push(...dup);d.original=C.copy(dup);d.id=(dup.find(x=>x.kind!=='edge')||dup[0]).id;S.selected=new Set(dup.map(x=>x.id));S.duplicated=true;d.dupPending=false}
  if(d.kind==='move'){d.altClick=false;d.ctrlClick=null;d.subselect=null}
  let dx=p[0]-d.start[0],dy=p[1]-d.start[1];const n=find(d.id),o=d.original?.find?.(x=>x.id===d.id);
  if(d.kind==='port'){const port=n.ports.find(q=>q.id===d.port),[u,v]=C.localPoint(n,p);port.x=Math.max(0,Math.min(1,Math.round(u*40)/40));port.y=Math.max(0,Math.min(1,Math.round(v*40)/40))}
  if(d.kind==='label'){const l=n.labels.find(x=>x.id===d.label),old=o.labels.find(x=>x.id===d.label);if(l.anchor){l.anchor.dx=(old.anchor.dx||0)+dx;l.anchor.dy=(old.anchor.dy||0)+dy}else{l.x=grid(old.x+dx,e);l.y=grid(old.y+dy,e)}}
  if(d.kind==='move'){if(e.shiftKey){if(Math.abs(dx)>Math.abs(dy))dy=0;else dx=0}[dx,dy]=snapMove(d,dx,dy,e);d.original.forEach(old=>{const t=find(old.id);if(!t)return;Object.assign(t,C.copy(old));C.move(t,dx,dy)})}
  if(d.kind==='resize')doResize(d,p,e);
  if(d.kind==='rotate'){let a=Math.atan2(p[1]-d.center[1],p[0]-d.center[0])*180/Math.PI+90;if(!e.altKey)a=Math.round(a/15)*15;a=((a%360)+360)%360;n.rotation=a}
  if(d.kind==='bend'){n.points=C.copy(o.points);const i=d.index,end=i===0||i===n.points.length-1,q=end?snapTarget(p,e,{exclude:i===0?n.to?.node:n.from?.node,glue:true}):{p:[grid(p[0],e),grid(p[1],e)]};n.points[i]=q.p;if(end){if(i===0)n.from=q.ref;else n.to=q.ref;d.pending=q;if(n.routing==='auto'||n.routing==='straight')Conn.markDirty(n.id)}
    if(['hv','vh'].includes(n.routing)&&n.curve!=='smooth'&&!e.altKey){if(i>0){const prev=o.points[i-1],old=o.points[i];if(prev[0]===old[0])n.points[i-1][0]=q.p[0];else if(prev[1]===old[1])n.points[i-1][1]=q.p[1]}if(i<o.points.length-1){const next=o.points[i+1],old=o.points[i];if(next[0]===old[0])n.points[i+1][0]=q.p[0];else if(next[1]===old[1])n.points[i+1][1]=q.p[1]}}}
  if(d.kind==='segment'){if(n.routing==='auto'||n.routing==='straight'){if(!d.converted){n.routing='hv';d.converted=true;o.routing='hv';notify('Connector switched to manual right-angle routing.')}}n.points=C.copy(o.points);const i=d.index,a=o.points[i],b=o.points[i+1];let mx=grid(dx,e),my=grid(dy,e);if(Math.abs(a[0]-b[0])<.01)my=0;else if(Math.abs(a[1]-b[1])<.01)mx=0;
    const pts=n.points;pts[i]=[a[0]+mx,a[1]+my];pts[i+1]=[b[0]+mx,b[1]+my];
    // moving an end section of an attached link inserts a stub so the endpoint stays on its port
    if(mx||my){if(i===o.points.length-2&&n.to)pts.push([b[0],b[1]]);if(i===0&&n.from)pts.unshift([a[0],a[1]])}}
  d.moved=true;render('scene');render('overlay')}
function previewRoute(d,t){const a=d.fromP,b=t.p;if(S.routeStyle==='straight'||S.routeStyle==='free'||S.routeStyle==='curved')return[a,b];if(S.routeStyle==='hv'||S.routeStyle==='vh')return[a,...routeTo(a,b)];
  try{const byId=new Map(items().map(n=>[n.id,n])),fake={from:d.from,to:t.ref,points:[a,b],routing:'auto'},A=d.from?Conn.resolveEnd(fake,'from',byId):null,B=t.ref?Conn.resolveEnd(fake,'to',byId):null;return Router.route({x:(A?.p||a)[0],y:(A?.p||a)[1],dir:A?.dir||null},{x:(B?.p||b)[0],y:(B?.p||b)[1],dir:B?.dir||null},Conn.obstacleList(items()),{margin:14,stub:18,sourceId:A?.node.id,targetId:B?.node.id})}catch{return[a,b]}}

function snapMove(d,dx,dy,e){
  S.guideLines=[];S.spacing=null;d.rackSlot=null;const b=d.box,z=S.view.zoom,free=e.ctrlKey||e.metaKey,px=d.start[0]+dx,py=d.start[1]+dy;
  if(!free&&S.prefs.snap){dx=grid(b.x+dx)-b.x;dy=grid(b.y+dy)-b.y}
  // rack equipment snaps into U slots, a vertical 0U PDU into a side channel, a roof fan tray onto the roof
  const movers=d.original.filter(x=>x.kind==='node'),mounts=new Set(movers.map(Racks.mountOf));
  // one shape that can become rack equipment shows the slot it would lock into, and sits centred on it. It changes only on release: this restores from d.original on every move.
  if(!free&&movers.length===1&&d.original.filter(x=>x.kind!=='edge').length===1&&!Shapes.rackItems[movers[0].type]){const m=find(movers[0].id);if(d.mountU===undefined)d.mountU=m&&Racks.canMount(m)?RackUI.mountPlan(m)?.u||0:0;
    if(d.mountU){const sl=mountSlot(d.mountU,px,py,b.x+b.w/2+dx,b.y+b.h/2+dy,{id:m.id,box:b});if(sl){d.rackSlot=sl;return sl.full?[dx,dy]:[sl.x+sl.w/2-b.x-b.w/2,sl.y+sl.h/2-b.y-b.h/2]}}}
  if(movers.length&&movers.every(m=>Shapes.rackItems[m.type])&&!free&&mounts.size===1){const cx=b.x+b.w/2+dx,cy=b.y+b.h/2+dy;
    // a long PDU is judged by where the pointer is, not by its centre
    if(!mounts.has('u')){if(d.original.filter(x=>x.kind!=='edge').length>1)return[dx,dy];const slot=zeroUSlot(movers[0],d.start[0]+dx,d.start[1]+dy,b,dy,d)||zeroUSlot(movers[0],cx,cy,b,dy,d);d.rackSlot=slot;return slot&&!slot.full?[slot.x-b.x,slot.y-b.y]:[dx,dy]}
    // front and rear units of one rack moved together stay on their sides; anything else goes where the pointer takes it: the front, or the rear view for the rear rails
    const racks=items().filter(r=>r.type==='rack'&&itemVisible(r,{doc:S.doc})&&!d.original.some(o=>o.id===r.id)),home=movers.length>1?Racks.rackOf(movers[0],racks.concat(movers)):null,mixed=home&&movers.some(m=>Racks.isRear(home,m))&&movers.some(m=>!Racks.isRear(home,m))&&cy>home.y&&cy<home.y+home.h?home:null;
    const spot=mixed?{r:mixed,rear:false}:Racks.slotAt(racks,cx,cy),rack=spot?.r;if(rack){const i=Racks.innerOf(rack,spot.rear),seat=m=>({rear:mixed?Racks.isRear(rack,m):spot.rear,half:m.half?movers.length===1?(cx<i.x+i.w/2?'left':'right'):m.half:null}),hU=Math.max(1,Math.round(b.h/Shapes.RU));let ny=i.y+Math.round((b.y+dy-i.y)/Shapes.RU)*Shapes.RU;ny=Math.max(i.y,Math.min(i.y+i.h-b.h,ny));const red=(text,why,stay)=>{d.rackSlot={x:i.x,y:ny,w:i.w,h:b.h,full:true,text,why,stay};return stay?[0,0]:[dx,dy]};
    if(isLocked(rack)||rack.lockItems)return red('Locked',`${Analysis.nameOf(rack)} is locked — unlock it to mount equipment.`);
    // a single unit takes the nearest free U run instead of overlapping another one
    if(movers.length===1){const want=Math.round((i.y+i.h-(ny+b.h))/Shapes.RU)+1,ex=new Set([movers[0].id]);if(!Racks.fits(rack,items(),want,hU,ex,seat(movers[0]))){const u=Racks.findSlot(rack,items(),hU,{near:want,except:ex,seat:seat(movers[0])});if(u==null)return red(`No ${hU}U run free`,`No ${hU}U run is free in ${Analysis.nameOf(rack)}.`);ny=i.y+i.h-(u-1)*Shapes.RU-b.h}}
    // several keep their spacing: all of them fit there, or none moves (copies being dragged stay on the pointer)
    if(movers.length>1){const ex=new Set(movers.map(m=>m.id)),hit=movers.map(m=>[Math.round((i.y+i.h-(m.y+ny-b.y+m.h))/Shapes.RU)+1,Racks.heightU(m),seat(m)]).find(([u,h,s])=>!Racks.fits(rack,items(),u,h,ex,s));if(hit)return red(`${Racks.span(...hit)} is taken`,`${Racks.span(...hit)} of ${Analysis.nameOf(rack)} is taken — the units stay where they were.`,!S.duplicated)}
    const u=Math.round((i.y+i.h-(ny+b.h))/Shapes.RU)+1;const s1=seat(movers[0]),box=movers.length===1?Racks.seatRect(rack,s1):i;dx=mixed?0:Math.min(...movers.map(m=>{const q=Racks.seatRect(rack,seat(m));return q.x+Racks.insetOf(m)[0]*q.w}))-b.x;dy=ny-b.y;d.rackSlot={rackId:rack.id,x:box.x,y:ny,w:box.w,h:b.h,mount:'u',seats:movers.map(m=>[m.id,seat(m)]),text:movers.length===1?[Racks.span(u,hU),Racks.seatText(s1)].filter(Boolean).join(' · '):''};return[dx,dy]}}
  if(S.prefs.guides&&!free){const th=6/z,others=items().filter(t=>!d.original.some(o=>o.id===t.id)&&t.kind!=='edge'&&itemVisible(t,{doc:S.doc})),ps=C.pageSize(pg());const xs=[],ys=[];
    for(const t of others){if(t.kind==='zone')continue;const tb=C.box(t);xs.push(tb.x,tb.x+tb.w/2,tb.x+tb.w);ys.push(tb.y,tb.y+tb.h/2,tb.y+tb.h)}xs.push(ps.w/2);ys.push(ps.h/2);for(const g of pg().guideLines||[])(g.axis==='x'?xs:ys).push(g.pos);
    let bx=null,by=null;for(const v of[b.x,b.x+b.w/2,b.x+b.w])for(const x of xs){const off=x-v-dx;if(Math.abs(off)<th&&(bx===null||Math.abs(off)<Math.abs(bx.off)))bx={off,x}}
    for(const v of[b.y,b.y+b.h/2,b.y+b.h])for(const y of ys){const off=y-v-dy;if(Math.abs(off)<th&&(by===null||Math.abs(off)<Math.abs(by.off)))by={off,y}}
    if(bx){dx+=bx.off;S.guideLines.push([bx.x,-5000,bx.x,5000])}if(by){dy+=by.off;S.guideLines.push([-5000,by.y,5000,by.y])}}
  return[dx,dy]}
function doResize(d,p,e){
  const b=d.box;let left=b.x,top=b.y,right=b.x+b.w,bottom=b.y+b.h;const dx=p[0]-d.start[0],dy=p[1]-d.start[1];
  if(d.hx===0)left=Math.min(grid(b.x+dx,e),right-8);if(d.hx===1)right=Math.max(grid(right+dx,e),left+8);if(d.hy===0)top=Math.min(grid(b.y+dy,e),bottom-8);if(d.hy===1)bottom=Math.max(grid(bottom+dy,e),top+8);
  let sx=(right-left)/b.w,sy=(bottom-top)/b.h;const corner=d.hx!==.5&&d.hy!==.5,single=d.original.length===1&&d.original[0].kind==='node'&&Shapes.kindOf(d.original[0].type)==='device';
  const lock=corner?((single||d.original.length>1)!==e.shiftKey):e.shiftKey;
  if(lock){const s=d.hx===.5?sy:d.hy===.5?sx:Math.max(sx,sy);sx=sy=s;if(d.hx===0)left=right-b.w*s;else right=left+b.w*s;if(d.hy===0)top=bottom-b.h*s;else bottom=top+b.h*s}
  // proportional resize of several items: restore, then scale about the opposite corner with the scale engine
  if(lock&&d.original.length>1){const live=d.original.map(o=>{const t=find(o.id);if(t)Object.assign(t,C.copy(o));return t}).filter(Boolean);const ox=d.hx===0?b.x+b.w:d.hx===1?b.x:b.x+b.w/2,oy=d.hy===0?b.y+b.h:d.hy===1?b.y:b.y+b.h/2;
    const r=Scale.apply(live,items(),sx,{origin:[ox,oy]});for(const id of r.reroute)Conn.markDirty(id);return}
  for(const old of d.original){const t=find(old.id);if(!t)continue;Object.assign(t,C.copy(old));
    if(t.kind==='node'||t.kind==='zone'||t.kind==='text'){const ob={x:old.x,y:old.y,w:old.w,h:old.h};const nx=left+(old.x-b.x)*sx,ny=top+(old.y-b.y)*sy;t.x=nx;t.y=ny;t.w=old.w*sx;t.h=old.h*sy;
      for(const l of t.labels||[]){const o2=old.labels.find(x=>x.id===l.id);if(t.kind==='zone'||t.kind==='text'){l.x=nx+(o2.x-ob.x)*(t.kind==='text'?1:Math.min(1,sx));l.y=ny+(o2.y-ob.y);if(t.kind==='text')l.wrapWidth=Math.max(30,t.w-20)}else if(o2.y>ob.y+ob.h){l.x=nx+t.w/2+(o2.x-ob.x-ob.w/2)*sx;l.y=ny+t.h+(o2.y-ob.y-ob.h)}else if(o2.y<ob.y){l.x=nx+t.w/2+(o2.x-ob.x-ob.w/2)*sx;l.y=ny+(o2.y-ob.y)}else{l.x=nx+(o2.x-ob.x)*sx;l.y=ny+(o2.y-ob.y)*sy;if(l.wrapWidth)l.wrapWidth*=sx}}}
    else{C.scale(t,b,sx,sy,false);C.move(t,left-b.x,top-b.y)}
    if(t.kind==='table'){t.cols=old.cols.map(c=>c*sx);t.rowH=Math.max(12,old.rowH*sy);t.x=left+(old.x-b.x)*sx;t.y=top+(old.y-b.y)*sy}}}

function pointerUp(e){
  const d=S.drag;if(!d)return;S.drag=null;S.guideLines=[];S.spacing=null;const p=point(e);$('canvas').style.cursor=S.mode==='pan'?'grab':S.mode==='select'?'default':'crosshair';
  if(d.kind==='comment'){ReviewUI.commentAt(d,p);render('overlay');return}
  if(d.kind==='box'){const q=d.current||d.start,r={x:Math.min(q[0],d.start[0]),y:Math.min(q[1],d.start[1]),w:Math.abs(q[0]-d.start[0]),h:Math.abs(q[1]-d.start[1])},big=Math.max(r.w,r.h)*S.view.zoom>3;
    // window selection: only what it fully covers, whichever way you drag; hold Alt for everything it touches
    if(big)for(const id of Select.windowSelect(r,!!d.touch))S.selected.add(id);else if(d.zoneClick)selection(d.zoneClick)}
  else if(d.kind==='lasso'){for(const id of Select.lassoSelect(d.pts,!!d.touch))S.selected.add(id);if(S.selected.size)notify(`${S.selected.size} selected with the lasso${d.touch?' (touching)':''}.`,1500)}
  else if(d.kind==='zone'){const q=d.current||d.start,w=Math.abs(q[0]-d.start[0]),h=Math.abs(q[1]-d.start[1]);if(w>20&&h>20)mutate(()=>{const z=C.zone('Network zone',Math.min(q[0],d.start[0]),Math.min(q[1],d.start[1]),w,h);z.layer=S.activeLayer;items().unshift(z);select([z.id])});setMode('select');if(w>20&&h>20)setTimeout(()=>editLabel(picked()[0].id,picked()[0].labels[0].id),30)}
  else if(d.kind==='textbox'){const q=d.current,w=Math.abs(q[0]-d.start[0]);const x=w>30?Math.min(q[0],d.start[0]):d.start[0],y=w>30?Math.min(q[1],d.start[1]):d.start[1];const n=mutate(()=>{const t=C.text('Text',x,y,w>30?w:240,60,14);if(w>30)t.labels[0].wrapWidth=w-20;t.layer=S.activeLayer;items().push(t);select([t.id]);return t});setMode('select');editLabel(n.id,n.labels[0].id,true)}
  else if(d.kind==='autoconn'){autoConnect(d.id,d.dir)}
  else if(d.kind==='connect'){finishConnect(d,e,p)}
  else if(d.kind==='uresize'&&d.rackSlot?.side){const n=find(d.id),r=find(d.rackId),sl=d.rackSlot;if(n&&r&&(Math.abs(sl.x-d.x0)>.01||Math.abs(sl.w-d.w0)>.01)){Racks.setInset(r,n,sl.side[0],sl.side[1]);changed();notify(`${Analysis.nameOf(n)||Shapes.nameOf(n.type)}: ${sl.text.toLowerCase()}. Right-click ▸ Picture in the slot ▸ Fill end to end puts it back.`,3200)}else S.history.pop()}
  else if(d.kind==='uresize'){const n=find(d.id),r=find(d.rackId),sl=d.rackSlot;if(n&&r&&sl&&!sl.full&&(sl.u!==d.u0||sl.hU!==d.h0)){n.h=sl.hU*Shapes.RU;Racks.placeAt(r,n,sl.u);changed();notify(`${Analysis.nameOf(n)||Shapes.nameOf(n.type)} is now ${sl.hU}U at ${Racks.span(sl.u,sl.hU)}.`,2200)}else{S.history.pop();if(sl?.full)notify(sl.why,3200)}}
  // nothing could move, or it went back: no undo step. What followed the units on the way is put back too.
  else if(d.kind==='move'&&d.moved&&!d.original.length)S.history.pop();
  else if(d.kind==='move'&&d.moved&&d.rackSlot?.stay){const was=S.history.pop(),why=d.rackSlot.why;if(snapshot()!==was)restore(was);notify(why,3600)}
  else if(d.moved){if(['bend','segment'].includes(d.kind)){const edge=find(d.id);if(edge?.kind==='edge'){if(d.pending?.candidate){const t=commitPort(d.pending);edge.points[d.index]=t.p;if(d.index===0)edge.from=t.ref;else edge.to=t.ref}if(d.index===0||d.index===edge.points.length-1){const k=d.index===0?'from':'to',f=k==='from'?'fromIf':'toIf',o=d.original?.find(x=>x.id===edge.id),r=edge[k],n=r&&find(r.node),port=r?.port&&n?.ports.find(q=>q.id===r.port);if(o&&(o[k]?.node!==r?.node||o[k]?.port!==r?.port))edge[f]=port&&!genericPort(port.name)?port.name:''}
      if(d.pending?.glue||edge.routing==='auto'||edge.routing==='straight')Conn.markDirty(edge.id);Conn.orthogonalize(edge);edge.points=Conn.simplify(edge.points)}}
    if(d.kind==='move'&&d.rackSlot){const sl=d.rackSlot;if(sl.full){if(sl.why)notify(sl.why,3600)}else if(sl.mount==='convert'){const r=find(sl.rackId),m=find(sl.id);if(r&&m&&!(e.ctrlKey||e.metaKey))RackUI.mountInto(r,m,sl.u,sl.hU,sl.seat)}else if(sl.mount==='u'){const r=find(sl.rackId),seats=new Map(sl.seats||[]);if(r)for(const o of d.original)if(o.kind==='node'){const n=find(o.id);if(seats.has(o.id))Racks.placeAt(r,n,Racks.uOf(r,n),seats.get(o.id));Racks.stackOver(pg(),n,r)}if(sl.text)notify('Placed at '+sl.text+'.',1800)}else{const r=find(sl.rackId),m=find(sl.id);if(r&&m)RackUI.mountDropped(r,m,sl)}}
    else if(d.kind==='move'&&!(e.ctrlKey||e.metaKey))notMounted(d,p);
    S.snapPort=null;S.dropTarget=null;changed()}
  else if(d.kind==='move'&&(d.altClick||d.ctrlClick||d.subselect)){S.history.pop();if(d.altClick)Select.cycleAt(...d.startClient,d.prevSel);else if(d.ctrlClick==='remove')selection(d.id,true);else if(d.subselect){select([d.subselect]);notify('Picked one shape of the group — click outside to go back, Ctrl+Shift+G ungroups.',2200)}}
  else if(d.kind!=='pan'&&d.kind!=='autoconn'){if(S.duplicated){changed()}else S.history.pop()}
  S.duplicated=false;S.snapPort=null;S.dropTarget=null;render()}

function finishConnect(d,e,p){
  const t=d.target||{p,ref:null};S.snapPort=null;S.dropTarget=null;
  if(!d.moved){if(S.mode==='connect'&&['hv','vh','free'].includes(S.routeStyle)){S.trace={points:[d.fromP],from:d.from,to:null,steps:[]};S.history.pop();render();return}S.history.pop();render();return}
  if(!t.ref&&d.from){quickAddMenu(e,p,d);return}
  let target=t;if(t.candidate)target=commitPort(t);
  if(target.ref&&d.from&&target.ref.node===d.from.node&&target.ref.port===d.from.port){S.history.pop();render();return}
  const edge=createEdge(d.from,target.ref,d.fromP,target.p);changed();select([edge.id]);render()}
function createEdge(from,to,a,b,mid=[]){
  const e=C.edge([a,...mid,b],from?{...from}:null,to?{...to}:null),st=S.routeStyle;e.routing=st==='curved'?'free':st;if(st==='curved'){e.curve='smooth';const dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;e.points=[a,[(a[0]+b[0])/2-dy/l*40,(a[1]+b[1])/2+dx/l*40],b]}
  Shapes.applyLinkType(e,S.linkType,S.doc);e.layer=S.activeLayer;e.jumps=true;
  for(const[k,f]of[['from','fromIf'],['to','toIf']]){const r=e[k],n=r&&find(r.node),port=r?.port&&n?.ports.find(q=>q.id===r.port);if(port&&!genericPort(port.name))e[f]=port.name}
  if(['hv','vh'].includes(e.routing))Conn.orthogonalize(e);items().push(e);Conn.markDirty(e.id);return e}
function finishTrace(){const tr=S.trace;if(!tr||tr.points.length<2)return notify('Place at least two points.');mutate(()=>{const pts=C.copy(tr.points);const e=createEdge(tr.from,tr.to,pts[0],pts.at(-1),pts.slice(1,-1));e.routing=S.routeStyle;Conn.orthogonalize(e);select([e.id])});S.trace=null;S.hover=null;setMode('select')}
// AutoConnect: click a blue arrow to add a connected copy (or connect to the neighbour in that direction).
function autoConnect(id,dir){
  const n=find(id);if(!n)return;const b=C.box(n),v={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[dir],lab=n.labels?.[0]?C.labelMetrics(n.labels[0],resolveLabel(n,n.labels[0])).h+20:0;
  const neighbour=items().filter(m=>m.kind==='node'&&m.id!==n.id&&Shapes.kindOf(m.type)!=='rack').map(m=>{const c=C.center(m),o=C.center(n),dx=c[0]-o[0],dy=c[1]-o[1],along=dx*v[0]+dy*v[1],side=Math.abs(dx*v[1]-dy*v[0]);return{m,along,side}}).filter(x=>x.along>0&&x.side<Math.max(b.w,b.h)*.6&&x.along<420).sort((a,b)=>a.along-b.along)[0];
  remember();let target=neighbour?.m;
  if(!target){const gap=dir==='down'?110+lab*.4:dir==='up'?110+lab:130,nx=b.x+v[0]*(b.w+gap),ny=b.y+v[1]*(b.h+gap);target=C.copy(n);target.id=C.uid();target.labels.forEach(l=>{l.id=C.uid()});target.ports.forEach(q=>q.id=C.uid());target.data={...(n.data?.status?{status:n.data.status}:{})};delete target.group;delete target.url;C.move(target,nx-b.x,ny-b.y);target.x=grid(target.x);target.y=grid(target.y);if(target.labels[0])target.labels[0].text=nextName(n.labels[0].text);items().push(target)}
  const e=createEdge({node:n.id,port:null},{node:target.id,port:null},C.center(n),C.center(target));changed();select([target.id]);render()}
function nextName(s){const m=/(\d+)(\D*)$/.exec(s||'');return m?s.slice(0,m.index)+String(+m[1]+1).padStart(m[1].length,'0')+m[2]:(s?s+' 2':'')}
function quickAddMenu(e,p,d){
  const menu=$('contextMenu'),types=['switch','router','firewall','server','wap','camera','workstation','cloud'].filter(t=>Stencils?.shapes?.[t]);
  menu.innerHTML=`<div class="menuTitle">Add connected device</div><div class="quickGrid">${types.map(t=>`<button data-quick="${t}" title="${html(Shapes.nameOf(t))}">${Shapes.iconSvg(t,{size:30,live:true})}<span>${html(Shapes.nameOf(t))}</span></button>`).join('')}</div><button data-quick="">Leave unconnected end</button><button data-quick="cancel">Cancel</button>`;
  showMenu(menu,e.clientX,e.clientY);
  menu.onclick=ev=>{const b=ev.target.closest('[data-quick]');if(!b)return;menu.onclick=null;hideMenus();const type=b.dataset.quick;if(type==='cancel'){S.history.pop();render();return}
    if(!type){const edge=createEdge(d.from,null,d.fromP,[grid(p[0]),grid(p[1])]);changed();select([edge.id]);render();return}
    const n=Shapes.make(type,0,0);C.move(n,grid(p[0]-n.w/2)-n.x,grid(p[1]-n.h/2)-n.y);n.display=S.prefs.newDisplay==='symbol'?n.display:S.prefs.newDisplay;n.layer=S.activeLayer;items().push(n);createEdge(d.from,{node:n.id,port:null},d.fromP,C.center(n));changed();select([n.id]);render()}}

function onDoubleClick(e,p,t,n){
  if(S.reviewMode){if(n&&!n.pin)ReviewUI.draftFor(n,p);return}
  const lr=e.target?.closest?.('[data-legend-row]');if(lr&&n?.kind==='legend'){openLegendRow(n,lr.dataset.legendRow);return}
  const role=t?.dataset.role;if(n&&isLocked(n))return;
  if(role==='label'){editLabel(n.id,t.dataset.label);return}
  if(n?.kind==='edge'){if(['auto','straight'].includes(n.routing)||role==='edge'&&!S.selected.has(n.id)||e.altKey){editEdgeLabel(n);return}
    let best=Infinity,index=1,q=p;for(let i=1;i<n.points.length;i++){const a=n.points[i-1],b=n.points[i],vx=b[0]-a[0],vy=b[1]-a[1],r=Math.max(0,Math.min(1,((p[0]-a[0])*vx+(p[1]-a[1])*vy)/(vx*vx+vy*vy||1))),c=[a[0]+r*vx,a[1]+r*vy],dd=Math.hypot(c[0]-p[0],c[1]-p[1]);if(dd<best){best=dd;index=i;q=c}}mutate(()=>{n.points.splice(index,0,q);S.bend={id:n.id,index}});return}
  if(n?.kind==='table'){const col=colAt(n,p[0]),row=Math.floor((p[1]-n.y)/n.rowH);if(row>=0&&row<n.rows.length&&col>=0)editCell(n,row,col);return}
  if(n?.kind==='legend'){select([n.id]);return}
  if(n){if(!n.labels?.length)mutate(()=>{const b=C.box(n);n.labels=[C.label('',b.x+b.w/2,n.kind==='node'&&Shapes.kindOf(n.type)==='device'?b.y+b.h+16:b.y+b.h/2+4)]});editLabel(n.id,n.labels[0].id);return}}
function colAt(n,x){let acc=n.x;for(let i=0;i<n.cols.length;i++){acc+=n.cols[i];if(x<acc)return i}return-1}
function editEdgeLabel(e){if(!e.labels.length)mutate(()=>{const q=Conn.pointAt(e,.5),l=C.label('',q[0],q[1]-8,11);l.anchor={t:.5,dx:0,dy:-8};l.background=true;e.labels.push(l)});editLabel(e.id,e.labels[0].id)}

// ---------- inline text editing ----------
function openEditor(x,y,value,onCommit,{width=260,mono=false}={}){
  const r=$('workarea').getBoundingClientRect(),cv=$('canvas').getBoundingClientRect(),ed=$('inlineText'),sx=cv.left-r.left+(x-S.view.x)*S.view.zoom,sy=cv.top-r.top+(y-S.view.y)*S.view.zoom;
  ed.hidden=false;ed.style.width=width+'px';ed.style.left=Math.max(8,Math.min(r.width-width-10,sx-width/2))+'px';ed.style.top=Math.max(8,Math.min(r.height-110,sy-18))+'px';ed.style.fontFamily=mono?Core.MONO:'';ed.value=value;ed.focus();ed.select();
  let done=false;const finish=commit=>{if(done)return;done=true;ed.hidden=true;ed.onblur=null;ed.onkeydown=null;if(commit&&ed.value!==value)onCommit(ed.value);render()};
  ed.onkeydown=ev=>{ev.stopPropagation();if(ev.key==='Escape'){finish(false)}else if(ev.key==='Enter'&&(ev.ctrlKey||ev.metaKey||!ev.shiftKey&&value.indexOf('\n')<0&&!ed.value.includes('\n')&&!ev.altKey&&ed.dataset.single==='1')){ev.preventDefault();finish(true)}else if(ev.key==='Tab'){ev.preventDefault();finish(true);ed.dispatchEvent(new CustomEvent('tabnext',{detail:ev.shiftKey?-1:1}))}};ed.onblur=()=>finish(true)}
function editLabel(owner,id,fresh=false){const n=find(owner),l=n?.labels?.find(x=>x.id===id);if(!l||isLocked(n))return;S.activeLabel={owner,id};S.selected=new Set([owner]);render('overlay');render('panel');$('inlineText').dataset.single='0';
  openEditor(l.x,l.y,fresh?'':l.text,v=>{if(fresh&&!v.trim()&&n.kind==='text'){pg().items=items().filter(i=>i.id!==n.id);S.selected.clear();changed();return}mutate(()=>l.text=v)},{width:Math.max(220,Math.min(420,(l.wrapWidth||0)*S.view.zoom))})}
// Where a dragged 0U PDU / roof fan tray would land: the nearer side channel (or the roof) of the rack under the
// pointer (cx, cy), worked out for the cabinet as it will be once the drop adds the channels or roof it lacks (ghost).
function zeroUSlot(m,cx,cy,b,dy,d){const all=items(),side=Racks.mountOf(m)==='side',RA=Shapes.RACK,RU=Shapes.RU;
  const rack=all.find(r=>{if(r.type!=='rack'||d.original.some(o=>o.id===r.id))return false;const f=Racks.frontRect(r),gx=side&&!r.sides?RA.side:0,gy=!side&&!r.roof?RA.roof:0;return cx>=f.x-gx&&cx<=f.x+f.w+gx&&cy>=f.y-gy&&cy<=f.y+f.h});if(!rack)return null;
  const i=Shapes.rackInner(rack),F=Shapes.rackFrame(rack),units=rack.units||42,ex=new Set([m.id]),nm=Analysis.nameOf(rack);
  if((side?!rack.sides:!rack.roof)&&isLocked(rack))return{full:true,x:side?rack.x-RA.side+4:i.x+10,y:side?i.y:rack.y-RA.roof+3,w:m.w,h:side?i.h:m.h,text:`Unlock ${nm} (or its layer) to add ${side?'side channels':'a roof'}`};
  if(!side){const y=rack.roof?rack.y+3:rack.y-RA.roof+3;if(all.some(n=>n.id!==m.id&&Racks.isZeroU(n)&&Racks.mountOf(n)==='roof'&&Racks.rackOf(n,all)===rack&&Racks.where(rack,n).mount==='roof'))return{full:true,x:i.x+10,y,w:m.w,h:m.h,text:'This rack already has a roof fan tray'};
    return{rackId:rack.id,id:m.id,mount:'roof',x:i.x+10,y,w:m.w,h:m.h,ghost:!rack.roof,text:`Roof · ${Racks.fansOf(m)} fans${rack.roof?'':' · adds a roof'}`}}
  const len=Math.min(Racks.heightU(m),units),want=Math.max(1,Math.min(units-len+1,Math.round((i.y+i.h-(b.y+dy+b.h))/RU)+1));let sd=cx<i.x+i.w/2?'left':'right',u=want,note='';
  if(rack.sides&&!Racks.sideFits(rack,all,sd,u,len,ex)){const f=Racks.findSide(rack,all,len,{prefer:sd,near:want,except:ex});if(!f)return{full:true,x:sd==='left'?rack.x+4:rack.x+F.w-RA.side+4,y:i.y,w:m.w,h:i.h,text:'No room on the left or right side'};if(f.side!==sd)note=` (${sd} is full)`;sd=f.side;u=f.u}
  const x=rack.sides?Racks.channel(rack,sd).x+4:sd==='left'?rack.x-RA.side+4:rack.x+F.w+4;
  return{rackId:rack.id,id:m.id,mount:'side',side:sd,u,len,x,y:i.y+i.h-(u-1)*RU-len*RU,w:m.w,h:len*RU,ghost:!rack.sides,text:`0U ${sd} · U${u}–${u+len-1}${note}${rack.sides?'':' · adds 0U side channels'}`}}

function editCell(n,row,col){const x=n.x+n.cols.slice(0,col).reduce((a,b)=>a+b,0)+n.cols[col]/2,y=n.y+row*n.rowH+n.rowH/2;select([n.id]);$('inlineText').dataset.single='1';openEditor(x,y,String(n.rows[row][col]??''),v=>mutate(()=>{n.rows[row][col]=v}),{width:Math.max(140,n.cols[col]*S.view.zoom+20)});const ed=$('inlineText');ed.addEventListener('tabnext',ev=>{let c=col+ev.detail,r=row;if(c>=n.cols.length){c=0;r++}if(c<0){c=n.cols.length-1;r--}if(r>=0&&r<n.rows.length)setTimeout(()=>editCell(n,r,c),0)},{once:true})}

// The slot a shape would lock into: the rack under the pointer (px,py), else under its centre (cx,cy); visible racks only. U from the pointer, the nearest free run of hU. A shape carries box, and id when it is on the page.
// → {rackId,id,mount:'convert',u,hU,x,y,w,h,ghost,text}, or with full and why when it's refused there; null away from racks.
function mountSlot(hU,px,py,cx,cy,{id=null,box=null}={}){const RU=Shapes.RU,vis=items().filter(r=>r.type==='rack'&&r.id!==id&&itemVisible(r,{doc:S.doc})),spot=Racks.slotAt(vis,px,py)||Racks.slotAt(vis,cx,cy),r=spot?.r;if(!r||box&&Racks.tooBig(box,r))return null;
  const seat={rear:spot.rear,half:null},i=Racks.innerOf(r,spot.rear),units=r.units||42,nm=Analysis.nameOf(r)||'the rack',hh=Math.min(hU,units)*RU,top=Math.max(i.y,Math.min(i.y+i.h-hh,i.y+Math.round((py-hh/2-i.y)/RU)*RU)),want=Math.round((i.y+i.h-(top+hh))/RU)+1,at=u=>({rackId:r.id,id,mount:'convert',ghost:true,u,hU,seat,x:i.x,y:i.y+i.h-(u-1)*RU-hh,w:i.w,h:hh}),red=(text,why)=>({...at(want),full:true,text,why});
  if(isLocked(r)||r.lockItems)return red('Locked',`${nm} is locked — unlock it to mount equipment.`);const u=hU>units?null:Racks.fits(r,items(),want,hU,null,seat)?want:Racks.findSlot(r,items(),hU,{near:want,seat});if(u==null)return red(`No ${hU}U run free`,`No ${hU}U run is free in ${nm}.`);return{...at(u),text:Racks.span(u,hU)+(seat.rear?' · rear':'')}}
// Let go over a rack without locking in: say why, once.
function notMounted(d,p){const parts=d.original.filter(x=>x.kind!=='edge'),nodes=parts.filter(x=>x.kind==='node');if(!nodes.length||nodes.length!==parts.length||nodes.some(n=>n.type==='rack'||Shapes.rackItems[n.type]||!Shapes.isDevice(n))||!mountSlot(1,p[0],p[1],p[0],p[1]))return;
  if(nodes.length>1)notify(`Drag one shape at a time to lock it into a slot. For several, right-click ▸ Add to rack…`,4200);else if(d.mountU===0&&!nodes[0].group&&!nodes[0].locked){const m=nodes[0],nm=Analysis.nameOf(m)||Shapes.nameOf(m.type);if(RackUI.unitOf(m))notify(`${nm} already has a unit in a rack. To see it: right-click it ▸ Show it in its rack.`,4200);else if(RackUI.makeable(m))notify(`${nm} stays a normal shape here. To put it in a slot: right-click it ▸ Make rack equipment…`,4200)}}
// A palette shape dragged over a rack shows the same slot. The type was noted at dragstart: getData is empty during dragover.
function slotGhost(p,e){const t=S.dragSymbol;if(!t||S.reviewMode)return;if(t.u===undefined){const n=t.type.startsWith('ann:')||Shapes.rackItems[t.type]?null:Shapes.make(t.type,0,0);t.u=n&&Racks.canMount(n,{items:[],locked:false,linked:false})?RackUI.mountPlan(n)?.u||0:0;t.box=n&&{w:n.w,h:n.h}}
  const sl=t.u&&!(e.ctrlKey||e.metaKey)?mountSlot(t.u,p[0],p[1],p[0],p[1],{box:t.box}):null,g=sl?{...sl,slot:true}:null;if((g&&g.y+'|'+g.rackId+'|'+g.full)===(S.dropGhost?.slot&&S.dropGhost.y+'|'+S.dropGhost.rackId+'|'+S.dropGhost.full)||!g&&!S.dropGhost?.slot)return;S.dropGhost=g;render('overlay')}
function clearSlotGhost(){if(S.dropGhost?.slot){S.dropGhost=null;render('overlay')}}

// ---------- editing operations ----------
function addNode(type,x,y,opts={}){if(S.reviewMode)return ReviewUI.blocked();
  if(type.startsWith('ann:'))return insertAnnotation(type.slice(4),x,y);
  // a 0U PDU or fan tray dropped on a rack mounts there — or is refused when there is no room
  const rk0=Racks.mountOf(type)!=='u'?RackUI.dropTarget(type,x,y):null;if(rk0?.refuse)return notify(rk0.refuse,3200);
  const n=mutate(()=>{const n=Shapes.make(type,0,0);C.move(n,grid(x-n.w/2)-n.x,grid(y-n.h/2)-n.y);if(Shapes.kindOf(type)==='device'&&S.prefs.newDisplay!=='symbol')n.display=S.prefs.newDisplay;if(opts.image)n.image=opts.image;n.layer=S.activeLayer;applyThemeToNew(n);
    // a shape dropped from the palette onto a rack locks into the slot under the pointer; with no room it stays a normal shape. Clicks and search never mount.
    const can=opts.drop&&!Shapes.rackItems[type]&&Racks.canMount(n,{items:[],locked:false,linked:false})?RackUI.mountPlan(n):null,sl=can?mountSlot(can.u,x,y,x,y,{box:{w:n.w,h:n.h}}):null,mount=sl&&!sl.full;
    // dropped into a rack → snap to the slot under the pointer (anywhere on the cabinet, its side channels and roof too)
    if(Shapes.rackItems[type]&&Racks.mountOf(type)==='u'){const vis=items().filter(r=>r.type==='rack'&&itemVisible(r,{doc:S.doc})),spot=Racks.slotAt(vis,x,y),r=spot?.r||vis.find(r=>C.inside({x,y,w:0,h:0},Racks.frontRect(r)));if(r){const seat={rear:!!spot?.rear,half:null},i=Shapes.rackInner(r),hU=Racks.heightU(n),units=r.units||42,want=Math.max(1,Math.min(units-hU+1,Math.round((i.y+i.h-(n.y+n.h))/Shapes.RU)+1)),u=Racks.fits(r,items(),want,hU,null,seat)?want:Racks.findSlot(r,items(),hU,{near:want,seat});if(u!=null)Racks.placeAt(r,n,u,seat)}}
    // dropped onto a connector → split it (Visio "drop on connector")
    const target=!mount&&opts.split&&Shapes.kindOf(type)==='device'?items().find(e=>e.kind==='edge'&&!isLocked(e)&&Conn.nearestT(e,[x,y]).distance<10/S.view.zoom):null;
    items().push(n);if(rk0)RackUI.mountNew(rk0.r,n,rk0.prefer);if(mount)RackUI.mountInto(find(sl.rackId),n,sl.u,sl.hU,sl.seat);else if(sl?.full)notify(sl.why,3600);if(target){const nb=new Map(items().map(i=>[i.id,i]));const second=C.copy(target);second.id=C.uid();second.labels=[];second.from={node:n.id,port:null};target.to={node:n.id,port:null};target.routing=target.routing==='straight'?'straight':'auto';second.routing=target.routing;second.fromIf='';target.toIf='';items().push(second);Conn.markDirty(target.id);Conn.markDirty(second.id)}
    select([n.id]);return n});if(S.mode!=='select')setMode('select');return n}
function applyThemeToNew(n){const t=Shapes.themes[S.doc.theme];if(t&&S.doc.theme!=='port'){if(Shapes.kindOf(n.type)==='device'){n.stroke=t.device.stroke==='category'?Shapes.CATEGORY[Stencils.shapes[n.type]?.cat]||'#2563eb':t.device.stroke;n.fill=t.device.fill;n.display=t.device.display}n.labels?.forEach(l=>{if(!Shapes.rackItems[n.type])l.color=t.label})}
  // a style set for this type from the legend applies to new ones too
  const ts=S.doc.typeStyles?.[n.type];if(ts){if(ts.stroke)n.stroke=ts.stroke;if(ts.display&&Shapes.kindOf(n.type)==='device')n.display=ts.display}}
function insertAnnotation(kind,x,y){if(S.reviewMode)return ReviewUI.blocked();
  if(kind==='zone'){const z=mutate(()=>{const z=C.zone('Network zone',grid(x-160),grid(y-100),320,200);z.layer=S.activeLayer;items().unshift(z);select([z.id]);return z});return z}
  if(kind==='text'){const t=mutate(()=>{const t=C.text('Text',grid(x-120),grid(y-20),240,50,14);t.layer=S.activeLayer;items().push(t);select([t.id]);return t});editLabel(t.id,t.labels[0].id,true);return t}
  if(kind==='callout'){const target=picked().find(n=>n.kind==='node');const t=mutate(()=>{const t=C.text('Callout text',grid(x),grid(y-100),190,46,12);t.fill='#ffffff';t.stroke='#64748b';t.labels[0].wrapWidth=170;if(target)t.target=target.id;t.layer=S.activeLayer;items().push(t);select([t.id]);return t});editLabel(t.id,t.labels[0].id,true);return t}
  if(kind==='table')return mutate(()=>{const t={id:C.uid(),kind:'table',x:grid(x-180),y:grid(y-60),cols:[120,120,120],rowH:24,size:11,header:true,rows:[['Column 1','Column 2','Column 3'],['','',''],['','','']],labels:[],stroke:'#94a3b8',headerFill:'#eef2f7',layer:S.activeLayer};tableLayout(t);items().push(t);select([t.id]);return t});
  if(kind==='legend')return mutate(()=>{const l={id:C.uid(),kind:'legend',x:grid(x-110),y:grid(y-80),w:220,h:160,title:'LEGEND',labels:[],counts:true,layer:S.activeLayer};items().push(l);select([l.id]);return l});
  if(kind==='title')return titleBlock();
  if(kind==='revision')return revisionTable(x,y)}
function titleBlock(){return mutate(()=>{const b=C.pageSize(pg()),m=pg().margin*C.PX,t={id:C.uid(),kind:'table',cols:[110,300],rowH:22,size:11,header:false,boldFirstCol:true,rows:[['Project','{{doc.name}}'],['Drawing','{{page.name}}'],['Company','{{doc.company}}'],['Prepared by','{{doc.author}}'],['Revision','{{doc.revision}}'],['Date','{{date}}'],['Sheet','{{page.number}} of {{page.count}}']],labels:[],stroke:'#64748b',headerFill:'#eef2f7',layer:S.activeLayer};tableLayout(t);t.x=b.w-m-t.w-10;t.y=b.h-m-t.h-10;t.pin='br';items().push(t);select([t.id]);return t})}
function revisionTable(x,y){return mutate(()=>{const t={id:C.uid(),kind:'table',x:grid(x-200),y:grid(y-50),cols:[50,80,190,90],rowH:22,size:10.5,header:true,rows:[['Rev','Date','Description','By'],['{{doc.revision}}','{{date}}','Initial issue','{{doc.author}}'],['','','','']],labels:[],stroke:'#94a3b8',headerFill:'#eef2f7',layer:S.activeLayer};tableLayout(t);items().push(t);select([t.id]);return t})}
function erase(){
  if(S.activeLabel){const n=find(S.activeLabel.owner);if(!n||isLocked(n))return;mutate(()=>{n.labels=n.labels.filter(l=>l.id!==S.activeLabel.id);S.activeLabel=null});return}
  if(!ensureEditable())return;mutate(()=>{removeItems(pg(),S.selected);S.selected.clear();S.segment=null;S.bend=null})}
// Delete items from a page, with the links on them (unless Preferences keep connectors) and what pointed at them.
function removeItems(page,ids){const gone=new Set(ids);if(S.prefs.deleteConnectors!==false)for(const e of page.items)if(e.kind==='edge'&&!isLocked(e)&&(e.from&&gone.has(e.from.node)||e.to&&gone.has(e.to.node)))gone.add(e.id);
  page.items=page.items.filter(n=>!gone.has(n.id));for(const e of page.items)if(e.kind==='edge')for(const k of['from','to'])if(e[k]&&gone.has(e[k].node))e[k]=null;for(const t of page.items)if(t.target&&gone.has(t.target))delete t.target;return gone}
function copySelection(){if(!S.selected.size)return false;const set=picked(),ids=new Set(set.map(n=>n.id));for(const e of items())if(e.kind==='edge'&&!ids.has(e.id)&&e.from&&e.to&&ids.has(e.from.node)&&ids.has(e.to.node))set.push(e);S.clipboard=C.copy(set);return JSON.stringify({portClipboard:3,items:S.clipboard,stencils:Packs.stencilsFor(set)})}
// Stencil definitions travelling with copied or library items, so they draw in a tab that never saw them.
function carryStencils(stencils){if(Packs.installDoc({stencils})&&(S.ltab||'shapes')==='shapes')renderPalette()}
// Clipboard content may have been put there by another page: it passes the same rules as a drawing.
function pasteForeign(d){try{C.validate({version:3,pages:[{...C.page(),items:d.items}]})}catch(err){notify('What is on the clipboard can’t be pasted: '+err.message);return}carryStencils(d.stencils);pasteItems(d.items)}
// Copies of rack units that land over a rack take the nearest free slot, like a dragged one; with no room, or a locked rack, they go beside it. Units copied together with their rack stay put in it.
function seatUnits(list){const all=items(),racks=list.filter(Racks.isRack),wait=new Set(list.filter(Racks.isU).map(n=>n.id)),at=n=>{const c=C.center(n);return{x:c[0],y:c[1],w:0,h:0}};let out=0;
  for(const n of list){if(!Racks.isU(n)||racks.some(r=>C.inside(at(n),Racks.frontRect(r))||Racks.isRear(r,n))){wait.delete(n.id);continue}const r=Racks.rackOf(n,all.filter(x=>!list.includes(x)||x===n));if(!r){wait.delete(n.id);continue}
    const hU=Racks.heightU(n),want=Math.max(1,Math.min((r.units||42)-hU+1,Racks.uOf(r,n))),own=Racks.seatOf(r,n);
    // a copy of a half-width unit goes beside it when that half is free
    const seat=own.half?[own,{...own,half:own.half==='left'?'right':'left'}].find(s=>Racks.fits(r,all,want,hU,wait,s))||own:own,u=isLocked(r)||r.lockItems?null:Racks.fits(r,all,want,hU,wait,seat)?want:Racks.findSlot(r,all,hU,{near:want,except:wait,seat});
    if(u!=null){Racks.placeAt(r,n,u,seat);Racks.stackOver(pg(),n,r)}else{const f=Racks.frontRect(r);C.move(n,r.x+Math.max(r.w,f.w)+24-n.x,0);out++}wait.delete(n.id)}
  if(out)notify(`No free slot in that rack for ${out===1?'the copied unit':out+' copied units'}: placed beside it.`,3600)}
function pasteItems(list,at=null){if(!list?.length)return;mutate(()=>{let a=C.duplicate(list,24,24);if(at){const b=C.bounds(a);a.forEach(n=>C.move(n,grid(at[0]-b.w/2)-b.x,grid(at[1]-b.h/2)-b.y))}a.forEach(n=>{if(!S.doc.layers.some(l=>l.id===n.layer))n.layer=S.activeLayer});items().push(...a);seatUnits(a);for(const e of a)if(e.kind==='edge')Conn.markDirty(e.id);S.clipboard=C.copy(a);select(a.map(n=>n.id))})}
function align(kind){const list=editable().filter(n=>n.kind!=='edge');if(list.length<2&&S.alignRef!=='page')return notify('Select at least two shapes.');if(!list.length)return;const first=find([...S.selected].find(id=>find(id)?.kind!=='edge')),m=pg().margin*C.PX,ps=C.pageSize(pg()),b=S.alignRef==='page'?{x:m,y:m,w:ps.w-2*m,h:ps.h-2*m}:S.alignRef==='selection'?C.bounds(list):C.bounds([first]);mutate(()=>list.forEach(n=>{const nb=C.box(n);let dx=0,dy=0;if(kind===0)dx=b.x-nb.x;if(kind===1)dx=b.x+b.w/2-nb.x-nb.w/2;if(kind===2)dx=b.x+b.w-nb.x-nb.w;if(kind===3)dy=b.y-nb.y;if(kind===4)dy=b.y+b.h/2-nb.y-nb.h/2;if(kind===5)dy=b.y+b.h-nb.y-nb.h;C.move(n,dx,dy)}))}
function distribute(axis){const a=editable().filter(n=>n.kind!=='edge'&&n.kind!=='zone');if(a.length<3)return notify('Select at least three shapes to distribute.');mutate(()=>{const size=axis==='x'?'w':'h';a.sort((p,q)=>p[axis]-q[axis]);const begin=a[0][axis],end=a.at(-1)[axis]+a.at(-1)[size],gap=(end-begin-a.reduce((s,n)=>s+n[size],0))/(a.length-1);let pos=begin;for(const n of a){C.move(n,axis==='x'?pos-n[axis]:0,axis==='y'?pos-n[axis]:0);pos+=n[size]+gap}})}
function sameSize(axis){const list=editable().filter(n=>n.kind==='node'||n.kind==='zone'||n.kind==='text'),ref=find([...S.selected][0]);if(list.length<2||!ref||ref.kind==='edge')return notify('Select two or more shapes; the first selected sets the size.');mutate(()=>list.forEach(n=>{const b=C.box(n);if(axis!=='h'){n.w=ref.w}if(axis!=='w'){n.h=ref.h}const dx=(n.w-b.w)/2;(n.labels||[]).forEach(l=>{if(n.kind==='node')l.x+=dx;if(n.kind==='node'&&l.y>b.y+b.h)l.y+=n.h-b.h})}))}
function order(where){if(!ensureEditable())return;mutate(()=>{const sel=picked(),rest=items().filter(n=>!S.selected.has(n.id));if(where==='front')pg().items=[...rest,...sel];else if(where==='back')pg().items=[...sel,...rest];else{const arr=items(),dir=where==='forward'?1:-1;const idx=arr.map((n,i)=>S.selected.has(n.id)?i:-1).filter(i=>i>=0);if(dir>0)idx.reverse();for(const i of idx){const j=i+dir;if(j<0||j>=arr.length||S.selected.has(arr[j].id))continue;[arr[i],arr[j]]=[arr[j],arr[i]]}}
    if(pg().stack==='doc')for(const n of[...items()].reverse())if(Racks.isItem(n)){const r=Racks.rackOf(n,items());if(r)Racks.stackOver(pg(),n,r)}})}
function wrapInZone(){const list=editable().filter(n=>n.kind!=='edge');if(!list.length)return notify('Select the devices to wrap in a zone.');const b=C.bounds(list,true);mutate(()=>{const z=C.zone('Network zone',grid(b.x-30),grid(b.y-50),grid(b.w+60),grid(b.h+80));z.layer=S.activeLayer;const first=items().findIndex(n=>list.includes(n));items().splice(Math.max(0,first),0,z);select([z.id])});const z=picked()[0];editLabel(z.id,z.labels[0].id)}
function fitZone(){const zones=editable().filter(n=>n.kind==='zone');if(!zones.length)return notify('Select a zone.');mutate(()=>{for(const z of zones){const members=items().filter(n=>n!==z&&n.kind!=='edge'&&n.kind!=='zone'&&C.overlaps(C.box(n),C.box(z)));if(!members.length)continue;const b=C.bounds(members,true),nx=b.x-30,ny=b.y-50,dx=nx-z.x,dy=ny-z.y;z.labels.forEach(l=>{l.x+=dx;l.y+=dy});z.x=nx;z.y=ny;z.w=b.w+60;z.h=b.h+80}})}
function setLayer(id){if(!ensureEditable())return;mutate(()=>picked().forEach(n=>n.layer=id));notify('Moved to layer “'+(S.doc.layers.find(l=>l.id===id)?.name)+'”.')}
function applyPainter(n){const c=S.copiedStyle;if(!c)return;const targets=n.group?items().filter(x=>x.group===n.group):[n];mutate(()=>{for(const t of targets){if(isLocked(t))continue;if(t.kind===c.kind||c.kind==='node'&&t.kind==='node'){for(const[k,v]of Object.entries(c.appearance))t[k]=C.copy(v)}else if(c.appearance.stroke)t.stroke=c.appearance.stroke;if(c.label)t.labels?.forEach(l=>Object.assign(l,C.copy(c.label)))}})}
function copyFormat(){const n=picked()[0];if(!n)return notify('Select a source shape or connector.');const keys=n.kind==='edge'?['stroke','strokeWidth','dash','double','curve','startMarker','endMarker','jumps','linkType','routing']:n.kind==='zone'?['stroke','fill','strokeWidth','dash','style','headerFill']:['stroke','fill','strokeWidth','display','dash'];const appearance={};keys.forEach(k=>{if(n[k]!==undefined)appearance[k]=C.copy(n[k])});const l=S.activeLabel?find(S.activeLabel.owner)?.labels.find(x=>x.id===S.activeLabel.id):n.labels?.[0];S.copiedStyle={kind:n.kind,appearance,label:l?{size:l.size,color:l.color,bold:!!l.bold,italic:!!l.italic,background:!!l.background,font:l.font}:null};return true}
function followLink(url){if(url.startsWith('#page:')){const i=S.doc.pages.findIndex(p=>p.id===url.slice(6));if(i>=0)gotoPage(i);return}if(!C.safeUrl(url))return notify('This link can’t be opened.');window.open(url,'_blank','noopener')}
function gotoPage(i){S.pageIndex=i;clearTransient();S.analysis=null;Constraints.sync(pg(),S.doc);fit();render()}

// ---------- view ----------
// The page plus everything on it (some drawings spill past the sheet).
function drawingBounds(){const ps=C.pageSize(pg()),all=items();if(!all.length)return{x:0,y:0,...ps};const e=C.bounds(all,true),x=Math.min(0,e.x),y=Math.min(0,e.y);return{x,y,w:Math.max(ps.w,e.x+e.w)-x,h:Math.max(ps.h,e.y+e.h)-y}}
function fit(selection=false){const svg=$('canvas'),cw=svg.clientWidth||900,ch=svg.clientHeight||600;const b=selection&&S.selected.size?C.bounds(picked(),true):drawingBounds();const pad=selection?60:30,z=Math.min(cw/(b.w+pad*2),ch/(b.h+pad*2));S.view.zoom=Math.max(ZOOM.min,Math.min(selection?16:8,z));S.view.x=b.x+b.w/2-cw/2/S.view.zoom;S.view.y=b.y+b.h/2-ch/2/S.view.zoom;render()}
// 2 % to 6400 %: far enough out for a campus, close enough in to read a single port on a vendor faceplate
const ZOOM={min:.02,max:64};
function zoomAt(factor,p=null){if(!(factor>0)||!Number.isFinite(factor))return;const svg=$('canvas'),cw=svg.clientWidth,ch=svg.clientHeight;if(!p?.every(Number.isFinite))p=[S.view.x+cw/2/S.view.zoom,S.view.y+ch/2/S.view.zoom];const z=Math.max(ZOOM.min,Math.min(ZOOM.max,S.view.zoom*factor)),k=S.view.zoom/z;S.view.x=p[0]-(p[0]-S.view.x)*k;S.view.y=p[1]-(p[1]-S.view.y)*k;S.view.zoom=z;clampView();showZoom();render('page');render('overlay')}
// Panning stays near the drawing. While all of it fits in the window it can move about but not leave; zoomed in,
// scrolling stops a margin (up to 300 px) past its edges, so nobody gets lost in empty canvas.
function clampView(){const svg=$('canvas'),cw=svg.clientWidth,ch=svg.clientHeight,z=S.view.zoom;if(!cw||!ch||!(z>0))return;const b=drawingBounds(),
  lim=(v,lo,len,size,m)=>{const a=lo-m,c=lo+len+m-size;return Number.isFinite(v)?Math.min(Math.max(a,c),Math.max(Math.min(a,c),v)):(a+c)/2};
  S.view.x=lim(S.view.x,b.x,b.w,cw/z,Math.min(300,cw*.3)/z);S.view.y=lim(S.view.y,b.y,b.h,ch/z,Math.min(300,ch*.3)/z)}
function setZoom(z){zoomAt(z/S.view.zoom)}
function updateCursorReadout(p){const e=$('cursorPos');if(e)e.textContent=`${(p[0]/C.PX).toFixed(1)} , ${(p[1]/C.PX).toFixed(1)} mm`}

// ---------- menus ----------
// A menu taller than the window scrolls, so its last items can be reached; its flyouts then sit on the window (flyTo).
function showMenu(menu,x,y){menu.hidden=false;menu.classList.remove('scroll');if(menu.scrollHeight>menu.clientHeight+1)menu.classList.add('scroll');const r=menu.getBoundingClientRect();menu.style.left=Math.max(4,Math.min(x,innerWidth-r.width-6))+'px';menu.style.top=Math.max(4,Math.min(y,innerHeight-r.height-6))+'px'}
function flyTo(e){const s=e.target.closest?.('.sub'),m=e.currentTarget;if(!s||!m.classList.contains('scroll'))return;const f=s.querySelector(':scope>.submenu');if(!f)return;const r=s.getBoundingClientRect(),b=f.getBoundingClientRect();f.style.left=(r.right+b.width>innerWidth-4?Math.max(4,r.left-b.width):r.right)+'px';f.style.top=Math.max(4,Math.min(r.top-5,innerHeight-b.height-6))+'px'}
function hideMenus(){for(const id of['contextMenu','fileMenu','dropMenu','ribbonPop'])if($(id))$(id).hidden=true}

// ---------- keyboard ----------
function onKey(e){
  const tag=document.activeElement?.tagName;if(['INPUT','TEXTAREA','SELECT'].includes(tag)||document.activeElement?.isContentEditable||document.querySelector('dialog[open]'))return;
  const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
  if(e.key==='F8'){e.preventDefault();ReviewUI.step(e.shiftKey?-1:1);return}
  if(k==='/'&&!mod){e.preventDefault();actions.palette();return}
  if(S.reviewMode&&!mod&&!document.body.classList.contains('presenting')){if(k==='c'||k==='m'){setMode(S.mode==='comment'?'select':'comment');return}if(['delete','backspace','enter','f2','l','z','t','p'].includes(k)||k.startsWith('arrow')&&S.selected.size){e.preventDefault();ReviewUI.blocked();return}}
  if(document.body.classList.contains('presenting')){if(k==='escape')actions.present();else if(['arrowright','pagedown',' '].includes(k))presentStep(1);else if(['arrowleft','pageup'].includes(k))presentStep(-1);return}
  if(e.key==='F1'&&mod){e.preventDefault();actions.toggleRibbon();return}
  if(mod&&e.altKey&&(k==='arrowleft'||k==='arrowright')){e.preventDefault();actions[k==='arrowleft'?'toggleLeft':'toggleRight']();return}
  if(mod&&(k==='.'||e.code==='Period')){e.preventDefault();actions.focusMode();return}
  if(mod&&e.shiftKey&&k==='f'){e.preventDefault();actions.fullscreen();return}
  if(mod){const map={z:()=>e.shiftKey?redo():undo(),y:redo,a:()=>{select(items().filter(n=>itemVisible(n,{doc:S.doc})&&!layerOf(n)?.locked).map(n=>n.id))},d:actions.duplicate,s:()=>e.shiftKey?saveAs():save(),o:actions.open,p:actions.print,g:()=>e.shiftKey?actions.ungroup():actions.group(),f:actions.find,h:actions.find,k:actions.palette,l:()=>e.shiftKey?actions.unlock():actions.lock(),']':()=>order(e.shiftKey?'front':'forward'),'[':()=>order(e.shiftKey?'back':'backward'),'=':()=>zoomAt(1.2),'+':()=>zoomAt(1.2),'-':()=>zoomAt(1/1.2),'0':()=>fit(),'1':()=>setZoom(1),e:actions.exportPng,b:()=>actions.bold(),i:()=>actions.italic()};
    if(map[k]){e.preventDefault();map[k]();return}if(['c','x','v'].includes(k))return;return}
  if(e.code==='Space'){e.preventDefault();if(!S.space){S.space=true;$('canvas').style.cursor='grab'}return}
  if(k==='tab'&&!mod&&!e.altKey){e.preventDefault();Select.tab(e.shiftKey);return}
  if(k==='escape'&&document.body.classList.contains('ribbonPeek')){document.body.classList.remove('ribbonPeek');renderRibbon();return}
  if(k==='escape'){if(S.drag&&S.history.length&&!['box','pan','zone','textbox'].includes(S.drag.kind)){const s=S.history.pop();S.drag=null;restore(s)}S.drag=null;hideMenus();if(S.reviewDraft){S.reviewDraft=null;ReviewUI.draw(true);render();return}if(S.analysis||S.highlights.size||S.filter||S.findMark){S.analysis=null;S.highlights.clear();S.findMark=null;setFilter(null);render();return}setMode('select');S.selected.clear();S.activeLabel=null;S.painter=false;$('printPreview').hidden=true;render();return}
  if(S.mode==='connect'&&S.trace&&k==='backspace'){e.preventDefault();if(S.trace.steps.length)S.trace.points.splice(S.trace.steps.pop());else S.trace=null;render('overlay');return}
  if(k==='enter'&&S.mode==='connect'&&S.trace){finishTrace();return}
  if((k==='enter'||k==='f2')&&S.selected.size===1){e.preventDefault();const n=picked()[0];if(n.kind==='edge')editEdgeLabel(n);else if(n.kind==='table')editCell(n,0,0);else onDoubleClick(e,C.center(n),null,n);return}
  if(['delete','backspace'].includes(k)){e.preventDefault();if(S.segment)actions.deleteSegment();else if(S.bend)actions.deleteBend();else erase();return}
  if(k.startsWith('arrow')&&S.selected.size){e.preventDefault();if(!ensureEditable())return;const s=e.shiftKey?10:1,dx=k==='arrowright'?s:k==='arrowleft'?-s:0,dy=k==='arrowdown'?s:k==='arrowup'?-s:0;if(!S.activeLabel&&!moveSet([...S.selected]).length)return;mutate(()=>{if(S.activeLabel){const l=find(S.activeLabel.owner).labels.find(x=>x.id===S.activeLabel.id);if(l.anchor){l.anchor.dx+=dx;l.anchor.dy+=dy}else{l.x+=dx;l.y+=dy}}else moveSet([...S.selected]).forEach(n=>C.move(n,dx,dy))});return}
  if(e.shiftKey&&k==='!'||e.shiftKey&&e.code==='Digit1'){fit();return}if(e.shiftKey&&(k==='@'||e.code==='Digit2')){fit(true);return}
  const tools={v:'select',c:'connect',z:'zone',t:'text',p:'port',h:'pan'};if(tools[k]&&!e.shiftKey&&!e.altKey){setMode(tools[k]);return}
  if(k==='?'){actions.shortcuts();return}
  if(k==='f'&&!e.shiftKey){fit(S.selected.size>0);return}}

// Double-click on a legend row: restyle every link / device of that type.
function openLegendRow(n,key){Quick.openLegendStyle(n.id,key)}

// Inside a zone, away from its border and heading: where a drag should draw a selection window, not move the zone.
function zoneInterior(z,p){const b=8/S.view.zoom,head=Math.max(26,z.labels?.[0]?z.labels[0].y-z.y+10:26);return p[0]>z.x+b&&p[0]<z.x+z.w-b&&p[1]>z.y+head&&p[1]<z.y+z.h-b}
