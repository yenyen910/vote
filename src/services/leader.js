// src/services/leader.js
import { rpcAuthed } from './api.js'

export const listMembers = (teamId) => rpcAuthed('team_members', { p_team_id: teamId })
export const headcount = (teamId) => rpcAuthed('team_headcount', { p_team_id: teamId })
export const dashboardStats = (teamId = null) => rpcAuthed('team_dashboard_stats', { p_team_id: teamId })
export const editMember = (id, fields) => rpcAuthed('team_edit_member', {
  p_user_id: id, p_name: fields.name, p_email: fields.email,
  p_zalo: fields.zalo, p_thread: fields.thread
})
