// Diagram generation: auto-layout (incl. zone clusters), and topology import from CSV / NetBox exports,
// a small "diagram as text" language, and Cisco CDP / LLDP neighbour output.
const Builder=(()=>{
const C=Core;
const tierOf=n=>Stencils?.shapes?.[n.type]?.tier??(n.type==='internet'||n.type==='cloud'?0:5);

// ---------- layout ----------
function effBox(n){const ls=(n.labels||[]).map(l=>C.labelMetrics(l,resolveLabel(n,l)));const lw=Math.max(n.w,...ls.map(m=>m.w+8)),below=(n.labels||[]).reduce((s,l,i)=>l.y>n.y+n.h?Math.max(s,l.y-n.y-n.h+ls[i].h):s,0),data=S.doc.display?.fields?.length?S.doc.display.fields.length*12:0;return{w:lw,h:n.h+below+data+4,dx:(lw-n.w)/2}}
function runLayout(kind,nodes,edges,opts){const L=typeof Layout!=='undefined'?Layout:null;if(!L)return null;const o={nodeSep:opts.nodeSep??60,rankSep:opts.rankSep??100,direction:opts.direction||'TB',origin:opts.origin||[0,0]};
  if(kind==='grid')return L.grid(nodes,o);if(kind==='circular')return L.circular(nodes,edges,o);if(kind==='radial')return L.radial(nodes,edges,o);if(kind==='force')return L.force(nodes,edges,o);return L.hierarchical(nodes,edges,o)}
function layoutPage(kind='hier',opts={}){
  const page=pg(),sel=picked().filter(n=>n.kind==='node'),scope=sel.length>1?sel:page.items.filter(n=>n.kind==='node');
  const nodes=scope.filter(n=>n.type!=='rack'&&!rackOf(n,page)&&!isLocked(n)&&itemVisible(n,{doc:S.doc}));if(nodes.length<2)return notify('Nothing to lay out — add at least two devices.');
  const ids=new Set(nodes.map(n=>n.id)),links=page.items.filter(e=>e.kind==='edge'&&e.from&&e.to&&ids.has(e.from.node)&&ids.has(e.to.node));
  const zones=opts.clusters===false||sel.length>1?[]:page.items.filter(z=>z.kind==='zone'&&!isLocked(z));
  mutate(()=>{
    // Each device belongs to the innermost zone around it and each zone to the smallest one that holds it. A zone's contents
    // (devices and inner zones) are laid out first, then the zone is one block in whatever holds it.
    const order=[...zones].sort((a,b)=>a.w*a.h-b.w*b.h),home=new Map(),outer=new Map(),used=new Set(),idOf=z=>z?z.id:null;
    for(const n of nodes){const c=C.center(n),z=order.find(z=>C.inside({x:c[0],y:c[1],w:0,h:0},C.box(z)));if(z)home.set(n.id,z)}
    order.forEach((z,i)=>{const o=order.slice(i+1).find(o=>C.inside(C.box(z),C.box(o),1));if(o)outer.set(z.id,o)});
    const way=new Map(nodes.map(n=>{const w=[n.id];for(let z=home.get(n.id);z;z=outer.get(z.id)){used.add(z);w.unshift(z.id)}return[n.id,w]}));
    // a link joins two blocks in the innermost zone that holds both its ends
    const joins=new Map(),seen=new Set();for(const e of links){const a=way.get(e.from.node),b=way.get(e.to.node);let i=0;while(a[i]===b[i]&&i<a.length&&i<b.length)i++;if(i>=a.length||i>=b.length)continue;const k=[a[i],b[i]].sort().join();if(seen.has(k))continue;seen.add(k);const g=i?a[i-1]:null;if(!joins.has(g))joins.set(g,[]);joins.get(g).push({from:a[i],to:b[i]})}
    const arrange=(g,how,o)=>{const blocks=[];
      for(const z of zones){if(idOf(outer.get(z.id))!==g)continue;
        if(!used.has(z)){if(g===null)continue;const zb=C.box(z),all=[z,...page.items.filter(n=>n!==z&&n.kind!=='edge'&&C.inside(C.box(n),zb,1))];blocks.push({id:z.id,w:z.w,h:z.h,rank:5,put:(x,y)=>{const dx=grid(x)-z.x,dy=grid(y)-z.y;for(const n of all)C.move(n,dx,dy)}});continue}
        const inner=arrange(z.id,kind,{...opts,origin:[0,0],nodeSep:opts.nodeSep??44,rankSep:opts.rankSep??70});if(!inner)return null;const w=inner.w+60,h=inner.h+86;
        blocks.push({id:z.id,w,h,rank:inner.rank,put:(x,y)=>{const dx=x-z.x,dy=y-z.y;z.labels.forEach(l=>{l.x+=dx;l.y+=dy});z.x=x;z.y=y;z.w=w;z.h=h;inner.put(x+30,y+56)}})}
      const hasZones=blocks.length>0;for(const n of nodes)if(idOf(home.get(n.id))===g){const b=effBox(n);blocks.push({id:n.id,w:b.w,h:b.h,rank:tierOf(n),name:Analysis.nameOf(n),put:(x,y)=>C.move(n,grid(x+b.dx)-n.x,grid(y)-n.y)})}
      const pos=runLayout(hasZones&&blocks.length>1?'hier':how,blocks.map(({put,...b})=>b),joins.get(g)||[],o);if(!pos)return null;let w=0,h=0;for(const b of blocks){const p=pos.get(b.id);if(p){w=Math.max(w,p.x+b.w);h=Math.max(h,p.y+b.h)}}
      return{w,h,rank:Math.min(...blocks.map(b=>b.rank)),put:(x,y)=>{for(const b of blocks){const p=pos.get(b.id);if(p)b.put(x+p.x,y+p.y)}}}};
    const top=arrange(null,kind,{...opts,origin:opts.origin||[pg().margin*C.PX+40,pg().margin*C.PX+50],nodeSep:zones.length?70:opts.nodeSep,rankSep:zones.length?90:opts.rankSep});if(!top)return notify('Layout engine not available.');top.put(0,0);
    for(const e of links){if(e.routing!=='straight')e.routing='auto';Conn.markDirty(e.id)}
    for(const e of page.items)if(e.kind==='edge'&&(e.from&&ids.has(e.from.node)||e.to&&ids.has(e.to.node))&&!links.includes(e))Conn.markDirty(e.id);
    if(opts.fitPage!==false&&page.autoSize===false)autoSizePage(page)});fit()}
// Grow the page to the smallest standard sheet (or a custom size) that holds the drawing.
function autoSizePage(page,{allowShrink=false,notify:say=true}={}){const all=page.items;if(!all.length)return;const b=C.bounds(all,true),m=page.margin*C.PX,need={w:b.x+b.w+m+20,h:b.y+b.h+m+20},cur=C.pageSize(page);if(!allowShrink&&need.w<=cur.w&&need.h<=cur.h)return;
  for(const paper of['A4','A3','A2','A1','A0'])for(const orientation of[page.orientation,page.orientation==='landscape'?'portrait':'landscape']){const s=C.pageSize({...page,paper,orientation});if(s.w>=need.w&&s.h>=need.h){if(page.paper!==paper||page.orientation!==orientation){page.paper=paper;page.orientation=orientation;if(say)notify(`Page set to ${paper} ${orientation} to fit the drawing.`)}return}}
  page.paper='Custom';page.customW=Math.ceil(need.w/C.PX);page.customH=Math.ceil(need.h/C.PX);if(say)notify(`Page set to a custom ${page.customW} × ${page.customH} mm sheet.`)}

// ---------- type & link-type matching ----------
// The first match wins, so what a thing is (router, access point) comes before the role in front of it (core, access, edge).
const TYPE_RULES=[[/access ?point/,'wap'],[/door ?control|access ?controller/,'doorcontroller'],[/card ?reader|badge ?reader|rfid ?reader/,'cardreader'],[/access ?control/,'accesscontrol'],[/biometric|finger ?print|face ?(reader|terminal|recognition)/,'biometric'],[/turnstile|speed ?gate|flap ?barrier/,'turnstile'],[/mag ?lock|electric (lock|strike)|door ?lock/,'doorlock'],[/iot ?(gw|gateway)/,'iotgateway'],[/(voice|media) ?gateway/,'pbx'],[/internet|isp\b|wan cloud/,'internet'],[/fire ?wall|\bfw\b|fw\d|asa|fortigate|palo ?alto|srx|check ?point|ngfw|utm/,'firewall'],[/\bwlc\b|wireless (lan )?controller/,'wlc'],[/load ?balanc|\blb\d*\b|\badc\b|f5|netscaler/,'loadbalancer'],[/\bvpn\b|concentrator/,'vpn'],[/sd-?wan/,'sdwan'],[/\bips\b|\bids\b|intrusion/,'ids'],[/\bwaf\b/,'waf'],[/proxy/,'proxy'],[/siem|\bsoc\b/,'siem'],[/radius|\bnac\b|\baaa\b|ise\b|clearpass/,'nac'],
  [/\brouter(?![a-z])(?!.*switch)/,'router'],[/industrial ?sw|din ?rail/,'industrialswitch'],[/\bcore\b|\bl3\b|distribution|\bdist\b|multilayer|spine|nexus|cat ?9[45]|9500|9600/,'l3switch'],[/switch|\bsw\b|\bsw\d|access|leaf|catalyst|\bex\d|aruba ?\d|tor\b|stack/,'switch'],[/router|\brtr\b|\bgw\b|gateway|\bisr\d*|\basr\d*|\bmx\d|\bce\b|\bpe\b|edge/,'router'],
  [/\bap\b|\bap\d|access ?point|wi-?fi|\bwap\b/,'wap'],[/\bnvr\b|\bvms\b|\bdvr\b|recorder/,'nvr'],[/ptz|speed ?dome/,'ptzcamera'],[/fish ?eye|\b360\b.*cam|hemispheric/,'fisheyecamera'],[/multi[- ]?(sensor|lens|imager)|panoramic/,'multicamera'],[/turret|eye ?ball/,'turretcamera'],[/dome/,'domecamera'],[/bullet/,'bulletcamera'],[/anpr|\blpr\b|plate/,'anpr'],[/thermal/,'thermal'],[/cam\b|cam\d|camera|cctv/,'camera'],[/video ?wall/,'videowall'],[/access ?control|card ?reader|reader/,'accesscontrol'],[/barrier|boom|gate/,'barrier'],[/intercom/,'intercom'],
  [/\bplc\b/,'plc'],[/\bhmi\b/,'hmi'],[/\brtu\b/,'rtu'],[/scada/,'scada'],[/historian/,'historian'],[/\bups\b/,'ups'],[/\bpdu\b/,'pdu'],[/sensor|\biot\b/,'sensor'],
  [/database|\bdb\b|\bsql|oracle|postgres/,'database'],[/\bsan\b|storage|array/,'storage'],[/\bnas\b/,'nas'],[/backup|tape/,'backup'],[/web/,'webserver'],[/mail|smtp|exchange/,'mailserver'],[/\bdns\b|dhcp|ntp/,'dnsserver'],[/\bvm\b|virtual/,'vm'],[/esxi?|hyper-?v|hypervisor|proxmox/,'hypervisor'],[/k8s|kubernetes|cluster/,'cluster'],[/server|\bsrv\b|\bhost\b|blade/,'server'],
  [/cloud|aws|azure|gcp|saas/,'cloud'],[/laptop|notebook/,'laptop'],[/phone|voip|\bsip\b/,'ipphone'],[/mobile|smartphone/,'smartphone'],[/tablet|ipad/,'tablet'],[/printer|mfp/,'printer'],[/display|screen|signage|\btv\b/,'display'],[/\bpc\b|workstation|desktop|client|\bws\b/,'workstation'],[/modem|\bont\b|\bcpe\b/,'modem'],[/\bolt\b|pon/,'olt'],[/tower|mast|\bcell\b/,'tower'],[/satellite|vsat/,'dish'],[/microwave|\bp2p\b|ptp|radio link/,'microwave'],[/pbx/,'pbx'],[/patch/,'patchpanel'],[/building|office|hq|site/,'building'],[/data ?cent/,'datacenter'],[/user|staff|people/,'users']];
function matchType(s,fallback='server'){const t=String(s||'').toLowerCase().trim(),st=Stencils?.shapes||{};if(!t)return st[fallback]?fallback:Object.keys(st)[0];if(st[t])return t;if(Shapes.rackItems[t]||Shapes.basic[t])return t;
  for(const[id,sh]of Object.entries(st))if(!sh.rackUnit&&sh.name.toLowerCase()===t)return id;for(const[re,id]of TYPE_RULES)if(re.test(t)&&st[id])return id;for(const[id,sh]of Object.entries(st))if(!sh.rackUnit&&(sh.tags||'').split(/\s+/).includes(t))return id;return st[fallback]?fallback:Object.keys(st)[0]}
function ruleType(s){const t=String(s||'').toLowerCase(),st=Stencils?.shapes||{};for(const[re,id]of TYPE_RULES)if(re.test(t)&&st[id])return id;return null}
const LINK_RULES=[[/100g|40g|400g/,'fiber100'],[/10g|25g|fib|fiber|fibre|smf|mmf|sfp/,'fiber10'],[/stack|lag|port-?channel|bond|lacp|vpc|mlag/,'stack'],[/\bha\b|heartbeat|sync|cluster/,'ha'],[/mgmt|management|oob|ilo|idrac|ipmi/,'mgmt'],[/vpn|ipsec|tunnel|gre/,'vpn'],[/wan|mpls|leased|circuit/,'wan'],[/internet|isp|broadband/,'internet'],[/wireless|wifi|wi-fi|radio|rf|lte|5g|4g|microwave/,'wireless'],[/serial|console|rs-?232/,'serial'],[/rs-?485|modbus|fieldbus|profibus/,'fieldbus'],[/power|psu|mains/,'power'],[/logical|flow|traffic/,'logical'],[/eth|copper|cat\d|1g|utp/,'eth']];
function matchLink(s){const t=String(s||'').toLowerCase();if(Shapes.linkTypes[t])return t;for(const[id,l]of Object.entries(Shapes.linkTypes))if(l.name.toLowerCase()===t)return id;for(const[re,id]of LINK_RULES)if(re.test(t))return id;return S.linkType||'eth'}

// ---------- CSV ----------
function parseCSV(text){text=String(text||'').replace(/^\uFEFF/,'');const first=text.split(/\r?\n/).find(l=>l.trim())||'';const delim=[',',';','\t','|'].map(d=>[d,first.split(d).length]).sort((a,b)=>b[1]-a[1])[0][0];const rows=[];let row=[],cur='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}else if(c==='"')q=true;else if(c===delim){row.push(cur);cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cur);cur='';if(row.some(v=>v.trim()))rows.push(row);row=[]}else cur+=c}
  row.push(cur);if(row.some(v=>v.trim()))rows.push(row);if(!rows.length)return{header:[],rows:[]};return{header:rows[0].map(h=>h.trim()),rows:rows.slice(1).map(r=>r.map(v=>v.trim()))}}
const norm=h=>h.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
const DEV_COLS={name:['name','device','device_name','hostname','node','label','host','asset_name'],type:['type','role','device_role','role_name','category','kind','function','device_type_role'],group:['zone','site','group','area','network_zone','segment','site_name','tenant'],ip:['ip','ip_address','primary_ip','primary_ip4','address','ipv4','ip_addr'],ip6:['primary_ip6','ipv6','ipv6_address','ip6','ipv6_addr'],mgmtIp:['mgmt_ip','management_ip','oob_ip','oob'],vlan:['vlan','vlan_id','access_vlan'],model:['model','device_type','product','part_number','sku'],vendor:['vendor','manufacturer','make','brand'],serial:['serial','serial_number','serial_no','sn','asset_tag'],status:['status','state','lifecycle'],location:['location','room','floor','rack','building'],os:['os','os_firmware','platform','software','firmware','version'],owner:['owner','contact','tenant_group'],notes:['notes','description','comments','comment'],power:['power','power_w','watts','power_draw','power_draw_w','power_kw'],poeDraw:['poe','poe_draw','poe_w','poe_draw_w'],poeBudget:['poe_budget','poe_budget_w'],bitrate:['bitrate','bitrate_mbps','stream_mbps','stream_bitrate','stream_bitrate_mbps','bitrate_kbps'],resolution:['resolution','camera_resolution','megapixels','mp'],fps:['fps','frame_rate','framerate','frames_per_second'],codec:['codec','compression','video_codec'],recHours:['rec_hours','recording_hours','recorded_hours_a_day','hours_per_day'],retention:['retention','retention_days'],storageTB:['storage_tb','storage','usable_storage','usable_storage_tb','storage_gb'],unitPrice:['price','unit_price','cost','unit_cost'],qty:['qty','quantity','count','no_of_units','nos','pcs','units']};
// Number fields hold numbers: "370 W" is 370. Text with no number in it stays as it is.
const NUMBERS=[...C.FIELDS,...C.LINK_FIELDS].filter(f=>f.type==='number').map(f=>f.key),typed=data=>{for(const k of NUMBERS)if(data[k]!=null){const v=C.amount(k,data[k]);if(v!=null)data[k]=v}return data};
const LINK_COLS={fromSite:['from_site','site_a','a_site','source_site','termination_a_site','side_a_site'],toSite:['to_site','site_b','b_site','target_site','termination_b_site','side_b_site'],site:['site','zone','group'],from:['from','source','src','a','device_a','a_device','termination_a_device','side_a_device','local_device','from_device','device1','endpoint_a'],to:['to','target','dst','b','device_b','b_device','termination_b_device','side_b_device','remote_device','neighbor','neighbour','to_device','device2','endpoint_b'],fromIf:['from_port','source_port','from_interface','interface_a','termination_a_name','side_a_name','local_interface','local_port','port_a','a_port','if_a','interface1','src_port'],toIf:['to_port','target_port','to_interface','interface_b','termination_b_name','side_b_name','remote_interface','remote_port','port_b','b_port','if_b','interface2','dst_port'],type:['type','link_type','media','cable_type','medium','kind'],speed:['speed','bandwidth','rate','capacity'],label:['label','description','name','circuit'],vlans:['vlans','vlan','allowed_vlans','trunk'],cableId:['cable_id','cable','id','tag'],length:['length','cable_length','length_m','cable_length_m','length_ft','cable_length_ft','run_length','distance','distance_m'],lengthUnit:['length_unit','cable_length_unit','unit'],media:['media','cable_type','medium','cable_media']};
// Metres, from "30", "98 ft" or a length with its unit in the next column (NetBox).
const lengthOf=(v,unit)=>{const s=String(v??'').trim();if(!s)return'';return C.amount('length',/\d\s*$/.test(s)&&unit?s+' '+unit:s)??''};
function mapCols(header,spec){const map={},used=new Set();header.forEach((h,i)=>{const k=norm(h);for(const[f,alts]of Object.entries(spec))if(!(f in map)&&alts.includes(k)){map[f]=i;used.add(i);break}});return{map,extra:header.map((h,i)=>used.has(i)?null:{i,h}).filter(Boolean)}}
function fromCSV(devText,linkText){
  const devices=[],links=[],extras=[];
  if(String(devText||'').trim()){const{header,rows}=parseCSV(devText),{map,extra}=mapCols(header,DEV_COLS);if(map.name===undefined)throw Error('Devices CSV needs a "name" (or hostname/device) column.');
    extras.push(...extra.map(e=>e.h));for(const r of rows){const name=r[map.name];if(!name)continue;const data={};for(const[f,i]of Object.entries(map))if(!['name','type','group'].includes(f)&&r[i]){const u=/_(gb|kbps|kw)$/.exec(norm(header[i]))?.[1];data[f]=u&&/\d\s*$/.test(r[i])?r[i]+' '+u:r[i]}typed(data);if(data.ip6){if(!C.ipsIn(data.ip).some(x=>C.ip2int(x)===C.ip2int(C.ipsIn(data.ip6)[0])))data.ip=[data.ip,data.ip6].filter(Boolean).join(', ');delete data.ip6}for(const e of extra)if(r[e.i])data['x_'+norm(e.h)]=r[e.i];if(!data.hostname&&/^[\w.-]+$/.test(name))data.hostname=name;devices.push({name,type:map.type!==undefined?r[map.type]:(map.model!==undefined?r[map.model]:'')||name,group:map.group!==undefined?r[map.group]:'',data})}}
  if(String(linkText||'').trim()){const{header,rows}=parseCSV(linkText),{map}=mapCols(header,LINK_COLS);if(map.from===undefined||map.to===undefined)throw Error('Links CSV needs "from" and "to" columns (NetBox cable exports are recognised too).');for(const r of rows){if(!r[map.from]||!r[map.to])continue;links.push({from:r[map.from],to:r[map.to],fromSite:r[map.fromSite]||r[map.site]||'',toSite:r[map.toSite]||r[map.site]||'',fromIf:r[map.fromIf]||'',toIf:r[map.toIf]||'',type:r[map.type]||r[map.speed]||'',label:map.label!==undefined&&map.label!==map.cableId?r[map.label]:'',data:{speed:r[map.speed]||'',vlans:r[map.vlans]||'',cableId:r[map.cableId]||'',media:r[map.media]||(LINK_COLS.media.includes(norm(header[map.type]||''))?r[map.type]:'')||'',length:lengthOf(r[map.length],r[map.lengthUnit]||(/_ft$/.test(norm(header[map.length]||''))?'ft':''))}})}}
  return{devices,links,extraFields:extras}}

// ---------- diagram-as-text ----------
// Device:  Name : type [key=value ...] [@Zone]      Link:  A[ifA] -- B[ifB] : linktype "label"   (== stack, -> logical flow, ~~ wireless, .. vpn)
function fromText(text){const devices=[],links=[];const dev=new Map();
  for(let raw of String(text||'').split(/\r?\n/)){const line=raw.replace(/\s+#.*$/,'').replace(/^#.*$/,'').trim();if(!line)continue;
    const op=/\s(--|==|->|<->|~~|\.\.)\s/.exec(line);
    if(op){const l=line.slice(0,op.index),rest=line.slice(op.index+op[0].length);const tm=/^(.+?)(?:\s*:\s*([^"]*?))?\s*(?:"([^"]*)")?\s*$/.exec(rest)||[];const r=tm[1]||rest,lt=(tm[2]||'').trim(),label=tm[3]||'';const side=s=>{const m=/^(.*?)\s*(?:\[(.+)\])?$/.exec(s.trim());return{name:m[1].trim(),port:m[2]||''}};const a=side(l),b=side(r);
      const type=lt||({'==':'stack','->':'logical','<->':'logical','~~':'wireless','..':'vpn'}[op[1]]||'');links.push({from:a.name,to:b.name,fromIf:a.port,toIf:b.port,type,label,data:{},arrow:op[1]==='->'?'end':op[1]==='<->'?'both':null});for(const s of[a,b])if(!dev.has(s.name.toLowerCase()))dev.set(s.name.toLowerCase(),{name:s.name,type:'',group:'',data:{}});continue}
    const m=/^([^:]+?)\s*(?::\s*(.*))?$/.exec(line);if(!m)continue;const name=m[1].trim(),rest=m[2]||'',d={name,type:'',group:'',data:{}};for(const tok of rest.match(/@"[^"]+"|@\S+|\S+="[^"]*"|\S+/g)||[]){if(tok.startsWith('@'))d.group=tok.slice(1).replace(/"/g,'');else if(tok.includes('=')){const[k,...v]=tok.split('=');d.data[k]=v.join('=').replace(/^"|"$/g,'')}else d.type=d.type?d.type+' '+tok:tok}typed(d.data);dev.set(name.toLowerCase(),{...dev.get(name.toLowerCase()),...d})}
  for(const d of dev.values())devices.push({...d,type:d.type||d.name});return{devices,links}}

// ---------- CDP / LLDP neighbour output ----------
function fromNeighbors(text,localName=''){
  const devices=new Map(),links=[],put=(name,type,data={})=>{name=String(name||'');if(!/^\d+(\.\d+){3}$/.test(name))name=name.replace(/\.[a-z][\w-]*(\.[\w-]+)*$/i,'');name=name.replace(/\(.*\)$/,'').trim();if(!name)return null;const k=name.toLowerCase();const d=devices.get(k)||{name,type:'',group:'',data:{}};if(type&&!d.type)d.type=type;Object.assign(d.data,Object.fromEntries(Object.entries(data).filter(([,v])=>v)));devices.set(k,d);return d.name};
  const has=(c,x)=>new RegExp('(^|[,\\s])'+x+'($|[,\\s])').test(c),capType=c=>{c=String(c||'');const router=/router/i.test(c)||has(c,'R'),sw=/\bswitch\b/i.test(c)||has(c,'S');if((/trans-bridge|wlan/i.test(c)||has(c,'T')||has(c,'W'))&&!sw)return'wap';if(router)return sw?'l3switch':'router';if(sw)return'switch';if(/phone/i.test(c)||has(c,'P'))return'ipphone';if(/bridge/i.test(c)||has(c,'B'))return'switch';if(/host|station/i.test(c)||has(c,'H'))return'server';return''};
  const lldpType=c=>{c=String(c||'');return has(c,'W')?'wap':has(c,'T')?'ipphone':has(c,'R')?(has(c,'B')?'l3switch':'router'):has(c,'B')?'switch':has(c,'S')?'server':''};
  // CDP gives a model ("ISR4331"), which says what the device is even where a router also lists Switch. LLDP gives a sentence about the software: there the
  // capabilities decide, and the sentence only names what they can't (a firewall, a phone, a camera).
  const SPECIAL=new Set(['firewall','wlc','loadbalancer','waf','ids','vpn','sdwan','wap','ipphone','nvr','camera','bulletcamera','turretcamera','fisheyecamera','multicamera','domecamera','ptzcamera','printer','ups','pdu','hypervisor','pbx','industrialswitch','iotgateway']),typeFor=(text,caps,name,model)=>{const r=/^ws-c\d/i.test(text)?null:ruleType(text);return model||SPECIAL.has(r)?r||caps||matchType(name):caps||r||matchType(name)};
  const ifn=s=>String(s||'').trim().replace(/^(Gig|Gi)\s?(?=\d)/i,'Gi').replace(/^(Ten|Te)\s?(?=\d)/i,'Te').replace(/^(Fas|Fa)\s?(?=\d)/i,'Fa').replace(/^GigabitEthernet/i,'Gi').replace(/^TenGigabitEthernet/i,'Te').replace(/^FastEthernet/i,'Fa').replace(/^FortyGigabitEthernet/i,'Fo').replace(/^HundredGig(?:abit)?E(?:thernet)?/i,'Hu').replace(/^TwentyFiveGigE/i,'Twe').replace(/^Ethernet/i,'Eth').replace(/\s+/g,'');
  let local=localName;const blocks=String(text).split(/\r?\n/);
  // detail format (cdp detail / lldp detail): key: value blocks separated by dashes
  if(/Device ID\s*:|System Name\s*:/i.test(text)){let cur={},describe=false;
    const flush=()=>{if(cur.remote&&local){const r=put(cur.remote,typeFor(cur.platform||cur.desc||'',cur.cdp?capType(cur.cap):lldpType(cur.on||cur.cap),cur.remote,cur.cdp),{ip:cur.ip||'',model:cur.platform||'',os:cur.os||''});if(r)links.push({from:local,to:r,fromIf:ifn(cur.lif),toIf:ifn(cur.rif),type:/^(te|xe|hu|fo|twe)/i.test(ifn(cur.lif))?'fiber10':'eth',label:'',data:{}})}cur={};describe=false};
    // a system description names the software, now and then the model ("FortiGate-100F")
    const describes=t=>{cur.desc=t.slice(0,160);if(/software|version|\bos\b|nx-os|linux|windows/i.test(t))cur.os||=(/(Cisco IOS.*?Version [^,\s]+)/i.exec(t)?.[1]||t).slice(0,120);else cur.platform||=t.slice(0,60)};
    for(const line of blocks){const prompt=/^([\w.-]+)[#>]\s*show/i.exec(line);if(prompt){flush();local=put(prompt[1],'switch')||local;continue}
      if(/^\s*-{6,}\s*$/.test(line)){flush();continue}
      if(describe){if(!line.trim())continue;describe=false;if(!/^[\w ]+:\s/.test(line)){describes(line.trim());continue}}
      let m;
      if((m=/^\s*Device ID\s*:\s*(.+)$/i.exec(line))){if(cur.remote)flush();cur.remote=m[1].trim();cur.cdp=true}
      // NX-OS prints a System Name inside a CDP entry too; there it is the same device again
      else if((m=/^\s*System Name\s*:\s*(.*)$/i.exec(line))){if(cur.cdp)continue;if(cur.remote)flush();if(!/^(|not advertised|null)$/i.test(m[1].trim()))cur.remote=m[1].trim()}
      // LLDP entries may follow each other with only a blank line between: these lines open the next one
      else if(/^\s*Chassis id\s*:/i.test(line)){if(cur.remote)flush()}
      else if((m=/Interface:\s*([^,]+),\s*Port ID \(outgoing port\):\s*(.+)$/i.exec(line))){cur.lif=m[1];cur.rif=m[2]}else if((m=/^\s*Local (?:Intf|Port id)\s*:\s*(.+)$/i.exec(line))){if(cur.remote&&cur.lif)flush();cur.lif=m[1]}else if((m=/^\s*Port id\s*:\s*(.+)$/i.exec(line)))cur.rif=m[1];else if((m=/Platform:\s*([^,]+),\s*Capabilities:\s*(.+)$/i.exec(line))){cur.platform=m[1].replace(/^cisco\s+/i,'').trim();cur.cap=m[2]}
      else if((m=/^\s*System Capabilities\s*:\s*(.+)$/i.exec(line)))cur.cap=m[1];else if((m=/^\s*Enabled Capabilities\s*:\s*(.+)$/i.exec(line)))cur.on=/not advertised/i.test(m[1])?'':m[1];else if((m=/^\s*System Description\s*:\s*(.*)$/i.exec(line))){if(m[1].trim())describes(m[1].trim());else describe=true}
      else if((m=/(?:IP(?:v4)? address|^\s*Management Address(?:es)?|^\s*IP)\s*:\s*(\d+(?:\.\d+){3})/i.exec(line))){if(!cur.ip)cur.ip=m[1]}else if((m=/(Cisco IOS.*?Version [^,\s]+|Cisco Nexus Operating System.*)/i.exec(line))&&!cur.os)cur.os=m[1].trim()}
    flush()}
  else{// table format
    let inTable=false,lldp=false,pending='';for(const line of blocks){const prompt=/^([\w.-]+)[#>]\s*show/i.exec(line);if(prompt){local=put(prompt[1],'switch')||local;inTable=false;continue}if(/Device[ -]ID/i.test(line)&&/Local Int/i.test(line)){inTable=true;lldp=!/Platform/i.test(line);continue}if(!inTable||!line.trim()||/^Total|entries displayed|Capability codes/i.test(line))continue;
      let tok=line.trim().split(/\s+/);if(tok.length===1){pending=tok[0];continue}if(pending){tok.unshift(pending);pending=''}
      const remote=tok.shift();let lif=tok.shift();if(/^[a-z]+$/i.test(lif)&&/^\d/.test(tok[0]||'')&&(!lldp||/^[\d/.:]*\/[\d/.:]*$/.test(tok[0])))lif+=tok.shift();
      // LLDP: hold time, capabilities ("B,R"), port. There is no platform column.
      if(lldp){if(/^\d+$/.test(tok[0]||''))tok.shift();const caps=/^[A-Z](,[A-Z])*$/.test(tok[0]||'')&&tok.length>1?tok.shift():'';if(local){const r=put(remote,lldpType(caps)||matchType(remote));if(r)links.push({from:local,to:r,fromIf:ifn(lif),toIf:ifn(tok.join(' ')),type:/^te|^xe|^hu|^fo|^twe/i.test(ifn(lif))?'fiber10':'eth',label:'',data:{}})}continue}
      let rif=tok.pop();if(/^[a-z]+$/i.test(tok.at(-1)||'')&&/^\d/.test(rif)&&tok.length>1)rif=tok.pop()+rif;const caps=tok.filter(t=>/^[RTBSHIrPDCMW]$/.test(t)).join(' '),hold=tok.find(t=>/^\d+$/.test(t)),platform=tok.filter(t=>t!==hold&&!/^[RTBSHIrPDCMW]$/.test(t)).join(' ');
      if(local){const r=put(remote,typeFor(platform,capType(caps),remote,true),{model:platform});if(r)links.push({from:local,to:r,fromIf:ifn(lif),toIf:ifn(rif),type:/^te|^xe|^hu|^fo|^twe/i.test(ifn(lif))?'fiber10':'eth',label:'',data:{}})}}}
  if(!local)throw Error('Could not tell which device the output came from. Include the prompt line (e.g. “CORE-SW1#show cdp neighbors”) or type the local device name.');
  // merge duplicate links seen from both ends
  const seen=new Set(),uniq=[];for(const l of links){const a=[l.from.toLowerCase(),l.fromIf].join('/'),b=[l.to.toLowerCase(),l.toIf].join('/'),k=[a,b].sort().join('|');if(seen.has(k))continue;seen.add(k);uniq.push(l)}
  return{devices:[...devices.values()].map(d=>({...d,type:d.type||d.name})),links:uniq}}

// ---------- build ----------
function build(spec,{target='new',pageName='Imported topology',layout='hier',display=S.prefs.newDisplay||'symbol',update=false}={}){
  let page;const created=[];
  const run=()=>{
    if(target==='new'){page=C.page(pageName);S.doc.pages.push(page);S.pageIndex=S.doc.pages.length-1}else page=pg();
    for(const f of spec.extraFields||[]){const key='x_'+norm(f);if(!S.doc.fields.some(x=>x.key===key))S.doc.fields.push({key,label:f})}
    // Names are not unique: two sites can both have a SW-01. byName keeps every device a name or address could mean.
    const low=s=>String(s??'').trim().toLowerCase(),byName=new Map(),put=(k,n)=>{k=low(k);if(!k)return;const l=byName.get(k);if(!l)byName.set(k,[n]);else if(!l.includes(n))l.push(n)},cands=(...ks)=>[...new Set(ks.flatMap(k=>byName.get(low(k))||[]))];
    const isNew=new Set(),zoned=page.items.filter(z=>z.kind==='zone'),inFile=new Set(spec.devices.map(d=>low(d.group)).filter(Boolean)),sites=n=>{if(isNew.has(n))return n._group?[low(n._group)]:[];const c=C.center(n);return zoned.filter(z=>C.inside({x:c[0],y:c[1],w:0,h:0},C.box(z))).map(z=>low(resolveLabel(z,z.labels?.[0]||{text:''})))};
    const narrow=(list,...tests)=>{for(const t of tests){if(list.length<2)break;const l=list.filter(t);if(l.length)list=l}return list};
    for(const n of page.items)if(n.kind==='node')for(const k of[resolveLabel(n,n.labels?.[0]||{text:''}),n.data?.hostname,...C.ipsIn(n.data?.ip)])put(k,n);
    let updated=0,unclear=0,unclearLinks=0;
    for(const d of spec.devices){const g=low(d.group),clash=(a,b)=>!!low(a)&&!!low(b)&&low(a)!==low(b);
      // the same name is another device when its site is another one, or when two rows of this file disagree on serial number or location
      const list=narrow(cands(d.name,d.data?.hostname).filter(n=>{const at=g?sites(n):[];if(g&&!at.includes(g)&&(isNew.has(n)?at.length:at.some(z=>inFile.has(z))))return false;return!isNew.has(n)||!clash(n.data.serial,d.data?.serial)&&!clash(n.data.location,d.data?.location)}),n=>g&&sites(n).includes(g),n=>low(d.data?.serial)&&low(n.data?.serial)===low(d.data.serial),n=>low(d.data?.ip)&&low(n.data?.ip)===low(d.data.ip));
      if(list.length>1){unclear++;continue}if(list.length){list[0].data={...list[0].data,...d.data};updated++;continue}if(update)continue;
      const n=Shapes.make(matchType(d.type),0,0,d.name);n.data={...d.data};if(display!=='symbol'&&Shapes.kindOf(n.type)==='device')n.display=display;n.layer=S.activeLayer;applyThemeToNew(n);n._group=d.group||'';isNew.add(n);page.items.push(n);put(d.name,n);put(d.data?.hostname,n);created.push(n)}
    const taken=new Set();
    if(!update)for(const l of spec.links){const side=(nm,site)=>{let c=cands(nm);if(!c.length){const n=Shapes.make(matchType(nm),0,0,nm);n.layer=S.activeLayer;n._group='';isNew.add(n);page.items.push(n);put(nm,n);created.push(n);c=[n]}return narrow(c,n=>low(site)&&sites(n).includes(low(site)))};
      const A=side(l.from,l.fromSite),B=side(l.to,l.toSite);let a=A[0],b=B[0];
      if(A.length>1||B.length>1){unclearLinks++;const near=([x,y])=>sites(x).some(z=>sites(y).includes(z)),key=([x,y])=>[x.id,y.id,l.fromIf,l.toIf].join('|'),all=A.flatMap(x=>B.filter(y=>y!==x).map(y=>[x,y])),same=all.filter(near),pool=same.length?same:all,pick=pool.find(p=>!taken.has(key(p)))||pool[0];
        // both ends at one site, and a row that is repeated goes to the next site
        if(pick){taken.add(key(pick));[a,b]=pick;if(same.length===1)unclearLinks--}}
      const e=C.edge([C.center(a),C.center(b)],{node:a.id,port:null},{node:b.id,port:null});e.routing='auto';Shapes.applyLinkType(e,matchLink(l.type||l.data?.speed));if(l.data?.speed)e.data.speed=l.data.speed;if(l.data?.vlans)e.data.vlans=l.data.vlans;if(l.data?.cableId)e.data.cableId=l.data.cableId;if(l.data?.media)e.data.media=l.data.media;if(l.data?.length)e.data.length=l.data.length;e.fromIf=l.fromIf||'';e.toIf=l.toIf||'';if(l.arrow==='end')e.endMarker='arrow';if(l.arrow==='both'){e.endMarker='arrow';e.startMarker='arrow'}if(l.label){const q=[0,0],lb=C.label(l.label,q[0],q[1],10.5);lb.anchor={t:.5,dx:0,dy:-8};lb.background=true;e.labels.push(lb)}e.layer=S.activeLayer;page.items.push(e);Conn.markDirty(e.id)}
    // zones from the group column
    const groups=[...new Set(created.map(n=>n._group).filter(Boolean))],theme=Shapes.themes[S.doc.theme]||Shapes.themes.port;
    groups.forEach((g,i)=>{const z=C.zone(g,0,0,200,150,theme.zones[i%theme.zones.length][0],theme.zones[i%theme.zones.length][1]);z.layer=S.activeLayer;page.items.unshift(z);const members=created.filter(n=>n._group===g);let x=20;for(const n of members){C.move(n,x-n.x,40-n.y);x+=n.w+30}z.w=Math.max(200,x);z.h=Math.max(150,...members.map(n=>n.h+130));z._tmp=members});
    created.forEach(n=>delete n._group);
    // provisional placement so zones contain their members before the real layout runs
    let ox=0;for(const z of page.items.filter(n=>n._tmp)){C.move(z,ox-z.x,-z.y);for(const n of z._tmp)C.move(n,ox+30,60);ox+=z.w+120;delete z._tmp}
    let lx=ox;for(const n of created)if(!page.items.some(z=>z.kind==='zone'&&C.inside(C.box(n),C.box(z)))){C.move(n,lx-n.x,600-n.y);lx+=n.w+40}
    return{updated,unclear,unclearLinks}};
  remember();const done=run();clearTransient();changed();Conn.reset();render();
  if(!update&&created.length){S.selected.clear();renderNow();const h=S.history.length;layoutPage(layout,{});if(S.history.length>h)S.history.pop()}else fit();
  return{created:created.length,...done}}

return{layoutPage,autoSizePage,matchType,matchLink,parseCSV,fromCSV,fromText,fromNeighbors,build,TYPE_RULES};
})();
