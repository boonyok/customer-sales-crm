-- Install once after inspecting the live schema. Does not backfill approved documents.
BEGIN;
DO $$ BEGIN
 IF to_regprocedure('public.crm_approve_quotation(uuid,text)') IS NULL
  OR pg_get_function_result('public.crm_approve_quotation(uuid,text)'::regprocedure)<>'void' THEN
  RAISE EXCEPTION 'Inspect the current approval function before installing';
 END IF;
 IF EXISTS(SELECT 1 FROM public.documents WHERE kind='invoice' AND source_document_id IS NOT NULL
  GROUP BY organization_id,source_document_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Duplicate linked invoices exist; inspect them before installing';
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS crm_invoice_source_quotation_unique
 ON public.documents(organization_id,source_document_id)
 WHERE kind='invoice' AND source_document_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.crm_approve_quotation_invoice(p_org uuid,p_number text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 quote public.documents%rowtype; invoice public.documents%rowtype;
 issued date:=(now() at time zone 'Asia/Bangkok')::date;
 details jsonb:='{}'::jsonb; envelope text:='[รายละเอียดใบเสนอราคา v1]'||chr(10);
 terms text; day_match text[]; credit_days integer:=0; item_count integer;
 created boolean:=false; prior_manual text:=current_setting('crm.manual_number',true);
BEGIN
 IF auth.uid() IS NULL OR NOT public.crm_permission(p_org,'quotation','edit')
  OR NOT public.crm_permission(p_org,'invoice','create') THEN
  RAISE EXCEPTION 'ต้องมีสิทธิ์อนุมัติใบเสนอราคาและสร้างใบแจ้งหนี้ขององค์กรนี้' USING errcode='42501';
 END IF;
 SELECT * INTO quote FROM public.documents WHERE organization_id=p_org AND kind='quotation'
  AND document_number=p_number AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR quote.status NOT IN ('draft','sent','approved') THEN
  RAISE EXCEPTION 'ไม่พบใบเสนอราคาที่อนุมัติได้' USING errcode='22023';
 END IF;
 IF EXISTS(SELECT 1 FROM public.documents WHERE kind='invoice' AND source_document_id=quote.id AND organization_id<>p_org) THEN
  RAISE EXCEPTION 'พบใบแจ้งหนี้อ้างอิงต่างองค์กร กรุณาติดต่อผู้ดูแล';
 END IF;
 SELECT * INTO invoice FROM public.documents WHERE organization_id=p_org AND kind='invoice'
  AND source_document_id=quote.id FOR UPDATE;
 IF FOUND THEN
  IF invoice.deleted_at IS NOT NULL OR invoice.status='cancelled' THEN
   RAISE EXCEPTION 'ใบแจ้งหนี้ที่เชื่อมถูกลบหรือยกเลิก กรุณาจัดการเอกสารเดิมก่อน';
  END IF;
 ELSE
  SELECT count(*) INTO item_count FROM public.document_items WHERE document_id=quote.id;
  IF item_count NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'ใบเสนอราคาต้องมีสินค้า 1–200 รายการ'; END IF;
  IF left(coalesce(quote.notes,''),char_length(envelope))=envelope THEN
   BEGIN details:=substring(quote.notes from char_length(envelope)+1)::jsonb;
   EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'รายละเอียดใบเสนอราคาไม่ถูกต้อง'; END;
   IF jsonb_typeof(details)<>'object' THEN RAISE EXCEPTION 'รายละเอียดใบเสนอราคาไม่ถูกต้อง'; END IF;
  ELSE
   details:=jsonb_build_object('paymentTerms','','deliveryTerms','','notes',coalesce(quote.notes,''),'rates','[]'::jsonb);
  END IF;
  terms:=regexp_replace(btrim(coalesce(details->>'paymentTerms','')),E'\\s+\\(ครบกำหนด [0-9]{4}-[0-9]{2}-[0-9]{2}\\)$','');
  day_match:=regexp_match(translate(terms,'๐๑๒๓๔๕๖๗๘๙','0123456789'),E'^\\s*(?:เครดิต\\s*)?([0-9]+)\\s*(?:days?|วัน)(?:\\s|$)','i');
  IF day_match IS NOT NULL THEN
   IF length(day_match[1])>4 OR day_match[1]::integer>3650 THEN RAISE EXCEPTION 'เครดิตชำระเงินเกินขอบเขต'; END IF;
   credit_days:=day_match[1]::integer;
  END IF;
  details:=details||jsonb_build_object('paymentTerms',terms);
  PERFORM set_config('crm.manual_number','',true);
  INSERT INTO public.documents(organization_id,kind,document_number,status,customer_id,
   customer_name_snapshot,customer_tax_id_snapshot,customer_address_snapshot,
   customer_office_snapshot,customer_office_name_snapshot,issuer_office_snapshot,issuer_office_name_snapshot,
   issue_date,due_date,subtotal,discount_amount,taxable_amount,vat_rate,vat_amount,grand_total,
   special_discount_type,special_discount_value,special_discount_amount,notes,source_document_id,created_by)
  VALUES(p_org,'invoice','','draft',quote.customer_id,
   quote.customer_name_snapshot,quote.customer_tax_id_snapshot,quote.customer_address_snapshot,
   quote.customer_office_snapshot,quote.customer_office_name_snapshot,quote.issuer_office_snapshot,quote.issuer_office_name_snapshot,
   issued,issued+credit_days,quote.subtotal,quote.discount_amount,quote.taxable_amount,quote.vat_rate,quote.vat_amount,quote.grand_total,
   quote.special_discount_type,quote.special_discount_value,quote.special_discount_amount,envelope||details::text,quote.id,auth.uid())
  RETURNING * INTO invoice;
  -- The normal insert trigger reads current offices; preserve the approved snapshots instead.
  UPDATE public.documents SET customer_office_snapshot=quote.customer_office_snapshot,
   customer_office_name_snapshot=quote.customer_office_name_snapshot,
   issuer_office_snapshot=quote.issuer_office_snapshot,issuer_office_name_snapshot=quote.issuer_office_name_snapshot
   WHERE id=invoice.id AND organization_id=p_org AND kind='invoice';
  PERFORM set_config('crm.manual_number',coalesce(prior_manual,''),true);
  INSERT INTO public.document_items(document_id,position,product_variant_id,sku_snapshot,product_name_snapshot,
   specification_snapshot,unit_snapshot,quantity,unit_price,discount_amount,line_total)
  SELECT invoice.id,position,product_variant_id,sku_snapshot,product_name_snapshot,
   specification_snapshot,unit_snapshot,quantity,unit_price,discount_amount,line_total
   FROM public.document_items WHERE document_id=quote.id ORDER BY position;
  created:=true;
 END IF;
 UPDATE public.documents SET status='approved' WHERE id=quote.id AND organization_id=p_org
  AND kind='quotation' AND status IN ('draft','sent');
 RETURN jsonb_build_object('organization_id',p_org,'quotation_id',quote.id,'quotation_number',quote.document_number,
  'approved',true,'invoice_id',invoice.id,'invoice_number',invoice.document_number,'created',created);
END $$;
REVOKE ALL ON FUNCTION public.crm_approve_quotation_invoice(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_approve_quotation_invoice(uuid,text) TO authenticated;

-- Existing clients keep their void RPC contract and gain the same atomic behavior.
CREATE OR REPLACE FUNCTION public.crm_approve_quotation(p_org uuid,p_number text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN PERFORM public.crm_approve_quotation_invoice(p_org,p_number); END $$;
REVOKE ALL ON FUNCTION public.crm_approve_quotation(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.crm_approve_quotation(uuid,text) TO authenticated;
COMMIT;
