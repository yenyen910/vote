import { h } from '../../utils/dom.js'
import { rpcAuthed } from '../../services/api.js'
import { onBoardChanged } from '../../services/realtime.js'
import { openDialog } from '../dialog.js'
import { toast } from '../toast.js'

const PAGE_SIZE = 20

function formatRemain(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  if (s <= 0) return 'Sẵn sàng'
  const hh = String(Math.floor(s / 3600)).padStart(2, '0')
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function parseImportRows(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const out = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (i === 0 && /^(type|loai)[,|\t;]/i.test(line) && /(identifier|account|email|uid)/i.test(line)) {
      continue
    }
    const parts = line.split(/[,|\t;]/).map((x) => x.trim())
    let type = 'fb'
    let identifier = ''
    let totpSecret = ''

    if (parts.length >= 3) {
      type = (parts[0] || 'fb').toLowerCase()
      identifier = parts[1] || ''
      totpSecret = parts[2] || ''
    } else if (parts.length === 2) {
      const t = parts[0].toLowerCase()
      if (t === 'fb' || t === 'gmail') {
        type = t
        identifier = parts[1] || ''
      } else {
        identifier = parts[0] || ''
        totpSecret = parts[1] || ''
      }
    } else {
      identifier = parts[0] || ''
    }

    if (!identifier) continue
    out.push({ type, identifier, totp_secret: totpSecret })
  }
  return out
}

function formatMemberLabel(m) {
  const parts = [m.name || m.code || String(m.id)]
  if (m.code && m.name) parts.push(`(${m.code})`)
  if (m.role) parts.push(`• ${m.role}`)
  const group = [m.team_name, m.subgroup_name].filter(Boolean).join('/')
  if (group) parts.push(`[${group}]`)
  return parts.join(' ')
}

export function renderDirectedAccountsTab(container, user) {
  let alive = true
  let showAddBox = false
  let savingAdd = false
  let page = 1
  let accounts = []
  let members = []
  let memberFilterQuery = ''
  const selectedIds = new Set()
  let rtTimer = null

  const addFormWrap = h('div', { style: 'display:none;margin-top:12px;' })
  const assignBar = h('div', {
    style:
      'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
  })
  const tableWrap = h('div', { style: 'margin-top:10px;' })
  const pagerWrap = h('div', { style: 'margin-top:10px;' })

  const memberSearchInput = h('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Gõ tên / mã / role để lọc…',
    'aria-label': 'Gõ để lọc danh sách người nhận',
    style: 'min-width:190px;max-width:240px;',
    oninput: (e) => {
      memberFilterQuery = e.target.value.trim().toLowerCase()
      renderMemberOptions()
    },
  })

  const memberSelect = h('select', {
    class: 'input',
    style: 'min-width:240px;max-width:360px;',
    'aria-label': 'Chọn người nhận acc chỉ định',
  })

  const assignBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: handleAssign,
    },
    'Giao acc đã chọn'
  )

  function getFilteredMembers() {
    if (!memberFilterQuery) return members
    return members.filter((m) => {
      const hay = [m.name, m.code, m.role, m.team_name, m.subgroup_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(memberFilterQuery)
    })
  }

  function renderMemberOptions() {
    const prevSelected = memberSelect.value
    const filtered = getFilteredMembers()

    const options = [
      h(
        'option',
        { value: '' },
        filtered.length
          ? `-- Chọn người nhận (${filtered.length} tài khoản) --`
          : '-- Không tìm thấy tài khoản khớp --'
      ),
      ...filtered.map((m) => h('option', { value: String(m.id) }, formatMemberLabel(m))),
    ]

    if (prevSelected && !filtered.some((m) => String(m.id) === prevSelected)) {
      const found = members.find((m) => String(m.id) === prevSelected)
      if (found) {
        options.splice(1, 0, h('option', { value: String(found.id) }, `${formatMemberLabel(found)} (đang chọn)`))
      }
    }

    memberSelect.replaceChildren(...options)
    if (prevSelected) {
      memberSelect.value = prevSelected
    } else if (filtered.length === 1 && memberFilterQuery) {
      memberSelect.value = String(filtered[0].id)
    }
  }

  function renderAddForm() {
    if (!showAddBox) {
      addFormWrap.style.display = 'none'
      addFormWrap.replaceChildren()
      return
    }

    addFormWrap.style.display = ''
    const typeSelect = h(
      'select',
      { class: 'input', style: 'max-width:120px;' },
      h('option', { value: 'fb' }, 'FB'),
      h('option', { value: 'gmail' }, 'Gmail')
    )
    const idInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'Tài khoản (email / UID)',
      style: 'flex:1;min-width:210px;',
    })
    const secretInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: '2FA secret (tùy chọn)',
      style: 'flex:1;min-width:190px;',
    })

    const submitBtn = h(
      'button',
      {
        type: 'submit',
        class: 'btn btn-primary btn-sm',
        disabled: savingAdd,
      },
      savingAdd ? 'Đang lưu…' : 'Lưu acc'
    )

    const cancelBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          showAddBox = false
          renderAddForm()
        },
      },
      'Đóng'
    )

    const form = h(
      'form',
      {
        style:
          'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
        onsubmit: async (e) => {
          e.preventDefault()
          if (savingAdd) return
          const identifier = idInput.value.trim()
          if (!identifier) {
            toast('Vui lòng nhập tài khoản (email / UID).', 'err')
            idInput.focus()
            return
          }
          savingAdd = true
          submitBtn.disabled = true
          try {
            await rpcAuthed('admin_create_directed_accounts', {
              p_items: [
                {
                  type: typeSelect.value,
                  identifier,
                  totp_secret: secretInput.value.trim() || null,
                },
              ],
            })
            toast('Đã thêm acc chỉ định.', 'ok')
            idInput.value = ''
            secretInput.value = ''
            showAddBox = false
            renderAddForm()
            await loadAll()
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            savingAdd = false
            submitBtn.disabled = false
          }
        },
      },
      typeSelect,
      idInput,
      secretInput,
      submitBtn,
      cancelBtn
    )

    addFormWrap.replaceChildren(form)
    idInput.focus()
  }

  function openImportDialog() {
    const textarea = h('textarea', {
      class: 'input',
      rows: '7',
      placeholder: 'Mỗi dòng 1 acc:\nfb, 1000123456, 2FA_SECRET\ngmail, mail@gmail.com',
      style: 'width:100%;font-family:monospace;font-size:12.5px;',
    })
    const fileInput = h('input', {
      type: 'file',
      accept: '.csv,.txt,text/csv,text/plain',
      onchange: async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        textarea.value = await file.text()
      },
    })

    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-sm',
        onclick: async () => {
          const rows = parseImportRows(textarea.value)
          if (!rows.length) {
            return toast('Không có dòng hợp lệ để import.', 'err')
          }
          confirmBtn.disabled = true
          try {
            await rpcAuthed('admin_create_directed_accounts', { p_items: rows })
            dlg.close()
            toast(`Đã import ${rows.length} acc chỉ định.`, 'ok')
            await loadAll()
          } catch (err) {
            toast(err.message, 'err')
            confirmBtn.disabled = false
          }
        },
      },
      'Import'
    )

    const dlg = openDialog(
      'Import CSV Kho Acc Chỉ Định',
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;' }, fileInput, textarea),
      [confirmBtn]
    )
  }

  async function handleAssign() {
    const targetUserId = memberSelect.value
    const ids = [...selectedIds]
    if (!ids.length) {
      return toast('Hãy chọn ít nhất 1 acc chỉ định.', 'err')
    }
    if (!targetUserId) {
      return toast('Hãy chọn tài khoản người nhận.', 'err')
    }

    assignBtn.disabled = true
    try {
      await rpcAuthed('admin_assign_directed_accounts', {
        p_account_ids: ids,
        p_target_user_id: targetUserId,
        p_admin_code: user?.code || null,
      })
      selectedIds.clear()
      toast(`Đã giao ${ids.length} acc chỉ định.`, 'ok')
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      assignBtn.disabled = false
    }
  }

  function renderAssignBar() {
    assignBar.replaceChildren(
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h('span', { style: 'font-size:12.5px;font-weight:700;' }, `Đã chọn: ${selectedIds.size} acc`),
        memberSearchInput,
        memberSelect,
        assignBtn
      ),
      h('span', { class: 'muted', style: 'font-size:12px;' }, 'Giao được cho bất kỳ tài khoản nào')
    )
  }

  function renderTable() {
    renderAssignBar()

    if (!accounts.length) {
      tableWrap.replaceChildren(h('p', { class: 'notice' }, 'Chưa có acc nào trong Kho Acc Chỉ Định.'))
      pagerWrap.replaceChildren()
      return
    }

    const totalPages = Math.max(1, Math.ceil(accounts.length / PAGE_SIZE))
    if (page > totalPages) page = totalPages
    const slice = accounts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

    const tbody = h('tbody')
    for (const acc of slice) {
      const cdSec = Number(acc.cooldown_remaining_sec) || 0
      const isAvail = cdSec <= 0 && !['locked', 'error', 'disabled', 'checkpoint', 'off'].includes(acc.status || '')

      const chk = h('input', {
        type: 'checkbox',
        checked: selectedIds.has(acc.id),
        onchange: (e) => {
          if (e.target.checked) selectedIds.add(acc.id)
          else selectedIds.delete(acc.id)
          renderAssignBar()
        },
      })

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, chk),
          h('td', {}, h('strong', {}, (acc.type || 'acc').toUpperCase())),
          h('td', {}, acc.identifier || '—'),
          h('td', {}, acc.totp_secret ? h('code', { style: 'font-size:12px;' }, acc.totp_secret) : '—'),
          h('td', {}, acc.assigned_to_name || 'Chưa giao'),
          h(
            'td',
            {},
            h(
              'span',
              { style: `font-weight:700;font-size:12px;color:${isAvail ? '#15803d' : '#b45309'};` },
              isAvail ? 'Sẵn sàng' : `Cooldown ${formatRemain(cdSec)}`
            )
          )
        )
      )
    }

    tableWrap.replaceChildren(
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
              ...['', 'Loại', 'Tài khoản', '2FA', 'Đang giao cho', 'Trạng thái'].map((t) => h('th', {}, t))
            )
          ),
          tbody
        )
      )
    )

    if (totalPages > 1) {
      pagerWrap.replaceChildren(
        h(
          'div',
          { style: 'display:flex;align-items:center;justify-content:flex-end;gap:8px;font-size:12.5px;' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              disabled: page <= 1,
              onclick: () => {
                page -= 1
                renderTable()
              },
            },
            '« Trước'
          ),
          h('strong', {}, `Trang ${page} / ${totalPages}`),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              disabled: page >= totalPages,
              onclick: () => {
                page += 1
                renderTable()
              },
            },
            'Sau »'
          )
        )
      )
    } else {
      pagerWrap.replaceChildren()
    }
  }

  async function loadAll() {
    try {
      const [accList, memList] = await Promise.all([
        rpcAuthed('admin_list_directed_accounts'),
        rpcAuthed('admin_list_assignable_members').catch(() => []),
      ])
      if (!alive) return
      accounts = Array.isArray(accList) ? accList : []
      members = Array.isArray(memList) ? memList : []
      renderMemberOptions()
      renderTable()
    } catch (err) {
      if (alive) {
        toast(err.message, 'err')
        tableWrap.replaceChildren(
          h('p', { class: 'notice notice-err' }, `Lỗi tải Kho Acc Chỉ Định: ${err.message}`)
        )
      }
    }
  }

  const headerEl = h(
    'div',
    {
      class: 'team-dash-header',
      style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;',
    },
    h('h3', { style: 'margin:0;' }, 'Kho Acc Chỉ Định'),
    h(
      'div',
      { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          onclick: () => {
            showAddBox = !showAddBox
            renderAddForm()
          },
        },
        showAddBox ? 'Đóng khung thêm' : '+ Thêm acc'
      ),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: openImportDialog }, 'Import'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          onclick: () => {
            page = 1
            loadAll()
          },
        },
        'Làm mới'
      )
    )
  )

  const card = h('div', { class: 'team-dash-card' }, headerEl, addFormWrap, assignBar, tableWrap, pagerWrap)
  container.append(card)

  const unsubRt = onBoardChanged(() => {
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => {
      if (alive && !document.hidden) loadAll()
    }, 1500)
  }, ['accounts', 'assignments'])

  renderAssignBar()
  loadAll()

  return () => {
    alive = false
    clearTimeout(rtTimer)
    unsubRt()
    card.remove()
  }
}
