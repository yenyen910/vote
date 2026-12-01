# Bảng tin chung cư

Web giao tài khoản (Facebook / Gmail) cho ~500 thành viên: đăng nhập bằng mã, mỗi người nhận 3 tài khoản không trùng, Copy nhanh, Done, đếm ngược theo giờ (mặc định 1 giờ, chỉnh được từng tài khoản), bảng xếp hạng. Vite + vanilla JS + Supabase.

## 1. Cài đặt Supabase
1. SQL Editor: chạy lần lượt `sql/01_schema.sql`, `02_member_functions.sql`, `03_admin_functions.sql` (chạy lại nhiều lần an toàn). Nâng cấp từ bản cũ: file 01 tự bỏ bảng `contents` và bảng `assignments` kiểu cũ (dữ liệu content thử sẽ mất), bảng `users` và `accounts` được giữ nguyên.
2. Tạo admin đầu tiên (đổi mã ngay sau khi đăng nhập được):
   ```sql
   insert into users(code, name, role) values ('ADMIN123', 'Tên bạn', 'admin');
   ```
3. Thêm admin khác hoặc member: đăng nhập admin → tab **Thành viên**.

## 2. Chạy thử trên máy
```bash
cp .env.example .env   # điền VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

## 3. Đẩy lên GitHub và deploy Vercel
```bash
git init && git add . && git commit -m "Bảng tin chung cư"
git branch -M main
git remote add origin https://github.com/<tai-khoan>/<ten-repo>.git
git push -u origin main
```
Vercel → **Add New → Project** → chọn repo (tự nhận Vite). Mục **Environment Variables** thêm:

| Tên | Giá trị |
|---|---|
| `VITE_SUPABASE_URL` | URL project Supabase |
| `VITE_SUPABASE_ANON_KEY` | anon key |
| `VITE_REALTIME` | `off` nếu dùng Supabase Free (xem mục 5), bỏ trống nếu Pro |

Bấm **Deploy**. Mỗi lần `git push` Vercel tự deploy lại.

## 4. Gửi mã qua email (tùy chọn)
Dùng Supabase Edge Function + [Resend](https://resend.com).
1. Resend: xác thực domain của bạn, lấy API key. (Không có domain thì chỉ gửi thử được cho chính email đăng ký Resend.)
2. Cài [Supabase CLI](https://supabase.com/docs/guides/cli), rồi:
   ```bash
   supabase login
   supabase link --project-ref <project-ref>
   supabase secrets set RESEND_API_KEY=re_xxx MAIL_FROM="Bảng tin <noreply@domain-cua-ban.com>" SITE_URL=https://ten-ban.vercel.app
   supabase functions deploy send-codes
   ```
3. Admin → tab **Thành viên** → chọn người nhận → **Gửi mã**. Có trạng thái đã gửi/lỗi từng người, gửi lại được.

Gói miễn phí của dịch vụ gửi mail giới hạn số email mỗi ngày/tháng, kiểm tra hạn mức hiện tại của Resend trước khi gửi 500 mail. Dự phòng: **Xuất kèm mã** (CSV) để gửi qua Zalo.

## 5. Về 500 người cùng lúc
- Realtime (Supabase Broadcast) chỉ dùng để báo "admin vừa sửa tài khoản" cho mọi người. Gói Free giới hạn khoảng 200 kết nối realtime, 500 người nên dùng gói Pro. Không dùng Pro thì đặt `VITE_REALTIME=off`: web vẫn chạy, chỉ chậm hơn (tự làm mới mỗi 5 phút).
- BXH nhỏ làm mới mỗi 30 giây, BXH chính mỗi 60 giây, có rải ngẫu nhiên và tự dừng khi tab/cột bị ẩn để giảm tải.
- Giao tài khoản dùng khóa `SKIP LOCKED` cùng index duy nhất nên bấm cùng lúc vẫn không trùng (đã test 100 người song song).

## 6. BXH chính (web khác)
Admin → **Cài đặt** → dán URL API. API cần trả JSON dạng `[{ "name": "...", "score": 0 }]` và cho phép web này gọi (CORS). Định dạng khác: sửa hàm `getMain` trong `src/services/leaderboard.js`.

## Cấu trúc
| Thư mục | Vai trò |
|---|---|
| `sql/` | Bảng + hàm Supabase, chạy theo số thứ tự |
| `supabase/functions/send-codes` | Edge Function gửi email |
| `src/config` | Supabase client, hằng số, thông báo lỗi |
| `src/services` | Gọi dữ liệu. Chỉ `api.js` chạm Supabase |
| `src/utils` | CSV, clipboard, polling, DOM helper |
| `src/components` | Giao diện dùng lại; `admin/` cho phần quản trị |
| `src/pages` | Mỗi vai trò một trang (login, member, admin) |
| `src/styles` | `tokens.css` (màu, cỡ) → `base.css` → từng khu |

## Thêm chức năng
1. Viết hàm SQL mới trong `sql/`, bắt đầu bằng `_auth(p_code)` hoặc `_admin(p_code)`, rồi `grant execute`.
2. Thêm hàm gọi trong `src/services/` bằng `rpcAuthed('ten_ham', {...})`.
3. Thêm component trong `src/components/`; component dọn dẹp bằng cách trả về một hàm.
4. Tab admin mới: thêm vào mảng trong `src/pages/admin.js`.
5. Thông báo lỗi mới: thêm vào `ERRORS` trong `config/constants.js`.
6. Đổi số tài khoản mỗi người (3): sửa `3` trong `_fill` (`sql/02`) và `PER_MEMBER` trong `constants.js`.
7. Đổi màu chủ đạo: `src/styles/tokens.css`.

## CSV
- Tài khoản: `type, identifier, secret_ref, cooldown_hours` (type: `fb` hoặc `gmail`; để trống cooldown_hours = mặc định trong Cài đặt). Dòng trùng identifier được bỏ qua và báo lại.
- Thành viên: `name, zalo, email, thread, role` (role: `member` hoặc `admin`; mã code tự tạo).
- Lưu file dạng **CSV UTF-8** để không lỗi tiếng Việt. Có nút **Tải file mẫu** trong từng tab.

## Lưu ý về `secret_ref`
Member nhận tài khoản sẽ thấy và copy được `secret_ref`. Chỉ lưu đúng thứ member cần dùng, không lưu thông tin nhạy cảm hơn mức cần thiết.
