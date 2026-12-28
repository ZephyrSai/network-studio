// Whole Visio drawings, written here as small packages, read the way the app reads them: page scale, turned text,
// curved connectors, shape data inside groups, hyperlinks, page names.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const {DOMParser}=require('./fixtures/mini-dom.js'),{zip}=require('../js/vsdx.js');
const ctx={console,performance,queueMicrotask,setTimeout,clearTimeout,requestAnimationFrame:()=>0,navigator:{platform:'Mac',userAgent:''},Uint8Array,DataView,TextEncoder,TextDecoder,Blob,Response,DecompressionStream,DOMParser,atob,btoa,localStorage:{getItem:()=>null,setItem(){}}};ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);
const load=f=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8').replace(/^const (\w+)=/m,'var $1=').replace(/\nconst (\w+) ?= ?\(\(\) ?=> ?\{/g,'\nvar $1=(()=>{'),ctx,{filename:f});
for(const f of['core.js','stencils.js','shapes.js','router.js','layout.js','connectors.js','constraints.js','merge.js','racks.js','revisions.js','joinlines.js','packs.js','visio.js'])load(f);
const C=ctx.Core,V=ctx.Visio,M='xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',R='http://schemas.microsoft.com/visio/2010/relationships/',P='<?xml version="1.0"?>';
const cells=o=>Object.entries(o).map(([k,v])=>`<Cell N="${k}" V="${v}"/>`).join('');
const rows=(name,list)=>list?.length?`<Section N="${name}">${list.map((r,i)=>{const{T,N,...c}=r;return`<Row ${T?`T="${T}" IX="${i+1}"`:N?`N="${N}"`:`IX="${i}"`}>${cells(c)}</Row>`}).join('')}</Section>`:'';
const box=[{T:'MoveTo',X:0,Y:0}];
const shape=(id,c,{text,geom,data,links,kids,char}={})=>`<Shape ID="${id}" Type="${kids?'Group':'Shape'}">${cells(c)}${rows('Character',char&&[char])}${rows('Property',data?.map(([l,v],i)=>({N:'P'+i,Label:l,Value:v})))}${rows('Hyperlink',links)}${geom?`<Section N="Geometry" IX="0">${geom.map((g,i)=>{const{T,...x}=g;return`<Row T="${T}" IX="${i+1}">${cells(x)}</Row>`}).join('')}</Section>`:''}${text?`<Text>${text}</Text>`:''}${kids?`<Shapes>${kids.join('')}</Shapes>`:''}</Shape>`;
const rect=(w,h)=>[{T:'MoveTo',X:0,Y:0},{T:'LineTo',X:w,Y:0},{T:'LineTo',X:w,Y:h},{T:'LineTo',X:0,Y:h},{T:'LineTo',X:0,Y:0}];
const at=(x,y,w,h,o={})=>({PinX:x,PinY:y,Width:w,Height:h,LocPinX:w/2,LocPinY:h/2,...o});
function file(pages){const f=[['_rels/.rels',`${P}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${R}document" Target="visio/document.xml"/></Relationships>`],['visio/document.xml',`${P}<VisioDocument ${M}/>`],
  ['visio/_rels/document.xml.rels',`${P}<Relationships><Relationship Id="r1" Type="${R}pages" Target="pages/pages.xml"/></Relationships>`],
  ['visio/pages/pages.xml',`${P}<Pages ${M}>${pages.map((p,i)=>`<Page ID="${i}" Name="${p.name||'Page-'+(i+1)}" NameU="${p.nameU||'Page-'+(i+1)}"><PageSheet>${cells({PageWidth:p.W||10,PageHeight:p.H||8,PageScale:1,DrawingScale:p.scale||1})}</PageSheet><Rel r:id="r${i+1}"/></Page>`).join('')}</Pages>`],
  ['visio/pages/_rels/pages.xml.rels',`${P}<Relationships>${pages.map((p,i)=>`<Relationship Id="r${i+1}" Type="${R}page" Target="page${i+1}.xml"/>`).join('')}</Relationships>`],
  ...pages.map((p,i)=>[`visio/pages/page${i+1}.xml`,`${P}<PageContents ${M}><Shapes>${p.shapes.join('')}</Shapes>${p.connects?`<Connects>${p.connects}</Connects>`:''}</PageContents>`])];
  return Object.assign(new Blob([zip(f.map(([name,data])=>({name,data})))]),{name:'test.vsdx'})}
const read=async(pages,opt)=>(await V.drawingToDoc(file(pages),opt)).doc,mm=25.4*C.PX,near=(a,b,e=1.5)=>assert.ok(Math.abs(a-b)<=e,`${a} ≈ ${b}`);
const eq=(a,b)=>assert.deepEqual(JSON.parse(JSON.stringify(a)),b);

test('a 1:100 plan comes in at paper size, with the text and lines of the same drawing at 1:1',async()=>{
  const at100=k=>[shape(1,at(3*k,4*k,2*k,1*k,{LineWeight:.02}),{text:'Lobby',geom:rect(2*k,1*k),char:{Size:.1667}}),shape(2,{...at(5*k,4*k,2*k,0),BeginX:4*k,BeginY:4*k,EndX:8*k,EndY:4*k,LineWeight:.02},{text:'42 m',geom:[{T:'MoveTo',X:0,Y:0},{T:'LineTo',X:4*k,Y:0}]})];
  const a=(await read([{shapes:at100(1)}])).pages[0],b=(await read([{W:1000,H:800,scale:100,shapes:at100(100)}])).pages[0];
  assert.equal(b.customW,254);assert.equal(b.customW,a.customW);const n=p=>p.items.find(x=>x.kind==='node'),e=p=>p.items.find(x=>x.kind==='edge');
  for(const k of['x','y','w','h'])near(n(b)[k],n(a)[k],.5);near(n(b).labels[0].size,n(a).labels[0].size,.01);assert.ok(n(b).labels[0].size>10);near(n(b).labels[0].x,n(a).labels[0].x,.5);near(n(b).labels[0].y,n(a).labels[0].y,.5);assert.equal(e(b).strokeWidth,e(a).strokeWidth);assert.equal(e(b).labels[0].size,e(a).labels[0].size);near(e(b).points[1][0],e(a).points[1][0],.5)});

test('text turns with its shape, with TxtAngle, and both together',async()=>{
  const t=Math.PI/2,p=(await read([{shapes:[shape(1,at(2,2,2,1,{Angle:t}),{text:'up',geom:rect(2,1)}),shape(2,at(5,2,2,1,{TxtAngle:t}),{text:'up',geom:rect(2,1)}),shape(3,at(8,2,2,1,{Angle:t,TxtAngle:-t}),{text:'level',geom:rect(2,1)}),shape(4,at(5,6,3,.5,{Angle:t}),{text:'text only, turned'}),shape(5,at(2,6,2,1),{text:'plain',geom:rect(2,1)})]}])).pages[0],by=s=>p.items.filter(n=>n.labels?.[0]?.text===s);
  eq(by('up').map(n=>n.labels[0].rotation),[-90,-90]);assert.equal(by('level')[0].labels[0].rotation,0);assert.equal(by('plain')[0].labels[0].rotation,0);
  // each label's middle is the middle of its shape
  for(const n of[...by('up'),...by('level'),...by('plain')]){const q=C.bounds([{...n,kind:'text',x:n.labels[0].x,y:n.labels[0].y,w:0,h:0}],true),l=n.labels[0],m=C.labelMetrics(l,l.text),a=l.rotation*Math.PI/180,dx=m.left+m.w/2,dy=m.top+m.h/2;near(l.x+dx*Math.cos(a)-dy*Math.sin(a),n.x+n.w/2,3);near(l.y+dx*Math.sin(a)+dy*Math.cos(a),n.y+n.h/2,3)}
  const only=by('text only, turned')[0];assert.equal(only.kind,'text');assert.equal(only.labels[0].rotation,-90);near(only.w,.5*mm);near(only.h,3*mm);near(only.x+only.w/2,5*mm)});

test('a caption inside a turned group keeps both angles',async()=>{const t=Math.PI/2;const n=(await read([{shapes:[shape(1,at(4,4,4,2,{Angle:t}),{geom:rect(4,2),kids:[shape(2,at(2,1,2,.5,{TxtAngle:-t}),{text:'level'}),shape(3,at(2,.4,2,.5),{text:'turned'})]})]}])).pages[0].items[0];eq(n.labels.map(l=>[l.text,l.rotation]),[['level',0],['turned',-90]])});

test('curved connectors stay curved; a hop over another line stays straight',async()=>{
  const line=(id,geom,b=[1,1],e=[5,1])=>shape(id,{...at((b[0]+e[0])/2,(b[1]+e[1])/2,e[0]-b[0],e[1]-b[1]),BeginX:b[0],BeginY:b[1],EndX:e[0],EndY:e[1],LocPinX:(e[0]-b[0])/2,LocPinY:(e[1]-b[1])/2},{geom});
  const one=async(geom,b,e)=>(await read([{shapes:[line(1,geom,b,e)]}],{join:false})).pages[0].items[0];
  const arc=await one([{T:'MoveTo',X:0,Y:0},{T:'ArcTo',X:4,Y:0,A:1}]);assert.equal(arc.curve,'smooth');const low=Math.max(...arc.points.map(q=>q[1])),mid=arc.points.reduce((a,q)=>q[1]>a[1]?q:a);near(low-arc.points[0][1],1*mm,3);near(mid[0],3*mm,30);// a bow of 1 in, bulging right of the way it runs: down
  const bez=await one([{T:'MoveTo',X:0,Y:0},{T:'RelCubBezTo',X:1,Y:1,A:.5,B:0,C:.5,D:1}],[1,1],[5,3]);assert.equal(bez.curve,'smooth');assert.ok(bez.points.length>=5);const m=bez.points[Math.floor(bez.points.length/2)];near(m[0],3*mm,2);near(m[1],(8-2)*mm,2);
  const nurbs=await one([{T:'MoveTo',X:0,Y:0}]);assert.notEqual(nurbs.curve,'smooth');
  const hop=await one([{T:'MoveTo',X:0,Y:0},{T:'LineTo',X:1.9,Y:0},{T:'ArcTo',X:2.1,Y:0,A:.1},{T:'LineTo',X:4,Y:0}]);assert.notEqual(hop.curve,'smooth');assert.ok(hop.points.every(q=>Math.abs(q[1]-hop.points[0][1])<1));
  const corner=await one([{T:'MoveTo',X:0,Y:0},{T:'LineTo',X:2,Y:0},{T:'LineTo',X:2,Y:2},{T:'LineTo',X:4,Y:2}],[1,1],[5,3]);assert.equal(corner.routing,'hv');assert.equal(corner.points.length,4)});

test('shape data inside a group, hyperlinks, page names and every line of a container title come across',async()=>{
  const d=await read([{name:'Overview',nameU:'Page-1',shapes:[shape(1,at(2,2,2,1),{geom:rect(2,1),data:[['Location','Room 1']],kids:[shape(2,at(1,.5,1,.5),{geom:rect(1,.5),data:[['IP Address','10.0.0.5'],['Location','ignored'],['Circuit ref','QX-9']]})]}),
      shape(3,at(6,2,2,1),{geom:rect(2,1),links:[{Address:'',SubAddress:'Rack room',Description:'Racks'},{Address:'https://example.com/a',Default:1}]}),shape(4,at(6,5,2,1),{geom:rect(2,1),links:[{Address:'',SubAddress:'Rack room/Sheet.4'}]}),shape(5,at(2,5,2,1),{geom:rect(2,1),links:[{Address:'javascript:alert(1)'}]}),shape(6,at(8,6,1,1),{geom:rect(1,1),links:[{Address:'..\\plans\\site.vsdx'}]})]},{name:'Rack room',nameU:'Page-2',shapes:[]}]);
  eq(d.pages.map(p=>p.name),['Overview','Rack room']);const n=d.pages[0].items;assert.equal(n[0].data.ip,'10.0.0.5');assert.equal(n[0].data.location,'Room 1');assert.equal(n[0].data.circuit_ref,'QX-9');
  assert.equal(n[1].url,'https://example.com/a');assert.equal(n[1].data.link_2,'Rack room');assert.equal(n[2].url,'#page:'+d.pages[1].id);assert.equal(n[3].url,undefined);assert.equal(n[4].url,undefined);assert.equal(n[4].data.link,'..\\plans\\site.vsdx');C.validate(JSON.parse(JSON.stringify(d)));
  const z=(await read([{shapes:[shape(1,at(4,4,4,3),{geom:rect(4,3),text:'Server room\nLevel 2'}).replace('<Section N="Geometry"','<Section N="User"><Row N="msvStructureType"><Cell N="Value" V="Container"/></Row></Section><Section N="Geometry"')]}])).pages[0].items[0];assert.equal(z.kind,'zone');assert.equal(z.labels[0].text,'Server room · Level 2')});
