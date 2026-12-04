import { rpcAuthed } from './api.js'

export const listTeams = () => rpcAuthed('team_list')
export const createTeam = (name) => rpcAuthed('team_create', { p_name: name })
export const directory = () => rpcAuthed('team_members', { p_team_id: null })
export const dashboardStats = (teamId = null) => rpcAuthed('team_dashboard_stats', { p_team_id: teamId })
export const setMembership = (userId, teamId, role) =>
  rpcAuthed('team_set_membership', { p_user_id: userId, p_team_id: teamId, p_role: role })

export const voteReport = () => rpcAuthed('admin_team_vote_report')
export const deleteTeam = (teamId) => rpcAuthed('admin_delete_team', { p_team_id: teamId })
export const teamDailyHistory = () => rpcAuthed('admin_team_daily_history')

export const listAdmins = () => rpcAuthed('admin_list_admins')
export const adminVoteStats = () => rpcAuthed('admin_individual_vote_stats')
export const adminDailyHistory = () => rpcAuthed('admin_individual_daily_history')
export const importTeamMembersCsv = (rows) =>
  rpcAuthed('admin_import_team_members_csv', { p_rows: rows })

export const importSubgroupMembersCsv = (rows) =>
  rpcAuthed('subgroup_import_members_csv', { p_rows: rows })
