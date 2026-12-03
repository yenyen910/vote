-- 01_schema.sql : bảng dữ liệu + chặn truy cập trực tiếp (chạy lại nhiều lần an toàn)
create extension if not exists pgcrypto with schema extensions;

-- Nâng cấp từ bản "content" cũ: bảng assignments cũ (có content_id) không tương thích nên tạo lại
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'assignments' and column_name = 'content_id') then
    drop table assignments cascade;
  end if;
end $$;
drop table if exists contents cascade;

create table if not exists users (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  name         text not null,
  zalo         text,
  email        text,
  thread       text,
  role         text not null default 'member' check (role in ('member','leader','admin')),
  created_at   timestamptz not null default now(),
  mail_status  text check (mail_status in ('sent','error')),  -- trạng thái gửi mã qua email
  mail_sent_at timestamptz
);
alter table users add column if not exists mail_status text check (mail_status in ('sent','error'));
alter table users add column if not exists mail_sent_at timestamptz;

create table if not exists accounts (
  id             uuid primary key default gen_random_uuid(),
  type           text not null check (type in ('fb', 'gmail')),
  identifier     text not null unique,
  secret_ref     text,
  status         text not null default 'available',  -- do admin điều khiển: available | locked | disabled
  cooldown_hours int  not null default 1 check (cooldown_hours >= 0),
  available_at   timestamptz not null default now(), -- chỉ được giao khi <= now() (hết đếm ngược)
  created_at     timestamptz not null default now()
);
-- "Đang có người làm" nằm ở bảng assignments, accounts.status không có giá trị 'assigned'
update accounts set status = 'available' where status = 'assigned';
alter table accounts drop constraint if exists accounts_status_check;
alter table accounts add constraint accounts_status_check check (status in ('available', 'locked', 'disabled'));

create table if not exists assignments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  account_id   uuid references accounts(id) on delete set null,  -- xóa account vẫn giữ lịch sử done cho BXH
  status       text not null default 'assigned' check (status in ('assigned', 'done', 'cancelled')),
  assigned_at  timestamptz not null default now(),
  completed_at timestamptz
);
alter table assignments alter column account_id drop not null;
alter table assignments drop constraint if exists assignments_account_id_fkey;
alter table assignments add constraint assignments_account_id_fkey
  foreign key (account_id) references accounts(id) on delete set null;

-- Mỗi account chỉ có 1 người đang giữ tại một thời điểm (chốt chặn cuối khi nhiều người bấm cùng lúc)
create unique index if not exists one_active_per_account
  on assignments (account_id) where status = 'assigned';
create index if not exists idx_assignments_user_status on assignments (user_id, status);
create index if not exists idx_assignments_done on assignments (user_id) where status = 'done';  -- BXH
create index if not exists idx_accounts_available on accounts (available_at, created_at) where status = 'available';

create table if not exists settings (
  key   text primary key,
  value text not null
);
insert into settings(key, value) values
  ('default_cooldown_hours', '1'),
  ('main_leaderboard_url',   '')
on conflict do nothing;
delete from settings where key = 'default_cooldown_days';

-- Bật RLS, không tạo policy => không ai đọc/ghi trực tiếp được.
-- Mọi thao tác đi qua các hàm security definer (02, 03).
alter table users       enable row level security;
alter table accounts    enable row level security;
alter table assignments enable row level security;
alter table settings    enable row level security;
revoke all on users, accounts, assignments, settings from anon, authenticated;
