import { rpc } from './api.js'
import { setCode, getCode, clearCode } from './session.js'

export async function login(code) {
  const clean = code.trim().toUpperCase()
  const user = await rpc('login', { p_code: clean })
  setCode(clean)
  return user
}

// Mở lại web: dùng mã đã lưu để vào thẳng
export async function restore() {
  if (!getCode()) return null
  try { return await rpc('login', { p_code: getCode() }) }
  catch { clearCode(); return null }
}

export const logout = clearCode
