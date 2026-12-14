import { rpcAuthed } from './api.js'
import { getCode } from './session.js'

const CHUNK = 50
const chunks = (rows) =>
  Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) =>
    rows.slice(i * CHUNK, (i + 1) * CHUNK)
  )

// ----- Thành viên -----
export const listUsers = (opts = {}) => {
  const { limit = 100, offset = 0, q = '' } = opts
  return rpcAuthed('admin_list_users', {
    p_limit: limit,
    p_offset: offset,
    p_q: q || null,
  })
}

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
    out.created.push(...(res?.created || []))
    out.errors.push(...(res?.errors || []))
  }
  return out
}

// ----- Team -----
export const deleteTeam = (teamId) => rpcAuthed('admin_delete_team', { p_team_id: teamId })

// ----- Account (fb / gmail) -----
export const listAccounts = (dateStr, opts = {}) => {
  const {
    limit = 100,
    offset = 0,
    q = '',
    type = '',
    state = '',
  } = opts

  return rpcAuthed('admin_list_accounts', {
    ...(dateStr ? { p_date: dateStr } : {}),
    p_limit: limit,
    p_offset: offset,
    p_q: q || null,
    p_type: type || null,
    p_state: state || null,
  })
}

export async function listAccountsPaged({
  page = 1,
  pageSize = 100,
  filterKey = 'ALL',
  search = '',
  status = 'ALL',
  isAssigned = null,
  date = null,
  type = 'ALL',
  assignState = 'ALL',
} = {}) {
  return await rpcAuthed('admin_list_accounts_paged', {
    p_page: page,
    p_page_size: Math.min(100, Math.max(1, pageSize)),
    p_filter_key: filterKey,
    p_search: search,
    p_status: status,
    p_is_assigned: isAssigned,
    p_date: date,
    p_type: type,
    p_assign_state: assignState,
  })
}

export const updateAccount = (id, row, code = null) =>
  rpcAuthed('admin_update_account', {
    p_code: code || getCode(),
    p_id: id,
    p_row: row,
  })

export async function adminWithdrawAccounts({ code, accountIds }) {
  const data = await rpcAuthed('admin_withdraw_accounts', {
    p_code: code || getCode(),
    p_account_ids: accountIds,
  })
  return Number(data) || 0
}

export async function adminUpdateAccountWithStatus({
  code,
  accountId,
  type,
  identifier,
  secretRef,
  cooldownHours,
  status,
}) {
  await rpcAuthed('admin_update_account_with_status', {
    p_code: code || getCode(),
    p_account_id: accountId,
    p_type: type ?? null,
    p_identifier: identifier ?? null,
    p_secret_ref: secretRef ?? null,
    p_cooldown_hours: cooldownHours ?? null,
    p_status: status ?? null,
  })
}

export const deleteAccount = (id) =>
  rpcAuthed('admin_delete_account', {
    p_code: getCode(),
    p_id: id,
  })

// -> { created: số dòng thêm mới, updated: số dòng cập nhật, errors: [{ identifier, error }] }
export async function importAccounts(rows) {
  const out = { created: 0, updated: 0, errors: [] }
  for (const part of chunks(rows)) {
    const res = await rpcAuthed('admin_import_accounts', { p_items: part })
    out.created += Number(res?.created) || 0
    out.updated += Number(res?.updated) || 0
    out.errors.push(...(res?.errors || []))
  }
  return out
}

// ----- Kho Acc Chỉ Định (isassigned = true) -----
export const listDirectedAccounts = (dateStr = null, opts = {}) => {
  const {
    limit = 100,
    offset = 0,
    q = '',
    type = '',
    state = '',
  } = opts

  return rpcAuthed('admin_list_directed_accounts', {
    p_code: getCode(),
    p_date: dateStr || null,
    p_limit: limit,
    p_offset: offset,
    p_q: q || null,
    p_type: type || null,
    p_state: state || null,
    p_isassigned: true,
  })
}

export const listAssignableMembers = (q = '') =>
  rpcAuthed('admin_list_assignable_members', {
    p_q: q || null,
  })

export const assignDirectedAccounts = (accountIds, targetUserId, adminCode = null) =>
  rpcAuthed('admin_assign_directed_accounts', {
    p_account_ids: accountIds,
    p_target_user_id: targetUserId,
    p_admin_code: adminCode || getCode(),
    p_code: adminCode || getCode(),
  })

export const unassignDirectedAccount = (accountId, adminCode = null) =>
  rpcAuthed('admin_unassign_directed_account', {
    p_account_id: accountId,
    p_admin_code: adminCode || getCode(),
    p_code: adminCode || getCode(),
  })

export async function createDirectedAccounts(rows) {
  let inserted = 0
  for (const part of chunks(rows)) {
    const res = await rpcAuthed('admin_create_directed_accounts', { p_items: part })
    inserted += Number(typeof res === 'number' ? res : res?.inserted) || 0
  }
  return { inserted }
}

// ----- Cài đặt (Cache TTL 60s + chống gọi trùng) -----
const SETTINGS_TTL_MS = 60_000
let _settingsCache = null
let _settingsCachedAt = 0
let _settingsInFlight = null

export function invalidateSettingsCache() {
  _settingsCache = null
  _settingsCachedAt = 0
}

export async function getSettings(force = false) {
  const now = Date.now()
  if (!force && _settingsCache && now - _settingsCachedAt < SETTINGS_TTL_MS) {
    return _settingsCache
  }
  if (_settingsInFlight) return _settingsInFlight

  _settingsInFlight = (async () => {
    try {
      const res = await rpcAuthed('admin_get_settings')
      _settingsCache = res
      _settingsCachedAt = Date.now()
      return res
    } finally {
      _settingsInFlight = null
    }
  })()

  return _settingsInFlight
}

export async function setSetting(key, value) {
  const res = await rpcAuthed('admin_set_setting', { p_key: key, p_value: value })
  invalidateSettingsCache()
  return res
}

// ----- Subgroup (Nhóm nhỏ) -----
export const listTeamsWithSubgroups = () => rpcAuthed('admin_list_teams_with_subgroups')

export const manageSubgroup = (params) => rpcAuthed('manage_subgroup', params)

export const assignMemberSubgroup = (params) => rpcAuthed('assign_member_subgroup', params)

// ----- KPI ngày theo Subgroup -----
export const setSubgroupDailyKpi = (subgroupId, targetVotes, kpiDate = null) =>
  rpcAuthed('set_subgroup_daily_kpi', {
    p_subgroup_id: subgroupId,
    p_target_votes: targetVotes,
    ...(kpiDate ? { p_kpi_date: kpiDate } : {}),
  })

export const getSubgroupProgressReport = (kpiDate = null) =>
  rpcAuthed('get_subgroup_progress_report', kpiDate ? { p_kpi_date: kpiDate } : {})

// ----- Rà soát vote & Tick Check -----
export const getSubgroupReviewQueue = (status = 'all', kpiDate = null, samplePct = null) =>
  rpcAuthed('get_subgroup_review_queue', {
    p_status: status,
    ...(kpiDate ? { p_kpi_date: kpiDate } : {}),
    ...(samplePct != null ? { p_sample_pct: samplePct } : {}),
  })

export const reviewVoteAssignment = (assignmentId, status, note = null) =>
  rpcAuthed('review_vote_assignment', {
    p_assignment_id: assignmentId,
    p_status: status,
    p_note: note,
  })

// ----- Phiên vote & Tự dừng sau 5 phút -----
export const startVoteSession = () => rpcAuthed('start_vote_session')

export const stopVoteSession = () => rpcAuthed('stop_vote_session')

export const checkVoteSession = () => rpcAuthed('check_vote_session')

// Tên team và subgroup để kiểm tra CSV trước khi nhập -> { teams: [...], subgroups: [{ team, subgroup }] }
export const listSubgroupNames = () => rpcAuthed('admin_list_subgroup_names')

export const moveAccountToDirected = (accountId) =>
  rpcAuthed('admin_move_account_to_directed', {
    p_account_id: accountId,
    p_code: getCode(),
  })