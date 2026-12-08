// Quotation fields use a versioned, readable envelope in the existing notes column.
// Older notes remain plain text. No schema change or historical data rewrite is needed.
(() => {
  const prefix = '[รายละเอียดใบเสนอราคา v1]\n';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const paymentChoices=['เงินสด','7 Days','15 Days','30 Days','45 Days'];
  const paymentOptions=(current='เงินสด')=>{
    const value=String(current??'').trim()||'เงินสด';
    const choices=paymentChoices.includes(value)?paymentChoices:[...paymentChoices,value];
    return choices.map(term=>`<option value="${escape(term)}"${term===value?' selected':''}>${escape(term)}</option>`).join('');
  };
  const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const money = n => Number(n).toLocaleString('th-TH', {minimumFractionDigits:2,maximumFractionDigits:2});
  const issueDate = (now = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const addMonths = (value, months) => { const [y,m,d]=String(value).split('-').map(Number); const date=new Date(Date.UTC(y,m-1,d)); const targetMonth=date.getUTCMonth()+months; date.setUTCDate(1); date.setUTCMonth(targetMonth); const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate(); date.setUTCDate(Math.min(d,last)); return date.toISOString().slice(0,10); };
  const paymentWithDueDate = (terms, value) => { const text=String(terms??'').trim(); const match=text.match(/(?:เครดิต\s*)?(\d+)\s*(?:วัน|days?)/i); if(!match||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value||'')) return text; const date=new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate()+Number(match[1])); return `${text} (ครบกำหนด ${date.toISOString().slice(0,10)})`; };
  const numberExample = date => `QT${String(Number(date.slice(0,4))+543).slice(-2)}-00001`;
  const encode = ({paymentTerms='',deliveryTerms='',notes='',rates=[],bankAccount,bankName,accountName}) => prefix + JSON.stringify({paymentTerms,deliveryTerms,notes,rates,...Object.fromEntries(Object.entries({bankAccount,bankName,accountName}).filter(([,v])=>typeof v==='string').map(([k,v])=>[k,v.trim()]))});
  const mountInvoicePayment = (root,initial={}) => {
    const section=document.createElement('section');section.className='document-form-section invoice-payment-section';
    section.innerHTML='<style>.invoice-payment-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.invoice-payment-grid input{width:100%;padding:12px;border:1px solid #bfdcef;border-radius:7px;font:inherit;box-sizing:border-box}@media(max-width:700px){.invoice-payment-grid{grid-template-columns:1fr}}</style><h3>ช่องทางการชำระเงิน</h3><div class="invoice-payment-grid"><label class="field"><span>ธนาคาร</span><input name="bankName" type="text" maxlength="120" autocomplete="off" placeholder="ชื่อธนาคาร"></label><label class="field"><span>เลขที่บัญชี</span><input name="bankAccount" type="text" maxlength="120" autocomplete="off" placeholder="เลขที่บัญชี"></label><label class="field"><span>ชื่อบัญชี</span><input name="accountName" type="text" maxlength="200" autocomplete="off" placeholder="ชื่อเจ้าของบัญชี"></label></div>';
    for(const name of ['bankName','bankAccount','accountName'])section.querySelector('[name='+name+']').value=initial[name]||'';
    const anchor=root.querySelector('.document-items-section')||root.querySelector('h3');
    anchor.before(section);
  };
  const decode = value => {
    const raw = String(value ?? '');
    if (raw.startsWith(prefix)) try {
      const v = JSON.parse(raw.slice(prefix.length));
      if (typeof v.paymentTerms==='string' && typeof v.deliveryTerms==='string' && typeof v.notes==='string' && Array.isArray(v.rates)) return v;
    } catch {}
    return {paymentTerms:'',deliveryTerms:'',notes:raw,rates:[]};
  };
  const specialDiscount = (base, type='amount', value=0) => {
    const number=Number(value);
    if(!['amount','percent'].includes(type)||String(value??'').trim()===''||!Number.isFinite(number)||number<0||Math.abs(number*100-Math.round(number*100))>0.000001||(type==='percent'&&number>100))throw Error('ส่วนลดพิเศษไม่ถูกต้อง');
    const amount=type==='percent'?round(base*number/100):number;
    if(amount>base)throw Error('ส่วนลดพิเศษต้องไม่เกินยอดหลังส่วนลดรายสินค้า');
    return amount;
  };
  const mountSpecialDiscount = (root, initial={}, onChange=()=>{}) => {
    const section=document.createElement('section');
    section.style.cssText='padding:16px;border:1px solid #b9dcec;border-radius:10px;background:#f2faff;margin:16px 0';
    section.innerHTML='<strong>ส่วนลดพิเศษ</strong><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px"><label class="field"><span>ประเภทส่วนลดพิเศษ</span><select name="specialDiscountType" style="width:100%;padding:10px;font:inherit"><option value="amount">จำนวนบาท</option><option value="percent">เปอร์เซ็นต์ (%)</option></select></label><label class="field"><span>มูลค่าส่วนลดพิเศษ</span><input name="specialDiscountValue" type="number" min="0" step="0.01" value="0" required style="width:100%;padding:10px;font:inherit;box-sizing:border-box"></label></div><small>หักจากยอดหลังส่วนลดรายสินค้า ก่อนคิด VAT</small>';
    const type=section.querySelector('select'),value=section.querySelector('input');
    type.value=initial.type||'amount';value.value=String(initial.value??0);
    section.addEventListener('input',onChange);section.addEventListener('change',onChange);
    root.before(section);
    return ()=>({type:type.value,value:value.value});
  };
  const validateNewProduct = value => {
    const product={...value,sku:String(value.sku??'').trim(),name:String(value.name??'').trim(),size:String(value.size??'').trim(),price:Number(value.price)};
    if(!/^[0-9a-f-]{36}$/i.test(product.id||'')||!product.sku||product.sku.length>200||!product.name||product.name.length>1000||!product.size||product.size.length>2000||String(value.price??'').trim()===''||!Number.isFinite(product.price)||product.price<0||product.price>=1e12||Math.abs(product.price*100-Math.round(product.price*100))>0.000001)throw Error('กรอกรหัส ชื่อ ขนาด และราคาสินค้าใหม่ให้ครบ');
    return product;
  };
  const readNewProduct = row => {
    const fields=row.querySelector('[data-new-product-fields]');
    if(!fields||fields.hidden)return null;
    return {
      id:fields.dataset.productId,
      sku:fields.querySelector('[data-new-sku]').value,
      name:fields.querySelector('[data-new-name]').value,
      size:row.querySelector('[data-spec]').value,
      price:row.querySelector('[data-price]').value
    };
  };
  const mountNewProduct = (row,picker,onChange) => {
    if(row.querySelector('[data-new-product-fields]'))return;
    const toggle=document.createElement('button');
    toggle.type='button';toggle.className='ghost';toggle.textContent='กรอกสินค้าใหม่';
    const fields=document.createElement('div');
    fields.dataset.newProductFields='';fields.dataset.productId=crypto.randomUUID();fields.hidden=true;
    fields.innerHTML='<label class="field"><span>รหัสสินค้าใหม่</span><input data-new-sku maxlength="200" required disabled autocomplete="off"></label><label class="field"><span>ชื่อสินค้าใหม่</span><input data-new-name maxlength="1000" required disabled></label><small>บันทึกเข้าข้อมูลสินค้าพร้อมใบเสนอราคา ใช้ขนาดและราคาจากรายการนี้</small>';
    fields.style.cssText='padding:12px;border:1px solid #b9dcec;border-radius:8px;background:#f2faff';
    fields.querySelectorAll('input').forEach(input=>input.style.cssText='width:100%;padding:10px;box-sizing:border-box;font:inherit');
    picker.after(toggle,fields);
    toggle.onclick=()=>{
      fields.hidden=!fields.hidden;
      picker.hidden=!fields.hidden;
      // A hidden catalogue lookup must not validate while entering a new product.
      picker.querySelectorAll('input,select,textarea,button').forEach(input=>input.disabled=!fields.hidden);
      fields.querySelectorAll('input').forEach(input=>input.disabled=fields.hidden);
      toggle.textContent=fields.hidden?'กรอกสินค้าใหม่':'เลือกจากข้อมูลสินค้า';
      if(!fields.hidden){
        row.originalDiscount=null;
        const sku=fields.querySelector('[data-new-sku]');
        if(!sku.value)sku.value=picker.querySelector('input')?.value||'';
      }
      onChange();
    };
  };
  const calculate = (rows, products, vatRate=7, special={type:'amount',value:0}) => {
    if (!rows.length) throw Error('กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ');
    const items = rows.map((row,index) => {
      const product = row.newProduct ? validateNewProduct(row.newProduct) : products.find(p => p.id === row.variantId);
      if (!product) throw Error(`กรุณาเลือกสินค้าในรายการที่ ${index+1}`);
      const quantity=Number(row.quantity), price=Number(row.unitPrice), rate=Number(row.discountRate);
      if ([row.quantity,row.unitPrice,row.discountRate].some(v=>String(v??'').trim()==='') || ![quantity,price,rate].every(Number.isFinite) || !Number.isSafeInteger(quantity) || quantity<=0 || price<0 || rate<0 || rate>100) throw Error(`ตรวจจำนวน ราคา และส่วนลด 0–100% ในรายการที่ ${index+1}`);
      const gross=round(quantity*price), discount=round(gross*rate/100);
      if (!Number.isFinite(gross) || gross>=1e12) throw Error('ยอดรายการสินค้าเกินขอบเขตที่รองรับ');
      return {position:index+1,product_variant_id:product.id,sku_snapshot:product.sku,product_name_snapshot:product.name,specification_snapshot:String(row.specification??product.size??''),unit_snapshot:product.unit||'ชิ้น',quantity,unit_price:price,discount_amount:discount,line_total:round(gross-discount),...(row.newProduct?{new_product:product}:{})};
    });
    const subtotal=round(items.reduce((s,i)=>s+round(i.quantity*i.unit_price),0));
    const lineDiscount=round(items.reduce((s,i)=>s+i.discount_amount,0));
    const special_discount_amount=specialDiscount(round(subtotal-lineDiscount),special.type,special.value);
    const discount_amount=round(lineDiscount+special_discount_amount);
    const taxable_amount=round(subtotal-discount_amount), vat_amount=round(taxable_amount*vatRate/100);
    return {items,subtotal,discount_amount,taxable_amount,vat_rate:vatRate,vat_amount,grand_total:round(taxable_amount+vat_amount),special_discount_type:special.type,special_discount_value:Number(special.value),special_discount_amount};
  };
  const rateFor = (item, index, details) => {
    const rate=details.rates[index];
    if (typeof rate==='number' && Number.isFinite(rate) && rate>=0 && rate<=100) return rate;
    const gross=Number(item.quantity)*Number(item.unit_price);
    return gross>0 ? Number(item.discount_amount||0)/gross*100 : 0;
  };
  const persist = async (request,draft) => {
    await window.DocumentNumber.call(request,'crm_create_sales_document',{p_document:draft.document,p_items:draft.items},draft.manualDocumentNumber);
  };
  const mount = (root, customers, products, {vatRate=7,kind='quotation',productLookup}={}) => {
    const cash=kind==='cash_bill',title=cash?'บิลเงินสด':kind==='invoice'?'ใบแจ้งหนี้':'ใบเสนอราคา';
    root.innerHTML=`<style>#modal[data-type="${kind}"]{width:min(1160px,96vw);max-width:96vw}#modal[data-type="${kind}"] .form-content{padding:30px}.qe-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.qe-paid{display:flex;align-items:center;gap:10px;align-self:end;min-height:40px;padding:9px 12px;border:1px solid #dbe1e8;border-radius:8px;background:#f8fafc;color:#26334d;font-weight:600}.qe-grid .qe-paid input{width:17px;height:17px;padding:0;accent-color:#287864}.qe-items{display:grid;gap:14px}.qe-row{border:1px solid #dbe1e8;padding:16px;border-radius:10px;background:#f8fafc}.qe-top{display:flex;justify-content:space-between;align-items:center}.qe-row .field{margin:8px 0}.qe-numbers{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.qe-row select,.qe-row textarea,.qe-grid input,.qe-grid select{width:100%;padding:10px;border:1px solid #ccd4dd;border-radius:6px;font:inherit}.qe-row textarea{resize:vertical;min-height:65px}.qe-bottom{display:flex;justify-content:space-between;gap:12px;align-items:center;position:sticky;bottom:0;background:white;padding:14px 0}.qe-total{white-space:pre-line;line-height:1.8}@media(max-width:650px){.qe-grid,.qe-numbers{grid-template-columns:1fr}.qe-bottom{position:static;flex-wrap:wrap}}</style>
      <div class="form-content"><h2>สร้าง${title}</h2><section class="document-form-section document-header-section" aria-label="ข้อมูลหัวบิล"><h3>ข้อมูลหัวบิล</h3><div class="qe-grid"><label class="field"><span>ลูกค้า</span><select name="customerId" required>${customers.map(c=>`<option value="${escape(c.id)}">${escape(c.name)}</option>`).join('')}</select></label><label class="field"><span>${cash?'วันที่ออกบิล':'ยืนราคาถึง'}</span><input name="${cash?'issueDate':'expires'}" required type="date"></label>${cash?'':'<label class="field"><span>ระยะเวลายืนราคา</span><select name="validityMonths"><option value="1" selected>1 เดือน</option><option value="2">2 เดือน</option><option value="3">3 เดือน</option></select></label>'}<label class="field"><span>เงื่อนไขชำระเงิน</span><select name="paymentTerms">${paymentOptions()}</select></label>${cash?'':'<label class="field"><span>กำหนดส่งสินค้า</span><input name="deliveryTerms" maxlength="120" placeholder="เช่น ภายใน 15 วันหลังยืนยันคำสั่งซื้อ"></label>'}</div></section><section class="document-form-section document-items-section" aria-label="รายการสินค้า"><h3>รายการสินค้า</h3><p>เพิ่มได้หลายรายการ ข้อความต่อเนื่องจนเต็มบรรทัด หรือกด Enter เพื่อขึ้นบรรทัดใหม่</p><div class="qe-items"></div><div class="qe-bottom"><button type="button" class="ghost" data-qe-add>+ เพิ่มรายการสินค้า</button><strong data-qe-count></strong></div></section><label class="field"><span>หมายเหตุ</span><textarea name="notes" rows="2"></textarea></label><p class="qe-total" aria-live="polite"></p><div class="form-actions"><button value="cancel" formnovalidate class="ghost">ยกเลิก</button><button class="primary" value="default">บันทึก${title}</button></div></div>`;
    const vatMode = cash ? null : document.createElement('select');
    if (vatMode) {
      const field = document.createElement('label');
      field.className = 'field';
      const label = document.createElement('span');
      label.textContent = 'การคิด VAT';
      vatMode.add(new Option('มี VAT (' + vatRate + '%)', 'withVat'));
      vatMode.add(new Option('ไม่มี VAT', 'withoutVat'));
      field.append(label, vatMode);
      root.querySelector('.qe-grid').append(field);
    }
    const selectedVatRate = () => vatMode?.value === 'withoutVat' ? 0 : vatRate;
    const numberingNotice=document.createElement('p');
    numberingNotice.textContent=`เลขที่อัตโนมัติรูปแบบ ${cash?`CS${String(Number(issueDate().slice(0,4))+543).slice(-2)}-00001`:numberExample(issueDate())} • รันต่อจากเลขลำดับสูงสุดของปี พ.ศ. • ระบบกำหนดเลขจริงเมื่อบันทึก`;
    root.querySelector('h2').after(numberingNotice);
    window.DocumentNumber.mount(root);
    const container=root.querySelector('.qe-items');
    const defaultRate=()=>{const value=Number(customers.find(c=>c.id===root.querySelector('[name=customerId]').value)?.defaultDiscount??0);return Number.isFinite(value)&&value>=0&&value<=100?value:0;};
    const discountNotice=document.createElement('p');discountNotice.setAttribute('role','status');container.before(discountNotice);
    window.DocumentLineTable?.mount(container);
    const read=()=>[...container.children].map(row=>({variantId:row.querySelector('[data-variant]').value,newProduct:readNewProduct(row),specification:row.querySelector('[data-spec]').value,quantity:row.querySelector('[data-qty]').value,unitPrice:row.querySelector('[data-price]').value,discountRate:row.querySelector('[data-discount]').value}));
    const update=()=>{
      [...container.children].forEach((row,i)=>row.querySelector('strong').textContent=`รายการที่ ${i+1}`);
      root.querySelector('[data-qe-count]').textContent=`${container.children.length} รายการ`;
      try {
        const totals = calculate(read(), products, selectedVatRate(), readSpecialDiscount());
        const subtotal = 'รวม '+money(totals.subtotal)+' บาท • ส่วนลดรายสินค้า '+money(totals.discount_amount-totals.special_discount_amount)+' บาท\nส่วนลดพิเศษ '+money(totals.special_discount_amount)+' บาท';
        const net = 'ยอดสุทธิ ' + money(totals.grand_total) + ' บาท';
        const vat = totals.vat_rate === 0 ? 'ไม่มี VAT' :
          'ก่อน VAT ' + money(totals.taxable_amount) + ' บาท • VAT ' + totals.vat_rate + '% ' + money(totals.vat_amount) + ' บาท';
        root.querySelector('.qe-total').textContent = subtotal + '\n' + (cash ? net : vat + ' • ' + net);
      } catch (error) {
        root.querySelector('.qe-total').textContent = error.message;
      }
    };
    const readSpecialDiscount = cash ? ()=>({type:'amount',value:0}) : mountSpecialDiscount(root.querySelector('.qe-total'),{},update);
    vatMode?.addEventListener('change', update);
    const add=()=>{
      const row=document.createElement('div');row.className='qe-row';
      row.innerHTML=`<div class="qe-top"><strong></strong><button type="button" class="ghost" data-remove>นำรายการนี้ออก</button></div><div data-sku-picker></div><input type="hidden" data-variant><label class="field"><span>รายละเอียด / ขนาดที่แสดงในเอกสาร</span><textarea data-spec rows="2"></textarea></label><div class="qe-numbers"><label class="field"><span>จำนวน</span><input data-qty type="number" min="1" step="1" value="1" required></label><label class="field"><span>ราคาต่อหน่วย (บาท)</span><input data-price type="number" min="0" step="0.01" value="0" required></label><label class="field"><span>ส่วนลด (%)</span><input data-discount type="number" min="0" max="100" step="0.01" value="0" required></label></div>`;
      window.ProductCodePicker.mount(row.querySelector('[data-sku-picker]'),products,p=>{if(productLookup&&p){const i=products.findIndex(item=>item.id===p.id);if(i<0)products.push(p);else products[i]=p;}row.querySelector('[data-variant]').value=p?.id??'';row.querySelector('[data-price]').value=p?.price??0;row.querySelector('[data-spec]').value=p?.size??'';update();},{lookup:productLookup});
      if(!cash)mountNewProduct(row,row.querySelector('[data-sku-picker]'),update);
      const discount=row.querySelector('[data-discount]');discount.value=String(defaultRate());discount.addEventListener('input',()=>{discount.dataset.manual='1';});
      row.querySelector('[data-remove]').onclick=()=>{row.remove();update();};
      row.addEventListener('input',update);container.append(row);update();
    };
    root.querySelector('[data-qe-add]').onclick=add;
    const customerSelect=root.querySelector('[name=customerId]');
    customerSelect.prepend(new Option('', '', true, true));
    customerSelect.value='';
    customerSelect.onchange=()=>{const rate=defaultRate();container.querySelectorAll('[data-discount]').forEach(input=>{if(!input.dataset.manual)input.value=String(rate);});discountNotice.textContent=`ส่วนลดประจำลูกค้า ${rate}% • เติมให้อัตโนมัติในรายการใหม่ • แก้ไขรายรายการได้ (รายการที่แก้เองจะไม่ถูกทับเมื่อเปลี่ยนลูกค้า)`;update();};
    customerSelect.onchange();if(cash)root.querySelector('[name=issueDate]').value=issueDate();else{const date=root.querySelector('[name=expires]'),months=root.querySelector('[name=validityMonths]');date.value=addMonths(issueDate(),1);months.onchange=()=>{date.value=addMonths(issueDate(),Number(months.value));};}add();
    return {read, selectedVatRate, readSpecialDiscount};
  };
  window.QuotationEditor={validateNewProduct,readNewProduct,mountNewProduct,specialDiscount,mountSpecialDiscount,encode,decode,mountInvoicePayment,calculate,rateFor,persist,mount,issueDate,numberExample,addMonths,paymentWithDueDate,paymentOptions};
})();
