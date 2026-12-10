-- Forward-only correction: attach the existing moderation-state guard.
-- This migration does not change the guard function or any public role grants.

do $attach_moderation_trigger$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgrelid = 'public.shops'::regclass
      and tgname = 'shops_prevent_admin_state_misuse'
      and not tgisinternal
  ) then
    execute 'create trigger shops_prevent_admin_state_misuse '
      || 'before update of status on public.shops '
      || 'for each row execute function public.shops_prevent_admin_state_misuse()';
  end if;
end;
$attach_moderation_trigger$;
