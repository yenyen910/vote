-- 02_member_functions.sql : hàm nội bộ (_*) + hàm member gọi từ web

-- Dọn hàm của bản "content" cũ (nếu có)
drop function if exists _my_contents(uuid), get_my_contents(text), complete_content(text, uuid);

-- ===== Nội bộ =====

-- Tạo mã code 8 ký tự, bỏ 0/O/1/I/L cho dễ đọc
create or replace function gen_code() returns text
language plpgsql set search_path = public, extensions as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- đúng 32 ký tự
  c text; i int;
begin
  loop
    c := '';
    for i in 1..8 loop
      c := c || substr(chars, 1 + get_byte(gen_random_bytes(1), 0) % 32, 1);
    end loop;
    exit when not exists (select 1 from users where code = c);
  end loop;
  return c;
end $$;

-- Kiểm tra mã, trả về user
create or replace function _auth(p_code text) returns users
language plpgsql security definer set search_path = public as $$
declare u users;
begin
  select * into u from users where code = upper(trim(p_code));
  if not found then raise exception 'INVALID_CODE'; end if;
  return u;
end $$;

-- Kiểm tra mã + bắt buộc là admin
create or replace function _admin(p_code text) returns users
language plpgsql security definer set search_path = public as $$
declare u users;
begin
  u := _auth(p_code);
  if u.role <> 'admin' then raise exception 'FORBIDDEN'; end if;
  return u;
end $$;

-- Bổ sung cho đủ 3 account đang làm.
-- SKIP LOCKED: người bấm sau bỏ qua account người khác đang lấy. ON CONFLICT: nếu vẫn bị tranh mất
-- (người kia vừa lưu xong) thì thử lại với account khác, chỉ dừng khi kho thật sự hết.
create or replace function _fill(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare need int; seen int; tries int := 0;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));  -- chống bấm đúp của cùng 1 người
  loop
    select 3 - count(*) into need from assignments where user_id = p_user and status = 'assigned';
    exit when need <= 0;

    with cand as (
      select acc.id from accounts acc
      where acc.status = 'available'
        and acc.available_at <= now()
        and not exists (select 1 from assignments a where a.account_id = acc.id and a.status = 'assigned')
      order by acc.available_at, acc.created_at     -- account nghỉ lâu nhất được giao trước
      limit need
      for update of acc skip locked
    ), ins as (
      insert into assignments(account_id, user_id)
      select id, p_user from cand
      on conflict (account_id) where status = 'assigned' do nothing
      returning 1
    )
    select count(*) into seen from cand;

    tries := tries + 1;
    exit when seen = 0 or tries >= 10;  -- seen = 0: không còn account nào để giao
  end loop;
end $$;

-- Danh sách account đang làm của 1 user (dạng json)
create or replace function _my_accounts(p_user uuid) returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', acc.id, 'type', acc.type, 'identifier', acc.identifier,
           'secret_ref', acc.secret_ref, 'assigned_at', a.assigned_at
         ) order by a.assigned_at), '[]'::jsonb)
  from assignments a join accounts acc on acc.id = a.account_id
  where a.user_id = p_user and a.status = 'assigned';
$$;

-- Báo cho các trình duyệt đang mở là dữ liệu vừa đổi (Supabase Realtime Broadcast).
-- Realtime chưa bật/lỗi thì bỏ qua, web vẫn tự làm mới bằng polling.
create or replace function _notify(p_event text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform realtime.send(jsonb_build_object('at', now()), p_event, 'board', false);
exception when others then
  null;
end $$;

-- ===== Member gọi từ web =====

-- Đăng nhập
create or replace function login(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u users;
begin
  u := _auth(p_code);
  return jsonb_build_object('name', u.name, 'zalo', u.zalo, 'email', u.email,
                            'thread', u.thread, 'role', u.role);
end $$;

-- Lấy 3 account của mình (tự bổ sung nếu thiếu)
create or replace function get_my_accounts(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u users;
begin
  u := _auth(p_code);
  perform _fill(u.id);
  return _my_accounts(u.id);
end $$;

-- Bấm Done: account vào đếm ngược cooldown_hours, tự lấy account mới cho đủ 3
create or replace function complete_account(p_code text, p_account_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u users;
begin
  u := _auth(p_code);
  update assignments set status = 'done', completed_at = now()
   where account_id = p_account_id and user_id = u.id and status = 'assigned';
  if not found then raise exception 'NOT_YOUR_ACCOUNT'; end if;

  update accounts set available_at = now() + make_interval(hours => cooldown_hours)
   where id = p_account_id;

  perform _fill(u.id);
  return _my_accounts(u.id);
end $$;

-- BXH nhỏ: top 10 theo số lượt done (is_me = chính người đang xem)
create or replace function leaderboard_mini(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me users;
begin
  me := _auth(p_code);
  return coalesce((
    select jsonb_agg(t) from (
      select u.name, count(*) as done_count, (u.id = me.id) as is_me
      from assignments a join users u on u.id = a.user_id
      where a.status = 'done'
      group by u.id, u.name
      order by done_count desc, u.name
      limit 10
    ) t), '[]'::jsonb);
end $$;

-- URL API của BXH chính (web khác)
create or replace function get_main_leaderboard_url(p_code text) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform _auth(p_code);
  return coalesce((select value from settings where key = 'main_leaderboard_url'), '');
end $$;
