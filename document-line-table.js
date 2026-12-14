// Keep the existing editor controls and payload readers; arrange their rows as one table.
(() => {
  const mounted = new WeakSet();
  const money = value => Number(value).toLocaleString('th-TH', {minimumFractionDigits:2, maximumFractionDigits:2});
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const mountConverter = root => {
    const converter = document.createElement('div');
    converter.className = 'document-line-converter';
    converter.setAttribute('role', 'group');
    converter.setAttribute('aria-label', 'แปลงขนาดเป็นนิ้ว');
    converter.innerHTML = '<span class="unit-caption">แปลงเป็นนิ้ว</span><input type="text" inputmode="decimal" data-convert-first aria-label="ขนาดด้านที่ 1 เพื่อแปลงเป็นนิ้ว" placeholder="ด้าน 1" autocomplete="off"><span aria-hidden="true">×</span><input type="text" inputmode="decimal" data-convert-second aria-label="ขนาดด้านที่ 2 เพื่อแปลงเป็นนิ้ว (ไม่บังคับ)" placeholder="ด้าน 2" autocomplete="off"><div class="unit-choices" aria-label="หน่วยต้นทาง"><button type="button" data-convert-unit="cm" aria-pressed="true">cm</button><button type="button" data-convert-unit="mm" aria-pressed="false">mm</button></div><output aria-live="polite">— นิ้ว</output><button type="button" data-convert-clear aria-label="ล้างค่าตัวแปลงหน่วย" title="ล้างค่า">ล้าง</button>';
    const apply=document.createElement('button');apply.type='button';apply.dataset.convertApply='';apply.textContent='ใช้ขนาดนี้';apply.title='ใช้ขนาดและหน่วยที่กรอกในรายละเอียดสินค้า';apply.disabled=true;converter.querySelector('[data-convert-clear]').before(apply);
    const inputs = [...converter.querySelectorAll('input')];
    const output = converter.querySelector('output');
    let unit = 'cm';
    const update = () => {
      const values = inputs.map(input => input.value.trim());
      const numbers = values.map(value => Number(value.replace(',', '.')));
      const valid=Boolean(values[0])&&values.every((value,index)=>!value||(Number.isFinite(numbers[index])&&numbers[index]>0));
      apply.disabled=!valid;
      let result = '— นิ้ว';
      if (values.some(Boolean)) {
        if (!values[0] || values.some((value, index) => value && (!Number.isFinite(numbers[index]) || numbers[index] <= 0))) {
          result = 'กรอกขนาดให้ถูกต้อง';
        } else {
          const divisor = unit === 'mm' ? 25 : 2.5;
          result = numbers.filter((_, index) => values[index]).map(value => Math.round(value / divisor).toLocaleString('th-TH')).join(' × ') + ' นิ้ว';
        }
      }
      if (output.textContent !== result) output.textContent = result;
    };
    converter.addEventListener('input', update);
    apply.onclick=()=>{
      const values=inputs.map(input=>input.value.trim()),numbers=values.map(value=>Number(value.replace(',','.')));
      if(!values[0]||values.some((value,index)=>value&&(!Number.isFinite(numbers[index])||numbers[index]<=0)))return;
      const spec=root.querySelector('[data-spec],[data-dn-spec]');if(!spec||spec.disabled)return;
      const size=numbers.filter((_,index)=>values[index]).join(' x ')+' '+unit+'.';
      const pair=/\d+(?:[.,]\d+)?(?:\s*(?:"|″|”|''|in(?:ch(?:es)?)?\.?|นิ้ว|cm\.?|mm\.?|ซม\.?|มม\.?))?\s*[x×*]\s*\d+(?:[.,]\d+)?(?:\s*(?:"|″|”|''|in(?:ch(?:es)?)?\.?|นิ้ว|cm\.?|mm\.?|ซม\.?|มม\.?))?/i;
      const single=/\d+(?:[.,]\d+)?\s*(?:"|″|”|''|in(?:ch(?:es)?)?\.?|นิ้ว|cm\.?|mm\.?|ซม\.?|มม\.?)/i;
      spec.value=pair.test(spec.value)?spec.value.replace(pair,size):single.test(spec.value)?spec.value.replace(single,size):[spec.value.trim(),size].filter(Boolean).join(' ');
      spec.dispatchEvent(new Event('input',{bubbles:true}));spec.dispatchEvent(new Event('change',{bubbles:true}));spec.focus();
    };
    converter.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.matches('input')) event.preventDefault();
    });
    converter.querySelectorAll('[data-convert-unit]').forEach(button => {
      button.onclick = () => {
        unit = button.dataset.convertUnit;
        converter.querySelectorAll('[data-convert-unit]').forEach(choice => choice.setAttribute('aria-pressed', String(choice === button)));
        update();
      };
    });
    converter.querySelector('[data-convert-clear]').onclick = () => {
      inputs.forEach(input => { input.value = ''; });
      update();
      inputs[0].focus();
    };
    root.append(converter);
  };
  const cell = (name, child) => {
    const element = document.createElement('div');
    element.className = 'document-line-cell document-line-' + name;
    element.setAttribute('role', 'cell');
    if (child) element.append(child);
    return element;
  };
  const decorate = (row, delivery) => {
    if (row.classList.contains('document-line-row')) return;
    const picker = row.querySelector('[data-sku-picker], [data-picker]');
    const spec = row.querySelector('[data-spec], [data-dn-spec]');
    const qty = row.querySelector('[data-qty], [data-dn-qty]');
    const remove = row.querySelector('[data-remove], button[aria-label="ลบรายการ"]');
    if (!picker || !spec || !qty || !remove) return;
    row.classList.add('document-line-row');
    row.setAttribute('role', 'row');
    const number = cell('number');
    number.dataset.lineNumber = '';
    const product = cell('product');
    const title = row.querySelector('[data-name]');
    if (title) product.append(title);
    const legacyTitle = row.querySelector('.qe-top > strong');
    if (legacyTitle) { legacyTitle.hidden = true; row.append(legacyTitle); }
    const savedSku = document.createElement('span');
    savedSku.className = 'document-line-saved-sku';
    savedSku.textContent = row.dataset.editorSku || '';
    product.prepend(savedSku);
    product.append(picker);
    const change = row.querySelector('[data-change]');
    if (change) product.append(change);
    // New-product controls can also be inserted later by the existing change-product action.
    const specCell = cell('description', spec.closest('label'));
    mountConverter(specCell);
    if (delivery) {
      for (const node of [...specCell.firstElementChild.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        const label = document.createElement('span');
        label.textContent = node.textContent;
        node.replaceWith(label);
      }
    }
    const qtyCell = cell('quantity', qty.closest('label'));
    const cells = [number, product, specCell, qtyCell];
    if (!delivery) {
      cells.push(cell('price', row.querySelector('[data-price]').closest('label')));
      cells.push(cell('discount', row.querySelector('[data-discount]').closest('label')));
      const total = cell('total');
      total.dataset.lineTotal = '';
      total.setAttribute('aria-label', 'ยอดรวมรายการ');
      cells.push(total);
    }
    remove.textContent = '×';
    remove.title = 'นำรายการนี้ออก';
    cells.push(cell('remove', remove));
    row.append(...cells);
    row.querySelector('.qe-top, .te-top')?.remove();
    row.querySelector('.qe-numbers, .te-numbers')?.remove();
    if (delivery) {
      const oldProduct = row.querySelector(':scope > div:not(.document-line-cell)');
      const legacyTitle = oldProduct?.querySelector('[data-line-title]');
      if (legacyTitle) { legacyTitle.hidden = true; row.append(legacyTitle); }
      oldProduct?.querySelector('[data-variant]') && row.append(oldProduct.querySelector('[data-variant]'));
      oldProduct?.remove();
    }
  };
  const syncRow = (row, index, delivery) => {
    decorate(row, delivery);
    if (!row.classList.contains('document-line-row')) return;
    const number = row.querySelector('[data-line-number]');
    if (number.textContent !== String(index + 1)) number.textContent = String(index + 1);
    row.querySelector('.document-line-remove button').setAttribute('aria-label', 'นำรายการที่ ' + (index + 1) + ' ออก');
    const product = row.querySelector('.document-line-product');
    const fresh = row.querySelector('[data-new-product-fields]');
    if (fresh && fresh.parentElement !== product) {
      const toggle = fresh.previousElementSibling;
      if (toggle?.matches('button')) product.append(toggle);
      product.append(fresh);
    }
    const sku = product.querySelector('.document-line-saved-sku');
    sku.hidden = !sku.textContent || !!product.querySelector('[data-sku-input]');
    // Preserve percentage presets, showing them across the row only while editing the discount.
    const presets = row.querySelector('.popup-percent-buttons');
    if (presets && presets.parentElement !== row) {
      row.append(presets);
      // Keep the discount focused until the chosen preset's click has applied its value.
      presets.addEventListener('pointerdown', event => {
        if (event.target.closest('button')) event.preventDefault();
      });
    }
    for (const textarea of row.querySelectorAll('textarea')) {
      if (textarea.hidden || !textarea.getClientRects().length) continue;
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(44, textarea.scrollHeight + 2) + 'px';
    }
    if (!delivery) {
      const q = Number(row.querySelector('[data-qty]').value);
      const p = Number(row.querySelector('[data-price]').value);
      const rate = Number(row.querySelector('[data-discount]').value);
      const gross = round(q * p);
      const original = row.originalDiscount;
      const originalGross = original ? round(Number(original.quantity) * Number(original.unit_price)) : 0;
      const originalRate = originalGross > 0 ? Number((Number(original.discount_amount || 0) / originalGross * 100).toFixed(6)) : 0;
      const discount = original && q === Number(original.quantity) && p === Number(original.unit_price) && rate === originalRate
        ? Number(original.discount_amount || 0) : round(gross * rate / 100);
      const value = [q,p,rate].every(Number.isFinite) && q > 0 && p >= 0 && rate >= 0 && rate <= 100 ? money(round(gross - discount)) : '—';
      const total = row.querySelector('[data-line-total]');
      if (total.textContent !== value) total.textContent = value;
    }
  };
  const mount = (container, {delivery = false} = {}) => {
    if (!container || mounted.has(container)) return;
    mounted.add(container);
    const table = document.createElement('div');
    table.className = 'document-line-table' + (delivery ? ' document-line-delivery' : '');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', 'รายการสินค้า');
    const viewport = document.createElement('div');
    viewport.className = 'document-line-scroll';
    viewport.tabIndex = 0;
    viewport.setAttribute('aria-label', 'ตารางรายการสินค้า เลื่อนแนวนอนเพื่อดูทุกคอลัมน์');
    const header = document.createElement('div');
    header.className = 'document-line-header';
    header.setAttribute('role', 'row');
    const columns = delivery ? ['ลำดับ','สินค้า / รหัส','รายละเอียด / ขนาด','จำนวน',''] : ['ลำดับ','สินค้า / รหัส','รายละเอียด / ขนาด','จำนวน','ราคา/หน่วย','ส่วนลด %','ยอดรวม',''];
    for (const title of columns) {
      const heading = document.createElement('div');
      heading.setAttribute('role', 'columnheader');
      heading.textContent = title;
      header.append(heading);
    }
    const hint = document.createElement('p');
    hint.className = 'document-line-hint';
    hint.textContent = 'เลื่อนตารางซ้าย–ขวาเพื่อดูทุกช่อง';
    container.before(hint, viewport);
    viewport.append(table);
    table.append(header, container);
    container.classList.add('document-line-body');
    container.setAttribute('role', 'rowgroup');
    const sync = () => [...container.children].forEach((row, index) => syncRow(row, index, delivery));
    new MutationObserver(sync).observe(container, {childList:true, subtree:true});
    container.addEventListener('input', sync);
    container.addEventListener('change', sync);
    sync();
  };
  window.DocumentLineTable = {mount};
})();
