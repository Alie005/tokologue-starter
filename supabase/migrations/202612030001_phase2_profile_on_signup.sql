create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke execute on function public.handle_new_user()
from public, anon, authenticated;

create trigger auth_users_create_profile
  after insert on auth.users
  for each row
  execute function public.handle_new_user();