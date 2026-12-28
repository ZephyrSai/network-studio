// Network analysis on the drawn topology: resilience (SPOF), path trace, stream traffic & link utilisation,
// PoE budgets, CCTV storage, rack capacity, IP plan, design-rule checks and reports (inventory, cables, BOM).
const Analysis=(()=>{
const C=Core;
// Only a name with {{fields}} in it needs the page's context, and building that for every item adds up on a large drawing: it's kept for the rest of this task.
let ctxMemo=null;const ctxOf=n=>{const p=pageOfItem(n)||pg();if(ctxMemo?.p===p&&ctxMemo.doc===S.doc&&ctxMemo.len===p.items.length)return ctxMemo.ctx;const ctx=makeCtx(p);ctxMemo={p,doc:S.doc,len:p.items.length,ctx};queueMicrotask(()=>{ctxMemo=null});return ctx};
const nameOf=n=>{if(!n)return'';const l=n.labels?.[0];const t=l?String(l.text??'').includes('{{')?resolveLabel(n,l,ctxOf(n)):l.text??'':'';return String(t||n.data?.hostname||(n.kind==='zone'?'Zone':Shapes.nameOf(n.type))||n.kind||'').replace(/\n/g,' ')};
const pageOfItem=n=>S.doc.pages.find(p=>p.items.includes(n));
const tier=n=>Stencils?.shapes?.[n.type]?.tier??(Shapes.rackItems[n.type]?3:5);
const DEFAULT_POE={camera:6.5,bulletcamera:8,domecamera:7,turretcamera:8,fisheyecamera:10,multicamera:25,doorcontroller:13,cardreader:5,biometric:12,ptzcamera:25,anpr:12,thermal:12,wap:15,ipphone:5,accesscontrol:8,intercom:10,sensor:3,iotgateway:8,display:25,thinclient:12};
const RECORDER=new Set(['nvr','rk-nvr']),STORE=new Set(['storage','rk-storage','nas']),SERVER=new Set(['server','rackserver','appserver','vm','rk-server','rk-server2']);
// End devices use the network, they don't carry it: a server with two network cards is not a way from one switch to the other.
const END=new Set(['server','rackserver','blade','storage','nas','database','webserver','mailserver','fileserver','appserver','dnsserver','backup','workstation','laptop','thinclient','printer','display','kiosk','videowall','nvr','rk-server','rk-server2','rk-blade','rk-storage','rk-nvr',...C.CAMERAS]);
const num=(n,k)=>C.amount(k,n?.data?.[k]),qty=n=>C.countOf(n),OUT=/^(to remove|spare)$/i,out=n=>OUT.test(String(n.data?.status??'').trim());
// A rack unit linked to a device on a page is that device, drawn a second time.
const linkedTo=(a,b)=>a===b||a.ref===b.id||b.ref===a.id||!!a.ref&&a.ref===b.ref;

// live: the network in service. Devices and links marked “To remove” or “Spare” are left out, and a VPN counts only where nothing else is drawn between its ends (it runs over that line, it isn't another one).
function graph(page,live=false){
  const nodes=page.items.filter(n=>n.kind==='node'&&(Shapes.isDevice(n)||Shapes.kindOf(n.type)==='basic')&&!(live&&out(n))),adj=new Map(nodes.map(n=>[n.id,[]])),edges=[],tunnels=[];
  const add=e=>{edges.push(e);adj.get(e.from.node).push({to:e.to.node,edge:e});adj.get(e.to.node).push({to:e.from.node,edge:e})};
  for(const e of page.items)if(e.kind==='edge'&&e.from&&e.to&&adj.has(e.from.node)&&adj.has(e.to.node)&&e.from.node!==e.to.node&&!(e.linkType==='power'||e.linkType==='logical')){if(live&&out(e))continue;if(live&&e.linkType==='vpn')tunnels.push(e);else add(e)}
  if(tunnels.length){const part=new Map();for(const n of nodes){if(part.has(n.id))continue;const q=[n.id];part.set(n.id,n.id);for(let i=0;i<q.length;i++)for(const{to}of adj.get(q[i]))if(!part.has(to)){part.set(to,n.id);q.push(to)}}for(const e of tunnels)if(part.get(e.from.node)!==part.get(e.to.node))add(e)}
  return{nodes,byId:new Map(nodes.map(n=>[n.id,n])),adj,edges}}
// The innermost zone around an item (that passes ok, when given). zoner() reads the page's zones once, for many items.
function zoner(page){const zs=page.items.filter(z=>z.kind==='zone').map(z=>({z,b:C.box(z),a:z.w*z.h})).sort((p,q)=>p.a-q.a);return(n,ok)=>{const c=C.center(n),pt={x:c[0],y:c[1],w:0,h:0};for(const{z,b}of zs)if(z!==n&&C.inside(pt,b)&&(!ok||ok(z)))return z;return null}}
const zoneOf=(n,page,ok)=>zoner(page)(n,ok),hasSubnet=z=>C.cidrs(z.data?.subnet).length>0;
const zoneName=z=>z?(resolveLabel(z,z.labels?.[0]||{text:''})||'Zone').replace(/\n/g,' '):'';

// ---------- resilience: articulation points & bridges (Tarjan, without recursion: a long chain must not run out of stack) ----------
// cut: how many devices lose the rest of the network, i.e. everything outside the largest part that is left; a device left on its own is cut off
// too, and “PCs ×12” is twelve of those, not a part of twelve. lost names them when they are few.
function spof(page){
  const G=graph(page,true),disc=new Map(),low=new Map(),size=new Map(),heads=new Map(),span=new Map(),nodes=[],bridges=[],seq=[];
  const weigh=id=>{const n=G.byId.get(id);return Shapes.isDevice(n)?qty(n):0},open=id=>{disc.set(id,seq.length);low.set(id,seq.length);seq.push(id);size.set(id,weigh(id));heads.set(id,weigh(id)?1:0)};
  for(const root of G.nodes){if(disc.has(root.id))continue;const start=seq.length,parts=new Map(),found=[],stack=[{u:root.id,via:null,i:0}];open(root.id);
    while(stack.length){const f=stack.at(-1),near=G.adj.get(f.u);
      if(f.i<near.length){const{to,edge}=near[f.i++];if(edge===f.via)continue;if(disc.has(to))low.set(f.u,Math.min(low.get(f.u),disc.get(to)));else{open(to);stack.push({u:to,via:edge,i:0})}continue}
      stack.pop();span.set(f.u,seq.length);const p=stack.at(-1);if(!p)break;
      low.set(p.u,Math.min(low.get(p.u),low.get(f.u)));size.set(p.u,size.get(p.u)+size.get(f.u));heads.set(p.u,heads.get(p.u)+heads.get(f.u));
      if(low.get(f.u)>disc.get(p.u))found.push({edge:f.via,side:f.u});
      if(low.get(f.u)>=disc.get(p.u)){if(!parts.has(p.u))parts.set(p.u,[]);parts.get(p.u).push(f.u)}}
    const total=size.get(root.id),end=seq.length;
    for(const{edge,side}of found)bridges.push({edge,below:Math.min(size.get(side),total-size.get(side))});
    for(const[u,below]of parts){if(tier(G.byId.get(u))>4)continue;const sum=m=>below.reduce((s,id)=>s+m.get(id),0),all=[...below.map(id=>({id,n:size.get(id),k:heads.get(id)})),{id:null,n:total-weigh(u)-sum(size),k:heads.get(root.id)-(weigh(u)?1:0)-sum(heads)}].filter(x=>x.n>0);if(all.length<2)continue;
      const joined=all.filter(x=>x.k>1),keep=joined.length?joined.reduce((a,b)=>b.n>a.n?b:a):{n:0},cut=all.reduce((s,x)=>s+x.n,0)-keep.n,lost=[];
      if(cut<=2){const under=i=>below.find(id=>i>=disc.get(id)&&i<span.get(id))??null;for(let i=start;i<end;i++)if(seq[i]!==u&&under(i)!==keep.id&&weigh(seq[i]))lost.push(seq[i])}
      nodes.push({id:u,cut,lost})}}
  nodes.sort((a,b)=>b.cut-a.cut);
  const crit=bridges.filter(b=>{const a=G.byId.get(b.edge.from.node),c=G.byId.get(b.edge.to.node);return Math.min(G.adj.get(a.id).length,G.adj.get(c.id).length)>1&&tier(a)<=4&&tier(c)<=4});
  return{nodes,bridges:crit,graph:G}}

// ---------- path trace ----------
// Fewest hops from a to b, not through end devices unless any allows it; noN / noE are nodes and links to stay clear of.
function shortest(G,a,b,{any=false,noN,noE}={}){if(!G.adj.has(a)||!G.adj.has(b))return null;const prev=new Map([[a,null]]),q=[a];
  for(let i=0;i<q.length&&!prev.has(b);i++){const u=q[i];if(!any&&u!==a&&END.has(G.byId.get(u).type))continue;for(const{to,edge}of G.adj.get(u))if(!prev.has(to)&&!noN?.has(to)&&!noE?.has(edge.id)){prev.set(to,{u,edge});q.push(to)}}
  if(!prev.has(b))return null;const nodes=[b],edges=[];for(let p=prev.get(b);p;p=prev.get(p.u)){edges.push(p.edge.id);nodes.push(p.u)}return{nodes:nodes.reverse(),edges:edges.reverse()}}
const route=(G,a,b)=>shortest(G,a,b)||shortest(G,a,b,{any:true});
function path(page,a,b){return route(graph(page,true),a,b)||route(graph(page),a,b)}
// The shortest routes without loops, shortest first (Yen): each one leaves the ones before it at a different point. Two cables side by side are two routes.
function allPaths(G,a,b,limit=4){const any=!shortest(G,a,b),first=shortest(G,a,b,{any});if(!first)return[];const got=[first],more=[],seen=new Set([first.edges.join()]);
  while(got.length<limit){const last=got.at(-1);for(let i=0;i<last.edges.length;i++){const head=last.edges.slice(0,i),noE=new Set(got.filter(p=>head.every((e,k)=>p.edges[k]===e)).map(p=>p.edges[i])),s=shortest(G,last.nodes[i],b,{any,noE,noN:new Set(last.nodes.slice(0,i))});if(!s)continue;const p={nodes:[...last.nodes.slice(0,i),...s.nodes],edges:[...head,...s.edges]},k=p.edges.join();if(!seen.has(k)){seen.add(k);more.push(p)}}
    if(!more.length)break;more.sort((x,y)=>x.edges.length-y.edges.length);got.push(more.shift())}
  return got.map(p=>p.edges)}
// The path between two devices and how many other ways there are in the network in service (counted up to 3).
function trace(page,a,b){const p=path(page,a,b);return p&&{...p,others:Math.max(0,allPaths(graph(page,true),a,b,4).length-1)}}

// ---------- traffic: camera / stream flows to recorders ----------
function capacity(e){return Shapes.speedMbps(e.data?.speed)||Shapes.speedMbps(Shapes.linkTypes[e.linkType]?.speed)||null}
// What records: an NVR, or storage and servers that say so (name, role, or a retention on storage). A plain NAS stands in only when the page has nothing else.
function recordersOf(nodes){const says=n=>/vms|nvr|record/i.test(n.data?.role||'')||STORE.has(n.type)&&(num(n,'retention')>0||/\b(nvr|dvr|vms|cctv|record|surveil|video)/i.test(nameOf(n)))||SERVER.has(n.type)&&/\b(nvr|dvr|record)/i.test(nameOf(n)),list=nodes.filter(n=>RECORDER.has(n.type)||says(n));return list.length?list:nodes.filter(n=>n.type==='nas')}
function traffic(page){
  const G=graph(page,true),loads=new Map(),flows=[],lost=[],recorders=recordersOf(G.nodes),isRec=new Set(recorders.map(n=>n.id)),used=new Map(),trees=new Map(),same=(a,b)=>!!a&&String(a).trim().toLowerCase()===String(b).trim().toLowerCase();
  // every device's next step towards a recorder, worked out once per recorder
  const tree=(r,any)=>{const k=r.id+any;if(trees.has(k))return trees.get(k);const t=new Map([[r.id,{hops:0}]]),q=[r.id];for(let i=0;i<q.length;i++){const u=q[i];if(!any&&u!==r.id&&END.has(G.byId.get(u).type))continue;for(const{to,edge}of G.adj.get(u))if(!t.has(to)){t.set(to,{hops:t.get(u).hops+1,next:u,edge});q.push(to)}}trees.set(k,t);return t};
  const reach=(src,list)=>{for(const any of[false,true]){const got=list.map(r=>({r,t:tree(r,any)})).filter(x=>x.t.has(src.id));if(got.length)return got}return[]};
  for(const src of G.nodes){if(isRec.has(src.id))continue;const each=num(src,'bitrate')??(C.CAMERAS.includes(src.type)?Cctv.est(src.data)??(C.amount('bitrate',S.doc.display?.defaultBitrate||4)||0):0);if(!(each>0))continue;const cams=qty(src),mbps=each*cams,want=String(src.data?.streamTo??'').trim();
    // the recorder it is set to use, else the nearest; between equally near ones, the one with the least on it for its disk
    const named=want?G.nodes.filter(n=>same(n.data?.hostname,want)||same(nameOf(n),want)):[],near=reach(src,want?named:recorders),min=Math.min(...near.map(x=>x.t.get(src.id).hops)),pick=near.filter(x=>x.t.get(src.id).hops===min),disks=pick.every(x=>num(x.r,'storageTB')>0),full=x=>(used.get(x.r.id)||0)/(disks?num(x.r,'storageTB'):1);
    if(!pick.length){lost.push({src,cams,mbps,want});continue}
    const{r,t}=pick.reduce((a,b)=>full(b)<full(a)?b:a),edges=[];used.set(r.id,(used.get(r.id)||0)+mbps);for(let s=t.get(src.id);s.edge;s=t.get(s.next)){edges.push(s.edge.id);loads.set(s.edge.id,(loads.get(s.edge.id)||0)+mbps)}flows.push({src,dst:r,cams,mbps,edges})}
  const map=new Map(),edge=new Map(G.edges.map(e=>[e.id,e]));for(const[id,mbps]of loads){const cap=capacity(edge.get(id)),pct=cap?mbps/cap*100:null;map.set(id,{mbps,cap,pct,color:pct==null?'#2563eb':pct>=80?'#dc2626':pct>=50?'#d97706':'#16a34a',text:(mbps>=1000?(mbps/1000).toFixed(2)+' Gb/s':Math.round(mbps)+' Mb/s')+(pct!=null?` · ${Math.round(pct)}%`:'')})}
  const perRec=new Map();for(const f of flows){const r=perRec.get(f.dst.id)||{rec:f.dst,cams:0,mbps:0,kept:0};r.cams+=f.cams;r.mbps+=f.mbps;r.kept+=f.mbps*Cctv.hours(f.src.data?.recHours)/24;perRec.set(f.dst.id,r)}
  return{loads:map,flows,lost,recorders:[...perRec.values()]}}
const storageTB=Cctv.storageTB;
// What a recorder has to hold: every camera's stream for the hours a day it records.
const holds=r=>{const days=num(r.rec,'retention')||30,have=num(r.rec,'storageTB')||null,need=storageTB(r.kept,days);return{days,have,need,short:have&&have<need?need-have:0}};

// ---------- PoE budget ----------
// Power reaches a device over copper, straight or through patch panels. Each device draws once however many cables it has; “×24” draws 24 times.
const NO_POE=new Set(['fiber10','fiber100','wan','internet','vpn','wireless','serial','fieldbus','stack']),FIBRE=/fib(er|re)|\bom[1-5]\b|\bos[12]\b|\b[sm]mf?\b|\bdac\b/i,PANEL=new Set(['patchpanel','rk-patch']);
function poe(page){const G=graph(page,true),rows=new Map(),open=new Map(),carries=e=>!NO_POE.has(e.linkType)&&!FIBRE.test(e.data?.media||'');
  const draw=n=>num(n,'poeDraw')??(C.POE_LOADS.includes(n.type)?DEFAULT_POE[n.type]??DEFAULT_POE.camera:0);
  // the panel port a cable is on, when the drawing says
  const portAt=(e,n)=>{const from=e.from.node===n.id,r=from?e.from:e.to,p=r.port&&n.ports?.find(q=>q.id===r.port),s=String((from?e.fromIf:e.toIf)||'').trim()||(p&&!/^(top|right|bottom|left|edge \d+|port \d+)$/i.test(p.name)?p.name:'');return s.toLowerCase().replace(/\s+/g,'')};
  for(const sw of G.nodes){const budget=num(sw,'poeBudget')||null;if(!C.SWITCHES.includes(sw.type)&&!budget)continue;const row={sw,count:0,draw:0,budget,loads:[]};rows.set(sw.id,row);const got=new Set(),panels=new Set();
    const visit=(u,edge,sure)=>{const n=G.byId.get(u);if(PANEL.has(n.type)){const at=portAt(edge,n),k=u+'|'+(at||'');if(panels.has(k))return;panels.add(k);const on=G.adj.get(u).filter(x=>x.edge!==edge&&x.to!==sw.id&&carries(x.edge)),same=at?on.filter(x=>portAt(x.edge,n)===at):[];
        for(const x of same.length?same:on.filter(x=>!portAt(x.edge,n)||!at))visit(x.to,x.edge,sure&&!!same.length);return}
      if(got.has(u)||!(draw(n)>0)||tier(n)<tier(sw))return;got.add(u);if(sure)take(row,n);else{if(!open.has(u))open.set(u,[]);open.get(u).push(row)}};
    for(const{to,edge}of G.adj.get(sw.id))if(carries(edge))visit(to,edge,true)}
  function take(row,n){const k=qty(n);row.draw+=draw(n)*k;row.count+=k;row.loads.push(n)}
  // behind a panel that several switches share, with no port numbers to tell them apart: on the one with the most power left
  for(const[id,list]of open){const n=G.byId.get(id),can=list.some(r=>r.budget)?list.filter(r=>r.budget):list;if(can.some(r=>r.loads.includes(n)))continue;take(can.reduce((a,b)=>(b.budget||0)-b.draw>(a.budget||0)-a.draw?b:a),n)}
  return[...rows.values()].filter(r=>r.count||r.budget).map(r=>({...r,pct:r.budget?r.draw/r.budget*100:null}))}

// Twisted pair by what the media says, else by a link type that is copper unless told otherwise.
const COPPER=/\bcat\s*\.?\s*[5-8]|\b[usf]\/?[uf]?tp\b|copper|rj-?45|twisted/i;
const isCopper=e=>!FIBRE.test(e.data?.media||'')&&(COPPER.test(e.data?.media||'')||['eth','mgmt','ha'].includes(e.linkType));
// Ethernet over copper reaches 100 m, and 10G over Cat 6 (not 6A) 55 m.
function reach(e){if(!isCopper(e))return null;const each=Shapes.speedMbps(String(e.data?.speed||'').replace(/^\s*\d+\s*[x×*]\s*(?=\d)/,''));return each>=10000&&/\bcat\s*\.?\s*6(?!\s*a|\d)/i.test(e.data?.media||'')?{max:55,why:'10G over Cat 6 reaches 55 m; Cat 6A reaches 100 m'}:{max:100,why:'Ethernet over copper reaches 100 m; use fibre or a switch on the way'}}
const metres=e=>{const v=num(e,'length');return v>0?v:null},mText=v=>+v.toFixed(1)+' m';

// ---------- racks ----------
function racks(page){return page.items.filter(n=>n.type==='rack').map(r=>{const eq=Racks.contents(r,page.items),extras=Racks.extras(r,page.items),used=Racks.occupied(r,page.items).size,power=eq.reduce((s,n)=>s+(num(n,'power')||0),0);
  const overlaps=[];for(let i=0;i<eq.length;i++)for(let j=i+1;j<eq.length;j++){const a=C.box(eq[i]),b=C.box(eq[j]);if(a.y<b.y+b.h-1&&a.y+a.h>b.y+1&&Racks.seatsClash(Racks.seatOf(r,eq[i]),Racks.seatOf(r,eq[j])))overlaps.push([eq[i],eq[j]])}
  // 0U PDUs sharing U on one side, more than one roof fan tray, and 0U items standing on the rack but not mounted
  const at=extras.map(n=>({n,...Racks.where(r,n)})),sideOverlaps=[];for(let i=0;i<at.length;i++)for(let j=i+1;j<at.length;j++){const a=at[i],b=at[j];if((a.mount==='left'||a.mount==='right')&&a.mount===b.mount&&a.u<b.u+b.h&&b.u<a.u+a.h)sideOverlaps.push([a.n,b.n,a.mount])}
  return{rack:r,units:r.units||42,used,free:(r.units||42)-used,power,eq:eq.sort((a,b)=>Shapes.rackU(r,b)-Shapes.rackU(r,a)),overlaps,extras,sideOverlaps,trays:at.filter(x=>x.mount==='roof').map(x=>x.n),loose:at.filter(x=>x.mount==='loose').map(x=>x.n)}})}

// ---------- IP plan ----------
// Every address the drawing uses: device and management addresses on all pages, wherever they are drawn, and the gateways.
function taken(doc){const used=new Set(),add=s=>{for(const ip of C.ipsIn(s))used.add(C.ip2int(ip))};for(const p of doc.pages)for(const n of p.items){if(n.kind==='zone')add(n.data?.gateway);else if(n.kind==='node'){add(n.data?.ip);add(n.data?.mgmtIp)}}for(const v of doc.vlans||[])add(v.gateway);return used}
const freeIn=(c,used)=>{for(let v=c.first,k=0;v<=c.last&&k<65536;v++,k++)if(!used.has(v))return v;return null},ipText=v=>v==null?null:C.int2ip(v);
const usage=(c,used)=>{let k=0;for(const v of used)if(C.inCidr(v,c))k++;return{used:k,next:ipText(freeIn(c,used))}};
function ipPlan(doc){const used=taken(doc),rows=[];for(const p of doc.pages)for(const z of p.items)if(z.kind==='zone')for(const c of C.cidrs(z.data?.subnet))rows.push({page:p,zone:z,cidr:c,...usage(c,used),vlan:z.data.vlan||''});return rows}
// One free address of each kind these subnets offer: IPv4 first, then IPv6. used: what is taken, added to here.
function freeOf(cs,used){const out=[];for(const v6 of[false,true])for(const c of cs){if(!!c.v6!==v6)continue;const v=freeIn(c,used);if(v!=null){used.add(v);out.push({v6,ip:C.int2ip(v)});break}}return out}
// From the innermost zone around the device that has a subnet, else its VLAN's subnet. One of each kind where the subnet has both.
function nextFreeIp(n,page){const z=zoneOf(n,page,hasSubnet),cs=C.cidrs(z?z.data.subnet:(S.doc.vlans||[]).find(v=>String(v.id)===String(n.data?.vlan??'').trim())?.subnet);return cs.length?freeOf(cs,taken(S.doc)).map(x=>x.ip).join(', ')||null:null}
// Addresses for a zone's devices that lack one (of a kind the zone has a subnet for): network gear first, then by position. ip: the field's new value, left: how many the subnet had no room for.
function assignPlan(z,page){const cs=C.cidrs(z.data?.subnet),at=zoner(page),rank=n=>Stencils.shapes[n.type]?.tier??5,used=taken(S.doc),picks=[];if(!cs.length)return{picks,left:0};
  const wants=n=>{const have=C.ipsIn(n.data?.ip).map(ip=>C.ip2int(ip)).filter(v=>!C.linkLocal(v));return[false,true].filter(v6=>cs.some(c=>!!c.v6===v6)&&!have.some(v=>(typeof v==='bigint')===v6))};let left=0;
  const list=page.items.filter(n=>n.kind==='node'&&Shapes.isDevice(n)&&!n.ref&&wants(n).length&&at(n,hasSubnet)===z).sort((a,b)=>rank(a)-rank(b)||a.y-b.y||a.x-b.x);
  for(const n of list){const want=wants(n),got=freeOf(cs.filter(c=>want.includes(!!c.v6)),used).map(x=>x.ip);if(got.length<want.length)left++;if(got.length)picks.push({n,ip:[...(C.ipsIn(n.data?.ip).length?[String(n.data.ip).trim()]:[]),...got].join(', '),added:got.length})}return{picks,left}}

// ---------- design-rule check ----------
function check(doc){
  const issues=[],add=(severity,page,ids,message,rule,sub)=>issues.push({severity,page:doc.pages.indexOf(page),ids:[].concat(ids).filter(Boolean),message,rule,sub});
  const hostnames=new Map(),ips=new Map(),seenSubnets=[];
  for(const page of doc.pages){if(page.isBackground)continue;const byId=new Map(page.items.map(n=>[n.id,n])),G=graph(page),at=zoner(page);
    for(const n of page.items){
      // loose ends, self-connections and content off the page are Checks rules (with fixes)
      if(n.kind==='edge')for(const k of['from','to'])if(n[k]&&!Conn.resolveEnd(n,k,byId))add('error',page,n.id,'Connector is attached to a device or port that no longer exists.','broken',k);
      if(n.kind==='edge'){const m=metres(n),r=m&&reach(n);if(r&&m>r.max){const end=k=>n[k]&&byId.get(n[k].node),a=end('from'),b=end('to');add('warning',page,n.id,`${a&&b?`The cable from “${nameOf(a)}” to “${nameOf(b)}”`:'A cable'} is ${mText(m)} long. ${r.why}.`,'length')}}
      if(n.kind!=='node'||!Shapes.isDevice(n))continue;
      const nm=nameOf(n),h=(n.data?.hostname||'').trim();
      if(h){const k=h.toLowerCase();const o=hostnames.get(k);if(!o)hostnames.set(k,n);else if(!linkedTo(n,o))add('error',page,[n.id,o.id],`Duplicate hostname “${h}”.`,'duphost');if(/\s/.test(h))add('info',page,n.id,`Hostname “${h}” contains spaces.`,'hostfmt')}
      for(const field of['ip','mgmtIp']){const raw=n.data?.[field];if(!raw)continue;const found=C.ipsIn(raw);if(!found.length)add('error',page,n.id,`“${nm}”: “${raw}” is not a valid IP address.`,'ipfmt',field);for(const ip of found){const v=C.ip2int(ip),v6=typeof v==='bigint';if(C.linkLocal(v))continue;const o=ips.get(v);if(!o)ips.set(v,n);else if(!linkedTo(n,o))add('error',page,[n.id,o.id],`Duplicate IP address ${ip} (${nm} and ${nameOf(o)}).`,'dupip',ip);
        const z=at(n,hasSubnet),cs=C.cidrs(z?.data?.subnet).filter(c=>!!c.v6===v6);if(cs.length&&field==='ip'){const c=cs.find(c=>C.inCidr(v,c)),dv=n.data?.vlan!=null&&n.data.vlan!==''&&(doc.vlans||[]).find(x=>String(x.id)===String(n.data.vlan)),dc=C.cidrs(dv?.subnet).some(d=>C.inCidr(v,d));if(!c){if(!dc)add('warning',page,n.id,`${nm}: ${ip} is outside zone “${zoneName(z)}” subnet ${cs.map(c=>c.text).join(' and ')}${dv?` and VLAN ${dv.id} subnet ${dv.subnet||'(none)'}`:''}.`,'subnet',ip)}else if(v6?c.bits<127&&v===c.net:c.bits<31&&(v===c.net||v===c.broadcast))add('error',page,n.id,`${nm}: ${ip} is the ${v6?'routers’ anycast':v===c.net?'network':'broadcast'} address of ${c.text}.`,'netaddr',ip);if(C.ipsIn(z.data?.gateway).some(g=>C.ip2int(g)===v)&&tier(n)>3&&!C.SWITCHES.includes(n.type))add('warning',page,n.id,`${nm} uses the zone gateway address ${ip}.`,'gw',ip)}}}
      if(!G.adj.get(n.id)?.length&&!Shapes.rackItems[n.type])add('info',page,n.id,`“${nm}” has no connections.`,'isolated');
      if(n.url?.startsWith('#page:')&&!doc.pages.some(p=>p.id===n.url.slice(6)))add('warning',page,n.id,`“${nm}” links to a page that no longer exists.`,'pagelink');
    }
    // overlapping devices
    const devs=page.items.filter(n=>n.kind==='node'&&Shapes.isDevice(n)&&!Shapes.rackItems[n.type]).map((n,i)=>({n,i,b:C.box(n)})).sort((a,b)=>a.b.x-b.b.x),hits=[];
    for(let i=0;i<devs.length;i++)for(let j=i+1;j<devs.length&&devs[j].b.x<devs[i].b.x+devs[i].b.w;j++){const[p,q]=devs[i].i<devs[j].i?[devs[i],devs[j]]:[devs[j],devs[i]],a=p.b,c=q.b,ox=Math.min(a.x+a.w,c.x+c.w)-Math.max(a.x,c.x),oy=Math.min(a.y+a.h,c.y+c.h)-Math.max(a.y,c.y);if(ox>a.w*.3&&oy>a.h*.3)hits.push([p,q])}
    for(const[p,q]of hits.sort((x,y)=>x[0].i-y[0].i||x[1].i-y[1].i))add('warning',page,[p.n.id,q.n.id],`“${nameOf(p.n)}” overlaps “${nameOf(q.n)}”.`,'overlap');
    // zones: subnet sanity
    for(const z of page.items.filter(n=>n.kind==='zone')){const s=z.data?.subnet;if(!s)continue;const cs=C.cidrs(s),bad=C.notCidrs(s);if(bad.length||!cs.length)add('error',page,z.id,`Zone “${zoneName(z)}”: “${cs.length?bad.join(' '):s}” is not a valid CIDR subnet.`,'cidr');if(!cs.length)continue;
      const gt=z.data?.gateway,gws=C.ipsIn(gt).map(g=>({g,v:C.ip2int(g)})),out=gws.filter(x=>!C.linkLocal(x.v)&&!cs.some(c=>C.inCidr(x.v,c)));if(gt&&(out.length||!gws.length))add('error',page,z.id,`Zone “${zoneName(z)}”: gateway ${out.length?out.map(x=>x.g).join(', '):gt} is not inside ${cs.map(c=>c.text).join(' or ')}.`,'gwout');
      for(const c of cs){if(c.ip!==c.net)add('info',page,z.id,`Zone “${zoneName(z)}”: ${cs.length>1?C.int2ip(c.ip)+'/'+c.bits:s} is not the network address (did you mean ${c.text}?).`,'cidrnet');for(const o of seenSubnets){if(!!c.v6!==!!o.c.v6||c.net>o.c.broadcast||o.c.net>c.broadcast)continue;
      // fine when one is carved out of the zone it is drawn in, or when it is one network carried on elsewhere (same subnet and VLAN)
      const part=(a,b)=>a.page===b.page&&C.inside(C.box(a.z),C.box(b.z),1)&&a.c.bits>=b.c.bits,me={z,c,page};if(part(me,o)||part(o,me)||c.text===o.c.text&&z.data.vlan&&String(z.data.vlan)===String(o.z.data.vlan))continue;
      add('warning',page,[z.id,o.z.id],`Subnets overlap: ${c.text} (${zoneName(z)}) and ${o.c.text} (${zoneName(o.z)}).`,'overlapnet')}seenSubnets.push({z,c,page})}}
    for(const r of poe(page))if(r.budget&&r.draw>r.budget)add('error',page,r.sw.id,`PoE budget exceeded on ${nameOf(r.sw)}: ${r.draw.toFixed(1)} W of ${r.budget} W (${r.count} powered devices).`,'poe');else if(r.budget&&r.pct>85)add('warning',page,r.sw.id,`${nameOf(r.sw)} PoE budget at ${Math.round(r.pct)}% (${r.draw.toFixed(1)} / ${r.budget} W).`,'poe');
    for(const r of racks(page)){for(const[a,c]of r.overlaps)add('error',page,[a.id,c.id],`Rack “${nameOf(r.rack)}”: ${nameOf(a)} and ${nameOf(c)} occupy the same U.`,'rack');
      // only depths someone entered: typical ones are for the Space & power dialog
      {const usable=(+r.rack.data?.depth||1000)-150,rows=r.eq.filter(n=>num(n,'depth')).map(n=>({n,u:Racks.uOf(r.rack,n),h:Racks.heightU(n),...Racks.seatOf(r.rack,n),depth:num(n,'depth')}));for(const[a,c]of Racks.depthClashes(rows,usable))add('warning',page,[a.n.id,c.n.id],`Rack “${nameOf(r.rack)}”: ${nameOf(a.n)} at the front and ${nameOf(c.n)} at the rear need ${a.depth+c.depth} mm of depth together; ${usable} mm is usable.`,'rack')}
      for(const[a,c,side]of r.sideOverlaps)add('error',page,[a.id,c.id],`Rack “${nameOf(r.rack)}”: ${nameOf(a)} and ${nameOf(c)} overlap on the ${side} side.`,'rack');
      if(r.trays.length>1)add('error',page,r.trays.map(n=>n.id),`Rack “${nameOf(r.rack)}” has more than one roof fan tray.`,'rack');
      for(const n of r.loose)add('warning',page,n.id,`${nameOf(n)||Shapes.nameOf(n.type)} sits on rack “${nameOf(r.rack)}” but not in ${Racks.mountOf(n)==='side'?'a side channel — drag it to the left or right side of the rack':'its roof — drag it onto the top of the rack'}.`,'rack');if(r.used>r.units)add('error',page,r.rack.id,`Rack “${nameOf(r.rack)}” is over capacity (${r.used}/${r.units} U).`,'rack')}
    if(page.items.some(n=>C.CAMERAS.includes(n.type))){const t=traffic(page);for(const[id,L]of t.loads)if(L.pct!=null&&L.pct>=80)add('warning',page,id,`Link carries ${L.text} of camera streams (${L.cap>=1000?L.cap/1000+'G':L.cap+'M'} link).`,'util');for(const r of t.recorders){const x=holds(r);if(x.short)add('warning',page,r.rec.id,`${nameOf(r.rec)} needs ${x.need.toFixed(1)} TB to keep ${r.cams} camera${r.cams===1?'':'s'} for ${x.days} days; it has ${x.have} TB.`,'store')}}
    const sp=spof(page);for(const a of sp.nodes){const who=a.lost.map(id=>`“${nameOf(sp.graph.byId.get(id))}”`);add('info',page,a.id,`Single point of failure: losing “${nameOf(sp.graph.byId.get(a.id))}” cuts ${who.length?who.join(' and '):a.cut+' device'+(a.cut===1?'':'s')} off from the rest of the network.`,'spof')}for(const b of sp.bridges)add('info',page,b.edge.id,`Non-redundant link between ${nameOf(sp.graph.byId.get(b.edge.from.node))} and ${nameOf(sp.graph.byId.get(b.edge.to.node))}.`,'bridge');
  }
  const vids=new Map();for(const v of doc.vlans||[]){if(vids.has(String(v.id)))issues.push({severity:'error',page:-1,ids:[],message:`VLAN ${v.id} is defined twice (${vids.get(String(v.id))} / ${v.name}).`,rule:'vlan',sub:'twice:'+v.id});vids.set(String(v.id),v.name);if(!(+v.id>=1&&+v.id<=4094))issues.push({severity:'error',page:-1,ids:[],message:`VLAN ID ${v.id} is outside 1–4094.`,rule:'vlan',sub:'range:'+v.id})}
  issues.push(...Checks.run(doc));for(const i of issues){i.cat??=Checks.catOf(i.rule);i.key??=Checks.key(i)}
  // findings marked resolved or accepted in review keep that status while they are still detected
  const marks=doc.review?.findings||{},order={error:0,warning:1,info:2};
  // … unless it has become worse since: a warning accepted at 87% is open again as an error at 180%
  for(const i of issues){const m=marks[i.key];i.status=m&&!(order[i.severity]<order[m.severity])&&m.status||'open';i.note=m?.note||''}
  return issues.sort((a,b)=>order[a.severity]-order[b.severity])}

// ---------- reports ----------
function allDevices(doc,{currentOnly=false}={}){const out=[];for(const p of currentOnly?[pg()]:doc.pages)for(const n of p.items)if(n.kind==='node'&&Shapes.isDevice(n))out.push({p,n});return out}
function inventory(doc,opt){const fields=doc.fields,cols=['Page','Name','Type','Zone',...fields.filter(f=>f.key!=='notes').map(f=>f.label),'Rack / U','Links'];
  const of=new Map(),pageOf=p=>{if(!of.has(p))of.set(p,{G:graph(p),at:zoner(p)});return of.get(p)};
  const rows=allDevices(doc,opt).map(({p,n})=>{const{G,at}=pageOf(p),r=rackOf(n,p);return[p.name,nameOf(n),Shapes.nameOf(n.type),zoneName(at(n)),...fields.filter(f=>f.key!=='notes').map(f=>n.data?.[f.key]??''),r?nameOf(r)+' / '+(Racks.isZeroU(n)?Racks.position(r,n):'U'+Shapes.rackU(r,n)):'',G.adj.get(n.id)?.length||0]});return{title:'Device inventory',columns:cols,rows}}
// Cables only: a logical flow, a VPN tunnel and a radio link are not pulled, so they are not listed.
// A cable without an ID is numbered by its place among all links, so numbers already written on cables stay put; one that is taken gets a number after the last.
const NOT_CABLE=new Set(['logical','vpn','wireless']);
function cables(doc,opt){const inUse=new Set(doc.pages.flatMap(p=>p.items).filter(e=>e.kind==='edge'&&e.data?.cableId).map(e=>String(e.data.cableId).trim().toUpperCase())),idAt=n=>'C-'+String(n).padStart(3,'0'),cols=['Cable ID','Page','From device','From port','To device','To port','Link type','Speed','Media','Length (m)','VLANs','Label'],rows=[],sums=new Map();let k=0,spare=doc.pages.reduce((s,p)=>s+p.items.filter(e=>e.kind==='edge').length,0);const idFor=n=>{let id=idAt(n);while(inUse.has(id))id=idAt(++spare);return id};
  for(const p of opt?.currentOnly?[pg()]:doc.pages){const byId=new Map(p.items.map(n=>[n.id,n]));for(const e of p.items){if(e.kind!=='edge')continue;k++;if(NOT_CABLE.has(e.linkType))continue;const end=key=>{const r=e[key],n=r&&byId.get(r.node);if(!n)return['(unconnected)',''];const port=r.port&&n.ports?.find(q=>q.id===r.port);return[nameOf(n),(key==='from'?e.fromIf:e.toIf)||(port&&!/^(top|right|bottom|left|edge \d+)$/i.test(port.name)?port.name:'')]};const[a,ap]=end('from'),[b,bp]=end('to'),len=metres(e),kind=e.data?.media||Shapes.linkTypes[e.linkType]?.name||'Custom',sum=sums.get(kind)||{m:0,with:0,all:0};sums.set(kind,sum);sum.all++;if(len){sum.m+=len;sum.with++}rows.push([e.data?.cableId||idFor(k),p.name,a,ap,b,bp,Shapes.linkTypes[e.linkType]?.name||'Custom',e.data?.speed||'',e.data?.media||'',len??'',e.data?.vlans||'',(e.labels||[]).map(l=>resolveLabel(e,l)).join(' ')])}}
  // how much of each cable to order, once lengths are filled in
  if([...sums.values()].some(s=>s.with))for(const[kind,s]of sums)rows.push(['Total',s.with===s.all?`${s.all} cable${s.all===1?'':'s'}`:`${s.with} of ${s.all} cables have a length`,'','','','','','',kind,+s.m.toFixed(1),'','']);
  return{title:'Cable schedule',columns:cols,rows}}
// One line per type, vendor, model and price, so a price is only ever used for the devices that carry it; the total says how many have none.
// A rack unit linked to a listed device is that device, and “×24” is 24 of them.
function billable(list){const ids=new Set(list.map(x=>x.n.id));return list.filter(x=>!x.n.ref||!ids.has(x.n.ref))}
function bom(doc,opt){const map=new Map();for(const{n}of billable(allDevices(doc,opt))){const price=num(n,'unitPrice'),r={type:Shapes.nameOf(n.type),vendor:String(n.data?.vendor??'').trim(),model:String(n.data?.model??'').trim(),price,qty:0},key=[r.type,r.vendor,r.model,price??''].join('|').toLowerCase();if(!map.has(key))map.set(key,r);map.get(key).qty+=qty(n)}
  const list=[...map.values()].sort((a,b)=>a.type.localeCompare(b.type)||a.vendor.localeCompare(b.vendor)||a.model.localeCompare(b.model)||(a.price??Infinity)-(b.price??Infinity)||0),rows=list.map(r=>[r.type,r.vendor,r.model,r.qty,r.price==null?'':r.price.toFixed(2),r.price==null?'':(r.price*r.qty).toFixed(2)]);
  const total=list.reduce((s,r)=>s+(r.price||0)*r.qty,0),none=list.reduce((s,r)=>s+(r.price==null?r.qty:0),0);if(total)rows.push([none?`Total (${none} item${none===1?' has':'s have'} no price)`:'Total','','',list.reduce((s,r)=>s+r.qty,0),'',total.toFixed(2)]);return{title:'Bill of materials',columns:['Item','Vendor','Model','Qty','Unit price','Extended'],rows}}
function ipReport(doc){const used=taken(doc),share=(k,c)=>c.bits<=96&&c.v6?'':(k/Math.max(1,Number(c.hosts))*100).toFixed(1)+'%',size=c=>c.v6?c.hostsText:c.hosts,
  // a gateway goes with the subnet it is in; one that is in none is shown with the first
  gate=(s,c,cs)=>{const all=C.ipsIn(s),own=all.filter(g=>C.inCidr(C.ip2int(g),c)),lost=all.filter(g=>!cs.some(x=>C.inCidr(C.ip2int(g),x)));return all.length?[...own,...(c.text===cs[0].text?lost:[])].join(', '):s||''},rows=ipPlan(doc).map(r=>[r.page.name,zoneName(r.zone),r.vlan,r.cidr.text,r.cidr.maskText,gate(r.zone.data.gateway,r.cidr,C.cidrs(r.zone.data.subnet)),size(r.cidr),r.used,share(r.used,r.cidr),r.next||'(full)']);
  for(const v of doc.vlans||[])if(!rows.some(r=>String(r[2])===String(v.id))){const cs=C.cidrs(v.subnet);for(const c of cs.length?cs:[null]){const u=c&&usage(c,used);rows.push(['','(VLAN registry) '+(v.name||''),v.id,c&&cs.length>1?c.text:v.subnet||'',c?c.maskText:'',c?gate(v.gateway,c,cs):v.gateway||'',c?size(c):'',u?u.used:'',u?share(u.used,c):'',u?u.next||'(full)':''])}}
  return{title:'IP address plan',columns:['Page','Zone','VLAN','Subnet','Mask','Gateway','Usable','Used','Utilisation','Next free'],rows}}
function rackReport(doc){const rows=[],find=id=>doc.pages.flatMap(p=>p.items).find(x=>x.id===id);for(const p of doc.pages)for(const r of racks(p)){const sm=Racks.summary(r.rack,p.items,find);rows.push([p.name,nameOf(r.rack),'','',`${sm.used}/${sm.units} U used`,`${sm.power} W · ${sm.amps} A · ${sm.btu} BTU/h${sm.warn.length?' · '+sm.warn.length+' warning(s)':''}`]);for(const n of r.eq)rows.push([p.name,nameOf(r.rack),Racks.position(r.rack,n),nameOf(n),Shapes.nameOf(n.type)+' · '+Math.round(n.h/Shapes.RU)+'U',n.data?.power?n.data.power+' W':''])
    for(const n of r.extras)rows.push([p.name,nameOf(r.rack),Racks.position(r.rack,n),nameOf(n)||Shapes.nameOf(n.type),Racks.mountOf(n)==='side'?`${Shapes.nameOf(n.type)} · ${Racks.heightU(n)}U`:`${Shapes.nameOf(n.type)} · ${Racks.fansOf(n)} fans`,n.data?.power?n.data.power+' W':''])}return{title:'Rack elevations',columns:['Page','Rack','U','Equipment','Type','Power'],rows}}
function poeReport(doc){const rows=[];for(const p of doc.pages)for(const r of poe(p))rows.push([p.name,nameOf(r.sw),r.count,r.draw.toFixed(1)+' W',r.budget?r.budget+' W':'(not set)',r.pct!=null?Math.round(r.pct)+'%':'',!r.budget?'No budget set':r.draw>r.budget?'OVER BUDGET':'OK']);return{title:'PoE budget',columns:['Page','Switch','Powered devices','Estimated draw','Budget','Utilisation','Status'],rows}}
function cctvReport(doc){const rows=[];for(const p of doc.pages){const t=traffic(p),none=new Map();for(const r of t.recorders){const{days,need,have}=holds(r),h=r.mbps?r.kept/r.mbps*24:24;rows.push([p.name,nameOf(r.rec),r.cams,r.mbps.toFixed(1)+' Mb/s'+(h<23.95?` · recorded ${+h.toFixed(1)} h/day`:''),days,need.toFixed(1)+' TB',have?have+' TB':'(not set)',have?(have>=need?'OK':'SHORT by '+(need-have).toFixed(1)+' TB'):''])}
    // cameras that reach no recorder still need one, so they are listed rather than left out
    for(const x of t.lost){const k=x.want?`(“${x.want}” not found or not connected)`:'(no recorder connected)',r=none.get(k)||{cams:0,mbps:0,kept:0};r.cams+=x.cams;r.mbps+=x.mbps;r.kept+=x.mbps*Cctv.hours(x.src.data?.recHours)/24;none.set(k,r)}
    for(const[k,r]of none)rows.push([p.name,k,r.cams,r.mbps.toFixed(1)+' Mb/s',30,storageTB(r.kept,30).toFixed(1)+' TB','','NOT RECORDED'])}return{title:'CCTV recording & storage',columns:['Page','Recorder','Cameras','Ingest','Retention (days)','Storage required','Storage available','Status'],rows}}
// A device is in the VLANs of its own data (lists and ranges), else in the VLAN of the innermost zone around it that has one.
function vlanReport(doc){const devs=[];for(const p of doc.pages){const at=zoner(p);for(const n of p.items)if(n.kind==='node'&&Shapes.isDevice(n)&&!n.ref){const own=String(n.data?.vlan??'').trim(),list=own||String(at(n,z=>String(z.data?.vlan??'').trim())?.data.vlan??'');if(list)devs.push({list,k:qty(n)})}}
  return{title:'VLAN registry',columns:['VLAN','Name','Subnet','Gateway','Zones','Devices'],rows:(doc.vlans||[]).map(v=>[v.id,v.name||'',v.subnet||'',v.gateway||'',doc.pages.flatMap(p=>p.items.filter(z=>z.kind==='zone'&&C.vlanIn(z.data?.vlan,v.id)).map(zoneName)).join(', '),devs.reduce((s,d)=>s+(C.vlanIn(d.list,v.id)?d.k:0),0)])}}
function toCSV(r){const q=v=>{const s=String(v??'');return/[",\n;]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};return[r.columns,...r.rows].map(row=>row.map(q).join(',')).join('\r\n')}
function toTSV(r){return[r.columns,...r.rows].map(row=>row.map(v=>String(v??'').replace(/[\t\n]/g,' ')).join('\t')).join('\n')}

const recorders=page=>recordersOf(graph(page,true).nodes);
return{graph,recorders,zoneOf,zoner,zoneName,nameOf,spof,path,allPaths,trace,traffic,capacity,storageTB,poe,racks,ipPlan,nextFreeIp,assignPlan,check,billable,inventory,cables,bom,ipReport,rackReport,poeReport,cctvReport,vlanReport,toCSV,toTSV,DEFAULT_POE};
})();
