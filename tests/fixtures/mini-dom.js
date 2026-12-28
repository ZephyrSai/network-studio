// Just enough of an XML DOM for the importers to be tested in Node: elements, attributes, text, CDATA.
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"},dec=s=>s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(m,e)=>e[0]==='#'?String.fromCodePoint(e[1]==='x'?parseInt(e.slice(2),16):+e.slice(1)):ENT[e]??m);
class El{constructor(name,attrs){this.nodeType=1;this.nodeName=this.tagName=name;this.localName=name.replace(/^.*:/,'');this.attrs=attrs;this.childNodes=[]}
  get children(){return this.childNodes.filter(c=>c.nodeType===1)}get attributes(){return Object.entries(this.attrs).map(([name,value])=>({name,value}))}get textContent(){return this.childNodes.map(c=>c.nodeType===3?c.nodeValue:c.textContent).join('')}
  getAttribute(n){return this.attrs[n]??null}hasAttribute(n){return n in this.attrs}getAttributeNS(ns,n){return Object.entries(this.attrs).find(([k])=>k.replace(/^.*:/,'')===n)?.[1]??null}
  getElementsByTagName(t){const out=[];const walk=e=>{for(const c of e.children){if(t==='*'||c.nodeName===t)out.push(c);walk(c)}};walk(this);return out}
  querySelector(t){return this.getElementsByTagName(t)[0]||null}}
class DOMParser{parseFromString(s){const doc=new El('#document',{}),stack=[doc],re=/<\?[^]*?\?>|<!--[^]*?-->|<!\[CDATA\[([^]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s\/>]+)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;let m,bad=false;
  while((m=re.exec(s))){const top=stack.at(-1);if(m[1]!=null)top.childNodes.push({nodeType:3,nodeValue:m[1]});else if(m[2]){if(top.nodeName!==m[2])bad=true;else stack.pop()}else if(m[3]){const a={};for(const x of(m[4]||'').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))a[x[1]]=dec(x[2]??x[3]);const e=new El(m[3],a);top.childNodes.push(e);if(!m[5])stack.push(e)}else if(m[6]!=null&&stack.length>1)top.childNodes.push({nodeType:3,nodeValue:dec(m[6])})}
  if(bad||stack.length!==1||!doc.children.length){const d=new El('#document',{});d.childNodes.push(new El('parsererror',{}));d.documentElement=d.children[0];return d}doc.documentElement=doc.children[0];return doc}}
module.exports={DOMParser};
