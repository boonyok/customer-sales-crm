// Use the saved row's existing handlers; never infer commands from another selection.
(() => {
 const contexts=new Set(),ids=new WeakMap();let serial=0,queued=false;
 const pages={quotation:['quotations'],tax_invoice:['tax-invoice-control','tax-invoices'],delivery_note:['delivery-notes'],billing_note:['invoices','billing'],cash_bill:['cash-bills'],invoice:['sales-invoices']};
 const edits='[data-edit-quotation],[data-edit-tax-invoice],[data-edit-cash-bill],[data-edit-note],[data-edit-billing],[data-edit-sales-invoice]';
 const style=document.createElement('style');style.textContent=`
 .document-actions-in-editor .document-selection-bar,.document-actions-in-editor .document-selection-check{display:none!important}
 .document-actions-in-editor .document-selection-cell{padding-left:16px!important}
 .document-close-bar:has(.document-dialog-actions){gap:12px;align-items:flex-start;flex-wrap:wrap}
 .document-dialog-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-left:auto;min-width:0}
 .document-dialog-actions strong{font-size:13px;color:#52768b;margin-right:4px}
 .document-dialog-actions button{font:inherit;font-size:13px;padding:8px 12px;border:1px solid #bfdcef;border-radius:7px;background:#fff;color:#08658b;cursor:pointer}
 .document-dialog-actions button:disabled{opacity:.45;cursor:not-allowed}
 .document-dialog-actions [data-danger]{color:#b42332;border-color:#edcdd3}
 .document-dialog-action-notice{flex-basis:100%;margin:0;color:#a34c1e;font-size:13px}
 .print-tools .document-dialog-actions,.dn-actions .document-dialog-actions{margin:0 0 0 auto}
 @media print{.document-dialog-actions,.document-dialog-action-notice{display:none!important}}
 `;document.head.append(style);document.documentElement.classList.add('document-actions-in-editor');
 const available=b=>!b.hidden&&!b.closest('[hidden]')&&getComputedStyle(b).display!=='none';
 const close=c=>{if(c.close)c.close();else{c.host.close?.('cancel');if(c.host.id!=='modal')c.host.remove();}};
 const invoke=async(c,original,mode)=>{
  if(!original.isConnected||original.disabled||!available(original))return;
  if(c.dirty){c.notice.textContent='มีการแก้ไขที่ยังไม่บันทึก กรุณาบันทึกเอกสารก่อนใช้คำสั่งด้านบน';return;}
  if(c.host.querySelector('button[type=submit]:disabled'))return;
  close(c);
  if(mode){try{await window.TaxDocumentOutput(c.number,mode);}catch(e){alert(e.message);}}
  else if(original.isConnected&&!original.disabled&&available(original))original.click();
 };
 const render=c=>{
  if(!c.host.isConnected){contexts.delete(c);return;}
  const rows=(pages[c.kind]||[]).flatMap(id=>[...(document.getElementById(id)?.querySelectorAll('tbody tr')||[])]).filter(r=>r.cells[0]?.textContent.trim()===c.number);
  const row=rows.find(r=>r.closest('.active-page'))||rows[0],seen=new Set(),commands=[];
  for(const original of row?.querySelectorAll('button')||[]){
   if(original.matches(edits+', [data-document-preview]')||!available(original))continue;
   const label=original.textContent.trim();if(!label||seen.has(label))continue;seen.add(label);
   const output=original.hasAttribute('data-print-document');
   if(c.preview&&(output||original.hasAttribute('data-view')))continue;
   if(output&&window.TaxDocumentOutput){commands.push({original,label:'พิมพ์',mode:'a4'},{original,label:'PDF',mode:'pdf'});if(c.kind==='tax_invoice')commands.push({original,label:'พิมพ์กระดาษต่อเนื่อง',mode:'continuous'});}
   else commands.push({original,label});
  }
  const signature=commands.map(v=>{if(!ids.has(v.original))ids.set(v.original,++serial);return [ids.get(v.original),v.label,v.mode,v.original.disabled].join(':');}).join('|');
  if(c.signature===signature)return;c.signature=signature;c.group.replaceChildren();
  const title=document.createElement('strong');title.textContent=c.number;c.group.append(title);
  for(const v of commands){const button=document.createElement('button');button.type='button';button.textContent=v.label;button.disabled=v.original.disabled;if(/ลบ/.test(v.label))button.dataset.danger='';button.onclick=()=>invoke(c,v.original,v.mode);c.group.append(button);}
 };
 const mount=(host,{kind,number,toolbar,close:closeHandler}={})=>{
  if(!host||!number||host.dataset.documentActionsMounted)return;host.dataset.documentActionsMounted='true';
  let bar=toolbar||host.querySelector('.document-close-bar');
  if(!bar){bar=document.createElement('div');bar.className='document-close-bar';const button=document.createElement('button');button.type='button';button.className='document-close-button';button.textContent='×';button.setAttribute('aria-label','ปิดหน้าต่าง');button.title='ปิดหน้าต่าง';button.onclick=()=>{host.close?.('cancel');if(host.id!=='modal')host.remove();};bar.append(button);host.prepend(bar);}
  const group=document.createElement('div');group.className='document-dialog-actions';group.setAttribute('role','group');group.setAttribute('aria-label','คำสั่งเอกสาร '+number);
  const notice=document.createElement('p');notice.className='document-dialog-action-notice';notice.setAttribute('role','status');bar.prepend(group);bar.append(notice);
  const c={host,kind,number,group,notice,close:closeHandler,preview:!!toolbar,dirty:false,signature:null};contexts.add(c);
  const dirty=e=>{if(!e.target.closest('.document-line-converter,.document-close-bar'))c.dirty=true;};host.addEventListener('input',dirty);host.addEventListener('change',dirty);render(c);
  host.addEventListener('click',e=>{const b=e.target.closest('button');if(b&&!b.closest('.document-line-converter,.document-close-bar,.print-tools,.dn-actions')&&(b.matches('[data-add],[data-qe-add],[data-remove],[data-change]')||/เพิ่มรายการ|นำรายการ|เปลี่ยนสินค้า|กรอกสินค้าใหม่|เลือกสินค้าจาก/.test(b.textContent)))c.dirty=true;});
 };
 new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;contexts.forEach(render);});}).observe(document.querySelector('main')||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','hidden','style']});
 window.DocumentActionToolbar={mount};
})();
