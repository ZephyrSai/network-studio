// The figures people act on: single points of failure, path trace, next free IP, PoE, CCTV storage, BOM, cables, VLANs,
// the checks built on them, and the imports that feed them. Every expected number here was worked out by hand.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const ctx={console,performance,queueMicrotask,setTimeout:()=>0,clearTimeout:()=>{},requestAnimationFrame:()=>0,cancelAnimationFrame:()=>{},navigator:{platform:'Mac',userAgent:''},Uint8Array,TextEncoder};ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);
const load=f=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8').replace(/^const (\w+)=/m,'var $1=').replace(/\nconst (\w+) ?= ?\(\(\) ?=> ?\{/g,'\nvar $1=(()=>{'),ctx,{filename:f});
for(const f of['core.js','stencils.js','shapes.js','router.js','layout.js','connectors.js','constraints.js','merge.js','racks.js','revisions.js','joinlines.js','checks.js','review.js'])load(f);
vm.runInContext(`var S={prefs:{newDisplay:'symbol'},linkType:'eth',selected:new Set(),history:[],pageIndex:0,highlights:new Set(),doc:Core.newDoc('t')};var pg=()=>S.doc.pages[S.pageIndex];
  var mutate=f=>f(),picked=()=>[],isLocked=()=>false,itemVisible=()=>true,grid=v=>Math.round(v/10)*10,fit=()=>{},notify=()=>{},remember=()=>{},clearTransient=()=>{},changed=()=>{},render=()=>{},renderNow=()=>{},applyThemeToNew=()=>{},html=s=>s;`,ctx);
for(const f of['cctv.js','render.js','analysis.js','builder.js','templates.js'])load(f);
// app.js names the modules use; drawing on screen is not part of these tests
vm.runInContext('var C=Core;render=renderNow=()=>{};',ctx);
vm.runInContext(`var RackUI={unitOf:dev=>S.doc.pages.flatMap(p=>p.items).find(x=>x.ref===dev.id&&Racks.isItem(x))};`,ctx);load('inventory.js');
const X=ctx,{Core:C,Cctv,Shapes,Analysis:A,Builder:B,Inventory,Review,Revisions,Merge,Templates}=X;
const doc=()=>{const d=C.newDoc('t');X.S.doc=d;X.S.pageIndex=0;return[d,d.pages[0]]};
const dev=(p,type,x,y,name,data={})=>{const n=Shapes.make(type,x,y,name);n.data={...n.data,...data};p.items.push(n);return n};
const link=(p,a,b,lt='eth',data={})=>{const e=C.edge([C.center(a),C.center(b)],{node:a.id,port:null},{node:b.id,port:null});Shapes.applyLinkType(e,lt);Object.assign(e.data,data);p.items.push(e);return e};
const zone=(p,name,x,y,w,h,data={})=>{const z=C.zone(name,x,y,w,h);z.data={...data};p.items.push(z);return z};
const found=(d,...rules)=>A.check(d).filter(i=>rules.includes(i.rule));
const eq=(a,b,m)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b,...(m?[m]:[]));
const named=(p,name)=>p.items.find(n=>n.kind==='node'&&n.labels[0]?.text===name);
const template=id=>{const d=Templates.build(id);X.S.doc=d;X.S.pageIndex=0;return d};

test('numbers are read with the units people type',()=>{
  for(const[k,v,want]of[['power','370 W',370],['poeBudget','0.37 kW',370],['poeDraw','12,95 W',12.95],['poeDraw','802.3at',null],['poeDraw','Class 4',null],['power','1,200 W',1200],['bitrate','8 Mbps',8],['bitrate','4000 kbps',4],['bitrate','1 Gb/s',1000],['bitrate','6',6],['bitrate',0,0],
    ['retention','90 days',90],['retention','12 weeks',84],['retention','3 months',90],['storageTB','2 TB',2],['storageTB','500 GB',.5],['storageTB','1.5PB',1500],['unitPrice','$1,200.50',1200.5],['unitPrice','1.200,50 €',1200.5],['unitPrice','QAR 5 400',5400],['unitPrice','n/a',null],['power','',null]])assert.equal(C.amount(k,v),want,`${k} “${v}”`)});

test('a name ending in ×24 stands for 24 devices, a size like 3×2 does not',()=>{const[,p]=doc();
  for(const[name,want]of[['Desk phones ×24',24],['Cameras x12',12],['PCs (×8)',8],['Level 3 ×12',12],['24× IP phones',24],['3 x Cameras',3],['Desk phones\n×24',24],['Video wall 3×2',1],['Video wall 3 × 2',1],['Model X 5',1],['Linux 2',1],['2x10G switch',1],['SW-01',1]])assert.equal(C.countOf(dev(p,'camera',0,0,name)),want,name)});

test('single points of failure: what is cut off from the rest, whatever the drawing order',()=>{
  for(const order of[['cams','sw','core'],['core','sw','cams'],['sw','core','cams']]){const[d,p]=doc(),m={};for(const o of order)m[o]=o==='cams'?[1,2].map(i=>dev(p,'camera',50,100*i,'CAM-'+i)):o==='sw'?dev(p,'switch',200,150,'ACC-1'):dev(p,'l3switch',400,150,'CORE');
    const srv=[...Array(20)].map((_,i)=>dev(p,'server',600,60*i,'SRV-'+i));for(const c of m.cams)link(p,c,m.sw);link(p,m.sw,m.core,'fiber10');for(const s of srv)link(p,m.core,s);
    const r=A.spof(p),cut=Object.fromEntries(r.nodes.map(n=>[n.id,n.cut]));assert.equal(cut[m.sw.id],2,'ACC-1 '+order);assert.equal(cut[m.core.id],20,'CORE '+order);assert.equal(r.nodes.length,2);assert.equal(r.bridges.length,1);
    assert.match(found(d,'spof').find(i=>i.ids[0]===m.sw.id).message,/“CAM-1” and “CAM-2”/)}
  const[,p]=doc(),core=dev(p,'l3switch',0,0,'CORE'),sw=dev(p,'switch',0,0,'ACC'),a=dev(p,'server',0,0,'A'),b=dev(p,'server',0,0,'B'),c=dev(p,'server',0,0,'C');link(p,sw,dev(p,'ipphone',0,0,'Desk phones ×24'));link(p,sw,core);for(const s of[a,b,c])link(p,core,s);
  assert.equal(A.spof(p).nodes.find(n=>n.id===sw.id).cut,24,'24 phones lose the network; the 4 devices that still reach each other do not')});

// Take each device out in turn and count, on random networks, what can no longer reach the largest group left.
let seed=7;const rnd=n=>{seed=(seed*1103515245+12345)%2147483648;return Math.floor(seed/2147483648*n)};
test('single points of failure and other routes agree with counting them one by one on random networks',()=>{
  for(let round=0;round<150;round++){const[,p]=doc(),n=3+rnd(9),ns=[...Array(n)].map((_,i)=>dev(p,['switch','router','l3switch'][rnd(3)],0,0,'N'+i+(rnd(5)?'':' ×'+(2+rnd(9)))));for(let i=1;i<n;i++)if(rnd(8))link(p,ns[i],ns[rnd(i)]);for(let i=rnd(6);i>0;i--){const a=rnd(n),b=rnd(n);if(a!==b)link(p,ns[a],ns[b])}
    const es=p.items.filter(e=>e.kind==='edge').map(e=>[e.from.node,e.to.node]),reach=(from,gone)=>{const s=new Set([from]),q=[from];for(const u of q)for(const[a,b]of es){const v=a===u?b:b===u?a:null;if(v&&v!==gone&&!s.has(v)){s.add(v);q.push(v)}}return s};
    const want={};for(const x of ns){const mates=[...reach(x.id)].filter(id=>id!==x.id),parts=[],seen=new Set();for(const id of mates)if(!seen.has(id)){const s=reach(id,x.id);s.forEach(v=>seen.add(v));parts.push([...s])}if(parts.length<2)continue;const w=ids=>ids.reduce((s,id)=>s+C.countOf(ns.find(q=>q.id===id)),0),big=Math.max(0,...parts.filter(q=>q.length>1).map(w));want[x.id]=w(mates)-big}
    eq(Object.fromEntries(A.spof(p).nodes.map(q=>[q.id,q.cut]).sort()),Object.fromEntries(Object.entries(want).sort()),'round '+round);
    const a=ns[0].id,b=ns[n-1].id,G=A.graph(p),all=[];const walk=(u,seen,len)=>{if(u===b){all.push(len);return}for(const{to}of G.adj.get(u))if(!seen.has(to)){seen.add(to);walk(to,seen,len+1);seen.delete(to)}};walk(a,new Set([a]),0);
    eq(A.allPaths(G,a,b,4).map(r=>r.length),all.sort((x,y)=>x-y).slice(0,4),'routes, round '+round)}});

test('single points of failure: a VPN over the same internet line, or a device marked for removal, is not a second way',()=>{
  const branch=vpn=>{const[,p]=doc(),s=dev(p,'switch',0,0,'BR-SW'),br=dev(p,'router',0,0,'BR-RTR'),i=dev(p,'internet',0,0,'Internet'),hq=dev(p,'firewall',0,0,'HQ-FW'),t=dev(p,'switch',0,0,'HQ-SW');link(p,s,br);link(p,br,i,'internet');link(p,i,hq,'internet');link(p,hq,t);if(vpn)link(p,br,hq,'vpn');const r=A.spof(p);return[r.nodes.map(n=>A.nameOf(r.graph.byId.get(n.id))).sort(),r.bridges.length]};
  eq(branch(true),JSON.parse(JSON.stringify(branch(false))));assert.ok(branch(true)[0].includes('Internet'));
  { const[,p]=doc(),a=dev(p,'router',0,0,'A'),b=dev(p,'router',0,0,'B'),s=dev(p,'switch',0,0,'S');link(p,a,b,'vpn');link(p,b,s);assert.equal(A.spof(p).nodes.length,1,'a tunnel with no internet drawn still connects its ends')}
  for(const status of['Existing','To remove']){const[,p]=doc(),a=dev(p,'switch',0,0,'ACC'),c1=dev(p,'l3switch',0,0,'CORE-1'),c2=dev(p,'l3switch',0,0,'CORE-2',{status}),f=dev(p,'firewall',0,0,'FW');link(p,a,c1);link(p,a,c2);link(p,c1,f);link(p,c2,f);const r=A.spof(p);
    eq(r.nodes.map(n=>n.id===c1.id),status==='Existing'?[]:[true],status)}});

test('single points of failure: a chain of 5,000 devices does not overflow',()=>{const[,p]=doc();let q=null;for(let i=0;i<5000;i++){const n=dev(p,'switch',0,0,'s'+i);if(q)link(p,q,n);q=n}const r=A.spof(p);assert.equal(r.nodes.length,4998);assert.equal(Math.max(...r.nodes.map(n=>n.cut)),2499)});

test('path trace: other routes are the real ones, shortest first, and found at once in a large fabric',()=>{
  { const[,p]=doc(),ns=[...Array(16)].map((_,i)=>dev(p,'switch',60*i,0,'S'+i));ns.forEach((n,i)=>link(p,n,ns[(i+1)%16]));const G=A.graph(p);eq(A.allPaths(G,ns[0].id,ns[1].id).map(x=>x.length),[1,15]);eq(A.allPaths(G,ns[0].id,ns[8].id).map(x=>x.length),[8,8]);const t=A.trace(p,ns[0].id,ns[1].id);assert.equal(t.edges.length,1);assert.equal(t.others,1)}
  { const[,p]=doc(),sp=[...Array(8)].map((_,i)=>dev(p,'l3switch',0,0,'SP'+i)),lf=[...Array(24)].map((_,i)=>dev(p,'switch',0,0,'LF'+i));for(const s of sp)for(const l of lf)link(p,s,l,'fiber100');const a=dev(p,'server',0,0,'A'),b=dev(p,'server',0,0,'B'),c=dev(p,'server',0,0,'C');link(p,lf[0],a);link(p,lf[0],b);link(p,lf[1],c);
    const t0=performance.now(),same=A.trace(p,a.id,b.id),far=A.trace(p,a.id,c.id);assert.ok(performance.now()-t0<1500,'took '+(performance.now()-t0));assert.equal(same.edges.length,2);assert.equal(same.others,0,'one switch between them: no other way');assert.equal(far.edges.length,4);assert.ok(far.others>=3)}
  { const[,p]=doc(),s1=dev(p,'switch',0,0,'S1'),s2=dev(p,'switch',0,0,'S2'),h=dev(p,'server',0,0,'Dual-homed server');link(p,s1,s2);link(p,s1,h);link(p,s2,h);const t=A.trace(p,s1.id,s2.id);assert.equal(t.others,0,'a server with two network cards does not pass traffic on');link(p,s1,s2);assert.equal(A.trace(p,s1.id,s2.id).others,1,'a second cable does')}
  { const[,p]=doc(),a=dev(p,'switch',0,0,'A'),b=dev(p,'switch',0,0,'B');assert.equal(A.trace(p,a.id,b.id),null)}});

test('next free IP: counts inner rooms, other pages, devices outside the zone, management addresses and gateways',()=>{
  const[d,p]=doc();zone(p,'Office',0,0,900,600,{subnet:'10.0.0.0/24',gateway:'10.0.0.1'});zone(p,'Comms room',40,40,200,200);dev(p,'switch',100,100,'SW-01',{ip:'10.0.0.2'});dev(p,'server',2000,100,'Outside',{ip:'10.0.0.3'});dev(p,'router',2000,300,'R',{ip:'172.16.0.1',mgmtIp:'10.0.0.4'});
  const p2=C.page('Page 2');d.pages.push(p2);dev(p2,'server',0,0,'Other page',{ip:'10.0.0.5'});d.vlans.push({id:10,name:'x',subnet:'10.0.0.0/24',gateway:'10.0.0.6'});
  const pc=dev(p,'workstation',500,300,'PC-1'),inRoom=dev(p,'workstation',120,150,'PC-2');assert.equal(A.nextFreeIp(pc,p),'10.0.0.7');assert.equal(A.nextFreeIp(inRoom,p),'10.0.0.7','a room without its own subnet belongs to the zone around it');
  assert.equal(A.ipPlan(d)[0].used,6);const z=p.items.find(n=>n.kind==='zone');const plan=A.assignPlan(z,p);eq(plan.picks.map(x=>[A.nameOf(x.n),x.ip]),[['PC-2','10.0.0.7'],['PC-1','10.0.0.8']]);
  for(const x of plan.picks)x.n.data.ip=x.ip;eq(found(d,'dupip'),[]);
  const[,q]=doc(),tiny=zone(q,'P2P',0,0,600,600,{subnet:'10.9.0.0/30'});for(let i=0;i<3;i++)dev(q,'router',20,20+150*i,'R'+i);const t=A.assignPlan(tiny,q);assert.equal(t.picks.length,2);assert.equal(t.left,1)});

test('PoE: through a patch panel, one load per device, copper only, ×24 counts 24, no budget is not OK',()=>{
  const row=(p,name)=>A.poe(p).find(r=>A.nameOf(r.sw)===name);
  { const[d,p]=doc(),s=dev(p,'switch',0,0,'SW',{poeBudget:60}),pp=dev(p,'patchpanel',0,0,'PP');link(p,s,pp);for(let i=0;i<3;i++)link(p,pp,dev(p,'ptzcamera',0,0,'PTZ-'+i,{poeDraw:30}));const r=row(p,'SW');assert.equal(r.count,3);assert.equal(r.draw,90);assert.equal(found(d,'poe')[0].severity,'error')}
  { const[,p]=doc(),s1=dev(p,'switch',0,0,'S1',{poeBudget:100}),s2=dev(p,'switch',0,0,'S2',{poeBudget:100}),pp=dev(p,'patchpanel',0,0,'PP'),c1=dev(p,'camera',0,0,'C1',{poeDraw:10}),c2=dev(p,'camera',0,0,'C2',{poeDraw:20});
    link(p,s1,pp).toIf='F01';link(p,s2,pp).toIf='F02';link(p,pp,c1).fromIf='F01';link(p,pp,c2).fromIf='f02';assert.equal(row(p,'S1').draw,10);assert.equal(row(p,'S2').draw,20)}
  { const[,p]=doc(),s1=dev(p,'switch',0,0,'S1',{poeBudget:100}),s2=dev(p,'switch',0,0,'S2',{poeBudget:100}),pp=dev(p,'patchpanel',0,0,'PP');link(p,s1,pp);link(p,s2,pp);for(let i=0;i<4;i++)link(p,pp,dev(p,'camera',0,0,'C'+i,{poeDraw:10}));assert.equal(row(p,'S1').draw+row(p,'S2').draw,40,'two switches on one panel: each load is counted once')}
  { const[,p]=doc(),s=dev(p,'switch',0,0,'SW',{poeBudget:60}),ap=dev(p,'wap',0,0,'AP',{poeDraw:25});link(p,s,ap);link(p,s,ap);assert.equal(row(p,'SW').draw,25,'two cables, one load')}
  { const[,p]=doc(),s=dev(p,'switch',0,0,'SW',{poeBudget:60});link(p,s,dev(p,'ptzcamera',0,0,'Fibre',{poeDraw:30}),'fiber10');link(p,s,dev(p,'wap',0,0,'Mesh',{poeDraw:15}),'wireless');link(p,s,dev(p,'camera',0,0,'Mains powered',{poeDraw:0}));assert.equal(row(p,'SW').draw,0)}
  { const[d,p]=doc(),s=dev(p,'switch',0,0,'SW',{poeBudget:'370 W'}),t=dev(p,'switch',0,0,'SW-2');link(p,s,dev(p,'ipphone',0,0,'Desk phones ×24',{poeDraw:'6.1 W'}));link(p,t,dev(p,'camera',0,0,'CAM',{poeDraw:7}));const r=row(p,'SW');assert.equal(r.count,24);assert.ok(Math.abs(r.draw-146.4)<1e-9);assert.equal(r.budget,370);eq(A.poeReport(d).rows.map(x=>x.at(-1)),['OK','No budget set'])}});

test('CCTV: cameras record to a recorder, not to whatever storage is cabled first',()=>{
  const site=(type,name,data,more)=>{const[d,p]=doc(),s=dev(p,'switch',0,0,'SW');for(let i=0;i<3;i++)link(p,s,dev(p,'camera',0,0,'CAM-'+i,{bitrate:8}));link(p,s,dev(p,type,0,0,name,data));if(more)link(p,s,dev(p,...more));return A.cctvReport(d).rows.map(r=>[r[1],r[2],r[5],r[7]])};
  eq(site('nas','BACKUP-NAS',{storageTB:100},['nvr',0,0,'NVR-01',{storageTB:4,retention:30}]),[['NVR-01',3,'7.8 TB','SHORT by 3.8 TB']]);
  eq(site('nas','NAS',{}),[['NAS',3,'7.8 TB','']]);assert.match(site('storage','SAN-01',{})[0][0],/no recorder/i);eq(site('storage','CCTV storage',{storageTB:20}),[['CCTV storage',3,'7.8 TB','OK']]);
  const[d,p]=doc(),s=dev(p,'switch',0,0,'SW'),n=dev(p,'nvr',0,0,'NVR',{retention:'90 days',storageTB:'500 GB'});link(p,s,n);link(p,s,dev(p,'camera',0,0,'Cameras ×12',{bitrate:'8 Mbps'}));eq(A.cctvReport(d).rows[0].slice(2,8),[12,'96.0 Mb/s',90,'93.3 TB','0.5 TB','SHORT by 92.8 TB'])});

test('CCTV: equally near recorders share the cameras; a named recorder is kept',()=>{
  const[d,p]=doc(),s=dev(p,'switch',0,0,'SW'),a=dev(p,'nvr',0,0,'NVR-A'),b=dev(p,'nvr',0,0,'NVR-B');link(p,s,a);link(p,s,b);for(let i=0;i<9;i++)link(p,s,dev(p,'camera',0,0,'CAM-'+i,{bitrate:4,...(i<1?{streamTo:'nvr-b'}:{})}));
  const t=A.traffic(p),by=Object.fromEntries(t.recorders.map(r=>[A.nameOf(r.rec),r.cams]));assert.equal(by['NVR-A']+by['NVR-B'],9);assert.ok(Math.abs(by['NVR-A']-by['NVR-B'])<=1);assert.equal(A.nameOf(t.flows.find(f=>A.nameOf(f.src)==='CAM-0').dst),'NVR-B')});

test('bill of materials: each price counted as given, missing prices said, racked devices counted once',()=>{
  { const[d,p]=doc();dev(p,'switch',0,0,'A',{unitPrice:1000});dev(p,'switch',0,0,'B',{unitPrice:5000});dev(p,'switch',0,0,'C');const r=A.bom(d).rows;assert.equal(r.at(-1)[5],'6000.00');assert.match(r.at(-1)[0],/1 .*no price/);eq(r.slice(0,-1).map(x=>[x[3],x[4],x[5]]),[[1,'1000.00','1000.00'],[1,'5000.00','5000.00'],[1,'','']])}
  { const[d,p]=doc();dev(p,'switch',0,0,'A',{vendor:'Cisco',model:'C9200',unitPrice:1000});dev(p,'switch',0,0,'B',{vendor:'cisco',model:'C9200 ',unitPrice:'$1,000'});dev(p,'camera',0,0,'Cameras ×24',{unitPrice:200});const r=A.bom(d).rows;eq(r.map(x=>[x[0],x[3],x[5]]),[['CCTV Camera',24,'4800.00'],['Switch',2,'2000.00'],['Total',26,'6800.00']])}
  { const[d,p]=doc(),sw=dev(p,'switch',0,0,'SW-01',{vendor:'Cisco',model:'C9200',unitPrice:1000}),u=dev(p,'rk-switch',400,0,'{{asset}}');u.ref=sw.id;eq(A.bom(d).rows.map(x=>[x[0],x[3]]),[['Switch',1],['Total',1]]);eq(Inventory.build({cols:['type'],scope:'doc',group:'bom'}).rows,[['Switch',1]]);
    dev(p,'camera',0,0,'Cameras ×6');eq(Inventory.build({cols:['type'],scope:'doc',group:'bom',sort:'type'}).rows,[['CCTV Camera',6],['Switch',1]])}});

test('cable schedule: only cables, and no generated ID repeats one already in use',()=>{
  const[d,p]=doc(),a=dev(p,'switch',0,0,'A'),b=dev(p,'switch',300,0,'B');link(p,a,b);link(p,a,b,'eth',{cableId:'C-001'});link(p,a,b,'logical');link(p,a,b,'vpn');link(p,a,b,'wireless');link(p,a,b,'fiber10');const ids=A.cables(d).rows.map(r=>r[0]);assert.equal(ids.length,3);assert.equal(new Set(ids).size,3);assert.ok(ids.includes('C-001'));assert.ok(ids.includes('C-006'),'numbers do not move because a link before them is not a cable')});

test('VLAN registry: devices count through their zone, ranges included',()=>{
  const d=template('campus'),rows=Object.fromEntries(A.vlanReport(d).rows.map(r=>[r[0],r[5]]));assert.equal(rows[10],67,'switch, AP, 24 phones, 40 workstations, printer');
  const[e,p]=doc();e.vlans=[{id:10},{id:15},{id:30}];dev(p,'switch',0,0,'SW',{vlan:'10-20'});dev(p,'server',300,0,'SRV',{vlan:'15, 30'});eq(A.vlanReport(e).rows.map(r=>r[5]),[1,2,1])});

test('checks: one device using an address twice, gateways and subnets',()=>{
  { const[d,p]=doc();dev(p,'switch',0,0,'SW',{ip:'10.0.0.5',mgmtIp:'10.0.0.5'});eq(found(d,'dupip'),[]);dev(p,'switch',300,0,'SW2',{mgmtIp:'10.0.0.5'});assert.equal(found(d,'dupip').length,1)}
  for(const[type,want]of[['router',0],['sdwan',0],['vpn',0],['modem',0],['loadbalancer',0],['rk-switch',0],['server',1],['camera',1]]){const[d,p]=doc();zone(p,'LAN',0,0,900,600,{subnet:'10.1.0.0/24',gateway:'10.1.0.1'});dev(p,type,100,100,'EDGE',{ip:'10.1.0.1'});assert.equal(found(d,'gw').length,want,type)}
  const nested=(outer,inner,flip)=>{const[d,p]=doc(),mk=[()=>zone(p,'Campus',0,0,900,600,{subnet:outer}),()=>zone(p,'Servers',50,50,300,300,{subnet:inner})];(flip?mk.reverse():mk).forEach(f=>f());return found(d,'overlapnet').length};
  for(const f of[false,true]){assert.equal(nested('10.0.0.0/16','10.0.0.0/24',f),0,'a subnet carved from the zone around it');assert.equal(nested('10.0.0.0/16','10.0.5.0/24',f),0);assert.equal(nested('10.0.5.0/24','10.0.0.0/16',f),1,'larger than the zone around it')}
  for(const x of[50,1000]){const[d,p]=doc();zone(p,'HQ',0,0,900,600,{subnet:'10.0.0.0/16'});const q=C.page('Branch');d.pages.push(q);zone(q,'Branch LAN',x,50,300,300,{subnet:'10.0.5.0/24'});assert.equal(found(d,'overlapnet').length,1,'another page, wherever it is drawn')}
  const[d,p]=doc();zone(p,'Floor 1',0,0,900,600,{subnet:'10.0.0.0/24',vlan:10});const q=C.page('p2');d.pages.push(q);zone(q,'Floor 1 (cont.)',0,0,900,600,{subnet:'10.0.0.0/24',vlan:10});eq(found(d,'overlapnet'),[],'the same VLAN carried on to a second page')});

test('checks: a label’s length is not a speed, and a bundle is read as one',()=>{
  for(const[text,speed,want]of[['90 m','1G',0],['30m','1G',0],['Cat6 · 85 m','1G',0],['5 K','1G',0],['2×10G','2×10G',0],['2 x 10G','20G',0],['10G','2x10G',0],['VLAN trunk · 2×1G LACP','2G',0],['10G','10G',0],['10G','1G',1],['100 Mbps','1G',1],['2×10G','1G',1]]){const[d,p]=doc(),e=link(p,dev(p,'switch',0,0,'A'),dev(p,'server',500,0,'B'));e.data.speed=speed;e.labels=[C.label(text,300,90,10)];assert.equal(found(d,'mismatch').length,want,`${text} on ${speed}`)}
  const[d,p]=doc(),n=dev(p,'switch',0,0,'SW');n.data.vlan='10-20';n.labels.push(C.label('VLAN 15',0,60,10));eq(found(d,'mismatch'),[]);n.labels.at(-1).text='VLAN 25';assert.equal(found(d,'mismatch').length,1)});

test('an accepted warning opens again when it turns into an error',()=>{
  const[d,p]=doc(),s=dev(p,'switch',0,0,'SW',{poeBudget:100}),c=[0,1,2].map(i=>{const n=dev(p,'ptzcamera',0,0,'PTZ-'+i,{poeDraw:29});link(p,s,n);return n});let i=found(d,'poe')[0];assert.equal(i.severity,'warning');Review.setFinding(d,i,'accepted',{by:'me'});assert.equal(found(d,'poe')[0].status,'accepted');
  for(const n of c)n.data.poeDraw=60;i=found(d,'poe')[0];assert.equal(i.severity,'error');assert.equal(i.status,'open');Review.setFinding(d,i,'accepted',{by:'me'});assert.equal(found(d,'poe')[0].status,'accepted');for(const n of c)n.data.poeDraw=29;assert.equal(found(d,'poe')[0].status,'accepted','an accepted error stays accepted when it eases')});

test('CSV: units become numbers and the app’s own headings are understood',()=>{
  const s=B.fromCSV('name,type,bitrate,retention,storage_tb,PoE budget (W),PoE draw (W),Unit price\nCAM-1,camera,8 Mbps,,,,12.95 W,"$1,200"\nNVR-1,nvr,,90 days,2 TB,,,\nSW-1,switch,,,,370 W,,ask','from,to\nCAM-1,SW-1');
  eq(s.devices.map(d=>{const{hostname,...r}=d.data;return r}),[{bitrate:8,poeDraw:12.95,unitPrice:1200},{retention:90,storageTB:2},{poeBudget:370,unitPrice:'ask'}]);eq(B.fromText('SW : switch poeBudget=370W').devices[0].data,{poeBudget:370})});

test('CSV: the same name at two sites is two devices, and links stay inside their site',()=>{
  const[d]=doc(),r=B.build(B.fromCSV('name,role,site,ip\nSW-01,switch,Doha,10.1.0.2\nSW-01,switch,Dubai,10.2.0.2\nAP-01,wap,Doha,10.1.0.3\nAP-01,wap,Dubai,10.2.0.3','from,to\nSW-01,AP-01\nSW-01,AP-01'),{}),p=d.pages.at(-1),by=new Map(p.items.map(n=>[n.id,n]));
  assert.equal(r.created,4);eq(p.items.filter(n=>n.kind==='node').map(n=>A.zoneName(A.zoneOf(n,p))),['Doha','Dubai','Doha','Dubai'],'every device is drawn inside its site');for(const z of p.items.filter(n=>n.kind==='zone'))assert.ok(z.labels[0].x>=z.x&&z.labels[0].x<=z.x+z.w&&z.labels[0].y>=z.y&&z.labels[0].y<=z.y+z.h,'a site keeps its title');const net=n=>n.data.ip.slice(0,5),es=p.items.filter(n=>n.kind==='edge');assert.equal(es.length,2);eq(es.map(e=>net(by.get(e.from.node))===net(by.get(e.to.node))),[true,true]);assert.equal(new Set(es.map(e=>e.from.node)).size,2,'one link per site');
  { const[e]=doc();const q=B.build(B.fromCSV('name,ip\nCORE,10.0.0.1\nCORE,10.0.0.1',''),{});assert.equal(q.created,1,'a repeated row is still one device')}
  { const[e,q]=doc(),a=dev(q,'switch',0,0,'SW-01'),b=dev(q,'switch',400,0,'SW-01');const z=B.build(B.fromCSV('name,vendor\nSW-01,Cisco',''),{target:'page',update:true});assert.equal(z.updated,0);assert.equal(z.unclear,1,'two devices with that name: neither is changed on a guess');assert.equal(a.data.vendor,undefined)}
  { const[e,q]=doc(),a=dev(q,'switch',0,0,'SW-01');const z=B.build(B.fromCSV('name,vendor,site\nSW-01,Cisco,Doha',''),{target:'page',update:true});assert.equal(z.updated,1);assert.equal(a.data.vendor,'Cisco')}});

test('neighbour output: NX-OS and IOS, CDP and LLDP',()=>{
  const flat=s=>[s.devices.filter(d=>d.name!==s.links[0].from).map(d=>[d.name,d.type,d.data.ip||'',d.data.model||'']),s.links.map(l=>[l.to,l.fromIf,l.toIf])];
  eq(flat(B.fromNeighbors(`LEAF1# show lldp neighbors detail
Chassis id: 547f.eeae.4a41
Port id: Ethernet1/1
Local Port id: Eth1/49
System Name: SPINE1
System Description: Cisco Nexus Operating System (NX-OS) Software 10.2(3)
System Capabilities: B, R
Enabled Capabilities: B, R
Management Address: 10.255.0.1

Chassis id: 547f.eeae.4a42
Port id: Ethernet1/7
Local Port id: Eth1/50
System Name: SPINE2
System Capabilities: B, R
Enabled Capabilities: B, R
Management Address: 10.255.0.2

Total entries displayed: 2`)),[[['SPINE1','l3switch','10.255.0.1',''],['SPINE2','l3switch','10.255.0.2','']],[['SPINE1','Eth1/49','Eth1/1'],['SPINE2','Eth1/50','Eth1/7']]]);
  eq(flat(B.fromNeighbors(`LEAF1# show cdp neighbors detail
----------------------------------------
Device ID:SPINE1(FDO12345678)
System Name: SPINE1

Interface address(es):
    IPv4 Address: 10.255.0.1
Platform: N9K-C9364C, Capabilities: Router Switch IGMP Filtering Supports-STP-Dispute
Interface: Ethernet1/49, Port ID (outgoing port): Ethernet1/1
`)),[[['SPINE1','l3switch','10.255.0.1','N9K-C9364C']],[['SPINE1','Eth1/49','Eth1/1']]]);
  eq(flat(B.fromNeighbors(`CORE#show cdp neighbors detail
-------------------------
Device ID: WAN-01.corp.example
  IP address: 10.0.0.9
Platform: cisco C8300-1N1S-6T,  Capabilities: Router Source-Route-Bridge 
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet0/0/0
-------------------------
Device ID: ACC-9
Platform: cisco WS-C2960X-48FPD-L,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): GigabitEthernet1/0/48
-------------------------
Device ID: AP-3
Platform: cisco C9130AXI-E,  Capabilities: Router Trans-Bridge
Interface: GigabitEthernet1/0/3,  Port ID (outgoing port): GigabitEthernet0
`)),[[['WAN-01','router','10.0.0.9','C8300-1N1S-6T'],['ACC-9','switch','','WS-C2960X-48FPD-L'],['AP-3','wap','','C9130AXI-E']],[['WAN-01','Gi1/0/1','Gi0/0/0'],['ACC-9','Gi1/0/2','Gi1/0/48'],['AP-3','Gi1/0/3','Gi0']]]);
  eq(flat(B.fromNeighbors(`CORE#show lldp neighbors
Device ID           Local Intf     Hold-time  Capability      Port ID
ACC-01              Gi1/0/1        120        B,R             Gi1/0/48
ACC-02              Gi1/0/2        120        B               Gi1/0/48
AP-01               Gi1/0/3        120        B,W             GigabitEthernet0

Total entries displayed: 3`)),[[['ACC-01','l3switch','',''],['ACC-02','switch','',''],['AP-01','wap','','']],[['ACC-01','Gi1/0/1','Gi1/0/48'],['ACC-02','Gi1/0/2','Gi1/0/48'],['AP-01','Gi1/0/3','Gi0']]]);
  eq(flat(B.fromNeighbors(`CORE#show lldp neighbors detail
------------------------------------------------
Local Intf: Gi1/0/1
Chassis id: 0011.2233.4455
Port id: Gi1/0/48
Port Description: GigabitEthernet1/0/48
System Name: ACC-01.corp.local

System Description: 
Cisco IOS Software [Cupertino], Catalyst L3 Switch Software (CAT9K_LITE_IOSXE), Version 17.9.4

System Capabilities: B,R
Enabled Capabilities: B
Management Addresses:
    IP: 10.0.0.21
`)),[[['ACC-01','switch','10.0.0.21','']],[['ACC-01','Gi1/0/1','Gi1/0/48']]])});

test('neighbour output: a CDP model says what the device is, whatever else it lists',()=>{
  const s=B.fromNeighbors(`CORE-SW1#show cdp neighbors
Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
EDGE-RTR1        Gig 1/0/48        155             R S I  ISR4331   Gig 0/0/1
ACC-SW1          Ten 1/1/1         170             S I    WS-C3850  Ten 1/1/1
DIST-1           Ten 1/1/3         170             R S I  WS-C4500X Ten 1/1/1
CORE-2           Ten 1/1/4         170             S I    C9500-24Y Ten 1/1/1
AP-LOBBY         Gig 1/0/10        121             T      AIR-AP2802 Gig 0
SEP0011223344    Gig 1/0/12        139             H P    CP-8845   Port 1`);eq(s.devices.map(d=>[d.name,d.type]),[['CORE-SW1','switch'],['EDGE-RTR1','router'],['ACC-SW1','switch'],['DIST-1','l3switch'],['CORE-2','l3switch'],['AP-LOBBY','wap'],['SEP0011223344','ipphone']])});

test('type names: the noun wins over the role in front of it',()=>{
  for(const[s,want]of[['Core Router','router'],['Core Switch','l3switch'],['Core Firewall','firewall'],['Wireless Access Point','wap'],['Access Point','wap'],['Access Control Panel','accesscontrol'],['Card Reader','cardreader'],['Door Controller','doorcontroller'],['Bullet Camera','bulletcamera'],['Hikvision turret','turretcamera'],['Fisheye 360 camera','fisheyecamera'],['Speed dome','ptzcamera'],['Dome camera','domecamera'],['Multi-sensor camera','multicamera'],['Fingerprint reader','biometric'],['Turnstile','turnstile'],['Boom barrier','barrier'],['Maglock','doorlock'],['Multisensor','multicamera'],['Motion sensor','sensor'],['Access Switch','switch'],['Edge Switch','switch'],['Edge Router','router'],['IoT Gateway','iotgateway'],['Voice Gateway','pbx'],['L3 Switch','l3switch'],['Router/Firewall','firewall'],['Industrial Switch','industrialswitch'],['Gateway','router'],['IP Camera','camera'],['Aggregation Switch','switch']])assert.equal(B.matchType(s),want,s)});

test('automatic layout keeps zones inside the zones that hold them, and devices in their own',()=>{
  const d=template('hybrid'),p=d.pages[0];p.autoSize=true;const zs=p.items.filter(n=>n.kind==='zone'),box=C.box;
  const nest=()=>zs.flatMap(z=>zs.filter(o=>o!==z&&C.inside(box(z),box(o),1)).map(o=>A.zoneName(z)+' in '+A.zoneName(o))).sort(),home=()=>p.items.filter(n=>n.kind==='node'&&Shapes.isDevice(n)).map(n=>[A.nameOf(n),A.zoneName(A.zoneOf(n,p))]);
  const n0=nest(),h0=home();assert.equal(n0.length,5);B.layoutPage('hier');eq(nest(),n0);eq(home(),JSON.parse(JSON.stringify(h0)));
  for(let i=0;i<zs.length;i++)for(let j=i+1;j<zs.length;j++){const a=box(zs[i]),b=box(zs[j]);if(C.inside(a,b,1)||C.inside(b,a,1))continue;assert.ok(a.x>=b.x+b.w-1||b.x>=a.x+a.w-1||a.y>=b.y+b.h-1||b.y>=a.y+a.h-1,'zones side by side do not overlap')}});

test('revisions: moving a cable to another port and editing the VLAN list count; older baselines stay quiet',()=>{
  const[d,p]=doc(),e=link(p,dev(p,'switch',0,0,'A'),dev(p,'server',300,0,'B'));e.fromIf='Gi1/0/1';Revisions.setBaseline(d);assert.equal(Revisions.changes(d).count,0);e.fromIf='Gi1/0/24';assert.equal(Revisions.changes(d).count,1);
  Revisions.setBaseline(d);d.vlans.push({id:10,name:'x'});const ch=Revisions.changes(d);assert.equal(ch.count,1);assert.equal(ch.vlans,true);
  Revisions.setBaseline(d);d.revBaseline.items=Object.fromEntries(p.items.map(n=>[n.id,Revisions.fingerprint(n,1)]));delete d.revBaseline.v;delete d.revBaseline.vlans;assert.equal(Revisions.changes(d).count,0,'a drawing saved by an earlier version shows no changes it does not have')});

test('adding the same floor twice leaves no address used twice, management ones included',()=>{
  const src=Templates.build('campus'),[d]=doc(),part=Merge.parts(src)[0],b=part.blocks.find(x=>x.name==='Floor 1');for(let i=0;i<2;i++)Merge.insert(d,d.pages[0],src,{page:part.id,block:b.id,place:'right'});eq(found(d,'dupip').map(i=>i.message),[])});

test('the built-in templates give the figures drawn on them',()=>{
  const office=template('office'),c=A.cctvReport(office).rows;assert.equal(c.length,1);assert.equal(c[0][1],'NVR 4ch');assert.equal(c[0][2],2);
  const op=A.poeReport(office).rows[0];assert.equal(op[2],12,'2 APs, 8 phones, 2 cameras');assert.equal(op[3],'78.0 W');
  const sp=A.spof(office.pages[0]),cutBy=name=>sp.nodes.find(n=>A.nameOf(sp.graph.byId.get(n.id))===name).cut;assert.equal(cutBy('PoE switch 24p'),29,'all but the firewall, the ONT and the ISP');assert.equal(cutBy('ONT'),1);
  const cctv=A.cctvReport(template('cctv')).rows;eq(cctv.map(r=>r[1]).sort(),['NVR-01','NVR-02']);assert.equal(cctv.reduce((s,r)=>s+r[2],0),11);assert.ok(Math.abs(cctv[0][2]-cctv[1][2])<=3);
  assert.match(A.cctvReport(template('campus')).rows[0][1],/no recorder/i);
  for(const id of Templates.LIST?.map(t=>t[0])||['campus','cctv','office','hybrid']){const d=template(id);assert.ok(Array.isArray(A.check(d)),id);for(const f of['inventory','cables','bom','ipReport','rackReport','poeReport','cctvReport','vlanReport'])assert.ok(A[f](d).columns.length,id+' '+f)}});

test('quantity: the field counts first, then the name, in every figure',()=>{
  const[d,p]=doc();for(const[data,name,want]of[[{qty:12},'Phones',12],[{qty:'6 pcs'},'Phones',6],[{qty:30},'Phones ×24',30],[{},'Phones ×24',24],[{qty:''},'Phones',1],[{qty:0},'Phones',1],[{qty:-4},'Phones',1],[{qty:'n/a'},'Phones ×3',3]])assert.equal(C.countOf(dev(p,'ipphone',0,0,name,data)),want,JSON.stringify(data)+name);
  const[e,q]=doc(),sw=dev(q,'switch',0,0,'SW',{poeBudget:370,unitPrice:900}),c=dev(q,'camera',300,0,'Lobby cameras',{qty:10,poeDraw:8,unitPrice:100});link(q,sw,c);assert.equal(A.poe(q)[0].draw,80);assert.equal(A.poe(q)[0].count,10);eq(A.bom(e).rows.map(r=>[r[0],r[3]]),[['CCTV Camera',10],['Switch',1],['Total',11]]);
  eq(Inventory.build({cols:['type','f:qty'],scope:'doc',group:'bom',sort:'type'}).rows,[['CCTV Camera',10],['Switch',1]],'the quantity is counted, not listed as a difference');
  const s=B.fromCSV('name,type,Quantity\nLobby cameras,camera,10','');assert.equal(s.devices[0].data.qty,10)});

test('cable lengths: units, totals, and copper that runs too far',()=>{
  for(const[v,want]of[['30',30],['30 m',30],['98.4 ft',29.99],['1.2 km',1200],['250 cm',2.5],[45,45],['',null]])assert.ok(want===null?C.amount('length',v)===null:Math.abs(C.amount('length',v)-want)<.01,v+' → '+C.amount('length',v));
  for(const[lt,data,want]of[['eth',{length:100},0],['eth',{length:101},1],['eth',{length:'340 ft'},1],['eth',{length:120,media:'OM4'},0],['fiber10',{length:300},0],['mgmt',{length:140},1],['custom',{length:140},0],['custom',{length:140,media:'Cat 6A F/UTP'},1],['internet',{length:900},0],['serial',{length:200},0],['stack',{length:200},0],['power',{length:200},0],
    ['eth',{length:80,speed:'10G',media:'Cat6'},1],['eth',{length:80,speed:'10G',media:'Cat6A'},0],['eth',{length:80,speed:'10G',media:'Cat 6a'},0],['eth',{length:80,speed:'10×1G',media:'Cat6'},0],['eth',{length:50,speed:'10G',media:'Cat6'},0],['eth',{},0]]){const[d,p]=doc();link(p,dev(p,'switch',0,0,'A'),dev(p,'switch',400,0,'B'),lt,data);assert.equal(found(d,'length').length,want,lt+' '+JSON.stringify(data))}
  const[d,p]=doc(),a=dev(p,'switch',0,0,'A'),b=dev(p,'switch',400,0,'B');link(p,a,b);eq(A.cables(d).rows.length,1,'no totals until a length is filled in');link(p,a,b,'eth',{length:40});link(p,a,b,'eth',{length:'10.5 m'});link(p,a,b,'fiber10',{length:200});const r=A.cables(d),at=r.columns.indexOf('Length (m)');eq(r.rows.map(x=>[x[0],x[1],x[at-1],x[at]]).slice(-2),[['Total','2 of 3 cables have a length','Cat6',50.5],['Total','1 cable','OM4 / SMF',200]]);eq(r.rows.every(x=>x.length===r.columns.length),true);
  // NetBox keeps the unit in its own column; our own schedule comes back as it went out
  eq(B.fromCSV('','termination_a_device,termination_b_device,type,length,length_unit\nA,B,cat6,98.4252,ft\nA,B,smf,2,km\nA,B,cat6,,').links.map(l=>l.data.length===''?'':Math.round(l.data.length)),[30,2000,'']);
  const back=B.fromCSV('',A.toCSV(r)).links;eq(back.map(l=>[l.from,l.to,l.data.length,l.data.media]),[['A','B','','Cat6'],['A','B',40,'Cat6'],['A','B',10.5,'Cat6'],['A','B',200,'OM4 / SMF']]);
  { const[e]=doc();B.build(B.fromCSV('name\nA\nB','from,to,media,length_ft\nA,B,OM4,100'),{});const l=e.pages.at(-1).items.find(n=>n.kind==='edge');assert.equal(l.data.media,'OM4');assert.ok(Math.abs(l.data.length-30.48)<.01)}});

test('drawings from before quantity and length get both fields, in their place',()=>{const d=C.newDoc('old');d.fields=d.fields.filter(f=>f.key!=='qty');d.linkFields=d.linkFields.filter(f=>f.key!=='length');const v=C.validate(JSON.parse(JSON.stringify(d)));assert.ok(v.fields.some(f=>f.key==='qty'));eq(v.linkFields.map(f=>f.key),['speed','media','length','vlans','cableId','circuit','provider','notes'])});

test('every camera shape records, draws PoE and has a camera’s fields; every PoE device type has a default draw',()=>{
  for(const t of C.CAMERAS)if(!t.startsWith('x-')){const[d,p]=doc(),c=dev(p,t,0,0,'CAM'),sw=dev(p,'switch',200,0,'SW',{poeBudget:370}),r=dev(p,'nvr',400,0,'NVR');link(p,c,sw);link(p,sw,r);assert.equal(A.traffic(p).recorders[0].cams,1,t);assert.ok(A.poe(p)[0].draw>0,t);assert.ok(d.fields.filter(f=>['bitrate','poeDraw'].includes(f.key)).every(f=>f.scope.includes(t)),t)}
  for(const t of C.POE_LOADS)if(!t.startsWith('x-'))assert.ok(A.DEFAULT_POE[t]>0,t)});

test('CCTV estimate: what a camera streams at, from what its data sheet says',()=>{
  for(const[v,want]of[['2 MP (1080p)',2.07],['1080p',2.07],['1920x1080',2.07],['4K',8.29],['8MP',8.29],['3840 × 2160',8.29],['5 megapixel',5.04],['720p',.92],['',null],['wide',null]])assert.equal(Cctv.mp(v),want,v);
  for(const[v,want]of[['H.264','H.264'],['h264+','H.264 smart'],['HEVC','H.265'],['H.265+','H.265 smart'],['Zipstream H.265','H.265 smart'],['MJPEG','MJPEG'],['',null]])assert.equal(Cctv.codecOf(v),want,v);
  const e=(resolution,fps,codec,scene)=>Cctv.est({resolution,fps,codec,scene});assert.equal(e('1080p',25,'H.264'),4);assert.equal(e('4K',25,'H.264'),16);assert.equal(e('4K',25,'H.265'),8);assert.equal(e('1080p',''),4,'nothing said: 25 frames, H.264');assert.ok(e('1080p',12,'H.264')>2&&e('1080p',12,'H.264')<4*12/25*1.4,'half the frames is more than half the data');assert.equal(e('',25,'H.264'),null);assert.ok(e('4 MP',25,'H.265','busy')>e('4 MP',25,'H.265')&&e('4 MP',25,'H.265')>e('4 MP',25,'H.265','quiet'));
  assert.ok(Math.abs(Cctv.storageTB(4,30)-1.296)<1e-9,'4 Mb/s for 30 days');assert.ok(Math.abs(Cctv.storageTB(4,30,8)-.432)<1e-9)});

test('CCTV disks: whole disks, what RAID sets aside, spare room',()=>{
  const n=(tb,o)=>Cctv.disks(tb,{spare:0,...o}).count;assert.equal(n(40,{size:10,raid:'none'}),4);assert.equal(n(40,{size:10,raid:'raid5'}),5);assert.equal(n(40,{size:10,raid:'raid6'}),6);assert.equal(n(40,{size:10,raid:'raid10'}),8);assert.equal(n(40.1,{size:10,raid:'none'}),5);assert.equal(n(40,{size:10,raid:'raid5',spare:10}),6);assert.equal(n(40,{size:10,raid:'raid5',hot:1}),6);
  assert.equal(n(3,{size:10,raid:'raid5'}),3,'RAID 5 needs three');assert.equal(n(3,{size:10,raid:'raid6'}),4);assert.equal(n(3,{size:10,raid:'raid10'}),4);assert.equal(n(0,{size:10,raid:'raid5'}),0);assert.equal(Cctv.disks(3,{size:10,raid:'raid5',spare:0}).usable,20)});

test('CCTV: cameras without a bitrate use their resolution, recorded hours shrink the storage, a short recorder is found',()=>{
  const[d,p]=doc(),s=dev(p,'switch',0,0,'SW'),n=dev(p,'nvr',400,0,'NVR',{retention:30,storageTB:2});link(p,s,n);link(p,s,dev(p,'camera',0,200,'A',{resolution:'1080p',fps:25,codec:'H.264'}));link(p,s,dev(p,'dome'+'camera',200,200,'B',{bitrate:4,recHours:12}));
  const r=A.traffic(p).recorders[0];assert.equal(r.mbps,8);assert.equal(r.kept,6);const row=A.cctvReport(d).rows[0];assert.match(row[3],/8\.0 Mb\/s · recorded 18 h\/day/);assert.equal(row[5],'1.9 TB');assert.equal(row[7],'OK');eq(found(d,'store'),[]);
  n.data.storageTB=1;assert.match(found(d,'store')[0].message,/needs 1\.9 TB .* 2 cameras for 30 days; it has 1 TB/);delete n.data.storageTB;eq(found(d,'store'),[],'nothing to compare with')});

test('CCTV calculator: one line per kind, totals and report agree',()=>{
  const[,p]=doc();for(let i=0;i<3;i++)dev(p,'domecamera',i*100,0,'D'+i,{resolution:'4 MP',fps:25,codec:'H.265'});dev(p,'bulletcamera',0,200,'Perimeter',{qty:10,bitrate:6});const rows=Cctv.linesFrom(p.items);eq(rows.map(r=>[r.name,r.qty,r.ids.length]),[['Dome Camera',3,3],['Bullet Camera',10,1]]);assert.equal(rows[1].mbps,6);assert.equal(rows[0].mbps,Cctv.est({resolution:'4 MP',fps:25,codec:'H.265'}));
  const o={days:30,spare:10,size:10,raid:'raid5',hot:0},t=Cctv.totals(rows,o);assert.equal(t.cams,13);assert.ok(Math.abs(t.tb-Cctv.storageTB(t.live,30))<1e-9);const rep=Cctv.report(rows,o);assert.ok(rep.rows.every(r=>r.length===rep.columns.length));assert.equal(rep.rows[2][1],13)});

test('fields added since a drawing was made go where a new drawing has them, and custom ones stay',()=>{const d=C.newDoc('old');d.fields=d.fields.filter(f=>!['resolution','fps','codec','recHours','qty'].includes(f.key));d.fields.push({key:'x_asset',label:'Asset'});const v=C.validate(JSON.parse(JSON.stringify(d)));eq(v.fields.map(f=>f.key),[...C.FIELDS.map(f=>f.key),'x_asset'])});

test('IPv6 and IPv4 side by side: next free, assigning what is missing, the plan and its report',()=>{const[d,p]=doc(),z=zone(p,'Users',0,0,900,600,{subnet:'10.0.0.0/24, 2001:db8:20::/64',gateway:'10.0.0.1, 2001:db8:20::1',vlan:20});
  const a=dev(p,'switch',100,60,'SW',{ip:'10.0.0.2, 2001:db8:20::2'}),b=dev(p,'workstation',100,200,'PC-1',{ip:'10.0.0.3'}),c=dev(p,'workstation',300,200,'PC-2',{ip:'fe80::5'}),e=dev(p,'workstation',500,200,'PC-3');
  assert.equal(A.nextFreeIp(e,p),'10.0.0.4, 2001:db8:20::3');
  const plan=A.assignPlan(z,p);eq(plan.picks.map(x=>[A.nameOf(x.n),x.ip,x.added]),[['PC-1','10.0.0.3, 2001:db8:20::3',1],['PC-2','fe80::5, 10.0.0.4, 2001:db8:20::4',2],['PC-3','10.0.0.5, 2001:db8:20::5',2]]);assert.equal(plan.left,0);
  eq(A.ipPlan(d).map(r=>[r.cidr.text,r.used,r.next]),[['10.0.0.0/24',3,'10.0.0.4'],['2001:db8:20::/64',2,'2001:db8:20::3']]);
  d.vlans=[{id:20,name:'Users',subnet:'10.0.0.0/24'},{id:30,name:'v6 only',subnet:'2001:db8:30::/120',gateway:'2001:db8:30::1'}];
  eq(A.ipReport(d).rows,[['Page 1','Users',20,'10.0.0.0/24','255.255.255.0','10.0.0.1',254,3,'1.2%','10.0.0.4'],['Page 1','Users',20,'2001:db8:20::/64','/64','2001:db8:20::1','2^64',2,'','2001:db8:20::3'],['','(VLAN registry) v6 only',30,'2001:db8:30::/120','/120','2001:db8:30::1','255',1,'0.4%','2001:db8:30::2']]);
  // a full IPv4 subnet still hands out IPv6
  const[,q]=doc(),s=zone(q,'P2P',0,0,600,600,{subnet:'10.9.0.0/30, 2001:db8:9::/126'});for(let i=0;i<4;i++)dev(q,'router',20,20+140*i,'R'+i);const t=A.assignPlan(s,q);eq(t.picks.map(x=>x.ip),['10.9.0.1, 2001:db8:9::1','10.9.0.2, 2001:db8:9::2','2001:db8:9::3']);assert.equal(t.left,2)});

test('design check on IPv6: duplicates however they are written, wrong subnet, gateways and overlapping prefixes',()=>{const[d,p]=doc();const run=r=>A.check(d).filter(i=>i.rule===r).map(i=>i.message);
  const z=zone(p,'Users',0,0,900,600,{subnet:'10.0.0.0/24, 2001:db8:20::/64',gateway:'10.0.0.1, 2001:db8:20::1'});
  const a=dev(p,'switch',100,60,'SW',{ip:'2001:db8:20::2, fe80::1'}),b=dev(p,'server',100,260,'SRV',{ip:'2001:DB8:20:0:0:0:0:2, fe80::1'});
  assert.equal(run('dupip').length,1,'one clash; fe80::1 on both is normal');for(const r of['ipfmt','subnet','gwout','cidr','cidrnet','netaddr'])assert.deepEqual([...run(r)],[],r);
  b.data.ip='2001:db8:21::9';assert.match(run('subnet')[0],/SRV: 2001:db8:21::9 is outside zone “Users” subnet 2001:db8:20::\/64/);b.data.ip='2001:db8:20::';assert.match(run('netaddr')[0],/anycast/);b.data.ip='2001:db8:20::zz';assert.match(run('ipfmt')[0],/not a valid IP address/);b.data.ip='2001:db8:20::1';assert.equal(run('gw').length,1);b.data.ip='2001:db8:20::7';
  z.data.gateway='10.0.0.1, 2001:db8:99::1';eq(run('gwout'),['Zone “Users”: gateway 2001:db8:99::1 is not inside 10.0.0.0/24 or 2001:db8:20::/64.']);z.data.gateway='fe80::1';assert.equal(run('gwout').length,0,'a link-local gateway is usual');z.data.gateway='';
  zone(p,'Servers',1000,0,500,500,{subnet:'2001:db8:20::/60'});eq(run('overlapnet'),['Subnets overlap: 2001:db8:20::/60 (Servers) and 2001:db8:20::/64 (Users).']);
  z.data.subnet='10.0.0.0/24, 2001:db8:20::/640';eq(run('cidr'),['Zone “Users”: “2001:db8:20::/640” is not a valid CIDR subnet.']);z.data.subnet='10.0.0.0/24, 2001:db8:20::5/64';assert.match(run('cidrnet')[0],/2001:db8:20::5\/64 is not the network address \(did you mean 2001:db8:20::\/64\?\)/);
  // a zone with IPv4 only says nothing about IPv6 addresses in it
  z.data.subnet='10.0.0.0/24';assert.equal(run('subnet').length,0)});
