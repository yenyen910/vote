import { h } from '../../utils/dom.js'
import {
  listDirectedAccounts,
  listAssignableMembers,
  assignDirectedAccounts,
  createDirectedAccounts,
} from '../../services/admin.js'
import { onBoardChanged } from '../../services/realtime.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'

const PAGE_SIZE = 100

function formatRemaining(iso) {
  if (!iso) return ''
  const diffSec = Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000))
  if (diffSec <= 0) return ''
  const hrs = Math.floor(diffSec / 3600)
  const mins = Math.floor((diffSec % 3600) / 60)
  const secs = diffSec % 60
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':')
}

function parseImportLines(rawText, defaultType = 'fb') {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // Bỏ qua dòng tiêu đề nếu người dùng copy header CSV
    if (
      i === 0 &&
      /^(type|loai)[,|\t;]/i.test(line) &&
      /(identifier|account|tai_khoan|uid|email)/i.test(line)
    ) {
      continue
    }

    const parts = line.split(/[,|\t;]/).map((s) => s.trim())
    let type = defaultType
    let identifier = ''
    let totpSecret = null

    if (parts.length >= 3) {
      const maybeType = parts[0].toLowerCase()
      if (maybeType === 'fb' || maybeType === 'gmail') {
        type = maybeType
        identifier = parts[1]
        totpSecret = parts[2] || null
      } else {
        identifier = parts[0]
        totpSecret = parts[1] || null
      }
    } else if (parts.length === 2) {
      const maybeType = parts[0].toLowerCase()
      if (maybeType === 'fb' || maybeType === 'gmail') {
        type = maybeType
        identifier = parts[1]
      } else {
        identifier = parts[0]
        totpSecret = parts[1] || null
      }
    } else {
      identifier = parts[0]
    }

    if (!identifier) continue
    if (!['fb', 'gmail'].includes(type)) {
      type = identifier.includes('@') ? 'gmail' : 'fb'
    }

    rows.push({
      type,
      identifier,
      totp_secret: totpSecret,
    })
  }
  return rows
}

export function renderDirectedAccountsTab(container, user) {
  if (user?.role !== 'admin') {
    container.replaceChildren(
      h('p', { class: 'notice notice-err' }, 'Chỉ tài khoản Admin mới có quyền truy cập Kho Acc Chỉ Định.')
    )
    return () => {}
  }

  let alive = true
  let loadVersion = 0
  let rtTimer = null
  let searchTimer = null

  let items = []
  let totalCount = 0
  let page = 1
  let searchQuery = ''
  let typeFilter = 'ALL'
  let stateFilter = 'ALL'
  let selectedDate = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  let members = []
  let bulkMemberId = ''
  const selectedIds = new Set()
  const rowMemberMap = new Map()

  const statusNotice = h('p', { class: 'notice', role: 'status' }, 'Đang tải Kho Acc Chỉ Định…')
  const bulkBarMount = h('div')
  const tableMount = h('div')
  const paginationMount = h('div')

  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Tìm tài khoản, 2FA, member…',
    value: searchQuery,
    style: 'min-width:210px;',
    oninput: (e) => {
      searchQuery = e.target.value
      page = 1
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => {
        if (alive) load()
      }, 300)
    },
  })

  const typeSelect = h(
    'select',
    {
      class: 'input',
      style: 'width:auto;',
      onchange: (e) => {
        typeFilter = e.target.value
        page = 1
        load()
      },
    },
    h('option', { value: 'ALL' }, 'Loại: Tất cả'),
    h('option', { value: 'fb' }, 'Facebook (fb)'),
    h('option', { value: 'gmail' }, 'Gmail (gmail)')
  )

  const stateSelect = h(
    'select',
    {
      class: 'input',
      style: 'width:auto;',
      onchange: (e) => {
        stateFilter = e.target.value
        page = 1
        load()
      },
    },
    h('option', { value: 'ALL' }, 'Trạng thái: Tất cả'),
    h('option', { value: 'free' }, 'Khả dụng'),
    h('option', { value: 'assigned' }, 'Đang giao'),
    h('option', { value: 'cooldown' }, 'Cooldown'),
    h('option', { value: 'off' }, 'Lỗi / Khóa')
  )

  const dateInput = h('input', {
    class: 'input',
    type: 'date',
    value: selectedDate,
    style: 'width:auto;',
    onchange: (e) => {
      selectedDate = e.target.value
      load()
    },
  })

  const addSingleInput = h('input', {
    class: 'input',
    placeholder: 'Tài khoản (email / UID)',
    style: 'min-width:190px;',
  })
  const addTotpInput = h('input', {
    class: 'input',
    placeholder: '2FA secret (tuỳ chọn)',
    style: 'width:165px;',
  })
  const addTypeSelect = h(
    'select',
    { class: 'input', style: 'width:auto;' },
    h('option', { value: 'fb' }, 'FB'),
    h('option', { value: 'gmail' }, 'Gmail')
  )
  const addSingleBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      onclick: async () => {
        const identifier = addSingleInput.value.trim()
        if (!identifier) return toast('Nhập tài khoản trước khi thêm.', 'err')
        addSingleBtn.disabled = true
        try {
          await createDirectedAccounts([
            {
              type: addTypeSelect.value,
              identifier,
              totp_secret: addTotpInput.value.trim() || null,
            },
          ])
          addSingleInput.value = ''
          addTotpInput.value = ''
          toast('Đã thêm acc vào Kho Chỉ Định.', 'ok')
          await load()
        } catch (err) {
          toast(err.message, 'err')
        } finally {
          addSingleBtn.disabled = false
        }
      },
    },
    '+ Thêm acc'
  )

  function openImportModal() {
    const defaultTypeSel = h(
      'select',
      { class: 'input', style: 'width:auto;' },
      h('option', { value: 'fb' }, 'Mặc định: FB'),
      h('option', { value: 'gmail' }, 'Mặc định: Gmail')
    )

    const textarea = h('textarea', {
      class: 'input',
      rows: '8',
      placeholder:
        'Mỗi dòng 1 acc, ví dụ:\nfb, 100012345678, JBSWY3DPEHPK\ngmail, test@gmail.com, HXDMVJECJJWS\nhoặc chỉ cần: test@gmail.com',
      style: 'width:100%;font-family:monospace;font-size:12.5px;',
    })

    const fileInput = h('input', {
      type: 'file',
      accept: '.csv,.txt,text/csv,text/plain',
      onchange: async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        const text = await file.text()
        textarea.value = text
      },
    })

    const importBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const parsedRows = parseImportLines(textarea.value, defaultTypeSel.value)
          if (!parsedRows.length) {
            return toast('Không tìm thấy dòng tài khoản hợp lệ để import.', 'err')
          }
          importBtn.disabled = true
          try {
            const res = await createDirectedAccounts(parsedRows)
            dialog.close()
            toast(`Đã import ${res?.inserted ?? parsedRows.length} acc vào Kho Chỉ Định.`, 'ok')
            page = 1
            await load()
          } catch (err) {
            toast(err.message, 'err')
            importBtn.disabled = false
          }
        },
      },
      'Import ngay'
    )

    const dialog = openDialog(
      'Import danh sách vào Kho Acc Chỉ Định',
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:10px;' },
        h(
          'div',
          { style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;' },
          defaultTypeSel,
          fileInput
        ),
        textarea,
        h(
          'span',
          { class: 'muted', style: 'font-size:12px;' },
          'Hỗ trợ phân tách bằng dấu phẩy (,), chấm phẩy (;), tab hoặc dấu gạch đứng (|).'
        )
      ),
      [importBtn]
    )
  }

  const importBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: openImportModal,
    },
    'Import'
  )

  const root = h(
    'div',
    { class: 'team-dash-card' },
    h(
      'div',
      {
        class: 'team-dash-header',
        style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;',
      },
      h('h3', { style: 'margin:0;' }, 'Kho Acc Chỉ Định'),
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        addTypeSelect,
        addSingleInput,
        addTotpInput,
        addSingleBtn,
        importBtn,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost',
            onclick: () => load(),
          },
          'Làm mới'
        )
      )
    ),
    h(
      'div',
      {
        style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0;',
      },
      searchInput,
      typeSelect,
      stateSelect,
      h('span', { style: 'font-size:12.5px;font-weight:600;color:#475569;' }, 'Tiến độ ngày:'),
      dateInput
    ),
    statusNotice,
    bulkBarMount,
    tableMount,
    paginationMount
  )
  container.append(root)

  function buildMemberOptions(selectedVal = '') {
    const opts = [h('option', { value: '' }, '— Chọn member nhận —')]
    for (const m of members) {
      const label = m.code ? `${m.name} (${m.code})` : m.name
      opts.push(h('option', { value: m.id, selected: m.id === selectedVal }, label))
    }
    return opts
  }

  async function assignAccounts(accountIds, memberId) {
    if (!accountIds.length) return toast('Chưa chọn acc nào để giao.', 'err')
    if (!memberId) return toast('Vui lòng chọn member nhận acc.', 'err')

    const res = await assignDirectedAccounts(accountIds, memberId)
    for (const id of accountIds) selectedIds.delete(id)
    toast(
      `Đã giao ${res?.assigned_count ?? 0} acc cho ${res?.member_name || 'member'}` +
        (res?.skipped_count ? ` (bỏ qua ${res.skipped_count} acc không khả dụng)` : ''),
      'ok'
    )
    await load()
  }

  function renderBulkBar() {
    const chosenIds = [...selectedIds]
    if (!chosenIds.length) {
      bulkBarMount.replaceChildren()
      return
    }

    const bulkSelect = h(
      'select',
      {
        class: 'input',
        style: 'min-width:220px;',
        onchange: (e) => {
          bulkMemberId = e.target.value
        },
      },
      ...buildMemberOptions(bulkMemberId)
    )
    bulkMemberId = bulkSelect.value

    const bulkBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          bulkBtn.disabled = true
          try {
            await assignAccounts(chosenIds, bulkSelect.value)
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            bulkBtn.disabled = false
          }
        },
      },
      `Giao ${chosenIds.length} acc đã chọn`
    )

    const clearBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          selectedIds.clear()
          renderBulkBar()
          renderTable()
        },
      },
      'Bỏ chọn'
    )

    bulkBarMount.replaceChildren(
      h(
        'div',
        {
          style:
            'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 12px;margin-bottom:10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;',
        },
        h('strong', { style: 'font-size:13px;color:#1e3a8a;' }, `Đã chọn: ${chosenIds.length} acc`),
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
          bulkSelect,
          bulkBtn,
          clearBtn
        )
      )
    )
  }

  function renderTable() {
    const freeIdsOnPage = items.filter((a) => a.state === 'free').map((a) => a.id)
    const allFreeChecked =
      freeIdsOnPage.length > 0 && freeIdsOnPage.every((id) => selectedIds.has(id))

    const selectAllCb = h('input', {
      type: 'checkbox',
      checked: allFreeChecked,
      title: 'Chọn tất cả acc khả dụng trên trang này',
      onchange: (e) => {
        if (e.target.checked) {
          freeIdsOnPage.forEach((id) => selectedIds.add(id))
        } else {
          freeIdsOnPage.forEach((id) => selectedIds.delete(id))
        }
        renderBulkBar()
        renderTable()
      },
    })

    const tbody = h('tbody')

    for (const acc of items) {
      const isFree = acc.state === 'free'
      const cdText = acc.state === 'cooldown' ? formatRemaining(acc.available_at) : ''
      const doneToday = Number(acc.done_today ?? (acc.records?.length || 0)) || 0
      const recordsList = Array.isArray(acc.records) ? acc.records : []

      const rowCb = h('input', {
        type: 'checkbox',
        disabled: !isFree,
        checked: selectedIds.has(acc.id),
        onchange: (e) => {
          if (e.target.checked) selectedIds.add(acc.id)
          else selectedIds.delete(acc.id)
          renderBulkBar()
        },
      })

      const twoFaText = acc.totp_secret || '—'
      const copy2FaBtn = acc.totp_secret
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              style: 'padding:2px 6px;font-size:11px;margin-left:4px;',
              onclick: () => {
                navigator.clipboard?.writeText(acc.totp_secret)
                toast('Đã copy 2FA', 'ok')
              },
            },
            'Copy'
          )
        : null

      let stateBadge
      if (acc.state === 'free') {
        stateBadge = h('span', { style: 'color:#15803d;font-weight:700;font-size:12.5px;' }, '● Khả dụng')
      } else if (acc.state === 'assigned') {
        stateBadge = h(
          'span',
          { style: 'color:#1d4ed8;font-weight:700;font-size:12.5px;' },
          `● Đang giao (${acc.assigned_to || 'Member'})`
        )
      } else if (acc.state === 'cooldown') {
        stateBadge = h(
          'span',
          { style: 'color:#b45309;font-weight:700;font-size:12.5px;' },
          `⏳ Cooldown ${cdText}`
        )
      } else {
        stateBadge = h(
          'span',
          { style: 'color:#b91c1c;font-weight:700;font-size:12.5px;' },
          `✕ ${acc.status || 'Lỗi / Khóa'}`
        )
      }

      const progressCell = h(
        'div',
        { style: 'font-size:12.5px;' },
        h('strong', {}, `${doneToday} lượt hôm nay`),
        recordsList.length
          ? h(
              'div',
              { style: 'font-size:11px;color:#64748b;margin-top:2px;' },
              recordsList
                .slice(-2)
                .map((r) => r.member_name)
                .filter(Boolean)
                .join(', ')
            )
          : null
      )

      let assignCell
      if (isFree) {
        const currentChosen = rowMemberMap.get(acc.id) || bulkMemberId || ''
        const sel = h(
          'select',
          {
            class: 'input',
            style: 'min-width:160px;padding:4px 8px;font-size:12.5px;',
            onchange: (e) => rowMemberMap.set(acc.id, e.target.value),
          },
          ...buildMemberOptions(currentChosen)
        )
        const sendBtn = h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            style: 'padding:5px 10px;font-size:12px;white-space:nowrap;',
            onclick: async () => {
              sendBtn.disabled = true
              try {
                await assignAccounts([acc.id], sel.value)
              } catch (err) {
                toast(err.message, 'err')
              } finally {
                sendBtn.disabled = false
              }
            },
          },
          'Giao'
        )
        assignCell = h('div', { style: 'display:flex;align-items:center;gap:6px;' }, sel, sendBtn)
      } else if (acc.state === 'assigned') {
        assignCell = h(
          'span',
          { style: 'font-size:12px;color:#334155;' },
          acc.assigned_to ? `${acc.assigned_to}` : 'Đang giao'
        )
      } else {
        assignCell = h('span', { style: 'font-size:12px;color:#94a3b8;' }, '—')
      }

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, rowCb),
          h('td', {}, h('strong', {}, (acc.type || '').toUpperCase() || '—')),
          h('td', {}, h('strong', {}, acc.identifier || '—')),
          h(
            'td',
            {},
            h('span', { style: 'font-family:monospace;font-size:12px;' }, twoFaText),
            copy2FaBtn
          ),
          h('td', {}, stateBadge),
          h('td', {}, progressCell),
          h('td', {}, assignCell)
        )
      )
    }

    tableMount.replaceChildren(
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
              h('th', {}, selectAllCb),
              ...['Loại', 'Tài khoản', '2FA', 'Trạng thái', 'Tiến độ', 'Giao acc'].map((t) =>
                h('th', {}, t)
              )
            )
          ),
          tbody
        )
      )
    )
  }

  function renderPagination() {
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
    if (page > totalPages) page = totalPages

    const prevBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: page <= 1,
        onclick: () => {
          if (page <= 1) return
          page -= 1
          load()
        },
      },
      '« Trước'
    )

    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        disabled: page >= totalPages,
        onclick: () => {
          if (page >= totalPages) return
          page += 1
          load()
        },
      },
      'Sau »'
    )

    paginationMount.replaceChildren(
      h(
        'div',
        {
          style:
            'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;',
        },
        h(
          'span',
          { class: 'muted', style: 'font-size:12.5px;' },
          `Hiển thị ${PAGE_SIZE} acc / trang • Tổng ${totalCount} acc chỉ định`
        ),
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;' },
          prevBtn,
          h('span', { style: 'font-size:13px;font-weight:600;' }, `Trang ${page} / ${totalPages}`),
          nextBtn
        )
      )
    )
  }

  async function load() {
    const version = ++loadVersion
    try {
      const offset = (page - 1) * PAGE_SIZE
      const [accRes, memberList] = await Promise.all([
        listDirectedAccounts(selectedDate, {
          limit: PAGE_SIZE,
          offset,
          q: searchQuery.trim(),
          state: stateFilter === 'ALL' ? '' : stateFilter,
          type: typeFilter === 'ALL' ? '' : typeFilter,
        }),
        members.length ? Promise.resolve(members) : listAssignableMembers(),
      ])
      if (!alive || version !== loadVersion) return

      items = Array.isArray(accRes?.items) ? accRes.items : []
      totalCount = Number(accRes?.total_count ?? items.length) || 0
      if (Array.isArray(memberList)) members = memberList

      renderBulkBar()
      renderTable()
      renderPagination()
      statusNotice.textContent = `Đã tải ${items.length} acc (trang ${page}).`
      statusNotice.className = 'notice'
    } catch (err) {
      if (!alive || version !== loadVersion) return
      statusNotice.textContent = err.message
      statusNotice.className = 'notice notice-err'
    }
  }

  const unsubRealtime = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) load()
      }, 1500)
    },
    ['accounts', 'assignments', 'users']
  )

  load()
  return () => {
    alive = false
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
  }
}