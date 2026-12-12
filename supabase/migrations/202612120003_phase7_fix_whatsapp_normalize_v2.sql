-- Phase 7 fix: normalize_whatsapp_number should trim input first AND remove spaces.
--
-- The normalize_whatsapp_number function was not removing spaces from the
-- returned value, only from the validation check.

create or replace function public.normalize_whatsapp_number(p_number text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_number is null then null
    when regexp_replace(trim(p_number), '\s', '', 'g') ~ '^\+?[1-9]\d{6,14}$'
      then regexp_replace(regexp_replace(trim(p_number), '\s', '', 'g'), '^0', '+', 'g')
    else null
  end;
$$;

revoke execute on function public.normalize_whatsapp_number(text) from public;
grant execute on function public.normalize_whatsapp_number(text) to authenticated;