import { rpc } from './api.js'
import { TEAM_UI } from '../config/constants.js'

async function fetchUser(code) {
  const user = await rpc('login', { p_code: code })
  if (!TEAM_UI) return user
  const team = await rpc('team_login', { p_code: code })
  if (team.role !== user.role) throw new Error('Phiên đăng nhập đã thay đổi. Vui lòng thử lại.')
  return { ...user, ...team }
}
import { setCode, getCode, clearCode } from './session.js'

export async function login(code) {
  const clean = code.trim().toUpperCase()
  const user = await fetchUser(clean)
  setCode(clean)
  return user
}

// Mở lại web: dùng mã đã lưu để vào thẳng
export async function restore() {
  if (!getCode()) return null
  try { return await fetchUser(getCode()) }
  catch { clearCode(); return null }
}

export const logout = clearCode
