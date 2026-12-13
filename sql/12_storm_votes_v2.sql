begin;

drop function if exists public.complete_personal_account_with_storm(text, uuid);

alter table public.users
  add column if not exists is_reviewer boolean not null default false;

create table if not exists public.storm_windows (
  id uuid primary key default gen_random_uuid(),
  start_at timestamptz not null,
  duration_hours integer not null check (duration_hours > 0),
  end_at timestamptz generated always as (
    start_at + duration_hours * interval '1 hour'
  ) stored,
  multiplier integer not null check (multiplier in (2, 3, 5)),
  enabled boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists storm_windows_active_range_idx
  on public.storm_windows (start_at, end_at) where enabled;

create table if not exists public.storm_category_settings (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.teams(id) on delete cascade,
  user_id uuid references public.users(id) on delete cascade,
  categories text[] not null default array['artist', 'fandom', 'fanmeeting']::text[],
  updated_at timestamptz not null default now(),
  constraint storm_category_settings_scope_check
    check ((team_id is null) <> (user_id is null)),
  constraint storm_category_settings_categories_check
    check (
      cardinality(categories) > 0
      and categories <@ array['artist', 'fandom', 'fanmeeting']::text[]
    )
);

create unique index if not exists storm_category_settings_team_idx
  on public.storm_category_settings (team_id) where team_id is not null;
create unique index if not exists storm_category_settings_user_idx
  on public.storm_category_settings (user_id) where user_id is not null;

create table if not exists public.storm_assignment_categories (
  assignment_id uuid primary key references public.assignments(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  completed_at timestamptz not null,
  categories text[] not null,
  constraint storm_assignment_categories_check
    check (
      cardinality(categories) > 0
      and categories <@ array['artist', 'fandom', 'fanmeeting']::text[]
    )
);

create index if not exists storm_assignment_categories_completed_idx
  on public.storm_assignment_categories (completed_at);
create index if not exists storm_assignment_categories_team_idx
  on public.storm_assignment_categories (team_id, completed_at);

alter table public.storm_windows enable row level security;
alter table public.storm_category_settings enable row level security;
alter table public.storm_assignment_categories enable row level security;
revoke all on public.storm_windows, public.storm_category_settings,
  public.storm_assignment_categories from public, anon, authenticated;

create or replace function public.snapshot_storm_assignment_categories()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user public.users;
  v_categories text[];
begin
  if new.status <> 'done' or old.status = 'done' then
    return new;
  end if;

  select * into v_user from public.users where id = new.user_id;
  if not found then
    return new;
  end if;

  if v_user.role = 'admin' then
    select categories into v_categories
      from public.storm_category_settings
      where user_id = v_user.id;
  elsif v_user.team_id is not null then
    select categories into v_categories
      from public.storm_category_settings
      where team_id = v_user.team_id;
  end if;

  insert into public.storm_assignment_categories (
    assignment_id, user_id, team_id, completed_at, categories
  ) values (
    new.id,
    v_user.id,
    v_user.team_id,
    coalesce(new.completed_at, now()),
    coalesce(v_categories, array['artist', 'fandom', 'fanmeeting']::text[])
  )
  on conflict (assignment_id) do update
    set user_id = excluded.user_id,
        team_id = excluded.team_id,
        completed_at = excluded.completed_at,
        categories = excluded.categories;

  return new;
end;
$$;

drop trigger if exists assignments_snapshot_storm_categories on public.assignments;
create trigger assignments_snapshot_storm_categories
after update of status on public.assignments
for each row
execute function public.snapshot_storm_assignment_categories();

create or replace function public.get_storm_category_selection(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user public.users;
  v_scope text;
  v_can_edit boolean;
  v_categories text[];
begin
  v_user := public._auth(p_code);
  if v_user.role = 'admin' then
    v_scope := 'user';
    v_can_edit := true;
    select categories into v_categories
      from public.storm_category_settings where user_id = v_user.id;
  else
    v_scope := 'team';
    v_can_edit := v_user.is_reviewer;
    if v_user.team_id is not null then
      select categories into v_categories
        from public.storm_category_settings where team_id = v_user.team_id;
    end if;
  end if;

  return jsonb_build_object(
    'scope', v_scope,
    'can_edit', v_can_edit,
    'categories', to_jsonb(coalesce(v_categories, array['artist', 'fandom', 'fanmeeting']::text[]))
  );
end;
$$;

create or replace function public.set_storm_category_selection(
  p_code text,
  p_categories text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user public.users;
  v_categories text[];
begin
  v_user := public._auth(p_code);

  select coalesce(array_agg(category order by category), array[]::text[])
    into v_categories
    from (
      select distinct category
      from unnest(coalesce(p_categories, array[]::text[])) as category
      where category = any(array['artist', 'fandom', 'fanmeeting']::text[])
    ) selected;

  if cardinality(v_categories) = 0 then
    raise exception 'INVALID_STORM_CATEGORIES';
  end if;

  if v_user.role = 'admin' then
    insert into public.storm_category_settings (user_id, categories, updated_at)
    values (v_user.id, v_categories, now())
    on conflict (user_id) where user_id is not null
    do update set categories = excluded.categories, updated_at = excluded.updated_at;
    v_categories := (
      select categories from public.storm_category_settings where user_id = v_user.id
    );
  elsif v_user.is_reviewer and v_user.team_id is not null then
    insert into public.storm_category_settings (team_id, categories, updated_at)
    values (v_user.team_id, v_categories, now())
    on conflict (team_id) where team_id is not null
    do update set categories = excluded.categories, updated_at = excluded.updated_at;
    v_categories := (
      select categories from public.storm_category_settings where team_id = v_user.team_id
    );
  else
    raise exception 'FORBIDDEN';
  end if;

  perform public._notify('storm_category_settings');
  return jsonb_build_object('categories', to_jsonb(v_categories));
end;
$$;

create or replace function public.get_storm_category_breakdown(
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_multiplier integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_artist bigint;
  v_fandom bigint;
  v_fanmeeting bigint;
  v_multiplier integer := greatest(1, coalesce(p_multiplier, 1));
begin
  with completed_categories as (
    select s.categories
    from public.assignments a
    join public.storm_assignment_categories s on s.assignment_id = a.id
    where a.status = 'done'
      and s.completed_at >= p_start_at
      and s.completed_at < p_end_at
  )
  select
    count(*) filter (where 'artist' = any(categories)),
    count(*) filter (where 'fandom' = any(categories)),
    count(*) filter (where 'fanmeeting' = any(categories))
  into v_artist, v_fandom, v_fanmeeting
  from completed_categories;

  return jsonb_build_object(
    'artist', jsonb_build_object(
      'key', 'artist', 'label', 'Artist', 'base', v_artist,
      'bonus', v_artist * (v_multiplier - 1), 'total', v_artist * v_multiplier
    ),
    'fandom', jsonb_build_object(
      'key', 'fandom', 'label', 'Fandom', 'base', v_fandom,
      'bonus', v_fandom * (v_multiplier - 1), 'total', v_fandom * v_multiplier
    ),
    'fanmeeting', jsonb_build_object(
      'key', 'fanmeeting', 'label', 'Fanmeeting', 'base', v_fanmeeting,
      'bonus', v_fanmeeting * (v_multiplier - 1), 'total', v_fanmeeting * v_multiplier
    )
  );
end;
$$;

create or replace function public.get_storm_status_v2()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_storm public.storm_windows;
  v_running boolean;
  v_categories jsonb;
begin
  select * into v_storm
    from public.storm_windows
    where enabled and end_at > now()
    order by
      case when start_at <= now() then 0 else 1 end,
      case when start_at <= now() then start_at end desc,
      start_at asc
    limit 1;

  if not found then
    return jsonb_build_object(
      'has_storm', false,
      'is_running', false,
      'storm_id', null,
      'start_at', null,
      'end_at', null,
      'duration_hours', null,
      'multiplier', null,
      'categories', jsonb_build_object(
        'artist', jsonb_build_object('key', 'artist', 'label', 'Artist', 'base', 0, 'bonus', 0, 'total', 0),
        'fandom', jsonb_build_object('key', 'fandom', 'label', 'Fandom', 'base', 0, 'bonus', 0, 'total', 0),
        'fanmeeting', jsonb_build_object('key', 'fanmeeting', 'label', 'Fanmeeting', 'base', 0, 'bonus', 0, 'total', 0)
      )
    );
  end if;

  v_running := now() >= v_storm.start_at and now() < v_storm.end_at;
  v_categories := public.get_storm_category_breakdown(
    v_storm.start_at, v_storm.end_at, v_storm.multiplier
  );

  return jsonb_build_object(
    'has_storm', true,
    'is_running', v_running,
    'storm_id', v_storm.id,
    'start_at', v_storm.start_at,
    'end_at', v_storm.end_at,
    'duration_hours', v_storm.duration_hours,
    'multiplier', v_storm.multiplier,
    'categories', v_categories
  );
end;
$$;

create or replace function public.admin_create_storm_window(
  p_code text,
  p_start_at timestamptz,
  p_duration_hours integer,
  p_multiplier integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin public.users;
  v_storm public.storm_windows;
begin
  v_admin := public._admin(p_code);
  if p_start_at is null or p_duration_hours is null or p_duration_hours <= 0 then
    raise exception 'INVALID_STORM_WINDOW';
  end if;
  if p_multiplier not in (2, 3, 5) then
    raise exception 'INVALID_STORM_MULTIPLIER';
  end if;

  insert into public.storm_windows (start_at, duration_hours, multiplier, created_by)
  values (p_start_at, p_duration_hours, p_multiplier, v_admin.id)
  returning * into v_storm;

  perform public._notify('storm_events');
  return jsonb_build_object(
    'id', v_storm.id,
    'start_at', v_storm.start_at,
    'end_at', v_storm.end_at,
    'duration_hours', v_storm.duration_hours,
    'multiplier', v_storm.multiplier,
    'enabled', v_storm.enabled
  );
end;
$$;

create or replace function public.admin_update_storm_event(
  p_code text,
  p_storm_id uuid,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._admin(p_code);
  update public.storm_windows
    set enabled = p_is_active
    where id = p_storm_id;
  if not found then
    raise exception 'STORM_NOT_FOUND';
  end if;
  perform public._notify('storm_events');
end;
$$;

create or replace function public.admin_delete_storm_event(
  p_code text,
  p_storm_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._admin(p_code);
  delete from public.storm_windows where id = p_storm_id;
  if not found then
    raise exception 'STORM_NOT_FOUND';
  end if;
  perform public._notify('storm_events');
end;
$$;

create or replace function public.admin_storm_history(
  p_code text,
  p_limit integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_history jsonb;
begin
  perform public._admin(p_code);
  select coalesce(jsonb_agg(to_jsonb(history_row) order by history_row.start_at desc), '[]'::jsonb)
    into v_history
    from (
      select
        w.id,
        w.start_at,
        w.end_at,
        w.duration_hours,
        w.multiplier,
        w.enabled,
        case
          when now() < w.start_at then 'upcoming'
          when w.enabled and now() < w.end_at then 'active'
          else 'ended'
        end as status,
        public.get_storm_category_breakdown(w.start_at, w.end_at, w.multiplier) as categories
      from public.storm_windows w
      order by w.start_at desc
      limit greatest(1, least(coalesce(p_limit, 30), 200))
    ) history_row;
  return v_history;
end;
$$;

create or replace function public.admin_storm_vote_logs_v2(
  p_code text,
  p_storm_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_logs jsonb;
begin
  perform public._admin(p_code);
  select coalesce(jsonb_agg(jsonb_build_object(
      'assignment_id', a.id,
      'member_id', u.id,
      'member_name', u.name,
      'completed_at', s.completed_at,
      'categories', s.categories
    ) order by s.completed_at desc), '[]'::jsonb)
    into v_logs
    from public.assignments a
    join public.users u on u.id = a.user_id
    join public.storm_assignment_categories s on s.assignment_id = a.id
    left join public.storm_windows w on w.id = p_storm_id
    where a.status = 'done'
      and (
        p_storm_id is null
        or (s.completed_at >= w.start_at and s.completed_at < w.end_at)
      );
  return v_logs;
end;
$$;

create or replace function public.login(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user public.users;
begin
  v_user := public._auth(p_code);
  return jsonb_build_object(
    'name', v_user.name,
    'zalo', v_user.zalo,
    'email', v_user.email,
    'thread', v_user.thread,
    'role', v_user.role,
    'is_reviewer', v_user.is_reviewer,
    'team_id', v_user.team_id
  );
end;
$$;

revoke execute on function public.snapshot_storm_assignment_categories(),
  public.get_storm_category_breakdown(timestamptz, timestamptz, integer)
  from public, anon, authenticated;
revoke execute on function public.get_storm_category_selection(text),
  public.set_storm_category_selection(text, text[]),
  public.get_storm_status_v2(),
  public.admin_create_storm_window(text, timestamptz, integer, integer),
  public.admin_update_storm_event(text, uuid, boolean),
  public.admin_delete_storm_event(text, uuid),
  public.admin_storm_history(text, integer),
  public.admin_storm_vote_logs_v2(text, uuid),
  public.login(text)
  from public, anon, authenticated;
grant execute on function public.get_storm_category_selection(text),
  public.set_storm_category_selection(text, text[]),
  public.get_storm_status_v2(),
  public.admin_create_storm_window(text, timestamptz, integer, integer),
  public.admin_update_storm_event(text, uuid, boolean),
  public.admin_delete_storm_event(text, uuid),
  public.admin_storm_history(text, integer),
  public.admin_storm_vote_logs_v2(text, uuid),
  public.login(text)
  to anon, authenticated;

commit;
