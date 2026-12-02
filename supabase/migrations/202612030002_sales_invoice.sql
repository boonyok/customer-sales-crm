CREATE OR REPLACE FUNCTION public.crm_permission(p_org uuid, p_resource text, p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select case
    when m.role='admin' then true
    when m.role='customer' then p_resource='products' and p_action='view'
    when m.role='employee' then
      (p_resource='company' and p_action='view') or (p_resource in ('dashboard','customers','products','quotation','tax_invoice','delivery_note','billing_note','cash_bill','invoice')
      and coalesce(m.permissions->p_resource->'view',to_jsonb(p_resource<>'invoice'))='true'::jsonb
      and case when p_action='view' then true
        when p_action in ('create','edit','trash','restore','purge','payment')
          then coalesce(m.permissions->p_resource->p_action,'false'::jsonb)='true'::jsonb
        else false end)
    else false end
  from public.organization_members m where m.organization_id=p_org and m.user_id=auth.uid()),false);
$function$;
CREATE OR REPLACE FUNCTION public.crm_update_member(p_actor uuid, p_org uuid, p_user uuid, p_name text, p_role text, p_permissions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r text; a text; v jsonb; clean jsonb:='{}'; allowed text[];
begin
  perform 1 from public.organizations where id=p_org for update;
  if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_actor and role='admin') then raise exception 'Admin required'; end if;
  if p_role is null or p_role not in ('admin','employee','customer') or p_name is null or length(trim(p_name)) not between 1 and 100 then raise exception 'Invalid profile'; end if;
  if p_permissions is null or jsonb_typeof(p_permissions)<>'object' then raise exception 'Invalid permissions'; end if;
  for r,v in select * from jsonb_each(p_permissions) loop
    if r not in ('dashboard','customers','products','quotation','tax_invoice','delivery_note','billing_note','cash_bill','invoice') or jsonb_typeof(v)<>'object' then raise exception 'Invalid permission resource'; end if;
    allowed:=case when r='dashboard' then array['view'] when r='customers' then array['view','create','edit']
      when r='products' then array['view','create','edit','trash','restore','purge']
      when r='tax_invoice' then array['view','create','edit','trash','restore','purge','payment']
      when r in ('billing_note','cash_bill') then array['view','create','edit','purge','payment']
      else array['view','create','edit','purge'] end;
    for a in select jsonb_object_keys(v) loop
      if not(a=any(allowed)) or jsonb_typeof(v->a)<>'boolean' then raise exception 'Invalid permission action'; end if;
    end loop;
    clean:=clean||jsonb_build_object(r,v);
  end loop;
  -- Delegates last-administrator protection and membership validation.
  perform public.update_member_profile(p_actor,p_org,p_user,p_name,p_role);
  update public.organization_members set permissions=case when p_role='employee' then clean else '{}'::jsonb end
    where organization_id=p_org and user_id=p_user;
end;
$function$;
CREATE OR REPLACE FUNCTION public.crm_resolve_invoice_products(p_org uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item jsonb; product jsonb; resolved jsonb:='[]'::jsonb; created jsonb; lock_code text;
begin
 if auth.uid() is null or not (public.crm_permission(p_org,'invoice','create') or public.crm_permission(p_org,'invoice','edit')) then raise exception 'ไม่มีสิทธิ์บันทึกใบแจ้งหนี้' using errcode='42501'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 1000 then raise exception 'รายการสินค้าไม่ถูกต้อง' using errcode='22023'; end if;
 for lock_code in select distinct lower(btrim(value->'new_product'->>'sku')) from jsonb_array_elements(p_items) where jsonb_typeof(value->'new_product')='object' order by 1 loop
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||lock_code,0));
 end loop;
 for item in select value from jsonb_array_elements(p_items) loop
  if item ? 'new_product' and item->'new_product'<>'null'::jsonb then
   product:=item->'new_product';
   if jsonb_typeof(product) is distinct from 'object' or nullif(item->>'existing_item_id','') is not null then raise exception 'ข้อมูลสินค้าใหม่ไม่ถูกต้อง' using errcode='22023'; end if;
   begin
    created:=public.crm_create_product(p_org,(product->>'id')::uuid,product->>'sku',product->>'name',product->>'size',(product->>'price')::numeric);
   exception when unique_violation then
    raise exception 'รหัสสินค้า % มีอยู่แล้ว กรุณาเลือกจากข้อมูลสินค้า',product->>'sku' using errcode='22023';
   end;
   item:=(item-'new_product')||jsonb_build_object('product_variant_id',created->'variant_id','variant_id',created->'variant_id','sku_snapshot',btrim(product->>'sku'),'product_name_snapshot',btrim(product->>'name'),'unit_snapshot','ชิ้น');
  end if;
  resolved:=resolved||jsonb_build_array(item-'new_product');
 end loop;
 return resolved;
end;$function$;
CREATE OR REPLACE FUNCTION public.crm_create_sales_document(p_document jsonb, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d public.documents; item jsonb; k text; org uuid; existing public.documents;
begin
  k:=p_document->>'kind';org:=(p_document->>'organization_id')::uuid;
  if k not in ('quotation','cash_bill','invoice') or not public.crm_permission(org,k,'create') then raise exception 'Permission denied' using errcode='42501'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 1000 then raise exception 'Invalid items'; end if;
  d:=jsonb_populate_record(null::public.documents,p_document);
  if d.id is null then raise exception 'Missing id'; end if;
  perform pg_advisory_xact_lock(hashtextextended(d.id::text,0));
  select * into existing from public.documents where id=d.id;
  if found then
    if existing.organization_id=org and existing.kind::text=k and existing.created_by=auth.uid() then return d.id; end if;
    raise exception 'Document already exists';
  end if;
  if not exists(select 1 from public.customers where id=d.customer_id and organization_id=org) then raise exception 'Invalid customer'; end if;
  if d.source_document_id is not null or d.deleted_at is not null or coalesce(d.payment_received,false) then raise exception 'Invalid initial state'; end if;
  if k='invoice' then
    if d.issue_date is null or d.issue_date<'2000-01-01' or d.issue_date>'2199-12-31' or d.due_date is null or d.due_date<d.issue_date or d.due_date>'2199-12-31' then raise exception 'ตรวจวันที่เอกสารและกำหนดชำระ'; end if;
    if not exists(select 1 from public.customers where id=d.customer_id and organization_id=org and is_active) then raise exception 'Invalid customer'; end if;
    if jsonb_array_length(p_items)>200 then raise exception 'ระบุสินค้า 1–200 รายการ'; end if;
  end if;
  if k='quotation' then p_items:=public.crm_resolve_quotation_products(org,p_items); elsif k='invoice' then p_items:=public.crm_resolve_invoice_products(org,p_items); end if;
  if exists(select 1 from jsonb_array_elements(p_items) i where
    (i->>'discount_amount')::numeric<0 or (i->>'discount_amount')::numeric>round((i->>'quantity')::numeric*(i->>'unit_price')::numeric,2)
    or (i->>'line_total')::numeric is distinct from round((i->>'quantity')::numeric*(i->>'unit_price')::numeric,2)-(i->>'discount_amount')::numeric)
    then raise exception 'Invalid line totals'; end if;
  select sum(round((i->>'quantity')::numeric*(i->>'unit_price')::numeric,2)),sum((i->>'discount_amount')::numeric)
    into d.subtotal,d.discount_amount from jsonb_array_elements(p_items) i;
  d.special_discount_type:=case when k in ('quotation','invoice') then coalesce(d.special_discount_type,'amount') else 'amount' end;
  d.special_discount_value:=case when k in ('quotation','invoice') then coalesce(d.special_discount_value,0) else 0 end;
  d.special_discount_amount:=public.crm_special_discount(d.subtotal-d.discount_amount,d.special_discount_type,d.special_discount_value);
  d.discount_amount:=d.discount_amount+d.special_discount_amount;
  d.taxable_amount:=d.subtotal-d.discount_amount;
  d.vat_rate:=case when k='cash_bill' then 0 else d.vat_rate end;
  if d.vat_rate is null or d.vat_rate<0 or d.vat_rate>100 then raise exception 'Invalid VAT'; end if;
  d.vat_amount:=round(d.taxable_amount*d.vat_rate/100,2);d.grand_total:=d.taxable_amount+d.vat_amount;
  insert into public.documents(id,organization_id,kind,document_number,status,customer_id,customer_name_snapshot,customer_tax_id_snapshot,customer_address_snapshot,issue_date,due_date,valid_until,subtotal,discount_amount,taxable_amount,vat_rate,vat_amount,grand_total,notes,created_by,special_discount_type,special_discount_value,special_discount_amount)
    values(d.id,org,d.kind,coalesce(d.document_number,''),'draft',d.customer_id,d.customer_name_snapshot,d.customer_tax_id_snapshot,d.customer_address_snapshot,d.issue_date,d.due_date,d.valid_until,d.subtotal,d.discount_amount,d.taxable_amount,case when k='cash_bill' then 0 else d.vat_rate end,case when k='cash_bill' then 0 else d.vat_amount end,d.grand_total,d.notes,auth.uid(),d.special_discount_type,d.special_discount_value,d.special_discount_amount);
  for item in select * from jsonb_array_elements(p_items) loop
    if not exists(select 1 from public.product_variants v join public.products p on p.id=v.product_id where v.id=(item->>'product_variant_id')::uuid and p.organization_id=org and v.is_active and p.is_active) then raise exception 'Invalid product'; end if;
    insert into public.document_items(document_id,position,product_variant_id,sku_snapshot,product_name_snapshot,specification_snapshot,unit_snapshot,quantity,unit_price,discount_amount,line_total)
      values(d.id,(item->>'position')::integer,(item->>'product_variant_id')::uuid,item->>'sku_snapshot',item->>'product_name_snapshot',item->>'specification_snapshot',item->>'unit_snapshot',(item->>'quantity')::numeric,(item->>'unit_price')::numeric,(item->>'discount_amount')::numeric,(item->>'line_total')::numeric);
  end loop;
  return d.id;
end $function$;
CREATE OR REPLACE FUNCTION public.crm_allocate_document_number(p_org uuid, p_kind text, p_date date, p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_prefix text; width integer; highest numeric; next_number numeric; existing_number text;
 target text; manual jsonb;
begin
 if auth.uid() is null or not public.crm_permission(p_org,p_kind,'create') then raise exception 'ไม่มีสิทธิ์สร้างเอกสาร' using errcode='42501'; end if;
 case p_kind
 when 'tax_invoice' then v_prefix:='IV/';width:=5;
 when 'cash_bill' then v_prefix:='CS';width:=5;
 when 'invoice' then v_prefix:='INV';width:=5;
 when 'quotation' then v_prefix:='QT';width:=5;
 when 'billing_note' then v_prefix:='BL';width:=4;
 when 'delivery_note' then v_prefix:='DN';width:=4;
 else raise exception 'ประเภทเอกสารไม่รองรับ' using errcode='22023';
 end case;
 target:=case when p_kind='delivery_note' then 'delivery_notes' else 'documents' end;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-auto-id:'||target||':'||p_id::text,0));
 if target='delivery_notes' then
  select document_number into existing_number from public.delivery_notes where id=p_id and organization_id=p_org;
 else
  select document_number into existing_number from public.documents where id=p_id and organization_id=p_org and kind::text=p_kind;
 end if;
 if found then return existing_number; end if;
 manual:=nullif(current_setting('crm.manual_number',true),'')::jsonb;
 if manual is not null and manual->>'org'=p_org::text and manual->>'table'=target then
  if manual->>'number' is null or manual->>'number' !~ '^[A-Z0-9][A-Z0-9._/-]{0,79}$' then raise exception 'เลขที่เอกสารไม่ถูกต้อง' using errcode='22023';end if;
  return manual->>'number';
 end if;
 v_prefix:=v_prefix||right((extract(year from coalesce(p_date,(now() at time zone 'Asia/Bangkok')::date))::integer+543)::text,2)||'-';
 -- One lock covers all auto allocations for this org/prefix until commit.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('crm-auto-prefix:'||p_org::text||':'||v_prefix,0));
 -- The registry includes manually entered/edited numbers and recoverable trash.
 select coalesce(max(substring(number_key from char_length(v_prefix)+1)::numeric),0) into highest
 from public.crm_document_numbers where organization_id=p_org and number_key ~ ('^'||v_prefix||'[0-9]+$');
 next_number:=highest+1;
 if next_number>999999999999999999 then raise exception 'เลขลำดับเอกสารเกินขอบเขตที่รองรับ' using errcode='22023';end if;
 insert into public.crm_auto_number_sequences(organization_id,prefix,last_number) values(p_org,v_prefix,next_number)
 on conflict(organization_id,prefix) do update set last_number=excluded.last_number;
 return v_prefix||lpad(next_number::text,greatest(width,char_length(next_number::text)),'0');
end $function$;
CREATE OR REPLACE FUNCTION public.crm_create_numbered_document(p_action text, p_payload jsonb, p_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare org uuid; resource text; target text:='documents'; result jsonb; number text:=upper(btrim(p_number)); prior text:=current_setting('crm.manual_number',true);
begin
 if number is null or number !~ '^[A-Z0-9][A-Z0-9._/-]{0,79}$' then raise exception 'เลขที่เอกสารไม่ถูกต้อง' using errcode='22023'; end if;
 org:=coalesce((p_payload->>'p_org')::uuid,(p_payload->'p_document'->>'organization_id')::uuid);
 case p_action
 when 'crm_create_sales_document' then resource:=p_payload->'p_document'->>'kind'; if resource not in ('quotation','cash_bill','invoice') then raise exception 'Invalid document kind'; end if;
 when 'create_standalone_tax_invoice','issue_quotation_tax_invoice' then resource:='tax_invoice';
 when 'create_invoice_billing_note' then resource:='billing_note';
 when 'save_delivery_note','issue_quotation_delivery_note' then resource:='delivery_note';target:='delivery_notes';
 else raise exception 'Invalid document action';
 end case;
 if auth.uid() is null or not public.crm_permission(org,resource,'create') then raise exception 'Permission denied' using errcode='42501'; end if;
 perform set_config('crm.manual_number',jsonb_build_object('org',org,'table',target,'number',number)::text,true);
 case p_action
 when 'crm_create_sales_document' then result:=to_jsonb(public.crm_create_sales_document(p_payload->'p_document',p_payload->'p_items'));
 when 'create_standalone_tax_invoice' then result:=public.create_standalone_tax_invoice(org,(p_payload->>'p_id')::uuid,(p_payload->>'p_customer')::uuid,(p_payload->>'p_issue')::date,(p_payload->>'p_due')::date,p_payload->>'p_terms',p_payload->>'p_notes',p_payload->'p_items');
 when 'issue_quotation_tax_invoice' then result:=public.issue_quotation_tax_invoice(org,(p_payload->>'p_id')::uuid);
 when 'create_invoice_billing_note' then result:=public.create_invoice_billing_note(org,(p_payload->>'p_invoice')::uuid,(p_payload->>'p_date')::date,(p_payload->>'p_credit')::integer);
 when 'save_delivery_note' then result:=to_jsonb(public.save_delivery_note((p_payload->>'p_id')::uuid,org,(p_payload->>'p_customer')::uuid,(p_payload->>'p_date')::date,p_payload->>'p_shipping',p_payload->>'p_notes',p_payload->'p_items'));
 when 'issue_quotation_delivery_note' then result:=public.issue_quotation_delivery_note(org,(p_payload->>'p_quote')::uuid,(p_payload->>'p_date')::date,p_payload->>'p_shipping',p_payload->>'p_notes');
 end case;
 perform set_config('crm.manual_number',coalesce(prior,''),true);
 return result;
exception when unique_violation then
 raise exception 'เลขที่เอกสารซ้ำกับเอกสารที่มีอยู่ (รวมถังขยะ) กรุณาใช้เลขอื่น' using errcode='22023';
end $function$;
CREATE OR REPLACE FUNCTION public.delete_sales_document(p_org uuid, p_id uuid, p_kind text, p_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actual_number text;
begin
 if not public.crm_permission(p_org,p_kind,'purge') then raise exception 'Permission denied' using errcode='42501'; end if;

  if auth.uid() is null or not public.is_org_member(p_org) or not exists(
    select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and role in ('admin','employee')
  ) then raise exception 'เฉพาะผู้ดูแลเท่านั้นที่ลบเอกสารนี้ได้'; end if;
  if p_kind is null or p_kind not in ('billing_note','cash_bill','delivery_note','invoice') then
    raise exception 'ประเภทเอกสารไม่ถูกต้อง';
  end if;
  if p_kind='delivery_note' then
    select document_number into actual_number from public.delivery_notes
      where id=p_id and organization_id=p_org for update;
  else
    select document_number into actual_number from public.documents
      where id=p_id and organization_id=p_org and kind::text=p_kind for update;
  end if;
  if actual_number is null then raise exception 'ไม่พบเอกสาร กรุณาโหลดรายการใหม่'; end if;
  if p_number is distinct from actual_number then raise exception 'เลขที่เอกสารไม่ตรงกัน'; end if;
  if p_kind='delivery_note' then
    delete from public.delivery_notes where id=p_id and organization_id=p_org;
  else
    -- Never silently erase receipt/payment history or another tenant's links.
    if exists(select 1 from public.payments where document_id=p_id) then
      raise exception 'เอกสารนี้มีประวัติรับชำระเงินจริง กรุณาจัดการรายการรับชำระก่อนลบ';
    end if;
    if exists(select 1 from public.documents where source_document_id=p_id and organization_id<>p_org)
      or exists(select 1 from public.delivery_notes where source_quotation_id=p_id and organization_id<>p_org) then
      raise exception 'พบเอกสารอ้างอิงต่างองค์กร กรุณาติดต่อผู้ดูแล';
    end if;
    update public.documents set source_document_id=null where source_document_id=p_id and organization_id=p_org;
    update public.delivery_notes set source_quotation_id=null where source_quotation_id=p_id and organization_id=p_org;
    delete from public.documents where id=p_id and organization_id=p_org and kind::text=p_kind;
  end if;
  return jsonb_build_object('id',p_id,'document_number',actual_number,'deleted',true);
end;
$function$;
CREATE OR REPLACE FUNCTION public.edit_sales_invoice(p_org uuid, p_id uuid, p_number text, p_expected_updated_at timestamp with time zone, p_customer uuid, p_issue date, p_due date, p_terms text, p_notes text, p_delivery text, p_items jsonb, p_new_number text, p_with_vat boolean, p_special_discount_type text, p_special_discount_value numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 desired text:=upper(btrim(p_new_number));
 invoice public.documents%rowtype; customer public.customers%rowtype;
 old_item public.document_items%rowtype; product record; item jsonb;
 qty numeric; price numeric; discount numeric; gross numeric;
 sub numeric:=0; discounts numeric:=0; taxable numeric; vat numeric; selected_vat_rate numeric;
 pos integer:=0; entries jsonb:='[]'::jsonb; previous_ids uuid[]:='{}';
 variant uuid; sku text; item_name text; unit text; saved_at timestamptz; old_details jsonb:='{}'::jsonb;
begin
 if auth.uid() is null or not public.crm_permission(p_org,'invoice','edit') then raise exception 'ไม่มีสิทธิ์แก้ไขใบแจ้งหนี้ขององค์กรนี้' using errcode='42501'; end if;
 if desired is null or desired !~ '^[A-Z0-9][A-Z0-9._/-]{0,79}$' then raise exception 'เลขที่เอกสารไม่ถูกต้อง' using errcode='22023'; end if;
 select * into invoice from public.documents where id=p_id and organization_id=p_org and kind='invoice' for update;
 if not found or invoice.deleted_at is not null then raise exception 'ไม่พบใบแจ้งหนี้ที่แก้ไขได้'; end if;
 if invoice.document_number is distinct from p_number then raise exception 'เลขที่เอกสารไม่ตรงกัน'; end if;
 if p_expected_updated_at is null or invoice.updated_at is distinct from p_expected_updated_at then
  raise exception 'เอกสารถูกแก้ไขแล้ว กรุณาปิดแล้วเปิดฟอร์มใหม่'; end if;
 if invoice.payment_received or invoice.status='cancelled' or exists(select 1 from public.payments where document_id=p_id) then
  raise exception 'ไม่สามารถแก้ใบที่ชำระแล้ว ยกเลิกแล้ว หรือมีประวัติรับชำระ'; end if;
 if exists(select 1 from public.delivery_notes where source_quotation_id=p_id) or exists(select 1 from public.documents d where d.id<>p_id and (d.source_document_id=p_id or (d.id=invoice.source_document_id and d.kind='billing_note'))) then
  raise exception 'ใบนี้เชื่อมกับเอกสารอื่นแล้ว กรุณาจัดการเอกสารที่เชื่อมก่อนแก้ไข'; end if;
 if p_issue is null or p_issue<'2000-01-01'::date or p_issue>'2199-12-31'::date
  or p_due is null or p_due<p_issue or p_due>'2199-12-31'::date
  or length(coalesce(p_delivery,''))>120 or length(coalesce(p_terms,''))>120 or length(coalesce(p_notes,''))>4000 then
  raise exception 'ตรวจวันที่เอกสาร วันครบกำหนด และความยาวหมายเหตุ'; end if;
 if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'รายการสินค้าไม่ถูกต้อง'; end if;
 if jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>200 then raise exception 'ระบุสินค้า 1–200 รายการ'; end if;
 -- Retain historical customer snapshots unless a different customer is selected.
 if p_customer is distinct from invoice.customer_id then
  select * into customer from public.customers where id=p_customer and organization_id=p_org and is_active for share;
  if not found then raise exception 'ไม่พบลูกค้าที่ใช้งานขององค์กรนี้'; end if;
 else
  customer.id:=invoice.customer_id;customer.name:=invoice.customer_name_snapshot;
  customer.tax_id:=invoice.customer_tax_id_snapshot;customer.billing_address:=invoice.customer_address_snapshot;
 end if;
 if invoice.vat_rate is null or invoice.vat_rate<0 or invoice.vat_rate>100 then raise exception 'อัตรา VAT เดิมไม่ถูกต้อง'; end if;
 p_items:=public.crm_resolve_invoice_products(p_org,p_items);
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item) is distinct from 'object'
   or jsonb_typeof(item->'quantity') is distinct from 'number'
   or jsonb_typeof(item->'unit_price') is distinct from 'number'
   or jsonb_typeof(item->'discount_amount') is distinct from 'number'
   or jsonb_typeof(item->'specification') is distinct from 'string'
   or length(item->>'specification')>2000 then raise exception 'รูปแบบรายการสินค้าไม่ถูกต้อง'; end if;
  qty:=(item->>'quantity')::numeric;price:=(item->>'unit_price')::numeric;discount:=(item->>'discount_amount')::numeric;
  if qty<=0 or qty>=1e11 or qty<>round(qty,3) or price<0 or price>=1e12 or price<>round(price,2)
   or discount<0 or discount<>round(discount,2) then raise exception 'ตรวจจำนวน ราคา และส่วนลด'; end if;
  gross:=round(qty*price,2);
  if discount>gross then raise exception 'ส่วนลดต้องไม่เกินยอดรายการ'; end if;
  if nullif(item->>'existing_item_id','') is not null then
   select * into old_item from public.document_items where id=(item->>'existing_item_id')::uuid and document_id=p_id for update;
   if not found or old_item.id=any(previous_ids) then raise exception 'รายการสินค้าเดิมไม่ถูกต้องหรือซ้ำ'; end if;
   previous_ids:=array_append(previous_ids,old_item.id);
   variant:=old_item.product_variant_id;sku:=old_item.sku_snapshot;item_name:=old_item.product_name_snapshot;unit:=old_item.unit_snapshot;
  else
   select v.id,v.sku,p.name,p.unit into product from public.product_variants v join public.products p on p.id=v.product_id
    where v.id=(item->>'variant_id')::uuid and p.organization_id=p_org and p.is_active and v.is_active for share of p,v;
   if not found then raise exception 'ไม่พบสินค้าที่ใช้งานขององค์กรนี้'; end if;
   variant:=product.id;sku:=product.sku;item_name:=product.name;unit:=product.unit;
  end if;
  pos:=pos+1;sub:=sub+gross;discounts:=discounts+discount;
  entries:=entries||jsonb_build_array(jsonb_build_object('position',pos,'product_variant_id',variant,'sku_snapshot',sku,
   'product_name_snapshot',item_name,'specification_snapshot',item->>'specification','unit_snapshot',unit,
   'quantity',qty,'unit_price',price,'discount_amount',discount,'line_total',gross-discount));
 end loop;
 if p_with_vat is null then raise exception 'กรุณาเลือกการคิด VAT' using errcode='22023'; end if;
 selected_vat_rate:=case when p_with_vat then coalesce(nullif(invoice.vat_rate,0),7) else 0 end;
 invoice.special_discount_type:=p_special_discount_type;
 invoice.special_discount_value:=p_special_discount_value;
 invoice.special_discount_amount:=public.crm_special_discount(sub-discounts,coalesce(invoice.special_discount_type,'amount'),coalesce(invoice.special_discount_value,0));
 discounts:=discounts+invoice.special_discount_amount;
 taxable:=sub-discounts;vat:=round(taxable*selected_vat_rate/100,2);
 if sub>=1e12 or taxable+vat>=1e12 then raise exception 'ยอดเงินเกินขอบเขตที่รองรับ'; end if;
 if left(coalesce(invoice.notes,''),length(E'[รายละเอียดใบเสนอราคา v1]\n'))=E'[รายละเอียดใบเสนอราคา v1]\n' then
  begin old_details:=substring(invoice.notes from length(E'[รายละเอียดใบเสนอราคา v1]\n')+1)::jsonb;
  exception when invalid_text_representation then old_details:='{}'::jsonb; end;
 end if;
 if jsonb_typeof(old_details) is distinct from 'object' then old_details:='{}'::jsonb; end if;
 update public.documents set customer_id=customer.id,customer_name_snapshot=customer.name,
  customer_tax_id_snapshot=customer.tax_id,customer_address_snapshot=customer.billing_address,
  document_number=desired,issue_date=p_issue,due_date=p_due,subtotal=sub,discount_amount=discounts,taxable_amount=taxable,special_discount_amount=invoice.special_discount_amount,special_discount_type=invoice.special_discount_type,special_discount_value=invoice.special_discount_value,
  vat_rate=selected_vat_rate,vat_amount=vat,grand_total=taxable+vat,
  notes=E'[รายละเอียดใบเสนอราคา v1]\n'||(old_details||jsonb_build_object('paymentTerms',coalesce(p_terms,''),'deliveryTerms',coalesce(p_delivery,''),'notes',coalesce(p_notes,''),'rates','[]'::jsonb))::text
 where id=p_id and organization_id=p_org and kind='invoice' returning updated_at into saved_at;
 delete from public.document_items where document_id=p_id;
 insert into public.document_items(document_id,position,product_variant_id,sku_snapshot,product_name_snapshot,specification_snapshot,unit_snapshot,quantity,unit_price,discount_amount,line_total)
 select p_id,r.position,r.product_variant_id,r.sku_snapshot,r.product_name_snapshot,r.specification_snapshot,r.unit_snapshot,r.quantity,r.unit_price,r.discount_amount,r.line_total
 from jsonb_to_recordset(entries) r(position integer,product_variant_id uuid,sku_snapshot text,product_name_snapshot text,specification_snapshot text,unit_snapshot text,quantity numeric,unit_price numeric,discount_amount numeric,line_total numeric);
 return jsonb_build_object('id',p_id,'document_number',desired,'updated',true,'updated_at',saved_at,'grand_total',taxable+vat);
exception when unique_violation then raise exception 'เลขที่เอกสารซ้ำกับเอกสารที่มีอยู่ (รวมถังขยะ)' using errcode='22023';
end;$function$;
CREATE FUNCTION public.assign_sales_invoice_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN NEW.document_number:=public.crm_allocate_document_number(NEW.organization_id,'invoice',NEW.issue_date,NEW.id);RETURN NEW;END $$;
CREATE TRIGGER invoice_year_number_before_insert BEFORE INSERT ON public.documents FOR EACH ROW WHEN (NEW.kind='invoice') EXECUTE FUNCTION public.assign_sales_invoice_number();
REVOKE ALL ON FUNCTION public.crm_resolve_invoice_products(uuid,jsonb) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.crm_resolve_invoice_products(uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.edit_sales_invoice(uuid,uuid,text,timestamptz,uuid,date,date,text,text,text,jsonb,text,boolean,text,numeric) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.edit_sales_invoice(uuid,uuid,text,timestamptz,uuid,date,date,text,text,text,jsonb,text,boolean,text,numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.assign_sales_invoice_number() FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.assign_sales_invoice_number() TO authenticated;
