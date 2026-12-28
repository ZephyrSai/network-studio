// The app's own questions, in place of the browser's prompt() and confirm(): they look like the rest of the app, name what the button does, and can sit on top of an open dialog.
// askText(title,{value,label,hint,ok,type,attrs}) → the text, or null when cancelled.  askYes(question,{title,ok,danger}) → true or false.
const Ask=(()=>{
let settle=null;
function open(body,ok,danger,read){const d=$('ask');if(settle)settle(null);
  d.innerHTML=`${body}<div class="askBtns"><button data-ask="no">Cancel</button><button class="primary${danger?' danger':''}" data-ask="ok">${html(ok)}</button></div>`;
  return new Promise(done=>{settle=v=>{settle=null;d.onclick=d.onkeydown=d.oncancel=null;if(d.open)d.close();done(v)};const yes=()=>settle(read()),no=()=>settle(null);
    d.onclick=e=>{const a=e.target.closest('[data-ask]')?.dataset.ask;if(a==='ok')yes();else if(a==='no')no()};
    d.oncancel=e=>{e.preventDefault();no()};
    // the keys are for this question only, not for the drawing behind it
    d.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();yes()}};
    d.showModal();const i=d.querySelector('input');if(i){i.focus();i.select()}else d.querySelector(danger?'[data-ask="no"]':'[data-ask="ok"]').focus()})}
const text=(title,{value='',label='',hint='',ok='OK',type='text',attrs=''}={})=>open(`<h2>${html(title)}</h2><label class="fld">${label?`<span>${html(label)}</span>`:''}<input type="${type}" value="${html(value)}" autocomplete="off" spellcheck="false" ${attrs}></label>${hint?`<p class="muted">${html(hint)}</p>`:''}`,ok,false,()=>$('ask').querySelector('input').value);
const yes=(question,{title='',ok='OK',danger=false}={})=>open(`${title?`<h2>${html(title)}</h2>`:''}<p>${html(question)}</p>`,ok,danger,()=>true).then(v=>v===true);
return{text,yes};
})();
const askText=Ask.text,askYes=Ask.yes;
