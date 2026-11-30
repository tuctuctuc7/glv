/* Presentation only: source nodes retain their IDs and render lifecycle.
 * Severity is assigned by producers. Unknown source warnings fail visible.
 * One first-heading disclosure per tab; never changes facts or selection. */
(() => {
 'use strict';
 const owners=new Map();
 const globals='#updated-at,#error,#v1-naming-warnings,#v2-naming-warnings,#v2-date-note';
 const local='.global-creator-warning,#wl-naming-warning,#promo-format-status,#promo-concept-status,#promo-format-range,#promo-concept-range,#wl-warning,#wl-status,.wl-method';
 function severity(node){
  if(node.id==='error')return window.MadNoticePolicy.freshness(node.textContent,typeof lastGoodSources==='undefined'?[]:lastGoodSources||[]);
  return node.dataset.noticeSeverity||(['updated-at','v2-date-note','promo-format-range','promo-concept-range','wl-warning'].includes(node.id)||node.matches('.wl-method')?'info':'critical');
 }
 function visibleSource(node){return !node.hidden&&node.style.display!=='none'&&Boolean(node.textContent.trim());}
 function sync(){
  const globalNodes=[...document.querySelectorAll(globals)];
  for(const node of [...globalNodes,...document.querySelectorAll(local)]){
   const value=severity(node);
   if(node.dataset.madNotice!==value)node.dataset.madNotice=value;
   if(value==='critical'&&node.getAttribute('role')!=='alert')node.setAttribute('role','alert');
   if(value==='info'&&node.getAttribute('role')==='alert')node.setAttribute('role','status');
  }
  for(const panel of document.querySelectorAll('.panel')){
   const title=panel.querySelector('.section-title,.triage-preset,#wl-overview h3');
   const previous=owners.get(panel);
   if(previous&&previous.title!==title){previous.item.dispose();owners.delete(panel);}
   if(!title)continue;
   title.id ||= panel.id+'-notice-heading';
   let owner=owners.get(panel);
   if(!owner){
    const item=window.MadSectionInfo.attach(title);
    const content=document.createElement('div');content.className='mad-tab-notices';item.panel.append(content);
    owner={title,item,content,signature:null};owners.set(panel,owner);
    item.button.dataset.madTabInfo=panel.id;
   }
   // Global campaign notices do not describe the independent WL report.
   const nodes=[...(panel.id==='panel-wl'?[]:globalNodes),...panel.querySelectorAll(local)].filter(n=>visibleSource(n)&&severity(n)==='info').sort((a,b)=>Number(a.matches('.wl-method'))-Number(b.matches('.wl-method')));
   const signature=nodes.map(n=>n.innerHTML).join('\n');
   if(signature===owner.signature)continue;
   owner.signature=signature;
   const fragments=nodes.map(node=>{
    const copy=document.createElement('div');copy.className='mad-notice-detail';
    // Source markup is already escaped by its producer. Strip identity and
    // presentation attributes, preserving disclosure semantics and source text.
    copy.innerHTML=node.outerHTML;
    for(const e of copy.querySelectorAll('*'))for(const attr of ['id','class','style','role','hidden','data-mad-notice','data-notice-severity'])e.removeAttribute(attr);
    return copy;
   });
   owner.content.replaceChildren(...fragments);
  }
 }
 let pending=false;
 const schedule=()=>{if(!pending){pending=true;queueMicrotask(()=>{pending=false;sync();});}};
 new MutationObserver(records=>{
  if(records.some(r=>!r.target.closest?.('.section-info-panel')&&!(r.type==='attributes'&&['data-mad-notice','role'].includes(r.attributeName))))schedule();
 }).observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','style','data-notice-severity']});
 document.querySelectorAll('.tab-btn').forEach(b=>b.addEventListener('click',()=>window.MadSectionInfo.close()));
 sync();
})();
