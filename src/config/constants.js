export const STORAGE_KEY = 'bb_code'
export const ROLES = { MEMBER: 'member', REVIEWER: 'reviewer', ADMIN: 'admin', LEADER: 'leader' }

export const TEAM_UI = import.meta.env.VITE_ENABLE_TEAM_UI !== 'false'

export const PER_MEMBER = 3
export const DEFAULT_COOLDOWN_HOURS = 1
export const COOLDOWN_PRESETS = [24, 168]
export const PAGE_SIZE = 100
export const MAIL_CHUNK = 50

export const TYPES = { fb: 'Facebook', gmail: 'Gmail' }
export const STATES = { free: 'Sẵn sàng', assigned: 'Đang làm', cooldown: 'Đếm ngược', off: 'Tạm khóa' }
export const ACCOUNT_STATUS = { available: 'Hoạt động', locked: 'Tạm khóa', disabled: 'Vô hiệu' }

export const POLL = { mini: 30_000, main: 60_000, accounts: 300_000, accountsShort: 60_000 }
export const USE_REALTIME = import.meta.env.VITE_REALTIME !== 'off'

export const EVENTS = { DONE: 'bb:done' }

export const CSV_COLUMNS = {
  members: ['name', 'zalo', 'email', 'thread', 'role', 'team', 'subgroup'],
  accounts: ['type', 'identifier', 'secret_ref', 'cooldown_hours'],
}

export const ERRORS = {
  INVALID_CODE: 'Mã không đúng. Kiểm tra lại mã được cấp.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  NOT_YOUR_ACCOUNT: 'Tài khoản này không thuộc về bạn.',
  DUPLICATE_IDENTIFIER: 'Identifier này đã tồn tại.',
  SELF_DELETE: 'Không thể tự xóa chính mình.',
  INVALID_SETTING: 'Giá trị cài đặt không hợp lệ.',
  LEADER_REQUIRES_TEAM: 'Leader bắt buộc phải thuộc một Team.',
  MAX_10_SUBGROUPS_PER_TEAM: 'Mỗi Team lớn chỉ được tạo tối đa 10 nhóm nhỏ.',
  SUBGROUP_TEAM_MISMATCH: 'Nhóm nhỏ không thuộc Team của thành viên này.',
  NO_SUBGROUP_ASSIGNED: 'Bạn chưa được phân vào nhóm nhỏ nào.',
}
export const DEFAULT_ERROR = 'Có lỗi xảy ra. Thử lại sau.'
export const SHARED_TABS = []
