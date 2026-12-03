import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { mountStormBanner } from '../components/stormBanner.js'
import { h } from '../utils/dom.js'
import { listMembers, dashboardStats, editMember } from '../services/leader.js'

function renderLeaderWorkTab(container, user) {
  const stormMount = document.createElement('div')
  container.appendChild(stormMount)

  const memberMount = document.createElement('div')
  container.appendChild(memberMount)

  const stopStorm = mountStormBanner(stormMount)
  const stopMember = renderMemberArea(memberMount, user)

  return () => {
    if (typeof stopStorm === 'function') stopStorm()
    if (typeof stopMember === 'function') stopMember()
  }
}

function renderLeaderTeamTab(container, user) {
  let alive = true
  let searchQuery = ''
  let cachedMembers = []

  const status = h('p', { class: 'notice', role: 'status' }, 'Đang tải dữ liệu team…')
  const kpiWrap = h('div')
  const tableWrap = h('div')
  const content = h('div', { class: 'team-dash-card' },
    h('div', { class: 'team-dash-header' },
      h('h3', {}, `Dashboard — ${user.team_name || 'Team của tôi'}`),
      h('span', { class: 'role-badge role-badge--leader' }, 'Leader')
    ),
    status,
    kpiWrap,
    tableWrap
  )
  container.append(content)

  const say = (text, error = false) => {
    if (!alive) return
    status.textContent = text
    status.className = error ? 'notice notice-err' : 'notice'
  }

  function renderTable() {
    const q = searchQuery.trim().toLowerCase()
    const filtered = q
      ? cachedMembers.filter((m) =>
          [m.name, m.email, m.zalo, m.thread].some((v) => (v || '').toLowerCase().includes(q))
        )
      : cachedMembers

    const tbody = h('tbody')
    for (const m of filtered) {
      const isLeader = m.role === 'leader'
      const fields = Object.fromEntries(
        ['name', 'email', 'zalo', 'thread'].map((k) => [
          k,
          h('input', {
            class: 'input',
            value: m[k] || '',
            disabled: isLeader,
            'aria-label': `${k}: ${m.name}`,
          }),
        ])
      )

      const actionCell = isLeader
        ? h('span', { class: 'role-badge role-badge--leader' }, 'Leader')
        : (() => {
            const save = h('button', {
              class: 'btn',
              onclick: async () => {
                if (!fields.name.value.trim()) return say('Tên không được để trống.', true)
                save.disabled = true
                try {
                  await editMember(
                    m.id,
                    Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.value]))
                  )
                  say(`Đã cập nhật thông tin của ${fields.name.value.trim()}.`)
                  await load()
                } catch (err) {
                  say(err.message, true)
                } finally {
                  save.disabled = false
                }
              },
            }, 'Lưu')
            return save
          })()

      tbody.append(
        h(
          'tr',
          {},
          ...Object.values(fields).map((f) => h('td', {}, f)),
          h('td', {}, m.is_active ? 'Hoạt động' : 'Tạm khóa'),
          h('td', {}, actionCell)
        )
      )
    }

    const searchInput = h('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Tìm theo tên, Zalo, Email, Thread…',
      value: searchQuery,
      oninput: (e) => {
        searchQuery = e.target.value
        renderTable()
      },
    })

    tableWrap.replaceChildren(
      h('div', { class: 'team-dash-header', style: 'margin-top: 12px;' },
        h('h3', {}, `Nhân sự trong team (${filtered.length}/${cachedMembers.length})`),
        searchInput
      ),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h('tr', {}, ...['Tên', 'Email', 'Zalo', 'Thread', 'Trạng thái', 'Thao tác'].map((t) => h('th', {}, t)))
          ),
          tbody
        )
      )
    )
  }

  async function load() {
    if (!user.team_id) {
      say('Tài khoản của bạn chưa được gán vào Team nào. Liên hệ Admin để phân bổ.', true)
      return
    }
    try {
      const [members, stats] = await Promise.all([
        listMembers(user.team_id),
        dashboardStats(user.team_id),
      ])
      if (!alive) return
      cachedMembers = members

      const kpis = [
        ['Tổng nhân sự', stats.total_members ?? members.length],
        ['Đang hoạt động', stats.active_members ?? 0],
        ['Done hôm nay', stats.done_today ?? 0],
        ['Tổng lượt Done', stats.done_total ?? 0],
      ]

      kpiWrap.replaceChildren(
        h(
          'div',
          { class: 'team-kpi-grid' },
          ...kpis.map(([label, val]) =>
            h('div', { class: 'team-kpi-box' },
              h('div', { class: 'team-kpi-label' }, label),
              h('div', { class: 'team-kpi-value' }, String(val))
            )
          )
        )
      )

      renderTable()
      say(members.length ? `Đã tải ${members.length} nhân sự của team.` : 'Team hiện chưa có thành viên.')
    } catch (err) {
      say(err.message, true)
    }
  }

  load()
  return () => { alive = false }
}

export function renderLeader(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  const tabs = mountTabs(
    main,
    [
      { id: 'team', label: 'Quản lý Team', render: renderLeaderTeamTab },
      { id: 'work', label: 'Việc của tôi', render: renderLeaderWorkTab },
    ],
    user
  )
  return tabs.stop
}
