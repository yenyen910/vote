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
