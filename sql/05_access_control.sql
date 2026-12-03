begin;
create or replace function public._auth(p_code text) returns public.users
language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.users;
begin
 select * into u from public.users where code = upper(trim(p_code)) and is_active;
 if not found then raise exception 'INVALID_CODE'; end if;
 return u;
end $$;
create or replace function public.team_login(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.users;
begin
 u := public._auth(p_code);
 return jsonb_build_object('name',u.name,'role',u.role,'team_id',u.team_id);
end $$;
revoke execute on function public._auth(text), public.team_login(text) from public, anon, authenticated;
grant execute on function public.team_login(text) to anon, authenticated;
commit;
