begin;
create function public.team_members(p_code text,p_team_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.users;
begin
 u := public._auth(p_code);
 if u.role <> 'admin' and (u.role <> 'leader' or u.team_id is null or u.team_id is distinct from p_team_id) then raise exception 'FORBIDDEN'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'email',m.email,'zalo',m.zalo,'thread',m.thread,'is_active',m.is_active) order by m.name) from public.users m where m.role='member' and m.team_id is not distinct from p_team_id),'[]'::jsonb);
end $$;
create function public.team_edit_member(p_code text,p_user_id uuid,p_name text,p_email text,p_zalo text,p_thread text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u public.users;
begin
 u := public._auth(p_code);
 if u.role not in ('admin','leader') or (u.role='leader' and u.team_id is null) then raise exception 'FORBIDDEN'; end if;
 if coalesce(btrim(p_name),'')='' then raise exception 'INVALID_NAME'; end if;
 update public.users m set name=btrim(p_name),email=nullif(btrim(p_email),''),zalo=nullif(btrim(p_zalo),''),thread=nullif(btrim(p_thread),'') where m.id=p_user_id and m.role='member' and (u.role='admin' or m.team_id=u.team_id);
 if not found then raise exception 'FORBIDDEN'; end if;
end $$;
revoke execute on function public.team_members(text,uuid),public.team_edit_member(text,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.team_members(text,uuid),public.team_edit_member(text,uuid,text,text,text,text) to anon,authenticated;
commit;
