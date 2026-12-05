// Cổng duy nhất gọi Supabase. Service khác chỉ dùng rpc / rpcAuthed.
import { supabase } from '../config/supabase.js'
import { ERRORS, DEFAULT_ERROR } from '../config/constants.js'
import { getCode, clearCode } from './session.js'

export async function rpc(fn, params = {}) {
  const { data, error } = await supabase.rpc(fn, params)
  if (error) {
    console.error(`[RPC ${fn}]`, error)
    const key = Object.keys(ERRORS).find((k) => error.message.includes(k))
    throw Object.assign(new Error(key ? ERRORS[key] : (error.message || DEFAULT_ERROR)), { key })
  }
  return data
}
// Tự gắn mã đăng nhập. Mã bị xóa/đổi -> đăng xuất.
export async function rpcAuthed(fn, params = {}) {
  if (!getCode()) throw Object.assign(new Error('Chưa đăng nhập'), { key: 'NO_SESSION' })
  try {
    return await rpc(fn, { p_code: getCode(), ...params })
  } catch (e) {
    if (e.key === 'INVALID_CODE') { clearCode(); location.reload() }
    throw e
  }
}
