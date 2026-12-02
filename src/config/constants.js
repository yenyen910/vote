export const STORAGE_KEY = 'bb_code'
export const ROLES = { MEMBER: 'member', ADMIN: 'admin' }

export const PER_MEMBER = 3 // số account mỗi member (khớp hàm _fill trong sql/02)
export const DEFAULT_COOLDOWN_HOURS = 1 // khớp settings.default_cooldown_hours
export const COOLDOWN_PRESETS = [24, 168] // nút nhanh ngoài mặc định: 24 giờ, 7 ngày
export const PAGE_SIZE = 100 // số dòng bảng admin hiển thị mỗi lần
export const MAIL_CHUNK = 50 // số email gửi mỗi lần gọi Edge Function

export const TYPES = { fb: 'Facebook', gmail: 'Gmail' }
export const STATES = { free: 'Sẵn sàng', assigned: 'Đang làm', cooldown: 'Đếm ngược', off: 'Tạm khóa' }
export const ACCOUNT_STATUS = { available: 'Hoạt động', locked: 'Tạm khóa', disabled: 'Vô hiệu' }

// Chu kỳ tự làm mới (ms). Có jitter ±20% để 500 người không gọi cùng lúc.
export const POLL = { mini: 30_000, main: 60_000, accounts: 300_000, accountsShort: 60_000 }
// Đặt VITE_REALTIME=off nếu dùng Supabase Free (giới hạn ~200 kết nối); web vẫn chạy bằng polling.
export const USE_REALTIME = import.meta.env.VITE_REALTIME !== 'off'

export const EVENTS = { DONE: 'bb:done' }

export const CSV_COLUMNS = {
  members: ['name', 'zalo', 'email', 'thread', 'role'],
  accounts: ['type', 'identifier', 'secret_ref', 'cooldown_hours'],
}

// Mã lỗi từ SQL -> thông báo hiển thị
export const ERRORS = {
  INVALID_CODE: 'Mã không đúng. Kiểm tra lại mã được cấp.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  NOT_YOUR_ACCOUNT: 'Tài khoản này không thuộc về bạn.',
  DUPLICATE_IDENTIFIER: 'Identifier này đã tồn tại.',
  SELF_DELETE: 'Không thể tự xóa chính mình.',
  INVALID_SETTING: 'Giá trị cài đặt không hợp lệ.',
}
export const DEFAULT_ERROR = 'Có lỗi xảy ra. Thử lại sau.'
export const SHARED_TABS = [
  { id: 'fb', label: 'Artist' },
  { id: 'gmail', label: 'Fanmeeting' },
  { id: 'other', label: 'Fandom' },
]
