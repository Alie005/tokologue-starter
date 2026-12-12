-- Phase 7 fix: normalize_whatsapp_number should accept numbers starting with 0.
--
-- The normalize_whatsapp_number function was rejecting valid Kenyan numbers
-- starting with 0 (e.g., 0712345678) because the validation regex required
-- the number to start with + or [1-9], but Kenyan numbers often start with 0.

create or replace function public.normalize_whatsapp_number(p_number text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_number is null then null
    when regexp_replace(trim(p_number), '\s', '', 'g') ~ '^(\+?[1-9]\d{6,14}|0\d{9,14})$'
      then regexp_replace(regexp_replace(trim(p_number), '\s', '', 'g'), '^0', '+', 'g')
    else null
  end;
$$;

revoke execute on function public.normalize_whatsapp_number(text) from public;
grant execute on function public.normalize_whatsapp_number(text) to authenticated;