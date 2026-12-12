-- Phase 7 fix: normalize_whatsapp_number should handle Kenyan numbers correctly.
--
-- Kenyan numbers starting with 07xx, 01xx should be converted to +254...

create or replace function public.normalize_whatsapp_number(p_number text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_number is null then null
    when regexp_replace(trim(p_number), '\s', '', 'g') ~ '^(\+?[1-9]\d{6,14}|0\d{9,14})$'
      then case
        when regexp_replace(trim(p_number), '\s', '', 'g') ~ '^0[17]\d{8}$'
          then '+254' || substr(regexp_replace(trim(p_number), '\s', '', 'g'), 2)
        when regexp_replace(trim(p_number), '\s', '', 'g') ~ '^0\d{9,14}$'
          then '+' || regexp_replace(trim(p_number), '\s', '', 'g')
        else regexp_replace(regexp_replace(trim(p_number), '\s', '', 'g'), '^0', '+', 'g')
      end
    else null
  end;
$$;

revoke execute on function public.normalize_whatsapp_number(text) from public;
grant execute on function public.normalize_whatsapp_number(text) to authenticated;