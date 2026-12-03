-- Run only on an isolated test database after 04–08. Admin-only personnel directory.
begin;
create or replace function public.team_directory(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._admin(p_code);
  return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'role',u.role,'team_id',u.team_id) order by u.name,u.id)
    from public.users u where u.role in ('member','leader')), '[]'::jsonb);
end $$;
revoke execute on function public.team_directory(text) from public, anon, authenticated;
grant execute on function public.team_directory(text) to anon, authenticated;
commit;
