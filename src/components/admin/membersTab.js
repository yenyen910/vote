import { rpcAuthed } from './api.js'

const CHUNK = 200
const chunks = (rows) => Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) => rows.slice(i * CHUNK, (i + 1) * CHUNK))

// ----- Thành viên -----
export const listUsers = () => rpcAuthed('admin_list_users')
export const deleteUser = (id) => rpcAuthed('admin_delete_user', { p_user_id: id })
export const updateUser = (id, payload) =>
  rpcAuthed('admin_update_user', {
    p_user_id: id,
    p_name: payload.name,
    p_user_code: payload.code ?? null,
    p_email: payload.email ?? null,
    p_zalo: payload.zalo ?? null,
    p_thread: payload.thread ?? null,
    p_role: payload.role ?? null,
    p_team_id: payload.team_id || null,
    p_is_active: payload.is_active ?? true,
  })

// -> { created: [{id, code, name, email, zalo}], errors: [{name, error}] }
export async function importUsers(rows) {
  const out = { created: [], errors: [] }
  for (const part of chunks(rows)) {
    const res = await rpcAuthed('admin_import_users', { p_rows: part })
    out.created.push(...res.created)
    out.errors.push(...res.errors)
  }
  return out
}

// ----- Team -----
export const deleteTeam = (teamId) => rpcAuthed('admin_delete_team', { p_team_id: teamId })

// ----- Account (fb / gmail) -----
export const listAccounts = (dateStr) =>
  rpcAuthed('admin_list_accounts', dateStr ? { p_date: dateStr } : {})
export const updateAccount = (id, row) => rpcAuthed('admin_update_account', { p_id: id, p_row: row })
export const deleteAccount = (id) => rpcAuthed('admin_delete_account', { p_id: id })

// -> { created: số dòng, errors: [{ identifier, error }] }
export async function importAccounts(rows) {
  const out = { created: 0, errors: [] }
  for (const part of chunks(rows)) {
    const res = await rpcAuthed('admin_import_accounts', { p_rows: part })
    out.created += res.created
    out.errors.push(...res.errors)
  }
  return out
}

// ----- Cài đặt -----
export const getSettings = () => rpcAuthed('admin_get_settings')
export const setSetting = (key, value) => rpcAuthed('admin_set_setting', { p_key: key, p_value: value })
