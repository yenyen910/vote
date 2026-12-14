import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { copyText } from '../../utils/clipboard.js'
import { rpcAuthed, clearRpcReadCache } from '../../services/api.js'
import {
  adminUpdateAccountWithStatus,
  adminWithdrawAccounts,
  importAccounts,
  updateAccount,
} from '../../services/admin.js'
import { onBoardChanged, broadcastBoardChanged } from '../../services/realtime.js'
import { DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'
import { completePoolAccount } from '../../services/member.js'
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
      a?.reported_by_name ||
      a?.error_reported_by_name ||
        a?.locked_by_name ||
        a?.locked_by ||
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

function getAccountStatusInfo(acc) {
  if (acc.status === 'withdrawn') {
    return { label: 'Đã rút', cls: 'badge badge-withdrawn' }
  }
  if (acc.status === 'error') {
    return { label: 'Lỗi', cls: 'badge badge-error' }
  }
  if (acc.status === 'disabled') {
    return { label: 'Tạm khóa', cls: 'badge badge-muted' }
  }
  if (acc.available_at && new Date(acc.available_at) > new Date()) {
    return { label: 'Cooldown', cls: 'badge badge-cooldown' }
  }
  return { label: 'Sẵn sàng', cls: 'badge badge-ready' }
}

function getHolderName(a) {
  return String(a?.assigned_to_name || a?.assigned_to || '').trim()
}

function isOffStatus(a) {
  const st = String(a?.status || '').toLowerCase()
  return ['locked', 'disabled', 'error', 'checkpoint', 'off'].includes(st) || a?.state === 'off'
}

function getEffectiveState(a) {
  if (String(a?.status || '').toLowerCase() === 'withdrawn') return 'withdrawn'
  if (isOffStatus(a)) return 'off'
  if (getHolderName(a)) return 'assigned'
  if (getCooldownRemainingSec(a) > 0) return 'cooldown'
  return 'free'
}

function matchesStateFilter(a, stateFilter) {
  if (!stateFilter) return true
  const st = String(a?.status || '').toLowerCase()
  const eff = getEffectiveState(a)
  const target = String(stateFilter).toLowerCase()

  if (target === 'withdrawn') return st === 'withdrawn'
  if (target === 'locked') return st === 'locked'
  if (target === 'free' || target === 'ready' || target === 'available') {
    return st !== 'withdrawn' && eff === 'free'
  }
  if (target === 'assigned') return st !== 'withdrawn' && eff === 'assigned'
  if (target === 'cooldown') return st !== 'withdrawn' && eff === 'cooldown'
  if (target === 'off') return st !== 'withdrawn' && eff === 'off'
  return st === target || eff === target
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

function normalizeCsvStatus(raw) {
  const s = String(raw || '').trim().toLowerCase()
  if (!s) return ''
  if (['locked', 'tam khoa', 'tạm khóa', 'khoa', 'khóa'].includes(s)) return 'locked'
  if (['withdrawn', 'da rut', 'đã rút', 'rut', 'rút'].includes(s)) return 'withdrawn'
  if (['available', 'free', 'ready', 'san sang', 'sẵn sàng'].includes(s)) return 'available'
  return ''
}

function parseAccountsCsvText(text) {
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
    'status',
    'trang_thai',
  ])

  const hasHeader = firstCells.some((c) => knownHeaders.has(c))
  const headerMap = {}

  if (hasHeader) {
    firstCells.forEach((col, idx) => {
      if (['identifier', 'email', 'account'].includes(col)) headerMap.identifier = idx
      else if (['type', 'loai'].includes(col)) headerMap.type = idx
      else if (['secret_ref', 'password', 'mat_khau'].includes(col)) headerMap.secret_ref = idx
      else if (['totp_secret', '2fa', 'secret'].includes(col)) headerMap.totp_secret = idx
      else if (['status', 'trang_thai'].includes(col)) headerMap.status = idx
    })
  } else {
    headerMap.type = 0
    headerMap.identifier = 1
    headerMap.secret_ref = 2
    headerMap.totp_secret = 3
    headerMap.status = 4
  }

  const startIdx = hasHeader ? 1 : 0
  const items = []
  const errors = []
  const warnings = []
  const seen = new Set()

  for (let i = startIdx; i < rawLines.length; i++) {
    const lineNo = i + 1
    const cells = splitCsvLine(rawLines[i], delimiter)
    const getCol = (key) => (headerMap[key] != null ? (cells[headerMap[key]] ?? '').trim() : '')

    const rawIden = getCol('identifier')
    if (!rawIden) {
      errors.push(`Dòng ${lineNo}: thiếu identifier / email.`)
      continue
    }

    const type = (getCol('type') || 'gmail').toLowerCase()

    if (!TYPES[type]) {
      errors.push(`Dòng ${lineNo}: loại "${type}" không hợp lệ.`)
      continue
    }

    const key = `${type}|${rawIden.trim().toLowerCase()}`

    if (seen.has(key)) {
      errors.push(`Dòng ${lineNo}: trùng "${rawIden}".`)
      continue
    }

    seen.add(key)

    const rawSecret = getCol('secret_ref')
    const rawTotp = getCol('totp_secret')
    const totpUpdate = getTotpUpdate(rawTotp)
    if (totpUpdate.tooShort) warnings.push(`Dòng ${lineNo}: key TOTP quá ngắn; đã bỏ qua key 2FA.`)

    const parsedStatus = normalizeCsvStatus(getCol('status'))

    const item = {
      type,
      identifier: rawIden,
      secret_ref: rawSecret || null,
      ...(parsedStatus ? { status: parsedStatus } : {}),
    }
    if (headerMap.totp_secret != null && !totpUpdate.tooShort) item.totp_secret = totpUpdate.value
    items.push(item)
  }

  return { items, errors, warnings }
}

export function renderAccountsTab(el, user) {
  let alive = true
  let rows = []
  let page = 1
  let dbTotalCount = 0
  const defaultHours = DEFAULT_COOLDOWN_HOURS
  let rtTimer = null
  let searchTimer = null

  const selectedIds = new Set()
  const selectedAccounts = new Map()
  const deletingIds = new Set()
  const movingIds = new Set()
  let bulkEditBusy = false
  let bulkWithdrawBusy = false
  let doneBusy = false
  let requestSeq = 0
  let isLoading = false
  let pendingReload = false
  const f = { q: '', type: '', state: '', storm: '', sort: 'default', date: vnDateStr(0) }

  const dateBar = h('div', {
    class: 'toolbar',
    style: 'margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;',
  })

  const datePicker = h('input', {
    type: 'date',
    class: 'input',
    style: 'width:auto;',
    value: f.date,
    'aria-label': 'Chọn ngày xem lịch sử',
    onchange: () => {
      if (!datePicker.value) return
      f.date = datePicker.value
      f.storm = ''
      stormSelect.value = ''
      page = 1
      renderDateBar()
      loadAll()
    },
  })

  async function exportAccountsCsv(button) {
    button.disabled = true
    try {
      const exportLimit = 1000
      const allRows = []
      let total = null
      let offset = 0

      while (total == null || offset < total) {
        const res = await rpcAuthed('admin_list_accounts', {
          p_code: user?.code || null,
          p_date: f.date,
          p_limit: exportLimit,
          p_offset: offset,
          p_q: f.q || null,
          p_type: f.type || null,
          p_state: f.state || null,
          p_isassigned: false,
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

      const shown = applyClientStormAndSort(allRows)
      if (!shown.length) {
        return toast('Không có dữ liệu tài khoản để xuất CSV.', 'err')
      }
      const headers = [
        'Ngày',
        'Loại',
        'Tài khoản',
        'Mật khẩu',
        'Key 2FA',
        'Trạng thái',
        'Lượt Done ngày',
      ]
      const lines = [headers.map(csvCell).join(',')]
      for (const a of shown) {
        const doneCount = doneRecordsOf(a).length
        const status = String(a?.status || '').toLowerCase()
        const effState = getEffectiveState(a)
        const holder = getHolderName(a)
        const cdSec = getCooldownRemainingSec(a)
        const statusLabel = {
          withdrawn: 'Đã rút',
          error: 'Lỗi',
          disabled: 'Tạm khóa',
        }[status]
        const stateText =
          status === 'locked'
            ? `Tạm khóa (báo bởi ${lockInfo(a).by || '—'})`
            : statusLabel ||
              (effState === 'assigned'
              ? `Đang làm: ${holder}`
              : effState === 'cooldown'
                ? `Cooldown (${cdSec}s)`
                : effState === 'off'
                  ? STATES.off || 'Tắt / Lỗi'
                  : STATES.free || 'Sẵn sàng')
        lines.push(
          [
            fullDateLabel(f.date),
            TYPES[a.type] || a.type || '',
            a.identifier || '',
            a.secret_ref || '',
            normalizeTotpSecret(a.totp_secret || ''),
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
      link.download = `kho_tai_khoan_${f.date}.csv`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast(`Đã xuất CSV (${shown.length} tài khoản).`, 'ok')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      button.disabled = false
    }
  }

  function renderDateBar() {
    const today = vnDateStr(0)
    datePicker.value = f.date
    dateBar.replaceChildren(
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h(
          'button',
          {
            type: 'button',
            class: `btn btn-sm ${f.date === today ? 'btn-primary' : 'btn-ghost'}`,
            onclick: () => {
              if (f.date === today) return
              f.date = today
              f.storm = ''
              stormSelect.value = ''
              page = 1
              renderDateBar()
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
          onclick: (event) => exportAccountsCsv(event.currentTarget),
        },
        'Xuất CSV'
      )
    )
  }

  const search = h('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Tìm tài khoản, người đã/đang làm',
    style: 'min-width:200px;',
    oninput: () => {
      f.q = search.value.trim().toLowerCase()
      page = 1
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => {
        if (alive) loadAll()
      }, 450)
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
        if (f.state === 'withdrawn' && f.storm) {
          f.storm = ''
          stormSelect.value = ''
        }
        page = 1
        loadAll()
      },
    },
    h('option', { value: '' }, 'Mọi trạng thái'),
    ...Object.entries(STATES).map(([v, l]) => h('option', { value: v }, l)),
    h('option', { value: 'withdrawn' }, 'Đã rút')
  )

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

  const bulkMoveBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: handleBulkMoveToDirected,
    },
    'Chuyển qua Kho Chỉ Định ➜'
  )

  const bulkEditBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline btn-sm',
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

  const bulkWithdrawBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-warning btn-sm',
      onclick: handleBulkWithdraw,
    },
    `Rút (${selectedIds.size})`
  )

  const bulkDoneBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: handleBulkDone,
    },
    'Done acc sẵn sàng (0)'
  )

  const selectionLabel = h('span', { style: 'font-size:12.5px;font-weight:700;' }, 'Đã chọn: 0 acc')

  const bulkBar = h(
    'div',
    {
      class: 'accounts-bulk-bar',
      style:
        'display:none;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:8px 0;padding:8px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;',
    },
    h(
      'div',
      { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
      selectionLabel,
      bulkDoneBtn,
      bulkMoveBtn,
      bulkEditBtn,
      bulkDeleteBtn,
      bulkWithdrawBtn
    ),
    h('span', { class: 'muted', style: 'font-size:12px;' }, 'Chuyển sang Kho Chỉ Định sẽ giữ nguyên cooldown & tiến độ cũ')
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
        const totalPages = Math.max(1, Math.ceil(dbTotalCount / ACCOUNTS_PER_PAGE))
        if (page >= totalPages) return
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
      stormSelect,
      sortSelect,
      h(
        'button',
        {
          class: 'btn btn-primary btn-plus push',
          title: 'Thêm tài khoản mới',
          'aria-label': 'Thêm tài khoản mới',
          onclick: () => openForm(),
        },
        '+'
      ),
      h(
        'button',
        {
          class: 'btn btn-ghost',
          title: 'Import CSV',
          onclick: () => fileInputHidden.click(),
        },
        'Import CSV'
      )
    ),
    fileInputHidden,
    bulkBar,
    summary,
    box,
    paginationBar
  )

  renderDateBar()

  async function refreshAfterMutation(table = 'accounts') {
    clearRpcReadCache('admin_list_accounts')
    await broadcastBoardChanged(table)
    await loadAll()
  }

  async function onCsvFilePicked() {
    const fl = fileInputHidden.files?.[0]
    fileInputHidden.value = ''
    if (!fl) return
    try {
      const text = await fl.text()
      const { items, errors, warnings } = parseAccountsCsvText(text)
      if (!items.length) {
        return toast(errors[0] || warnings[0] || 'Không có dòng hợp lệ trong file CSV.', 'err')
      }
      const BATCH_SIZE = 50
      let totalCreated = 0
      const allErrors = [...errors]
      const total = items.length

      for (let i = 0; i < total; i += BATCH_SIZE) {
        const part = items.slice(i, i + BATCH_SIZE)
        const res = await importAccounts(part)
        totalCreated += Number(res?.created) || 0
        if (Array.isArray(res?.errors) && res.errors.length) {
          allErrors.push(...res.errors)
        }
        const doneCount = Math.min(i + part.length, total)
        toast(`Đang nhập tài khoản... ${doneCount}/${total}`, 'info')
        if (i + BATCH_SIZE < total) {
          await new Promise((resolve) => setTimeout(resolve, 150))
        }
      }

      await refreshAfterMutation('accounts')
      const notices = []
      if (allErrors.length) notices.push(`bỏ qua ${allErrors.length} dòng lỗi`)
      if (warnings.length) notices.push(`bỏ qua ${warnings.length} key TOTP quá ngắn`)
      toast(`Đã import ${totalCreated} tài khoản${notices.length ? ` | ${notices.join(', ')}` : ''}.`, notices.length ? 'err' : 'ok')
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
      placeholder: 'Ví dụ: user@gmail.com hoặc UID',
    })
    const secret = h('input', {
      class: 'input',
      value: item?.secret_ref ?? '',
      autocomplete: 'off',
      placeholder: 'Mật khẩu / secret_ref',
    })
    const totpSecret = h('input', {
      class: 'input',
      style: 'font-family:monospace;',
      placeholder: 'Tùy chọn: Key 2FA (Base32 hoặc otpauth://…)',
      value: item?.totp_secret ?? '',
      autocomplete: 'off',
    })
    const curStatus = String(item?.status || 'available').toLowerCase()
    const statusSelect = h(
      'select',
      { class: 'input' },
      h('option', {
        value: 'available',
        selected: curStatus === 'available' || curStatus === 'cooldown',
      }, 'Sẵn sàng'),
      h('option', {
        value: 'locked',
        selected: curStatus === 'locked' || curStatus === 'error' || curStatus === 'disabled',
      }, 'Tạm khóa'),
      h('option', { value: 'withdrawn', selected: curStatus === 'withdrawn' }, 'Đã rút')
    )
    const addStatusSelect = h(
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

    const saveBtn = h(
      'button',
      {
        class: 'btn btn-primary',
        onclick: async () => {
          const idenVal = identifier.value.trim()
          const passVal = secret.value.trim()
          const totpUpdate = getTotpUpdate(totpSecret.value)

          if (!idenVal) return toast('Vui lòng nhập tài khoản (identifier).', 'err')
          if (!(Number(hours.value) >= 0)) return toast('Chu kỳ cooldown không hợp lệ.', 'err')

          saveBtn.disabled = true
          try {
            if (item?.id) {
              await adminUpdateAccountWithStatus({
                code: user?.code || null,
                accountId: item.id,
                type: typeSel.value,
                identifier: idenVal,
                secretRef: passVal || null,
                cooldownHours: Number(hours.value),
                status: statusSelect.value,
              })
              if (!totpUpdate.tooShort) {
                await updateAccount(item.id, { totp_secret: totpUpdate.value }, user?.code || null)
              }
              toast(totpUpdate.tooShort ? 'Đã cập nhật tài khoản; key TOTP quá ngắn nên được bỏ qua.' : 'Đã cập nhật tài khoản.', totpUpdate.tooShort ? 'err' : 'ok')
            } else {
              await rpcAuthed('admin_create_account', {
                p_type: typeSel.value,
                p_identifier: idenVal,
                p_secret_ref: passVal || null,
                p_totp_secret: totpUpdate.tooShort ? null : (totpUpdate.value || null),
                p_status: addStatusSelect.value,
                p_cooldown_hours: Number(hours.value),
              })
              toast(totpUpdate.tooShort ? 'Đã thêm tài khoản; key TOTP quá ngắn nên được bỏ qua.' : 'Đã thêm tài khoản.', totpUpdate.tooShort ? 'err' : 'ok')
            }
            d.close()
            await refreshAfterMutation('accounts')
          } catch (err) {
            toast(err.message, 'err')
            saveBtn.disabled = false
          }
        },
      },
      'Lưu'
    )

    const d = openDialog(
      item ? 'Sửa tài khoản' : 'Thêm tài khoản',
      h(
        'div',
        { class: 'form' },
        field('Loại', typeSel),
        field('Identifier (tên đăng nhập / email)', identifier),
        field('Mật khẩu (secret_ref)', secret),
        field('Key 2FA (Secret TOTP)', totpSecret, 'Tùy chọn — có thể để trống nếu chưa có 2FA.'),
        field('Trạng thái', item ? statusSelect : addStatusSelect),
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
      [saveBtn]
    )
  }

  function openBulkEditDialog() {
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 tài khoản để sửa hàng loạt.', 'err')

    const keepType = h('input', { type: 'checkbox', checked: true })
    const typeSel = h(
      'select',
      { class: 'input', disabled: true },
      ...Object.entries(TYPES).map(([value, label]) => h('option', { value }, label))
    )
    keepType.onchange = () => {
      typeSel.disabled = keepType.checked
    }

    const keepStatus = h('input', { type: 'checkbox', checked: true })
    const statusSel = h(
      'select',
      { class: 'input', disabled: true },
      ...Object.entries(ACCOUNT_STATUS).map(([value, label]) => h('option', { value }, label))
    )
    keepStatus.onchange = () => {
      statusSel.disabled = keepStatus.checked
    }

    const keepHours = h('input', { type: 'checkbox', checked: true })
    const hoursInput = h('input', {
      class: 'input',
      type: 'number',
      min: 0,
      value: String(defaultHours),
      disabled: true,
    })
    keepHours.onchange = () => {
      hoursInput.disabled = keepHours.checked
    }

    const keepTotp = h('input', { type: 'checkbox', checked: true })
    const totpInput = h('input', {
      class: 'input',
      style: 'font-family:monospace;',
      placeholder: 'Nhập Key 2FA mới hoặc để trống để xóa key',
      disabled: true,
    })
    keepTotp.onchange = () => {
      totpInput.disabled = keepTotp.checked
    }

    const rowWithKeep = (keepCheckbox, label, control) =>
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:6px;' },
        h(
          'label',
          { style: 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;' },
          keepCheckbox,
          label
        ),
        control
      )

    const targetAccounts = ids.map(
      (id) => selectedAccounts.get(id) || rows.find((row) => String(row.id) === String(id))
    )
    if (targetAccounts.some((account) => !account)) {
      return toast('Không tìm thấy dữ liệu của một hoặc nhiều tài khoản đã chọn.', 'err')
    }

    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        onclick: async () => {
          const editType = !keepType.checked
          const editStatus = !keepStatus.checked
          const editHours = !keepHours.checked
          const editTotp = !keepTotp.checked

          if (!editType && !editStatus && !editHours && !editTotp) {
            return toast('Hãy bỏ chọn "Giữ nguyên" ở ít nhất 1 trường để cập nhật.', 'err')
          }

          const hoursValue = Number(hoursInput.value)
          if (editHours && (!Number.isFinite(hoursValue) || hoursValue < 0)) {
            return toast('Chu kỳ cooldown không hợp lệ.', 'err')
          }

          const totpUpdate = editTotp ? getTotpUpdate(totpInput.value) : null
          const updateTotp = Boolean(editTotp && !totpUpdate.tooShort)
          if (editTotp && totpUpdate.tooShort &&
              !editType && !editStatus && !editHours) {
            return toast('Key TOTP quá ngắn; không có trường hợp lệ nào khác để cập nhật.', 'err')
          }
          bulkEditBusy = true
          confirmBtn.disabled = true
          renderTable()

          try {
            const results = await Promise.allSettled(
              targetAccounts.map((account) => {
                const row = {}
                if (editType) row.type = typeSel.value
                if (editStatus) {
                  row.status = statusSel.value
                  if (String(account.status || '').toLowerCase() === 'locked' && statusSel.value !== 'locked') {
                    row.clear_error = true
                  }
                }
                if (editHours) row.cooldown_hours = hoursValue
                if (updateTotp) row.totp_secret = totpUpdate.value
                return Object.keys(row).length
                  ? updateAccount(account.id, row, user?.code || null)
                  : Promise.resolve(null)
              })
            )
            results.forEach((result, index) => {
              if (result.status !== 'fulfilled') return
              const account = targetAccounts[index]
              selectedAccounts.set(account.id, {
                ...account,
                type: editType ? typeSel.value : account.type,
                status: editStatus ? statusSel.value : (account.status ?? 'available'),
                cooldown_hours: editHours ? hoursValue : (account.cooldown_hours ?? defaultHours),
                totp_secret: updateTotp ? totpUpdate.value : account.totp_secret,
              })
            })
            const failed = results.filter((result) => result.status === 'rejected')
            d.close()
            bulkEditBusy = false
            if (alive) renderTable()
            await refreshAfterMutation('accounts')

            const firstError = failed[0]?.reason?.message
            toast(
              failed.length
                ? `Đã cập nhật ${targetAccounts.length - failed.length}/${targetAccounts.length} tài khoản (${failed.length} lỗi${firstError ? `: ${firstError}` : ''}).`
                : `Đã cập nhật ${targetAccounts.length} tài khoản${editTotp && totpUpdate.tooShort ? '; key TOTP quá ngắn nên được bỏ qua' : ''}.`,
              failed.length || (editTotp && totpUpdate.tooShort) ? 'err' : 'ok'
            )
          } catch (err) {
            toast(err.message, 'err')
          } finally {
            bulkEditBusy = false
            if (alive) renderTable()
          }
        },
      },
      'Áp dụng cho acc đã chọn'
    )

    const cancelBtn = h(
      'button',
      { type: 'button', class: 'btn btn-ghost', onclick: () => d.close() },
      'Hủy'
    )
    const d = openDialog(
      `Sửa hàng loạt (${ids.length} tài khoản)`,
      h(
        'div',
        { class: 'form' },
        field('Loại tài khoản', rowWithKeep(keepType, 'Giữ nguyên loại hiện tại', typeSel)),
        field('Trạng thái', rowWithKeep(keepStatus, 'Giữ nguyên trạng thái hiện tại', statusSel)),
        field('Chu kỳ cooldown (giờ)', rowWithKeep(keepHours, 'Giữ nguyên cooldown hiện tại', hoursInput)),
        field('Key 2FA (Secret TOTP)', rowWithKeep(keepTotp, 'Giữ nguyên Key 2FA hiện tại', totpInput))
      ),
      [cancelBtn, confirmBtn]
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
          h('td', {}, rec.member_name || holder || '—'),
          h('td', {}, formatTimeVN(timeIso)),
          h(
            'td',
            {},
            isErrorRecord(rec)
              ? '✗ Báo khóa (không cooldown)'
              : mult > 1
              ? `⚡ x${mult} (${rec.storm_window || 'Giờ Bão'})`
              : 'Thường (x1)'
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
      `Chi tiết ngày ${shortDateLabel(f.date)} — ${a.identifier} (${recs.length}/${MAX_DAILY_RUNS})`,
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

  async function moveToDirected(a) {
    if (!a?.id || movingIds.has(a.id)) return
    movingIds.add(a.id)
    renderTable()
    try {
      await rpcAuthed('admin_move_accounts_to_directed', {
        p_account_ids: [a.id],
        p_admin_code: user?.code || null,
        p_code: user?.code || null,
      })
      selectedIds.delete(a.id)
      selectedAccounts.delete(a.id)
      rows = rows.filter((item) => item.id !== a.id)
      renderTable()
      toast(`Đã chuyển "${a.identifier}" qua Kho Acc Chỉ Định (giữ nguyên cooldown & tiến độ).`, 'ok')
      await refreshAfterMutation('accounts')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      movingIds.delete(a.id)
      if (alive) renderTable()
    }
  }

  async function handleBulkMoveToDirected() {
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 tài khoản để chuyển.', 'err')
    bulkMoveBtn.disabled = true
    try {
      await rpcAuthed('admin_move_accounts_to_directed', {
        p_account_ids: ids,
        p_admin_code: user?.code || null,
        p_code: user?.code || null,
      })
      const idSet = new Set(ids)
      selectedIds.clear()
      selectedAccounts.clear()
      rows = rows.filter((item) => !idSet.has(item.id))
      renderTable()
      toast(`Đã chuyển ${ids.length} tài khoản qua Kho Acc Chỉ Định.`, 'ok')
      await refreshAfterMutation('accounts')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      bulkMoveBtn.disabled = false
    }
  }

  async function handleBulkWithdraw() {
    const ids = [...selectedIds]
    if (!ids.length) return
    const ok = await confirmDialog(
      `Chuyển ${ids.length} tài khoản đã chọn sang trạng thái Đã rút?`,
      'Rút tài khoản'
    )
    if (!ok) return

    bulkWithdrawBusy = true
    bulkWithdrawBtn.disabled = true
    renderTable()
    try {
      const count = await adminWithdrawAccounts({
        code: user?.code || null,
        accountIds: ids,
      })
      selectedIds.clear()
      selectedAccounts.clear()
      toast(`Đã chuyển ${count} tài khoản sang Đã rút`, 'ok')
      await refreshAfterMutation('accounts')
    } catch (err) {
      toast(`Lỗi rút tài khoản: ${err.message || err}`, 'err')
    } finally {
      bulkWithdrawBusy = false
      if (alive) renderTable()
    }
  }

  async function remove(a) {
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
      rows = rows.filter((item) => item.id !== a.id)
      toast(`Đã xóa hẳn "${a.identifier}".`, 'ok')
      await refreshAfterMutation('accounts')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      deletingIds.delete(a.id)
      if (alive) renderTable()
    }
  }

  async function handleBulkDelete() {
    const ids = [...selectedIds]
    if (!ids.length) return toast('Hãy chọn ít nhất 1 tài khoản để xóa.', 'err')
    const ok = await confirmDialog(
      `Xóa hẳn ${ids.length} tài khoản đã chọn khỏi hệ thống? Hành động này không thể hoàn tác.`,
      'Xóa hẳn'
    )
    if (!ok) return
    bulkDeleteBtn.disabled = true
    let okCount = 0
    let failCount = 0
    try {
      const results = await Promise.allSettled(
        ids.map((id) =>
          rpcAuthed('admin_delete_account', {
            p_id: id,
          })
        )
      )

      results.forEach((r, i) => {
        if (r.status === 'fulfilled') {
          selectedIds.delete(ids[i])
          selectedAccounts.delete(ids[i])
          okCount++
        } else {
          failCount++
        }
      })
      await refreshAfterMutation('accounts')
      toast(
        failCount ? `Đã xóa hẳn ${okCount}/${ids.length} acc (${failCount} lỗi).` : `Đã xóa hẳn ${okCount} acc.`,
        failCount ? 'err' : 'ok'
      )
    } finally {
      bulkDeleteBtn.disabled = false
    }
  }

  function getSelectedReadyAccounts() {
    return [...selectedIds]
      .map((id) => selectedAccounts.get(id) || rows.find((row) => String(row.id) === String(id)))
      .filter((account) => account && getEffectiveState(account) === 'free')
  }

  async function handleBulkDone() {
    const accounts = getSelectedReadyAccounts()
    if (!accounts.length) {
      return toast('Hãy chọn ít nhất 1 tài khoản đang sẵn sàng để Done.', 'err')
    }
    await runDoneBatch(accounts, bulkDoneBtn)
  }

  async function runDoneBatch(accounts, triggerBtn) {
    if (doneBusy || !accounts.length) return
    doneBusy = true
    for (const button of box.querySelectorAll('button')) button.disabled = true
    for (const checkbox of box.querySelectorAll('input[type="checkbox"]')) checkbox.disabled = true
    bulkDoneBtn.disabled = true
    bulkMoveBtn.disabled = true
    bulkEditBtn.disabled = true
    bulkDeleteBtn.disabled = true
    const completedIds = []

    try {
      await executeDoneBatch({
        items: accounts,
        triggerBtn,
        runOneFn: (account) => completePoolAccount(account.id, {
          type: account.type || null,
          totpSecret: normalizeTotpSecret(account.totp_secret || ''),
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
        clearRpcReadCache('admin_list_accounts')
        await loadAll()
        if (alive) renderTable()
        toast(`Đã hoàn thành ${completedIds.length}/${accounts.length} tài khoản.`, 'ok')
      } else if (alive) {
        renderTable()
      }
    }
  }

  function applyClientStormAndSort(source) {
    let list = [...source]
    if (f.state) {
      list = list.filter((a) => matchesStateFilter(a, f.state))
    }
    if (f.storm) {
      list = list.filter((a) => {
        const recs = doneRecordsOf(a)
        const hasStorm = recs.some((r) => (Number(r.storm_multiplier) || 1) > 1)
        if (f.storm === 'any_storm') return hasStorm
        if (f.storm === 'normal_only') return !hasStorm && recs.length > 0
        return true
      })
    }

    if (f.sort === 'storm_desc') return list.sort((a, b) => maxStormMultiplier(b) - maxStormMultiplier(a))
    if (f.sort === 'done_desc') return list.sort((a, b) => doneRecordsOf(b).length - doneRecordsOf(a).length)
    if (f.sort === 'cooldown_asc') {
      return list.sort(
        (a, b) => (getCooldownRemainingSec(a) || Number.MAX_SAFE_INTEGER) - (getCooldownRemainingSec(b) || Number.MAX_SAFE_INTEGER)
      )
    }
    return list
  }

  function totpKeyCell(a) {
    const secret = normalizeTotpSecret(a.totp_secret || '')
    if (!secret) {
      return h('span', { class: 'muted', style: 'font-size:12px;' }, 'Chưa có')
    }
    let shown = false
    const valSpan = h(
      'code',
      {
        style: 'font-size:11px;background:#f1f5f9;padding:2px 6px;border-radius:4px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle;',
      },
      '••••••'
    )
    const toggleBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-xs',
        style: 'font-size:11px;padding:1px 5px;',
        onclick: () => {
          shown = !shown
          valSpan.textContent = shown ? secret : '••••••'
          toggleBtn.textContent = shown ? 'Ẩn' : 'Hiện'
        },
      },
      'Hiện'
    )
    const cpBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-xs',
        style: 'font-size:11px;padding:1px 5px;',
        onclick: async () => {
          const ok = await copyText(secret)
          toast(ok ? 'Đã copy Key 2FA' : 'Không copy được', ok ? 'ok' : 'err')
        },
      },
      'Copy'
    )
    return h('div', { style: 'display:inline-flex;align-items:center;gap:4px;' }, valSpan, toggleBtn, cpBtn)
  }

  function stateCell(a) {
    const status = String(a?.status || '').toLowerCase()

    if (status === 'locked') {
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

    if (['withdrawn', 'error', 'disabled'].includes(status)) {
      const info = getAccountStatusInfo(a)
      return h('span', { class: info.cls }, info.label)
    }

    const effState = getEffectiveState(a)

    if (effState === 'off') {
      return tag(STATES.off || 'Tắt / Lỗi', 'off')
    }

    if (effState === 'assigned') {
      const holder = getHolderName(a)
      return tag(
        holder ? `Đang làm: ${holder}` : (STATES.assigned || 'Đang làm'),
        'assigned'
      )
    }

    if (effState === 'cooldown' && a.available_at) {
      const clockText = countdownClock(a.available_at)
      if (clockText) {
        return h('span', { class: 'badge badge-cooldown', 'data-until': a.available_at }, clockText)
      }
    }

    const info = getAccountStatusInfo(a)
    return h('span', { class: info.cls }, info.label)
  }

  function stormSummaryCell(a) {
    const stormRec = doneRecordsOf(a).find((r) => (Number(r.storm_multiplier) || 1) > 1)
    if (stormRec) {
      return h(
        'span',
        {
          class: 'account-progress-slot is-done',
          style:
            'display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;',
        },
        `⚡ x${stormRec.storm_multiplier} (${stormRec.storm_window || 'Giờ Bão'})`
      )
    }
    return h('span', { class: 'muted', style: 'font-size:12px;' }, 'Thường (x1)')
  }

  function progressCell(a) {
    const runs = runsOf(a)

    const badges = Array.from(
      { length: MAX_DAILY_RUNS },
      (_, idx) => {
        const r = runs[idx]
        const bad = r && isErrorRecord(r)

        const color = !r
          ? 'background:#f1f5f9;color:#94a3b8;'
          : bad
          ? 'background:#fee2e2;color:#b91c1c;font-weight:700;'
          : 'background:#dcfce7;color:#166534;font-weight:600;'

        return h(
          'span',
          {
            style:
              `display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;${color}`,
          },
          !r
            ? `L${idx + 1}`
            : bad
            ? `L${idx + 1} ✗`
            : `L${idx + 1} ✓`
        )
      }
    )

    return h(
      'div',
      {
        style:
          'display:flex;align-items:center;gap:4px;flex-wrap:wrap;cursor:pointer;',
        onclick: () => openHistory(a),
      },
      ...badges,
      h(
        'span',
        {
          class: 'muted',
          style: 'font-size:12px;margin-left:4px;',
        },
        `(${runs.length}/${MAX_DAILY_RUNS})`
      )
    )
  }

  function renderTable() {
    bulkBar.style.display = selectedIds.size > 0 ? 'flex' : 'none'
    selectionLabel.textContent = `Đã chọn: ${selectedIds.size} acc`
    const selectedDoneCount = getSelectedReadyAccounts().length
    bulkDoneBtn.textContent = `Done acc sẵn sàng (${selectedDoneCount})`
    bulkDoneBtn.disabled = doneBusy || selectedDoneCount === 0
    const bulkActionsDisabled = bulkEditBusy || bulkWithdrawBusy || doneBusy || selectedIds.size === 0
    bulkMoveBtn.disabled = bulkActionsDisabled
    bulkEditBtn.disabled = bulkActionsDisabled
    bulkDeleteBtn.disabled = bulkActionsDisabled
    bulkWithdrawBtn.disabled = bulkActionsDisabled
    bulkWithdrawBtn.textContent = `Rút (${selectedIds.size})`

    const pageSlice = applyClientStormAndSort(rows)
    const totalPages = Math.max(1, Math.ceil(dbTotalCount / ACCOUNTS_PER_PAGE))
    if (page > totalPages) page = totalPages
    const startIdx = dbTotalCount === 0 ? 0 : (page - 1) * ACCOUNTS_PER_PAGE + 1
    const endIdx = Math.min(dbTotalCount, startIdx - 1 + pageSlice.length)

    const totalDonePage = pageSlice.reduce((s, a) => s + doneRecordsOf(a).length, 0)
    const totalStormPage = pageSlice.reduce(
      (s, a) => s + doneRecordsOf(a).filter((r) => (Number(r.storm_multiplier) || 1) > 1).length,
      0
    )

    summaryLeft.textContent = `Hiển thị ${startIdx}–${endIdx} / ${dbTotalCount} tài khoản (Trang ${page}/${totalPages}).`
    summaryRight.textContent = `Trang này (${shortDateLabel(f.date)}): ${totalDonePage} lượt Done (${totalStormPage} lượt giờ Bão ⚡)`
    pageInfoSpan.textContent = `Trang ${page} / ${totalPages}`
    prevPageBtn.disabled = page <= 1
    nextPageBtn.disabled = page >= totalPages

    const allChecked = pageSlice.length > 0 && pageSlice.every((a) => selectedIds.has(a.id))
    const someChecked = pageSlice.some((a) => selectedIds.has(a.id))
    const selectAllCb = h('input', {
      type: 'checkbox',
      'aria-label': 'Chọn tất cả tài khoản trang này',
      checked: allChecked,
      disabled: bulkEditBusy || bulkWithdrawBusy || doneBusy,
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
            ...['Loại', 'Tài khoản', 'Key 2FA', 'Trạng thái', 'Khung Bão Vote', `Tiến độ ngày ${shortDateLabel(f.date)}`, ''].map(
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
              disabled: bulkEditBusy || bulkWithdrawBusy || doneBusy,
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
            const isMoving = movingIds.has(a.id)
            const isDeleting = deletingIds.has(a.id)

            return h(
              'tr',
              {},
              h('td', {}, rowCb),
              h('td', {}, typeBadge(a.type)),
              h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
              h('td', {}, totpKeyCell(a)),
              h('td', {}, stateCell(a)),
              h('td', {}, stormSummaryCell(a)),
              h('td', {}, progressCell(a)),
              h(
                'td',
                { class: 'row-actions' },
                h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openHistory(a) }, 'Chi tiết'),
                h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openForm(a) }, 'Sửa'),
                ...(getEffectiveState(a) === 'free'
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
                    disabled: isDeleting || doneBusy,
                    onclick: () => remove(a),
                  },
                  isDeleting ? '…' : 'Xóa'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-ghost btn-sm',
                    disabled: isMoving || doneBusy,
                    title: 'Chuyển qua Kho Acc Chỉ Định',
                    'aria-label': `Chuyển ${a.identifier} qua Kho Acc Chỉ Định`,
                    onclick: () => moveToDirected(a),
                  },
                  isMoving ? '…' : '➜'
                )
              )
            )
          })
        )
      )
    )
  }

  async function loadAll() {
    if (isLoading) {
      pendingReload = true
      return
    }
    isLoading = true
    const seq = ++requestSeq
    try {
      while (alive) {
        const offset = (page - 1) * ACCOUNTS_PER_PAGE
        const res = await rpcAuthed('admin_list_accounts', {
          p_code: user?.code || null,
          p_date: f.date,
          p_limit: ACCOUNTS_PER_PAGE,
          p_offset: offset,
          p_q: f.q || null,
          p_type: f.type || null,
          p_state: f.state || null,
          p_isassigned: false,
        })
        if (!alive || seq !== requestSeq) return
        const list = Array.isArray(res) ? res : (res?.items || res?.rows || [])
        const rawTotal = Array.isArray(res)
          ? list[0]?.total_count
          : (res?.total_count ?? res?.total)
        const parsedTotal = Number(rawTotal)
        dbTotalCount =
          rawTotal != null && Number.isFinite(parsedTotal) && parsedTotal >= 0
            ? parsedTotal
            : list.length
        const maxPage = Math.max(1, Math.ceil(dbTotalCount / ACCOUNTS_PER_PAGE))
        if (page > maxPage) {
          page = maxPage
          continue
        }
        rows = list
        renderTable()
        break
      }
    } catch (err) {
      if (alive && seq === requestSeq) toast(err.message, 'err')
    } finally {
      isLoading = false
      if (alive && pendingReload) {
        pendingReload = false
        loadAll()
      }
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
    }, 4000)
  }, ['accounts', 'assignments'])

  loadAll()

  return () => {
    alive = false
    clearInterval(tick)
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
  }
}