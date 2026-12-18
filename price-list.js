(() => {
  const categories = [['Return Air','Return Air Grille'],['Exhaust Air','Exhaust Air Grille'],['Fresh Air','Fresh Air Grille'],['Supply Air','Supply Air Register'],['Square Ceiling','Square Ceiling Diffuser'],['Round Ceiling','Round Ceiling Diffuser'],['Linear Slot','Linear Slot Diffuser'],['Linear Bar','Linear Bar Grille'],['Volume Damper','Volume Damper'],['OBV','Opposed Blade Volume Damper']];
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const page = document.getElementById('products');
  const data = document.createElement('section'); data.id='product-data';data.className='page document-workspace data-workspace';
  while(page.firstChild)data.append(page.firstChild);
  page.after(data);
  pageMeta.products=['คลังข้อมูล','Price List'];pageMeta['product-data']=['คลังข้อมูล','ข้อมูลสินค้า'];
  const nav=document.querySelector('[data-page="products"]');
  nav.innerHTML='<span>▱</span>Price List';
  const dataNav=document.createElement('button');dataNav.className='nav-link';dataNav.dataset.page='product-data';dataNav.innerHTML='<span>▤</span>ข้อมูลสินค้า';dataNav.onclick=()=>window.go('product-data');nav.after(dataNav);
  data.querySelector('.panel-title .ghost')?.remove();
  page.innerHTML=`<div class="price-hero"><small>BOONYOK SUPPLY CO., LTD.</small><h2>Price List</h2><p>เลือกประเภทสินค้าและระบุขนาดที่ต้องการ</p></div><article class="price-search"><aside class="price-notice" aria-label="ข้อมูลราคา">
    <strong>ราคาที่แสดงเป็นราคาตั้งต้น (Price List) ก่อนหักส่วนลด</strong>
    <p>ติดต่อฝ่ายขายเพื่อสอบถามรายละเอียด ยืนยันราคาสุทธิ หรือขอใบเสนอราคาก่อนสั่งซื้อ</p>
  </aside><form id="price-search-form"><div class="price-category-grid">${categories.map(([key,label],i)=>`<button type="button" class="price-category" data-category="${escape(key)}" aria-pressed="${i===0}"><span aria-hidden="true">▥</span>${label}</button>`).join('')}</div><details><summary>ค้นหาแบบระบุรายละเอียด</summary><div class="price-fields"><label class="field"><span>สี</span><select name="color"><option value="">ทั้งหมด</option><option value="aluminium">อลูมิเนียม</option><option value="white">ขาว</option><option value="black">ดำ</option></select></label><label class="field"><span>ตัวปรับลม (Damper)</span><select name="damper"><option value="">ทั้งหมด</option><option value="yes">มี</option><option value="no">ไม่มี</option></select></label><label class="field"><span>มุ้งกันแมลง</span><select name="screen"><option value="">ทั้งหมด</option><option value="yes">มี</option><option value="no">ไม่มี</option></select></label><label class="field"><span>หน่วยขนาด</span><select name="unit"><option value="inch">นิ้ว</option><option value="cm">cm</option><option value="mm">mm</option></select></label><label class="field"><span>ขนาดด้านที่ 1</span><input name="width" type="number" min="0" step="any" placeholder="เช่น 48"></label><label class="field"><span>ขนาดด้านที่ 2</span><input name="length" type="number" min="0" step="any" placeholder="เช่น 24"></label></div></details><div class="price-actions"><button class="primary" type="submit">⌕ ค้นหาราคา</button><button class="ghost" type="reset">ล้างตัวกรอง</button></div></form></article><section class="price-results" aria-label="ผลการค้นหาราคา"><h3>ผลการค้นหา</h3><p role="status" id="price-status">เลือกประเภทสินค้าเพื่อดูราคา</p><div id="price-results"></div></section>`;
  let context,category='all',generation=0;
  const form=page.querySelector('form'),status=page.querySelector('#price-status'),results=page.querySelector('#price-results');
  function choose(key){category=key;page.querySelectorAll('[data-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===key)));if(key==='Volume Damper')form.querySelectorAll('[name=color],[name=damper],[name=screen]').forEach(input=>{input.checked=false;});}
  choose('all');
  page.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{choose(b.dataset.category);search();});
  form.onreset=()=>{generation++;choose('all');status.textContent='เลือกประเภทสินค้าเพื่อดูราคา';results.replaceChildren();};
  form.onsubmit=e=>{e.preventDefault();search();};
  const match = (p,f,category) => {
    const normalize=value=>String(value??'').toLowerCase().replace(/[×✕]/g,'x').replace(/\s*x\s*/g,'x');
    const text=normalize([p.sku,p.name,p.size].join(' '));
    if(category==='OBV'){
      const code=String(p.sku).trim().toUpperCase();
      if(!/^OBV\d+(?:\.\d+)?[IC]\d+(?:\.\d+)?$/.test(code))return false;
      const pattern=window.ProductCatalog.obvPattern(f);
      if(!pattern.includes('%'))return code===pattern;
      const [prefix,tail]=pattern.split('%');
      return code.startsWith(prefix)&&(pattern.endsWith('%')?code.includes(tail):code.endsWith(tail));
    }
    const linearSlot=String(p.sku).trim().match(/^L([1-6])-\d+C(?:W|BK|T)?$/i);
    if(category==='Linear Slot'&&f.slot&&linearSlot?.[1]!==String(f.slot))return false;
    const squareCode=/^QD?\d/i.test(String(p.sku).trim());
    if(category==='Square Ceiling'&&!squareCode)return false;
    if(category==='Volume Damper'&&!/^VDS?\d/i.test(String(p.sku).trim()))return false;
    if(category==='Volume Damper')f={...f,color:'',damper:'',screen:''};
    if(category!=='all'&&category!=='Square Ceiling'&&!String(p.name).toLowerCase().includes(category.toLowerCase()))return false;
    const returnCode=window.ReturnAirCode.parse(p.sku);
    const freshCode=category==='Fresh Air'&&String(p.sku).trim().toUpperCase().replace(/^FZS/,'FS').match(/^(FL|FS|FZ)(D)?(INS)?\d+(?:\.\d+)?[IC]\d+(?:\.\d+)?(?:W|BK)?$/);
    if(category==='Fresh Air'&&f.freshStyle&&freshCode?.[1]!==f.freshStyle)return false;
    if(freshCode){
      if(f.damper&&(f.damper==='yes')!==Boolean(freshCode[2]))return false;
      if(f.screen&&(f.screen==='yes')!==Boolean(freshCode[3]))return false;
    }
    const equipment=window.ReturnAirCode.matchesEquipment(p,f);
    if(equipment===false)return false;
    if(f.returnStyle&&!returnCode)return false;
    const sku=String(p.sku).trim().toUpperCase();
    const color=/BK$/.test(sku)?'black':/W$/.test(sku)?'white':/T$/.test(sku)?'custom':'aluminium';
    if(/[0-9](?:I|C)?T$/.test(sku)||text.includes('สีตามแบบ'))return false;
    if(f.color&&f.color!==color)return false;
    if(squareCode){
      if(f.damper&&(f.damper==='yes')!==/^QD\d/i.test(sku))return false;
      if(f.screen&&(f.screen==='yes')!==(/ins/i.test(sku)||/w\/ins|ติดมุ้ง|มีมุ้ง/.test(text)))return false;
    }
    for(const [key,yes,no] of ((returnCode||freshCode||squareCode)?[]:[['damper',/with damper|w\/vd|มีตัวปรับลม/,/without damper|no damper|ไม่มีตัวปรับลม/],['screen',/with (?:insect )?screen|w\/ins|ติดมุ้ง|มีมุ้ง/,/without (?:insect )?screen|no screen|ไม่มีมุ้ง/]])){
      if(f[key]==='yes'&&(!yes.test(text)||no.test(text)))return false;
      if(f[key]==='no'&&!no.test(text))return false;
    }
    if(category==='Linear Bar'&&f.width&&f.length)return window.ProductCatalog.linearBarCodes(f).includes(sku);
    if(category==='Linear Slot'&&f.width){
      const raw=Number(f.width);if(!Number.isFinite(raw)||raw<=0)return false;
      const cm=Math.max(20,f.unit==='mm'?raw/10:f.unit==='cm'?raw:raw*2.5);
      const length=String(p.sku).trim().match(/^L[1-6]-(\d+)C(?:W|BK|T)?$/i);
      if(!length||Number(length[1])!==cm)return false;
    }else if(f.width||f.length){
      const dimensions=String(p.size).match(/(\d+(?:\.\d+)?)\s*(?:"|นิ้ว|cm|mm|ซม\.|มม\.)?\s*[x×]\s*(\d+(?:\.\d+)?)/i);
      if(!dimensions)return false;
      const size=String(p.size),unit=/mm|มม/i.test(size)?'mm':/cm|ซม/i.test(size)?'cm':'inch';
      const inch=(n,u)=>u==='cm'?Math.round(n/2.5):u==='mm'?Math.round(n/25):n;
      const requestedInch=value=>{const raw=Number(value);if(!Number.isFinite(raw)||raw<=0)return NaN;const n=inch(raw,f.unit);return Math.max(4,n);};
      if(f.width&&requestedInch(f.width)!==inch(Number(dimensions[1]),unit))return false;
      if(f.length&&requestedInch(f.length)!==inch(Number(dimensions[2]),unit))return false;
    }
    return true;
  };
  let resultRows=[],nextOffset=0,nextCursor=null,searchFilters,searchCategory;
  async function search(append=false){
    const run=++generation;
    if(!append){results.replaceChildren();resultRows=[];nextOffset=0;nextCursor=null;searchFilters=Object.fromEntries(new FormData(form));searchCategory=category;}
    status.textContent='กำลังค้นหาสินค้า…';
    results.querySelector('[data-price-more]')?.remove();
    try{
      if(!context)throw Error('รอเชื่อมต่อฐานข้อมูลสักครู่ แล้วค้นหาอีกครั้ง');
      let more=false;const target=resultRows.length+100;
      // Bound each interaction to <=500 candidates. Never wait for the catalog.
      for(let page=0;page<5;page++){
        const result=await context.search({category:searchCategory,filters:searchFilters,cursor:nextCursor,offset:nextOffset});
        if(run!==generation)return;
        const start=nextOffset;nextOffset=result.next;nextCursor=result.nextCursor;more=result.more;
        for(let i=0;i<result.rows.length;i++){
          const row=result.rows[i];
          if(match(row,searchFilters,searchCategory)){
            // Legacy OBV inch labels list the two sides in reverse SKU order.
            const obv=String(row.sku).match(/^OBV(\d+)I(\d+)$/i);
            resultRows.push(obv?{...row,size:obv[1]+'" x '+obv[2]+'"'}:row);
          }
          if(resultRows.length>=target){nextOffset=start+i+1;nextCursor=result.rows[i].id;more=result.more||i<result.rows.length-1;break;}
        }
        if(!more||resultRows.length>=target)break;
      }
      const hasSize=Boolean(searchFilters.width||searchFilters.length);
      const emptyMessage=hasSize?'ไม่พบสินค้า กรุณาสอบถามราคาเพิ่มเติมกับฝ่ายขาย'
        :more?'ยังไม่พบในชุดนี้ • กดค้นหาต่อเพื่อดูรายการเพิ่มเติม':'ไม่พบสินค้าตามเงื่อนไข';
      status.textContent=resultRows.length?`แสดง ${resultRows.length.toLocaleString('th-TH')} รายการ${more?' • ยังมีรายการเพิ่มเติม':''}`:emptyMessage;
      results.innerHTML=resultRows.map(p=>`<article class="price-result"><small>${escape(p.sku)}</small><h3>${escape(p.name)}</h3><p>${escape(p.size)}</p><strong>฿ ${Number(p.price).toLocaleString('th-TH',{minimumFractionDigits:0,maximumFractionDigits:2})}</strong><small>ราคาก่อน VAT และก่อนหักส่วนลด / ${escape(p.unit||'ชิ้น')}</small></article>`).join('');
      if(more){const button=document.createElement('button');button.type='button';button.className='ghost';button.dataset.priceMore='';button.textContent='ค้นหาต่อ / แสดงเพิ่ม';button.onclick=()=>search(true);results.append(button);}
    }catch(error){if(run===generation){status.textContent='ค้นหาไม่สำเร็จ: '+error.message;const button=document.createElement('button');button.type='button';button.className='ghost';button.textContent='ลองค้นหาอีกครั้ง';button.onclick=()=>search();results.append(button);}}
  }
  window.PriceList={configure:value=>{context=value;},match};
})();
