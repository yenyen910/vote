// Cổng duy nhất gọi Supabase. Service khác chỉ dùng rpc / rpcAuthed.
import { supabase } from '../config/supabase.js'
import { ERRORS, DEFAULT_ERROR } from '../config/constants.js'
import { getCode, clearCode } from './session.js'

const inFlight = new Map()
const lastCallAt = new Map()
const readCache = new Map()

// TTL cache ngắn (ms) cho các RPC đọc hay bị gọi lặp trên dashboard / header / realtime
const READ_CACHE_TTL_MS = {
  get_storm_status_v2: 15_000,
  get_storm_category_selection: 15_000,
  get_active_done_members_count: 12_000,
  get_my_progress_kpi: 8_000,
  get_member_daily_progress: 10_000,
  leaderboard_mini: 10_000,
  team_list: 20_000,
  admin_list_admins: 20_000,
  team_dashboard_stats: 10_000,
  admin_list_teams_with_subgroups: 15_000,
  get_subgroup_progress_report: 10_000,
  get_subgroup_review_queue: 6_000,
}

// Khi gọi các hàm ghi này xong, xóa cache đọc để dữ liệu mới hiển thị ngay
const INVALIDATE_ON_WRITE = {
  complete_account: [
    'get_storm_status_v2',
    'get_storm_category_selection',
    'get_active_done_members_count',
    'get_my_progress_kpi',
    'get_member_daily_progress',
    'leaderboard_mini',
    'team_dashboard_stats',
    'get_subgroup_progress_report',
  ],
  complete_personal_account: ['get_my_progress_kpi', 'get_member_daily_progress'],
  review_vote_assignment: [
    'get_subgroup_review_queue',
    'get_subgroup_progress_report',
    'get_member_daily_progress',
    'team_dashboard_stats',
    'get_active_done_members_count',
  ],
  assign_member_subgroup: [
    'admin_list_teams_with_subgroups',
    'admin_list_users',
    'get_subgroup_progress_report',
  ],
  manage_subgroup: [
    'admin_list_teams_with_subgroups',
    'get_subgroup_progress_report',
  ],
  set_subgroup_daily_kpi: ['get_subgroup_progress_report'],
  admin_set_member_daily_kpi: ['get_member_daily_progress', 'get_my_progress_kpi'],
}

// Các hàm thao tác ghi cần chống spam click / gọi liên tục
const MUTATION_COOLDOWN_MS = {
  login: 1200,
  start_session: 1200,
  stop_session: 1000,
  complete_account: 1000,
  report_mail_error: 1500,
  add_personal_account: 1200,
  complete_personal_account: 1000,
  delete_personal_account: 1000,
}

export function clearRpcReadCache(prefix = '') {
  for (const key of readCache.keys()) {
    if (!prefix || key.startsWith(`${prefix}:`)) {
      readCache.delete(key)
    }
  }
}

export async function rpc(fn, params = {}) {
  const keyStr = `${fn}:${JSON.stringify(params)}`
  const ttlMs = READ_CACHE_TTL_MS[fn] || 0

  if (ttlMs > 0) {
    const cached = readCache.get(keyStr)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data
    }
  }

  // Nếu cùng một request đang xử lý, dùng chung Promise đang chạy (chống bắn đúp)
  if (inFlight.has(keyStr)) {
    return inFlight.get(keyStr)
  }

  // Giới hạn tốc độ tối thiểu đối với các thao tác ghi
  const minGap = MUTATION_COOLDOWN_MS[fn]
  if (minGap) {
    const now = Date.now()
    const prev = lastCallAt.get(fn) || 0
    if (now - prev < minGap) {
      throw Object.assign(new Error('Thao tác quá nhanh, vui lòng đợi giây lát rồi thử lại.'), {
        key: 'RATE_LIMIT',
      })
    }
    lastCallAt.set(fn, now)
  }

  const req = (async () => {
    const { data, error } = await supabase.rpc(fn, params)
    if (error) {
      console.error(`[RPC ${fn}]`, error)
      const key = Object.keys(ERRORS).find((k) => (error.message || '').includes(k))
      throw Object.assign(new Error(key ? ERRORS[key] : (error.message || DEFAULT_ERROR)), { key })
    }

    if (ttlMs > 0) {
      readCache.set(keyStr, {
        data,
        expiresAt: Date.now() + ttlMs,
      })
    }

    const prefixesToClear = INVALIDATE_ON_WRITE[fn]
    if (prefixesToClear?.length) {
      for (const prefix of prefixesToClear) {
        clearRpcReadCache(prefix)
      }
    }

    return data
  })().finally(() => {
    inFlight.delete(keyStr)
  })

  inFlight.set(keyStr, req)
  return req
}

// Tự gắn mã đăng nhập. Mã bị xóa/đổi -> đăng xuất.
export async function rpcAuthed(fn, params = {}, options = {}) {
  const { logoutOnInvalidCode = true } = options
  const sessionCode = getCode()
  if (!sessionCode) throw Object.assign(new Error('Chưa đăng nhập'), { key: 'NO_SESSION' })
  const cleanParams = { ...params }
  if (!cleanParams.p_code) cleanParams.p_code = sessionCode

  try {
    return await rpc(fn, cleanParams)
  } catch (e) {
    if (e.key === 'INVALID_CODE' && logoutOnInvalidCode) { clearCode(); location.reload() }
    throw e
  }
}