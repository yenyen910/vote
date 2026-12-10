import { h } from '../../utils/dom.js'
import {
  listTeams,
  createTeam,
  deleteTeam,
  directory,
  dashboardStats,
  setMembership,
  voteReport,
  teamDailyHistory,
  listAdmins,
  adminVoteStats,
  adminDailyHistory,
  importTeamMembersCsv,
} from '../../services/teams.js'
import { onBoardChanged } from '../../services/realtime.js'
import { confirmDialog } from '../dialog.js'
import { voteKpi, summarizeVoteRows } from './voteReport.js'
import { parseMembersCsv } from '../../utils/memberCsv.js'

const TEAM_ROLES = new Set(['member', 'reviewer', 'leader'])
const MEMBERS_PAGE_SIZE = 100

export function renderTeamsTab(root) {
  let alive = true
  let viewSite = 'TEAMS' // 'ALL' | 'TEAMS' | 'ADMINS'
  let selectedTeamFilter = 'ALL'
  const expandedTeamHistory = new Set()
  const expandedAdminHistory = new Set()
  let searchQuery = ''
  let memberPage = 1
  let totalDirectoryCount = 0
  let cachedTeams = []
  let cachedUsers = []
  let cachedTeamUsers = null
  let cachedAdmins = []
  let cachedStats = null
  let cachedVoteReport = null
  let cachedTeamHistory = []
  let cachedAdminStats = []
  let cachedAdminHistory = []
  let voteReportState = 'loading'
  let loadVersion = 0
  let rtTimer = null
  let searchTimer = null

  const message = h('p', { role: 'status', class: 'notice' }, 'Đang tải dữ liệu các Team…')
  const dashboardMount = h('div')
  const adminsMount = h('div')
  const assignMount = h('div')
  const content = h('div', { class: 'team-stack' }, dashboardMount, adminsMount, assignMount)
  root.append(h('h2', {}, 'Quản lý Team & Phân quyền'), message, content)

  const say = (text, error = false) => {
    if (!alive) return
    message.textContent = text
    message.className = error ? 'notice notice-err' : 'notice'
  }

  function formatDateVi(isoDate) {
    if (!isoDate) return '—'
    const [y, m, d] = String(isoDate).split('-')
    return d && m && y ? `${d}/${m}/${y}` : isoDate
  }

  function buildMetricBox(title, row, fallbackBase, extraHeaderNode = null) {
    const base = row?.base ?? fallbackBase ?? 0
    const finalVote = row?.final != null ? row.final : base
    const bonus = row?.bonus != null ? row.bonus : 0

    const activeMults = [2, 3, 5]
      .filter((m) => (row?.[`x${m}`] || 0) > 0)
      .map((m) => `x${m}`)
    const multTag = activeMults.length ? ` (${activeMults.join(', ')})` : ''
    const bonusLabel =
      activeMults.length > 1
        ? `+${Number(bonus).toLocaleString('vi-VN')} bonus bão${multTag}`
        : `+${Number(bonus).toLocaleString('vi-VN')} bonus khung bão${multTag}`

    return h(
      'div',
      {
        class: 'team-metric-box',
        style:
          'background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 11px;display:flex;flex-direction:column;gap:4px;min-width:0;box-sizing:border-box;',
      },
      h(
        'div',
        {
          style: 'display:flex;align-items:center;justify-content:space-between;gap:6px;',
        },
        h(
          'span',
          {
            style:
              'font-size:0.72rem;font-weight:700;text-transform:uppercase;color:#64748b;letter-spacing:0.04em;white-space:nowrap;',
          },
          title
        ),
        extraHeaderNode
      ),
      h(
        'div',
        {
          style: 'font-size:1.18rem;font-weight:800;color:#0f172a;line-height:1.25;white-space:nowrap;',
        },
        `${Number(finalVote).toLocaleString('vi-VN')} vote`
      ),
      h(
        'div',
        {
          style:
            'margin-top:3px;padding-top:5px;border-top:1px dashed #cbd5e1;font-size:0.78rem;color:#334155;font-weight:500;white-space:nowrap;',
        },
        `${Number(base).toLocaleString('vi-VN')} lượt vote`
      ),
      bonus > 0
        ? h(
            'span',
            {
              class: 'team-bonus-pill',
              style:
                'align-self:flex-start;max-width:100%;box-sizing:border-box;margin-top:2px;background:#fef3c7;color:#92400e;border:1px solid #fde68a;padding:3px 8px;border-radius:8px;font-size:0.72rem;font-weight:600;line-height:1.25;white-space:normal;word-break:break-word;',
            },
            bonusLabel
          )
        : h(
            'span',
            {
              style: 'margin-top:2px;font-size:0.72rem;color:#94a3b8;white-space:nowrap;',
            },
            'Không có bonus'
          )
    )
  }

  function buildDailyPanel(days, onClose) {
    return h(
      'div',
      {
        style:
          'margin-top:4px;padding:8px 10px;background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;font-size:0.78rem;',
        onclick: (e) => e.stopPropagation(),
      },
      h(
        'div',
        {
          style:
            'font-weight:700;color:#334155;margin-bottom:6px;display:flex;justify-content:space-between;',
        },
        h('span', {}, `Lịch sử theo ngày (${days.length} ngày)`),
        h(
          'span',
          {
            style: 'cursor:pointer;color:#64748b;font-weight:500;',
            onclick: onClose,
          },
          'Thu gọn ✕'
        )
      ),
      days.length
        ? h(
            'div',
            {
              style:
                'display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;',
            },
            ...days.map((d) => {
              const bonusText =
                Number(d.bonus_votes) > 0
                  ? ` (${Number(d.base_votes).toLocaleString('vi-VN')} lượt vote + ${Number(d.bonus_votes).toLocaleString('vi-VN')} bonus)`
                  : ` (${Number(d.base_votes).toLocaleString('vi-VN')} lượt vote)`
              return h(
                'div',
                {
                  style:
                    'display:flex;justify-content:space-between;align-items:center;padding:4px 0;border-bottom:1px dashed #e2e8f0;',
                },
                h('span', { style: 'font-weight:600;color:#0f172a;' }, formatDateVi(d.vote_date)),
                h(
                  'span',
                  { style: 'color:#334155;' },
                  h('strong', {}, `${Number(d.final_votes).toLocaleString('vi-VN')} vote`),
                  h('span', { style: 'color:#64748b;font-size:0.74rem;' }, bonusText)
                )
              )
            })
          )
        : h(
            'div',
            { style: 'color:#94a3b8;font-style:italic;' },
            'Chưa có dữ liệu vote theo ngày.'
          )
    )
  }

  function buildSiteSwitcher() {
    const tabs = [
      { id: 'ALL', label: `Tất cả (${cachedTeams.length + cachedAdmins.length})` },
      { id: 'TEAMS', label: `Các Team (${cachedTeams.length})` },
      { id: 'ADMINS', label: `Admin (${cachedAdmins.length})` },
    ]

    return h(
      'div',
      {
        role: 'tablist',
        'aria-label': 'Chuyển chế độ xem Team và Admin',
        style:
          'display:inline-flex;align-items:center;gap:4px;padding:4px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:10px;margin:4px 0 12px;',
      },
      ...tabs.map((tab) => {
        const active = viewSite === tab.id
        return h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': active ? 'true' : 'false',
            style: active
              ? 'background:#0f172a;color:#ffffff;border:none;border-radius:7px;padding:6px 14px;font-size:0.84rem;font-weight:700;cursor:pointer;box-shadow:0 1px 2px rgba(15,23,42,0.12);'
              : 'background:transparent;color:#475569;border:none;border-radius:7px;padding:6px 14px;font-size:0.84rem;font-weight:600;cursor:pointer;',
            onclick: () => {
              viewSite = tab.id
              renderDashboard()
              renderAdminsSection()
            },
          },
          tab.label
        )
      })
    )
  }

  function renderDashboard() {
    const breakdown = cachedStats?.teams_breakdown || []
    const statsMap = Object.fromEntries(breakdown.map((b) => [b.team_id, b]))

    const totalMembers =
      cachedStats?.total_members ?? cachedUsers.filter((u) => TEAM_ROLES.has(u.role)).length
    const unassignedCount =
      cachedStats?.unassigned_count ??
      cachedUsers.filter((u) => TEAM_ROLES.has(u.role) && !u.team_id).length
    const doneToday = cachedStats?.done_today ?? 0
    const doneTotal = cachedStats?.done_total ?? 0

    const todaySummaryMap = {}
    const allSummaryMap = {}
    if (cachedVoteReport?.today?.rows && cachedVoteReport?.all?.rows) {
      try {
        const todayNorm = summarizeVoteRows(cachedVoteReport.today.rows).rows
        const allNorm = summarizeVoteRows(cachedVoteReport.all.rows).rows
        cachedVoteReport.today.rows.forEach((raw, idx) => {
          todaySummaryMap[raw.team_id || raw.team_name] = todayNorm[idx]
        })
        cachedVoteReport.all.rows.forEach((raw, idx) => {
          allSummaryMap[raw.team_id || raw.team_name] = allNorm[idx]
        })
      } catch {
        // Fallback sang statsMap
      }
    }

    const historyByTeam = {}
    for (const item of cachedTeamHistory) {
      if (!historyByTeam[item.team_id]) historyByTeam[item.team_id] = []
      historyByTeam[item.team_id].push(item)
    }

    const nameInput = h('input', {
      class: 'input',
      required: true,
      placeholder: 'Tên team mới (VD: Team 9)',
      'aria-label': 'Tên team mới',
      style: 'width:210px;',
    })
    const addBtn = h(
      'button',
      { class: 'btn btn-primary', type: 'submit', style: 'white-space:nowrap;' },
      '+ Tạo team'
    )
    const createForm = h(
      'form',
      {
        style: 'display:inline-flex;align-items:center;gap:8px;margin:0;',
        onsubmit: async (e) => {
          e.preventDefault()
          if (!nameInput.value.trim()) return
          addBtn.disabled = true
          try {
            await createTeam(nameInput.value.trim())
            nameInput.value = ''
            say('Đã tạo team mới.')
            await load({ includeDirectory: false })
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

    const csvInput = h('input', {
      type: 'file',
      accept: '.csv,text/csv',
      style: 'display:none;',
      onchange: async (e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        importBtn.disabled = true
        try {
          const text = await file.text()
          const parsedRows = parseMembersCsv(text, 'team')
          const res = await importTeamMembersCsv(parsedRows)
          const errNote = res.errors?.length
            ? ` | Lỗi ${res.errors.length} dòng: ${res.errors[0]}`
            : ''
          say(
            `Import xong: thêm mới ${res.inserted}, cập nhật ${res.updated}.${errNote}`,
            Boolean(res.errors?.length)
          )
          await load({ includeDirectory: true })
        } catch (err) {
          say(err.message, true)
        } finally {
          importBtn.disabled = false
        }
      },
    })

    const importBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        style: 'white-space:nowrap;',
        title: 'Import CSV (cột: name, sđt, zalo, email, role, team, nhóm)',
        onclick: () => csvInput.click(),
      },
      'Import CSV'
    )

    const refreshBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost',
        style: 'white-space:nowrap;',
        title: 'Tải lại số liệu vote mới nhất',
        onclick: () => load({ includeDirectory: true }),
      },
      'Làm mới'
    )

    const kpiGrid = h(
      'div',
      { class: 'team-kpi-grid' },
      ...[
        ['Tổng nhân sự (Leader + Reviewer + Member)', totalMembers],
        ['Chưa phân team', unassignedCount],
      ].map(([label, val]) =>
        h(
          'div',
          { class: 'team-kpi-box' },
          h('div', { class: 'team-kpi-label' }, label),
          h('div', { class: 'team-kpi-value' }, String(val))
        )
      ),
      voteKpi('Done hôm nay (Toàn hệ thống)', doneToday, cachedVoteReport, 'today', voteReportState),
      voteKpi('Tổng Done (Toàn hệ thống)', doneTotal, cachedVoteReport, 'all', voteReportState)
    )

    const showTeams = viewSite === 'ALL' || viewSite === 'TEAMS'

    const teamCards = showTeams
      ? cachedTeams.map((t) => {
          const teamUsers = (cachedTeamUsers || cachedUsers).filter(
            (u) => u.team_id === t.id && TEAM_ROLES.has(u.role)
          )
          const leaders = teamUsers.filter((u) => u.role === 'leader')
          const reviewers = teamUsers.filter((u) => u.role === 'reviewer' || u.is_reviewer)
          const membersOnly = teamUsers.filter(
            (u) => u.role !== 'leader' && u.role !== 'reviewer' && !u.is_reviewer
          )
          const stFallback = statsMap[t.id] || { done_today: 0, done_total: 0 }
          const totalInTeam = stFallback.member_count ?? teamUsers.length
          const todayRow = todaySummaryMap[t.id] || todaySummaryMap[t.name]
          const allRow = allSummaryMap[t.id] || allSummaryMap[t.name]
          const isSelected = selectedTeamFilter === t.id
          const isHistoryOpen = expandedTeamHistory.has(t.id)
          const teamDays = historyByTeam[t.id] || []

          const historyToggleBtn = h(
            'button',
            {
              type: 'button',
              title: 'Xem lịch sử vote qua từng ngày',
              'aria-label': 'Xem lịch sử vote qua từng ngày',
              style: `background:${isHistoryOpen ? '#1e293b' : '#e2e8f0'};color:${isHistoryOpen ? '#fff' : '#334155'};border:none;border-radius:999px;padding:1px 7px;font-size:0.75rem;font-weight:700;cursor:pointer;line-height:1.3;`,
              onclick: (e) => {
                e.stopPropagation()
                if (expandedTeamHistory.has(t.id)) {
                  expandedTeamHistory.delete(t.id)
                } else {
                  expandedTeamHistory.add(t.id)
                }
                renderDashboard()
              },
            },
            isHistoryOpen ? '▴' : '▾'
          )

          const delBtn = h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm btn-text-danger',
              style: 'padding: 2px 6px; font-size: 0.78rem;',
              title: `Xóa ${t.name}`,
              onclick: async (e) => {
                e.stopPropagation()
                const extraNote =
                  totalInTeam > 0
                    ? ` Toàn bộ ${totalInTeam} thành viên trong team sẽ chuyển về "Chưa phân team" (Leader về Member).`
                    : ''
                if (!(await confirmDialog(`Xóa "${t.name}"?${extraNote}`, 'Xóa team'))) return

                delBtn.disabled = true
                try {
                  await deleteTeam(t.id)
                  if (selectedTeamFilter === t.id) selectedTeamFilter = 'ALL'
                  memberPage = 1
                  say(`Đã xóa ${t.name}.`)
                  await load({ includeDirectory: true })
                } catch (err) {
                  say(err.message, true)
                  delBtn.disabled = false
                }
              },
            },
            'Xóa'
          )

          const dailyPanel = isHistoryOpen
            ? buildDailyPanel(teamDays, () => {
                expandedTeamHistory.delete(t.id)
                renderDashboard()
              })
            : null

          return h(
            'section',
            {
              class: 'team-mini-card',
              style: `display:flex;flex-direction:column;gap:8px;min-width:0;${
                isSelected
                  ? 'border-color:#1e293b;background:#f1f5f9;box-shadow:0 0 0 1px #1e293b;'
                  : ''
              }`,
              onclick: () => {
                selectedTeamFilter = isSelected ? 'ALL' : t.id
                memberPage = 1
                loadDirectoryOnly()
                renderDashboard()
              },
            },
            h(
              'div',
              { class: 'team-mini-top' },
              h('span', { class: 'team-mini-name' }, t.name),
              h(
                'div',
                { style: 'display:flex;align-items:center;gap:6px;' },
                h('span', { class: 'team-mini-count' }, `${totalInTeam} người`),
                delBtn
              )
            ),
            h(
              'div',
              {
                style:
                  'font-size:0.82rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
              },
              `Leader: ${leaders.length ? leaders.map((l) => l.name).join(', ') : 'Chưa có'}`
            ),
            h(
              'div',
              {
                style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:0.76rem;',
              },
              h(
                'span',
                {
                  style:
                    'background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:999px;font-weight:600;',
                },
                `Leader: ${leaders.length}`
              ),
              h(
                'span',
                {
                  style:
                    'background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:999px;font-weight:600;',
                  title: reviewers.map((reviewer) => reviewer.name).join(', '),
                },
                `Reviewer: ${reviewers.length}`
              ),
              h(
                'span',
                {
                  style:
                    'background:#f1f5f9;color:#334155;padding:2px 8px;border-radius:999px;font-weight:600;',
                },
                `Member: ${membersOnly.length}`
              ),
              reviewers.length
                ? h(
                    'span',
                    {
                      style: 'color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
                      title: reviewers.map((reviewer) => reviewer.name).join(', '),
                    },
                    `(${reviewers.map((reviewer) => reviewer.name).join(', ')})`
                  )
                : null
            ),
            h(
              'div',
              {
                style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:2px;',
              },
              buildMetricBox('Hôm nay', todayRow, stFallback.done_today, null),
              buildMetricBox('Tổng cộng', allRow, stFallback.done_total, historyToggleBtn)
            ),
            dailyPanel
          )
        })
      : []

    dashboardMount.replaceChildren(
      h(
        'div',
        { class: 'team-dash-card' },
        h(
          'div',
          {
            class: 'team-dash-header',
            style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;',
          },
          h('h3', { style: 'margin:0;' }, 'Dashboard Tổng Quan Các Team & Admin'),
          h(
            'div',
            { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
            createForm,
            csvInput,
            importBtn,
            refreshBtn
          )
        ),
        kpiGrid,
        buildSiteSwitcher(),
        voteReportState === 'error'
          ? h(
              'p',
              { class: 'notice notice-err' },
              'Chưa tải được báo cáo hệ số từ Supabase. Lượt gốc vẫn hiển thị.'
            )
          : null,
        showTeams
          ? h(
              'div',
              {
                class: 'team-overview-grid',
                style:
                  'display:grid;grid-template-columns:repeat(auto-fill, minmax(400px, 1fr));gap:14px;',
              },
              ...teamCards
            )
          : null
      )
    )
  }

  function renderAdminsSection() {
    const showAdmins = viewSite === 'ALL' || viewSite === 'ADMINS'
    if (!showAdmins || !cachedAdmins.length) {
      adminsMount.replaceChildren()
      return
    }

    const statsByAdmin = Object.fromEntries(cachedAdminStats.map((s) => [s.admin_id, s]))
    const historyByAdmin = {}
    for (const item of cachedAdminHistory) {
      if (!historyByAdmin[item.admin_id]) historyByAdmin[item.admin_id] = []
      historyByAdmin[item.admin_id].push(item)
    }

    const adminCards = cachedAdmins.map((adm) => {
      const st = statsByAdmin[adm.id]
      const todayRow = st
        ? {
            base: Number(st.today_base || 0),
            bonus: Number(st.today_bonus || 0),
            final: Number(st.today_final || 0),
            x2: Number(st.today_x2 || 0),
            x3: Number(st.today_x3 || 0),
            x5: Number(st.today_x5 || 0),
          }
        : { base: 0, bonus: 0, final: 0 }

      const allRow = st
        ? {
            base: Number(st.all_base || 0),
            bonus: Number(st.all_bonus || 0),
            final: Number(st.all_final || 0),
            x2: Number(st.all_x2 || 0),
            x3: Number(st.all_x3 || 0),
            x5: Number(st.all_x5 || 0),
          }
        : { base: 0, bonus: 0, final: 0 }

      const isHistoryOpen = expandedAdminHistory.has(adm.id)
      const adminDays = historyByAdmin[adm.id] || []

      const historyToggleBtn = h(
        'button',
        {
          type: 'button',
          title: 'Xem lịch sử vote qua từng ngày',
          'aria-label': 'Xem lịch sử vote qua từng ngày',
          style: `background:${isHistoryOpen ? '#1e293b' : '#e2e8f0'};color:${isHistoryOpen ? '#fff' : '#334155'};border:none;border-radius:999px;padding:1px 7px;font-size:0.75rem;font-weight:700;cursor:pointer;line-height:1.3;`,
          onclick: (e) => {
            e.stopPropagation()
            if (expandedAdminHistory.has(adm.id)) {
              expandedAdminHistory.delete(adm.id)
            } else {
              expandedAdminHistory.add(adm.id)
            }
            renderAdminsSection()
          },
        },
        isHistoryOpen ? '▴' : '▾'
      )

      const dailyPanel = isHistoryOpen
        ? buildDailyPanel(adminDays, () => {
            expandedAdminHistory.delete(adm.id)
            renderAdminsSection()
          })
        : null

      return h(
        'section',
        {
          class: 'team-mini-card',
          style: 'display:flex;flex-direction:column;gap:8px;cursor:default;min-width:0;',
        },
        h(
          'div',
          { class: 'team-mini-top' },
          h('span', { class: 'team-mini-name' }, adm.name),
          h(
            'span',
            {
              class: 'team-mini-count',
              style: 'background:#ede9fe;color:#5b21b6;font-weight:700;',
            },
            'Admin'
          )
        ),
        adm.code
          ? h('div', { style: 'font-size:0.8rem;color:#64748b;' }, `Mã code: ${adm.code}`)
          : null,
        h(
          'div',
          {
            style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:2px;',
          },
          buildMetricBox('Hôm nay', todayRow, 0, null),
          buildMetricBox('Tổng cộng', allRow, 0, historyToggleBtn)
        ),
        dailyPanel
      )
    })

    adminsMount.replaceChildren(
      h(
        'div',
        { class: 'team-dash-card' },
        h(
          'div',
          { class: 'team-dash-header' },
          h('h3', {}, `Thống Kê Vote Của Từng Admin (${cachedAdmins.length} Admin)`)
        ),
        h(
          'div',
          {
            class: 'team-overview-grid',
            style:
              'display:grid;grid-template-columns:repeat(auto-fill, minmax(400px, 1fr));gap:14px;',
          },
          ...adminCards
        )
      )
    )
  }

  function renderAssignmentTable() {
    const q = searchQuery.trim().toLowerCase()
    const filteredUsers = cachedUsers.filter((u) => {
      if (selectedTeamFilter === 'UNASSIGNED' && u.team_id) return false
      if (
        selectedTeamFilter !== 'ALL' &&
        selectedTeamFilter !== 'UNASSIGNED' &&
        u.team_id !== selectedTeamFilter
      ) {
        return false
      }
      if (q) {
        const hay = `${u.name || ''} ${u.code || ''} ${u.zalo || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const hasServerPaging = totalDirectoryCount > cachedUsers.length
    const effectiveTotal = hasServerPaging && !q && selectedTeamFilter === 'ALL'
      ? totalDirectoryCount
      : filteredUsers.length
    const totalPages = Math.max(1, Math.ceil(effectiveTotal / MEMBERS_PAGE_SIZE))
    if (memberPage > totalPages) memberPage = totalPages

    const pageUsers = hasServerPaging
      ? filteredUsers
      : filteredUsers.slice((memberPage - 1) * MEMBERS_PAGE_SIZE, memberPage * MEMBERS_PAGE_SIZE)

    const filterPills = h(
      'div',
      { class: 'team-filter-bar' },
      h(
        'button',
        {
          class: `team-pill ${selectedTeamFilter === 'ALL' ? 'active' : ''}`,
          onclick: () => {
            selectedTeamFilter = 'ALL'
            memberPage = 1
            renderDashboard()
            loadDirectoryOnly()
          },
        },
        `Tất cả (${totalDirectoryCount || cachedUsers.length})`
      ),
      h(
        'button',
        {
          class: `team-pill ${selectedTeamFilter === 'UNASSIGNED' ? 'active' : ''}`,
          onclick: () => {
            selectedTeamFilter = 'UNASSIGNED'
            memberPage = 1
            renderDashboard()
            loadDirectoryOnly()
          },
        },
        `Chưa phân team (${cachedStats?.unassigned_count ?? cachedUsers.filter((u) => !u.team_id).length})`
      ),
      ...cachedTeams.map((t) =>
        h(
          'button',
          {
            class: `team-pill ${selectedTeamFilter === t.id ? 'active' : ''}`,
            onclick: () => {
              selectedTeamFilter = t.id
              memberPage = 1
              renderDashboard()
              loadDirectoryOnly()
            },
          },
          `${t.name} (${t.member_count ?? cachedUsers.filter((u) => u.team_id === t.id).length})`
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
        memberPage = 1
        clearTimeout(searchTimer)
        searchTimer = setTimeout(() => {
          if (alive) loadDirectoryOnly()
        }, 300)
      },
    })

    const tbody = h('tbody')
    for (const u of pageUsers) {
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
        h('option', { value: 'reviewer' }, 'Reviewer'),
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
              const roleLabel =
                roleSelect.value === 'leader'
                  ? 'Leader'
                  : roleSelect.value === 'reviewer'
                    ? 'Reviewer'
                    : 'Member'
              say(`Đã cập nhật ${u.name} → ${roleLabel}.`)
              await load({ includeDirectory: true })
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
          h(
            'td',
            {},
            h('strong', {}, u.name),
            u.code ? h('div', { style: 'font-size:0.78rem;color:#64748b;' }, u.code) : ''
          ),
          h('td', {}, teamSelect),
          h('td', {}, roleSelect),
          h('td', {}, saveBtn)
        )
      )
    }

    const prevBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: memberPage <= 1,
        onclick: () => {
          if (memberPage <= 1) return
          memberPage -= 1
          loadDirectoryOnly()
        },
      },
      '« Trang trước'
    )

    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: memberPage >= totalPages,
        onclick: () => {
          if (memberPage >= totalPages) return
          memberPage += 1
          loadDirectoryOnly()
        },
      },
      'Trang sau »'
    )

    const paginationBar = h(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;',
      },
      h(
        'span',
        { class: 'muted', style: 'font-size:0.8rem;' },
        `Tối đa ${MEMBERS_PAGE_SIZE} nhân sự / trang • Tổng ${effectiveTotal} nhân sự`
      ),
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;' },
        prevBtn,
        h('span', { style: 'font-size:0.82rem;font-weight:600;' }, `Trang ${memberPage} / ${totalPages}`),
        nextBtn
      )
    )

    assignMount.replaceChildren(
      h(
        'div',
        { class: 'team-dash-card' },
        h(
          'div',
          { class: 'team-dash-header', style: 'flex-wrap:wrap;gap:8px;' },
          h('h3', {}, `Phân bổ nhân sự (${pageUsers.length} / trang ${memberPage})`),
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
        ),
        paginationBar
      )
    )
  }

  // Chỉ tải riêng 100 nhân sự của trang hiện tại khi chuyển trang / lọc team / tìm kiếm
  async function loadDirectoryOnly() {
    try {
      const offset = (memberPage - 1) * MEMBERS_PAGE_SIZE
      const dirRes = await directory({
        limit: MEMBERS_PAGE_SIZE,
        offset,
        q: searchQuery.trim() || '',
        teamFilter: selectedTeamFilter,
      }).catch(() => directory())
      if (!alive) return

      const rawDir = Array.isArray(dirRes) ? dirRes : (dirRes?.items || dirRes?.rows || [])
      const srvDirTotal = Array.isArray(dirRes)
        ? Number(rawDir[0]?.total_count)
        : Number(dirRes?.total_count ?? dirRes?.total)

      cachedUsers = rawDir
      totalDirectoryCount = Number.isFinite(srvDirTotal) && srvDirTotal >= 0
        ? srvDirTotal
        : rawDir.length
      renderAssignmentTable()
    } catch (err) {
      say(err.message, true)
    }
  }

  function parseDirectoryPage(response) {
    const items = Array.isArray(response)
      ? response
      : (response?.items || response?.rows || [])
    const rawTotal = Array.isArray(response)
      ? items[0]?.total_count
      : (response?.total_count ?? response?.total)
    const parsedTotal = Number(rawTotal)

    return {
      items,
      total: rawTotal == null || !Number.isFinite(parsedTotal) ? null : Math.max(0, parsedTotal),
    }
  }

  async function loadAllTeamUsers(version) {
    const firstResponse = await directory({
      limit: MEMBERS_PAGE_SIZE,
      offset: 0,
      teamFilter: 'ALL',
    })
    if (!alive || version !== loadVersion) return null

    const firstPage = parseDirectoryPage(firstResponse)
    const users = [...firstPage.items]
    const seenIds = new Set(
      firstPage.items.filter((user) => user.id != null).map((user) => String(user.id))
    )
    let offset = MEMBERS_PAGE_SIZE

    while (
      firstPage.total == null
        ? users.length >= offset
        : offset < firstPage.total
    ) {
      if (!alive || version !== loadVersion) return null

      const offsets = []
      for (let i = 0; i < 8; i++) {
        const nextOffset = offset + i * MEMBERS_PAGE_SIZE
        if (firstPage.total != null && nextOffset >= firstPage.total) break
        offsets.push(nextOffset)
      }
      if (!offsets.length) break

      const pages = await Promise.all(
        offsets.map((pageOffset) =>
          directory({
            limit: MEMBERS_PAGE_SIZE,
            offset: pageOffset,
            teamFilter: 'ALL',
          })
        )
      )
      if (!alive || version !== loadVersion) return null

      const parsedPages = pages.map(parseDirectoryPage)
      for (const page of parsedPages) {
        for (const user of page.items) {
          if (user.id == null || !seenIds.has(String(user.id))) {
            users.push(user)
            if (user.id != null) seenIds.add(String(user.id))
          }
        }
      }

      offset += offsets.length * MEMBERS_PAGE_SIZE
      if (firstPage.total == null && parsedPages.some((page) => page.items.length < MEMBERS_PAGE_SIZE)) {
        break
      }
    }

    return users
  }

  async function load({ includeDirectory = true } = {}) {
    const version = ++loadVersion
    cachedVoteReport = null
    voteReportState = 'loading'
    try {
      const offset = (memberPage - 1) * MEMBERS_PAGE_SIZE
      const [dirRes, teams, stats, admins] = await Promise.all([
        includeDirectory
          ? directory({
              limit: MEMBERS_PAGE_SIZE,
              offset,
              q: searchQuery.trim() || '',
              teamFilter: selectedTeamFilter,
            }).catch(() => directory())
          : Promise.resolve(null),
        listTeams(),
        dashboardStats(null),
        listAdmins().catch(() => []),
      ])
      if (!alive || version !== loadVersion) return

      if (dirRes !== null) {
        const rawDir = Array.isArray(dirRes) ? dirRes : (dirRes?.items || dirRes?.rows || [])
        const srvDirTotal = Array.isArray(dirRes)
          ? Number(rawDir[0]?.total_count)
          : Number(dirRes?.total_count ?? dirRes?.total)
        cachedUsers = rawDir
        totalDirectoryCount = Number.isFinite(srvDirTotal) && srvDirTotal >= 0
          ? srvDirTotal
          : rawDir.length
      }

      cachedTeams = teams
      cachedStats = stats
      cachedAdmins = Array.isArray(admins) ? admins : []
      renderDashboard()
      renderAdminsSection()
      renderAssignmentTable()
      say(`Đã tải ${teams.length} team và ${cachedUsers.length} nhân sự (trang ${memberPage}).`)
      if (includeDirectory) {
        loadAllTeamUsers(version)
          .then((users) => {
            if (!users || !alive || version !== loadVersion) return
            cachedTeamUsers = users
            renderDashboard()
          })
          .catch((err) => {
            if (alive && version === loadVersion) {
              say(`Không tải được đầy đủ nhân sự cho thống kê team: ${err.message}`, true)
            }
          })
      }
      try {
        const [report, tHistory, aStats, aHistory] = await Promise.all([
          voteReport(),
          teamDailyHistory().catch(() => []),
          adminVoteStats().catch(() => []),
          adminDailyHistory().catch(() => []),
        ])
        if (!alive || version !== loadVersion) return
        cachedVoteReport = report
        cachedTeamHistory = Array.isArray(tHistory) ? tHistory : []
        cachedAdminStats = Array.isArray(aStats) ? aStats : []
        cachedAdminHistory = Array.isArray(aHistory) ? aHistory : []
        voteReportState = 'ready'
      } catch {
        if (!alive || version !== loadVersion) return
        voteReportState = 'error'
      }
      renderDashboard()
      renderAdminsSection()
    } catch (err) {
      say(err.message, true)
    }
  }

  // Chỉ tự đồng bộ khi có cập nhật thực sự về nhân sự / team / KPI (không chạy theo mỗi lượt vote)
  const unsubRealtime = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) load({ includeDirectory: true })
      }, 1500)
    },
    ['users', 'teams', 'subgroups', 'subgroup_daily_kpis']
  )

  load({ includeDirectory: true })
  return () => {
    alive = false
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
  }
}