-- Chạy trong Supabase SQL Editor (chạy lại nhiều lần an toàn).
-- 1) Import CSV: báo lỗi khi team / subgroup không khớp danh sách đã tạo
-- 2) Hàm lấy danh sách team + subgroup để web kiểm tra trước ở bản xem trước

-- Thêm thành viên (1 người hoặc file CSV). Hỗ trợ role: member | reviewer | leader | admin
-- Cột CSV: name, zalo, email, role, team (tên), subgroup (tên nhóm nhỏ, thuộc team đó)
create or replace function admin_import_users(p_code text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  r jsonb;
  c text;
  new_id uuid;
  v_role text;
  v_team_id uuid;
  v_sub_id uuid;
  v_team_name text;
  v_sub_name text;
  created jsonb := '[]';
  errors jsonb := '[]';
begin
  perform _admin(p_code);
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if coalesce(trim(r->>'name'), '') = '' then raise exception 'Thiếu tên'; end if;

      v_role := lower(coalesce(nullif(trim(r->>'role'), ''), 'member'));
      if v_role not in ('member', 'reviewer', 'leader', 'admin') then
        raise exception 'Role không hợp lệ (chỉ nhận: member, reviewer, leader, admin)';
      end if;

      if nullif(r->>'email', '') is not null
         and exists (select 1 from users where lower(email) = lower(trim(r->>'email'))) then
        raise exception 'Trùng email';
      end if;

      v_team_name := nullif(trim(coalesce(r->>'team', '')), '');
      v_sub_name  := nullif(trim(coalesce(r->>'subgroup', '')), '');

      -- Team: theo team_id hoặc theo tên. Tên không có trong hệ thống thì báo lỗi (trừ admin: admin không thuộc team)
      v_team_id := nullif(trim(coalesce(r->>'team_id', '')), '')::uuid;
      if v_team_id is null and v_team_name is not null then
        select id into v_team_id from teams where lower(name) = lower(v_team_name) limit 1;
        if v_team_id is null and v_role <> 'admin' then
          raise exception 'Không tìm thấy team "%"', v_team_name;
        end if;
      end if;

      -- Subgroup: theo subgroup_id hoặc theo tên, bắt buộc thuộc đúng team của dòng đó
      v_sub_id := nullif(trim(coalesce(r->>'subgroup_id', '')), '')::uuid;
      if v_sub_id is null and v_sub_name is not null and v_role <> 'admin' then
        if v_team_id is null then raise exception 'Có subgroup thì phải điền team'; end if;
        select id into v_sub_id from subgroups
         where team_id = v_team_id and lower(name) = lower(v_sub_name) limit 1;
        if v_sub_id is null then
          raise exception 'Không tìm thấy subgroup "%" trong team "%"', v_sub_name, v_team_name;
        end if;
      end if;

      c := gen_code();
      insert into users(code, name, zalo, email, thread, role, is_reviewer, team_id, subgroup_id)
      values (
        c,
        trim(r->>'name'),
        nullif(trim(r->>'zalo'), ''),
        nullif(trim(r->>'email'), ''),
        nullif(trim(r->>'thread'), ''),
        v_role,
        (v_role = 'reviewer' or coalesce((r->>'is_reviewer')::boolean, false)),
        case when v_role = 'admin' then null else v_team_id end,
        case when v_role = 'admin' then null else v_sub_id end
      )
      returning id into new_id;

      created := created || jsonb_build_object(
        'id', new_id,
        'code', c,
        'name', trim(r->>'name'),
        'email', nullif(trim(r->>'email'), ''),
        'zalo', nullif(trim(r->>'zalo'), '')
      );
    exception when others then
      errors := errors || jsonb_build_object('name', r->>'name', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', created, 'errors', errors);
end $$;

-- Danh sách tên team và subgroup để web kiểm tra CSV trước khi nhập.
-- Trả về: { teams: ["M1", ...], subgroups: [{ team: "M1", subgroup: "Nhóm A" }, ...] }
-- Admin thấy tất cả; leader chỉ thấy team của mình.
create or replace function admin_list_subgroup_names(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare actor users;
begin
  actor := _leader_or_admin(p_code);
  return jsonb_build_object(
    'teams', coalesce((select jsonb_agg(t.name order by t.name) from teams t
                        where actor.role = 'admin' or t.id = actor.team_id), '[]'::jsonb),
    'subgroups', coalesce((select jsonb_agg(jsonb_build_object('team', t.name, 'subgroup', sg.name) order by t.name, sg.name)
                            from subgroups sg join teams t on t.id = sg.team_id
                            where actor.role = 'admin' or t.id = actor.team_id), '[]'::jsonb));
end $$;

grant execute on function admin_list_subgroup_names(text) to anon, authenticated;
