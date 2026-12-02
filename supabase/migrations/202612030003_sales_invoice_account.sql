-- Preserve the existing edit validation, permissions, and row lock in one transaction.
CREATE FUNCTION public.edit_sales_invoice_account(
 p_org uuid, p_id uuid, p_number text, p_expected_updated_at timestamptz,
 p_customer uuid, p_issue date, p_due date, p_terms text, p_notes text,
 p_delivery text, p_items jsonb, p_new_number text, p_with_vat boolean,
 p_special_discount_type text, p_special_discount_value numeric, p_bank_account text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 account text:=btrim(coalesce(p_bank_account,''));
 result jsonb; saved_notes text; details jsonb; saved_at timestamptz;
 envelope text:=E'[รายละเอียดใบเสนอราคา v1]\n';
BEGIN
 IF auth.uid() IS NULL OR NOT public.crm_permission(p_org,'invoice','edit') THEN
  RAISE EXCEPTION 'ไม่มีสิทธิ์แก้ไขใบแจ้งหนี้ขององค์กรนี้' USING errcode='42501';
 END IF;
 IF char_length(account)>120 OR position(chr(10) in account)>0 OR position(chr(13) in account)>0 THEN
  RAISE EXCEPTION 'เลขบัญชีต้องไม่เกิน 120 ตัวอักษรและอยู่ในบรรทัดเดียว' USING errcode='22023';
 END IF;
 result:=public.edit_sales_invoice(p_org,p_id,p_number,p_expected_updated_at,p_customer,p_issue,p_due,
  p_terms,p_notes,p_delivery,p_items,p_new_number,p_with_vat,p_special_discount_type,p_special_discount_value);
 SELECT notes INTO STRICT saved_notes FROM public.documents
  WHERE id=p_id AND organization_id=p_org AND kind='invoice' FOR UPDATE;
 IF left(saved_notes,char_length(envelope)) IS DISTINCT FROM envelope THEN
  RAISE EXCEPTION 'รูปแบบข้อมูลใบแจ้งหนี้ไม่ถูกต้อง';
 END IF;
 details:=substring(saved_notes from char_length(envelope)+1)::jsonb;
 UPDATE public.documents SET notes=envelope||(details||jsonb_build_object('bankAccount',account))::text
  WHERE id=p_id AND organization_id=p_org AND kind='invoice' RETURNING updated_at INTO saved_at;
 RETURN result||jsonb_build_object('updated_at',saved_at);
END;
$$;
REVOKE ALL ON FUNCTION public.edit_sales_invoice_account(uuid,uuid,text,timestamptz,uuid,date,date,text,text,text,jsonb,text,boolean,text,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.edit_sales_invoice_account(uuid,uuid,text,timestamptz,uuid,date,date,text,text,text,jsonb,text,boolean,text,numeric,text) TO authenticated;
