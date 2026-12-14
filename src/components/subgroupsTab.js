import { h } from '../utils/dom.js'
import { rpc, rpcAuthed } from '../services/api.js'
import { broadcastBoardChanged, onBoardChanged } from '../services/realtime.js'
import { getCode } from '../services/session.js'
import { toast } from './toast.js'
import { openDialog } from './dialog.js'

const MEMBERS_PER_PAGE = 50

export function renderSubgroupsTab(container, user) {
  let alive = true
  let loadVersion = 0
  let activeLoadPromise = null
  let pendingLoad = false
  let rtTimer = null
  let searchTimer = null
  const isAdmin = user.role === 'admin'
  const canManageMemberKpi = user.role === 'leader'
  let teams = []
  let members = []
  let totalMembersCount = 0
  let memberPage = 1
  let report = []
  let memberProgressMap = {}
  let selectedDate = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  let selectedTeamFilter = 'ALL'
  let selectedSubgroupFilter = 'ALL'
  let memberSearchQuery = ''
  const selectedMemberIds = new Set()
  const bulkMemberKpiInput = h('input', {
    class: 'input',
    type: 'number',
    min: '0',
    step: '1',
    placeholder: 'KPI cá nhân / ngày',
    style: 'width:120px;',
    'aria-label': 'KPI mặc định mỗi ngày',
  })

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải dữ liệu nhóm nhỏ & KPI…')
  const filterTabsBar = h('div', {
    style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 14px;',
  })
  const kpiSection = h('div')
  const subManageSection = h('div')
  const assignSection = h('div')

  const dateInput = h('input', {
    class: 'input',
    type: 'date',
    value: selectedDate,
    style: 'max-width:165px;',
    onchange: (e) => {
      selectedDate = e.target.value
      memberPage = 1
      load()
    },
  })

  const openCreateModalBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      style: 'white-space:nowrap;',
      onclick: () => openCreateSubgroupModal(),
    },
    '+ Tạo nhóm nhỏ'
  )

  const openBulkKpiBtn = isAdmin
    ? h(
        'button',
        {
          type: 'button',
          class: 'btn',
          style: 'white-space:nowrap;',
          onclick: () => openBulkKpiModal(),
        },
        'Giao KPI hàng loạt'
      )
    : null

  const root = h(
    'div',
    { class: 'team-dash-card' },
    h(
      'div',
      {
        class: 'team-dash-header',
        style: 'display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;',
      },
      h(
        'h3',
        { style: 'margin:0;' },
        isAdmin
          ? 'Quản lý Nhóm nhỏ & Giao KPI ngày'
          : `Nhóm nhỏ & Tiến độ KPI — ${user.team_name || 'Team'}`
      ),
      h(
        'div',
        { style: 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;' },
        h('label', { style: 'font-size:13px; font-weight:600; white-space:nowrap;' }, 'Ngày KPI:'),
        dateInput,
        openCreateModalBtn,
        openBulkKpiBtn,
        h('button', { class: 'btn', style: 'white-space:nowrap;', onclick: () => load() }, 'Làm mới')
      )
    ),
    filterTabsBar,
    statusLine,
    kpiSection,
    subManageSection,
    assignSection
  )
  container.append(root)

  function getTeamIdByName(teamName) {
    const found = teams.find((t) => t.name === teamName)
    return found ? found.id : null
  }

  function getSubgroupNameById(subgroupId, fallback = '') {
    if (fallback) return String(fallback).trim()
    for (const t of teams) {
      const found = (t.subgroups || []).find((s) => s.id === subgroupId)
      if (found) return found.name
    }
    return ''
  }

  function getMemberDoneKpi(m) {
    const idKey = String(m.id ?? m.user_id ?? '').trim().toLowerCase()
    const codeKey = String(m.code ?? m.user_code ?? '').trim().toUpperCase()
    const stat =
      (idKey && memberProgressMap[idKey]) ||
      (codeKey && memberProgressMap[codeKey]) ||
      null
    const done = Number(stat?.done_today ?? stat?.done_count ?? m.done_votes ?? m.done_count ?? 0) || 0
    const kpi = Number(stat?.member_kpi ?? 0) || 0
    return { done, kpi }
  }

  async function saveMemberKpi(userIds, rawValue, button, clearSelection = false) {
    const ids = userIds.map(String)
    if (!ids.length) return toast('Hãy chọn ít nhất 1 thành viên.', 'err')
    const value = Number(String(rawValue).trim())
    if (!Number.isFinite(value) || value < 0) return toast('KPI phải là số >= 0.', 'err')

    button.disabled = true
    try {
      const actorCode = String(getCode() || user?.code || '').trim()
      if (!actorCode) throw new Error('Không tìm thấy mã đăng nhập hợp lệ.')

      const dailyKpi = Math.floor(value)
      await rpcAuthed('admin_set_member_daily_kpi', {
        p_code: actorCode,
        p_user_ids: ids,
        p_daily_kpi: dailyKpi,
      })
      await broadcastBoardChanged('member_daily_kpis')
      if (clearSelection) {
        selectedMemberIds.clear()
        bulkMemberKpiInput.value = ''
      }
      toast(`Đã giao KPI ${dailyKpi}/ngày cho ${ids.length} thành viên.`, 'ok')
      await load()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      button.disabled = false
    }
  }

  function renderFilterTabs() {
    if (!teams.length) {
      filterTabsBar.replaceChildren()
      return
    }

    if (selectedTeamFilter !== 'ALL' && !teams.some((t) => t.id === selectedTeamFilter)) {
      selectedTeamFilter = 'ALL'
      selectedSubgroupFilter = 'ALL'
      memberPage = 1
    }

    const totalSubgroups = report.length
    const pillStyle = (active) =>
      active
        ? 'padding:6px 14px;border-radius:999px;font-size:13px;font-weight:700;border:1px solid #1e293b;background:#1e293b;color:#ffffff;cursor:pointer;'
        : 'padding:6px 14px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;cursor:pointer;'

    const buttons = [
      h(
        'button',
        {
          type: 'button',
          style: pillStyle(selectedTeamFilter === 'ALL'),
          onclick: () => {
            selectedTeamFilter = 'ALL'
            selectedSubgroupFilter = 'ALL'
            memberPage = 1
            rerenderFilteredViews()
          },
        },
        `Tất cả (${totalSubgroups})`
      ),
      ...teams.map((t) => {
        const countInTeam = report.filter((r) => r.team_name === t.name).length
        return h(
          'button',
          {
            type: 'button',
            style: pillStyle(selectedTeamFilter === t.id),
            onclick: () => {
              selectedTeamFilter = t.id
              selectedSubgroupFilter = 'ALL'
              memberPage = 1
              rerenderFilteredViews()
            },
          },
          `${t.name} (${countInTeam})`
        )
      }),
    ]

    filterTabsBar.replaceChildren(...buttons)
  }

  function openCreateSubgroupModal() {
    if (!teams.length) {
      toast('Chưa có dữ liệu Team để tạo nhóm nhỏ.', 'err')
      return
    }

    const defaultTeamId =
      selectedTeamFilter !== 'ALL' ? selectedTeamFilter : teams[0]?.id || ''

    const teamSelect = h(
      'select',
      { class: 'input' },
      ...teams.map((t) =>
        h(
          'option',
          { value: t.id, selected: t.id === defaultTeamId },
          `${t.name} (${t.subgroup_count}/10 nhóm)`
        )
      )
    )

    const nameInput = h('input', {
      class: 'input',
      placeholder: 'Nhập tên nhóm nhỏ...',
    })

    const saveBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const teamId = isAdmin ? teamSelect.value : teams[0]?.id
          const name = nameInput.value.trim()
          if (!teamId || !name) return toast('Vui lòng chọn Team và nhập tên nhóm nhỏ.', 'err')
          saveBtn.disabled = true
          try {
            await rpcAuthed('manage_subgroup', {
              p_action: 'create',
              p_team_id: teamId,
              p_name: name,
            })
            d.close()
            toast(`Đã tạo nhóm nhỏ "${name}"`, 'ok')
            await load()
          } catch (err) {
            toast(err.message, 'err')
            saveBtn.disabled = false
          }
        },
      },
      'Tạo nhóm nhỏ'
    )

    const d = openDialog(
      'Tạo nhóm nhỏ mới',
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:12px;' },
        isAdmin
          ? h(
              'div',
              {},
              h('label', { style: 'display:block;font-size:13px;font-weight:600;margin-bottom:4px;' }, 'Thuộc Team lớn'),
              teamSelect
            )
          : null,
        h(
          'div',
          {},
          h('label', { style: 'display:block;font-size:13px;font-weight:600;margin-bottom:4px;' }, 'Tên nhóm nhỏ'),
          nameInput
        )
      ),
      [saveBtn]
    )
    setTimeout(() => nameInput.focus(), 30)
  }

  function openBulkKpiModal() {
    if (!report.length) {
      toast('Chưa có nhóm nhỏ nào để giao KPI.', 'err')
      return
    }

    const scopedList =
      selectedTeamFilter === 'ALL'
        ? report
        : report.filter((r) => getTeamIdByName(r.team_name) === selectedTeamFilter)

    const kpiInput = h('input', {
      class: 'input',
      type: 'number',
      min: '0',
      placeholder: 'Nhập số acc phải Done...',
      style: 'max-width:180px;',
    })

    const applyBtn = h('button', { type: 'button', class: 'btn btn-primary' }, 'Áp dụng')
    const checkboxes = []

    function updateApplyLabel() {
      const checkedCount = checkboxes.filter((c) => c.input.checked).length
      applyBtn.textContent = checkedCount > 0 ? `Áp dụng (${checkedCount} nhóm)` : 'Áp dụng'
    }

    const listBox = h(
      'div',
      {
        style:
          'max-height:280px;overflow-y:auto;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;background:#f8fafc;',
      },
      ...report.map((r) => {
        const preChecked = scopedList.some((x) => x.subgroup_id === r.subgroup_id)
        const cb = h('input', {
          type: 'checkbox',
          checked: preChecked,
          onchange: updateApplyLabel,
        })
        checkboxes.push({ subgroup: r, input: cb })

        return h(
          'label',
          {
            style:
              'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:6px;background:#ffffff;border:1px solid #e2e8f0;cursor:pointer;font-size:13px;',
          },
          h(
            'span',
            { style: 'display:inline-flex;align-items:center;gap:8px;' },
            cb,
            h('strong', {}, `[${r.team_name}] ${r.subgroup_name}`),
            h('span', { style: 'color:#64748b;font-size:12px;' }, `(${r.member_count} TV)`)
          ),
          h(
            'span',
            { style: 'font-size:12px;color:#475569;' },
            `KPI hiện tại: ${r.target_votes ?? 0} acc`
          )
        )
      })
    )

    applyBtn.onclick = async () => {
      const rawVal = kpiInput.value.trim()
      const targetVotes = Number(rawVal)
      if (rawVal === '' || !Number.isFinite(targetVotes) || targetVotes < 0) {
        return toast('Nhập số acc KPI hợp lệ (>= 0).', 'err')
      }
      const chosen = checkboxes.filter((c) => c.input.checked).map((c) => c.subgroup)
      if (!chosen.length) {
        return toast('Chọn ít nhất 1 nhóm nhỏ để áp dụng KPI.', 'err')
      }

      applyBtn.disabled = true
      try {
        await Promise.all(
          chosen.map((sg) =>
            rpcAuthed('set_subgroup_daily_kpi', {
              p_subgroup_id: sg.subgroup_id,
              p_target_votes: targetVotes,
              p_kpi_date: selectedDate,
            })
          )
        )
        d.close()
        toast(`Đã giao KPI ${targetVotes} acc cho ${chosen.length} nhóm nhỏ.`, 'ok')
        await load()
      } catch (err) {
        toast(err.message, 'err')
        applyBtn.disabled = false
      }
    }

    const selectAllBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          checkboxes.forEach((c) => (c.input.checked = true))
          updateApplyLabel()
        },
      },
      'Chọn tất cả'
    )

    const clearAllBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          checkboxes.forEach((c) => (c.input.checked = false))
          updateApplyLabel()
        },
      },
      'Bỏ chọn hết'
    )

    updateApplyLabel()

    const d = openDialog(
      `Giao KPI hàng loạt — Ngày ${selectedDate}`,
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:12px;' },
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
          h('label', { style: 'font-size:13px;font-weight:600;' }, 'Số acc KPI phải Done:'),
          kpiInput,
          h('span', { style: 'font-size:13px;color:#475569;' }, 'acc')
        ),
        h(
          'div',
          { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;' },
          h('span', { style: 'font-size:13px;font-weight:600;' }, 'Chọn nhóm nhỏ áp dụng:'),
          h('div', { style: 'display:flex;gap:6px;' }, selectAllBtn, clearAllBtn)
        ),
        listBox
      ),
      [applyBtn]
    )
    setTimeout(() => kpiInput.focus(), 30)
  }

  function renderKpiReport() {
    const filteredReport =
      selectedTeamFilter === 'ALL'
        ? report
        : report.filter((r) => getTeamIdByName(r.team_name) === selectedTeamFilter)

    if (!filteredReport.length) {
      kpiSection.replaceChildren(
        h('p', { class: 'notice' }, 'Chưa có nhóm nhỏ nào trong mục đang chọn. Bấm "+ Tạo nhóm nhỏ" để thêm mới.')
      )
      return
    }

    const tbody = h('tbody')
    for (const r of filteredReport) {
      const targetVal = Number(r.target_votes ?? 0)
      const doneVal = Number(r.done_votes ?? 0)
      const pct = targetVal > 0 ? Math.min(100, Math.round((doneVal / targetVal) * 100)) : Number(r.completion_pct ?? 0)
      const isCompleted = targetVal > 0 && doneVal >= targetVal

      let kpiCellContent
      if (isAdmin) {
        const kpiInput = h('input', {
          class: 'input',
          type: 'number',
          min: '0',
          value: String(targetVal),
          style: 'width:85px;',
        })

        const saveSingleKpi = async () => {
          saveKpiBtn.disabled = true
          try {
            await rpcAuthed('set_subgroup_daily_kpi', {
              p_subgroup_id: r.subgroup_id,
              p_target_votes: Number(kpiInput.value || 0),
              p_kpi_date: selectedDate,
            })
            toast(`Đã cập nhật KPI ${kpiInput.value} acc cho ${r.subgroup_name}`, 'ok')
            await load()
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            saveKpiBtn.disabled = false
          }
        }

        kpiInput.onkeydown = (e) => {
          if (e.key === 'Enter') saveSingleKpi()
        }

        const saveKpiBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            style: 'padding:5px 10px; font-size:12px;',
            onclick: saveSingleKpi,
          },
          'Lưu'
        )

        kpiCellContent = h(
          'div',
          { style: 'display:flex; gap:6px; align-items:center;' },
          kpiInput,
          h('span', { style: 'font-size:12px;color:#64748b;' }, 'acc'),
          saveKpiBtn
        )
      } else {
        kpiCellContent =
          targetVal > 0
            ? h('strong', { style: 'font-size:14px;' }, `${targetVal} acc`)
            : h('span', { style: 'font-size:12px;color:#94a3b8;' }, 'Chưa giao KPI')
      }

      const progressBar = h(
        'div',
        {
          style:
            'width:100%;max-width:170px;height:6px;background:#e2e8f0;border-radius:999px;overflow:hidden;margin-top:4px;',
        },
        h('div', {
          style: `width:${pct}%;height:100%;background:${isCompleted ? '#16a34a' : '#2563eb'};border-radius:999px;transition:width .2s;`,
        })
      )

      const noReviewerWarn =
        Number(r.reviewer_count) === 0
          ? h('span', { style: 'color:#b91c1c; font-size:11px; font-weight:700; display:block;' }, '⚠ Thiếu người rà soát')
          : h('span', { style: 'color:#15803d; font-size:11px; display:block;' }, `${r.reviewer_count} người rà soát`)

      tbody.append(
        h(
          'tr',
          {},
          h(
            'td',
            {},
            h('strong', {}, r.subgroup_name),
            isAdmin ? h('div', { style: 'font-size:11px; color:var(--muted);' }, r.team_name) : ''
          ),
          h('td', {}, `${r.member_count} TV`, noReviewerWarn),
          h('td', {}, kpiCellContent),
          h(
            'td',
            {},
            h(
              'div',
              { style: 'font-size:13px;' },
              h('strong', { style: isCompleted ? 'color:#15803d;' : '' }, `${doneVal} / ${targetVal} acc`),
              ` (${pct}%)`,
              isCompleted ? ' ✓' : ''
            ),
            progressBar
          ),
          h(
            'td',
            {},
            h('span', { style: 'color:#15803d; font-weight:700;' }, `✓ ${r.verified_votes}`),
            ' | ',
            h('span', { style: 'color:#b45309;' }, `Chờ: ${r.pending_check_votes}`),
            ' | ',
            h('span', { style: 'color:#b91c1c;' }, `Sót: ${r.missing_votes}`)
          )
        )
      )
    }

    kpiSection.replaceChildren(
      h('h4', { style: 'margin:10px 0 8px;' }, `Tiến độ KPI & Dữ liệu Tick Check ngày ${selectedDate}`),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              ...['Nhóm nhỏ', 'Quy mô', 'KPI ngày (Acc phải Done)', 'Tiến độ Done của group', 'Kết quả Rà soát (Tick Check)'].map(
                (t) => h('th', {}, t)
              )
            )
          ),
          tbody
        )
      )
    )
  }

  function renderSubgroupChips() {
    const filteredTeams =
      selectedTeamFilter === 'ALL' ? teams : teams.filter((t) => t.id === selectedTeamFilter)

    const chips = []
    for (const t of filteredTeams) {
      for (const sg of t.subgroups || []) {
        chips.push(
          h(
            'span',
            {
              class: 'subgroup-member-chip',
              style:
                'display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:#f1f5f9; border:1px solid #cbd5e1; font-size:12px;',
            },
            h('strong', {}, isAdmin ? `[${t.name}] ${sg.name}` : sg.name),
            `(${sg.member_count} TV)`,
            h(
              'button',
              {
                style: 'border:none; background:none; color:#dc2626; cursor:pointer; font-weight:700;',
                title: 'Xóa nhóm nhỏ',
                onclick: async () => {
                  if (
                    !window.confirm(
                      `Xóa nhóm "${sg.name}"? Thành viên trong nhóm sẽ chuyển về trạng thái chưa phân nhóm nhỏ.`
                    )
                  )
                    return
                  try {
                    await rpcAuthed('manage_subgroup', { p_action: 'delete', p_subgroup_id: sg.id })
                    toast(`Đã xóa nhóm "${sg.name}"`, 'ok')
                    await load()
                  } catch (err) {
                    toast(err.message, 'err')
                  }
                },
              },
              '×'
            )
          )
        )
      }
    }

    if (!chips.length) {
      subManageSection.replaceChildren()
      return
    }

    subManageSection.replaceChildren(
      h('h4', { style: 'margin:16px 0 8px;' }, 'Danh sách Nhóm nhỏ đang hiển thị (Tối đa 10 nhóm / Team lớn)'),
      h('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, ...chips)
    )
  }

  function renderMemberAssignment() {
    const assignableBase = members.filter((m) => {
      const role = String(m.role || '').trim().toLowerCase()
      if (role === 'admin' || role === 'leader') return false
      if (selectedTeamFilter !== 'ALL' && m.team_id !== selectedTeamFilter) return false
      return true
    })

    const subgroupNames = []
    const seenSubgroups = new Set()
    const scopedTeams =
      selectedTeamFilter === 'ALL' ? teams : teams.filter((t) => t.id === selectedTeamFilter)

    for (const t of scopedTeams) {
      for (const sg of t.subgroups || []) {
        const name = String(sg.name || '').trim()
        if (name && !seenSubgroups.has(name)) {
          seenSubgroups.add(name)
          subgroupNames.push(name)
        }
      }
    }
    for (const m of assignableBase) {
      const name = getSubgroupNameById(m.subgroup_id, m.subgroup_name || m.subgroup)
      if (name && !seenSubgroups.has(name)) {
        seenSubgroups.add(name)
        subgroupNames.push(name)
      }
    }

    const unassignedSubCount = assignableBase.filter(
      (m) => !getSubgroupNameById(m.subgroup_id, m.subgroup_name || m.subgroup)
    ).length

    if (selectedSubgroupFilter !== 'ALL') {
      const stillValid =
        selectedSubgroupFilter === 'NONE'
          ? unassignedSubCount > 0
          : subgroupNames.includes(selectedSubgroupFilter)
      if (!stillValid) selectedSubgroupFilter = 'ALL'
    }

    const q = memberSearchQuery.trim().toLowerCase()
    const filteredAssignable = assignableBase.filter((m) => {
      const sgName = getSubgroupNameById(m.subgroup_id, m.subgroup_name || m.subgroup)
      if (selectedSubgroupFilter === 'NONE' && sgName) return false
      if (
        selectedSubgroupFilter !== 'ALL' &&
        selectedSubgroupFilter !== 'NONE' &&
        sgName !== selectedSubgroupFilter
      ) {
        return false
      }
      if (q) {
        const hay = `${m.name || ''} ${m.code || ''} ${sgName}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const totalFiltered = filteredAssignable.length
    const totalPages = Math.max(1, Math.ceil(totalFiltered / MEMBERS_PER_PAGE))
    if (memberPage > totalPages) memberPage = totalPages

    const pagedMembers = filteredAssignable.slice(
      (memberPage - 1) * MEMBERS_PER_PAGE,
      memberPage * MEMBERS_PER_PAGE
    )

    const pillStyle = (active) =>
      active
        ? 'padding:5px 12px;border-radius:999px;font-size:12.5px;font-weight:700;border:1px solid #1e293b;background:#1e293b;color:#ffffff;cursor:pointer;'
        : 'padding:5px 12px;border-radius:999px;font-size:12.5px;font-weight:600;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;cursor:pointer;'

    const subgroupFilterPills = h(
      'div',
      { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px;' },
      h(
        'button',
        {
          type: 'button',
          style: pillStyle(selectedSubgroupFilter === 'ALL'),
          onclick: () => {
            selectedSubgroupFilter = 'ALL'
            memberPage = 1
            renderMemberAssignment()
          },
        },
        `Tất cả (${assignableBase.length})`
      ),
      ...subgroupNames.map((sgName) => {
        const cnt = assignableBase.filter(
          (m) => getSubgroupNameById(m.subgroup_id, m.subgroup_name || m.subgroup) === sgName
        ).length
        return h(
          'button',
          {
            type: 'button',
            style: pillStyle(selectedSubgroupFilter === sgName),
            onclick: () => {
              selectedSubgroupFilter = sgName
              memberPage = 1
              renderMemberAssignment()
            },
          },
          `${sgName} (${cnt})`
        )
      }),
      unassignedSubCount > 0
        ? h(
            'button',
            {
              type: 'button',
              style: pillStyle(selectedSubgroupFilter === 'NONE'),
              onclick: () => {
                selectedSubgroupFilter = 'NONE'
                memberPage = 1
                renderMemberAssignment()
              },
            },
            `Chưa có nhóm nhỏ (${unassignedSubCount})`
          )
        : null
    )

    const searchInput = h('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Tìm tên, mã hoặc nhóm nhỏ…',
      value: memberSearchQuery,
      style: 'max-width:220px;',
      oninput: (e) => {
        memberSearchQuery = e.target.value
        memberPage = 1
        clearTimeout(searchTimer)
        searchTimer = setTimeout(() => {
          if (alive) renderMemberAssignment()
        }, 200)
      },
    })

    const allFilteredSelected =
      filteredAssignable.length > 0 &&
      filteredAssignable.every((m) => selectedMemberIds.has(String(m.id)))
    const someFilteredSelected = filteredAssignable.some((m) => selectedMemberIds.has(String(m.id)))
    const selectAllCb = h('input', {
      type: 'checkbox',
      'aria-label': 'Chọn tất cả thành viên đang lọc',
      checked: allFilteredSelected,
      onchange: (e) => {
        for (const m of filteredAssignable) {
          const id = String(m.id)
          if (e.target.checked) selectedMemberIds.add(id)
          else selectedMemberIds.delete(id)
        }
        renderMemberAssignment()
      },
    })
    selectAllCb.indeterminate = !allFilteredSelected && someFilteredSelected

    const clearSelectionBtn = selectedMemberIds.size
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            onclick: () => {
              selectedMemberIds.clear()
              renderMemberAssignment()
            },
          },
          'Bỏ chọn'
        )
      : null
    const bulkKpiBtn = canManageMemberKpi
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            disabled: selectedMemberIds.size === 0,
            onclick: () =>
              saveMemberKpi([...selectedMemberIds], bulkMemberKpiInput.value, bulkKpiBtn, true),
          },
          'Giao KPI đã chọn'
        )
      : null
    const memberSelectionToolbar = h(
      'div',
      {
        style:
          'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:8px 0;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
      },
      h('strong', { style: 'font-size:12.5px;' }, `Đã chọn: ${selectedMemberIds.size} thành viên`),
      clearSelectionBtn,
      canManageMemberKpi ? bulkMemberKpiInput : null,
      bulkKpiBtn,
      canManageMemberKpi
        ? h('span', { class: 'muted', style: 'font-size:12px;' }, 'KPI cá nhân lặp lại mỗi ngày, tách biệt KPI nhóm')
        : null
    )

    const tbody = h('tbody')

    for (const m of pagedMembers) {
      const teamObj = teams.find((t) => t.id === m.team_id)
      const subOptions = teamObj ? teamObj.subgroups || [] : []
      const { done, kpi } = getMemberDoneKpi(m)
      const pct = kpi > 0 ? Math.min(100, Math.round((done / kpi) * 100)) : 0
      const isDone = kpi > 0 && done >= kpi
      const memberId = String(m.id)
      const memberCheckbox = h('input', {
        type: 'checkbox',
        checked: selectedMemberIds.has(memberId),
        'aria-label': `Chọn ${m.name}`,
        onchange: (e) => {
          if (e.target.checked) selectedMemberIds.add(memberId)
          else selectedMemberIds.delete(memberId)
          renderMemberAssignment()
        },
      })
      const memberKpiInput = canManageMemberKpi
        ? h('input', {
            class: 'input',
            type: 'number',
            min: '0',
            step: '1',
            style: 'width:86px;padding:4px 6px;font-size:12px;',
            'aria-label': `KPI mặc định mỗi ngày cho ${m.name}`,
          })
        : null
      if (memberKpiInput) memberKpiInput.value = String(kpi)
      const saveMemberKpiBtn = canManageMemberKpi
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              onclick: () =>
                saveMemberKpi([m.id], memberKpiInput.value, saveMemberKpiBtn),
            },
            'Lưu KPI'
          )
        : null

      const subSelect = h(
        'select',
        { class: 'input', style: 'min-width:170px;' },
        h('option', { value: '' }, '— Chưa vào nhóm nhỏ —'),
        ...subOptions.map((sg) => h('option', { value: sg.id, selected: m.subgroup_id === sg.id }, sg.name))
      )

      const revCheckbox = h('input', {
        type: 'checkbox',
        checked: Boolean(m.is_reviewer),
      })

      const saveBtn = h(
        'button',
        {
          class: 'btn',
          style: 'padding:5px 10px; font-size:12px;',
          onclick: async () => {
            saveBtn.disabled = true
            try {
              await rpcAuthed('assign_member_subgroup', {
                p_user_id: m.id,
                p_subgroup_id: subSelect.value || null,
                p_is_reviewer: revCheckbox.checked,
              })
              toast(`Đã cập nhật phân nhóm cho ${m.name}`, 'ok')
              await load()
            } catch (err) {
              toast(err.message, 'err')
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
          h('td', {}, memberCheckbox),
          h('td', {}, h('strong', {}, m.name), h('div', { style: 'font-size:11px; color:var(--muted);' }, m.code)),
          h('td', {}, m.team_name || h('span', { style: 'color:#b91c1c;' }, 'Chưa có Team')),
          h(
            'td',
            {},
            m.team_id ? subSelect : h('span', { style: 'font-size:12px; color:var(--muted);' }, 'Cần gán Team lớn trước')
          ),
          h(
            'td',
            {},
            h(
              'div',
              { style: 'font-size:13px;font-variant-numeric:tabular-nums;' },
              h('strong', { style: isDone ? 'color:#15803d;' : '' }, `${done} / ${kpi}`),
              kpi > 0 ? h('span', { style: 'color:#64748b;font-size:11.5px;' }, ` (${pct}%)`) : null
            ),
            h(
              'div',
              {
                style:
                  'width:96px;height:5px;background:#e2e8f0;border-radius:999px;overflow:hidden;margin-top:4px;',
              },
              h('div', {
                style: `width:${pct}%;height:100%;background:${isDone ? '#16a34a' : '#2563eb'};border-radius:999px;`,
              })
            ),
            canManageMemberKpi
              ? h(
                  'div',
                  { style: 'display:flex;align-items:center;gap:5px;margin-top:6px;' },
                  memberKpiInput,
                  saveMemberKpiBtn
                )
              : null
          ),
          h(
            'td',
            {},
            h(
              'label',
              { style: 'display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-size:13px;' },
              revCheckbox,
              'Rà soát vote'
            )
          ),
          h('td', {}, m.team_id ? saveBtn : '—')
        )
      )
    }

    const prevPageBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: memberPage <= 1,
        onclick: () => {
          if (memberPage <= 1) return
          memberPage -= 1
          renderMemberAssignment()
        },
      },
      '« Trang trước'
    )

    const nextPageBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: memberPage >= totalPages,
        onclick: () => {
          if (memberPage >= totalPages) return
          memberPage += 1
          renderMemberAssignment()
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
        { class: 'muted', style: 'font-size:12.5px;' },
        `Tối đa ${MEMBERS_PER_PAGE} thành viên / trang • Hiển thị ${filteredAssignable.length} thành viên`
      ),
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;' },
        prevPageBtn,
        h('span', { style: 'font-size:13px;font-weight:600;' }, `Trang ${memberPage} / ${totalPages}`),
        nextPageBtn
      )
    )

    assignSection.replaceChildren(
      h(
        'div',
        {
          style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:18px 0 8px;',
        },
        h('h4', { style: 'margin:0;' }, `Phân công Nhóm nhỏ & Role Rà soát vote (${pagedMembers.length} / trang ${memberPage})`),
        searchInput
      ),
      memberSelectionToolbar,
      subgroupFilterPills,
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h(
                'th',
                { style: 'width:64px;' },
                h(
                  'label',
                  { style: 'display:inline-flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;' },
                  selectAllCb,
                  'Tất cả'
                )
              ),
              ...['Thành viên', 'Team lớn', 'Nhóm nhỏ (Subgroup)', 'Done / KPI cá nhân', 'Quyền Rà soát', 'Thao tác'].map(
                (t) => h('th', {}, t)
              )
            )
          ),
          tbody
        )
      ),
      paginationBar
    )
  }

  function rerenderFilteredViews() {
    renderFilterTabs()
    renderKpiReport()
    renderSubgroupChips()
    renderMemberAssignment()
  }

  function normalizeUsersPayload(raw) {
    const list = Array.isArray(raw) ? raw : (raw?.items || raw?.rows || [])
    const srvTotal = Array.isArray(raw)
      ? Number(list[0]?.total_count)
      : Number(raw?.total_count ?? raw?.total)
    return {
      list,
      total: Number.isFinite(srvTotal) && srvTotal >= 0 ? srvTotal : list.length,
    }
  }

  async function loadOnce(version) {
    try {
      const [teamList, userRes, kpiRows, memberRows] = await Promise.all([
        rpcAuthed('admin_list_teams_with_subgroups'),
        rpcAuthed('admin_list_users', { p_limit: 200, p_offset: 0 }),
        rpcAuthed('get_subgroup_progress_report', { p_kpi_date: selectedDate }),
        rpc('get_member_daily_progress', { p_kpi_date: selectedDate, p_code: null }),
      ])
      if (!alive || version !== loadVersion || pendingLoad) return
      teams = teamList || []
      const normalized = normalizeUsersPayload(userRes)
      members = normalized.list
      totalMembersCount = normalized.total
      report = kpiRows || []
      const progressPayload = typeof memberRows === 'string' ? JSON.parse(memberRows) : memberRows
      let rawMemberList
      if (Array.isArray(progressPayload)) {
        rawMemberList = progressPayload
      } else if (Array.isArray(progressPayload?.items)) {
        rawMemberList = progressPayload.items
      } else if (Array.isArray(progressPayload?.rows)) {
        rawMemberList = progressPayload.rows
      } else if (Array.isArray(progressPayload?.data)) {
        rawMemberList = progressPayload.data
      } else if (progressPayload == null) {
        rawMemberList = []
      } else if (
        progressPayload.user_id != null ||
        progressPayload.id != null ||
        progressPayload.user_code != null ||
        progressPayload.code != null
      ) {
        rawMemberList = [progressPayload]
      } else {
        throw new TypeError('Dữ liệu tiến độ KPI thành viên không đúng định dạng.')
      }
      const nextMemberProgressMap = {}
      for (const row of rawMemberList) {
        if (!row || typeof row !== 'object') continue
        const kpiRow = {
          ...row,
          done_today: Number(row.done_today ?? row.done_count ?? 0) || 0,
          member_kpi: Number(row.member_kpi ?? 0) || 0,
        }
        if (row.user_id != null) {
          nextMemberProgressMap[String(row.user_id).trim().toLowerCase()] = kpiRow
        }
        if (row.id != null) nextMemberProgressMap[String(row.id).trim().toLowerCase()] = kpiRow
        const code = row.user_code ?? row.code
        if (code) nextMemberProgressMap[String(code).trim().toUpperCase()] = kpiRow
      }
      memberProgressMap = nextMemberProgressMap

      rerenderFilteredViews()
      statusLine.textContent = `Đã tải ${report.length} nhóm nhỏ.`
      statusLine.className = 'notice'
    } catch (err) {
      if (!alive || version !== loadVersion || pendingLoad) return
      statusLine.textContent = err.message
      statusLine.className = 'notice notice-err'
    }
  }

  function load() {
    if (activeLoadPromise) {
      pendingLoad = true
      return activeLoadPromise
    }

    activeLoadPromise = (async () => {
      do {
        pendingLoad = false
        await loadOnce(++loadVersion)
      } while (alive && pendingLoad)
    })().finally(() => {
      activeLoadPromise = null
    })

    return activeLoadPromise
  }

  const unsubRealtime = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) load()
      }, 4000)
    },
    ['users', 'teams', 'subgroups', 'subgroup_daily_kpis', 'member_daily_kpis']
  )

  load()
  return () => {
    alive = false
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
  }
}
