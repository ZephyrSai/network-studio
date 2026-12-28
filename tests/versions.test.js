// Version history: which states are kept, which are let go, and that a kept one comes back whole.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path'),vm=require('vm');
const ctx={console,setTimeout,queueMicrotask,Blob,Response,CompressionStream,DecompressionStream,TextEncoder,Uint8Array,ArrayBuffer};ctx.globalThis=ctx;vm.createContext(ctx);
for(const f of['core.js','stencils.js','shapes.js','revisions.js','versions.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',f),'utf8').replace(/^const (\w+)=/m,'var $1=').replace(/\nconst (Shapes|Versions|Revisions)=/,'\nvar $1='),ctx,{filename:f});
vm.runInContext('var S={prefs:{},doc:{display:{fields:[]}}};',ctx);
const{Core:C,Versions:V,Shapes}=ctx,{thin,due,GAP}=V._,MIN=6e4,HOUR=36e5,DAY=24*HOUR,T0=Date.UTC(2026,11,28,12);
// what IndexedDB does for the module, in memory; `limit`: bytes before it says it is full
function memory(limit=Infinity){const m=new Map(),d=new Map(),size=()=>[...m.values()].reduce((k,x)=>k+x.size,0);return{m,d,metas:async doc=>[...m.values()].filter(x=>doc==null||x.doc===doc).map(x=>({...x})),data:async id=>d.get(id),
  add:async(meta,data)=>{if(size()+meta.size>limit)throw Object.assign(Error('The quota has been exceeded.'),{name:'QuotaExceededError'});m.set(meta.id,{...meta});d.set(meta.id,data)},put:async x=>{m.set(x.id,{...x})},del:async ids=>{for(const id of ids){m.delete(id);d.delete(id)}}}}
const drawing=(...names)=>{const doc=C.newDoc('Site');names.forEach((n,i)=>{const s=Shapes.make('switch',100+i*150,100,n);s.id='sw-'+i;doc.pages[0].items.push(s)});return doc};
const rec=(doc,at)=>({id:'d1',doc:JSON.parse(JSON.stringify(doc)),modified:new Date(at).toISOString()});
const meta=(id,at,why='auto')=>({id,at,why,size:1});

test('a state is kept after a pause, or ten minutes after the last one, not at every save',()=>{const now=T0;
  assert.ok(due(now-5e3,null,now),'the first');assert.ok(!due(now-5e3,{at:now-5*MIN},now),'five minutes into the work');assert.ok(due(now-5e3,{at:now-GAP-5e3},now));
  assert.ok(due(now-DAY,{at:now-DAY-3*MIN},now),'what yesterday ended with, although only three minutes newer');assert.ok(!due(now-DAY,{at:now-DAY},now),'that very state again')});

test('thinning: everything for two hours, hourly for a day, daily for a month, weekly after; named ones stay',()=>{const l=[];
  for(let k=0;k<12;k++)l.push(meta('r'+k,T0-k*10*MIN));for(let h=2;h<24;h++)for(const q of[0,20,40])l.push(meta(`h${h}-${q}`,T0-h*HOUR-q*MIN));for(let d=1;d<30;d++)for(const h of[1,5])l.push(meta(`d${d}-${h}`,T0-d*DAY-h*HOUR));for(let w=5;w<9;w++)for(const d of[0,1])l.push(meta(`w${w}-${d}`,T0-w*7*DAY-d*DAY));l.push(meta('mine',T0-200*DAY,'named'),meta('back',T0-100*DAY,'back'));
  const drop=new Set(thin(l,T0)),left=l.filter(m=>!drop.has(m.id));for(let k=0;k<12;k++)assert.ok(left.some(m=>m.id==='r'+k),'recent '+k);assert.ok(left.some(m=>m.id==='mine')&&left.some(m=>m.id==='back'));
  const per=(from,to,slot)=>{const seen=left.filter(m=>m.why==='auto'&&T0-m.at>=from&&T0-m.at<to).map(m=>Math.floor(m.at/slot));assert.equal(new Set(seen).size,seen.length,'one a slot');return seen.length};
  assert.ok(per(2*HOUR,DAY,HOUR)>=20);assert.ok(per(DAY,30*DAY,DAY)>=20);per(30*DAY,99*DAY,7*DAY);assert.ok(left.filter(m=>m.why==='auto').length<=V._.MAX);
  assert.deepEqual([...thin(left,T0)],[],'thinned once is thinned')});

test('keeping, listing and reading back; the same state is not kept twice; edit times alone are no change',async()=>{const b=memory();V._.use(b);const one=drawing('SW-1','Zürich ⇄ 東京'),two=drawing('SW-1');
  const m=await V.keep('d1',rec(one,T0),T0+5e3);assert.ok(m);assert.equal(m.objects,2);assert.equal(await V.keep('d1',rec(two,T0+MIN),T0+2*MIN),null,'too soon');
  const same=rec(one,T0+DAY);same.doc.meta.modified='2026-12-29T00:00:00Z';assert.equal(await V.keep('d1',same,T0+2*DAY),null);assert.ok(await V.keep('d1',rec(two,T0+DAY),T0+2*DAY));
  const l=await V.list('d1');assert.deepEqual([...l.map(x=>x.objects)],[1,2],'newest first');const back=await V.docOf(l[1].id);assert.deepEqual(JSON.parse(JSON.stringify(back.pages)),JSON.parse(JSON.stringify(one.pages)),'every item as it was');
  assert.deepEqual([...await V.list('other')],[]);await V.drop('d1');assert.equal(b.m.size+b.d.size,0);await assert.rejects(V.docOf(l[0].id),/no longer/)});

test('named versions, and a full browser: old automatic ones make way, named ones never',async()=>{const b=memory();V._.use(b);const n=await V.now('d1',drawing('A'),'named','Sent to the client');assert.equal(n.label,'Sent to the client');
  const size=n.size;V._.use(Object.assign(memory(size*4.5),{}));const c=[];for(let k=0;k<3;k++)c.push(await V.keep('d1',rec(drawing('A','B'.repeat(k+1)),T0+k*HOUR),T0+k*HOUR+5e3));assert.ok(c.every(Boolean));
  await V.now('d1',drawing('A','x'),'named','Mine');const last=await V.now('d1',drawing('A','y'),'named','Mine too');assert.ok(last);const l=await V.list('d1');assert.ok(l.filter(m=>m.why==='named').length===2);assert.ok(l.filter(m=>m.why==='auto').length<3);
  assert.ok(await V.room());V._.use(memory());assert.equal(await V.room(),false,'nothing to give')});

test('what changed since a version, in words',()=>{const a=drawing('SW-1','SW-2'),b=C.copy(a);assert.equal(V.sinceText(V.since(a,b)),'No difference in the drawing’s content.');b.pages[0].items[0].labels[0].text='CORE';b.pages[0].items.splice(1,1);const n=Shapes.make('router',0,0,'R');b.pages[0].items.push(n);b.pages.push(C.page('Two'));b.vlans=[{id:10,name:'Users'}];
  assert.equal(V.sinceText(V.since(a,b)),'Since then: 1 added, 1 changed, 1 removed, 1 page more, VLAN registry changed.')});

test('names that are kept carry the date, not “Today”',()=>{const t=V._.dated(Date.now());assert.match(t,/20\d\d/);assert.doesNotMatch(t,/today/i)});
