import { h } from '../../utils/dom.js'
import { listTeams, createTeam, deleteTeam, directory, dashboardStats, setMembership, voteReport } from '../../services/teams.js'
import { confirmDialog } from '../dialog.js'
import { voteKpi } from './voteReport.js'

export function renderTeamsTab(root) {
  let alive = true
  let selectedTeamFilter = 'ALL' // 'ALL' | 'UNASSIGNED' | <team_id>
  let searchQuery = ''
  let cachedTeams = []
  let cachedUsers = []
  let cachedStats = null
  let cachedVoteReport = null
  let voteReportState = 'loading'
  let loadVersion = 0

  const message = h('p', { role: 'status', class: 'notice' }, 'Đang tải dữ liệu các Team…')
  const dashboardMount = h('div')
  const assignMount = h('div')
  const content = h('div', { class: 'team-stack' }, dashboardMount, assignMount)
  root.append(h('h2', {}, 'Quản lý Team & Phân quyền'), message, content)

  const say = (text, error = false) => {
    if (!alive) return
    message.textContent = text
    message.className = error ? 'notice notice-err' : 'notice'
  }

  function renderDashboard() {
    const breakdown = cachedStats?.teams_breakdown || []
    const statsMap = Object.fromEntries(breakdown.map((b) => [b.team_id, b]))

    const totalMembers = cachedUsers.length
    const unassignedCount = cachedUsers.filter((u) => !u.team_id).length
    const doneToday = cachedStats?.done_today ?? 0
    const doneTotal = cachedStats?.done_total ?? 0

    // Form tạo team mới
    const nameInput = h('input', {
      class: 'input',
      required: true,
      placeholder: 'Tên team mới (VD: Team 9)',
      'aria-label': 'Tên team mới',
    })
    const addBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, '+ Tạo team')
    const createForm = h(
      'form',
      {
        class: 'toolbar',
        onsubmit: async (e) => {
          e.preventDefault()
          if (!nameInput.value.trim()) return
          addBtn.disabled = true
          try {
            await createTeam(nameInput.value.trim())
            nameInput.value = ''
            say('Đã tạo team mới.')
            await load()
          } catch (err) {
            say(err.message, true)
          } finally {
            addBtn.disabled = false
          }
        },
      },
      nameInput,
      addBtn
    )

    // KPI tổng toàn hệ thống
    const kpiGrid = h(
      'div',
      { class: 'team-kpi-grid' },
      ...[
        ['Tổng nhân sự (Leader + Member)', totalMembers],
        ['Chưa phân team', unassignedCount],
      ].map(([label, val]) =>
        h('div', { class: 'team-kpi-box' },
          h('div', { class: 'team-kpi-label' }, label),
          h('div', { class: 'team-kpi-value' }, String(val))
        )
      ),
      voteKpi('Done hôm nay (Toàn hệ thống)', doneToday, cachedVoteReport, 'today', voteReportState),
      voteKpi('Tổng Done (Toàn hệ thống)', doneTotal, cachedVoteReport, 'all', voteReportState)
    )

    // Lưới thẻ từng Team (bấm vào thẻ để lọc, bấm nút Xóa để xóa team)
    const teamCards = cachedTeams.map((t) => {
      const leaders = cachedUsers.filter((u) => u.team_id === t.id && u.role === 'leader')
      const memberCount = cachedUsers.filter((u) => u.team_id === t.id && u.role === 'member').length
      const totalInTeam = leaders.length + memberCount
      const todayRow = cachedVoteReport?.today?.rows?.find((r) => r.team_id === t.id)
      const allRow = cachedVoteReport?.all?.rows?.find((r) => r.team_id === t.id)
      const st = todayRow && allRow
        ? { done_today: todayRow.raw_count, done_total: allRow.raw_count }
        : statsMap[t.id] || { done_today: 0, done_total: 0 }
      const isSelected = selectedTeamFilter === t.id

      const delBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm btn-text-danger',
          style: 'padding: 2px 6px; font-size: 0.78rem;',
          title: `Xóa ${t.name}`,
          onclick: async (e) => {
            e.stopPropagation() // Không kích hoạt lọc thẻ khi bấm Xóa
            const extraNote = totalInTeam > 0
              ? ` Toàn bộ ${totalInTeam} thành viên trong team sẽ chuyển về "Chưa phân team" (Leader về Member).`
              : ''
            if (!(await confirmDialog(`Xóa "${t.name}"?${extraNote}`, 'Xóa team'))) return

            delBtn.disabled = true
            try {
              await deleteTeam(t.id)
              if (selectedTeamFilter === t.id) selectedTeamFilter = 'ALL'
              say(`Đã xóa ${t.name}.`)
              await load()
            } catch (err) {
              say(err.message, true)
              delBtn.disabled = false
            }
          },
        },
        'Xóa'
      )

      return h(
        'section',
        {
          class: 'team-mini-card',
          style: isSelected ? 'border-color: #1e293b; background: #f1f5f9;' : '',
          onclick: () => {
            selectedTeamFilter = isSelected ? 'ALL' : t.id
            renderDashboard()
            renderAssignmentTable()
          },
        },
        h('div', { class: 'team-mini-top' },
          h('span', { class: 'team-mini-name' }, t.name),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' },
            h('span', { class: 'team-mini-count' }, `${totalInTeam} người`),
            delBtn
          )
        ),
        h('p', { style: 'margin: 4px 0; font-size: 0.85rem; color: #475569;' },
          `Leader: ${leaders.length ? leaders.map((l) => l.name).join(', ') : 'Chưa có'}`
        ),
        h('p', { style: 'margin: 4px 0 0; font-size: 0.85rem; font-weight: 600; color: #0f172a;' },
          `Hôm nay: ${st.done_today} • Tổng Done: ${st.done_total}`
        )
      )
    })

    dashboardMount.replaceChildren(
      h('div', { class: 'team-dash-card' },
        h('div', { class: 'team-dash-header' },
          h('h3', {}, 'Dashboard Tổng Quan Các Team (Bấm vào thẻ team để lọc)'),
          createForm
        ),
        kpiGrid,
        h('p', { class: 'vote-report-meta' }, 'Thẻ team: lượt Done gốc, không nhân hệ số. Ô toàn hệ thống: vote sau quy đổi đã ghi nhận trong database.'),
        voteReportState === 'ready' ? h('p', { class: 'vote-report-meta' }, 'Lưu ý: backend hiện có luồng Done chưa ghi hệ số. Báo cáo phản ánh dữ liệu đã lưu, chưa xác nhận đầy đủ vote thực tế.') : null,
        voteReportState === 'error' ? h('p', { class: 'notice notice-err' }, 'Chưa tải được báo cáo hệ số từ Supabase. Lượt gốc vẫn hiển thị; không dùng lượt gốc thay cho vote final.') : null,
        h('div', { class: 'team-overview-grid' }, ...teamCards)
      )
    )
  }

  function renderAssignmentTable() {
    const q = searchQuery.trim().toLowerCase()
    const filteredUsers = cachedUsers.filter((u) => {
      if (selectedTeamFilter === 'UNASSIGNED' && u.team_id) return false
      if (selectedTeamFilter !== 'ALL' && selectedTeamFilter !== 'UNASSIGNED' && u.team_id !== selectedTeamFilter) {
        return false
      }
      if (q) {
        const hay = `${u.name || ''} ${u.code || ''} ${u.zalo || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    // Thanh pill lọc nhanh theo Team
    const filterPills = h(
      'div',
      { class: 'team-filter-bar' },
      h(
        'button',
        {
          class: `team-pill ${selectedTeamFilter === 'ALL' ? 'active' : ''}`,
          onclick: () => {
            selectedTeamFilter = 'ALL'
            renderDashboard()
            renderAssignmentTable()
          },
        },
        `Tất cả (${cachedUsers.length})`
      ),
      h(
        'button',
        {
          class: `team-pill ${selectedTeamFilter === 'UNASSIGNED' ? 'active' : ''}`,
          onclick: () => {
            selectedTeamFilter = 'UNASSIGNED'
            renderDashboard()
            renderAssignmentTable()
          },
        },
        `Chưa phân team (${cachedUsers.filter((u) => !u.team_id).length})`
      ),
      ...cachedTeams.map((t) =>
        h(
          'button',
          {
            class: `team-pill ${selectedTeamFilter === t.id ? 'active' : ''}`,
            onclick: () => {
              selectedTeamFilter = t.id
              renderDashboard()
              renderAssignmentTable()
            },
          },
          `${t.name} (${cachedUsers.filter((u) => u.team_id === t.id).length})`
        )
      )
    )

    const searchInput = h('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Tìm tên, mã code hoặc Zalo…',
      value: searchQuery,
      oninput: (e) => {
        searchQuery = e.target.value
        renderAssignmentTable()
      },
    })

    const tbody = h('tbody')
    for (const u of filteredUsers) {
      const teamSelect = h(
        'select',
        { class: 'input', 'aria-label': `Team của ${u.name}` },
        h('option', { value: '' }, '— Chưa phân team —'),
        ...cachedTeams.map((t) => h('option', { value: t.id }, t.name))
      )
      teamSelect.value = u.team_id || ''

      const roleSelect = h(
        'select',
        { class: 'input', 'aria-label': `Vai trò của ${u.name}` },
        h('option', { value: 'member' }, 'Member'),
        h('option', { value: 'leader' }, 'Leader')
      )
      roleSelect.value = u.role

      const saveBtn = h(
        'button',
        {
          class: 'btn',
          onclick: async () => {
            if (roleSelect.value === 'leader' && !teamSelect.value) {
              return say('Leader bắt buộc phải thuộc một team.', true)
            }
            saveBtn.disabled = true
            try {
              await setMembership(u.id, teamSelect.value || null, roleSelect.value)
              say(`Đã cập nhật ${u.name} → ${roleSelect.value === 'leader' ? 'Leader' : 'Member'}.`)
              await load()
            } catch (err) {
              say(err.message, true)
            } finally {
              saveBtn.disabled = false
            }
          },
        },
        'Lưu'
      )

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, h('strong', {}, u.name), u.code ? h('div', { style: 'font-size:0.78rem;color:#64748b;' }, u.code) : ''),
          h('td', {}, teamSelect),
          h('td', {}, roleSelect),
          h('td', {}, saveBtn)
        )
      )
    }

    assignMount.replaceChildren(
      h('div', { class: 'team-dash-card' },
        h('div', { class: 'team-dash-header' },
          h('h3', {}, `Phân bổ nhân sự (${filteredUsers.length} hiển thị)`),
          searchInput
        ),
        filterPills,
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'table' },
            h(
              'thead',
              {},
              h('tr', {}, ...['Nhân sự', 'Team', 'Vai trò', 'Thao tác'].map((t) => h('th', {}, t)))
            ),
            tbody
          )
        )
      )
    )
  }

  async function load() {
    const version = ++loadVersion
    cachedVoteReport = null
    voteReportState = 'loading'
    try {
      const [teams, users, stats] = await Promise.all([
        listTeams(),
        directory(),
        dashboardStats(null),
      ])
      if (!alive || version !== loadVersion) return
      cachedTeams = teams
      cachedUsers = users
      cachedStats = stats
      renderDashboard()
      renderAssignmentTable()
      say(`Đã tải ${teams.length} team và ${users.length} nhân sự.`)
      try {
        const report = await voteReport()
        if (!alive || version !== loadVersion) return
        cachedVoteReport = report
        voteReportState = 'ready'
      } catch {
        if (!alive || version !== loadVersion) return
        voteReportState = 'error'
      }
      renderDashboard()
    } catch (err) {
      say(err.message, true)
    }
  }

  load()
  return () => { alive = false }
}
