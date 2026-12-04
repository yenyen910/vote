// Đảm bảo import rpcAuthed từ ./api.js
import { rpcAuthed } from './api.js'

// 1. Lấy danh sách Team & Subgroup
export const listTeamsWithSubgroups = () =>
  rpcAuthed('admin_list_teams_with_subgroups')

// 2. Lấy danh sách User
export const listUsers = () =>
  rpcAuthed('admin_list_users')

// 3. Lấy báo cáo tiến độ KPI Subgroup
export const getSubgroupProgressReport = (kpiDate) =>
  rpcAuthed('get_subgroup_progress_report', kpiDate ? { p_kpi_date: kpiDate } : {})

// 4. Quản lý Subgroup (Tạo / Đổi tên / Xóa)
export const manageSubgroup = (params) =>
  rpcAuthed('manage_subgroup', params)

// 5. Phân công thành viên vào Subgroup & gán quyền Reviewer
export const assignMemberSubgroup = (params) =>
  rpcAuthed('assign_member_subgroup', params)

// 6. Giao KPI ngày cho Subgroup
export const setSubgroupDailyKpi = (subgroupId, targetVotes, kpiDate) =>
  rpcAuthed('set_subgroup_daily_kpi', {
    p_subgroup_id: subgroupId,
    p_target_votes: targetVotes,
    ...(kpiDate ? { p_kpi_date: kpiDate } : {})
  })

// 7. Hàng đợi rà soát vote & Tick Check
export const getSubgroupReviewQueue = (status = 'all') =>
  rpcAuthed('get_subgroup_review_queue', { p_status: status })

export const reviewVoteAssignment = (assignmentId, status, note = null) =>
  rpcAuthed('review_vote_assignment', {
    p_assignment_id: assignmentId,
    p_status: status,
    p_note: note
  })
