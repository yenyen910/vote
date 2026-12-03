begin;
create table public.teams (
 id uuid primary key default gen_random_uuid(),
 name text not null unique check (length(btrim(name)) > 0),
 created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
revoke all on public.teams from public, anon, authenticated;
alter table public.users add column team_id uuid references public.teams(id) on delete restrict;
alter table public.users add column is_active boolean not null default true;
alter table public.users drop constraint users_role_check;
alter table public.users add constraint users_role_check check (role in ('admin','leader','member'));
alter table public.users add constraint users_leader_team_check check (role <> 'leader' or team_id is not null);
create index users_team_idx on public.users(team_id);
commit;
