-- 03_admin_functions.sql : hàm chỉ admin dùng được + phân quyền execute

-- Dọn hàm của bản cũ (content) và hàm đổi kiểu trả về
drop function if exists admin_list_contents(text), admin_import_contents(text, jsonb),
  admin_update_content(text, uuid, jsonb), admin_delete_content(text, uuid);
drop function if exists admin_import_accounts(text, jsonb);

-- ===== Member =====

create or replace function admin_list_users(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  return coalesce((select jsonb_agg(jsonb_build_object(
           'id', id, 'code', code, 'name', name, 'zalo', zalo, 'email', email,
           'thread', thread, 'role', role,
           'mail_status', mail_status, 'mail_sent_at', mail_sent_at) order by created_at)
         from users), '[]'::jsonb);
end $$;

-- Thêm member/admin (1 người hoặc cả file CSV). Tự tạo mã code.
-- p_rows: [{name, zalo, email, thread, role}]
-- Trả về: {created:[{id,code,name,email,zalo}], errors:[{name,error}]}
create or replace function admin_import_users(p_code text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare r jsonb; c text; new_id uuid; created jsonb := '[]'; errors jsonb := '[]';
begin
  perform _admin(p_code);
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if coalesce(trim(r->>'name'), '') = '' then raise exception 'Thiếu tên'; end if;
      if coalesce(nullif(r->>'role',''), 'member') not in ('member','admin') then raise exception 'Role không hợp lệ'; end if;
      if nullif(r->>'email','') is not null
         and exists (select 1 from users where lower(email) = lower(r->>'email')) then
        raise exception 'Trùng email';
      end if;
      c := gen_code();
      insert into users(code, name, zalo, email, thread, role)
      values (c, trim(r->>'name'), nullif(r->>'zalo',''), nullif(r->>'email',''), nullif(r->>'thread',''),
              coalesce(nullif(r->>'role',''), 'member'))
      returning id into new_id;
      created := created || jsonb_build_object('id', new_id, 'code', c, 'name', trim(r->>'name'),
                                               'email', nullif(r->>'email',''), 'zalo', nullif(r->>'zalo',''));
    exception when others then
      errors := errors || jsonb_build_object('name', r->>'name', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', created, 'errors', errors);
end $$;

create or replace function admin_delete_user(p_code text, p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me users;
begin
  me := _admin(p_code);
  if me.id = p_user_id then raise exception 'SELF_DELETE'; end if;
  delete from users where id = p_user_id;  -- account đang giữ tự được trả về kho (assignments xóa theo)
end $$;

-- ===== Account (fb / gmail) =====

-- state: free (sẵn sàng) | assigned (đang có người làm) | cooldown (đang đếm ngược) | off (admin khóa/vô hiệu)
create or replace function admin_list_accounts(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', acc.id, 'type', acc.type, 'identifier', acc.identifier, 'secret_ref', acc.secret_ref,
      'status', acc.status, 'cooldown_hours', acc.cooldown_hours, 'available_at', acc.available_at,
      'assigned_to', u.name,
      'state', case when a.id is not null then 'assigned'
                    when acc.status <> 'available' then 'off'
                    when acc.available_at > now() then 'cooldown'
                    else 'free' end
    ) order by acc.created_at)
    from accounts acc
    left join assignments a on a.account_id = acc.id and a.status = 'assigned'
    left join users u on u.id = a.user_id), '[]'::jsonb);
end $$;

-- Thêm account (1 hoặc nhiều dòng CSV). p_rows: [{type, identifier, secret_ref, cooldown_hours}]
-- Để trống cooldown_hours => dùng mặc định trong settings. Dòng lỗi (trùng identifier...) được bỏ qua và báo lại.
-- Trả về: {created: số dòng, errors: [{identifier, error}]}
create or replace function admin_import_accounts(p_code text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; def int; n int := 0; errors jsonb := '[]';
begin
  perform _admin(p_code);
  select coalesce(nullif(value, '')::int, 1) into def from settings where key = 'default_cooldown_hours';
  def := coalesce(def, 1);

  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if coalesce(trim(r->>'identifier'), '') = '' then raise exception 'Thiếu identifier'; end if;
      insert into accounts(type, identifier, secret_ref, cooldown_hours)
      values (coalesce(nullif(trim(r->>'type'), ''), 'fb'), trim(r->>'identifier'),
              nullif(r->>'secret_ref', ''), coalesce(nullif(r->>'cooldown_hours', '')::int, def));
      n := n + 1;
    exception
      when unique_violation then errors := errors || jsonb_build_object('identifier', r->>'identifier', 'error', 'Trùng identifier');
      when others then errors := errors || jsonb_build_object('identifier', r->>'identifier', 'error', sqlerrm);
    end;
  end loop;
  perform _notify('accounts');
  return jsonb_build_object('created', n, 'errors', errors);
end $$;

-- Sửa account. p_row: các field cần đổi. reset_cooldown = true => cho dùng lại ngay (bỏ đếm ngược)
create or replace function admin_update_account(p_code text, p_id uuid, p_row jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  update accounts set
    type           = coalesce(nullif(p_row->>'type', ''), type),
    identifier     = coalesce(nullif(trim(p_row->>'identifier'), ''), identifier),
    secret_ref     = case when p_row ? 'secret_ref' then nullif(p_row->>'secret_ref', '') else secret_ref end,
    status         = coalesce(nullif(p_row->>'status', ''), status),
    cooldown_hours = coalesce(nullif(p_row->>'cooldown_hours', '')::int, cooldown_hours),
    available_at   = case when coalesce((p_row->>'reset_cooldown')::boolean, false) then now() else available_at end
  where id = p_id;
  perform _notify('accounts');
exception when unique_violation then
  raise exception 'DUPLICATE_IDENTIFIER';
end $$;

-- Xóa account: người đang giữ nhận account khác; lịch sử done vẫn giữ để BXH không mất điểm
create or replace function admin_delete_account(p_code text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  delete from assignments where account_id = p_id and status = 'assigned';
  delete from accounts where id = p_id;
  perform _notify('accounts');
end $$;

-- ===== Cài đặt =====
create or replace function admin_get_settings(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  return coalesce((select jsonb_object_agg(key, value) from settings), '{}'::jsonb);
end $$;

create or replace function admin_set_setting(p_code text, p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _admin(p_code);
  if p_key not in ('default_cooldown_hours','main_leaderboard_url') then
    raise exception 'INVALID_SETTING';
  end if;
  if p_key = 'default_cooldown_hours' and p_value !~ '^[0-9]+$' then
    raise exception 'INVALID_SETTING';
  end if;
  insert into settings(key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;

-- ===== Phân quyền execute =====
-- Hàm nội bộ: web không được gọi
revoke execute on function gen_code(), _auth(text), _admin(text), _fill(uuid), _my_accounts(uuid), _notify(text)
  from public, anon, authenticated;

-- Hàm web được gọi (bên trong đã tự kiểm tra mã code / quyền admin)
grant execute on function
  login(text), get_my_accounts(text), complete_account(text, uuid),
  leaderboard_mini(text), get_main_leaderboard_url(text),
  admin_list_users(text), admin_import_users(text, jsonb), admin_delete_user(text, uuid),
  admin_list_accounts(text), admin_import_accounts(text, jsonb),
  admin_update_account(text, uuid, jsonb), admin_delete_account(text, uuid),
  admin_get_settings(text), admin_set_setting(text, text, text)
to anon, authenticated;
