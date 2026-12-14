// Local print artwork only; never changes approval state or uploads signatures.
(() => {
 const roles=kind=>kind==='delivery_note'?['ผู้รับสินค้า','ผู้ส่งสินค้า','ผู้อนุมัติ']:kind==='billing_note'?['ผู้วางบิล','ผู้รับวางบิล','ผู้อนุมัติ']:kind==='cash_bill'?['ผู้รับเงิน','ผู้จัดทำ','ลูกค้า / ผู้ชำระเงิน']:['invoice','tax_invoice'].includes(kind)?['ผู้จัดทำ','ผู้อนุมัติ','ผู้รับเอกสาร']:['ผู้เสนอราคา','ผู้อนุมัติ','ลูกค้ายืนยันการสั่งซื้อ'];
 const validDate=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value&&value>='1900-01-01'&&value<='2199-12-31';};
 const validImage=value=>typeof value==='string'&&value.length<=160000&&/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(value);
 const normalize=value=>Array.from({length:3},(_,i)=>{const name=String(value?.[i]?.name??'').trim(),date=String(value?.[i]?.date??'').trim(),image=value?.[i]?.image||'';if(name.length>80||/[\r\n]/.test(name))throw Error('ชื่อผู้ลงนามต้องไม่เกิน 80 ตัวอักษรและอยู่ในบรรทัดเดียว');if(date&&!validDate(date))throw Error('กรุณาเลือกวันที่ที่ถูกต้อง');if(image&&!validImage(image))throw Error('รูปลายเซ็นไม่ถูกต้อง กรุณาอัปโหลดใหม่');return {name,date,...(image?{image}:{})};});
 const importImage=async file=>{if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('ใช้รูป PNG, JPG หรือ WebP ไม่เกิน 5 MB');const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();if(image.naturalWidth*image.naturalHeight>24000000)throw Error('รูปใหญ่เกินไป กรุณาลดขนาด');const ratio=Math.min(1,600/image.naturalWidth,220/image.naturalHeight),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);const result=canvas.toDataURL('image/png');if(!validImage(result))throw Error('รูปมีรายละเอียดมากเกินไป กรุณาครอบเฉพาะลายเซ็น');return result;}finally{URL.revokeObjectURL(url);}};
 const assets=async values=>Promise.all(normalize(values).map(async s=>{if(!s.image)return null;const image=new Image();image.src=s.image;await image.decode();return {image,href:s.image,width:image.naturalWidth,height:image.naturalHeight};}));
 const dateLabel=value=>value&&validDate(value)?new Date(value+'T00:00:00').toLocaleDateString('th-TH'):'........ / ........ / ........';
 const key=(org,doc)=>'crm-print-signers-v1:'+org+':'+(doc.kind||'delivery_note')+':'+doc.id;
 const approverKey=org=>'crm-default-approver-v1:'+org;
 const defaultApprover=org=>{try{const value=normalize([JSON.parse(localStorage.getItem(approverKey(org))||'null')])[0];return value.name&&value.image?value:null;}catch{return null;}};
 const companyRoles=new Set(['ผู้เสนอราคา','ผู้อนุมัติ','ผู้จัดทำ','ผู้ส่งสินค้า','ผู้วางบิล','ผู้รับเงิน']);
 const automaticProfile=(org,doc,values)=>{
  const saved=defaultApprover(org);if(saved)return saved;
  const candidates=new Map(),collect=value=>{if(value?.name&&value.image)candidates.set(JSON.stringify([value.name,value.image]),{name:value.name,image:value.image});};
  collect(values[roles(doc.kind).indexOf('ผู้อนุมัติ')]);
  // Reuse a single previously selected approver for this organization, never a customer signature.
  if(!candidates.size)try{
   const prefix='crm-print-signers-v1:'+org+':';
   for(let i=0;i<localStorage.length;i++){
    const storedKey=localStorage.key(i);if(!storedKey?.startsWith(prefix))continue;
    const kind=storedKey.slice(prefix.length).split(':')[0];if(!['quotation','invoice','tax_invoice','billing_note','delivery_note'].includes(kind))continue;
    try{collect(normalize(JSON.parse(localStorage.getItem(storedKey)))[roles(kind).indexOf('ผู้อนุมัติ')]);}catch{}
    if(candidates.size>1)return null;
   }
  }catch{}
  if(candidates.size!==1)return null;
  const profile=[...candidates.values()][0];try{localStorage.setItem(approverKey(org),JSON.stringify(profile));}catch{}
  return profile;
 };
 const applyDefault=(org,doc,values)=>{
  const profile=automaticProfile(org,doc,values);if(!profile)return values;
  roles(doc.kind).forEach((role,index)=>{
   if(!companyRoles.has(role))return;
   const value=values[index];
   if(role!=='ผู้อนุมัติ'&&((value.name&&value.name!==profile.name)||(value.image&&value.image!==profile.image)))return;
   values[index]={...value,name:profile.name,image:profile.image,date:value.date||(validDate(doc.issue_date)?doc.issue_date:'')};
  });
  return values;
 };
 const load=(org,doc)=>{if(doc._signatures)return applyDefault(org,doc,normalize(doc._signatures));try{return applyDefault(org,doc,normalize(doc.id?JSON.parse(localStorage.getItem(key(org,doc))||'null'):null));}catch{return applyDefault(org,doc,normalize(null));}};
 const mount=(toolbar,{org,doc,onApply})=>{
  const button=document.createElement('button');button.type='button';button.textContent='ผู้ลงนาม / วันที่';toolbar.append(button);
  button.onclick=()=>{
   if(document.querySelector('#signer-dialog'))return;
   const dialog=document.createElement('dialog');dialog.id='signer-dialog';dialog.setAttribute('aria-labelledby','signer-title');dialog.style.cssText='width:min(720px,94vw);max-height:90vh;overflow:auto;border:0;border-radius:16px;padding:24px';
   dialog.innerHTML='<style>#signer-dialog *{box-sizing:border-box}#signer-dialog .signer-row{border:1px solid #d4e3df;border-radius:10px;padding:14px;margin:12px 0;display:grid;grid-template-columns:1fr 190px;gap:10px}#signer-dialog legend{font-weight:bold;color:#245b57}#signer-dialog label{display:grid;gap:6px}#signer-dialog input{padding:10px;border:1px solid #bbcfc9;border-radius:7px;width:100%;font:inherit}#signer-dialog button{padding:10px 14px;border:1px solid #cbdad5;border-radius:8px;cursor:pointer}#signer-dialog .signer-head,#signer-dialog .signer-actions{display:flex;justify-content:space-between;gap:10px;align-items:center}#signer-dialog .signer-actions{position:sticky;bottom:0;background:white;padding-top:12px}#signer-dialog h2{margin:0}#signer-dialog .signer-help{color:#56716b;font-size:13px;line-height:1.6}@media(max-width:550px){#signer-dialog .signer-row{grid-template-columns:1fr}}@media print{#signer-dialog{display:none!important}}</style><form><div class="signer-head"><h2 id="signer-title">ผู้ลงนามและวันที่</h2><button type="button" data-close aria-label="ปิดตัวเลือกผู้ลงนาม">×</button></div><p class="signer-help">เลือกชื่อที่เคยเพิ่ม หรือพิมพ์ชื่อใหม่ • เว้นว่างได้<br>จำชื่อและค่าที่เลือกสำหรับเอกสารนี้ในเบราว์เซอร์นี้เท่านั้น ไม่เปลี่ยนสถานะอนุมัติหรือข้อมูลเอกสารในระบบ</p><div data-rows></div><datalist id="signer-names"></datalist><p role="alert" data-error style="color:#b42332"></p><div class="signer-actions"><button type="button" data-clear>ล้างทั้ง 3 ช่อง</button><button type="submit" style="background:#245b57;color:white">ใช้กับเอกสาร / PDF</button></div></form>';
   dialog.querySelector('style').textContent+='#signer-dialog [hidden]{display:none!important}';
   let names=[];try{const saved=JSON.parse(localStorage.getItem('crm-signer-names:'+org)||'[]');if(Array.isArray(saved))names=saved.filter(s=>typeof s==='string'&&s.length<=80).slice(0,100);}catch{}
   for(const name of names){const option=document.createElement('option');option.value=name;dialog.querySelector('datalist').append(option);}
   const values=load(org,doc);
   roles(doc.kind).forEach((role,i)=>{const row=document.createElement('fieldset');row.className='signer-row';const legend=document.createElement('legend');legend.textContent=role;row.append(legend);for(const [field,label] of [['name','ชื่อผู้ลงนาม'],['date','วันที่']]){const wrapper=document.createElement('label');wrapper.textContent=label+' — '+role;const input=document.createElement('input');input.name=field+i;input.value=values[i][field];input.type=field==='date'?'date':'text';if(field==='date'){input.min='1900-01-01';input.max='2199-12-31';}else{input.maxLength=80;input.setAttribute('list','signer-names');input.placeholder='เลือกหรือพิมพ์ชื่อ';}wrapper.append(input);row.append(wrapper);}dialog.querySelector('[data-rows]').append(row);});
   const galleryKey='crm-signature-images:'+org;let gallery=[];try{gallery=JSON.parse(localStorage.getItem(galleryKey)||'[]').filter(s=>validImage(s.image)&&typeof s.label==='string').slice(0,10);}catch{}
   const picked=values.map(s=>s.image||''),refreshers=[],defaultRefreshers=[];let pending=0;
   dialog.querySelector('.signer-help').append(document.createTextNode(' • รูปลายเซ็นเก็บเฉพาะเบราว์เซอร์นี้ ใช้เฉพาะลายเซ็นที่คุณได้รับอนุญาต'));
   dialog.querySelectorAll('.signer-row').forEach((row,i)=>{
    const section=document.createElement('div');section.style.cssText='grid-column:1/-1;display:grid;gap:8px';
    const label=document.createElement('label');label.textContent='เลือกรูปลายเซ็น — '+roles(doc.kind)[i];const select=document.createElement('select');select.style.cssText='padding:10px;border:1px solid #bbcfc9;border-radius:7px;font:inherit';label.append(select);
    const preview=document.createElement('img');preview.alt='ตัวอย่างลายเซ็น';preview.style.cssText='width:220px;height:70px;object-fit:contain;border:1px dashed #bbcfc9';
    const uploadLabel=document.createElement('label');uploadLabel.textContent='อัปโหลดรูปลายเซ็น (PNG / JPG / WebP)';const upload=document.createElement('input');upload.type='file';upload.accept='image/png,image/jpeg,image/webp';uploadLabel.append(upload);
    const refresh=()=>{select.replaceChildren();const add=(text,value)=>{const option=document.createElement('option');option.textContent=text;option.value=value;select.append(option);};add('ไม่ใส่ลายเซ็น','');gallery.forEach((s,n)=>add(s.label,String(n)));if(picked[i]&&!gallery.some(s=>s.image===picked[i]))add('ลายเซ็นที่เลือกในเอกสาร','current');select.value=picked[i]?(gallery.findIndex(s=>s.image===picked[i])<0?'current':String(gallery.findIndex(s=>s.image===picked[i]))):'';preview.hidden=!picked[i];if(picked[i])preview.src=picked[i];else preview.removeAttribute('src');};
    refreshers.push(refresh);select.onchange=()=>{picked[i]=select.value===''?'':select.value==='current'?picked[i]:gallery[Number(select.value)].image;refresh();};
    upload.onchange=async()=>{const error=dialog.querySelector('[data-error]');pending++;try{error.textContent='กำลังเตรียมรูปลายเซ็น…';const image=await importImage(upload.files[0]);picked[i]=image;if(!gallery.some(s=>s.image===image)){gallery.unshift({label:upload.files[0].name.slice(0,80),image});gallery=gallery.slice(0,10);}refreshers.forEach(f=>f());error.textContent='';}catch(e){error.textContent=e.message;}finally{pending--;upload.value='';}};
    section.append(label,preview,uploadLabel);row.append(section);refresh();
    if(roles(doc.kind)[i]==='ผู้อนุมัติ'){
     let editing=false;
     const nameInput=row.querySelector('[name=name'+i+']');
     const notice=document.createElement('p');notice.className='signer-help';notice.textContent='ใช้ชื่อและลายเซ็นนี้อัตโนมัติในช่องของบริษัททุกเอกสารในเบราว์เซอร์นี้';
     const useDefault=document.createElement('button');useDefault.type='button';useDefault.textContent='ใช้ลายเซ็นนี้อัตโนมัติทุกเอกสาร';
     const changeDefault=document.createElement('button');changeDefault.type='button';changeDefault.textContent='เปลี่ยนลายเซ็นอัตโนมัติ';
     const applyProfile=()=>{
      const profile=defaultApprover(org),locked=!!profile&&!editing;
      nameInput.readOnly=locked;label.hidden=locked;uploadLabel.hidden=locked;notice.hidden=!locked;useDefault.hidden=locked;changeDefault.hidden=!locked;
      if(locked){nameInput.value=profile.name;nameInput.removeAttribute('list');picked[i]=profile.image;}else nameInput.setAttribute('list','signer-names');
      refresh();
     };
     useDefault.onclick=()=>{const error=dialog.querySelector('[data-error]');try{
      if(pending)throw Error('กรุณารอรูปโหลดเสร็จ');
      const profile=normalize([{name:nameInput.value,image:picked[i]}])[0];
      if(!profile.name||!profile.image)throw Error('กรอกชื่อและเลือกลายเซ็นผู้อนุมัติก่อนตั้งค่าอัตโนมัติ');
      localStorage.setItem(approverKey(org),JSON.stringify({name:profile.name,image:profile.image}));
      editing=false;applyProfile();error.textContent='บันทึกลายเซ็นอัตโนมัติทุกเอกสารแล้ว';
     }catch(e){error.textContent=e.name==='QuotaExceededError'?'พื้นที่เบราว์เซอร์เต็ม ยังบันทึกผู้อนุมัติอัตโนมัติไม่ได้':e.message;}};
     changeDefault.onclick=()=>{editing=true;applyProfile();nameInput.focus();};
     section.append(notice,useDefault,changeDefault);defaultRefreshers.push(applyProfile);applyProfile();
    }
   });
   const close=()=>dialog.remove();dialog.querySelector('[data-close]').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.querySelector('[data-clear]').textContent='ล้างช่องที่กรอกเอง';dialog.querySelector('[data-clear]').onclick=()=>{dialog.querySelectorAll('input').forEach(input=>input.value='');picked.fill('');defaultRefreshers.forEach(f=>f());refreshers.forEach(f=>f());};
   dialog.querySelector('form').onsubmit=async event=>{event.preventDefault();const submit=dialog.querySelector('[type=submit]');if(submit.disabled)return;const error=dialog.querySelector('[data-error]');try{if(pending)throw Error('กรุณารอรูปโหลดเสร็จ');const data=new FormData(event.currentTarget),selection=normalize(Array.from({length:3},(_,i)=>({name:data.get('name'+i),date:data.get('date'+i),image:picked[i]})));submit.disabled=true;error.textContent='กำลังปรับเอกสารและ PDF…';await onApply(selection);localStorage.setItem(galleryKey,JSON.stringify(gallery));localStorage.setItem('crm-signer-names:'+org,JSON.stringify([...new Set([...selection.map(s=>s.name).filter(Boolean),...names])].slice(0,100)));if(doc.id)localStorage.setItem(key(org,doc),JSON.stringify(selection));close();}catch(e){submit.disabled=false;error.textContent=e.name==='QuotaExceededError'?'พื้นที่เบราว์เซอร์เต็ม แสดงรูปได้แต่ยังบันทึกไม่สำเร็จ':e.message;}};
   document.body.append(dialog);dialog.showModal();dialog.querySelector('input').focus();
  };
 };
 window.DocumentSignatures={roles,validDate,validImage,normalize,dateLabel,load,mount,assets};
})();
