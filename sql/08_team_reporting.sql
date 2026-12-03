-- Personnel headcount only; no voting or account activity metrics.
begin;
create function public.team_headcount(p_code text,p_team_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare members jsonb;
begin
 members := public.team_members(p_code,p_team_id);
 return jsonb_build_object('total',jsonb_array_length(members),'active',(select count(*) from jsonb_array_elements(members) m where (m->>'is_active')::boolean));
end $$;
revoke execute on function public.team_headcount(text,uuid) from public,anon,authenticated;
grant execute on function public.team_headcount(text,uuid) to anon,authenticated;
commit;
