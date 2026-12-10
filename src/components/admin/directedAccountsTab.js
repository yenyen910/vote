import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { copyText } from '../../utils/clipboard.js'
import { rpcAuthed } from '../../services/api.js'
import {
  assignDirectedAccounts,
  listAccountsPaged,
  unassignDirectedAccount,
  updateAccount,
} from '../../services/admin.js'
import { onBoardChanged, broadcastBoardChanged } from '../../services/realtime.js'
import { DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'
import { completeDirectedAssignment } from '../../services/member.js'
import { executeDoneBatch } from '../doneBatch.js'

const MAX_DAILY_RUNS = 6
const ACCOUNTS_PER_PAGE = 100

function normalizeTotpSecret(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

function getTotpUpdate(input) {
  const raw = String(input ?? '').trim()
  if (!raw) return { value: '', tooShort: false }
  const value = normalizeTotpSecret(raw)
  return value.length >= 8 ? { value, tooShort: false } : { value: null, tooShort: true }
}

function vnDateStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d)
}

function shortDateLabel(dateStr) {
  const [, m, d] = String(dateStr || vnDateStr(0)).split('-')
  return `${d}/${m}`
}

function fullDateLabel(dateStr) {
  const [y, m, d] = String(dateStr || vnDateStr(0)).split('-')
  return `${d}/${m}/${y}`
}

function formatTimeVN(iso) {
  if (!iso) return '—'
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso))
}

function isErrorRecord(r) {
  return r?.status === 'error'
}

function doneRecordsOf(a) {
  return (a.records || []).filter((r) => !isErrorRecord(r))
}
const runsOf = (a) => (a.records || []).slice(0, MAX_DAILY_RUNS)

function lockInfo(a) {
  const r = [...(a.records || [])].reverse().find(isErrorRecord)
  const reason = String(
    a?.lock_reason ||
      a?.error_reason ||
    a?.error_code ||
      r?.error_reason ||
    r?.error_code ||
      r?.reason ||
      r?.check_note ||
      ''
  ).trim()

  return {
    by: String(
      r?.member_name ||
      r?.reporter_name ||
      a?.locked_by_name ||
      a?.locked_by ||
      a?.error_reported_by_name ||
      a?.error_reporter_name ||
      a?.reported_by_name ||
      ''
    ).trim(),
    at:
      r?.event_at ||
      r?.checked_at ||
      a?.locked_at ||
      null,
    reason,
  }
}
function maxStormMultiplier(a) {
  const recs = doneRecordsOf(a)
  const fromRecs = recs.reduce((mx, r) => Math.max(mx, Number(r.storm_multiplier) || 1), 1)
  return Math.max(fromRecs, Number(a.last_storm_multiplier) || 1)
}

function getCooldownRemainingSec(a) {
  if (a?.available_at) {
    const diffSec = Math.floor((new Date(a.available_at).getTime() - Date.now()) / 1000)
    if (diffSec > 0) return diffSec
  }
  const rawSec = Number(a?.cooldown_remaining_sec)
  return Number.isFinite(rawSec) && rawSec > 0 ? rawSec : 0
}

function getHolderName(a) {
  const activeHolder =
    a?.current_holder_name ||
    a?.active_member_name ||
    a?.holder_name ||
    a?.active_assignment_name ||
    (a?.assigned_to_user_id || a?.assigned_id || a?.assigned_to || a?.state === 'assigned'
      ? a?.assigned_to_name || a?.recipient_name || a?.assigned_to || a?.assigned_to_code
      : '')
  return String(activeHolder || '').trim()
}

function isOffStatus(a) {
  const st = String(a?.status || '').toLowerCase()
  return ['locked', 'disabled', 'error', 'checkpoint', 'off'].includes(st) || a?.state === 'off'
}

function getEffectiveState(a) {
  if (String(a?.status || '').toLowerCase() === 'locked') return 'locked'
  if (isOffStatus(a)) return 'off'
  if (getCooldownRemainingSec(a) > 0) return 'cooldown'
  return 'free'
}

function isDirectedDoneEligible(a) {
  return (
    getEffectiveState(a) === 'free' &&
    (Boolean(getHolderName(a)) || a?.state === 'assigned')
  )
}

function getAssignedFilterState(a) {
  return Boolean(a?.assigned_to_user_id || a?.assigned_id) ? 'assigned' : 'unassigned'
}

function csvCell(val) {
  const s = val == null ? '' : String(val)
  if (/[",\n\r;]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

function splitCsvLine(line, delimiter) {
  const out = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

function parseDirectedCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '')
  const rawLines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (!rawLines.length) {
    return { items: [], errors: ['File CSV trống.'], warnings: [] }
  }

  const firstLine = rawLines[0]
  const commaCount = (firstLine.match(/,/g) || []).length
  const semiCount = (firstLine.match(/;/g) || []).length
  const delimiter = semiCount > commaCount ? ';' : ','

  const firstCells = splitCsvLine(firstLine, delimiter).map((c) => c.toLowerCase())
  const knownHeaders = new Set([
    'identifier',
    'email',
    'account',
    'type',
    'loai',
    'secret_ref',
    'password',
    'mat_khau',
    'totp_secret',
    '2fa',
    'secret',
  ])

  const hasHeader = firstCells.some((c) => knownHeaders.has(c))
  const headerMap = {}

  if (hasHeader) {
    firstCells.forEach((col, idx) => {
      if (['identifier', 'email', 'account'].includes(col)) headerMap.identifier = idx
      else if (['type', 'loai'].includes(col)) headerMap.type = idx
      else if (['secret_ref', 'password', 'mat_khau'].includes(col)) headerMap.secret_ref = idx
      else if (['totp_secret', '2fa', 'secret'].includes(col)) headerMap.totp_secret = idx
    })
  } else {
    headerMap.type = 0
    headerMap.identifier = 1
    headerMap.secret_ref = 2
    headerMap.totp_secret = 3
  }

  const startIdx = hasHeader ? 1 : 0
  const itemMap = new Map()
  const errors = []
  const warnings = []

  for (let i = startIdx; i < rawLines.length; i++) {
    const lineNo = i + 1
    const cells = splitCsvLine(rawLines[i], delimiter)
    const getCol = (key) => (headerMap[key] != null ? (cells[headerMap[key]] ?? '').trim() : '')

    const rawIden = getCol('identifier')
    if (!rawIden) {
      errors.push(`Dòng ${lineNo}: thiếu identifier / email.`)
      continue
    }

    const rawSecret = getCol('secret_ref')
    if (!rawSecret) {
      errors.push(`Dòng ${lineNo} (${rawIden}): thiếu mật khẩu (secret_ref).`)
      continue
    }

    const totpUpdate = getTotpUpdate(getCol('totp_secret'))
    if (totpUpdate.tooShort) warnings.push(`Dòng ${lineNo}: key TOTP quá ngắn; đã bỏ qua key 2FA.`)

    const type = (getCol('type') || 'gmail').toLowerCase()

if (!TYPES[type]) {
  errors.push(
    `Dòng ${lineNo} (${rawIden}): loại "${type}" không hợp lệ.`
  )
  continue
}

const item = {
  type,
  identifier: rawIden,
  secret_ref: rawSecret,
}
if (headerMap.totp_secret != null && !totpUpdate.tooShort) item.totp_secret = totpUpdate.value
itemMap.set(rawIden.toLowerCase(), item)
  }

  return {
  items: [...itemMap.values()],
  errors,
  warnings,
}
}

function formatMemberLabel(m) {
  const parts = [m.name || m.code || String(m.id)]
  if (m.code && m.name) parts.push(`(${m.code})`)
  if (m.role) parts.push(`• ${m.role}`)
  const group = [m.team_name, m.subgroup_name].filter(Boolean).join('/')
  if (group) parts.push(`[${group}]`)
  return parts.join(' ')
}

function createMemberCombobox({ getMembers, formatLabel, placeholder = 'Gõ tên / mã / role để tìm người nhận…', widthStyle = 'min-width:250px;max-width:360px;' }) {
  let isOpen = false
  let activeIdx = -1
  let query = ''
  let selectedId = ''

  const inputEl = h('input', {
    type: 'text',
    class: 'input',
    placeholder,
    'aria-label': 'Gõ từ khóa và chọn người nhận acc chỉ định',
    autocomplete: 'off',
    style: widthStyle,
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
      'position:fixed;z-index:10050;display:none;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,0.14);padding:4px;',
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
    inputEl.value = formatLabel(m)
    query = ''
    closeMenu()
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

export function renderDirectedAccountsTab(el, user) {
  let alive = true
  let rows = []
  let members = []
  let page = 1
  let dbTotalCount = 0
  let dbTotalPages = 1
  let assigneeSummary = []
  let defaultHours = DEFAULT_COOLDOWN_HOURS
  let rtTimer = null
  let searchTimer = null
  let requestSeq = 0
  let membersLoaded = false

  const selectedIds = new Set()
  const selectedAccounts = new Map()
  const deletingIds = new Set()
  let bulkBusy = false
  let doneBusy = false
  const f = { q: '', type: '', state: '', assignState: '', assignee: '', storm: '', sort: 'default', date: null }
function recipientOf(a) {
  const rawId = a?.assigned_to_user_id || a?.assigned_id
  const id = rawId ? String(rawId) : ''

  const m = id
    ? members.find((x) => String(x.id) === id)
    : null

  return {
    id,
    name: a?.assigned_to_name || a?.recipient_name || a?.assigned_to || m?.name || m?.code || a?.assigned_to_code || '',
  }
}
  const dateBar = h('div', {
    class: 'toolbar',
    style: 'margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;',
  })

  const datePicker = h('input', {
    type: 'date',
    class: 'input',
    style: 'width:auto;',
    value: f.date || '',
    'aria-label': 'Chọn ngày xem lịch sử',
    onchange: () => {
      if (!datePicker.value) return
      f.date = datePicker.value
      f.storm = ''
      page = 1
      renderDateBar()
      stormSelect.value = ''
loadAll()
    },
  })

  async function exportDirectedCsv(button) {
    button.disabled = true
    try {
      const exportLimit = 1000
      const allRows = []
      let total = null
      let offset = 0

      while (total == null || offset < total) {
        const res = await rpcAuthed('admin_list_directed_accounts', {
          p_code: user?.code || null,
          p_date: f.date,
          p_limit: exportLimit,
          p_offset: offset,
          p_q: f.q || null,
          p_type: f.type || null,
          p_state: f.state || null,
          p_isassigned: true,
        })
        const list = Array.isArray(res) ? res : (res?.items || res?.rows || [])
        const rawTotal = Array.isArray(res)
          ? list[0]?.total_count
          : (res?.total_count ?? res?.total)
        const parsedTotal = Number(rawTotal)
        if (rawTotal != null && Number.isFinite(parsedTotal) && parsedTotal >= 0) {
          total = parsedTotal
        } else if (list.length < exportLimit) {
          total = offset + list.length
        }

        allRows.push(...list)
        offset += exportLimit
      }

      const shown = applyFilterAndSort(allRows, true)
      if (!shown.length) {
        return toast('Không có dữ liệu acc chỉ định để xuất CSV.', 'err')
      }
      const headers = [
        'Ngày',
        'Loại',
        'Tài khoản',
        'Mật khẩu',
        'Key 2FA',
        'Đang giao cho',
        'Trạng thái',
        'Lượt Done ngày',
      ]
      const lines = [headers.map(csvCell).join(',')]
      for (const a of shown) {
        const doneCount = doneRecordsOf(a).length
        const recipient = recipientOf(a)
        const effState = getEffectiveState(a)
        const cdSec = getCooldownRemainingSec(a)
        const lockedBy = lockInfo(a).by
        const stateText =
          effState === 'cooldown'
            ? `Cooldown (${cdSec}s)`
            : effState === 'locked'
              ? `Tạm khóa${lockedBy ? ` (báo bởi ${lockedBy})` : ''}`
              : effState === 'off'
                ? STATES.off || 'Tắt / Lỗi'
                : STATES.free || 'Sẵn sàng'
        lines.push(
          [
            f.date ? fullDateLabel(f.date) : 'Tất cả ngày',
            TYPES[a.type] || a.type || '',
            a.identifier || '',
            a.secret_ref || '',
            normalizeTotpSecret(a.totp_secret || ''),
            recipient.name || 'Chưa giao',
            stateText,
            doneCount,
          ]
            .map(csvCell)
            .join(',')
        )
      }
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `kho_acc_chi_dinh_${f.date || 'tat_ca_ngay'}.csv`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast(`Đã xuất CSV (${shown.length} acc chỉ định).`, 'ok')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      button.disabled = false
    }
  }

  function renderDateBar() {
    const today = vnDateStr(0)
    datePicker.value = f.date || ''
    dateBar.replaceChildren(
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm ${!f.date ? 'btn-primary' : 'btn-ghost'}`,
            onclick: () => {
              if (!f.date) return
              f.date = null
              f.storm = ''
              page = 1
              renderDateBar()
              stormSelect.value = ''
              loadAll()
            },
          },
          'Tất cả ngày'
        ),
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm ${f.date === today ? 'btn-primary' : 'btn-ghost'}`,
            onclick: () => {
              if (f.date === today) return
              f.date = today
              f.storm = ''
              page = 1
              renderDateBar()
             stormSelect.value = ''
loadAll()
            },
          },
          `Hôm nay (${shortDateLabel(today)})`
        ),
        datePicker
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary btn-sm',
          style: 'white-space:nowrap;',
          onclick: (event) => exportDirectedCsv(event.currentTarget),
        },
        'Xuất CSV'
      )
    )
  }

  const search = h('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Tìm identifier hoặc người nhận…',
    style: 'min-width:200px;',
    oninput: () => {
      f.q = search.value.trim().toLowerCase()
      page = 1
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => {
        if (alive) loadAll()
      }, 250)
    },
  })

  const type = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Lọc loại',
      onchange: () => {
        f.type = type.value
        page = 1
        loadAll()
      },
    },
    h('option', { value: '' }, 'Mọi loại'),
    ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v }, l))
  )

  const stateSel = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Lọc trạng thái',
      onchange: () => {
        f.state = stateSel.value
        page = 1
        loadAll()
      },
    },
    h('option', { value: '' }, 'Mọi trạng thái'),
    h('option', { value: 'free' }, 'Sẵn sàng'),
    h('option', { value: 'cooldown' }, 'Cooldown'),
    h('option', { value: 'locked' }, 'Tạm khóa')
  )

  const assignFilterSel = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Lọc đã giao hoặc chưa giao',
      onchange: () => {
        f.assignState = assignFilterSel.value
        f.assignee = ''
        page = 1
        loadAll()
      },
    },
    h('option', { value: '' }, 'Tất cả (Đã giao / Chưa giao)'),
    h('option', { value: 'assigned' }, 'Đã giao'),
    h('option', { value: 'unassigned' }, 'Chưa giao')
  )

  function fillRecipientFilter() {
    const selected = f.assignState
    const userOptions = members
      .filter((m) => m?.id != null)
      .map((m) => h('option', { value: `u:${m.id}` }, `Người nhận: ${formatMemberLabel(m)}`))
    assignFilterSel.replaceChildren(
      h('option', { value: '' }, 'Tất cả (Đã giao / Chưa giao)'),
      h('option', { value: 'assigned' }, 'Đã giao'),
      h('option', { value: 'unassigned' }, 'Chưa giao'),
      ...userOptions,
    )
    if ([...assignFilterSel.options].some((option) => option.value === selected)) {
      assignFilterSel.value = selected
    } else {
      f.assignState = ''
      assignFilterSel.value = ''
    }
  }

  const stormSelect = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Lọc khung Bão Vote',
      onchange: () => {
        f.storm = stormSelect.value
        renderTable()
      },
    },
    h('option', { value: '' }, 'Mọi khung giờ'),
    h('option', { value: 'any_storm' }, '⚡ Đã vote giờ Bão (x2, x3, x5)'),
    h('option', { value: 'normal_only' }, 'Giờ thường (x1 — ngoài Bão)')
  )

  const sortSelect = h(
    'select',
    {
      class: 'input',
      'aria-label': 'Sắp xếp',
      onchange: () => {
        f.sort = sortSelect.value
        renderTable()
      },
    },
    h('option', { value: 'default' }, 'Sắp xếp: Mặc định'),
    h('option', { value: 'storm_desc' }, 'Hệ số Bão: Cao → Thấp'),
    h('option', { value: 'done_desc' }, 'Số lượt Done: Nhiều → Ít'),
    h('option', { value: 'cooldown_asc' }, 'Cooldown: Sắp hồi xong trước')
  )

  const fileInputHidden = h('input', {
    type: 'file',
    accept: '.csv,text/csv',
    hidden: true,
    onchange: onCsvFilePicked,
  })

  const memberCombobox = createMemberCombobox({
    getMembers: () => members,
    formatLabel: formatMemberLabel,
  })

  const assignBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: handleAssignSelected,
    },
    'Giao acc đã chọn'
  )

  const bulkDoneBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: handleBulkDone,
    },
    'Done acc đã giao (0)'
  )

  const bulkEditBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: openBulkEditDialog,
    },
    'Sửa đã chọn'
  )

  const bulkDeleteBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm btn-text-danger',
      style: 'border:1px solid #fecaca;background:#fef2f2;color:#dc2626;',
      onclick: handleBulkDelete,
    },
    'Xóa đã chọn'
  )

  const selectionLabel = h('span', { style: 'font-size:12.5px;font-weight:700;' }, 'Đã chọn: 0 acc')

  const assignBar = h(
    'div',
    {
      class: 'directed-accounts-assign-bar',
      style:
        'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:8px 0;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
    },
    h(
      'div',
      { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
      selectionLabel,
      memberCombobox.element,
      bulkDoneBtn,
      assignBtn,
      bulkEditBtn,
      bulkDeleteBtn
    ),
    h('span', { class: 'muted', style: 'font-size:12px;' }, 'Giao hoặc đổi người nhận cho bất kỳ tài khoản nào')
  )

  const summaryLeft = h('span', {}, 'Đang tải…')
  const summaryRight = h('span', { style: 'font-weight:600;' }, '')
  const summary = h(
    'div',
    {
      class: 'muted summary',
      style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:8px 0;',
    },
    summaryLeft,
    summaryRight
  )
  const recipientSummary = h('div', {
    style: 'display:flex;gap:8px;flex-wrap:wrap;margin:8px 0;',
  })

  const box = h('div', { class: 'table-wrap' })

  const prevPageBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      onclick: () => {
        if (page <= 1) return
        page -= 1
        loadAll()
      },
    },
    '« Trang trước'
  )
  const pageInfoSpan = h('span', { style: 'font-size:13px;font-weight:600;' }, 'Trang 1 / 1')
  const nextPageBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      onclick: () => {
        if (page >= dbTotalPages) return
        page += 1
        loadAll()
      },
    },
    'Trang sau »'
  )

  const paginationBar = h(
    'div',
    {
      style: 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;',
    },
    h('span', { class: 'muted', style: 'font-size:12.5px;' }, `Mỗi trang tối đa ${ACCOUNTS_PER_PAGE} tài khoản`),
    h('div', { style: 'display:flex;align-items:center;gap:8px;' }, prevPageBtn, pageInfoSpan, nextPageBtn)
  )

  el.append(
    dateBar,
    h(
      'div',
      { class: 'toolbar', style: 'flex-wrap:wrap;gap:8px;' },
      search,
      type,
      stateSel,
      assignFilterSel,
      stormSelect,
      sortSelect,
      h(
        'button',
        {
          class: 'btn btn-primary btn-plus push',
          title: 'Thêm tài khoản chỉ định (bắt buộc nhập Password, 2FA tùy chọn)',
          'aria-label': 'Thêm tài khoản chỉ định',
          onclick: () => openForm(),
        },
        '+'
      ),
      h(
        'button',
        {
          class: 'btn btn-ghost',
          title: 'Import CSV (type, identifier, secret_ref; totp_secret tùy chọn)',
          onclick: () => fileInputHidden.click(),
        },
        'Import CSV'
      )
    ),
    fileInputHidden,
    assignBar,
    recipientSummary,
    summary,
    box,
    paginationBar
  )

  renderDateBar()

  async function importDirectedRows(items) {
    const keyOf = (type, identifier) =>
      `${String(type || '').trim().toLowerCase()}|${String(identifier || '').trim().toLowerCase()}`
    const byTypeAndId = new Map()
    const byIdOnly = new Map()

    for (const row of rows) {
      const idKey = String(row.identifier || '').trim().toLowerCase()
      if (!idKey) continue
      byTypeAndId.set(keyOf(row.type, idKey), row)
      if (!byIdOnly.has(idKey)) byIdOnly.set(idKey, row)
    }

    const toCreate = []
    const toUpdate = []

    for (const item of items) {
      const idKey = String(item.identifier || '').trim().toLowerCase()
      const old = byTypeAndId.get(keyOf(item.type, idKey)) || byIdOnly.get(idKey)
      if (old) toUpdate.push([old, item])
      else toCreate.push(item)
    }

    let created = 0
    if (toCreate.length) {
      const result = await rpcAuthed('admin_create_directed_accounts', { p_items: toCreate })
      const reportedCreated = Number(typeof result === 'number' ? result : result?.inserted ?? result?.created)
      created = Number.isFinite(reportedCreated) ? reportedCreated : toCreate.length
    }

    const updateResults = await Promise.allSettled(
      toUpdate.map(([old, item]) => {
        const row = {
          type: item.type,
          identifier: item.identifier,
          secret_ref: item.secret_ref,
          status: old.status ?? 'available',
          cooldown_hours: String(old.cooldown_hours ?? defaultHours),
        }
        if (Object.prototype.hasOwnProperty.call(item, 'totp_secret')) row.totp_secret = item.totp_secret
        return updateAccount(old.id, row, user?.code || null)
      }),
    )
    const failed = updateResults.filter((result) => result.status === 'rejected').length

    await broadcastBoardChanged('accounts')
    await loadAll()

    return { created, updated: toUpdate.length - failed, failed }
  }

  async function onCsvFilePicked() {
    const fl = fileInputHidden.files?.[0]
    fileInputHidden.value = ''
    if (!fl) return
    try {
      const text = await fl.text()
      const { items, errors, warnings } = parseDirectedCsvText(text)
      if (!items.length) {
        return toast(errors[0] || warnings[0] || 'Không có dòng hợp lệ (cần đủ tài khoản và mật khẩu).', 'err')
      }
      const r = await importDirectedRows(items)
      const extra = []
      if (errors.length) extra.push(`bỏ qua ${errors.length} dòng lỗi`)
      if (warnings.length) extra.push(`bỏ qua ${warnings.length} key TOTP quá ngắn`)
      if (r.failed) extra.push(`${r.failed} acc cập nhật lỗi`)

      toast(
        `Import xong: thêm ${r.created}, cập nhật ${r.updated}${extra.length ? ` | ${extra.join(', ')}` : ''}.`,
        extra.length ? 'err' : 'ok',
      )
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  function openForm(item = null) {
    const typeSel = h(
      'select',
      { class: 'input' },
      ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v, selected: (item?.type || 'gmail') === v }, l))
    )
    const identifier = h('input', {
      class: 'input',
      value: item?.identifier ?? '',
      maxLength: 200,
      placeholder: 'Ví dụ: acc.chinh@gmail.com hoặc UID',
    })
    const secret = h('input', {
      class: 'input',
      value: item?.secret_ref ?? '',
      autocomplete: 'off',
      placeholder: 'Bắt buộc nhập mật khẩu / secret_ref',
    })
    const totpSecret = h('input', {
      class: 'input',
      style: 'font-family:monospace;',
      placeholder: 'Tùy chọn: Key 2FA (Base32 hoặc otpauth://…)',
      value: item?.totp_secret ?? '',
      autocomplete: 'off',
    })
    const statusSel = h(
      'select',
      { class: 'input' },
      ...Object.entries(ACCOUNT_STATUS).map(([v, l]) =>
        h('option', { value: v, selected: (item?.status ?? 'available') === v }, l)
      )
    )
    const hours = h('input', {
      class: 'input',
      type: 'number',
      min: 0,
      value: item?.cooldown_hours ?? defaultHours,
    })
    const preset = (value, label) =>
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { hours.value = value } }, label)

    const rawAssigneeId = item?.assigned_to_user_id || item?.assigned_id
    const initialAssigneeId = rawAssigneeId ? String(rawAssigneeId) : ''
    const initialRecipient = recipientOf(item).name
    let unassignChecked = false

    const assigneeCombobox = createMemberCombobox({
      getMembers: () => members,
      formatLabel: formatMemberLabel,
      placeholder: 'Gõ tên / mã / role để đổi người được giao…',
      widthStyle: 'flex:1;min-width:220px;',
    })
    if (initialAssigneeId) {
      assigneeCombobox.setValue(initialAssigneeId)
    }

    const clearAssigneeBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          assigneeCombobox.setValue('')
          unassignChecked = true
          toast('Đã chọn bỏ gán người nhận khi lưu.', 'ok')
        },
      },
      'Bỏ giao'
    )

    const assigneeRow = h(
      'div',
      { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' },
      assigneeCombobox.element,
      item?.id ? clearAssigneeBtn : null
    )

    const saveBtn = h(
      'button',
      {
        class: 'btn btn-primary',
        onclick: async () => {
          const idenVal = identifier.value.trim()
          const passVal = secret.value.trim()
          const totpUpdate = getTotpUpdate(totpSecret.value)

          if (!idenVal) return toast('Vui lòng nhập tài khoản (identifier).', 'err')
          if (!passVal) return toast('Bắt buộc nhập mật khẩu (secret_ref).', 'err')
          if (!(Number(hours.value) >= 0)) return toast('Chu kỳ cooldown không hợp lệ.', 'err')

          saveBtn.disabled = true
          try {
            const chosenAssigneeId = assigneeCombobox.getValue()
            if (item?.id) {
              const row = {
                type: typeSel.value,
                identifier: idenVal,
                secret_ref: passVal,
                status: statusSel.value,
                cooldown_hours: String(hours.value),
              }
              if (!totpUpdate.tooShort) row.totp_secret = totpUpdate.value
              if (String(item.status || '').toLowerCase() === 'locked' && statusSel.value !== 'locked') {
                row.clear_error = true
              }
              await updateAccount(item.id, row, user?.code || null)

              if (chosenAssigneeId && chosenAssigneeId !== initialAssigneeId) {
                await assignDirectedAccounts([item.id], chosenAssigneeId, user?.code || null)
              } else if (!chosenAssigneeId && unassignChecked && (initialAssigneeId || initialRecipient)) {
                await unassignDirectedAccount(item.id, user?.code || null)
              }

              toast(totpUpdate.tooShort ? 'Đã cập nhật acc chỉ định; key TOTP quá ngắn nên được bỏ qua.' : 'Đã cập nhật acc chỉ định.', totpUpdate.tooShort ? 'err' : 'ok')
            } else {
              const newItem = {
                type: typeSel.value,
                identifier: idenVal,
                secret_ref: passVal,
              }
              if (!totpUpdate.tooShort) newItem.totp_secret = totpUpdate.value || null
              await rpcAuthed('admin_create_directed_accounts', {
                p_items: [newItem],
              })
              if (chosenAssigneeId) {
                const refreshed = await listAccountsPaged({
                  page: 1,
                  pageSize: ACCOUNTS_PER_PAGE,
                  search: idenVal,
                  isAssigned: true,
                })
                const created = (refreshed?.items || []).find(
                  (r) => (r.identifier || '').toLowerCase() === idenVal.toLowerCase(),
                )
                if (created?.id) {
                  await assignDirectedAccounts([created.id], chosenAssigneeId, user?.code || null)
                }
              }
              toast(totpUpdate.tooShort ? 'Đã thêm acc chỉ định; key TOTP quá ngắn nên được bỏ qua.' : 'Đã thêm acc chỉ định.', totpUpdate.tooShort ? 'err' : 'ok')
            }
            await broadcastBoardChanged('accounts')
            d.close()
            await loadAll()
          } catch (err) {
            toast(err.message, 'err')
            saveBtn.disabled = false
          }
        },
      },
      'Lưu'
    )

    const d = openDialog(
      item ? 'Sửa tài khoản chỉ định' : 'Thêm tài khoản chỉ định',
      h(
        'div',
        { class: 'form' },
        field('Loại', typeSel),
        field('Identifier (tên đăng nhập / email)', identifier),
        field('Mật khẩu (secret_ref) *', secret, 'Bắt buộc nhập mật khẩu của tài khoản.'),
        field('Key 2FA (Secret TOTP)', totpSecret, 'Tùy chọn — có thể để trống nếu chưa có 2FA.'),
        field(
          'Người được giao',
          assigneeRow,
          initialRecipient
            ? `Hiện đang giao cho: ${initialRecipient}. Gõ để đổi sang người khác hoặc bấm "Bỏ giao".`
            : 'Tùy chọn — gõ tên/mã để giao ngay khi lưu.'
        ),
        field('Trạng thái', statusSel),
        field(
          'Chu kỳ đếm ngược sau khi done',
          h(
            'div',
            { class: 'inline' },
            hours,
            h('span', {}, 'giờ'),
            preset(defaultHours, `${hoursText(defaultHours)} (mặc định)`),
            ...COOLDOWN_PRESETS.map((v) => preset(v, hoursText(v)))
          )
        )
      ),
      [saveBtn],
      { onClose: () => assigneeCombobox.destroy() }
    )
  }

  function openHistory(a) {
    const recs = runsOf(a)
    const holder = getHolderName(a)
    const tableRows = Array.from({ length: MAX_DAILY_RUNS }, (_, idx) => {
      const rec = recs[idx]
      const runNum = idx + 1
      if (rec) {
        const timeIso = rec.event_at || rec.completed_at || rec.checked_at
        const mult = Number(rec.storm_multiplier) || 1
        return h(
          'tr',
          {},
          h('td', {}, h('strong', {}, `Lần ${runNum}`)),
          h('td', {}, rec.member_name || rec.reporter_name || holder || '—'),
          h('td', {}, formatTimeVN(timeIso)),
          h(
            'td',
            {},
            isErrorRecord(rec)
              ? h(
                  'span',
                  { style: 'color:#b91c1c;font-weight:700;' },
                  `✗ Báo khóa${rec.error_note ? `: ${rec.error_note}` : ' (không cooldown)'}`,
                )
              : mult > 1
                ? `⚡ x${mult} (${rec.storm_window || 'Giờ Bão'})`
                : 'Thường (x1)',
          )
        )
      }
      return h(
        'tr',
        {},
        h('td', { class: 'muted' }, `Lần ${runNum}`),
        h('td', { class: 'muted' }, 'Chưa có'),
        h('td', { class: 'muted' }, '—'),
        h('td', { class: 'muted' }, '—')
      )
    })

    openDialog(
      `Chi tiết ${f.date ? `ngày ${shortDateLabel(f.date)}` : 'mọi ngày'} — ${a.identifier} (${recs.length}/${MAX_DAILY_RUNS})`,
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h('thead', {}, h('tr', {}, ...['Lần', 'Người thực hiện', 'Giờ Done', 'Khung Bão'].map((t) => h('th', {}, t)))),
          h('tbody', {}, tableRows)
        )
      ),
      []
    )
  }

  async function handleAssignSelected() {
    const targetUserId = memberCombobox.getValue()
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 acc chỉ định.', 'err')
    if (!targetUserId) return toast('Hãy gõ và chọn người nhận.', 'err')

    bulkBusy = true
    renderTable()
    try {
      await assignDirectedAccounts(ids, targetUserId, user?.code || null)
      selectedIds.clear()
      selectedAccounts.clear()
      memberCombobox.setValue('')
      toast(`Đã giao ${ids.length} acc chỉ định.`, 'ok')
      await broadcastBoardChanged('accounts')
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      bulkBusy = false
      if (alive) renderTable()
    }
  }

  async function removeSingle(a) {
    if (!a?.id || deletingIds.has(a.id)) return
    const ok = await confirmDialog(
      `Xóa hẳn tài khoản "${a.identifier}" khỏi hệ thống? Hành động này không thể hoàn tác.`,
      'Xóa hẳn'
    )
    if (!ok) return
    deletingIds.add(a.id)
    renderTable()
    try {
      await rpcAuthed('admin_delete_account', { p_id: a.id })
      selectedIds.delete(a.id)
      selectedAccounts.delete(a.id)
      toast(`Đã xóa hẳn "${a.identifier}".`, 'ok')
      await broadcastBoardChanged('accounts')
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      deletingIds.delete(a.id)
      if (alive) renderTable()
    }
  }

  async function handleBulkDelete() {
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 acc để xóa.', 'err')
    const ok = await confirmDialog(
      `Xóa hẳn ${ids.length} tài khoản đã chọn khỏi hệ thống? Hành động này không thể hoàn tác.`,
      'Xóa hẳn'
    )
    if (!ok) return
    bulkBusy = true
    renderTable()
    try {
      const results = await Promise.allSettled(
        ids.map((id) => rpcAuthed('admin_delete_account', { p_id: id })),
      )
      const okCount = results.filter((result) => result.status === 'fulfilled').length
      const failCount = results.length - okCount
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          selectedIds.delete(ids[index])
          selectedAccounts.delete(ids[index])
        }
      })
      await broadcastBoardChanged('accounts')
      await loadAll()
      toast(
        failCount ? `Đã xóa hẳn ${okCount}/${ids.length} acc (${failCount} lỗi).` : `Đã xóa hẳn ${okCount} acc.`,
        failCount ? 'err' : 'ok'
      )
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      bulkBusy = false
      if (alive) renderTable()
    }
  }

  function getSelectedReadyDirectedAccounts() {
    return [...selectedIds]
      .map((id) => selectedAccounts.get(id) || rows.find((row) => String(row.id) === String(id)))
      .filter((account) => account && isDirectedDoneEligible(account))
  }

  async function handleBulkDone() {
    const accounts = getSelectedReadyDirectedAccounts()
    if (!accounts.length) {
      return toast('Hãy chọn ít nhất 1 tài khoản chỉ định đang sẵn sàng để Done.', 'err')
    }
    await runDoneBatch(accounts, bulkDoneBtn)
  }

  async function runDoneBatch(accounts, triggerBtn) {
    if (doneBusy || bulkBusy || !accounts.length) return
    doneBusy = true
    for (const button of box.querySelectorAll('button')) button.disabled = true
    for (const checkbox of box.querySelectorAll('input[type="checkbox"]')) checkbox.disabled = true
    bulkDoneBtn.disabled = true
    assignBtn.disabled = true
    bulkEditBtn.disabled = true
    bulkDeleteBtn.disabled = true
    const completedIds = []

    try {
      await executeDoneBatch({
        items: accounts,
        triggerBtn,
        runOneFn: (account, awardIds) => completeDirectedAssignment({
          assignmentId: account.assignment_id || account.id || null,
          accountId: account.account_id || account.id,
          totpSecret: normalizeTotpSecret(account.totp_secret || ''),
          awardIds,
        }),
        onItemDone: (_nextState, account) => {
          completedIds.push(account.id)
          selectedIds.delete(account.id)
          selectedAccounts.delete(account.id)
        },
      })
    } catch (err) {
      toast(`Lỗi khi Done: ${err?.message || err}`, 'err')
    } finally {
      doneBusy = false
      if (completedIds.length) {
        try {
          await broadcastBoardChanged('accounts')
        } catch (err) {
          toast(`Không thể đồng bộ danh sách sau khi Done: ${err?.message || err}`, 'err')
        }
        await loadAll()
        if (alive) renderTable()
        toast(`Đã hoàn thành ${completedIds.length}/${accounts.length} acc chỉ định.`, 'ok')
      } else if (alive) {
        renderTable()
      }
    }
  }

  function applyFilterAndSort(source, includeAssignmentFilters = false) {
    const filtered = source.filter((a) => {
      if (includeAssignmentFilters) {
        if (f.assignee) {
          if (f.assignee === '__UNASSIGNED__') {
            if (getAssignedFilterState(a) !== 'unassigned') return false
          } else if ((recipientOf(a).name || 'Chưa giao') !== f.assignee) {
            return false
          }
        }
        if (f.assignState) {
          if (f.assignState.startsWith('u:')) {
            if (recipientOf(a).id !== f.assignState.slice(2)) return false
          } else if (getAssignedFilterState(a) !== f.assignState) {
            return false
          }
        }
      }
      if (f.storm) {
        const recs = doneRecordsOf(a)
        const hasStorm = recs.some((r) => (Number(r.storm_multiplier) || 1) > 1)
        if (f.storm === 'any_storm' && !hasStorm) return false
        if (f.storm === 'normal_only' && (hasStorm || !recs.length)) return false
      }
      return true
    })

    if (f.sort === 'storm_desc') return [...filtered].sort((a, b) => maxStormMultiplier(b) - maxStormMultiplier(a))
    if (f.sort === 'done_desc') return [...filtered].sort((a, b) => doneRecordsOf(b).length - doneRecordsOf(a).length)
    if (f.sort === 'cooldown_asc') {
      return [...filtered].sort(
        (a, b) => (getCooldownRemainingSec(a) || Number.MAX_SAFE_INTEGER) - (getCooldownRemainingSec(b) || Number.MAX_SAFE_INTEGER)
      )
    }
    return filtered
  }

  function totpAndPassCell(a) {
    const secret = normalizeTotpSecret(a.totp_secret || '')
    const pass = a.secret_ref || ''
    let shown = false
    const valSpan = h(
      'code',
      {
        style: 'font-size:11px;background:#f1f5f9;padding:2px 6px;border-radius:4px;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle;',
        title: `MK: ${pass || '—'} | 2FA: ${secret || 'Chưa có'}`,
      },
      secret ? '••••••' : 'Chưa có'
    )
    const toggleBtn = secret
      ? h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            style: 'font-size:11px;padding:1px 5px;',
            onclick: () => {
              shown = !shown
              valSpan.textContent = shown ? `${pass ? `${pass} • ` : ''}${secret}` : '••••••'
              toggleBtn.textContent = shown ? 'Ẩn' : 'Hiện'
            },
          },
          'Hiện'
        )
      : null
    const cpBtn =
      secret || pass
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              style: 'font-size:11px;padding:1px 5px;',
              onclick: async () => {
                const ok = await copyText(secret || pass)
                toast(ok ? 'Đã copy 2FA/MK' : 'Không copy được', ok ? 'ok' : 'err')
              },
            },
            'Copy'
          )
        : null
    return h('div', { style: 'display:inline-flex;align-items:center;gap:4px;' }, valSpan, toggleBtn, cpBtn)
  }

  function recipientCell(a) {
    const recipient = recipientOf(a)
    return h(
      'div',
      { style: 'display:flex;align-items:center;gap:6px;min-width:120px;' },
      h('span', {}, recipient.name || 'Chưa giao'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-xs',
          onclick: () => openAssignDialog(a),
        },
        'Đổi',
      ),
    )
  }

  function openAssignDialog(a) {
    const recipient = recipientOf(a)
    const combobox = createMemberCombobox({
      getMembers: () => members,
      formatLabel: formatMemberLabel,
      placeholder: 'Gõ tên / mã để tìm người nhận…',
      widthStyle: 'width:100%;',
    })
    if (recipient.id) combobox.setValue(recipient.id)

    const saveBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const targetUserId = combobox.getValue()
          if (!targetUserId) return toast('Hãy chọn người nhận.', 'err')
          saveBtn.disabled = true
          try {
            await assignDirectedAccounts([a.id], targetUserId, user?.code || null)
            d.close()
            await broadcastBoardChanged('accounts')
            await loadAll()
            toast(`Đã đổi người nhận của "${a.identifier}".`, 'ok')
          } catch (err) {
            toast(err.message, 'err')
            saveBtn.disabled = false
          }
        },
      },
      'Lưu',
    )
    const d = openDialog(
      `Đổi người nhận — ${a.identifier}`,
      h('div', { class: 'form' }, field('Người nhận', combobox.element)),
      [saveBtn],
    )
    d.el.addEventListener('close', () => combobox.destroy(), { once: true })
  }

  function openBulkEditDialog() {
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 acc để sửa.', 'err')

    const keepType = h('input', { type: 'checkbox', checked: true })
    const typeSel = h(
      'select',
      { class: 'input' },
      ...Object.entries(TYPES).map(([value, label]) => h('option', { value }, label)),
    )
    const keepStatus = h('input', { type: 'checkbox', checked: true })
    const statusSel = h(
      'select',
      { class: 'input' },
      ...Object.entries(ACCOUNT_STATUS).map(([value, label]) => h('option', { value }, label)),
    )
    const keepCooldown = h('input', { type: 'checkbox', checked: true })
    const cooldownInput = h('input', {
      class: 'input',
      type: 'number',
      min: 0,
      value: String(defaultHours),
    })
    const keepTotp = h('input', { type: 'checkbox', checked: true })
    const totpInput = h('input', {
      class: 'input',
      type: 'text',
      autocomplete: 'off',
      placeholder: 'Để trống để xóa key 2FA',
    })
    const keepRecipient = h('input', { type: 'checkbox', checked: true })
    const assigneeCombobox = createMemberCombobox({
      getMembers: () => members,
      formatLabel: formatMemberLabel,
      placeholder: 'Gõ tên / mã để giao cho người nhận…',
      widthStyle: 'flex:1;min-width:220px;',
    })
    let unassignRequested = false
    const unassignBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          unassignRequested = !unassignRequested
          keepRecipient.checked = false
          assigneeCombobox.setValue('')
          unassignBtn.textContent = unassignRequested ? 'Hủy bỏ giao' : 'Bỏ giao'
        },
      },
      'Bỏ giao',
    )
    const recipientControls = h(
      'div',
      { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
      assigneeCombobox.element,
      unassignBtn,
    )

    const makeField = (label, keepInput, control) =>
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;' },
        h(
          'label',
          { style: 'display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;cursor:pointer;' },
          keepInput,
          `Giữ nguyên ${label}`,
        ),
        control,
      )

    const keepableFields = [
      [keepType, typeSel],
      [keepStatus, statusSel],
      [keepCooldown, cooldownInput],
      [keepTotp, totpInput],
    ]
    for (const [keepInput, control] of keepableFields) {
      control.disabled = true
      keepInput.onchange = () => {
        control.disabled = keepInput.checked
      }
    }
    const syncRecipientDisabled = () => {
      const disabled = keepRecipient.checked
      recipientControls.style.opacity = disabled ? '0.55' : ''
      recipientControls.style.pointerEvents = disabled ? 'none' : ''
    }
    keepRecipient.onchange = syncRecipientDisabled
    syncRecipientDisabled()

    const saveBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const updateType = !keepType.checked
          const updateStatus = !keepStatus.checked
          const updateCooldown = !keepCooldown.checked
          const updateTotp = !keepTotp.checked
          const updateRecipient = !keepRecipient.checked
          const targetUserId = updateRecipient ? assigneeCombobox.getValue() : ''

          if (!updateType && !updateStatus && !updateCooldown && !updateTotp && !updateRecipient) {
            return toast('Bỏ chọn "Giữ nguyên" ở ít nhất một trường để cập nhật.', 'err')
          }
          if (updateCooldown && (!Number.isFinite(Number(cooldownInput.value)) || Number(cooldownInput.value) < 0)) {
            return toast('Chu kỳ cooldown phải là số >= 0.', 'err')
          }
          if (updateRecipient && !targetUserId && !unassignRequested) {
            return toast('Hãy chọn người nhận hoặc bấm "Bỏ giao".', 'err')
          }

          const totpUpdate = updateTotp ? getTotpUpdate(totpInput.value) : null
          const shouldUpdateTotp = Boolean(updateTotp && !totpUpdate.tooShort)
          if (updateTotp && totpUpdate.tooShort &&
              !updateType && !updateStatus && !updateCooldown && !updateRecipient) {
            return toast('Key TOTP quá ngắn; không có trường hợp lệ nào khác để cập nhật.', 'err')
          }

          const rowPatch = {}
          if (updateType) rowPatch.type = typeSel.value
          if (updateStatus) rowPatch.status = statusSel.value
          if (updateCooldown) rowPatch.cooldown_hours = String(cooldownInput.value)
          if (shouldUpdateTotp) rowPatch.totp_secret = totpUpdate.value

          bulkBusy = true
          saveBtn.disabled = true
          renderTable()
          try {
            const results = await Promise.allSettled(
              ids.map(async (id) => {
                const account =
                  selectedAccounts.get(id) ||
                  rows.find((row) => String(row.id) === String(id))
                if (!account) {
                  throw new Error(`Không tìm thấy tài khoản ${id} trong danh sách đã tải.`)
                }
                const accountPatch = { ...rowPatch }
                if (
                  updateStatus &&
                  String(account.status || '').toLowerCase() === 'locked' &&
                  statusSel.value !== 'locked'
                ) {
                  accountPatch.clear_error = true
                }
                if (Object.keys(accountPatch).length) {
                  await updateAccount(id, accountPatch, user?.code || null)
                }
                if (updateRecipient) {
                  if (targetUserId) {
                    await assignDirectedAccounts([id], targetUserId, user?.code || null)
                  } else {
                    await unassignDirectedAccount(id, user?.code || null)
                  }
                }
              }),
            )
            const successfulIds = new Set()
            const failedResults = []
            results.forEach((result, index) => {
              if (result.status === 'fulfilled') successfulIds.add(ids[index])
              else failedResults.push(result)
            })
            for (const id of successfulIds) {
              selectedIds.delete(id)
              selectedAccounts.delete(id)
            }

            d.close()
            await broadcastBoardChanged('accounts')
            await loadAll()
            const failedNote = failedResults.length
              ? ` (${failedResults.length} lỗi${failedResults[0].reason?.message ? `: ${failedResults[0].reason.message}` : ''})`
              : ''
            const totpNotice = updateTotp && totpUpdate.tooShort ? '; key TOTP quá ngắn nên được bỏ qua' : ''
            toast(
              `Đã cập nhật ${successfulIds.size}/${ids.length} tài khoản${failedNote}${totpNotice}.`,
              failedResults.length || (updateTotp && totpUpdate.tooShort) ? 'err' : 'ok',
            )
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            bulkBusy = false
            saveBtn.disabled = false
            if (alive) renderTable()
          }
        },
      },
      'Cập nhật',
    )
    const cancelBtn = h(
      'button',
      { type: 'button', class: 'btn btn-ghost', onclick: () => d.close() },
      'Hủy',
    )
    const d = openDialog(
      `Sửa ${ids.length} tài khoản đã chọn`,
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:10px;' },
        makeField('loại tài khoản', keepType, typeSel),
        makeField('trạng thái', keepStatus, statusSel),
        makeField('chu kỳ cooldown (giờ)', keepCooldown, cooldownInput),
        makeField('Key 2FA', keepTotp, totpInput),
        makeField('người được giao', keepRecipient, recipientControls),
      ),
      [cancelBtn, saveBtn],
    )
    d.el.addEventListener('close', () => assigneeCombobox.destroy(), { once: true })
  }

  function renderAssigneeBadges(summaryList = []) {
    if (!Array.isArray(summaryList) || !summaryList.length) {
      recipientSummary.replaceChildren()
      return
    }

    const chips = summaryList.map((entry) => {
      const name = entry.label || entry.assignee || 'Chưa giao'
      const key = entry.key || (name === 'Chưa giao' ? '__UNASSIGNED__' : name)
      const total = Number(entry.total) || 0
      const locked = Number(entry.locked) || 0
      const label = locked > 0 ? `${name}: ${total} acc · ${locked} khóa` : `${name}: ${total} acc`
      const isActive = f.assignee === key

      return h(
        'button',
        {
          type: 'button',
          class: `btn btn-sm ${isActive ? 'btn-primary' : 'btn-ghost'}`,
          style: 'border:1px solid #cbd5e1;border-radius:8px;font-weight:600;',
          onclick: () => {
            f.assignee = isActive ? '' : key
            f.assignState = ''
            assignFilterSel.value = ''
            page = 1
            loadAll()
          },
        },
        label
      )
    })

    recipientSummary.replaceChildren(...chips)
  }

  function stateCell(a) {
    const effState = getEffectiveState(a)
    if (effState === 'locked') {
      const { by, at, reason } = lockInfo(a)
      return h(
        'div',
        {},
        h(
          'span',
          {
            style:
              'display:inline-block;padding:2px 8px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-size:12px;font-weight:700;',
          },
          'Tạm khóa'
        ),
        h(
          'div',
          {
            class: 'muted',
            style: 'font-size:11px;margin-top:2px;color:#dc2626;',
          },
          `Báo bởi: ${by || '—'}${at ? ` · ${formatTimeVN(at)}` : ''}`
        ),
        h(
          'div',
          {
            style: 'font-size:11px;margin-top:2px;color:#7f1d1d;max-width:240px;white-space:normal;word-break:break-word;',
          },
          `Lý do: ${reason || 'Chưa ghi lý do'}`
        )
      )
    }
    if (effState === 'off') {
      return tag(STATES.off || 'Tắt / Lỗi', 'off')
    }
    if (effState === 'cooldown' && a.available_at) {
      const t = tag(countdownClock(a.available_at) || STATES.cooldown || 'Cooldown', 'cooldown')
      t.dataset.until = a.available_at
      return t
    }
    return tag(STATES.free, 'free')
  }

  function progressCell(a) {
    const runs = runsOf(a)
    const doneCount = runs.filter((record) => !isErrorRecord(record)).length
    const badges = Array.from({ length: MAX_DAILY_RUNS }, (_, idx) => {
      const runNum = idx + 1
      const rec = runs[idx]
      const isError = rec && isErrorRecord(rec)
      const done = rec && !isError
      return h(
        'span',
        {
          class: `account-progress-slot ${isError ? 'is-error' : done ? 'is-done' : 'is-empty'}`,
          title: isError ? `Báo khóa bởi ${lockInfo(a).by || '—'} (không cooldown)` : '',
          style: isError
            ? 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:700;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;'
            : done
            ? 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:600;background:#dcfce7;color:#166534;'
            : 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;background:#f1f5f9;color:#94a3b8;',
        },
        isError ? `L${runNum} ✗` : done ? `L${runNum} ✓` : `L${runNum}`,
      )
    })
    return h(
      'div',
      {
        style: 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;cursor:pointer;',
        onclick: () => openHistory(a),
      },
      ...badges,
      h('span', { class: 'muted', style: 'font-size:12px;margin-left:4px;' }, `(${doneCount}/${MAX_DAILY_RUNS})`)
    )
  }

  function renderTable() {
    selectionLabel.textContent = `Đã chọn: ${selectedIds.size} acc`
    const selectedDoneCount = getSelectedReadyDirectedAccounts().length
    bulkDoneBtn.textContent = `Done acc đã giao (${selectedDoneCount})`
    bulkDoneBtn.disabled = doneBusy || bulkBusy || selectedDoneCount === 0
    const actionsDisabled = bulkBusy || doneBusy || selectedIds.size === 0
    assignBtn.disabled = actionsDisabled
    bulkEditBtn.disabled = actionsDisabled
    bulkDeleteBtn.disabled = actionsDisabled

    const pageSlice = applyFilterAndSort(rows)
    renderAssigneeBadges(assigneeSummary)
    if (page > dbTotalPages) page = dbTotalPages
    const startIdx = dbTotalCount === 0 || !pageSlice.length ? 0 : (page - 1) * ACCOUNTS_PER_PAGE + 1
    const endIdx = pageSlice.length ? Math.min(dbTotalCount, startIdx + pageSlice.length - 1) : 0

    const totalDonePage = pageSlice.reduce((s, a) => s + doneRecordsOf(a).length, 0)
    const totalStormPage = pageSlice.reduce(
      (s, a) => s + doneRecordsOf(a).filter((r) => (Number(r.storm_multiplier) || 1) > 1).length,
      0
    )

    summaryLeft.textContent = `Hiển thị ${startIdx}–${endIdx} / ${dbTotalCount} tài khoản (Trang ${page}/${dbTotalPages}).`
    summaryRight.textContent = `Trang này (${f.date ? shortDateLabel(f.date) : 'Tất cả ngày'}): ${totalDonePage} lượt Done (${totalStormPage} lượt giờ Bão ⚡)`
    pageInfoSpan.textContent = `Trang ${page} / ${dbTotalPages}`
    prevPageBtn.disabled = page <= 1
    nextPageBtn.disabled = page >= dbTotalPages

    const allChecked = pageSlice.length > 0 && pageSlice.every((a) => selectedIds.has(a.id))
    const someChecked = pageSlice.some((a) => selectedIds.has(a.id))
    const selectAllCb = h('input', {
      type: 'checkbox',
      'aria-label': 'Chọn tất cả acc chỉ định trang này',
      checked: allChecked,
      disabled: bulkBusy || doneBusy,
      onchange: (e) => {
        if (e.target.checked) {
          pageSlice.forEach((a) => {
            selectedIds.add(a.id)
            selectedAccounts.set(a.id, a)
          })
        } else {
          pageSlice.forEach((a) => {
            selectedIds.delete(a.id)
            selectedAccounts.delete(a.id)
          })
        }
        renderTable()
      },
    })
    selectAllCb.indeterminate = !allChecked && someChecked

    box.replaceChildren(
      h(
        'table',
        { class: 'table' },
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', { style: 'width:36px;' }, selectAllCb),
            ...['Loại', 'Tài khoản', 'Người nhận', 'Key 2FA', 'Trạng thái', 'Khung Bão Vote', f.date ? `Tiến độ ngày ${shortDateLabel(f.date)}` : 'Tiến độ', ''].map(
              (t) => h('th', {}, t)
            )
          )
        ),
        h(
          'tbody',
          {},
          pageSlice.map((a) => {
            const rowCb = h('input', {
              type: 'checkbox',
              checked: selectedIds.has(a.id),
              disabled: bulkBusy || doneBusy,
              onchange: (e) => {
                if (e.target.checked) {
                  selectedIds.add(a.id)
                  selectedAccounts.set(a.id, a)
                } else {
                  selectedIds.delete(a.id)
                  selectedAccounts.delete(a.id)
                }
                renderTable()
              },
            })
            const stormRec = doneRecordsOf(a).find((r) => (Number(r.storm_multiplier) || 1) > 1)
            const stormCell = stormRec
              ? h(
                  'span',
                  {
                    style:
                      'display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;',
                  },
                  `⚡ x${stormRec.storm_multiplier} (${stormRec.storm_window || 'Giờ Bão'})`
                )
              : h('span', { class: 'muted', style: 'font-size:12px;' }, 'Thường (x1)')

            return h(
              'tr',
              {},
              h('td', {}, rowCb),
              h('td', {}, typeBadge(a.type)),
              h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
              h('td', {}, recipientCell(a)),
              h('td', {}, totpAndPassCell(a)),
              h('td', {}, stateCell(a)),
              h('td', {}, stormCell),
              h('td', {}, progressCell(a)),
              h(
                'td',
                { class: 'row-actions' },
                h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openHistory(a) }, 'Chi tiết'),
                h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openForm(a) }, 'Sửa'),
                ...(isDirectedDoneEligible(a)
                  ? [h('button', {
                      type: 'button',
                      class: 'btn btn-primary btn-sm',
                      'data-admin-done': '',
                      disabled: doneBusy,
                      onclick: (event) => runDoneBatch([a], event.currentTarget),
                    }, 'Done')]
                  : []),
                h(
                  'button',
                  {
                    class: 'btn btn-ghost btn-sm btn-text-danger',
                    disabled: deletingIds.has(a.id) || doneBusy,
                    onclick: () => removeSingle(a),
                  },
                  deletingIds.has(a.id) ? '…' : 'Xóa'
                )
              )
            )
          })
        )
      )
    )
  }

  async function loadAll() {
    const seq = ++requestSeq
    const selectedMember = f.assignState.startsWith('u:')
      ? members.find((member) => String(member.id) === f.assignState.slice(2))
      : null
    const filterKey =
      f.assignee ||
      (f.assignState === 'unassigned'
        ? '__UNASSIGNED__'
        : selectedMember
          ? selectedMember.name || selectedMember.code || 'ALL'
          : 'ALL')
    try {
      const [accList, memList] = await Promise.all([
        listAccountsPaged({
          page,
          pageSize: ACCOUNTS_PER_PAGE,
          filterKey,
          search: f.q,
          status: ({ free: 'READY', cooldown: 'COOLDOWN', locked: 'LOCKED' })[f.state] || 'ALL',
          isAssigned: true,
          date: f.date,
          type: f.type || 'ALL',
          assignState:
            f.assignState === 'unassigned'
              ? 'UNASSIGNED'
              : f.assignState === 'assigned' || selectedMember
                ? 'ASSIGNED'
                : 'ALL',
        }),
        membersLoaded
          ? Promise.resolve(members)
          : rpcAuthed('admin_list_assignable_members').catch(() => []),
      ])
      if (!alive || seq !== requestSeq) return
      const rawAcc = Array.isArray(accList) ? accList : (accList?.items || accList?.rows || [])
      const quickFilters = Array.isArray(accList?.quick_filters) ? accList.quick_filters : []
      assigneeSummary = quickFilters
      rows = rawAcc
      dbTotalCount = Math.max(0, Number(accList?.total) || 0)
      dbTotalPages = Math.max(1, Number(accList?.total_pages) || 1)
      if (page > dbTotalPages) {
        page = dbTotalPages
        loadAll()
        return
      }
      members = Array.isArray(memList) ? memList : []
      membersLoaded = true
      fillRecipientFilter()
      for (const row of rows) {
        if (selectedIds.has(row.id)) selectedAccounts.set(row.id, row)
      }
      memberCombobox.refresh()
      renderTable()
    } catch (err) {
      if (alive && seq === requestSeq) toast(err.message, 'err')
    }
  }

  const tick = setInterval(() => {
    if (document.hidden) return
    el.querySelectorAll('[data-until]').forEach((n) => {
      n.textContent = countdownClock(n.dataset.until) || STATES.free
    })
  }, 1000)

  const unsubRealtime = onBoardChanged(() => {
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => {
      if (alive && !document.hidden) loadAll()
    }, 1500)
  }, ['accounts', 'assignments'])

  loadAll()

  return () => {
    alive = false
    clearInterval(tick)
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
    memberCombobox.destroy()
  }
}