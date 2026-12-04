import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { toast } from './toast.js'

const STATUS_LABELS = {
  pending: 'Chờ rà soát',
  verified: 'Đã Tick Check (Hợp lệ)',
  missing: 'Báo sót / Mất vote',
}

export function renderReviewTab(container, user) {
  let alive = true
  let filterStatus = 'pending'
  let rows = []

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải danh sách vote cần rà soát…')
  const listWrap = h('div')

  const filterSelect = h('select', {
    class: 'input',
    style: 'max-width: 210px;',
    onchange: (e) => {
      filterStatus = e.target.value
      load()
    },
  },
    h('option', { value: 'pending', selected: true }, 'Chờ rà soát (Pending)'),
    h('option', { value: 'verified' }, 'Đã Tick Check (Hợp lệ)'),
    h('option', { value: 'missing' }, 'Sót / Mất vote (Missing)'),
    h('option', { value: 'all' }, 'Tất cả lượt Done')
  )

  const refreshBtn = h('button', { class: 'btn', onclick: () => load() }, 'Làm mới')

  const wrap = h('div', { class: 'team-dash-card' },
    h('div', { class: 'team-dash-header' },
      h('div', {},
        h('h3', {}, `Rà soát vote — ${user.subgroup_name || user.team_name || 'Toàn hệ thống'}`),
        h('p', { style: 'margin:4px 0 0; font-size:13px; color:var(--muted);' },
          'Đăng nhập kiểm tra lại các tài khoản vừa được thành viên trong nhóm bấm Done, sau đó bấm Tick Check để cập nhật cho Leader.')
      ),
      h('div', { style: 'display:flex; gap:8px; align-items:center;' }, filterSelect, refreshBtn)
    ),
    statusLine,
    listWrap
  )
  container.append(wrap)

  async function handleCheck(item, newStatus) {
    let note = null
    if (newStatus === 'missing') {
      note = window.prompt(`Ghi chú lỗi cho tài khoản ${item.identifier} (tùy chọn):`, item.check_note || 'Sót vote / chưa ghi nhận')
      if (note === null) return
    }
    try {
      await rpcAuthed('review_vote_assignment', {
        p_assignment_id: item.assignment_id,
        p_status: newStatus,
        p_note: note,
      })
      toast(newStatus === 'verified' ? `Đã Tick Check: ${item.identifier}` : `Đã cập nhật trạng thái: ${item.identifier}`, 'ok')
      await load()
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  function renderTable() {
    if (!rows.length) {
      listWrap.replaceChildren(h('p', { class: 'notice' }, 'Không có lượt vote nào trong bộ lọc này.'))
      return
    }

    const tbody = h('tbody')
    for (const r of rows) {
      const doneTime = r.completed_at ? new Date(r.completed_at).toLocaleString('vi-VN') : ''
      const badgeColor = r.check_status === 'verified' ? '#15803d'
        : r.check_status === 'missing' ? '#b91c1c' : '#b45309'

      const copyBtn = h('button', {
        class: 'btn',
        style: 'padding:4px 8px; font-size:12px;',
        onclick: () => {
          navigator.clipboard?.writeText(`${r.identifier}${r.secret_ref ? ' | ' + r.secret_ref : ''}`)
          toast('Đã sao chép thông tin acc', 'ok')
        },
      }, 'Copy')

      const actions =
