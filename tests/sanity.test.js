// Small things that gave wrong answers or let something through (sanity round, December 2026).
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const js=f=>fs.readFileSync(path.join(__dirname,'../js',f),'utf8');
function sandbox(){const ctx={console,Math,JSON,Date,Map,Set,Array,Object,String,Number,RegExp,Error,Infinity,NaN,parseFloat,parseInt,isFinite,Uint8Array,TextEncoder,globalThis:null};ctx.globalThis=ctx;vm.createContext(ctx);
  for(const f of['core.js','stencils.js','shapes.js','racks.js','joinlines.js'])vm.runInContext(js(f).replace(/^const (\w+)=/m,'var $1=').replace(/\nconst (Shapes|Racks)=/,'\nvar $1='),ctx);vm.runInContext("var S={prefs:{},doc:{display:{fields:[]}}};",ctx);return ctx}
const{Core:C,Shapes,Racks,Stencils}=sandbox();

test('link speeds: bundles, lists of speeds, thousands and decimal commas',()=>{const s=Shapes.speedMbps;for(const[t,v]of[['1G',1000],['10G fibre',10000],['100M',100],['2x10G',20000],['2 × 10G',20000],['4×25G',100000],['40/100G',100000],['10/100/1000',1000],['1,000 Mbps',1000],['2,5G',2500],['2.5G',2500],['10GBASE-SR',10000],['1000BASE-T',1000],['100TX',100],['1Tb',1e6],['10 Gbit/s',10000],['64k',.064]])assert.equal(s(t),v,t);for(const t of['','fibre',null,undefined])assert.equal(s(t),null)});

test('nothing nested gets through where a word or a number belongs',()=>{const d=C.newDoc('d'),p=d.pages[0],n=C.node('router',0,0,'R'),bad='"><img src=x>';n.layer=d.layers[0].id;n.stroke=[[bad]];n.strokeWidth=[bad];p.bg=[[bad]];p.tileScale=[bad];n.fill={a:bad};p.items.push(n);d.review={comments:[{id:bad,n:[bad],status:bad,text:'R&D <ok>'}],checklist:[{id:bad,state:bad,label:'a & b'}],history:[{openComments:bad}]};
  C.validate(d);const seen=JSON.stringify([n.stroke,n.strokeWidth,n.fill,p.bg,p.tileScale,d.review.comments[0].id,d.review.comments[0].n,d.review.comments[0].status,d.review.checklist[0].id,d.review.checklist[0].state,d.review.history[0].openComments]);assert.ok(!/[<>]/.test(seen),seen);assert.equal(d.review.comments[0].text,'R&D <ok>');assert.equal(d.review.checklist[0].label,'a & b')});

test('a type named after something built into the language is just an unknown shape',()=>{for(const t of['constructor','toString','__proto__','hasOwnProperty']){assert.equal(Stencils.shapes[t],undefined,t);assert.equal(Shapes.rackItems[t],undefined,t);assert.equal(Shapes.kindOf(t),'unknown',t)}});

test('older drawings learn which built-in shapes take PoE and stream fields',()=>{const d=C.newDoc('d');for(const f of d.fields)if(f.scope)f.scope=f.scope.filter(t=>t!=='rk-switch24'&&!t.startsWith('x-'));C.validate(d);assert.ok(d.fields.find(f=>f.key==='poeBudget').scope.includes('rk-switch24'));assert.ok(d.fields.find(f=>f.key==='bitrate').scope.includes('x-iot-buildings-video-camera'))});

test('a power draw of 0 W is an answer, blank is not',()=>{const n=Shapes.make('rk-server',0,0);n.data={power:0};let s=Racks.specs(n);assert.equal(s.power,0);assert.equal(s.estimated,false);n.data={power:''};s=Racks.specs(n);assert.equal(s.power,350);assert.equal(s.estimated,true);n.data={power:'410'};assert.equal(Racks.specs(n).power,410)});

test('Add to rack goes by what a device is, not what it is called',()=>{const as=(type,name)=>Racks.rackTypeFor({type,labels:[{text:name}]})[0];assert.match(as('server','CORE-SRV-01'),/^rk-server/);assert.match(as('server','VPN-SRV'),/^rk-server/);assert.equal(as('ups','ups-core'),'rk-ups');assert.equal(as('nvr','NVR-WAN'),'rk-nvr');assert.equal(as('image','Core switch 24'),'rk-switch24','a picture has only its name to go by')});

test('spreadsheet guesses know the common product families',()=>{const g=t=>Racks.guessType(t).type;for(const[t,v]of[['Dell PowerEdge R750','rk-server'],['Monitoring server','rk-server'],['Stats collector server','rk-server'],['Taiwan DC server','rk-server'],['Cisco Catalyst 9300-48P','rk-switch'],['Nexus 93180','rk-switch'],['FortiGate 200F','rk-firewall'],['APC UPS 3000','rk-ups']])assert.equal(g(t),v,t)});

test('the browser\'s own pop-ups are gone',()=>{for(const f of fs.readdirSync(path.join(__dirname,'../js')).filter(f=>f.endsWith('.js'))){const t=js(f).replace(/^\s*\/\/.*$/gm,'');assert.ok(!/(?<![\w.])(prompt|confirm|alert)\(/.test(t),f)}});

// ---------- which drawing an undo step belongs to ----------
test('undoing past the opening of another drawing goes back to the first one, and to its file',()=>{const ap=js('app.js'),body=[/^const fileOf=.*$/m,/^function snapshot\(\).*$/m,/^function restore\(s\).*$/m].map(r=>ap.match(r)[0]).join('\n')+'\nreturn{snapshot,restore}';
  const S={doc:{pages:[{items:[]}],name:'A'},pageIndex:0,docId:'a',fileHandle:'a.json',selected:new Set()},env={S,Workspace:{idNow:id=>id==='old'?'own':id},items:()=>[],clearTransient(){},Conn:{reset(){}},changed(){},render(){}};
  const f=new Function(...Object.keys(env),body)(...Object.values(env)),inA=f.snapshot();S.doc={pages:[{items:[]}],name:'B'};S.docId='b';S.fileHandle='b.json';const inB=f.snapshot();
  f.restore(inA);assert.deepEqual([S.doc.name,S.docId,S.fileHandle],['A','a','a.json']);f.restore(inB);assert.deepEqual([S.doc.name,S.docId,S.fileHandle],['B','b','b.json'],'redo goes forward again');
  S.docId='old';const s=f.snapshot();S.docId='own';f.restore(s);assert.equal(S.docId,'own','a drawing that went on in its own copy stays there')});

