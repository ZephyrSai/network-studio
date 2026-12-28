// Rack engine: which equipment sits in which rack and U, free space, placing / resizing / moving by U (never on top of
// something else), U locks, rack units linked to drawing devices, and power / heat / depth checks.
const Racks=(()=>{
const C=Core;
const RU=()=>Shapes.RU,inner=r=>Shapes.rackInner(r);
const isRack=n=>n?.type==='rack',isItem=n=>n?.kind==='node'&&!!Shapes.rackItems[n.type];
// 'u' sits in U slots; 'side' is a vertical 0U PDU in a side channel; 'roof' is the fan tray on the cabinet roof
const mountOf=n=>Shapes.rackItems[typeof n==='string'?n:n?.type]?.mount||'u';
const isU=n=>isItem(n)&&mountOf(n)==='u',isZeroU=n=>isItem(n)&&mountOf(n)!=='u';
const heightU=n=>Math.max(1,Math.round(n.h/RU()));
const units=r=>r.units||42;
const within=(c,b)=>c[0]>=b.x-1&&c[0]<=b.x+b.w+1&&c[1]>=b.y-1&&c[1]<=b.y+b.h+1;
// the front cabinet only (r.w also covers the rear and plan views)
const frontRect=r=>{const f=Shapes.rackFrame(r);return{x:r.x,y:r.y,w:f.w,h:f.h}};
// A unit sits on the front rails, or on the rear ones: then it stands in the rear view, where it is seen. It spans the rack, or its left or right half as seen from that side (half).
const rearDX=r=>r?.views?.rear?Shapes.rackDims(r).rear:null;
const innerOf=(r,rear)=>{const i=inner(r);if(rear)i.x+=rearDX(r)||0;return i};
const rearRect=r=>{const d=rearDX(r);return d==null?null:{...frontRect(r),x:r.x+d}};
const isRear=(r,n)=>{const b=rearRect(r);return!!b&&within(C.center(n),b)};
const halfOf=n=>n.half==='left'||n.half==='right'?n.half:null;
const seatOf=(r,n)=>({rear:isRear(r,n),half:halfOf(n)}),FRONT={rear:false,half:null};
const seatsClash=(a,b)=>a.rear===b.rear&&(!a.half||!b.half||a.half===b.half);
const seatText=s=>[s.rear?'rear':'',s.half?s.half+' half':''].filter(Boolean).join(', ');
// The rack whose U area is under a point, and the side: {r, rear}
function slotAt(racks,x,y){for(const r of racks)for(const rear of rearDX(r)==null?[false]:[false,true])if(within([x,y],innerOf(r,rear)))return{r,rear};return null}
// The part of its slot a unit fills, before any inset.
const seatRect=(r,s)=>{const i=innerOf(r,s.rear);return s.half?{...i,x:i.x+(s.half==='right'?i.w/2:0),w:i.w/2}:i};
function contents(r,items){const boxes=(rearDX(r)==null?[false]:[false,true]).map(b=>{const i=innerOf(r,b);return{x:i.x-1,y:i.y-1,w:i.w+2,h:i.h+2}});return items.filter(n=>isU(n)&&boxes.some(b=>C.inside(C.box(n),b)))}
// 0U PDUs and the roof fan tray standing on a rack's front cabinet (mounted or not — see where())
function extras(r,items){const b=frontRect(r);return items.filter(n=>isZeroU(n)&&within(C.center(n),b))}
function rackOf(n,items){const c=C.center(n),z=isZeroU(n);return items.find(r=>isRack(r)&&(within(c,z?frontRect(r):inner(r))||!z&&rearDX(r)!=null&&within(c,innerOf(r,true))))||null}
const channel=(r,side)=>{const f=Shapes.rackFrame(r),i=inner(r);return{x:side==='left'?r.x:r.x+f.w-f.side,y:i.y,w:f.side,h:i.h}};
// How an item is mounted in r: {mount:'u'|'left'|'right'|'roof'|'loose', u, h}
function where(r,n){const m=mountOf(n);if(m==='u'){const s=seatOf(r,n);return{mount:'u',u:uOf(r,n),h:heightU(n),...(s.rear?{rear:true}:{}),...(s.half?{half:s.half}:{})}}
  if(m==='side'){if(r.sides)for(const side of['left','right'])if(C.inside(C.box(n),channel(r,side),1))return{mount:side,u:uOf(r,n),h:heightU(n)};return{mount:'loose'}}
  return r.roof&&C.center(n)[1]<r.y+Shapes.rackFrame(r).roof?{mount:'roof'}:{mount:'loose'}}
const fansOf=n=>Math.max(1,Math.min(6,Math.round(+n.data?.fans||4)));
const span=(u,h)=>`U${u}${h>1?'–'+(u+h-1):''}`;
function position(r,n){const w=where(r,n);return w.mount==='u'?[span(w.u,w.h),seatText(w)].filter(Boolean).join(' · '):w.mount==='left'||w.mount==='right'?`0U ${w.mount} · ${span(w.u,w.h)}`:w.mount==='roof'?`Roof · ${fansOf(n)} fan${fansOf(n)>1?'s':''}`:'not mounted'}
const uOf=(r,n)=>Shapes.rackU(r,n);// lowest U the item occupies (1 = bottom)
// U → unit: everything in the rack, or with a seat only what would be in its way.
function occupied(r,items,except,seat){const set=new Map();for(const n of contents(r,items)){if(except?.has(n.id)||seat&&!seatsClash(seatOf(r,n),seat))continue;const u=uOf(r,n);for(let k=0;k<heightU(n);k++)set.set(u+k,n)}return set}
function fits(r,items,u,h,except,seat=FRONT){if(u<1||u+h-1>units(r))return false;const occ=occupied(r,items,except,seat);for(let k=0;k<h;k++)if(occ.has(u+k))return false;return true}
// A free run of h U: from the top (default), the bottom, or nearest to a U. Filling a rack, U that are free front and rear go first.
function findSlot(r,items,h,{order='top',near=null,except,seat=FRONT}={}){let c=[];for(let u=1;u+h-1<=units(r);u++)if(fits(r,items,u,h,except,seat))c.push(u);if(!c.length)return null;if(near==null&&rearDX(r)!=null){const other={rear:!seat.rear,half:null},both=c.filter(u=>fits(r,items,u,h,except,other));if(both.length)c=both}if(near!=null)return c.sort((a,b)=>Math.abs(a-near)-Math.abs(b-near)||b-a)[0];return order==='top'?c.at(-1):c[0]}
function freeU(r,items){return units(r)-[...occupied(r,items).keys()].length}
// ---------- 0U side channels and the roof ----------
function sideOccupied(r,items,side,except){const m=new Map();for(const n of extras(r,items)){if(except?.has(n.id))continue;const w=where(r,n);if(w.mount===side)for(let k=0;k<w.h;k++)m.set(w.u+k,n)}return m}
function sideFits(r,items,side,u,len,except){if(u<1||u+len-1>units(r))return false;const occ=sideOccupied(r,items,side,except);for(let k=0;k<len;k++)if(occ.has(u+k))return false;return true}
// A free run for a PDU of len U: on the preferred side, then the other; shorten: else the longest free run (≥ 4U).
function findSide(r,items,len,{prefer='left',near=null,except,shorten=false}={}){const sides=[prefer,prefer==='left'?'right':'left'];len=Math.min(len,units(r));
  for(const side of sides){const c=[];for(let u=1;u+len-1<=units(r);u++)if(sideFits(r,items,side,u,len,except))c.push(u);if(c.length)return{side,u:near!=null?c.sort((a,b)=>Math.abs(a-near)-Math.abs(b-near)||a-b)[0]:c[0],len}}
  if(shorten)for(const side of sides){const occ=sideOccupied(r,items,side,except);let best=null,start=null;for(let u=1;u<=units(r)+1;u++){const free=u<=units(r)&&!occ.has(u);if(free&&start==null)start=u;if(!free&&start!=null){if(u-start>=4&&(!best||u-start>best.len))best={side,u:start,len:u-start};start=null}}if(best)return best}
  return null}
function placeSide(r,n,side,u,len){const ch=channel(r,side),i=inner(r);n.w=Shapes.rackItems[n.type]?.w||20;n.h=len*RU();C.move(n,ch.x+4-n.x,i.y+i.h-(u-1)*RU()-n.h-n.y);
  const l=n.labels?.[0];if(l&&!l.anchor){l.rotation=-90;l.align='middle';l.size=l.size||8.5;l.x=n.x+8+l.size*.36;l.y=n.y+n.h/2}if(len>=units(r))n.fullHeight=true;else delete n.fullHeight}
// Where a side PDU of a new length goes: its lowest U if there is room, else its top U, else the nearest free run on
// that side (null if none).
function sideLength(r,items,n,len){const w=where(r,n);if(w.mount!=='left'&&w.mount!=='right')return null;const H=units(r),ex=new Set([n.id]);len=Math.max(1,Math.min(H,Math.round(+len)||0));
  const u=[Math.min(w.u,H-len+1),w.u+w.h-len].find(u=>u>=1&&sideFits(r,items,w.mount,u,len,ex));if(u!=null)return{side:w.mount,u,len};
  const c=[];for(let k=1;k+len-1<=H;k++)if(sideFits(r,items,w.mount,k,len,ex))c.push(k);c.sort((a,b)=>Math.abs(a-w.u)-Math.abs(b-w.u)||a-b);return c.length?{side:w.mount,u:c[0],len}:null}
const roofItem=(r,items)=>extras(r,items).find(n=>where(r,n).mount==='roof')||null;
function placeRoof(r,n){const i=inner(r),t=Shapes.rackItems[n.type];n.w=t?.w||170;n.h=t?.h||16;C.move(n,i.x+10-n.x,r.y+3-n.y);const l=n.labels?.[0];if(l&&!l.anchor){l.rotation=0;l.align='start';l.size=l.size||8.5;l.x=n.x+6;l.y=n.y+n.h/2+l.size*.36}}
function resize(r){const D=Shapes.rackDims(r);r.w=D.w;r.h=D.h}
// Rear labels sit where the unit is drawn in the rear view; keep them there when the cabinet changes shape.
const rearSpots=(r,items)=>contents(r,items).flatMap(n=>isRear(r,n)?[{n,unit:true,dx:n.x-innerOf(r,true).x}]:(n.labels||[]).filter(l=>l.view==='rear').map(l=>({n,l,dx:l.x-(r.x+Shapes.rearX(r,n))})));
const reRear=(r,spots)=>{for(const s of spots)if(s.unit)C.move(s.n,innerOf(r,true).x+s.dx-s.n.x,0);else s.l.x=r.x+Shapes.rearX(r,s.n)+s.dx};
// Turn the 0U side channels / roof band on or off. Side channels widen the cabinet outwards so units, ports and
// links stay put — unless something stands in the way on the left, then everything in the rack shifts right
// instead. The roof grows upwards so the floor line stays. Off is refused while something is mounted there.
// → {ok, reason, blockers, moved:[ids], dx, band}; the caller makes room for the growth and re-routes links.
// What stands in the way of the cabinet growing into band — not its own equipment, links, pinned blocks, the item
// being mounted (ignore), zones (they grow around their members) or a shape the rack stands on.
function inWay(r,items,band,ignore){const own=new Set([r.id,...contents(r,items).map(n=>n.id),...extras(r,items).map(n=>n.id),...(ignore||[])]),f=frontRect(r),mid=[f.x+f.w/2,f.y+f.h/2];
  return items.filter(n=>{if(own.has(n.id)||n.kind==='edge'||n.kind==='zone'||n.pin)return false;const b=C.bounds([n]);return!within(mid,b)&&C.overlaps(b,band)})}
function setFrame(r,items,want={},{margin=0,ignore}={}){const out={ok:true,moved:[],dx:0,band:null},own=new Set([r.id,...contents(r,items).map(n=>n.id),...extras(r,items).map(n=>n.id)]);
  if(want.sides!=null&&!!want.sides!==!!r.sides){const spots=rearSpots(r,items),S0=Shapes.RACK.side;
    if(want.sides){const f=Shapes.rackFrame(r),band={x:r.x-S0,y:r.y,w:S0,h:f.h},blocked=r.x-S0<margin||inWay(r,items,band,ignore).length>0;
      if(blocked){const mv=items.filter(n=>own.has(n.id)&&n.id!==r.id);for(const n of mv)C.move(n,S0,0);for(const l of r.labels||[])l.x+=S0;out.moved=mv.map(n=>n.id);out.dx=S0}else r.x-=S0;r.sides=true}
    else{const on=extras(r,items).filter(n=>{const m=where(r,n).mount;return m==='left'||m==='right'});if(on.length)return{...out,ok:false,reason:'side',blockers:on};r.x+=S0;delete r.sides}
    resize(r);reRear(r,spots);for(const s of spots)if(s.unit&&!out.moved.includes(s.n.id))out.moved.push(s.n.id)}
  if(want.roof!=null&&!!want.roof!==!!r.roof){const R0=Shapes.RACK.roof;
    if(want.roof){r.y-=R0;for(const l of r.labels||[])if(l.y<=r.y+R0+2)l.y-=R0;r.roof=true;resize(r);out.band={x:r.x,y:r.y,w:r.w,h:R0}}
    else{const t=roofItem(r,items);if(t)return{...out,ok:false,reason:'roof',blockers:[t]};delete r.roof;r.y+=R0;for(const l of r.labels||[])if(l.y<=r.y+2)l.y+=R0;resize(r)}}
  return out}
// New rack height with the floor where it is (U numbers count from the bottom); full-height PDUs follow.
function setUnits(r,u,items){u=Math.round(+u);if(!(u>=1))return{ok:false,blocker:'Enter a height in U.'};if(u<units(r)){const all=[...contents(r,items),...extras(r,items)];
    for(const n of all){const w=where(r,n);if(w.u!=null&&w.u+w.h-1>u&&!(n.fullHeight&&w.u===1))return{ok:false,blocker:`${n.labels?.[0]?.text||Shapes.nameOf(n.type)} ${mountOf(n)==='side'?'reaches':'is at'} U${w.u+w.h-1} — ${mountOf(n)==='side'?'shorten it':'move it down'} first.`}}}
  const side=extras(r,items).filter(n=>n.fullHeight&&(where(r,n).mount==='left'||where(r,n).mount==='right')).map(n=>[n,where(r,n).mount]),roof=roofItem(r,items),f0=Shapes.rackFrame(r).h;
  r.units=u;const dy=f0-Shapes.rackFrame(r).h;r.y+=dy;for(const l of r.labels||[])l.y+=dy;if(roof)C.move(roof,0,dy);resize(r);for(const[n,sd]of side)placeSide(r,n,sd,1,u);return{ok:true}}
// Put n so its lowest U is u.
// How far a picture unit stands in from each rail, as shares of the slot's width. Built-in faces always span it. Never so far that nothing is left, whatever a file says.
const insetOf=n=>{if(Shapes.rackItems[n?.type]?.face!=='art'||!Array.isArray(n.inset))return[0,0];const l=Math.max(0,+n.inset[0]||0),e=Math.max(0,+n.inset[1]||0);return l+e>.8?[0,0]:[l,e]};
const pad=n=>n.half?10:12;
function setInset(r,n,l,e){const rear=isRear(r,n)?[]:rearSpots(r,[n]);if(l<.002&&e<.002)delete n.inset;else n.inset=[+l.toFixed(4),+e.toFixed(4)];placeAt(r,n,uOf(r,n));reRear(r,rear)}
// (a half-width unit is on the other side when seen from behind, so its rear label is put there again)
function placeAt(r,n,u,seat=seatOf(r,n)){const was=n.half,i=seatRect(r,seat),h=heightU(n)*RU(),[a,b]=insetOf(n);if(seat.half)n.half=seat.half;else delete n.half;n.h=h;n.w=i.w*(1-a-b);C.move(n,i.x+a*i.w-n.x,i.y+i.h-(u-1)*RU()-h-n.y);const l=n.labels?.find(x=>x.view!=='rear');if(l&&!l.anchor){l.align='start';l.x=n.x+pad(n);l.size=seat.half?8:heightU(n)>1?10:8.5;l.y=n.y+n.h/2+l.size*.36;for(const b of n.labels)if(b.view==='rear'){b.size=l.size;b.y=l.y;if((n.half||was)&&!seat.rear&&rearDX(r)!=null)b.x=r.x+Shapes.rearX(r,n)+pad(n)}}}
// Rear view labels: a unit in a rack that shows its rear view carries a second, real label there — movable and
// editable like the front one. It repeats the front text until it is edited, and goes when the view does.
// A unit on the rear rails covers what is behind it: `under` keeps such a name from being drawn across its face.
function syncRear(items){let changed=false;const backs=new Map(),backOf=r=>backs.get(r)||backs.set(r,contents(r,items).filter(x=>isRear(r,x))).get(r);for(const n of items){if(!isItem(n))continue;if(isZeroU(n)){const k=(n.labels||[]).findIndex(l=>l.view==='rear');if(k>=0){n.labels.splice(k,1);changed=true}continue}const r=rackOf(n,items),on=!!r?.views?.rear&&!isRear(r,n);let i=(n.labels||[]).findIndex(l=>l.view==='rear');
  if(!on){if(i>=0){n.labels.splice(i,1);changed=true}continue}const front=n.labels?.find(l=>l.view!=='rear');if(!front)continue;
  if(i<0){n.labels.push({...C.copy(front),id:C.uid(),view:'rear',src:front.text,anchor:undefined,align:'start',x:r.x+Shapes.rearX(r,n)+pad(n),y:front.y});changed=true;i=n.labels.length-1}
  else{const l=n.labels[i];if(l.src===l.text&&front.text!==l.text){l.text=l.src=front.text;changed=true}}
  const l=n.labels[i],under=backOf(r).some(x=>within([l.x+1,l.y-l.size*.36],x));if(under!==!!l.under){if(under)l.under=true;else delete l.under;changed=true}}return changed}
// New height, keeping the top U where it was if there is room, else the bottom U, else the nearest free run.
function setHeight(r,n,hU,items){const cur=uOf(r,n),top=cur+heightU(n)-1,exc=new Set([n.id]),seat=seatOf(r,n);let u=[top-hU+1,cur].find(x=>fits(r,items,x,hU,exc,seat));if(u==null)u=findSlot(r,items,hU,{near:cur,except:exc,seat});if(u==null)return null;n.h=hU*RU();placeAt(r,n,u);return u}
function moveTo(r,n,u,items){if(!fits(r,items,u,heightU(n),new Set([n.id]),seatOf(r,n)))return false;placeAt(r,n,u);return true}
// Front or rear rails, whole width or half: same U when that is free there, else the nearest. → the U, or null when there is no room. The rear needs the rear view on (the caller sees to it).
function setSeat(r,n,want,items){const seat={...seatOf(r,n),...want},h=heightU(n),cur=uOf(r,n),ex=new Set([n.id]);if(seat.rear&&rearDX(r)==null)return null;const u=fits(r,items,cur,h,ex,seat)?cur:findSlot(r,items,h,{near:cur,except:ex,seat});if(u==null)return null;placeAt(r,n,u,seat);return u}
// Front and rear units in the same U that are too deep together. Left from the front is right from the rear, so two halves of the same name pass each other.
function depthClashes(rows,usable){const out=[];for(const a of rows)for(const b of rows)if(!a.rear&&b.rear&&a.u<b.u+b.h&&b.u<a.u+a.h&&!(a.half&&b.half&&a.half===b.half)&&a.depth+b.depth>usable)out.push([a,b]);return out}
const uLocked=(n,r)=>!!(n.uLock||r?.lockItems);

// Which rack unit stands for a drawing device: [type pattern, rack item, U].
const MAP=[[/firewall|utm|ngfw|waf/,'rk-firewall',1],[/router|sdwan|wanopt|wan|vpn/,'rk-router',2],[/l3switch|coreswitch|core|switch|hub/,'rk-switch',1],
  [/nvr|vms|recorder/,'rk-nvr',2],[/san|storage|nas|backup|tape/,'rk-storage',2],[/hypervisor|esx|blade/,'rk-server2',2],[/server|dns|dhcp|ad|mail|web|app|db|sql|proxy|ids|ips|siem|nms|syslog|controller|wlc|loadbalanc|load|lb|scada|historian/,'rk-server',1],
  [/ups/,'rk-ups',2],[/pdu|power/,'rk-pdu',1],[/patch/,'rk-patch',1],[/fib|odf/,'rk-fiber',1],[/kvm|console/,'rk-kvm',1],[/media|converter/,'rk-shelf',2]];
const VPDU=/vertical|\b0 ?u\b|zero-?u|vpdu/,ROOFFAN=t=>/roof|top[- ]mount/.test(t)&&/fan|cool/.test(t);
function rackTypeFor(n){const t=(n.type+' '+(n.labels?.[0]?.text||'')).toLowerCase();if(Shapes.rackItems[n.type])return[n.type,Shapes.rackItems[n.type].u];
  if(/pdu|power/.test(t)&&VPDU.test(t))return['rk-vpdu',0];const own=rackMatch(n);if(own)return own;for(const[re,rt,u]of MAP)if(wordHit(re,t))return[/24/.test(t)&&rt==='rk-switch'?'rk-switch24':rt,u];return['rk-server',1]}
// The rack unit a device plainly is, or null: no default, 0U doesn't count, and short words count only whole ('ad' isn't radio, 'core' isn't score). Cameras, APs and phones never are, nor services and endpoints, whatever their names say.
// What it is comes from its type: a label is a name ('Web dev laptop' stays a laptop). A label can still say how long a PDU is or that a switch has 24 ports.
const wordHit=(re,t)=>{for(const m of t.matchAll(new RegExp(re.source,'g'))){const a=t[m.index-1]||'',b=t[m.index+m[0].length]||'';if(m[0].length>4||!/[a-z]/.test(a)&&!/[a-z]/.test(b))return true}return false};
const NOT_GEAR_CAT=new Set(['cloud','endpoints']),NOT_GEAR=new Set(['x-compute-cloud-web-app','x-compute-cloud-mobile-app','x-compute-cloud-serverless','x-compute-cloud-object-storage','x-devices-game-console','x-network-wan-globe']);
function rackMatch(n){if(C.POE_LOADS.includes(n.type)||isRack(n))return null;if(Shapes.rackItems[n.type])return Shapes.rackItems[n.type].u?[n.type,Shapes.rackItems[n.type].u]:null;if(NOT_GEAR.has(n.type)||NOT_GEAR_CAT.has(stencilOf(n)?.cat))return null;const ty=n.type.toLowerCase(),t=(n.type+' '+(n.labels?.[0]?.text||'')).toLowerCase();if(/pdu|power/.test(t)&&VPDU.test(t))return null;
  for(const[re,rt,u]of MAP)if(wordHit(re,ty))return[/24/.test(t)&&rt==='rk-switch'?'rk-switch24':rt,u];return null}
// ---------- a shape as rack equipment ----------
// A picture of its own: a Visio master, an imported or kept shape, an image. Bundled icons only stand for a kind of device.
const stencilOf=n=>(typeof Stencils!=='undefined'?Stencils.shapes:{})[n?.type];
const isArt=n=>{const s=stencilOf(n);return!!n?.image||n?.type==='image'||!!(s?.pack&&s.pack!=='extended')};
const isArtUnit=n=>isItem(n)&&Shapes.rackItems[n.type].face==='art';
// A connection point inside a picture of its own, not on its outline: a Visio faceplate carries them on every jack. In select mode a press there grabs the shape; the connector tool still reaches them.
const innerPort=(n,p)=>!!p&&(isArt(n)||isArtUnit(n))&&p.x>.02&&p.x<.98&&p.y>.02&&p.y<.98;
// bigger than the cabinet both ways round: a page-wide faceplate still fits a slot, a background box doesn't
const tooBig=(b,r)=>{const f=frontRect(r);return Math.min(b.w,b.h)>Math.min(f.w,f.h)};
// Can this shape lock into a slot just by being dragged there? The Make rack equipment dialog takes more.
// env (for tests and off-document shapes): items, rack, locked, linked; by default the current page and the app's own checks.
function canMount(n,env={}){if(n?.kind!=='node'||!Shapes.isDevice(n)||isItem(n)||isRack(n)||n.pin||n.locked||n.group)return false;
  if(env.locked??(typeof isLocked==='function'&&isLocked(n)))return false;if(env.linked??(typeof RackUI!=='undefined'&&!!RackUI.unitOf(n)))return false;
  if(typeof JoinLines!=='undefined'&&JoinLines.isPanel(n,env.items||(typeof pg==='function'?pg().items:[])))return false;if(env.rack&&tooBig(n,env.rack))return false;return isArt(n)||!!rackMatch(n)}
const GENERIC=/^(top|right|bottom|left|edge \d+|port \d+)$/i,portsUsed=(n,all)=>{const u=new Set();for(const e of all)if(e.kind==='edge')for(const k of['from','to'])if(e[k]?.node===n.id&&e[k].port)u.add(e[k].port);return u};
// the points worth keeping when a shape changes: links end on them, or someone named them
const keptPorts=(n,all)=>{const used=portsUsed(n,all);return(n.ports||[]).filter(p=>used.has(p.id)||p.name&&!GENERIC.test(p.name))};
function unitPorts(n,all){const keep=keptPorts(n,all);for(const[name,x]of[['Left',0],['Right',1]])if(!keep.some(p=>Math.abs(p.x-x)<.01&&Math.abs(p.y-.5)<.01))keep.push({id:C.uid(),x,y:.5,name});return keep}
// Turn a shape into a unit in place: same id, links and data, the look of Shapes.make. It keeps its centre until placeAt mounts it. rackFrom holds what Back restores (relative, so it survives moves and copies).
function toUnit(n,type,hU,all=[]){const c=C.center(n);
  n.rackFrom={type:n.type,w:n.w,h:n.h,image:n.image,display:n.display,rotation:n.rotation,flipX:n.flipX,flipY:n.flipY,stroke:n.stroke,fill:n.fill,strokeWidth:n.strokeWidth,dash:n.dash,labels:(n.labels||[]).map(l=>({...C.copy(l),x:l.x-n.x,y:l.y-n.y})),ports:C.copy(n.ports||[])};
  n.type=type;n.w=Shapes.RACK.inner;n.h=hU*RU();n.x=c[0]-n.w/2;n.y=c[1]-n.h/2;n.rotation=0;n.display='symbol';n.stroke='#475569';n.fill='#e2e8f0';n.strokeWidth=2;for(const k of['flipX','flipY','image','dash'])delete n[k];
  const l=n.labels?.[0]||C.label('',0,0);for(const k of['wrapWidth','anchor','auto','autoGap','italic','underline','font','bgColor','halo'])delete l[k];Object.assign(l,{rotation:0,color:'#1e293b',align:'start',bold:false,background:false,size:hU>1?10:8.5,x:n.x+12});l.y=n.y+n.h/2+l.size*.36;n.labels=[l];
  n.ports=unitPorts(n,all);return n}
// Back to the shape it was, centred on (cx,cy). Without rackFrom: type and size come from o. Links keep the ports they use; text is what the label now says.
function toShape(n,all,{cx,cy,type,w,h,text}){const f=n.rackFrom||{},front=n.labels?.find(l=>l.view!=='rear'),used=portsUsed(n,all),name=text??front?.text??'',plain=C.node('x',0,0,'');
  n.type=f.type||type;n.w=f.w||w||64;n.h=f.h||h||64;n.x=cx-n.w/2;n.y=cy-n.h/2;for(const k of['rotation','flipX','flipY','display','image','stroke','fill','strokeWidth','dash']){if(f[k]!==undefined)n[k]=f[k];else if(!n.rackFrom&&plain[k]!==undefined)n[k]=plain[k];else delete n[k]}
  const ports=f.ports?C.copy(f.ports):C.defaultPorts(),taken=new Set();for(const p of n.ports||[]){if(!used.has(p.id))continue;const same=ports.find(q=>q.id===p.id)||ports.find(q=>!taken.has(q.id)&&Math.abs(q.x-p.x)<.001&&Math.abs(q.y-p.y)<.001&&(q.name||'')===(p.name||''));if(same)same.id=p.id;else ports.push(C.copy(p));taken.add(p.id)}n.ports=ports;
  const labels=(f.labels||[]).map(l=>({...C.copy(l),x:l.x+n.x,y:l.y+n.y}));if(labels[0])labels[0].text=name;else if(String(name).trim())labels.push(C.label(name,cx,n.y+n.h+16));n.labels=labels;
  for(const k of['rackFrom','showName','hideName','uLock','fullHeight','ref','inset','artFit','half'])delete n[k];return n}
// On a page that keeps its own order (Visio imports) a rack added later paints over a unit and its links: lift them just above it. rack < links < unit, as band sorting draws them.
function stackOver(page,n,r){if(page.stack!=='doc')return;const a=page.items;if(!a.includes(n)||!a.includes(r))return;const low=x=>a.indexOf(x)<a.indexOf(r),up=[...a.filter(e=>e.kind==='edge'&&(e.from?.node===n.id||e.to?.node===n.id)&&low(e)),...(low(n)?[n]:[])];
  for(const x of up)a.splice(a.indexOf(x),1);a.splice(a.indexOf(r)+1,0,...up)}
// Families: rack equipment named without a height ('Server' is rk-server or rk-server2 by height). Art units aren't one: their names repeat and the registry outlives a document, so they are listed per document.
const family=type=>Shapes.rackItems[type]?.fam||'';
const families=()=>[...new Set(Object.values(Shapes.rackItems).filter(x=>x.face!=='art').map(x=>x.fam))];
const artTypes=list=>[...new Set(list.filter(n=>n.kind==='node'&&Shapes.rackItems[n.type]?.face==='art').map(n=>n.type))];
function typeFor(fam,hU){const c=Object.entries(Shapes.rackItems).filter(([,v])=>v.face!=='art'&&v.fam===fam);return(c.find(([,v])=>v.u===hU)||c[0])?.[0]||null}
// Rack equipment named in free text (a spreadsheet, a device name): {type, guessed}
const MORE=[[/blank/,'rk-blank'],[/brush/,'rk-brush'],[/shelf/,'rk-shelf'],[/drawer/,'rk-drawer'],[/vented|cable tray/,'rk-tray'],[/fan/,'rk-fan'],[/cable ?man|cable mgmt|cable organi[sz]er/,'rk-cable'],[/ats|transfer switch/,'rk-ats'],[/monitor|lcd/,'rk-monitor'],[/blade/,'rk-blade']];
// product families whose names mislead (PowerEdge is no power strip)
const FAMILIES=[[/powervault|powerstore|powerscale|powermax/,'rk-storage'],[/poweredge|proliant|thinksystem|supermicro|\bucs\b/,'rk-server'],[/catalyst|nexus|powerconnect|powerswitch|procurve|\bex\d{4}|\bqfx|aruba (cx|2\d{3}|6\d{3}|8\d{3})/,'rk-switch'],[/fortigate|firepower|palo alto|\bpa-\d{3,4}|\bsrx\d|\basa\b/,'rk-firewall']];
function guessType(text){const t=String(text||'').toLowerCase();if(/pdu|power strip|power bar/.test(t)&&VPDU.test(t))return{type:'rk-vpdu',guessed:true};if(ROOFFAN(t))return{type:'rk-rooffan',guessed:true};
  for(const[re,rt]of FAMILIES)if(re.test(t))return{type:/24/.test(t)&&rt==='rk-switch'?'rk-switch24':rt,guessed:true};
  const w=t.replace(/monitoring/g,' ');for(const[re,rt]of MORE)if(wordHit(re,w))return{type:rt,guessed:true};for(const[re,rt]of MAP)if(wordHit(re,w))return{type:/24/.test(t)&&rt==='rk-switch'?'rk-switch24':rt,guessed:true};return{type:'rk-server',guessed:true}}

// Typical draw (W) and depth (mm) when the device does not say; marked as estimates in reports.
const TYPICAL={'rk-server':[350,700],'rk-server2':[550,750],'rk-blade':[3000,800],'rk-storage':[600,650],'rk-nvr':[180,500],'rk-switch':[150,350],'rk-switch24':[70,300],'rk-router':[250,450],'rk-firewall':[90,350],'rk-patch':[0,120],'rk-fiber':[0,250],'rk-cable':[0,90],'rk-ups':[0,650],'rk-pdu':[0,60],'rk-kvm':[35,650],'rk-shelf':[0,500],'rk-blank':[0,20],'rk-brush':[0,40],'rk-fan':[60,350],'rk-ats':[10,300],'rk-drawer':[0,500],'rk-monitor':[40,650],'rk-kvmsw':[20,250],'rk-tray':[0,600],'rk-vpdu':[0,60]};
const given=v=>v!=null&&String(v).trim()!==''&&Number.isFinite(+v);
function specs(n,find){const a=n.ref&&find?.(n.ref),watts=[n.data?.power,a?.data?.power].find(given),tp=n.type==='rk-rooffan'?[30*fansOf(n),0]:TYPICAL[n.type]||[0,400];
  return{power:watts!==undefined?+watts:tp[0],estimated:watts===undefined&&tp[0]>0,depth:+n.data?.depth||+a?.data?.depth||tp[1],capacity:+n.data?.capacityVA||+a?.data?.capacityVA||0,asset:a}}
// Space, power, heat and depth for one rack.
function summary(r,items,find){const eq=contents(r,items).sort((a,b)=>uOf(r,b)-uOf(r,a)),rows=eq.map(n=>({n,u:uOf(r,n),h:heightU(n),...seatOf(r,n),...specs(n,find)}));
  const order={roof:0,left:1,right:2,loose:3},ex=extras(r,items).map(n=>({n,mount:where(r,n).mount,where:position(r,n),...specs(n,find)})).sort((a,b)=>order[a.mount]-order[b.mount]||C.box(a.n).y-C.box(b.n).y);
  const power=rows.reduce((s,x)=>s+x.power,0)+ex.reduce((s,x)=>s+x.power,0),v=+r.data?.voltage||230,budget=+r.data?.powerBudget||0,depth=+r.data?.depth||1000,usable=depth-150,ups=rows.filter(x=>x.n.type==='rk-ups').reduce((s,x)=>s+x.capacity*.9,0);
  const used=occupied(r,items).size,deep=rows.filter(x=>x.depth>usable),warn=[];
  if(budget&&power>budget)warn.push(`Power ${power} W is over the ${budget} W budget.`);else if(budget&&power>budget*.8)warn.push(`Power is at ${Math.round(power/budget*100)}% of the budget (keep under 80%).`);
  if(ups&&power>ups)warn.push(`Load ${power} W is more than the UPS can carry (${Math.round(ups)} W).`);
  for(const x of deep)warn.push(`${x.asset?.labels?.[0]?.text||x.n.labels?.[0]?.text||Shapes.nameOf(x.n.type)} is ${x.depth} mm deep — more than the ${usable} mm usable in a ${depth} mm rack.`);
  const nm=x=>x.asset?.labels?.[0]?.text||x.n.labels?.[0]?.text||Shapes.nameOf(x.n.type);for(const[a,b]of depthClashes(rows,usable))warn.push(`${nm(a)} (front, ${a.depth} mm) and ${nm(b)} (rear, ${b.depth} mm) at ${span(Math.max(a.u,b.u),Math.min(a.u+a.h,b.u+b.h)-Math.max(a.u,b.u))} need ${a.depth+b.depth} mm together — more than the ${usable} mm usable.`);
  if(rows.some(x=>x.estimated)||ex.some(x=>x.estimated))warn.push('Some power figures are typical values — enter Power draw (W) on the device for exact numbers.');
  return{rack:r,rows,extras:ex,units:units(r),used,free:units(r)-used,power,amps:+(power/v).toFixed(1),volts:v,btu:Math.round(power*3.412),budget,ups:Math.round(ups),depth,usable,deepest:Math.max(0,...rows.map(x=>x.depth)),warn}}

return{rearDX,innerOf,isRear,seatOf,seatText,seatsClash,slotAt,seatRect,setSeat,depthClashes,isRack,isItem,isU,isZeroU,mountOf,heightU,contents,extras,frontRect,rackOf,channel,where,position,fansOf,uOf,occupied,fits,findSlot,freeU,placeAt,
  sideOccupied,sideFits,findSide,placeSide,sideLength,inWay,roofItem,placeRoof,resize,setFrame,setUnits,syncRear,setHeight,moveTo,isLocked:uLocked,rackTypeFor,rackMatch,isArt,isArtUnit,innerPort,canMount,tooBig,toUnit,toShape,stackOver,span,insetOf,setInset,keptPorts,unitPorts,family,families,artTypes,typeFor,guessType,specs,summary,TYPICAL};
})();
if(typeof module!=='undefined')module.exports=Racks;
