begin;
create function public.team_create(p_code text,p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
 perform public._admin(p_code);
 insert into public.teams(name) values (btrim(p_name)) returning id into v_id;
 return v_id;
end $$;
create function public.team_list(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
 perform public._admin(p_code);
 return coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from public.teams t),'[]'::jsonb);
end $$;
create function public.team_set_membership(p_code text,p_user_id uuid,p_team_id uuid,p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
 perform public._admin(p_code);
 if p_role is null or p_role not in ('member','leader') then raise exception 'INVALID_ROLE'; end if;
 update public.users set team_id=p_team_id,role=p_role where id=p_user_id and role in ('member','leader');
 if not found then raise exception 'INVALID_TARGET'; end if;
end $$;
revoke execute on function public.team_create(text,text),public.team_list(text),public.team_set_membership(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.team_create(text,text),public.team_list(text),public.team_set_membership(text,uuid,uuid,text) to anon,authenticated;
commit;
