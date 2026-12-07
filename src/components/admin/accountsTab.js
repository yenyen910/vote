import { h } from '../../utils/dom.js'
import { rpcAuthed } from '../../services/api.js'
import { onBoardChanged, broadcastBoardChanged } from '../../services/realtime.js'
import { openDialog, confirmDialog } from '../dialog.js'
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
    let secretRef = ''
    let totpSecret = ''

    if (parts.length >= 4) {
      type = (parts[0] || 'fb').toLowerCase()
      identifier = parts[1] || ''
      secretRef = parts[2] || ''
      totpSecret = parts[3] || ''
    } else if (parts.length === 3) {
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
    out.push({
      type,
      identifier,
      secret_ref: secretRef,
      totp_secret: totpSecret,
    })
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

function createMemberCombobox({ getMembers, formatLabel, onSelect }) {
  let isOpen = false
  let activeIdx = -1
  let query = ''
  let selectedId = ''

  const inputEl = h('input', {
    type: 'text',
    class: 'input',
    placeholder: 'Gõ tên / mã / role để tìm người nhận…',
    'aria-label': 'Gõ từ khóa và chọn người nhận acc chỉ định',
    autocomplete: 'off',
    style: 'min-width:260px;max-width:380px;',
    onfocus: () => openMenu(),
    oninput: (e) => {
      query = e.target.value.trim().toLowerCase()
      activeIdx = 0
      openMenu()
      renderMenu()
    },
    onkeydown: (e) => {
      const items = getFiltered()
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (!isOpen) openMenu()
        activeIdx = items.length ? (activeIdx + 1) % items.length : -1
        renderMenu()
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (!isOpen) openMenu()
        activeIdx = items.length ? (activeIdx - 1 + items.length) % items.length : -1
        renderMenu()
      } else if (e.key === 'Enter' && isOpen && activeIdx >= 0 && items[activeIdx]) {
        e.preventDefault()
        chooseMember(items[activeIdx])
      } else if (e.key === 'Escape') {
        closeMenu()
      }
    },
  })

  const menuEl = h('div', {
    style:
      'position:fixed;z-index:9999;display:none;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,0.14);padding:4px;',
  })

  function getFiltered() {
    const list = getMembers() || []
    if (!query) return list
    return list.filter((m) => {
      const hay = [m.name, m.code, m.role, m.team_name, m.subgroup_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(query)
    })
  }

  function positionMenu() {
    const rect = inputEl.getBoundingClientRect()
    const desiredMaxH = 260
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const spaceAbove = rect.top - 8
    const width = Math.max(rect.width, 300)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))

    menuEl.style.width = `${width}px`
    menuEl.style.left = `${left}px`

    const openUpward = spaceBelow < Math.min(desiredMaxH, 160) && spaceAbove > spaceBelow
    if (openUpward) {
      const maxH = Math.max(90, Math.min(desiredMaxH, spaceAbove))
      menuEl.style.maxHeight = `${maxH}px`
      menuEl.style.top = 'auto'
      menuEl.style.bottom = `${window.innerHeight - rect.top + 4}px`
    } else {
      const maxH = Math.max(90, Math.min(desiredMaxH, spaceBelow))
      menuEl.style.maxHeight = `${maxH}px`
      menuEl.style.bottom = 'auto'
      menuEl.style.top = `${rect.bottom + 4}px`
    }
  }

  function chooseMember(m) {
    selectedId = String(m.id)
    const label = formatLabel(m)
    inputEl.value = label
    query = ''
    closeMenu()
    if (onSelect) onSelect(selectedId, m)
  }

  function renderMenu() {
    if (!isOpen) {
      menuEl.style.display = 'none'
      return
    }
    const items = getFiltered()
    if (!items.length) {
      menuEl.replaceChildren(
        h('div', { style: 'padding:8px 10px;font-size:12.5px;color:#64748b;' }, 'Không tìm thấy tài khoản khớp')
      )
    } else {
      menuEl.replaceChildren(
        ...items.map((m, idx) => {
          const isActive = idx === activeIdx || String(m.id) === selectedId
          return h(
            'button',
            {
              type: 'button',
              style: `display:block;width:100%;text-align:left;padding:7px 10px;border:none;border-radius:6px;font-size:12.5px;cursor:pointer;background:${isActive ? '#eff6ff' : 'transparent'};color:${isActive ? '#1d4ed8' : '#0f172a'};font-weight:${String(m.id) === selectedId ? '700' : '400'};`,
              onmousedown: (e) => {
                e.preventDefault()
                chooseMember(m)
              },
            },
            formatLabel(m)
          )
        })
      )
    }
    menuEl.style.display = 'block'
    positionMenu()
  }

  function openMenu() {
    isOpen = true
    const items = getFiltered()
    if (activeIdx < 0 && items.length) activeIdx = 0
    renderMenu()
  }

  function closeMenu() {
    isOpen = false
    menuEl.style.display = 'none'
  }

  const onDocClick = (e) => {
    if (e.target !== inputEl && !menuEl.contains(e.target)) {
      closeMenu()
    }
  }
  const onWinChange = () => {
    if (isOpen) positionMenu()
  }

  document.addEventListener('mousedown', onDocClick)
  window.addEventListener('scroll', onWinChange, true)
  window.addEventListener('resize', onWinChange)

  return {
    element: h('div', { style: 'display:inline-flex;position:relative;' }, inputEl, menuEl),
    getValue: () => selectedId,
    setValue: (id) => {
      selectedId = id ? String(id) : ''
      if (!selectedId) {
        inputEl.value = ''
        return
      }
      const found = (getMembers() || []).find((m) => String(m.id) === selectedId)
      if (found) inputEl.value = formatLabel(found)
    },
    refresh: () => {
      if (selectedId) {
        const found = (getMembers() || []).find((m) => String(m.id) === selectedId)
        if (!found) selectedId = ''
      }
      if (isOpen) renderMenu()
    },
    destroy: () => {
      document.removeEventListener('mousedown', onDocClick)
      window.removeEventListener('scroll', onWinChange, true)
      window.removeEventListener('resize', onWinChange)
      menuEl.remove()
    },
  }
}

export function renderDirectedAccountsTab(container, user) {
  let alive = true
  let showAddBox = false
  let savingAdd = false
  let page = 1
  let accounts = []
  let members = []
  const selectedIds = new Set()
  const deletingIds = new Set()
  let rtTimer = null

  const addFormWrap = h('div', { style: 'display:none;margin-top:12px;' })
  const assignBar = h('div', {
    style:
      'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
  })
  const tableWrap = h('div', { style: 'margin-top:10px;' })
  const pagerWrap = h('div', { style: 'margin-top:10px;' })

  const memberCombobox = createMemberCombobox({
    getMembers: () => members,
    formatLabel: formatMemberLabel,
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

  const bulkDeleteBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm btn-text-danger',
      style: 'border:1px solid #fecaca;background:#fef2f2;color:#dc2626;',
      onclick: handleBulkDelete,
    },
    'Xóa'
  )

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
      style: 'flex:1;min-width:190px;',
    })
    const passInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: 'Mật khẩu / secret_ref (tùy chọn)',
      style: 'flex:1;min-width:170px;',
    })
    const secretInput = h('input', {
      class: 'input',
      type: 'text',
      placeholder: '2FA secret (tùy chọn)',
      style: 'flex:1;min-width:170px;',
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
                  secret_ref: passInput.value.trim(),
                  totp_secret: secretInput.value.trim() || null,
                },
              ],
            })
            toast('Đã thêm acc chỉ định.', 'ok')
            idInput.value = ''
            passInput.value = ''
            secretInput.value = ''
            showAddBox = false
            renderAddForm()
            await broadcastBoardChanged('accounts')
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
      passInput,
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
      placeholder:
        'Mỗi dòng 1 acc (type,identifier,secret_ref,totp_secret):\nfb,1000123456,PassFb@123,2FA_SECRET\ngmail,mail@gmail.com,PassMail@123,',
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
            await broadcastBoardChanged('accounts')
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
    const targetUserId = memberCombobox.getValue()
    const ids = [...selectedIds]
    if (!ids.length) {
      return toast('Hãy chọn ít nhất 1 acc chỉ định.', 'err')
    }
    if (!targetUserId) {
      return toast('Hãy gõ và chọn tài khoản người nhận.', 'err')
    }

    assignBtn.disabled = true
    try {
      await rpcAuthed('admin_assign_directed_accounts', {
        p_account_ids: ids,
        p_target_user_id: targetUserId,
        p_admin_code: user?.code || null,
      })
      selectedIds.clear()
      memberCombobox.setValue('')
      toast(`Đã giao ${ids.length} acc chỉ định.`, 'ok')
      await broadcastBoardChanged('accounts')
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      assignBtn.disabled = false
    }
  }

  async function handleDeleteSingle(acc) {
    if (!acc?.id || deletingIds.has(acc.id)) return
    const ok = await confirmDialog(
      `Xóa hẳn tài khoản "${acc.identifier}" khỏi hệ thống? Hành động này không thể hoàn tác.`,
      'Xóa hẳn'
    )
    if (!ok) return

    deletingIds.add(acc.id)
    renderTable()
    try {
      await rpcAuthed('admin_delete_account', { p_id: acc.id })
      selectedIds.delete(acc.id)
      toast(`Đã xóa hẳn "${acc.identifier}".`, 'ok')
      await broadcastBoardChanged('accounts')
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      deletingIds.delete(acc.id)
      if (alive) renderTable()
    }
  }

  async function handleBulkDelete() {
    const ids = [...selectedIds]
    if (!ids.length) {
      return toast('Hãy chọn ít nhất 1 acc để xóa.', 'err')
    }
    const ok = await confirmDialog(
      `Xóa hẳn ${ids.length} tài khoản đã chọn khỏi hệ thống? Hành động này không thể hoàn tác.`,
      'Xóa hẳn'
    )
    if (!ok) return

    bulkDeleteBtn.disabled = true
    let deletedCount = 0
    let failedCount = 0

    try {
      for (const id of ids) {
        try {
          await rpcAuthed('admin_delete_account', { p_id: id })
          selectedIds.delete(id)
          deletedCount++
        } catch {
          failedCount++
        }
      }
      await broadcastBoardChanged('accounts')
      await loadAll()
      if (failedCount > 0) {
        toast(`Đã xóa hẳn ${deletedCount}/${ids.length} acc (${failedCount} lỗi).`, 'err')
      } else {
        toast(`Đã xóa hẳn ${deletedCount} acc chỉ định.`, 'ok')
      }
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      bulkDeleteBtn.disabled = false
    }
  }

  function renderAssignBar() {
    bulkDeleteBtn.disabled = selectedIds.size === 0 || bulkDeleteBtn.disabled
    assignBar.replaceChildren(
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h('span', { style: 'font-size:12.5px;font-weight:700;' }, `Đã chọn: ${selectedIds.size} acc`),
        memberCombobox.element,
        assignBtn,
        selectedIds.size > 0 ? bulkDeleteBtn : null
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
      const isDeleting = deletingIds.has(acc.id)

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
          h('td', {}, acc.secret_ref ? h('code', { style: 'font-size:12px;' }, acc.secret_ref) : '—'),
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
          ),
          h(
            'td',
            { class: 'row-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost btn-sm btn-text-danger',
                disabled: isDeleting,
                onclick: () => handleDeleteSingle(acc),
              },
              isDeleting ? '…' : 'Xóa'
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
              ...['', 'Loại', 'Tài khoản', 'Mật khẩu', '2FA', 'Đang giao cho', 'Trạng thái', ''].map((t) =>
                h('th', {}, t)
              )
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
      memberCombobox.refresh()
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
    memberCombobox.destroy()
    card.remove()
  }
}
