// Cổng duy nhất gọi Supabase. Service khác chỉ dùng rpc / rpcAuthed.
import { supabase } from '../config/supabase.js'
import { ERRORS, DEFAULT_ERROR } from '../config/constants.js'
import { getCode, clearCode } from './session.js'

const inFlight = new Map()
const lastCallAt = new Map()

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

export async function rpc(fn, params = {}) {
  const keyStr = `${fn}:${JSON.stringify(params)}`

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
