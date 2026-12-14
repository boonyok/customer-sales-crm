// Approval and invoice creation are committed together by the database.
(() => {
 const pending=new Map();
 const approve=(request,org,number)=>{
  if(!org||!number)return Promise.reject(Error('ไม่พบใบเสนอราคาที่ต้องการอนุมัติ'));
  const key=JSON.stringify([org,number]);if(pending.has(key))return pending.get(key);
  const operation=(async()=>{
   const result=await request('/rest/v1/rpc/crm_approve_quotation_invoice',{method:'POST',body:JSON.stringify({p_org:org,p_number:number})});
   if(result?.organization_id!==org||result?.quotation_number!==number||result?.approved!==true||!result.invoice_id||!result.invoice_number||typeof result.created!=='boolean')throw Error('ยังยืนยันการอนุมัติและใบแจ้งหนี้ไม่ได้ กรุณาโหลดรายการใหม่ก่อนลองอีกครั้ง');
   return result;
  })().finally(()=>pending.delete(key));
  pending.set(key,operation);return operation;
 };
 window.QuotationInvoice={approve};
})();
