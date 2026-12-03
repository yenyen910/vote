-- Run on disposable test DB only. Fixtures are rolled back.
begin;
do $$
declare a uuid; b uuid; m uuid; result jsonb;
begin
 insert into public.teams(name) values ('TEST_A_'||gen_random_uuid()) returning id into a;
 insert into public.teams(name) values ('TEST_B_'||gen_random_uuid()) returning id into b;
 insert into public.users(code,name,role,team_id) values ('TESTLEADER_'||upper(a::text),'Test leader','leader',a);
 insert into public.users(code,name,role,team_id) values ('TESTMEMBER_'||upper(b::text),'Test member','member',b) returning id into m;
 result := public.team_members('TESTLEADER_'||upper(a::text),a);
 if result <> '[]'::jsonb then raise exception 'UNEXPECTED_RESULT'; end if;
 begin
  perform public.team_members('TESTLEADER_'||upper(a::text),b);
  raise exception 'TEST_FAILED';
 exception when raise_exception then
  if sqlerrm <> 'FORBIDDEN' then raise; end if;
 end;
 begin
  perform public.team_edit_member('TESTLEADER_'||upper(a::text),m,'Changed',null,null,null);
  raise exception 'TEST_FAILED';
 exception when raise_exception then
  if sqlerrm <> 'FORBIDDEN' then raise; end if;
 end;
end $$;
rollback;
