import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { toast } from './toast.js'
import { parseMembersCsv } from '../utils/memberCsv.js'

export function renderSubgroupsTab(container, user) {
  let alive = true
  const isAdmin = user.role === 'admin'
  let teams = []
  let members = []
  let report = []
  let selectedDate = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải dữ liệu nhóm nhỏ & KPI…')
  const kpiSection = h('div')
  const subManageSection = h('div')
  const assignSection = h('div')

  const dateInput = h('input', {
    class: 'input',
    type: 'date',
    value: selectedDate,
    style: 'max-width:170px;',
    onchange: (e) => {
      selectedDate = e.target.value
      load()
    },
  })

  const csvInput = h('input', {
    type: 'file',
    accept: '.csv,text/csv',
    style: 'display:none;',
    onchange: async (e) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      importCsvBtn.disabled = true
      try {
        const text = await file.text()
        const parsedRows = parseMembersCsv(text, 'subgroup')
        const res = await rpcAuthed('subgroup_import_members_csv', { p_rows: parsedRows })
        const errNote = res.errors?.length ? ` | Lỗi ${res.errors.length} dòng: ${res.errors[0]}` : ''
        toast(
          `Import nhóm xong: thêm mới ${res.inserted}, cập nhật ${res.updated}.${errNote}`,
          res.errors?.length ? 'err' : 'ok'
        )
        await load()
      } catch (err) {
        toast(err.message, 'err')
      } finally {
        importCsvBtn.disabled = false
      }
    },
  })

  const importCsvBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      style: 'white-space:nowrap;',
      title: 'Import CSV thành viên (cột: name, sđt, zalo, email, nhóm)',
      onclick: () => csvInput.click(),
    },
    'Import CSV'
  )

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
          ? 'Quản lý Nhóm nhỏ (Subgroup) & Giao KPI ngày'
          : `Nhóm nhỏ & Tiến độ KPI — ${user.team_name || 'Team'}`
      ),
      h(
        'div',
        { style: 'display:flex; gap:8px; align-items:center; flex-wrap:wrap;' },
        h('label', { style: 'font-size:13px; font-weight:600; white-space:nowrap;' }, 'Ngày KPI:'),
        dateInput,
        csvInput,
        importCsvBtn,
        h('button', { class: 'btn', style: 'white-space:nowrap;', onclick: () => load() }, 'Làm mới')
      )
    ),
    statusLine,
    kpiSection,
    subManageSection,
    assignSection
  )
  container.append(root)

  function renderKpiReport() {
    if (!report.length) {
      kpiSection.replaceChildren(h('p', { class: 'notice' }, 'Chưa có nhóm nhỏ nào. Hãy tạo nhóm nhỏ bên dưới.'))
      return
    }

    const tbody = h('tbody')
    for (const r of report) {
      const kpiInput = h('input', {
        class: 'input',
        type: 'number',
        min: '0',
        value: String(r.target_votes ?? 0),
        style: 'width:95px;',
        disabled: !isAdmin,
      })

      const saveKpiBtn = isAdmin
        ? h(
            'button',
            {
              class: 'btn',
              style: 'padding:5px 10px; font-size:12px;',
              onclick: async () => {
                saveKpiBtn.disabled = true
                try {
                  await rpcAuthed('set_subgroup_daily_kpi', {
                    p_subgroup_id: r.subgroup_id,
                    p_target_votes: Number(kpiInput.value || 0),
                    p_kpi_date: selectedDate,
                  })
                  toast(`Đã giao KPI ${kpiInput.value} lượt cho ${r.subgroup_name}`, 'ok')
                  await load()
                } catch (err) {
                  toast(err.message, 'err')
                } finally {
                  saveKpiBtn.disabled = false
                }
              },
            },
            'Giao KPI'
          )
        : null

      const noReviewerWarn =
        Number(r.reviewer_count) === 0
          ? h('span', { style: 'color:#b91c1c; font-size:11px; font-weight:700; display:block;' }, '⚠ Thiếu người rà soát vote')
          : h('span', { style: 'color:#15803d; font-size:11px; display:block;' }, `${r.reviewer_count} người rà soát`)

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, h('strong', {}, r.subgroup_name), isAdmin ? h('div', { style: 'font-size:11px; color:var(--muted);' }, r.team_name) : ''),
          h('td', {}, `${r.member_count} TV`, noReviewerWarn),
          h('td', {}, h('div', { style: 'display:flex; gap:6px; align-items:center;' }, kpiInput, saveKpiBtn)),
          h('td', {}, h('strong', {}, String(r.done_votes)), ` / ${r.target_votes} (${r.completion_pct}%)`),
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
      h('h4', { style: 'margin:14px 0 8px;' }, `Tiến độ KPI & Dữ liệu Tick Check ngày ${selectedDate}`),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h('tr', {}, ...['Nhóm nhỏ', 'Quy mô', 'KPI ngày', 'Tiến độ Done', 'Kết quả Rà soát (Tick Check)'].map((t) => h('th', {}, t)))
          ),
          tbody
        )
      )
    )
  }

  function renderSubgroupCreator() {
    const teamSelect = h(
      'select',
      { class: 'input', style: 'max-width:220px;' },
      ...teams.map((t) => h('option', { value: t.id }, `${t.name} (${t.subgroup_count}/10 nhóm)`))
    )
    const nameInput = h('input', {
      class: 'input',
      placeholder: 'Tên nhóm nhỏ mới (VD: Nhóm 1 - Ca sáng)',
      style: 'max-width:260px;',
    })
    const createBtn = h(
      'button',
      {
        class: 'btn',
        onclick: async () => {
          const teamId = teamSelect.value
          const name = nameInput.value.trim()
          if (!teamId || !name) return toast('Chọn Team và nhập tên nhóm nhỏ.', 'err')
          createBtn.disabled = true
          try {
            await rpcAuthed('manage_subgroup', {
              p_action: 'create',
              p_team_id: teamId,
              p_name: name,
            })
            nameInput.value = ''
            toast(`Đã tạo nhóm nhỏ "${name}"`, 'ok')
            await load()
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            createBtn.disabled = false
          }
        },
      },
      '+ Tạo nhóm nhỏ'
    )

    const chips = []
    for (const t of teams) {
      for (const sg of t.subgroups || []) {
        chips.push(
          h(
            'span',
            {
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
                  if (!window.confirm(`Xóa nhóm "${sg.name}"? Thành viên trong nhóm sẽ chuyển về trạng thái chưa phân nhóm nhỏ.`)) return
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

    subManageSection.replaceChildren(
      h('h4', { style: 'margin:18px 0 8px;' }, 'Tạo / Quản lý Nhóm nhỏ (Tối đa 10 nhóm / Team lớn)'),
      h(
        'div',
        { style: 'display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;' },
        isAdmin ? teamSelect : null,
        nameInput,
        createBtn
      ),
      h('div', { style: 'display:flex; gap:8px; flex-wrap:wrap;' }, ...chips)
    )
  }

  function renderMemberAssignment() {
    const assignable = members.filter((m) => m.role !== 'admin' && m.role !== 'leader')
    const tbody = h('tbody')

    for (const m of assignable) {
      const teamObj = teams.find((t) => t.id === m.team_id)
      const subOptions = teamObj ? teamObj.subgroups || [] : []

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
          h('td', {}, h('strong', {}, m.name), h('div', { style: 'font-size:11px; color:var(--muted);' }, m.code)),
          h('td', {}, m.team_name || h('span', { style: 'color:#b91c1c;' }, 'Chưa có Team')),
          h('td', {}, m.team_id ? subSelect : h('span', { style: 'font-size:12px; color:var(--muted);' }, 'Cần gán Team lớn trước')),
          h('td', {}, h('label', { style: 'display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-size:13px;' }, revCheckbox, 'Rà soát vote')),
          h('td', {}, m.team_id ? saveBtn : '—')
        )
      )
    }

    assignSection.replaceChildren(
      h('h4', { style: 'margin:18px 0 8px;' }, `Phân công Nhóm nhỏ & Role Rà soát vote (${assignable.length} thành viên)`),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h('tr', {}, ...['Thành viên', 'Team lớn', 'Nhóm nhỏ (Subgroup)', 'Quyền Rà soát', 'Thao tác'].map((t) => h('th', {}, t)))
          ),
          tbody
        )
      )
    )
  }

  async function load() {
    try {
      const [teamList, userList, kpiRows] = await Promise.all([
        rpcAuthed('admin_list_teams_with_subgroups'),
        rpcAuthed('admin_list_users'),
        rpcAuthed('get_subgroup_progress_report', { p_kpi_date: selectedDate }),
      ])
      if (!alive) return
      teams = teamList || []
      members = userList || []
      report = kpiRows || []

      renderKpiReport()
      renderSubgroupCreator()
      renderMemberAssignment()
      statusLine.textContent = `Đã tải ${report.length} nhóm nhỏ.`
      statusLine.className = 'notice'
    } catch (err) {
      if (!alive) return
      statusLine.textContent = err.message
      statusLine.className = 'notice notice-err'
    }
  }

  load()
  return () => {
    alive = false
  }
}
