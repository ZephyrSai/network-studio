// Core model, Port v2 migration, IP helpers and topology importers.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const Core=require('../js/core.js');

// Load the browser-only modules into one shared context (they are classic scripts sharing globals).
function sandbox(){const ctx={console,Math,JSON,Date,Map,Set,Array,Object,String,Number,RegExp,Error,Infinity,NaN,parseFloat,parseInt,isFinite,Uint8Array,TextEncoder,globalThis:null};ctx.globalThis=ctx;vm.createContext(ctx);
  for(const f of['core.js','stencils.js','shapes.js','router.js','layout.js','connectors.js','constraints.js','builder.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8').replace(/^const (\w+)=/m,'var $1=').replace(/\nconst (Shapes|Builder|Conn|Constraints)=/,'\nvar $1='),ctx,{filename:f});
  vm.runInContext("var S={linkType:'eth',prefs:{},doc:{display:{fields:[]}}};function resolveLabel(o,l){return l.text}",ctx);return ctx}

test('IPv4 / CIDR helpers',()=>{const c=Core.cidr('10.1.2.3/22');assert.equal(c.text,'10.1.0.0/22');assert.equal(c.maskText,'255.255.252.0');assert.equal(c.hosts,1022);assert.equal(Core.int2ip(c.first),'10.1.0.1');assert.equal(Core.int2ip(c.last),'10.1.3.254');assert.ok(Core.inCidr(Core.ip2int('10.1.3.7'),c));assert.ok(!Core.inCidr(Core.ip2int('10.1.4.1'),c));assert.equal(Core.ip2int('300.1.1.1'),null);assert.deepEqual(Core.ipsIn('mgmt 10.0.0.1/24, 10.0.0.2 and 999.1.1.1'),['10.0.0.1','10.0.0.2']);assert.equal(Core.cidr('10.0.0.0/33'),null)});

test('new documents validate and carry default fields',()=>{const d=Core.newDoc('x');assert.equal(Core.validate(d).version,3);assert.ok(d.fields.some(f=>f.key==='poeBudget'));assert.ok(Array.isArray(d.vlans))});

test('Port v2 drawings (original Network Architecture Studio) migrate to v3',()=>{
  const n=Core.node('switch',100,100,'Core switch - 1',100,70);n.card=true;delete n.display;delete n.data;
  const m=Core.node('firewall',400,100,'FW',100,70);m.card=false;delete m.display;delete m.data;
  const e={id:'e1',kind:'edge',points:[[200,135],[400,135]],from:{node:n.id,port:n.ports[1].id},to:{node:m.id,port:m.ports[3].id},routing:'hv',routingExplicit:true,stroke:'#ef6b32',strokeWidth:2,dash:'',arrow:'end',labels:[]};
  const z={id:'z1',kind:'zone',x:50,y:50,w:600,h:300,fill:'#eef4fc',stroke:'#adc0d7',strokeWidth:1.4,dash:'7 5',labels:[Core.label('DMZ',60,70,16)]};
  const v2={version:2,name:'Legacy',pages:[{id:'p1',name:'Logical architecture',paper:'A3',orientation:'landscape',margin:10,printSizing:'fit',customW:420,customH:297,items:[z,e,n,m],guideLines:[]}]};
  const d=Core.migrate(JSON.parse(JSON.stringify(v2)));
  assert.equal(d.version,3);const items=d.pages[0].items;
  assert.equal(items.find(i=>i.id===n.id).display,'card');assert.equal(items.find(i=>i.id===m.id).display,'symbol');
  const edge=items.find(i=>i.kind==='edge');assert.equal(edge.routing,'hv');assert.equal(edge.endMarker,'arrow');assert.equal(edge.startMarker,'none');assert.equal(edge.arrow,undefined);
  assert.equal(items.find(i=>i.kind==='zone').style,'plain');assert.ok(d.layers.length>=1)});

test('Port v1 drawings migrate through v2',()=>{const d=Core.migrate({nodes:[{id:'a',type:'router',x:0,y:0,w:80,h:60,label:'R1',lx:40,ly:80}],edges:[{pts:[[0,0],[100,0]],label:'WAN',lx:50,ly:-5}]});assert.equal(d.version,3);assert.equal(d.pages[0].items.length,2)});

test('validate rejects broken drawings',()=>{assert.throws(()=>Core.migrate({foo:1}));const d=Core.newDoc();d.pages[0].items.push({id:'x',kind:'node',x:0,y:0,w:-1,h:5,labels:[]});assert.throws(()=>Core.validate(d))});

test('duplicate remaps connector ends and ports',()=>{const a=Core.node('switch',0,0,'A'),b=Core.node('switch',200,0,'B'),e=Core.edge([[64,32],[200,32]],{node:a.id,port:a.ports[1].id},{node:b.id,port:null});const[a2,b2,e2]=Core.duplicate([a,b,e],10,10);assert.notEqual(a2.id,a.id);assert.equal(e2.from.node,a2.id);assert.equal(e2.from.port,a2.ports[1].id);assert.equal(e2.to.node,b2.id);assert.equal(e2.to.port,null);assert.equal(a2.x,10)});

test('CSV importer understands NetBox-style columns',()=>{const ctx=sandbox();const spec=vm.runInContext(`Builder.fromCSV('name,device_role,site,primary_ip4,manufacturer,asset_tag\\ncore-01,Core switch,DC,10.0.0.1/24,Cisco,A1\\nfw-01,Firewall,DC,10.0.0.2,Fortinet,A2','termination_a_device,termination_a_name,termination_b_device,termination_b_name,type,label\\ncore-01,Te1/0/1,fw-01,port1,smf,C-001')`,ctx);
  assert.equal(spec.devices.length,2);assert.equal(spec.devices[0].group,'DC');assert.equal(spec.devices[0].data.ip,'10.0.0.1/24');assert.equal(spec.devices[0].data.vendor,'Cisco');assert.equal(spec.links[0].fromIf,'Te1/0/1');assert.equal(spec.links[0].toIf,'port1');
  assert.equal(vm.runInContext("Builder.matchType('Core switch')",ctx),'l3switch');assert.equal(vm.runInContext("Builder.matchType('fw-edge-01')",ctx),'firewall');assert.equal(vm.runInContext("Builder.matchType('Axis dome camera')",ctx),'domecamera');assert.equal(vm.runInContext("Builder.matchLink('10G SMF')",ctx),'fiber10')});

test('CSV parser handles quotes, semicolons and BOM',()=>{const ctx=sandbox();const r=vm.runInContext(`Builder.parseCSV('\\uFEFFname;notes\\n"A;1";"says ""hi"""\\n')`,ctx);assert.deepEqual(r.header,['name','notes']);assert.deepEqual(r.rows[0],['A;1','says "hi"'])});

test('diagram-as-text parser',()=>{const ctx=sandbox();const spec=vm.runInContext(`Builder.fromText('FW1 : firewall ip=10.0.0.1 @Edge\\nFW1[port1] -- Core 1[Te1/1/1] : fiber10 "10G uplink"\\nCore 1 == Core 2\\nInternet -> FW1')`,ctx);
  assert.equal(spec.devices.find(d=>d.name==='FW1').group,'Edge');assert.equal(spec.links[0].to,'Core 1');assert.equal(spec.links[0].toIf,'Te1/1/1');assert.equal(spec.links[0].label,'10G uplink');assert.equal(spec.links[1].type,'stack');assert.equal(spec.links[2].arrow,'end')});

test('CDP / LLDP neighbour parsing (table and detail)',()=>{const ctx=sandbox();
  const t=vm.runInContext(`Builder.fromNeighbors('CORE1#show cdp neighbors\\nDevice ID        Local Intrfce     Holdtme    Capability  Platform  Port ID\\nACC-SW1.corp.local\\n                 Ten 1/1/1         170             S I    WS-C3850  Ten 1/1/1\\nFW-01            Gig 1/0/2         120             R      ASA5525   Gi0/0\\n')`,ctx);
  assert.equal(t.links.length,2);assert.equal(t.links[0].to,'ACC-SW1');assert.equal(t.links[0].fromIf,'Te1/1/1');assert.equal(t.devices.find(d=>d.name==='FW-01').type,'firewall');
  const l=vm.runInContext(`Builder.fromNeighbors('SW1#show lldp neighbors detail\\n------------------------------------------------\\nLocal Intf: Gi1/0/24\\nPort id: Gi0/1\\nSystem Name: AP-Lobby\\nSystem Capabilities: B,W\\nManagement Addresses:\\n    IP: 10.1.1.50\\n')`,ctx);
  assert.equal(l.devices.find(d=>d.name==='AP-Lobby').type,'wap');assert.equal(l.devices.find(d=>d.name==='AP-Lobby').data.ip,'10.1.1.50');assert.equal(l.links[0].fromIf,'Gi1/0/24');
  assert.throws(()=>vm.runInContext(`Builder.fromNeighbors('Device ID Local Intrfce\\nX Gig 1 1 R P Gig 2')`,ctx))});

test('auto-routed connectors avoid devices and spread along sides',()=>{const ctx=sandbox();const r=vm.runInContext(`(()=>{const a=Shapes.make('switch',0,0,'A'),b=Shapes.make('server',300,200,'B'),c=Shapes.make('server',0,200,'C'),blk=Shapes.make('firewall',150,80,'X');const e1=Core.edge([[0,0],[1,1]],{node:a.id,port:null},{node:b.id,port:null}),e2=Core.edge([[0,0],[1,1]],{node:a.id,port:null},{node:c.id,port:null});const items=[a,b,c,blk,e1,e2];Conn.sync(items,{rerouteAll:true});return{e1:e1.points,e2:e2.points,blk:Core.box(blk)}})()`,ctx);
  const crosses=(pts,b)=>pts.some((p,i)=>i&&Math.max(p[0],pts[i-1][0])>b.x&&Math.min(p[0],pts[i-1][0])<b.x+b.w&&Math.max(p[1],pts[i-1][1])>b.y&&Math.min(p[1],pts[i-1][1])<b.y+b.h);
  assert.ok(!crosses(r.e1,r.blk),'route must avoid the firewall');for(const pts of[r.e1,r.e2])for(let i=1;i<pts.length;i++)assert.ok(pts[i][0]===pts[i-1][0]||pts[i][1]===pts[i-1][1],'orthogonal');
  assert.notDeepEqual(r.e1[0],r.e2[0],'two links on one side get separate attachment points')});

test('page auto-sizes to content: grows, shrinks back, shifts off-page shapes',()=>{const ctx=sandbox();const r=vm.runInContext(`(()=>{const p=Core.page('t');const n=Core.node('router',100,100,'R');p.items.push(n);const out={};Constraints.sync(p);out.start=p.paper;
  Core.move(n,1800,0);Constraints.sync(p);out.grown=p.paper;Core.move(n,-1800,0);Constraints.sync(p);out.shrunk=p.paper;
  Core.move(n,-400,-300);const res=Constraints.sync(p);out.shift=res.shift;out.pos=[Math.round(n.x),Math.round(n.y)];
  p.autoSize=false;Core.move(n,5000,0);Constraints.sync(p);out.off=p.paper;return out})()`,ctx);
  assert.equal(r.start,'A3');assert.equal(r.grown,'A2');assert.equal(r.shrunk,'A3');assert.ok(r.shift[0]>0&&r.shift[1]>0);assert.ok(r.pos[0]>=0&&r.pos[1]>=0);assert.equal(r.off,'A3')});

test('pinned title block follows the page corner; background pages re-anchor per sheet',()=>{const ctx=sandbox();const r=vm.runInContext(`(()=>{const p=Core.page('t'),t=Core.text('Title',1300,1000,200,60);t.pin='br';p.items.push(t,Core.node('server',100,100,'S'));Constraints.sync(p);const ps0=Core.pageSize(p),gap0=[ps0.w-(t.x+t.w),ps0.h-(t.y+t.h)];
  p.items[1].x=2000;Constraints.sync(p);const ps1=Core.pageSize(p),gap1=[ps1.w-(t.x+t.w),ps1.h-(t.y+t.h)];
  const bg=Core.page('bg');bg.isBackground=true;bg.paper='A1';const fr={id:'f',kind:'zone',x:38,y:38,w:10,h:10,labels:[],pin:'frame'};bg.items.push(fr);Constraints.sync(bg);const v=Constraints.bgItems(bg,Core.page('a4small'));
  return{gap0,gap1,paper:p.paper,frameW:Math.round(v[0].w),a3W:Math.round(Constraints.area(Core.page('x')).w)}})()`,ctx);
  assert.equal(r.paper,'A2');assert.deepEqual(r.gap0.map(Math.round),r.gap1.map(Math.round));assert.equal(r.frameW,r.a3W)});

// A legend that wraps taller on narrow sheets, as the real one (render.js) does next to a title block.
const LEGEND_STUB="var RCTX=null;function makeCtx(p,o){return{doc:o.doc}}function legendMeasure(n,page,ctx){const wide=Constraints.availableWidth(page,ctx.doc,n)>=1200;n.w=wide?886:540;n.h=wide?156:244}";
const PIN_PAGE=`const p=Core.page('t'),a=Core.node('router',60,60,'A'),b=Core.node('router',1440,800,'B'),c=Core.node('router',400,800,'C');p.items.push(a,b,c);const cb=Core.bounds([a,b,c],true);
  const lg={id:'lg',kind:'legend',x:50,y:cb.y+cb.h+15,w:886,h:156,labels:[],pin:'bl'};p.items.push(lg);
  const gap=()=>{const A=Constraints.area(p);return Math.round(A.y+A.h-lg.y-lg.h)},covers=()=>[a,b,c].some(n=>Core.overlaps(Core.box(lg),Core.bounds([n],true)));Constraints.sync(p);`;

test('choosing a smaller paper: the page grows only as far as the drawing needs, pinned blocks keep their gaps',()=>{const ctx=sandbox();vm.runInContext(LEGEND_STUB,ctx);const r=vm.runInContext(`(()=>{${PIN_PAGE}const out={start:p.paper,gap0:gap()};
  p.paper='A4';p.minPaper='A4';Constraints.sync(p);Object.assign(out,{a4:p.paper,gap:gap(),size:lg.w+'x'+lg.h,covers:covers()});
  Core.move(c,600,0);p.margin=20;Constraints.sync(p);out.marginGap=gap();p.margin=10;p.autoSize=false;p.paper='A2';Constraints.sync(p);out.keepGap=gap();return out})()`,ctx);
  assert.equal(r.start,'A3');assert.ok(r.gap0>10,'the legend starts above the border');
  assert.equal(r.a4,'A3','A4 is too small, A3 is enough (the legend wrapped for A4 must not push it to A2)');assert.equal(r.gap,r.gap0);assert.equal(r.size,'886x156');assert.equal(r.covers,false);
  assert.equal(r.marginGap,r.gap0,'with nothing under it, a wider margin keeps the gap from the border');assert.equal(r.keepGap,r.gap0,'"Keep this size" keeps it too')});

test('pinned blocks tighten towards their edge only when the sheet changes; custom sheets grow around them',()=>{const ctx=sandbox();vm.runInContext(LEGEND_STUB,ctx);const r=vm.runInContext(`(()=>{${PIN_PAGE}const out={};
  p.paper='A2';p.minPaper='A2';Constraints.sync(p);Core.move(lg,0,-250);Constraints.sync(p);out.bigGap=gap();
  p.paper='A3';p.minPaper='A3';Constraints.sync(p);Object.assign(out,{a3:p.paper,tight:gap(),covers:covers()});
  Core.move(c,0,40);Constraints.sync(p);Object.assign(out,{grown:p.paper,grownGap:gap(),grownCovers:covers()});
  Core.move(c,0,-40);p.paper='Tabloid';p.minPaper='Tabloid';Core.move(c,0,120);Constraints.sync(p);Object.assign(out,{us:p.paper,usCovers:covers(),usGap:gap()});return out})()`,ctx);
  assert.ok(r.bigGap>200);assert.equal(r.a3,'A3','the legend moves down rather than forcing A2');assert.equal(r.covers,false);assert.ok(r.tight<r.bigGap&&r.tight>=0);
  assert.equal(r.grown,'A2','on an unchanged sheet the page grows and the legend keeps its gap');assert.equal(r.grownGap,r.tight);assert.equal(r.grownCovers,false);
  assert.equal(r.us,'Custom');assert.equal(r.usCovers,false,'a grown custom sheet leaves room for the legend');assert.equal(r.usGap,r.tight)});

test('zones grow to keep members inside',()=>{const ctx=sandbox();const r=vm.runInContext(`(()=>{const p=Core.page('t'),z=Core.zone('Z',100,100,300,200),n=Core.node('server',300,180,'S'),o=Core.node('server',600,180,'Out');p.items.push(z,n,o);Core.move(n,50,0);Constraints.sync(p);const w=z.w;Core.move(o,0,0);return{inside:Core.inside(Core.box(n),Core.box(z)),w,outsideStays:!Core.overlaps(Core.box(o),Core.box(z))}})()`,ctx);assert.ok(r.inside);assert.ok(r.w>300);assert.ok(r.outsideStays,'a device whose centre is outside is not pulled in')});

test('drawings saved before pinning get their border, title block and legend anchored',()=>{const ctx=sandbox();const r=vm.runInContext(`(()=>{const d=Core.newDoc('old');delete d.meta.pinsUpgraded;const fg=d.pages[0],bg=Core.page('bg');bg.isBackground=true;d.pages.push(bg);fg.background=bg.id;
  const a=Constraints.area(bg);bg.items.push({id:'fr',kind:'zone',x:a.x,y:a.y,w:a.w,h:a.h,fill:'none',stroke:'#000',style:'outline',labels:[],locked:true},{id:'tb',kind:'table',x:a.x+a.w-300,y:a.y+a.h-100,w:300,h:100,cols:[100,200],rowH:20,rows:[['Sheet','{{page.number}}']],labels:[]});
  const fa=Constraints.area(fg);fg.items.push({id:'lg',kind:'legend',x:fa.x+12,y:fa.y+fa.h-150,w:200,h:130,labels:[]});fg.paper='A2';fg.minPaper='A2';
  Constraints.upgrade(d);const v=Constraints.bgItems(bg,fg),A=Constraints.area(fg),lg=fg.items[0],tb=v.find(i=>i.id==='tb'),fr=v.find(i=>i.id==='fr');
  return{pins:[bg.items[0].pin,bg.items[1].pin,lg.pin],frame:Math.round(fr.w-A.w),tbGap:[Math.round(A.x+A.w-tb.x-tb.w),Math.round(A.y+A.h-tb.y-tb.h)],legendGap:Math.round(A.y+A.h-lg.y-lg.h),again:Constraints.upgrade(d)}})()`,ctx);
  assert.deepEqual(r.pins,['frame','br','bl']);assert.equal(r.frame,0);assert.deepEqual(r.tbGap,[0,0]);assert.equal(r.legendGap,20);assert.equal(r.again,0)});

test('embedded pictures: BMP from Visio files validates; anything not embedded is refused',()=>{const d=Core.newDoc('x'),n=Core.node('image',0,0,'p');d.pages[0].items.push(n);for(const t of['png','jpeg','bmp','webp','gif','svg+xml']){n.image=`data:image/${t};base64,AAAA`;Core.validate(d)}Core.validate(JSON.parse(JSON.stringify(d)));assert.ok(Core.IMAGE_RE.test('data:image/bmp;base64,Qk0='));
  for(const bad of['https://x/y.png','data:text/html;base64,AAAA','data:image/bmp,AAAA'])assert.throws(()=>{n.image=bad;Core.validate(d)},/Only embedded images/)});
test('the old two-line join is gone: js/joinlines.js does this now',()=>{assert.equal(Core.join,undefined)});

test('validate checks what a rack unit keeps of its shape: same image rule, real sizes',()=>{const ctx=sandbox(),run=rf=>vm.runInContext(`(()=>{const d=Core.newDoc('x'),n=Core.node('rk-server',0,0,'a');n.rackFrom=${JSON.stringify(rf)};d.pages[0].items.push(n);return Core.validate(d)})()`,ctx),good={type:'vs-a',w:64,h:6,labels:[{text:'A',x:1,y:2,size:12}],ports:[{id:'p',x:0,y:.5}],image:'data:image/bmp;base64,AA'};
  assert.ok(run(good));assert.ok(run({type:'vs-a',w:1,h:1}),'the shape may have had no labels or ports');
  assert.throws(()=>run({...good,image:'https://example.com/a.png'}),/embedded images/);assert.throws(()=>run({...good,image:{}}),/embedded images/);for(const bad of[{...good,w:-5},{...good,h:0},{...good,w:'64'},{...good,type:5},{...good,type:''},{...good,labels:'x'},{...good,labels:[{text:'A',x:'1',y:2,size:12}]},{...good,labels:[{text:'A',x:1,y:2,size:0}]},{...good,ports:[{x:0,y:0}]},{...good,ports:[{id:'p',x:'a',y:0}]},{...good,rotation:'r'}])assert.throws(()=>run(bad),/Invalid rack unit/,JSON.stringify(bad));
  assert.throws(()=>run(5),/Invalid rack unit/)});

test('IPv6: reading, writing the RFC 5952 way, and telling addresses from what only looks like one',()=>{const t=s=>{const v=Core.ip2int(s);return v==null?null:Core.int2ip(v)};
  for(const[a,b]of[['2001:0DB8:0000:0000:0000:0000:0000:0001','2001:db8::1'],['2001:db8:0:1:1:1:1:1','2001:db8:0:1:1:1:1:1'],['2001:0:0:1:0:0:0:1','2001:0:0:1::1'],['2001:db8:0:0:1:0:0:1','2001:db8::1:0:0:1'],['::','::'],['::1','::1'],['fe80::','fe80::'],['fe80::1%eth0','fe80::1'],['64:ff9b::192.0.2.33','64:ff9b::c000:221'],['1:2:3:4:5:6:7:8','1:2:3:4:5:6:7:8']])assert.equal(t(a),b,a);
  for(const bad of['2001:db8','1:2:3:4:5:6:7','1:2:3:4:5:6:7:8:9','1::2::3','12345::','g::1',':1','1:2:3:4:5:6:7::8',':::','','::1.2.3.400','00:1a:2b:3c:4d:5e'])assert.equal(Core.ip2int(bad),null,bad);
  assert.equal(typeof Core.ip2int('10.0.0.1'),'number');assert.equal(typeof Core.ip2int('::1'),'bigint');
  assert.deepEqual(Core.ipsIn('v4 10.0.0.1/24, v6 2001:db8::5/64 and fe80::1%Vlan10; [2001:db8::9]:443.'),['10.0.0.1','2001:db8::5','fe80::1','2001:db8::9']);
  assert.deepEqual(Core.ipsIn('MAC 00:1a:2b:3c:4d:5e, WWN 50:06:01:60:3b:a0:11:22, at 12:30:45, std::vector, ::, 1:2'),[],'none of these is an address');
  assert.equal(Core.mapIps('a 10.0.0.1/24 b 2001:DB8::1/64.',(ip,bits)=>ip.includes(':')?'X'+bits:null),'a 10.0.0.1/24 b X/64.');
  assert.ok(Core.linkLocal(Core.ip2int('fe80::1')));assert.ok(Core.linkLocal(Core.ip2int('febf::1')));assert.ok(!Core.linkLocal(Core.ip2int('fec0::1')));assert.ok(!Core.linkLocal(Core.ip2int('10.0.0.1')))});

test('IPv6 subnets, and fields holding both kinds',()=>{const c=Core.cidr('2001:db8:20::5/64');assert.equal(c.text,'2001:db8:20::/64');assert.equal(Core.int2ip(c.first),'2001:db8:20::1');assert.equal(Core.int2ip(c.last),'2001:db8:20:0:ffff:ffff:ffff:ffff');assert.equal(c.hostsText,'2^64');assert.equal(c.maskText,'/64');
  assert.ok(Core.inCidr(Core.ip2int('2001:db8:20::ff'),c));assert.ok(!Core.inCidr(Core.ip2int('2001:db8:21::1'),c));assert.ok(!Core.inCidr(Core.ip2int('10.0.0.1'),c));assert.ok(!Core.inCidr(Core.ip2int('::5'),Core.cidr('0.0.0.0/0')),'an IPv6 address is never in an IPv4 subnet');assert.ok(!Core.inCidr(null,c));
  const p=Core.cidr('2001:db8::/127');assert.deepEqual([Core.int2ip(p.first),Core.int2ip(p.last),p.hostsText],['2001:db8::','2001:db8::1','2']);assert.equal(Core.cidr('2001:db8::/126').hostsText,'3');assert.equal(Core.cidr('::1/129'),null);assert.equal(Core.cidr('::/0').text,'::/0');
  assert.deepEqual(Core.cidrs('10.1.0.0 / 24, 2001:db8::/64;10.2.0.0/16').map(x=>x.text),['10.1.0.0/24','2001:db8::/64','10.2.0.0/16']);assert.deepEqual(Core.notCidrs('10.1.0.0/24, 2001:db8::/200 x'),['2001:db8::/200','x']);assert.deepEqual(Core.cidrs(null),[])});

test('device lists: a separate IPv6 column joins the address; the same one twice is kept once',()=>{const X=sandbox(),r=X.Builder.fromCSV('name,primary_ip4,primary_ip6\nSW1,10.0.0.1/24,2001:db8::1/64\nSW2,,2001:db8::2/64\nSW3,10.0.0.3/24,','');assert.deepEqual(r.devices.map(d=>d.data.ip),['10.0.0.1/24, 2001:db8::1/64','2001:db8::2/64','10.0.0.3/24']);assert.ok(r.devices.every(d=>!('ip6'in d.data)&&!('x_primary_ip6'in d.data)))});
