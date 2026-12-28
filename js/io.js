// Files and interchange: native JSON (+ Port v1/v2 import), SVG/PNG/PDF, draw.io, Visio .vsdx, share links, print.
const FS_OK=typeof window!=='undefined'&&'showSaveFilePicker' in window;
const safeName=s=>(s||'drawing').replace(/[^a-z0-9 _.-]/gi,'_').trim()||'drawing';
function download(name,data,type){const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)}
const docJSON=()=>JSON.stringify(Packs.embedUsed(S.doc),null,1);

async function save(skipRev){if(!skipRev&&!(await Quick.beforeSave()))return;if(S.fileHandle){try{const w=await S.fileHandle.createWritable();await w.write(docJSON());await w.close();S.dirty=false;setSaveState('Saved to '+S.fileHandle.name);return}catch(err){if(err.name==='AbortError')return;notify('Could not write the file ('+err.message+'). Downloading instead.')}}if(FS_OK)return saveAs(true);download(safeName(S.doc.name)+'.json',docJSON(),'application/json');S.dirty=false;setSaveState('Drawing downloaded')}
async function saveAs(skipRev){if(!skipRev&&!(await Quick.beforeSave()))return;if(FS_OK){try{const h=await showSaveFilePicker({suggestedName:safeName(S.doc.name)+'.json',types:[{description:'Port network drawing',accept:{'application/json':['.json']}}]});S.fileHandle=h;return save(true)}catch(err){if(err.name==='AbortError')return}}download(safeName(S.doc.name)+'.json',docJSON(),'application/json');S.dirty=false;setSaveState('Drawing downloaded')}
async function openFile(){if(FS_OK&&'showOpenFilePicker' in window){try{const[h]=await showOpenFilePicker({types:[{description:'Drawings, Visio, draw.io, CSV, images',accept:{'application/json':['.json'],'application/xml':['.drawio','.xml'],'application/vnd.ms-visio.drawing':['.vsdx','.vsdm','.vstx','.vsd','.vst'],'application/vnd.ms-visio.stencil':['.vssx','.vssm','.vss'],'text/csv':['.csv'],'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['.xlsx'],'text/plain':['.txt'],'image/*':['.png','.jpg','.jpeg','.svg','.webp']}}]});const f=await h.getFile();return handleFile(f,h)}catch(err){if(err.name==='AbortError')return}}$('fileInput').click()}
async function handleFile(file,handle=null,at=null){
  const name=file.name.toLowerCase();
  try{
    if(/\.(png|jpe?g|webp|gif|svg)$/.test(name)||file.type.startsWith('image/'))return importImage(file,at);
    if(Visio.isLegacy(name))return notify('Old binary Visio files (.vsd / .vss) cannot be read in a browser — open the file in Visio and save it as .vsdx (drawing) or .vssx (stencil).',8000);
    if(Visio.isStencil(name))return Workspace.importShapes([file]);
    if(Visio.isDrawing(name))return Visio.openDrawing(file);
    // spreadsheets: a rack sheet (or anything dropped on a rack) goes to the rack import, other CSVs to the device import
    if(/\.xls$/.test(name))return notify('Old Excel files (.xls) cannot be read in a browser — open the file in Excel and save it as .xlsx or CSV.',8000);
    if(/\.xlsx$/.test(name))return RackUI.openImport(file,{at});
    if(/\.(csv|tsv)$/.test(name)){const text=await file.text();if(RackSheet.isRackTable(text)||RackUI.rackAt(at))return RackUI.openImport(file,{at});openImportDialog({devices:text});return}
    if(/\.(xml|drawio)$/.test(name)){const text=await file.text();if(Drawio.isDrawing(text))return Drawio.openDrawing(file,text)}
    if(/\.(zip|xml|drawio)$/.test(name)||name.endsWith('.portpack.json'))return Workspace.importShapes([file]);
    if(/\.txt$/.test(name)){openImportDialog({text:await file.text(),tab:'text'});return}
    const data=JSON.parse(await file.text());
    if(data.portLibrary||data.library&&Array.isArray(data.library))return importLibraryData(data);
    if(at&&await TplLib.fileDropped(data,file.name,at))return;
    if(data.portTemplate){const t=await TplLib.importData(data,file.name);S.ltab='templates';renderLeft();notify(`Template “${t.name}” added to Templates ▸ My templates — drag it into any drawing.`,4500);return}
    const doc=C.migrate(data);if(S.dirty&&!await askYes('Unsaved changes stay recoverable with Undo.',{title:'Open “'+file.name+'”?',ok:'Open'}))return;
    loadDocument(doc,{handle:name.endsWith('.json')?handle:null,name:file.name});notify(data.version===3?'Drawing opened.':'Port v'+(data.version||1)+' drawing imported and upgraded to v3.')
  }catch(err){notify(err.message||'Unable to read file.')}}
function loadDocument(doc,{handle=null,name='',id=null}={}){S.fromTemplate=null;if(S.doc&&S.dirty)Workspace.saveCurrent(true);remember();C.clean(doc);Packs.installDoc(doc);Constraints.upgrade(doc);Quick.prepare(doc);S.doc=doc;S.docId=id||Workspace.newId();S.reviewMode=false;S.reviewDraft=null;document.body.classList.remove('reviewing');S.pageIndex=Math.max(0,doc.pages.findIndex(p=>!p.isBackground));S.fileHandle=handle;S.activeLayer=doc.layers[0].id;clearTransient();S.analysis=null;Conn.reset();S.dirty=false;$('docName').value=doc.name;setSaveState(name?'Opened '+name:'Ready');changed();S.dirty=false;fit();render()}
function importImage(file,at){if(file.size>8*1024*1024)return notify('Use an image smaller than 8 MB.');const r=new FileReader();r.onload=()=>{const data=r.result,img=new Image();img.onload=()=>{const ratio=img.naturalHeight/img.naturalWidth||1;mutate(()=>{const c=at||[S.view.x+$('canvas').clientWidth/2/S.view.zoom,S.view.y+$('canvas').clientHeight/2/S.view.zoom],n=C.node('image',0,0,file.name.replace(/\.[^.]+$/,''),160,Math.max(16,160*ratio));C.move(n,grid(c[0]-80),grid(c[1]-n.h/2));n.image=data;n.layer=S.activeLayer;items().push(n);select([n.id])});notify('Image imported. Save it to your library to reuse it as a symbol.')};img.onerror=()=>notify('The image could not be decoded.');img.src=data};r.readAsDataURL(file)}
function importLibraryData(d){const list=(d.library||[]).map(e=>{const p=C.page();p.items=e.items;C.validate({version:3,pages:[p]});carryStencils(e.stencils);return{id:C.uid(),name:String(e.name||'Imported symbol'),items:e.items,...(e.stencils?{stencils:e.stencils}:{})}});S.library.push(...list);saveLibrary();notify(list.length+' library item(s) imported.')}
function saveLibrary(){Store.kvSet('library',S.library).catch(()=>{});try{localStorage.setItem('port-v3-library',JSON.stringify(S.library))}catch{try{localStorage.removeItem('port-v3-library')}catch{}}renderPalette()}

// ---------- images ----------
function svgString(page=pg(),opt={}){return new XMLSerializer().serializeToString(sceneSvg(page,opt))}
function exportSvg(){download(safeName(pg().name)+'.svg',svgString(),'image/svg+xml')}
async function svgToPng(svgText,w,h,bg){const img=new Image(),url=URL.createObjectURL(new Blob([svgText],{type:'image/svg+xml'}));await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error('PNG rendering failed. Try SVG export.'));img.src=url});const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');if(bg){g.fillStyle=bg;g.fillRect(0,0,w,h)}g.drawImage(img,0,0,w,h);URL.revokeObjectURL(url);return new Promise(ok=>c.toBlob(ok,'image/png'))}
async function exportPng(scale=2,transparent=false){const root=sceneSvg(pg()),w=Math.ceil(+root.getAttribute('width')*scale),h=Math.ceil(+root.getAttribute('height')*scale);if(w*h>40e6)return notify('Drawing is too large for PNG at this scale. Use SVG or a lower scale.');if(transparent)root.firstElementChild?.remove();try{const blob=await svgToPng(new XMLSerializer().serializeToString(root),w,h,transparent?null:pg().bg||'#fff');download(safeName(pg().name)+'.png',blob)}catch(err){notify(err.message)}}
async function copyPng(){try{const root=sceneSvg(pg()),w=Math.ceil(+root.getAttribute('width')*2),h=Math.ceil(+root.getAttribute('height')*2);const blob=await svgToPng(new XMLSerializer().serializeToString(root),w,h,pg().bg||'#fff');await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);notify('Page copied to the clipboard as an image — paste it into Word, PowerPoint or Teams.')}catch(err){notify('Clipboard image copy is not available here: '+err.message)}}

// ---------- draw.io / diagrams.net ----------
function drawioXml(){
  const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\n/g,'&#xa;');
  const b64=s=>btoa(unescape(encodeURIComponent(s)));
  const pages=S.doc.pages.map(page=>{const ctx=makeCtx(page,{print:true}),at=new Map(S.doc.layers.map((l,i)=>[l.id,i?'L'+i:'1'])),on=n=>at.get(n.layer)||'1',used=new Set(page.items.map(on)),
      attrName=(k,taken)=>{let a=k.replace(/[^\w]/g,'_');if(!/^[A-Za-z_]/.test(a))a='_'+a;while(taken.has(a.toLowerCase()))a+='_';taken.add(a.toLowerCase());return a},
      // one cell; data and links go on an object around it. A link to a page is draw.io's own page link.
      put=(n,text,style,rest,geo)=>{const val=text.replace(/&/g,'&amp;').replace(/</g,'&lt;'),data=Object.entries(n.data||{}).filter(([,v])=>v!==''&&v!=null),to=n.url?.startsWith('#page:')?S.doc.pages.some(p=>p.id===n.url.slice(6))&&'data:page/id,'+n.url.slice(6):n.url,taken=new Set(['id','label','link','tooltip','placeholders','tags']);
        cells.push(data.length||to?`<object id="${id(n)}" label="${esc(val)}"${data.map(([k,v])=>` ${attrName(k,taken)}="${esc(v)}"`).join('')}${to?` link="${esc(to)}"`:''}><mxCell style="${style}" ${rest}>${geo}</mxCell></object>`:`<mxCell id="${id(n)}" value="${esc(val)}" style="${style}" ${rest}>${geo}</mxCell>`)},
      // what the item is in Port, for when the file comes back (draw.io keeps style entries it does not know)
      port=(n,tag)=>`${tag}portProps=${encodeURIComponent(portUser(n,page.items).PortProps)};`,
      // racks, legends, tables and title blocks are pictures there, and themselves again here
      whole=n=>`portItem=${encodeURIComponent(JSON.stringify({...n,url:undefined,group:undefined,target:undefined}))};`,
      cells=['<mxCell id="0"/>',...S.doc.layers.map((l,i)=>i&&!used.has('L'+i)?'':`<mxCell id="${i?'L'+i:1}" value="${esc(l.name)}" ${l.visible===false?'visible="0" ':''}${l.locked?'style="locked=1;" ':''}parent="0"/>`)];RCTX=ctx;const ids=new Map();let k=2;const id=n=>{if(!ids.has(n.id))ids.set(n.id,'c'+k++);return ids.get(n.id)};
    const lbl=n=>(n.labels||[]).filter(l=>!Shapes.labelHidden(n,l)).map(l=>resolveLabel(n,l,ctx)).join('\n');
    for(const n of page.items.filter(i=>i.kind!=='edge')){const geo=`<mxGeometry x="${n.x.toFixed(1)}" y="${n.y.toFixed(1)}" width="${n.w.toFixed(1)}" height="${n.h.toFixed(1)}" as="geometry"/>`;
      if(n.kind==='zone')put(n,lbl(n),`rounded=1;arcSize=3;absoluteArcSize=1;whiteSpace=wrap;html=1;container=1;collapsible=0;fillColor=${n.fill};strokeColor=${n.stroke};dashed=${n.dash?1:0};verticalAlign=top;align=left;spacingLeft=12;spacingTop=4;fontStyle=1;fontSize=14;${port(n,'portZone=1;')}`,`vertex="1" parent="${on(n)}"`,geo);
      else if(n.kind==='node'){let style;if(Shapes.kindOf(n.type)==='device'||n.image){const svg=n.image?null:new XMLSerializer().serializeToString(nodeSvg(n,ctx));style=`shape=image;html=1;verticalLabelPosition=bottom;verticalAlign=top;imageAspect=1;aspect=fixed;image=${n.image?n.image.replace(';base64',''):'data:image/svg+xml,'+b64(svg)};`}else if(Shapes.kindOf(n.type)==='basic'){style=`${{ellipse:'ellipse;',diamond:'rhombus;',triangle:'triangle;direction=north;',hexagon:'shape=hexagon;perimeter=hexagonPerimeter2;',cylinder:'shape=cylinder3;boundedLbl=1;',document:'shape=document;',note:'shape=note;',cloudshape:'ellipse;shape=cloud;',parallelogram:'shape=parallelogram;',roundrect:'rounded=1;',pill:'rounded=1;arcSize=50;',arrow:'shape=singleArrow;',chevron:'shape=step;'}[n.type]||''}whiteSpace=wrap;html=1;fillColor=${n.fill==='none'?'none':n.fill};strokeColor=${n.stroke};`}else{const svg=new XMLSerializer().serializeToString(nodeSvg(n,ctx));style=`shape=image;html=1;verticalLabelPosition=middle;imageAspect=0;${Math.abs(n.labels?.[0]?.rotation||0)===90?'horizontal=0;':''}image=data:image/svg+xml,${b64(svg)};`}
        if((Shapes.kindOf(n.type)==='device'||Shapes.kindOf(n.type)==='basic')&&!n.image)style+=port(n,`portType=${n.type};`);else if(!n.image)style+=whole(n);if(n.rotation)style+=`rotation=${n.rotation};`;put(n,lbl(n),style,`vertex="1" parent="${on(n)}"`,geo)}
      else if(n.kind==='text')put(n,lbl(n),`text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;fontSize=${n.labels?.[0]?.size||13};${n.fill?'fillColor='+n.fill+';':''}${n.stroke?'strokeColor='+n.stroke+';':''}`,`vertex="1" parent="${on(n)}"`,geo);
      else{const svg=new XMLSerializer().serializeToString(itemSvg(n,page));cells.push(`<mxCell id="${id(n)}" value="" style="shape=image;imageAspect=0;image=data:image/svg+xml,${b64(svg)};${whole(n)}" vertex="1" parent="${on(n)}">${geo}</mxCell>`)}}
    for(const e of page.items.filter(i=>i.kind==='edge')){const pts=e.points.slice(1,-1).map(p=>`<mxPoint x="${p[0].toFixed(1)}" y="${p[1].toFixed(1)}"/>`).join(''),ends=['from','to'].map(k=>e[k]&&ids.has(e[k].node)?` ${k==='from'?'source':'target'}="${ids.get(e[k].node)}"`:'').join(''),arrow=m=>({arrow:'block',openArrow:'open',dot:'oval',circle:'oval',diamond:'diamond',bar:'dash'}[m]||'none');
      const style=`${e.routing==='auto'||e.routing==='hv'||e.routing==='vh'?'edgeStyle=orthogonalEdgeStyle;':''}${e.curve==='smooth'?'curved=1;':'rounded=0;'}html=1;endArrow=${arrow(e.endMarker)};startArrow=${arrow(e.startMarker)};${e.startMarker==='circle'?'startFill=0;':''}${e.endMarker==='circle'||e.endMarker==='openArrow'?'endFill=0;':''}strokeColor=${e.stroke};strokeWidth=${e.strokeWidth||2};${e.dash?'dashed=1;dashPattern='+e.dash.replace(/\s+/g,' ')+';':''}${e.jumps!==false?'jumpStyle=arc;':''}${e.double?'shape=link;':''}`;
      put(e,lbl(e),style+port(e,'portLink=1;'),`edge="1" parent="${on(e)}"${ends}`,`<mxGeometry relative="1" as="geometry"><mxPoint x="${e.points[0][0]}" y="${e.points[0][1]}" as="sourcePoint"/><mxPoint x="${e.points.at(-1)[0]}" y="${e.points.at(-1)[1]}" as="targetPoint"/>${pts?`<Array as="points">${pts}</Array>`:''}</mxGeometry>`)}
    RCTX=null;const ps=C.pageSize(page);return`<diagram name="${esc(page.name)}" id="${page.id}"><mxGraphModel dx="0" dy="0" grid="1" gridSize="10" page="1" pageWidth="${Math.round(ps.w)}" pageHeight="${Math.round(ps.h)}" background="${page.bg||'#ffffff'}"><root>${cells.join('')}</root></mxGraphModel></diagram>`});
  return`<mxfile host="Port Network Studio" modified="${new Date().toISOString()}" version="3">${pages.join('')}</mxfile>`}
function exportDrawio(){download(safeName(S.doc.name)+'.drawio',drawioXml(),'application/xml');notify('draw.io file exported — open it in diagrams.net (which can also convert to Visio and Lucidchart).'+hiddenNote(),6000)}
// Said with each export: what is hidden here is in the file too, switched off.
function hiddenNote(){const off=S.doc.layers.filter(l=>l.visible===false&&S.doc.pages.some(p=>p.items.some(n=>n.layer===l.id)));return off.length?` Hidden layer${off.length>1?'s':''} ${off.map(l=>'“'+l.name+'”').join(', ')} ${off.length>1?'are':'is'} in the file, switched off.`:''}
function nodeSvg(n,ctx){const root=document.createElementNS(NS,'svg');root.setAttribute('xmlns',NS);root.setAttribute('viewBox',`${n.x} ${n.y} ${n.w} ${n.h}`);root.setAttribute('width',n.w);root.setAttribute('height',n.h);const g=el('g',{},root);drawNode({...n,labels:[],rotation:0},g,ctx);return root}
function itemSvg(n,page){return sceneSvg({...page,items:[{...n,labels:n.labels}],background:null},{pad:0,area:C.box(n)})}

// ---------- Visio .vsdx (flattened via the rendered SVG) ----------
// The drawing flattened for Visio and AutoCAD: each sheet drawn off-screen and read back as plain geometry and text
// (inches, origin top-left, Y down), shapes keeping their data, layers, links and hyperlinks. ids: only those pages.
async function buildIR(ids=null){
  const host=document.createElement('div');host.style.cssText='position:fixed;left:-30000px;top:0;opacity:0;pointer-events:none';document.body.append(host);
  const IN=96,pages=[],layerIndex=new Map(S.doc.layers.map((l,i)=>[l.id,i]));
  // background pages are flattened into each sheet so per-page fields ({{page.name}}, sheet numbers) stay correct
  const fgPages=S.doc.pages.filter(p=>!p.isBackground&&(!ids||ids.includes(p.id)));
  try{for(const page of fgPages){
    const ps=C.pageSize(page),svg=document.createElementNS(NS,'svg');svg.setAttribute('viewBox',`0 0 ${ps.w} ${ps.h}`);svg.setAttribute('width',ps.w);svg.setAttribute('height',ps.h);host.append(svg);
    const bgSrc=page.background&&S.doc.pages.find(p=>p.id===page.background),bgPage=bgSrc?Constraints.bgView(bgSrc,page):null;
    if(bgPage)drawScene(el('g',{},svg),bgPage,makeCtx(bgPage,{print:true,all:true,tag:true,prefix:'xb',fieldPage:page}));
    const ctx=makeCtx(page,{print:true,all:true,tag:true,prefix:'x'});drawScene(el('g',{},svg),page,ctx);RCTX=ctx;const pageItems=bgPage?[...bgPage.items,...page.items]:page.items;
    const inv=svg.getScreenCTM().inverse(),shapes=[];let sid=1;const idMap=new Map();
    for(const g of svg.querySelectorAll(':scope > g > g[data-id]')){
      const n=pageItems.find(i=>i.id===g.dataset.id);if(!n)continue;const layers=[layerIndex.get(n.layer)??0];const isBg=bgPage&&bgPage.items.includes(n);RCTX=isBg?makeCtx(bgPage,{print:true,fieldPage:page}):ctx;
      if(n.kind==='edge'){const lab=(n.labels||[]).map(l=>resolveLabel(n,l,ctx)).join('\n');const id=sid++;idMap.set(n.id,id);shapes.push({id,kind:'connector',points:n.points.map(p=>[p[0]/IN,p[1]/IN]),stroke:n.stroke,weight:(n.strokeWidth||2)*.75,dash:n.dash?(n.dash.startsWith('1 ')||n.dash.startsWith('2 ')?2:1):0,beginArrow:n.startMarker||'none',endArrow:n.endMarker||'none',text:lab,textColor:n.labels?.[0]?.color||'#34465e',textSize:(n.labels?.[0]?.size||11)*.75,from:null,to:null,_from:n.from?.node,_to:n.to?.node,data:fieldsData(n,S.doc.linkFields),user:portUser(n,pageItems),layers});
        for(const t of g.querySelectorAll('text'))if(!t.closest('[data-label]'))pushText(t,shapes,inv,()=>sid++,layers,null,{PortKind:'auto',PortOwner:id});continue}
      const geoms=[],texts=[];
      for(const shape of g.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon')){if(shape.closest('defs,marker,pattern,clipPath,title,[data-label],svg[data-picture]'))continue;const st=getComputedStyle(shape),fill=colorOf(st.fill),stroke=colorOf(st.stroke);if(!fill&&!stroke)continue;if(st.display==='none'||st.visibility==='hidden')continue;const seen=v=>{const x=parseFloat(v);return Number.isFinite(x)?x:1},op=seen(st.opacity)*seen(st.fillOpacity);
        const m=inv.multiply(shape.getScreenCTM()),sc=Math.sqrt(Math.abs(m.a*m.d-m.b*m.c));for(const pts of flatten(shape)){if(pts.length<2)continue;const g={closed:isClosed(shape,pts),fill:fill&&op>.05?fill:null,fillOpacity:op,stroke,weight:stroke?(parseFloat(st.strokeWidth)||1)*sc*.75:0,dash:st.strokeDasharray&&st.strokeDasharray!=='none'?1:0,points:pts.map(p=>{const q=new DOMPoint(p[0],p[1]).matrixTransform(m);return[q.x,q.y]})};
          // SVG fills an open outline as if it were closed: write that as a closed filled part plus the open line
          if(!g.closed&&g.fill&&pts.length>2){geoms.push({...g,closed:true,stroke:null,weight:0});if(stroke)geoms.push({...g,fill:null})}else geoms.push(g)}}
      const images=[...g.querySelectorAll('image')].filter(im=>!im.closest('svg[data-picture]')),pics=[...g.querySelectorAll('svg[data-picture]')].filter(p=>!p.parentNode.closest('svg[data-picture]'));
      if(!geoms.length&&!images.length&&!pics.length&&!g.querySelector('text'))continue;
      // bounds by loop: a shape can have hundreds of thousands of points (spreading them overflows the call stack)
      const bx=n.kind==='node'||n.kind==='zone'||n.kind==='text'||n.kind==='table'||n.kind==='legend'?C.box(n):null;
      // a picture in a rack is clipped to its slot on screen; the export has no clip, so its geometry is held there too
      if(Shapes.rackItems[n.type]?.face==='art'&&bx)for(const gm of geoms)gm.points=gm.points.map(q=>[Math.max(bx.x,Math.min(bx.x+bx.w,q[0])),Math.max(bx.y,Math.min(bx.y+bx.h,q[1]))]);
      let x0=bx?bx.x:Infinity,y0=bx?bx.y:Infinity,x1=bx?bx.x+bx.w:-Infinity,y1=bx?bx.y+bx.h:-Infinity;
      for(const gm of geoms)for(const q of gm.points){if(q[0]<x0)x0=q[0];if(q[0]>x1)x1=q[0];if(q[1]<y0)y0=q[1];if(q[1]>y1)y1=q[1]}if(!Number.isFinite(x0)){x0=bx?.x||0;y0=bx?.y||0;x1=x0+(bx?.w||1);y1=y0+(bx?.h||1)}
      const id=sid++;idMap.set(n.id,id);const main=n.labels?.[0],mainText=main&&!Shapes.labelHidden(n,main)?resolveLabel(n,main,RCTX):'',
        // a name on a unit's own picture goes out after the picture, on top of it, not as the text of the shape under it
        onPic=Shapes.rackItems[n.type]?.face==='art'&&(pics.length||images.length);
      const sh={id,kind:'shape',name:Shapes.nameOf(n.type||n.kind),x:x0/IN,y:y0/IN,w:Math.max(.01,(x1-x0)/IN),h:Math.max(.01,(y1-y0)/IN),angle:0,geoms:geoms.map(gm=>({...gm,points:gm.points.map(p=>[(p[0]-x0)/IN,(p[1]-y0)/IN])})),data:n.kind==='node'?fieldsData(n,S.doc.fields):n.kind==='zone'?fieldsData(n,C.ZONE_FIELDS):[],user:portUser(n,pageItems),hyperlink:!n.url?null:n.url.startsWith('#page:')?(to=>to?{subAddress:to.name}:null)(fgPages.find(p=>p.id===n.url.slice(6))):n.url.startsWith('#')?null:n.url,layers};
      if(main&&mainText&&!onPic){const mm=C.labelMetrics(main,mainText);sh.text=mainText;sh.textColor=main.color||'#34465e';sh.textSize=main.size*.75;sh.bold=!!main.bold;sh.italic=!!main.italic;sh.align=main.align==='start'?'left':main.align==='end'?'right':'center';sh.textBox={x:(main.x+mm.left-x0-4)/IN,y:(main.y+mm.top-y0-2)/IN,w:(mm.w+8)/IN,h:(mm.h+4)/IN};
        // a rotated label (a vertical PDU's name): the text block turns about its own centre, which turns about the anchor
        if(main.rotation){const a=main.rotation*Math.PI/180,cx=main.x+mm.left+mm.w/2-main.x,cy=main.y+mm.top+mm.h/2-main.y,px=main.x+cx*Math.cos(a)-cy*Math.sin(a),py=main.y+cx*Math.sin(a)+cy*Math.cos(a);sh.textBox={...sh.textBox,x:(px-mm.w/2-4-x0)/IN,y:(py-mm.h/2-2-y0)/IN};sh.textAngle=-a}}
      if(geoms.length)shapes.push(sh);else if(sh.text)shapes.push({...sh,geoms:[]});
      for(const pe of pics){const m=inv.multiply(pe.parentNode.getScreenCTM()),a=k=>+pe.getAttribute(k)||0,c=[[a('x'),a('y')],[a('x')+a('width'),a('y')+a('height')]].map(q=>new DOMPoint(q[0],q[1]).matrixTransform(m)),px=Math.min(c[0].x,c[1].x),py=Math.min(c[0].y,c[1].y),pw=Math.abs(c[1].x-c[0].x),ph=Math.abs(c[1].y-c[0].y);
        const bin=pw>.5&&ph>.5?await picturePng(pe,pw,ph):null;if(bin)shapes.push({id:sid++,kind:'image',x:px/IN,y:py/IN,w:pw/IN,h:ph/IN,mime:bin.mime,data:bin.data,layers})}
      for(const im of images){const bb=im.getBBox(),m=inv.multiply(im.getScreenCTM()),p0=new DOMPoint(bb.x,bb.y).matrixTransform(m),p1=new DOMPoint(bb.x+bb.width,bb.y+bb.height).matrixTransform(m),href=im.getAttribute('href')||'';const bin=await imageBytes(href);if(bin)shapes.push({id:sid++,kind:'image',x:p0.x/IN,y:p0.y/IN,w:(p1.x-p0.x)/IN,h:(p1.y-p0.y)/IN,mime:bin.mime,data:bin.data,layers})}
      // text the item draws for itself (a zone's VLAN · subnet…): Port redraws it when the file comes back
      for(const t of g.querySelectorAll('text'))if(!t.closest('[data-label]')&&!t.closest('svg[data-picture]'))pushText(t,shapes,inv,()=>sid++,layers,null,{PortKind:'auto',PortOwner:id});
      // the main label already went out as the shape's text (with or without geometry): do not write it twice
      for(const lg of g.querySelectorAll('[data-label]')){if(main&&lg.dataset.label===main.id&&!onPic&&(geoms.length||sh.text))continue;for(const t of lg.querySelectorAll('text'))pushText(t,shapes,inv,()=>sid++,layers,lg.querySelector('rect'))}}
    for(const s of shapes)if(s.kind==='connector'){s.from=idMap.get(s._from)??null;s.to=idMap.get(s._to)??null;delete s._from;delete s._to}
    RCTX=null;const[wmm,hmm]=C.dimensions(page);pages.push({id:page.id,name:page.name,width:wmm/25.4,height:hmm/25.4,background:false,backPage:null,layers:S.doc.layers.map(l=>({name:l.name,visible:l.visible!==false,print:l.print!==false,locked:!!l.locked})),shapes});svg.remove()}
    return{title:S.doc.name,author:S.doc.meta.author||'',company:S.doc.meta.company||'',description:S.doc.meta.description||'',pages}}finally{host.remove();RCTX=null}}
async function exportVsdx(){
  if(typeof VsdxWriter==='undefined')return notify('Visio writer not loaded.');notify('Preparing Visio file…',2500);
  try{const bytes=VsdxWriter.build(await buildIR());
    download(safeName(S.doc.name)+'.vsdx',new Blob([bytes],{type:'application/vnd.ms-visio.drawing'}));notify('Visio file exported: shapes keep their Shape Data, layers and hyperlinks; connectors stay glued.'+hiddenNote(),6000)
  }catch(err){console.error(err);notify('Visio export failed: '+err.message)}}
// AutoCAD: one DXF per sheet in millimetres (this page, or every page in a ZIP). Pictures cannot go into a DXF.
async function exportDxf(all=false){
  if(typeof DxfWriter==='undefined')return notify('AutoCAD writer not loaded.');notify('Preparing AutoCAD file…',2500);
  try{const fg=S.doc.pages.filter(p=>!p.isBackground),list=all?fg:[pg().isBackground?fg[0]:pg()],ir=await buildIR(list.map(p=>p.id)),used=new Set();
    const files=ir.pages.map((p,i)=>{const r=DxfWriter.build(ir,{page:i});let base=safeName(`${S.doc.name} - ${p.name}`),name=base+'.dxf';for(let k=2;used.has(name);k++)name=`${base} ${k}.dxf`;used.add(name);return{...r,name}});
    if(files.length===1)download(files[0].name,files[0].dxf,'application/dxf');else download(safeName(S.doc.name)+' - AutoCAD.zip',new Blob([VsdxWriter.zip(files.map(f=>({name:f.name,data:f.dxf})))],{type:'application/zip'}));
    const img=files.reduce((s,f)=>s+(f.skipped?.images||0),0);notify(`${files.length>1?files.length+' AutoCAD files':'AutoCAD file'} exported (DXF, millimetres, one sheet each)${img?` — ${img} picture${img>1?'s were':' was'} left out: DXF cannot hold pictures`:''}.`+hiddenNote(),6000)
  }catch(err){console.error(err);notify('AutoCAD export failed: '+err.message)}}
// A converted vendor picture (EMF → SVG, from a Visio stencil) goes out as a PNG, as it was a picture in Visio: its
// vector detail would be tens of thousands of tiny segments. One render per distinct picture and size.
const picCache=new Map();
function picturePng(el,w,h){const src=new XMLSerializer().serializeToString(el),k=Math.min(4,2048/Math.max(w,h,1)),W=Math.max(1,Math.round(w*k)),H=Math.max(1,Math.round(h*k));let hs=2166136261;for(let i=0;i<src.length;i+=7)hs=Math.imul(hs^src.charCodeAt(i),16777619);const key=`${W}x${H}:${src.length}:${hs>>>0}`;
  if(!picCache.has(key))picCache.set(key,(async()=>{const s=src.replace(/^<svg\b[^>]*>/,m=>m.replace(/\s(?:x|y|width|height)="[^"]*"/g,'').replace(/^<svg/,`<svg width="${W}" height="${H}"`)),url=URL.createObjectURL(new Blob([s],{type:'image/svg+xml'}));
    try{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=W;c.height=H;c.getContext('2d').drawImage(img,0,0,W,H);const b=await new Promise(r=>c.toBlob(r,'image/png'));return b?{mime:'image/png',data:new Uint8Array(await b.arrayBuffer())}:null}catch{return null}finally{URL.revokeObjectURL(url)}})());
  return picCache.get(key)}
// What an item is in Port, as Visio User cells: a drawing exported from Port opens again with real zones, devices and links.
function portUser(n,pageItems){const portIx=r=>{const i=r?.port?pageItems.find(x=>x.id===r.node)?.ports?.findIndex(p=>p.id===r.port):-1;return i>=0?i:undefined};
  const props=n.kind==='zone'?{style:n.style,pin:n.pin,contain:n.contain,autoFit:n.autoFit,showMeta:n.showMeta,dash:n.dash}
    :n.kind==='node'?{display:n.display,pin:n.pin,ports:(n.ports||[]).map(p=>[+(+p.x).toFixed(4),+(+p.y).toFixed(4),p.name||''])}
    :n.kind==='edge'?{linkType:n.linkType,fromIf:n.fromIf,toIf:n.toIf,routing:n.routing,fromPort:portIx(n.from),toPort:portIx(n.to)}:{};
  return{PortKind:n.kind,PortType:n.kind==='node'?n.type:null,PortProps:JSON.stringify(props)}}
function fieldsData(n,fields){return fields.map(f=>({label:f.label,value:n.data?.[f.key]})).filter(x=>x.value!==undefined&&x.value!==null&&String(x.value)!=='').map(x=>({label:x.label,value:String(x.value)}))}
function colorOf(v){if(!v||v==='none'||v==='transparent')return null;const m=/rgba?\(([^)]+)\)/.exec(v);if(!m)return v.startsWith('#')?v:null;const p=m[1].split(',').map(s=>parseFloat(s));if(p.length>3&&p[3]<.05)return null;return'#'+p.slice(0,3).map(x=>Math.round(x).toString(16).padStart(2,'0')).join('')}
function isClosed(sh,pts){const t=sh.tagName;if(['rect','circle','ellipse','polygon'].includes(t))return true;if(t==='line'||t==='polyline')return false;const a=pts[0],b=pts.at(-1);return/z/i.test(sh.getAttribute('d')||'')&&Math.hypot(a[0]-b[0],a[1]-b[1])<.5}
function flatten(sh){const t=sh.tagName,num=a=>parseFloat(sh.getAttribute(a))||0;
  if(t==='rect'){const x=num('x'),y=num('y'),w=num('width'),h=num('height'),r=Math.min(num('rx')||num('ry'),w/2,h/2);if(!r)return[[[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]]];const pts=[];const arc=(cx,cy,a0)=>{for(let i=0;i<=6;i++){const a=(a0+i*15)*Math.PI/180;pts.push([cx+r*Math.cos(a),cy+r*Math.sin(a)])}};arc(x+w-r,y+r,-90);arc(x+w-r,y+h-r,0);arc(x+r,y+h-r,90);arc(x+r,y+r,180);pts.push(pts[0]);return[pts]}
  if(t==='circle'||t==='ellipse'){const cx=num('cx'),cy=num('cy'),rx=t==='circle'?num('r'):num('rx'),ry=t==='circle'?num('r'):num('ry'),pts=[];for(let i=0;i<=36;i++){const a=i/36*Math.PI*2;pts.push([cx+rx*Math.cos(a),cy+ry*Math.sin(a)])}return[pts]}
  if(t==='line')return[[[num('x1'),num('y1')],[num('x2'),num('y2')]]];
  if(t==='polyline'||t==='polygon'){const v=(sh.getAttribute('points')||'').trim().split(/[\s,]+/).map(Number),pts=[];for(let i=0;i+1<v.length;i+=2)pts.push([v[i],v[i+1]]);if(t==='polygon'&&pts.length)pts.push(pts[0]);return[pts]}
  const d=sh.getAttribute('d')||'';
  if(!/[CcSsQqTtAa]/.test(d))return parseLinear(d);
  const len=sh.getTotalLength();if(!len)return[];const n=Math.ceil(len/Math.max(.6,len/400)),step=len/n,at=s=>sh.getPointAtLength(Math.min(s,len)),out=[];let cur=[],prev=null;
  // a jump is a moveto: bisect for where this subpath ends (and the next starts), so a subpath closed with z closes
  for(let k=0;k<=n;k++){const s=k*step,p=at(s);if(prev&&Math.hypot(p.x-prev.x,p.y-prev.y)>step*3){let lo=s-step,hi=s,pl=prev;while(hi-lo>1e-3){const m=(lo+hi)/2,q=at(m);if(Math.hypot(q.x-pl.x,q.y-pl.y)<=(m-lo)*1.001+1e-4){lo=m;pl=q}else hi=m}if(lo>s-step)cur.push([pl.x,pl.y]);if(cur.length>1)out.push(cur);const q=at(hi);cur=[[q.x,q.y]]}cur.push([p.x,p.y]);prev=p}if(cur.length>1)out.push(cur);return out}
function parseLinear(d){const tok=d.match(/[MLHVZmlhvz]|-?\d*\.?\d+(?:e-?\d+)?/g)||[],out=[];let cur=[],x=0,y=0,sx=0,sy=0,cmd='M',i=0;const n=()=>parseFloat(tok[i++]);
  while(i<tok.length){if(/[a-z]/i.test(tok[i]))cmd=tok[i++];const rel=cmd===cmd.toLowerCase(),c=cmd.toUpperCase();
    if(c==='Z'){if(cur.length){cur.push([sx,sy]);out.push(cur)}cur=[];x=sx;y=sy;continue}
    if(c==='M'){if(cur.length>1)out.push(cur);x=rel?x+n():n();y=rel?y+n():n();sx=x;sy=y;cur=[[x,y]];cmd=rel?'l':'L'}else if(c==='L'){x=rel?x+n():n();y=rel?y+n():n();cur.push([x,y])}else if(c==='H'){x=rel?x+n():n();cur.push([x,y])}else if(c==='V'){y=rel?y+n():n();cur.push([x,y])}else i++}
  if(cur.length>1)out.push(cur);return out}
function pushText(t,shapes,inv,nextId,layers,bgRect,user){const lines=[...t.querySelectorAll('tspan')].map(s=>s.textContent);const text=lines.length?lines.join('\n'):t.textContent;if(!text.trim())return;let bb;try{bb=t.getBBox()}catch{return}const m=inv.multiply(t.getScreenCTM()),p0=new DOMPoint(bb.x,bb.y).matrixTransform(m),p1=new DOMPoint(bb.x+bb.width,bb.y+bb.height).matrixTransform(m),st=getComputedStyle(t),anchor=t.getAttribute('text-anchor');
  // turned text (a vertical PDU's name in a rear view): its unturned box around the turned centre, plus the angle;
  // mirrored text (a flipped shape) keeps the plain box, as before
  const ang=m.a*m.d-m.b*m.c>0?Math.atan2(m.b,m.a):0,k=Math.hypot(m.a,m.b),c=new DOMPoint(bb.x+bb.width/2,bb.y+bb.height/2).matrixTransform(m),box=Math.abs(ang)>.01?{x:(c.x-bb.width*k/2-3)/96,y:(c.y-bb.height*k/2-1)/96,w:(bb.width*k+6)/96,h:(bb.height*k+2)/96,textAngle:-ang}:{x:(Math.min(p0.x,p1.x)-3)/96,y:(Math.min(p0.y,p1.y)-1)/96,w:(Math.abs(p1.x-p0.x)+6)/96,h:(Math.abs(p1.y-p0.y)+2)/96};
  shapes.push({id:nextId(),kind:'text',...box,text,textColor:colorOf(st.fill)||'#334155',textSize:(parseFloat(st.fontSize)||11)*.75*Math.sqrt(Math.abs(m.a*m.d-m.b*m.c)),bold:(+st.fontWeight||400)>=600,italic:st.fontStyle==='italic',font:'Segoe UI',align:anchor==='middle'?'center':anchor==='end'?'right':'left',fill:bgRect?colorOf(getComputedStyle(bgRect).fill):null,stroke:null,layers,user})}
async function imageBytes(href){const m=/^data:(image\/[\w+.-]+);base64,(.*)$/.exec(href);if(!m)return null;let mime=m[1],b64=m[2];if(mime==='image/svg+xml'||mime==='image/webp'||mime==='image/gif'){try{const img=new Image();img.src=href;await img.decode();const c=document.createElement('canvas');c.width=Math.min(1024,img.naturalWidth||256);c.height=Math.round(c.width*(img.naturalHeight||256)/(img.naturalWidth||256));c.getContext('2d').drawImage(img,0,0,c.width,c.height);b64=c.toDataURL('image/png').split(',')[1];mime='image/png'}catch{return null}}const bin=atob(b64),data=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)data[i]=bin.charCodeAt(i);return{mime,data}}

// ---------- share links (drawing compressed into the URL hash — never sent to a server) ----------
async function compress(text){const s=new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));const buf=new Uint8Array(await new Response(s).arrayBuffer());let bin='';for(let i=0;i<buf.length;i+=8192)bin+=String.fromCharCode(...buf.subarray(i,i+8192));return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
async function decompress(b64){const bin=atob(b64.replace(/-/g,'+').replace(/_/g,'/')),buf=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)buf[i]=bin.charCodeAt(i);const s=new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'));return new Response(s).text()}
async function shareLink(){try{if(typeof CompressionStream==='undefined')throw Error('this browser cannot compress links');const code=await compress(JSON.stringify(Packs.embedUsed(S.doc))),url=location.href.split('#')[0]+'#doc='+code;if(url.length>60000)notify(`Link is ${Math.round(url.length/1024)} KB — large drawings (or embedded images) may not survive chat apps. Prefer sending the .json file.`,7000);await navigator.clipboard.writeText(url);notify('Share link copied. The drawing travels inside the link itself — nothing is uploaded.',5000)}catch(err){notify('Could not create a share link: '+err.message)}}
async function loadFromHash(){const m=/#doc=([\w-]+)/.exec(location.hash);if(!m)return false;try{const doc=C.migrate(JSON.parse(await decompress(m[1])));loadDocument(doc,{name:'shared link'});history.replaceState(null,'',location.pathname+location.search);notify('Shared drawing opened. Save it to keep a copy.');return true}catch(err){notify('The shared link could not be opened: '+err.message);return false}}

// ---------- print ----------
function previewPrint(all=false){
  const list=all?S.doc.pages.filter(p=>!p.isBackground):[pg()],area=$('printPages');area.replaceChildren();const sizes=new Set();
  for(const p of list){const[w,h]=C.dimensions(p),m=p.margin;sizes.add(w+'x'+h);
    if(p.printSizing==='tile'){const tw=w-2*m,th=h-2*m,ps=C.pageSize(p),cols=Math.ceil(ps.w/(tw*C.PX*(p.tileScale||1)/1)),k=p.tileScale||1;const sheetW=(p.tilePaper?C.dimensions({...p,paper:p.tilePaper}):[w,h]);const sw=sheetW[0]-2*m,sh=sheetW[1]-2*m,nx=Math.ceil(ps.w/(sw*C.PX/k)),ny=Math.ceil(ps.h/(sh*C.PX/k));sizes.add(sheetW.join('x'));
      for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const area2={x:i*sw*C.PX/k,y:j*sh*C.PX/k,w:sw*C.PX/k,h:sh*C.PX/k},root=sceneSvg(p,{pad:0,area:area2});root.setAttribute('preserveAspectRatio','xMinYMin meet');root.style.width='100%';root.style.height='100%';const sheet=document.createElement('div');sheet.className='print-sheet';sheet.style.width=sheetW[0]+'mm';sheet.style.height=sheetW[1]+'mm';sheet.style.padding=m+'mm';sheet.append(root);const tag=document.createElement('div');tag.className='tileTag';tag.textContent=`${p.name} · tile ${j*nx+i+1}/${nx*ny} (row ${j+1}, col ${i+1})`;sheet.append(tag);area.append(sheet)}continue}
    const root=sceneSvg(p,p.printSizing==='actual'?{pad:0,area:{x:m*C.PX,y:m*C.PX,w:(w-2*m)*C.PX,h:(h-2*m)*C.PX}}:{});root.setAttribute('preserveAspectRatio','xMidYMid meet');root.style.width='100%';root.style.height='100%';const sheet=document.createElement('div');sheet.className='print-sheet';sheet.style.width=w+'mm';sheet.style.height=h+'mm';sheet.style.padding=m+'mm';sheet.style.background=p.bg||'#fff';sheet.append(root);area.append(sheet)}
  const[w,h]=C.dimensions(list[0]);$('printRules').textContent=`@page{size:${list[0].printSizing==='tile'&&list[0].tilePaper?C.dimensions({...list[0],paper:list[0].tilePaper}).map(v=>v+'mm').join(' '):w+'mm '+h+'mm'};margin:0}`;
  $('printWarning').textContent=sizes.size>1?'Mixed sheet sizes: browsers usually apply the first size to every sheet. Print pages individually for exact sizes.':'Tip: turn off browser headers/footers and choose “Save as PDF” for a vector PDF.';$('printPreview').hidden=false}
