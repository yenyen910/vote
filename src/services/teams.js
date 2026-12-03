import { rpcAuthed } from './api.js'
export const listTeams = () => rpcAuthed('team_list')
export const createTeam = (name) => rpcAuthed('team_create', { p_name: name })
export const directory = () => rpcAuthed('team_directory')
export const setMembership = (id, team, role) => rpcAuthed('team_set_membership', { p_user_id: id, p_team_id: team, p_role: role })
