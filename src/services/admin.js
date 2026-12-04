import { rpcAuthed } from './api.js'

// ==========================================
// 1. CÁC HÀM QUẢN TRỊ CŨ (TÀI KHOẢN, USER, TEAM, BÁO CÁO)
// ==========================================

export const importAccounts = (rows) =>
  rpcAuthed('admin_import_accounts', { p_rows: rows })

export const importUsers = (rows) =>
  rpcAuthed('admin_import_users', { p_rows: rows })

export const listTeams = () =>
  rpcAuthed('team_list')

export const createTeam = (name) =>
  rpcAuthed('admin_create_team', { p_name: name })

export const assignUserTeam = (userId, teamId, role) =>
  rpcAuthed('admin_assign_user_team', {
    p_user_id: userId,
    p_team_id: teamId,
    p_role: role
  })

export const getTeamMembers = (teamId = null) =>
  rpcAuthed('team_members', teamId ? { p_team_id: teamId } : {})

export const getTeamDashboardStats = (teamId = null) =>
  rpcAuthed('team_dashboard_stats', teamId ? { p_team_id: teamId } : {})

export const getTeamVoteReport = (date = null, teamId = null) =>
  rpcAuthed('admin_team_vote_report', {
    ...(date ? { p_date: date } : {}),
    ...(teamId ? { p_team_id: teamId } : {})
  })

export const listAccountsAdmin = (params = {}) =>
  rpcAuthed('admin_list_accounts', params)

export const updateAccountStatus = (accountId, status) =>
  rpcAuthed('admin_update_account_status', {
    p_account_id: accountId,
    p_status: status
  })

export const resetUserCode = (userId) =>
  rpcAuthed('admin_reset_user_code', { p_user_id: userId })

export const markMailSent = (userIds) =>
  rpcAuthed('admin_mark_mail_sent', { p_user_ids: userIds })

// ==========================================
// 2. CÁC HÀM MỚI: SUBGROUP, KPI & RÀ SOÁT VOTE
// ==========================================

export const listTeamsWithSubgroups = () =>
  rpcAuthed('admin_list_teams_with_subgroups')

export const listUsers = () =>
  rpcAuthed('admin_list_users')

export const manageSubgroup = (params) =>
  rpcAuthed('manage_subgroup', params)

export const assignMemberSubgroup = (params) =>
  rpcAuthed('assign_member_subgroup', params)

export const setSubgroupDailyKpi = (subgroupId, targetVotes, kpiDate = null) =>
  rpcAuthed('set_subgroup_daily_kpi', {
    p_subgroup_id: subgroupId,
    p_target_votes: targetVotes,
    ...(kpiDate ? { p_kpi_date: kpiDate } : {})
  })

export const getSubgroupProgressReport = (kpiDate = null) =>
  rpcAuthed('get_subgroup_progress_report', kpiDate ? { p_kpi_date: kpiDate } : {})

export const getSubgroupReviewQueue = (status = 'all') =>
  rpcAuthed('get_subgroup_review_queue', { p_status: status })

export const reviewVoteAssignment = (assignmentId, status, note = null) =>
  rpcAuthed('review_vote_assignment', {
    p_assignment_id: assignmentId,
    p_status: status,
    p_note: note
  })
