// Sales invoices are independent from billing notes and tax invoices.
(() => {
 const style=document.createElement('style');style.textContent='#sales-invoice-create-dialog,#sales-invoice-edit-dialog{font:inherit;color:#163b57}#sales-invoice-create-dialog .field,#sales-invoice-edit-dialog .field{display:grid;gap:7px;min-width:0;margin:12px 0}#sales-invoice-create-dialog textarea[name=notes]{width:100%;min-height:75px;padding:12px;border:1px solid #bfdcef;border-radius:7px;font:inherit;resize:vertical}#sales-invoice-edit-dialog [data-add]{margin:10px 0}#sales-invoice-create-dialog .form-actions,#sales-invoice-edit-dialog .form-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}';document.head.append(style);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=n=>Number(n||0).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});
 const date=v=>v?new Date(v+'T00:00:00').toLocaleDateString('th-TH'):'–';
 const page=document.createElement('section');page.id='sales-invoices';page.className='page';
 pageMeta['sales-invoices']=['งานขาย','ใบแจ้งหนี้'];
 page.innerHTML='<article class="panel table-panel"><div class="panel-title"><div><h3>ใบแจ้งหนี้</h3><p>เอกสารแจ้งยอดและกำหนดชำระเงิน</p></div><div style="display:flex;gap:8px"><button type="button" class="ghost" data-reload>รีเฟรช</button><button type="button" class="primary" data-create>+ สร้างใบแจ้งหนี้</button></div></div><p role="status" data-status>เข้าสู่ระบบเพื่อดูใบแจ้งหนี้</p><div class="table-scroll"><table><thead><tr><th>เลขที่เอกสาร</th><th>วันที่</th><th>ลูกค้า</th><th>กำหนดชำระ</th><th>ยอดสุทธิ</th><th>สถานะ</th><th>การจัดการ</th></tr></thead><tbody></tbody></table></div><button type="button" class="ghost" data-more hidden>โหลดเพิ่ม</button></article>';
 document.querySelector('#settings').before(page);
 const nav=document.createElement('button');nav.type='button';nav.className='nav-link';nav.dataset.page='sales-invoices';nav.innerHTML='<span aria-hidden="true">▤</span> ใบแจ้งหนี้';nav.onclick=()=>window.go('sales-invoices');
 document.querySelector('[data-page="quotations"]').after(nav);
 let ctx,epoch=0,offset=0,loading=false;
 const status=message=>page.querySelector('[data-status]').textContent=message;
 const load=async(more=false)=>{
  if(!ctx||!window.CRMAccess.can('invoice','view')){page.querySelector('tbody').replaceChildren();status('ไม่มีสิทธิ์ดูใบแจ้งหนี้');return;}
  if(loading&&more)return;const active=ctx,token=++epoch;loading=true;
  if(!more){offset=0;page.querySelector('tbody').replaceChildren();}
  status('กำลังโหลดใบแจ้งหนี้…');page.querySelector('[data-more]').disabled=true;
  try{
   const rows=await active.request(`/rest/v1/documents?organization_id=eq.${encodeURIComponent(active.org)}&kind=eq.invoice&deleted_at=is.null&select=id,document_number,issue_date,due_date,customer_name_snapshot,grand_total,status&order=issue_date.desc,created_at.desc,id.desc&limit=100&offset=${offset}`);
   if(ctx!==active||token!==epoch)return;
   for(const d of rows){const row=document.createElement('tr');row.innerHTML=`<td>${esc(d.document_number)}</td><td>${date(d.issue_date)}</td><td>${esc(d.customer_name_snapshot)}</td><td>${date(d.due_date)}</td><td>${money(d.grand_total)}</td><td>${d.status==='cancelled'?'ยกเลิก':d.status==='draft'?'ร่าง':'ออกเอกสารแล้ว'}</td><td><button type="button" class="ghost" data-print-document="${esc(d.document_number)}">พิมพ์ / PDF</button></td>`;row.querySelector('[data-print-document]').onclick=async()=>{try{await window.SalesDocumentPreview(d.document_number);}catch(e){status(e.message);}};page.querySelector('tbody').append(row);}
   offset+=rows.length;page.querySelector('[data-more]').hidden=rows.length<100;status(offset?`แสดง ${offset} ใบแจ้งหนี้`:'ยังไม่มีใบแจ้งหนี้');
  }catch(e){if(ctx===active&&token===epoch)status('โหลดใบแจ้งหนี้ไม่สำเร็จ: '+e.message);}
  finally{if(token===epoch){loading=false;page.querySelector('[data-more]').disabled=false;}}
 };
 const open=async()=>{
  if(!ctx||!window.CRMAccess.can('invoice','create')||document.getElementById('sales-invoice-create-dialog'))return;
  const active=ctx,dialog=document.createElement('dialog');dialog.id='sales-invoice-create-dialog';dialog.style.cssText='width:min(1160px,96vw);max-width:96vw;max-height:92vh;padding:26px;border:0;border-radius:14px;overflow:auto';
  dialog.innerHTML='<form><h2>สร้างใบแจ้งหนี้</h2><p role="status">กำลังโหลดลูกค้า…</p></form>';document.body.append(dialog);dialog.showModal();
  let busy=false,pending;dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>dialog.remove());
  try{
   const catalog=await active.catalog();if(!dialog.isConnected)return;if(ctx!==active)throw Error('องค์กรเปลี่ยนแล้ว กรุณาเปิดเอกสารใหม่');
   const form=dialog.querySelector('form'),editor=window.QuotationEditor.mount(form,catalog.customers,catalog.products,{kind:'invoice',vatRate:active.vatRate,productLookup:catalog.lookupProducts});
   form.querySelector('[name=notes]').maxLength=4000;
   const accountLabel=document.createElement('label');accountLabel.className='field';accountLabel.innerHTML='<span>เลขบัญชีรับชำระเงิน</span><input name="bankAccount" type="text" maxlength="120" autocomplete="off" placeholder="กรอกเลขบัญชีรับชำระเงิน"><small>เว้นว่างได้ • แสดงในใบแจ้งหนี้และ PDF</small>';form.querySelector('.qe-grid').append(accountLabel);
   form.querySelector('[name=validityMonths]').closest('label').remove();
   const due=form.querySelector('[name=expires]');due.name='dueDate';due.closest('label').querySelector('span').textContent='กำหนดชำระเงิน';
   const issueLabel=document.createElement('label');issueLabel.className='field';issueLabel.innerHTML='<span>วันที่เอกสาร</span><input name="issueDate" type="date" required min="2000-01-01" max="2199-12-31">';issueLabel.querySelector('input').value=window.QuotationEditor.issueDate();due.closest('label').before(issueLabel);
   const issue=issueLabel.querySelector('input');due.min=issue.value;due.max='2199-12-31';
   const syncDue=()=>{const terms=form.querySelector('[name=paymentTerms]').value,days=Number(terms.match(/\d+/)?.[0]||0),d=new Date(issue.value+'T00:00:00Z');if(Number.isFinite(d.getTime())){d.setUTCDate(d.getUTCDate()+days);due.value=d.toISOString().slice(0,10);due.min=issue.value;}};
   issue.addEventListener('change',syncDue);form.querySelector('[name=paymentTerms]').addEventListener('change',syncDue);syncDue();
   form.querySelector('h2').nextElementSibling.textContent='เลขที่อัตโนมัติ INV'+String(Number(issue.value.slice(0,4))+543).slice(-2)+'-00001 • ระบบกำหนดเลขจริงเมื่อบันทึก';
   const error=document.createElement('p');error.setAttribute('role','alert');error.style.color='#b42332';form.querySelector('.form-actions').before(error);
   form.querySelector('[value=cancel]').type='button';form.querySelector('[value=cancel]').onclick=()=>{if(!busy)dialog.close();};
   form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;error.textContent='';
    try{
     if(ctx!==active)throw Error('องค์กรเปลี่ยนแล้ว กรุณาเปิดเอกสารใหม่');
     const data=Object.fromEntries(new FormData(form)),customer=catalog.customers.find(c=>c.id===data.customerId);if(!customer)throw Error('กรุณาเลือกลูกค้า');
     if(!data.issueDate||!data.dueDate||data.dueDate<data.issueDate)throw Error('กำหนดชำระต้องไม่ก่อนวันที่เอกสาร');
     const rows=editor.read();if(rows.length>200)throw Error('ระบุสินค้าไม่เกิน 200 รายการ');
     const {items,...totals}=window.QuotationEditor.calculate(rows,catalog.products,editor.selectedVatRate(),editor.readSpecialDiscount());
     const notes=window.QuotationEditor.encode({paymentTerms:data.paymentTerms,deliveryTerms:data.deliveryTerms,notes:data.notes,bankAccount:data.bankAccount,rates:rows.map(r=>Number(r.discountRate))});
     const key=JSON.stringify([active.org,data,items,totals]);if(pending&&pending.key!==key)throw Error('การบันทึกก่อนหน้ายังยืนยันไม่ได้ กรุณาบันทึกข้อมูลเดิมอีกครั้งเพื่อตรวจผล');
     if(!pending){const id=crypto.randomUUID();pending={key,id,manualDocumentNumber:window.DocumentNumber.read(form),document:{id,organization_id:active.org,kind:'invoice',document_number:'',status:'draft',customer_id:customer.id,customer_name_snapshot:customer.name,customer_tax_id_snapshot:customer.taxId==='-'?null:customer.taxId,customer_address_snapshot:customer.address||null,issue_date:data.issueDate,due_date:data.dueDate,notes,...totals},items};}
     busy=true;const fields=[...form.querySelectorAll('button,input,select,textarea')];fields.forEach(f=>f.disabled=true);
     try{await window.QuotationEditor.persist(active.request,pending);}catch(e){fields.forEach(f=>f.disabled=false);if(e.code==='22023')pending=null;throw e;}
     dialog.close();await load();
    }catch(e){error.textContent=e.message;}finally{busy=false;}
   };
  }catch(e){dialog.querySelector('[role=status]').textContent=e.message;}
 };
 page.querySelector('[data-create]').onclick=open;page.querySelector('[data-reload]').onclick=()=>load();page.querySelector('[data-more]').onclick=()=>load(true);
 window.SalesInvoices={load,open,configure(options){ctx={...options};++epoch;loading=false;window.SalesInvoiceEdit.configure(ctx.request,ctx.org,ctx.catalog,()=>load());}};
})();
