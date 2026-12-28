// Version history: earlier states of the drawings kept in this browser, to look at, go back to or open beside the present one.
// A state is kept when a save is about to leave it behind: the one a pause ended with, and one every ten minutes of work. Older ones thin out; named ones stay.
// They live in a database of their own, so nothing here can get in the way of the drawings themselves.
const Versions=(()=>{
const C=Core,GAP=10*6e4,HOUR=36e5,DAY=24*HOUR,MAX=60,BUDGET=150e6;
// ---------- storage: facts about each version apart from the drawing itself, so a list loads no drawings ----------
function idb(){let dbp=null;const db=()=>dbp??=new Promise((res,rej)=>{const r=indexedDB.open('port-network-versions',1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta',{keyPath:'id'}).createIndex('doc','doc');r.result.createObjectStore('data',{keyPath:'id'})};r.onsuccess=()=>res(r.result);r.onerror=()=>{dbp=null;rej(r.error)}});
  const run=async(stores,mode,fn)=>{const d=await db();return new Promise((res,rej)=>{const t=d.transaction(stores,mode),q=fn(...stores.map(s=>t.objectStore(s)));t.oncomplete=()=>res(q?.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||Error('aborted'))})};
  return{metas:doc=>run(['meta'],'readonly',m=>doc==null?m.getAll():m.index('doc').getAll(doc)),data:id=>run(['data'],'readonly',d=>d.get(id)).then(r=>r?.data),
    add:(meta,data)=>run(['meta','data'],'readwrite',(m,d)=>{m.put(meta);d.put({id:meta.id,data})}),put:meta=>run(['meta'],'readwrite',m=>{m.put(meta)}),del:ids=>run(['meta','data'],'readwrite',(m,d)=>{for(const id of ids){m.delete(id);d.delete(id)}})}}
let B=typeof indexedDB==='undefined'?null:idb();
const zip=async t=>typeof CompressionStream==='undefined'?t:new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const unzip=async d=>typeof d==='string'?d:new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
// the time a drawing was last edited is in it, and is no change of its own
const sum=doc=>{const t=JSON.stringify({...doc,meta:{...doc.meta,modified:0}});let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}return t.length+':'+(a>>>0)+':'+(b>>>0)};

// ---------- what to keep ----------
// All from the last two hours, then one an hour for a day, one a day for a month, one a week after that. Returns the ids to let go.
function thin(metas,now){const auto=metas.filter(m=>m.why==='auto').sort((a,b)=>b.at-a.at),seen=new Set(),drop=[];let kept=0;
  for(const m of auto){const age=now-m.at,slot=age<2*HOUR?m.id:age<DAY?'h'+Math.floor(m.at/HOUR):age<30*DAY?'d'+Math.floor(m.at/DAY):'w'+Math.floor(m.at/(7*DAY));if(seen.has(slot)||kept>=MAX)drop.push(m.id);else{seen.add(slot);kept++}}return drop}
// at: when this state was saved, last: the newest version there is. Worth keeping after a pause, or after ten minutes since the last one.
const due=(at,last,now)=>!last||at-last.at>=GAP||at>last.at&&now-at>=GAP;
const newest=new Map();let line=Promise.resolve();const queue=fn=>{const p=line.then(fn);line=p.catch(()=>{});return p};
const list=async doc=>(await B.metas(doc)).sort((a,b)=>b.at-a.at);
async function add(docId,doc,why,label,at,s=sum(doc)){const data=await zip(JSON.stringify(doc)),pages=doc.pages.filter(p=>!p.isBackground);
  const meta={id:C.uid(),doc:docId,at,why,label:label||'',pages:pages.length,objects:doc.pages.reduce((k,p)=>k+p.items.length,0),size:data.byteLength??data.length*2,sum:s};
  try{await B.add(meta,data)}catch(err){if(!full(err)||!await room())throw err;await B.add(meta,data)}
  const was=newest.get(docId);if(!was||at>=was.at)newest.set(docId,meta);return meta}
// Called with the stored drawing a save has just replaced.
function keep(docId,prev,now=Date.now()){if(!B||!prev?.doc?.pages)return Promise.resolve(null);return queue(async()=>{if(!newest.has(docId))newest.set(docId,(await list(docId))[0]||null);
  const last=newest.get(docId),at=Date.parse(prev.modified)||now;if(!due(at,last,now))return null;const s=sum(prev.doc);if(last?.sum===s)return null;
  const m=await add(docId,prev.doc,'auto','',at,s),mine=await list(docId),drop=thin(mine,now),all=(await B.metas()).filter(x=>x.why==='auto'&&!drop.includes(x.id)).sort((a,b)=>a.at-b.at);
  let total=all.reduce((k,x)=>k+x.size,0);while(total>BUDGET&&all.length>1){const x=all.shift();total-=x.size;drop.push(x.id)}if(drop.length)await B.del(drop);return m}).catch(err=>{console.warn('version not kept',err);return null})}
const full=err=>/quota|full/i.test(`${err?.name} ${err?.message}`);
// The browser's storage is full: the older half of the automatic versions makes way for the drawings.
async function room(){if(!B)return false;try{const auto=(await B.metas()).filter(m=>m.why==='auto').sort((a,b)=>a.at-b.at);if(!auto.length)return false;await B.del(auto.slice(0,Math.ceil(auto.length/2)).map(m=>m.id));newest.clear();return true}catch{return false}}
async function drop(docId){if(!B)return;newest.delete(docId);try{const l=await B.metas(docId);if(l.length)await B.del(l.map(m=>m.id))}catch(err){console.warn('versions not removed',err)}}
const now=(docId,doc,why,label)=>queue(()=>add(docId,JSON.parse(JSON.stringify(doc)),why,label,Date.now()));
async function docOf(id){const d=await B.data(id);if(d==null)throw Error('That version is no longer in this browser.');return C.migrate(JSON.parse(await unzip(d)))}

// ---------- what is different ----------
function since(then,cur){const a=Revisions.snapshot(then),b=Revisions.snapshot(cur),ka=Object.keys(a),kb=Object.keys(b);return{added:kb.filter(k=>!(k in a)).length,removed:ka.filter(k=>!(k in b)).length,modified:ka.filter(k=>k in b&&a[k]!==b[k]).length,
  pages:cur.pages.length-then.pages.length,vlans:Revisions.vlanPrint(then)!==Revisions.vlanPrint(cur)}}
function sinceText(d){const l=[[d.added,'added'],[d.modified,'changed'],[d.removed,'removed']].filter(x=>x[0]).map(([k,w])=>`${k} ${w}`);if(d.pages)l.push(`${Math.abs(d.pages)} page${Math.abs(d.pages)===1?'':'s'} ${d.pages>0?'more':'fewer'}`);if(d.vlans)l.push('VLAN registry changed');return l.length?'Since then: '+l.join(', ')+'.':'No difference in the drawing’s content.'}

// ---------- the dialog ----------
const time=t=>new Date(t).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}),dayKey=t=>new Date(t).toDateString();
const day=(t,n=Date.now())=>dayKey(t)===dayKey(n)?'Today':dayKey(t)===dayKey(n-DAY)?'Yesterday':new Date(t).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});
// `dated` is for names that are kept: "Today" would be wrong tomorrow
const when=t=>`${day(t)} ${time(t)}`,dated=t=>`${new Date(t).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})} ${time(t)}`,what=m=>m.label||(m.why==='auto'?'Saved automatically':'Version');
const rows=(l,sel)=>{let last='';return l.map(m=>{const d=day(m.at),head=d===last?'':`<h4>${html(d)}</h4>`;last=d;return`${head}<button class="verRow${m.id===sel?' active':''}" data-ver="${html(m.id)}"><b>${html(time(m.at))}</b><span>${m.why==='named'?'★ ':''}${html(what(m))}</span><small>${m.objects} objects</small></button>`}).join('')};
async function open(){
  if(!B)return notify('This browser has no storage for versions. Use File ▸ Save to keep copies.');
  if(S.prefs.workspace===false)notify('Auto-save in this browser is off, so no new versions are kept. Turn it on in File ▸ My drawings.',6000);
  await Workspace.flush();await line;const docId=S.docId,cur=C.copy(S.doc);let l=await list(docId),sel=null,seen=null,page=0,ask=0;
  const d=openDialog('Version history',`<p class="muted">Earlier states of <b>${html(S.doc.name)}</b>, kept in this browser as you work: about one every ten minutes, fewer as they get older. Versions you name stay until you delete them.</p>
    <div class="verBox"><div class="verList" id="verList"></div><div class="verView" id="verView"></div></div>
    <footer><button data-ver-now>Name the present state…</button><span class="spacer"></span><button data-close>Close</button></footer>`,{wide:true});
  const alive=()=>d.open&&$('verList'),draw=()=>{if(!alive())return;$('verList').innerHTML=l.length?rows(l,sel):'<p class="muted pad">No earlier versions yet. They appear here as you work on the drawing.</p>'};
  const view=()=>{const v=$('verView');if(!v)return;const m=l.find(x=>x.id===sel);if(!m||!seen){v.innerHTML=l.length?'<p class="muted pad">Choose a version to see it.</p>':'';return}
    const ps=seen.pages.filter(p=>!p.isBackground);page=Math.min(page,ps.length-1);
    v.innerHTML=`<div class="verHead"><b>${html(when(m.at))}</b><span class="muted">${html(what(m))} · ${html(sinceText(since(seen,cur)))}</span>${ps.length>1?`<select id="verPage">${ps.map((p,i)=>`<option value="${i}"${i===page?' selected':''}>${html(p.name)}</option>`).join('')}</select>`:''}</div><div class="verPic"></div>
      <div class="verBtns"><button class="primary" data-ver-back>Go back to this version</button><button data-ver-open>Open as a copy</button><button data-ver-name>${m.why==='named'?'Rename…':'Name it…'}</button><button data-ver-del>Delete</button></div>`;
    if(ps[page])try{v.querySelector('.verPic').append(thumbnail(seen,ps[page],560,360))}catch(err){console.warn('preview',err)}};
  const pick=async id=>{sel=id;seen=null;draw();view();const mine=++ask;try{const doc=await docOf(id);Packs.installDoc(doc);if(mine!==ask||!alive())return;seen=doc;view()}catch(err){if(mine===ask&&$('verView'))$('verView').innerHTML=`<p class="muted pad">This version could not be read: ${html(err.message)}</p>`}};
  draw();view();if(l[0])pick(l[0].id);
  d.onchange=e=>{if(e.target.id==='verPage'){page=+e.target.value;view()}};
  d.onclick=async e=>{const t=e.target,m=l.find(x=>x.id===sel);if(t.closest('[data-close]'))return closeDialog();const row=t.closest('[data-ver]');if(row)return pick(row.dataset.ver);
    if(t.closest('[data-ver-now]')){const label=await askText('Name this version',{label:'Name',value:'',ok:'Keep it',hint:'For example “Sent to the client” or “Before the redesign”.'});if(label===null)return;const v=await now(docId,Packs.embedUsed(cur),'named',label.trim()||'Named version').catch(err=>{notify('The version could not be kept: '+err.message,6000)});if(!v)return;l=await list(docId);pick(v.id);return}
    if(!m)return;
    if(t.closest('[data-ver-name]')){const label=await askText('Name this version',{label:'Name',value:m.label,ok:'Save'});if(!label?.trim())return;m.label=label.trim();m.why='named';await B.put(m);draw();view();return}
    if(t.closest('[data-ver-del]')){if(!await askYes('Only this version goes. The drawing and its other versions stay.',{title:`Delete the version of ${when(m.at)}?`,ok:'Delete',danger:true}))return;await B.del([m.id]);newest.delete(docId);l=l.filter(x=>x!==m);sel=null;draw();view();if(l[0])pick(l[0].id);return}
    if(!seen)return;
    if(t.closest('[data-ver-open]')){closeDialog();const c=C.copy(seen);c.name=`${S.doc.name} (${dated(m.at)})`;loadDocument(c);changed();notify(`Opened as a drawing of its own, “${c.name}”. The present one is in File ▸ My drawings.`,6000);return}
    if(t.closest('[data-ver-back]')){closeDialog();await goBack(m,seen)}}}
// The present state is kept first, and it is one undo step.
async function goBack(m,doc){if(S.reviewMode){ReviewUI.blocked();return}const id=S.docId;try{await now(id,Packs.embedUsed(S.doc),'back',`Before going back to ${dated(m.at)}`)}catch(err){if(!await askYes('The present state could not be kept as a version first: '+err.message+' Undo still brings it back until you close this tab.',{title:'Go back anyway?',ok:'Go back'}))return}
  const c=C.copy(doc);c.name=S.doc.name;loadDocument(c,{id,handle:S.fileHandle});changed();Workspace.saveCurrent(true);notify(`Back to the version of ${when(m.at)}. Undo returns; the state you left is in Version history too.`,7000)}
return{keep,room,full,drop,now,list,docOf,open,goBack,since,sinceText,_:{thin,due,sum,dated,use:b=>{B=b;newest.clear()},settled:()=>line,GAP,MAX}};
})();
