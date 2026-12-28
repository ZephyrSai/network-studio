// Drawings come from links, files and the clipboard: nothing in one may reach the page as markup, and nothing a person typed may be changed on the way in.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const C=require('../js/core.js');
const BAD='#000"/><image href="x" onerror="alert(1)"/><g color="#000';
const doc=()=>{const d=C.newDoc('d'),p=d.pages[0],a=C.node('router',0,0,'A'),b=C.node('switch',200,0,'B'),e=C.edge([[0,0],[1,1]],{node:a.id,port:a.ports[1].id},{node:b.id,port:null});for(const n of[a,b,e])n.layer=d.layers[0].id;p.items.push(a,b,e);return{d,p,a,b,e}};
const markup=v=>/[<>"'&]/.test(v);

test('colours, styles and types lose anything that could end an attribute',()=>{const{d,p,a,e}=doc();a.stroke=a.fill=BAD;a.display='card" x="';a.dash='4 4"';a.labels[0].color=BAD;a.labels[0].font='Georgia"';e.stroke=e.linkType=BAD;p.bg=BAD;d.theme=BAD;d.vlans=[{id:10,name:'Users & guests',color:BAD}];d.display.colorBy='vlan"';d.display.colorMap={vlan:{'10':BAD}};d.linkStyles={eth:{stroke:BAD,label:'Copper <1G>'}};
  const o=C.validate(d);for(const v of[a.stroke,a.fill,a.display,a.dash,a.labels[0].color,a.labels[0].font,e.stroke,e.linkType,p.bg,o.theme,o.vlans[0].color,o.display.colorBy,o.display.colorMap.vlan['10'],o.linkStyles.eth.stroke])assert.ok(!markup(v),v);
  assert.equal(o.vlans[0].name,'Users & guests');assert.equal(o.linkStyles.eth.label,'Copper <1G>')});

test('what a person typed is untouched',()=>{const{d,p,a,e}=doc(),t='R&D "core" <b>it\'s</b>';a.labels[0].text=t;a.data={hostname:t,notes:t,color:t,id:t};a.ports[0].name=t;e.fromIf=t;p.name=t;d.name=t;d.meta.author=t;d.layers[0].name=t;d.fields.push({key:'zz',label:t});p.items.push({id:'tb',kind:'table',x:0,y:0,w:10,h:10,cols:[50],rowH:20,rows:[[t]],labels:[]});
  C.validate(d);assert.equal(a.labels[0].text,t);assert.deepEqual(a.data,{hostname:t,notes:t,color:t,id:t});for(const v of[a.ports[0].name,e.fromIf,p.name,d.name,d.meta.author,d.layers[0].name,d.fields.at(-1).label,p.items.at(-1).rows[0][0]])assert.equal(v,t)});

test('ids are cleaned the same way everywhere, so links, layers and backgrounds still match',()=>{const{d,p,a,e}=doc();a.id='dev"1';a.ports[1].id='p<1>';e.from={node:'dev"1',port:'p<1>'};d.layers[0].id='l\'1';for(const n of p.items)n.layer='l\'1';const bg=C.page('BG');bg.id='bg"';bg.isBackground=true;d.pages.push(bg);p.background='bg"';
  C.validate(d);assert.equal(a.id,'dev1');assert.deepEqual(e.from,{node:'dev1',port:'p1'});assert.equal(a.ports[1].id,'p1');assert.equal(a.layer,d.layers[0].id);assert.equal(p.background,bg.id);assert.ok(!markup(d.layers[0].id+bg.id))});

test('sizes are numbers or gone',()=>{const{d,p,a}=doc();p.customW='420"><img>';p.customH='297';p.tileScale='x';a.strokeWidth='2';a.opacity='<';p.items.push({id:'tb',kind:'table',x:0,y:0,w:10,h:10,cols:['60','"',0],rowH:'20',rows:[['']],labels:[]});C.validate(d);assert.equal(p.customW,undefined);assert.equal(p.customH,297);assert.equal(p.tileScale,undefined);assert.equal(a.strokeWidth,2);assert.equal(a.opacity,undefined);assert.deepEqual(p.items.at(-1).cols,[60,100,100]);assert.equal(p.items.at(-1).rowH,20)});

test('links that would run something are dropped; ordinary ones stay',()=>{for(const u of['javascript:alert(1)',' java\nscript:alert(1)','JavaScript:x','data:text/html,<b>','vbscript:x','\u0001javascript:x']){const{d,a}=doc();a.url=u;C.validate(d);assert.equal(a.url,undefined,JSON.stringify(u))}
  for(const u of['https://example.com/a?b=1&c="d"','http://10.0.0.1:8080','mailto:noc@example.com','ssh://10.0.0.1','#page:abc','intranet/page','10.0.0.1']){const{d,a}=doc();a.url=u;C.validate(d);assert.equal(a.url,u)}});

test('a clean drawing passes through unchanged, twice',()=>{const{d}=doc(),before=JSON.stringify(d);C.validate(d);assert.equal(JSON.stringify(d),before);C.clean(d);assert.equal(JSON.stringify(d),before)});

test('older drawings go through the same gate',()=>{const v2={version:2,name:'old',pages:[{...C.page('P'),items:[{...C.node('router',0,0,'R'),stroke:BAD}]}]};assert.ok(!markup(C.migrate(v2).pages[0].items[0].stroke));
  const v1={nodes:[{id:'n',type:'router',x:0,y:0,w:60,h:60,label:'R',lx:0,ly:80,color:BAD,ports:[]}],edges:[]};assert.ok(!markup(C.migrate(v1).pages[0].items[0].stroke))});

test('the page itself only allows the app\'s own scripts, and has none inline',()=>{const h=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),csp=/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(h);assert.ok(csp);assert.match(csp[1],/script-src 'self';/);assert.ok(!/script-src[^;]*unsafe/.test(csp[1]));assert.ok(h.indexOf('Content-Security-Policy')<h.indexOf('<link'),'before anything is loaded');assert.ok(!/\son\w+=/i.test(h.replace(/<!--[\s\S]*?-->/g,'')),'no inline handlers');assert.ok(!/<script(?![^>]*\ssrc=)/i.test(h),'no inline scripts')});

test('scripts are deferred: with a policy in the page the browser no longer fetches ahead, and would load them one after another',()=>{
  const tags=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8').match(/<script[^>]*>/g);assert.ok(tags.length>40);for(const t of tags)assert.match(t,/^<script defer src="js\//)});
