import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { copyText } from '../../utils/clipboard.js'
import { listAccounts, importAccounts, updateAccount, deleteAccount, getSettings } from '../../services/admin.js'
import { onBoardChanged, broadcastBoardChanged } from '../../services/realtime.js'
import { DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'

const MAX_DAILY_RUNS = 6
const ACCOUNTS_PER_PAGE = 100
const SETTINGS_CACHE_TTL_MS = 60_000
const FALLBACK_SYNC_MS = 60_000

let cachedSettings = null
let cachedSettingsAt = 0
let settingsInFlight = null

async function getCachedSettings(force = false) {
  const now = Date.now()
  if (!force && cachedSettings && now - cachedSettingsAt < SETTINGS_CACHE_TTL_MS) {
    return cachedSettings
  }
  if (settingsInFlight) return settingsInFlight

  settingsInFlight = (async () => {
    try {
      const s = await getSettings(force)
      cachedSettings = s
      cachedSettingsAt = Date.now()
      return s
    } finally {
      settingsInFlight = null
    }
  })()

  return settingsInFlight
}

function normalizeTotpSecret(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

function normalizeIden(val) {
  return String(val || '').trim().toLowerCase()
}

function vnDateStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d)
}

function shortDateLabel(dateStr) {
  const [, m, d] = dateStr.split('-')
  return `${d}/${m}`
}

function fullDateLabel(dateStr) {
  const [y, m, d] = dateStr.split('-')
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

function reporterNameOf(a, rec) {
  return (
    rec?.member_name ||
    rec?.reporter_name ||
    rec?.user_name ||
    a?.error_reporter_name ||
    a?.reported_by_name ||
    a?.assigned_to ||
    ''
  )
}

function maxStormMultiplier(a) {
  const recs = doneRecordsOf(a)
  const fromRecs = recs.reduce((mx, r) => Math.max(mx, Number(r.storm_multiplier) || 1), 1)
  return Math.max(fromRecs, Number(a.last_storm_multiplier) || 1)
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

function parseAccountCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '')
  const rawLines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (!rawLines.length) {
    return { items: [], errors: ['File CSV trống.'] }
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
    'tai_khoan',
    'tài khoản',
    'type',
    'loai',
    'loại',
    'secret_ref',
    'password',
    'mat_khau',
    'mật khẩu',
    'totp_secret',
    '2fa',
    'secret',
    'cooldown_hours',
    'cooldown',
    'status',
    'trang_thai',
    'trạng thái',
  ])

  const hasHeader = firstCells.some((c) => knownHeaders.has(c))
  const headerMap = {}

  if (hasHeader) {
    firstCells.forEach((col, idx) => {
      if (['identifier', 'email', 'account', 'tai_khoan', 'tài khoản'].includes(col)) headerMap.identifier = idx
      else if (['type', 'loai', 'loại'].includes(col)) headerMap.type = idx
      else if (['secret_ref', 'password', 'mat_khau', 'mật khẩu'].includes(col)) headerMap.secret_ref = idx
      else if (['totp_secret', '2fa', 'secret'].includes(col)) headerMap.totp_secret = idx
      else if (['cooldown_hours', 'cooldown'].includes(col)) headerMap.cooldown_hours = idx
      else if (['status', 'trang_thai', 'trạng thái'].includes(col)) headerMap.status = idx
    })
  } else {
    headerMap.type = 0
    headerMap.identifier = 1
    headerMap.secret_ref = 2
    headerMap.totp_secret = 3
    headerMap.cooldown_hours = 4
    headerMap.status = 5
  }

  const startIdx = hasHeader ? 1 : 0
  const items = []
  const errors = []

  for (let i = startIdx; i < rawLines.length; i++) {
    const lineNo = i + 1
    const cells = splitCsvLine(rawLines[i], delimiter)
    const getCol = (key) => (headerMap[key] != null ? (cells[headerMap[key]] ?? '').trim() : '')

    const rawIden = getCol('identifier')
    if (!rawIden) {
      errors.push(`Dòng ${lineNo}: thiếu identifier / email.`)
      continue
    }

    const rawType = getCol('type').toLowerCase()
    const typeVal = rawType || 'gmail'

    const rawSecret = getCol('secret_ref')
    const rawTotp = getCol('totp_secret')
    const cleanTotp = rawTotp ? normalizeTotpSecret(rawTotp) : ''

    const rawCd = getCol('cooldown_hours')
    let cdNum = null
    if (rawCd !== '') {
      cdNum = Number(rawCd)
      if (!Number.isFinite(cdNum) || cdNum < 0) {
        errors.push(`Dòng ${lineNo} (${rawIden}): cooldown_hours "${rawCd}" không hợp lệ.`)
        continue
      }
    }

    const rawStatus = getCol('status').toLowerCase()
    let mappedStatus = undefined
    if (rawStatus !== '') {
      if (['available', 'san sang', 'sẵn sàng', 'ready', 'ok', 'active', 'free'].includes(rawStatus)) {
        mappedStatus = 'available'
      } else if (['cooldown', 'cho', 'chờ', 'pending'].includes(rawStatus)) {
        mappedStatus = 'cooldown'
      } else if (
        [
          'locked',
          'error',
          'loi',
          'lỗi',
          'tam khoa',
          'tạm khóa',
          'die',
          'dead',
          'checkpoint',
          'cp',
          'disabled',
        ].includes(rawStatus)
      ) {
        mappedStatus = 'locked'
      } else {
        errors.push(`Dòng ${lineNo} (${rawIden}): trạng thái "${getCol('status')}" không hợp lệ.`)
        continue
      }
    }

    items.push({
      lineNo,
      type: typeVal,
      identifier: rawIden,
      secret_ref: rawSecret,
      totp_secret: cleanTotp || null,
      cooldown_hours: cdNum,
      status: mappedStatus,
    })
  }

  return { items, errors }
}

export function renderAccountsTab(el, opts = {}) {
  let rows = []
  let totalCount = 0
  let page = 1
  let defaultHours = DEFAULT_COOLDOWN_HOURS
  let alive = true
  let listInFlight = null
  let queuedForceSettings = false
  let rtTimer = null
  let searchTimer = null
  const default2faCollapsed = opts.collapse2fa ?? opts.totpCollapsed ?? true

  const selectedIds = new Set()
  const movingIds = new Set()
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
      page = 1
      renderDateBar()
      load()
    },
  })

  async function fetchAllAccountsForDate() {
    const pageSize = 500
    let offset = 0
    const all = []
    while (true) {
      const res = await listAccounts(f.date, { limit: pageSize, offset })
      const chunk = Array.isArray(res) ? res : (res?.items || res?.rows || [])
      all.push(...chunk)
      const srvTotal = Array.isArray(res) ? null : Number(res?.total_count ?? res?.total ?? chunk[0]?.total_count)
      if (chunk.length < pageSize) break
      if (Number.isFinite(srvTotal) && all.length >= srvTotal) break
      offset += pageSize
    }
    return all
  }

  async function exportDailyRecordsCsv() {
    toast('Đang tải toàn bộ dữ liệu ngày ' + fullDateLabel(f.date) + ' để xuất CSV…', 'ok')
    let sourceRows = rows
    try {
      sourceRows = await fetchAllAccountsForDate()
    } catch {
      sourceRows = rows
    }

    const targetList = applyFilterAndSort(sourceRows)
    if (!targetList.length) {
      toast('Không có dữ liệu tài khoản để xuất CSV.', 'err')
      return
    }

    const headers = [
      'Ngày thống kê',
      'Loại tài khoản',
      'Tài khoản (Identifier)',
      'Key 2FA (Secret)',
      'Trạng thái hiện tại',
      'Lý do báo lỗi',
      'Người đang giữ acc',
      'Tổng lượt Done trong ngày',
      'Lần thứ',
      'Member thực hiện',
      'Giờ bấm Done',
      'Hệ số Bão',
      'Số bonus khung bão',
      'Khung giờ Bão / Ghi chú lỗi',
    ]

    const stateLabelMap = {
      free: STATES.free || 'Sẵn sàng',
      assigned: STATES.assigned || 'Đang làm',
      cooldown: STATES.cooldown || 'Cooldown',
      off: STATES.off || 'Tạm khóa',
    }

    const csvLines = [headers.map(csvCell).join(',')]

    for (const a of targetList) {
      const events = getDisplayEvents(a)
      const doneCount = doneRecordsOf(a).length
      const typeName = TYPES[a.type] || a.type || ''
      const secret2fa = normalizeTotpSecret(a.totp_secret || '')
      const curState =
        a.state === 'off'
          ? (ACCOUNT_STATUS[a.status] || stateLabelMap.off)
          : (stateLabelMap[a.state] || a.state || '')
      const holder = a.state === 'assigned' ? (a.assigned_to || '') : ''
      const errNote = a.error_reason || ''

      if (!events.length) {
        csvLines.push(
          [
            fullDateLabel(f.date),
            typeName,
            a.identifier || '',
            secret2fa,
            curState,
            errNote,
            holder,
            0,
            0,
            '',
            '',
            '',
            0,
            '',
          ]
            .map(csvCell)
            .join(',')
        )
      } else {
        events.forEach((rec, idx) => {
          const isErr = isErrorRecord(rec)
          const mult = isErr ? 0 : (Number(rec.storm_multiplier) || 1)
          const bonus = !isErr && mult > 1 ? mult - 1 : 0
          const timeIso = rec.event_at || rec.completed_at || rec.checked_at
          const actorName = isErr ? reporterNameOf(a, rec) : (rec.member_name || '')
          csvLines.push(
            [
              fullDateLabel(f.date),
              typeName,
              a.identifier || '',
              secret2fa,
              curState,
              errNote,
              holder,
              doneCount,
              idx + 1,
              actorName,
              formatTimeVN(timeIso),
              isErr ? '—' : `x${mult}`,
              bonus,
              isErr
                ? `Lỗi mail: ${rec.error_note || a.error_reason || 'Lỗi mail'}`
                : (mult > 1 ? (rec.storm_window || 'Giờ Bão') : 'Giờ thường'),
            ]
              .map(csvCell)
              .join(',')
          )
        })
      }
    }

    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `thong_ke_vote_tai_khoan_${f.date}.csv`
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast(`Đã xuất báo cáo CSV ngày ${fullDateLabel(f.date)} (${targetList.length} tài khoản).`)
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
              page = 1
              renderDateBar()
              load()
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
          title: 'Xuất file CSV thống kê chi tiết toàn bộ lượt vote của ngày đang chọn',
          onclick: exportDailyRecordsCsv,
        },
        'Xuất CSV'
      )
    )
  }

  const search = h('input', {
    type: 'search',
    class: 'input',
    placeholder: 'Tìm identifier, key 2FA, người vote hoặc lỗi…',
    style: 'min-width:200px;',
    oninput: () => {
      f.q = search.value.trim().toLowerCase()
      page = 1
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => {
        if (alive) load()
      }, 350)
    },
  })
  const type = h('select', {
    class: 'input',
    'aria-label': 'Lọc loại',
    onchange: () => { f.type = type.value; page = 1; load() },
  }, h('option', { value: '' }, 'Mọi loại'), ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v }, l)))

  const state = h('select', {
    class: 'input',
    'aria-label': 'Lọc trạng thái',
    onchange: () => { f.state = state.value; page = 1; load() },
  }, h('option', { value: '' }, 'Mọi trạng thái'), ...Object.entries(STATES).map(([v, l]) => h('option', { value: v }, l)))

  const stormSelect = h('select', {
    class: 'input',
    'aria-label': 'Lọc khung Bão Vote',
    onchange: () => { f.storm = stormSelect.value; renderTable() },
  }, h('option', { value: '' }, 'Mọi khung giờ'))

  const sortSelect = h('select', {
    class: 'input',
    'aria-label': 'Sắp xếp',
    onchange: () => { f.sort = sortSelect.value; renderTable() },
  },
    h('option', { value: 'default' }, 'Sắp xếp: Mặc định'),
    h('option', { value: 'storm_desc' }, 'Hệ số Bão: Cao → Thấp'),
    h('option', { value: 'done_desc' }, 'Số lượt Done: Nhiều → Ít'),
    h('option', { value: 'cooldown_asc' }, 'Cooldown: Sắp hồi xong trước'))

  const equalActionBtnStyle =
    'min-width:112px;height:34px;padding:0 12px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;white-space:nowrap;font-size:13px;font-weight:600;'

  const clearSelectionBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost btn-sm',
    style: equalActionBtnStyle,
    onclick: () => {
      selectedIds.clear()
      renderTable()
    },
  }, 'Bỏ chọn')

  const bulkEditBtn = h('button', {
    type: 'button',
    class: 'btn btn-primary btn-sm',
    style: equalActionBtnStyle,
    onclick: () => openBulkEditModal(),
  }, 'Chỉnh sửa')

  const bulkDeleteBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost btn-sm btn-text-danger',
    style: `${equalActionBtnStyle}border:1px solid #fecaca;background:#fef2f2;color:#dc2626;`,
    onclick: () => bulkRemoveSelected(),
  }, 'Xóa')

  const selectionBar = h('div', {
    style: 'display:none;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;',
  }, clearSelectionBtn, bulkEditBtn, bulkDeleteBtn)

  function syncBulkButtons() {
    const count = selectedIds.size
    if (count > 0) {
      selectionBar.style.display = 'flex'
      clearSelectionBtn.textContent = `Bỏ chọn (${count})`
      bulkEditBtn.textContent = `Chỉnh sửa (${count})`
      bulkDeleteBtn.textContent = `Xóa (${count})`
    } else {
      selectionBar.style.display = 'none'
    }
  }

  async function bulkRemoveSelected() {
    const ids = Array.from(selectedIds)
    if (!ids.length) {
      toast('Vui lòng chọn ít nhất 1 tài khoản.', 'err')
      return
    }

    const workingCount = ids.filter((id) => rows.find((r) => r.id === id)?.state === 'assigned').length
    const warn = workingCount > 0 ? ` Có ${workingCount} tài khoản đang có member làm, họ sẽ nhận tài khoản khác.` : ''

    if (!(await confirmDialog(`Xóa ${ids.length} tài khoản đã chọn?${warn}`, 'Xóa'))) return

    bulkDeleteBtn.disabled = true
    let okCount = 0
    let failCount = 0

    try {
      for (const id of ids) {
        try {
          await deleteAccount(id)
          selectedIds.delete(id)
          okCount++
        } catch {
          failCount++
        }
      }

      await broadcastBoardChanged('accounts')
      await load()

      if (failCount > 0) {
        toast(`Đã xóa ${okCount}/${ids.length} tài khoản (${failCount} lỗi).`, 'err')
      } else {
        toast(`Đã xóa ${okCount} tài khoản.`, 'ok')
      }
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      bulkDeleteBtn.disabled = false
    }
  }

  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: onFile })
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

  const prevPageBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost btn-sm',
    onclick: () => {
      if (page <= 1) return
      page -= 1
      load()
    },
  }, '« Trang trước')

  const pageInfoSpan = h('span', { style: 'font-size:13px;font-weight:600;' }, 'Trang 1 / 1')

  const nextPageBtn = h('button', {
    type: 'button',
    class: 'btn btn-ghost btn-sm',
    onclick: () => {
      const totalPages = Math.max(1, Math.ceil(totalCount / ACCOUNTS_PER_PAGE))
      if (page >= totalPages) return
      page += 1
      load()
    },
  }, 'Trang sau »')

  const paginationBar = h(
    'div',
    {
      style:
        'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:10px;',
    },
    h('span', { class: 'muted', style: 'font-size:12.5px;' }, `Mỗi trang tối đa ${ACCOUNTS_PER_PAGE} tài khoản`),
    h('div', { style: 'display:flex;align-items:center;gap:8px;' }, prevPageBtn, pageInfoSpan, nextPageBtn)
  )

  el.append(
    dateBar,
    h('div', { class: 'toolbar', style: 'flex-wrap:wrap;gap:8px;' },
      search, type, state, stormSelect, sortSelect,
      h('button', { class: 'btn btn-primary btn-plus push', title: 'Thêm tài khoản', 'aria-label': 'Thêm tài khoản', onclick: () => openForm() }, '+'),
      h('button', {
        class: 'btn btn-ghost',
        title: 'Cột CSV: identifier, type, secret_ref, totp_secret, cooldown_hours, status (locked/error -> tạm khóa)',
        onclick: () => file.click(),
      }, 'Import CSV')),
    file, selectionBar, summary, box, paginationBar)

  renderDateBar()

  function openBulkEditModal() {
    const ids = Array.from(selectedIds)
    if (!ids.length) {
      toast('Vui lòng chọn ít nhất 1 tài khoản.', 'err')
      return
    }

    const rowStyle =
      'display:inline-flex;align-items:center;gap:8px;width:fit-content;margin:0;cursor:pointer;line-height:1.35;'
    const boxInputStyle = 'width:auto;height:auto;margin:0;flex:0 0 auto;cursor:pointer;'

    const makeOption = (inputEl, labelText, extraStyle = '') =>
      h(
        'label',
        { style: `${rowStyle}${extraStyle}` },
        inputEl,
        h('span', { style: 'white-space:nowrap;' }, labelText)
      )

    const enableStatusCb = h('input', { type: 'checkbox', checked: true, style: boxInputStyle })
    const statusAvailable = h('input', { type: 'radio', name: 'bulk_status', value: 'available', style: boxInputStyle })
    const statusCooldown = h('input', { type: 'radio', name: 'bulk_status', value: 'cooldown', style: boxInputStyle })
    const statusLocked = h('input', {
      type: 'radio',
      name: 'bulk_status',
      value: 'locked',
      checked: true,
      style: boxInputStyle,
    })

    const enableCooldownCb = h('input', { type: 'checkbox', checked: false, style: boxInputStyle })
    const cooldownInput = h('input', {
      class: 'input',
      type: 'number',
      min: '0',
      value: String(defaultHours),
      style: 'width:90px;flex:0 0 auto;',
    })

    const clearErrorCb = h('input', { type: 'checkbox', checked: true, style: boxInputStyle })

    const saveBulkBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary',
      onclick: async () => {
        const chosenStatus = statusAvailable.checked
          ? 'available'
          : statusCooldown.checked
            ? 'cooldown'
            : 'locked'

        const cdVal = Number(cooldownInput.value)
        if (enableCooldownCb.checked && (!Number.isFinite(cdVal) || cdVal < 0)) {
          return toast('Cooldown (giờ) phải >= 0.', 'err')
        }

        if (!enableStatusCb.checked && !enableCooldownCb.checked && !clearErrorCb.checked) {
          return toast('Hãy chọn ít nhất một mục để cập nhật.', 'err')
        }

        saveBulkBtn.disabled = true
        let okCount = 0
        let failCount = 0

        try {
          for (const id of ids) {
            const cur = rows.find((r) => r.id === id)
            if (!cur) continue

            const payload = {
              type: cur.type,
              identifier: cur.identifier,
              secret_ref: cur.secret_ref ?? '',
              totp_secret: cur.totp_secret ?? null,
              status: enableStatusCb.checked ? chosenStatus : (cur.status ?? 'available'),
              cooldown_hours: String(enableCooldownCb.checked ? cdVal : (cur.cooldown_hours ?? defaultHours)),
            }

            if (enableStatusCb.checked && chosenStatus === 'available') {
              payload.reset_cooldown = true
            }
            if (clearErrorCb.checked) {
              payload.clear_error = true
              payload.error_reason = null
            }

            try {
              await updateAccount(id, payload)
              okCount++
            } catch {
              failCount++
            }
          }

          d.close()
          selectedIds.clear()
          await broadcastBoardChanged('accounts')
          await load()
          if (failCount > 0) {
            toast(`Đã cập nhật ${okCount}/${ids.length} tài khoản (${failCount} lỗi).`, 'err')
          } else {
            toast(`Đã cập nhật ${okCount} tài khoản.`, 'ok')
          }
        } catch (err) {
          toast(err.message, 'err')
          saveBulkBtn.disabled = false
        }
      },
    }, 'Lưu thay đổi')

    const d = openDialog(
      `Chỉnh sửa (${ids.length} tài khoản được chọn)`,
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:12px;' },
        h(
          'div',
          { style: 'font-size:12px;color:#64748b;' },
          'Chỉ áp dụng cho các mục được chọn:'
        ),
        h(
          'div',
          {
            style:
              'display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;',
          },
          makeOption(enableStatusCb, 'Đổi trạng thái', 'font-weight:600;'),
          h(
            'div',
            {
              style: 'display:flex;flex-direction:column;gap:6px;padding-left:24px;font-size:13px;',
            },
            makeOption(statusAvailable, 'Sẵn sàng (available)'),
            makeOption(statusCooldown, 'Cooldown (cooldown)'),
            makeOption(statusLocked, 'Tạm khóa (locked / error)')
          )
        ),
        h(
          'div',
          {
            style:
              'display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;background:#fff;',
          },
          makeOption(enableCooldownCb, 'Cập nhật Cooldown (giờ):', 'font-weight:600;'),
          cooldownInput,
          h('span', { style: 'font-size:12px;color:#64748b;' }, 'giờ')
        ),
        h(
          'div',
          { style: 'padding:2px 4px;' },
          makeOption(clearErrorCb, 'Xóa thông báo lỗi cũ nếu có', 'font-size:13px;')
        )
      ),
      [saveBulkBtn]
    )
  }

  function confirmSecretOverwrite(conflicts) {
    return new Promise((resolve) => {
      const checkedMap = new Map()
      const listNodes = conflicts.map((c) => {
        const cb = h('input', { type: 'checkbox', checked: true })
        checkedMap.set(c.item.identifier, cb)
        return h(
          'label',
          {
            style:
              'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;border:1px solid #e2e8f0;border-radius:6px;background:#fff;font-size:13px;cursor:pointer;',
          },
          h(
            'span',
            { style: 'display:inline-flex;align-items:center;gap:8px;' },
            cb,
            h('strong', {}, c.item.identifier)
          ),
          h(
            'span',
            { style: 'font-size:12px;color:#475569;' },
            `Cũ: ${c.existing.secret_ref || '(trống)'} → Mới: ${c.item.secret_ref}`
          )
        )
      })

      let settled = false
      const cancelBtn = h('button', {
        type: 'button',
        class: 'btn btn-ghost',
        onclick: () => {
          if (settled) return
          settled = true
          d.close()
          resolve({ action: 'cancel', approvedSecretSet: new Set(), skippedConflictSet: new Set() })
        },
      }, 'Hủy import')

      const skipConflictsBtn = h('button', {
        type: 'button',
        class: 'btn btn-ghost',
        onclick: () => {
          if (settled) return
          settled = true
          const skipped = new Set(conflicts.map((c) => normalizeIden(c.item.identifier)))
          d.close()
          resolve({ action: 'skip_conflicts', approvedSecretSet: new Set(), skippedConflictSet: skipped })
        },
      }, 'Bỏ qua acc đổi password')

      const confirmBtn = h('button', {
        type: 'button',
        class: 'btn btn-primary',
        onclick: () => {
          if (settled) return
          settled = true
          const approved = new Set()
          for (const [iden, cb] of checkedMap.entries()) {
            if (cb.checked) approved.add(normalizeIden(iden))
          }
          d.close()
          resolve({ action: 'confirm', approvedSecretSet: approved, skippedConflictSet: new Set() })
        },
      }, 'Xác nhận')

      const d = openDialog(
        'Xác nhận cập nhật password mới',
        h(
          'div',
          { style: 'display:flex;flex-direction:column;gap:10px;' },
          h(
            'p',
            { style: 'margin:0;font-size:13px;' },
            `Phát hiện ${conflicts.length} tài khoản đã tồn tại có đổi password mới trong file CSV. Bạn có thể chọn xác nhận ghi đè, hoặc bỏ qua các tài khoản này để cập nhật các phần hợp lệ khác:`
          ),
          h(
            'div',
            {
              style:
                'max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:8px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;',
            },
            ...listNodes
          )
        ),
        [cancelBtn, skipConflictsBtn, confirmBtn]
      )
    })
  }

  async function onFile() {
    const fl = file.files[0]
    file.value = ''
    if (!fl) return

    try {
      const text = await fl.text()
      const { items, errors } = parseAccountCsvText(text)
      if (!items.length) {
        toast(errors[0] || 'Không có dòng hợp lệ trong file CSV.', 'err')
        return
      }

      const allExisting = await fetchAllAccountsForDate().catch(() => rows)
      const existingMap = new Map()
      for (const r of allExisting) {
        const k = normalizeIden(r.identifier)
        if (k) existingMap.set(k, r)
      }

      const conflicts = []
      for (const it of items) {
        const ex = existingMap.get(normalizeIden(it.identifier))
        if (ex && it.secret_ref && it.secret_ref !== (ex.secret_ref || '')) {
          conflicts.push({ item: it, existing: ex })
        }
      }

      let approvedSecretSet = new Set()
      let skippedConflictSet = new Set()

      if (conflicts.length > 0) {
        const decision = await confirmSecretOverwrite(conflicts)
        if (!decision || decision.action === 'cancel') {
          toast('Đã hủy import.', 'err')
          return
        }
        approvedSecretSet = decision.approvedSecretSet
        skippedConflictSet = decision.skippedConflictSet
      }

      const newRowsToInsert = []
      let updatedCount = 0
      let skippedCount = 0

      for (const it of items) {
        const idenKey = normalizeIden(it.identifier)
        if (skippedConflictSet.has(idenKey)) {
          skippedCount++
          continue
        }

        const ex = existingMap.get(idenKey)
        const allowSecretOverwrite = approvedSecretSet.has(idenKey)

        if (ex) {
          const nextSecret = allowSecretOverwrite ? it.secret_ref : (ex.secret_ref ?? '')
          const nextTotp = it.totp_secret || ex.totp_secret || null
          const nextStatus = it.status !== undefined ? it.status : (ex.status ?? 'available')
          const nextCd = it.cooldown_hours !== null ? it.cooldown_hours : (ex.cooldown_hours ?? defaultHours)

          const payload = {
            type: it.type || ex.type || 'gmail',
            identifier: ex.identifier,
            secret_ref: nextSecret,
            totp_secret: nextTotp,
            status: nextStatus,
            cooldown_hours: String(nextCd),
          }

          if (it.status === 'available') {
            payload.reset_cooldown = true
          }

          await updateAccount(ex.id, payload)
          updatedCount++
        } else {
          newRowsToInsert.push({
            type: it.type || 'gmail',
            identifier: it.identifier,
            secret_ref: it.secret_ref || '',
            totp_secret: it.totp_secret || null,
            status: it.status || 'available',
            cooldown_hours: String(it.cooldown_hours !== null ? it.cooldown_hours : defaultHours),
          })
        }
      }

      let insertedCount = 0
      if (newRowsToInsert.length > 0) {
        const res = await importAccounts(newRowsToInsert)
        if (res?.errors?.length) {
          errors.push(...res.errors.map((e) => (typeof e === 'string' ? e : e.error || 'Lỗi thêm mới')))
        }
        insertedCount = Number(
          res?.inserted ?? res?.created ?? (newRowsToInsert.length - (res?.errors?.length || 0)),
        )
      }

      await broadcastBoardChanged('accounts')
      await load({ forceSettings: true })
      const skipNote = skippedCount ? ` | Bỏ qua ${skippedCount} acc đổi password` : ''
      const errMsg = errors.length ? ` | Lỗi ${errors.length} dòng: ${errors[0]}` : ''
      toast(
        `Import xong: thêm mới ${insertedCount}, cập nhật ${updatedCount}${skipNote}${errMsg}`,
        errors.length ? 'err' : 'ok'
      )
    } catch (e) {
      toast(e.message, 'err')
    }
  }

  function rebuildStormFilterOptions() {
    const windowMap = new Map()
    for (const a of rows) {
      for (const r of doneRecordsOf(a)) {
        if ((Number(r.storm_multiplier) || 1) > 1 && r.storm_window) {
          const key = `${r.storm_window}|${r.storm_multiplier}`
          windowMap.set(key, (windowMap.get(key) || 0) + 1)
        }
      }
    }

    const opts = [
      h('option', { value: '', selected: f.storm === '' }, 'Mọi khung giờ'),
      h('option', { value: 'any_storm', selected: f.storm === 'any_storm' }, '⚡ Đã vote giờ Bão (x2, x3, x5)'),
      ...Array.from(windowMap.entries()).map(([key, count]) => {
        const [win, mult] = key.split('|')
        return h('option', { value: `win:${win}`, selected: f.storm === `win:${win}` }, `🕒 Khung ${win} (x${mult}) • ${count} lượt`)
      }),
      h('option', { value: 'normal_only', selected: f.storm === 'normal_only' }, 'Giờ thường (x1 — ngoài Bão)'),
    ]
    stormSelect.replaceChildren(...opts)
  }

  const tick = setInterval(() => {
    if (document.hidden) return
    const now = Date.now()
    let expired = false
    for (const a of rows) if (a.state === 'cooldown' && new Date(a.available_at) <= now) { a.state = 'free'; expired = true }
    if (expired) return renderTable()
    el.querySelectorAll('[data-until]').forEach((n) => { n.textContent = countdownClock(n.dataset.until) })
  }, 1000)

  async function load({ forceSettings = false } = {}) {
    if (!alive) return
    if (forceSettings) queuedForceSettings = true

    if (listInFlight) {
      await listInFlight
      return
    }

    listInFlight = (async () => {
      try {
        const shouldForceSettings = queuedForceSettings
        queuedForceSettings = false

        const offset = (page - 1) * ACCOUNTS_PER_PAGE
        const [res, settings] = await Promise.all([
          listAccounts(f.date, {
            limit: ACCOUNTS_PER_PAGE,
            offset,
            q: f.q,
            type: f.type,
            state: f.state,
          }),
          getCachedSettings(shouldForceSettings),
        ])
        if (!alive) return

        const rawItems = Array.isArray(res) ? res : (res?.items || res?.rows || [])
        const srvTotal = Array.isArray(res)
          ? Number(rawItems[0]?.total_count)
          : Number(res?.total_count ?? res?.total)

        if (Number.isFinite(srvTotal) && srvTotal >= 0) {
          totalCount = srvTotal
          rows = rawItems.slice(0, ACCOUNTS_PER_PAGE)
        } else {
          totalCount = rawItems.length
          rows = rawItems.slice(0, ACCOUNTS_PER_PAGE)
        }

        const maxPage = Math.max(1, Math.ceil(totalCount / ACCOUNTS_PER_PAGE))
        if (page > maxPage) {
          page = maxPage
          const retryOffset = (page - 1) * ACCOUNTS_PER_PAGE
          const retryRes = await listAccounts(f.date, {
            limit: ACCOUNTS_PER_PAGE,
            offset: retryOffset,
            q: f.q,
            type: f.type,
            state: f.state,
          })
          if (!alive) return

          const retryItems = Array.isArray(retryRes) ? retryRes : (retryRes?.items || retryRes?.rows || [])
          const retryTotal = Array.isArray(retryRes)
            ? Number(retryItems[0]?.total_count)
            : Number(retryRes?.total_count ?? retryRes?.total)

          if (Number.isFinite(retryTotal) && retryTotal >= 0) {
            totalCount = retryTotal
          }
          rows = retryItems.slice(0, ACCOUNTS_PER_PAGE)
        }

        const validIds = new Set(rows.map((r) => r.id))
        for (const id of Array.from(selectedIds)) {
          if (!validIds.has(id)) selectedIds.delete(id)
        }
        defaultHours = Number(settings?.default_cooldown_hours) || DEFAULT_COOLDOWN_HOURS
        rebuildStormFilterOptions()
        renderTable()
      } catch (e) {
        if (alive) toast(e.message, 'err')
      } finally {
        listInFlight = null
        if (alive && queuedForceSettings) {
          load()
        }
      }
    })()

    return listInFlight
  }

  function totpKeyCell(a) {
    const secret = normalizeTotpSecret(a.totp_secret || '')
    if (!secret) {
      return h('span', { class: 'muted', style: 'font-size:12px;' }, 'Chưa có')
    }

    let shown = !default2faCollapsed
    const valSpan = h('code', {
      style: 'font-size:11px;background:#f1f5f9;padding:2px 6px;border-radius:4px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle;',
      title: secret,
    }, shown ? secret : '••••••')

    const toggleBtn = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      style: 'font-size:11px;padding:1px 5px;',
      onclick: () => {
        shown = !shown
        valSpan.textContent = shown ? secret : '••••••'
        toggleBtn.textContent = shown ? 'Ẩn' : 'Hiện'
      },
    }, shown ? 'Ẩn' : 'Hiện')

    const cpBtn = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      style: 'font-size:11px;padding:1px 5px;',
      title: 'Copy Secret Key 2FA',
      onclick: async () => {
        const ok = await copyText(secret)
        toast(ok ? 'Đã copy Secret 2FA' : 'Không copy được', ok ? 'ok' : 'err')
      },
    }, 'Copy')

    return h('div', { style: 'display:inline-flex;align-items:center;gap:4px;' }, valSpan, toggleBtn, cpBtn)
  }

  function stateCell(a) {
    if (a.state === 'assigned') return tag(`Đang làm: ${a.assigned_to}`, 'assigned')
    if (a.state === 'cooldown') {
      const t = tag(countdownClock(a.available_at) || STATES.free, 'cooldown', 'Thời gian còn lại trước khi giao lại')
      t.dataset.until = a.available_at
      return t
    }
    if (a.state === 'off') {
      const statusTag = tag(ACCOUNT_STATUS[a.status] ?? STATES.off, 'error')
      if (!a.error_reason) return statusTag
      const who = reporterNameOf(a)
      return h('div', { style: 'display:flex;flex-direction:column;gap:3px;' },
        statusTag,
        h('small', {
          style: 'color:#b91c1c;font-weight:600;font-size:12px;',
          title: a.error_reported_at ? `Báo lúc ${formatTimeVN(a.error_reported_at)}` : '',
        }, `⚠ ${a.error_reason}${who ? ` (${who})` : ''}`),
      )
    }
    return tag(STATES.free, 'free')
  }

  function stormSummaryCell(a) {
    const stormRecs = doneRecordsOf(a).filter((r) => (Number(r.storm_multiplier) || 1) > 1)
    if (!stormRecs.length) {
      if ((Number(a.last_storm_multiplier) || 1) > 1 && a.last_storm_window) {
        return h('span', {
          style: 'display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:#fef3c7;color:#92400e;',
        }, `⚡ x${a.last_storm_multiplier} (${a.last_storm_window})`)
      }
      return h('span', { class: 'muted', style: 'font-size:12px;' }, 'Thường (x1)')
    }

    const latest = stormRecs[stormRecs.length - 1]
    return h('div', { style: 'display:flex;flex-direction:column;gap:2px;' },
      h('span', {
        style: 'display:inline-block;width:fit-content;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;',
      }, `⚡ x${latest.storm_multiplier} (${latest.storm_window || 'Giờ Bão'})`),
      stormRecs.length > 1
        ? h('small', { class: 'muted' }, `+${stormRecs.length - 1} lượt Bão khác trong ngày`)
        : null,
    )
  }

  function getDisplayEvents(a) {
    const recs = [...(a.records || [])]
    const hasErrInRecs = recs.some((r) => isErrorRecord(r))
    if (!hasErrInRecs && a.error_reason && a.error_reported_at) {
      const errDateVN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(a.error_reported_at))
      if (errDateVN === f.date) {
        recs.push({
          status: 'error',
          member_name: reporterNameOf(a),
          event_at: a.error_reported_at,
          error_note: a.error_reason,
        })
      }
    }
    return recs
  }

  function progressCell(a) {
    const events = getDisplayEvents(a)
    const doneCount = doneRecordsOf(a).length
    const isToday = f.date === vnDateStr(0)
    const isWorking = isToday && a.state === 'assigned'
    const totalSlots = Math.max(MAX_DAILY_RUNS, events.length + (isWorking ? 1 : 0))

    const badges = Array.from({ length: totalSlots }, (_, idx) => {
      const rec = events[idx]
      const runNum = idx + 1
      if (rec) {
        const timeIso = rec.event_at || rec.completed_at || rec.checked_at
        if (isErrorRecord(rec)) {
          const who = reporterNameOf(a, rec)
          return h('span', {
            title: who || 'Chưa rõ người báo',
            style: 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:700;background:#fee2e2;color:#b91c1c;border:1px solid #fca5a5;',
          }, `L${runNum} ⚠`)
        }
        const mult = Number(rec.storm_multiplier) || 1
        const isStorm = mult > 1
        return h('span', {
          title: `Lần ${runNum}: ${rec.member_name} • ${formatTimeVN(timeIso)}${isStorm ? ` • ⚡ Bão x${mult} (${rec.storm_window || ''})` : ''}`,
          style: isStorm
            ? 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;'
            : 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:600;background:#dcfce7;color:#166534;',
        }, isStorm ? `L${runNum} ⚡x${mult}` : `L${runNum} ✓`)
      }
      if (isWorking && idx === events.length) {
        return h('span', {
          title: `Lần ${runNum}: Đang làm (${a.assigned_to})`,
          style: 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:600;background:#fef9c3;color:#854d0e;',
        }, `L${runNum} ⏳`)
      }
      return h('span', {
        title: `Lần ${runNum}: Chưa có`,
        style: 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;background:#f1f5f9;color:#94a3b8;',
      }, `L${runNum}`)
    })

    return h('div', {
      style: 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;cursor:pointer;',
      title: 'Bấm để xem chi tiết từng lần Done trong ngày',
      onclick: () => openHistory(a),
    },
      ...badges,
      h('span', { class: 'muted', style: 'font-size:12px;margin-left:4px;' }, `(${doneCount}/${MAX_DAILY_RUNS})`),
    )
  }

  function openHistory(a) {
    const events = getDisplayEvents(a)
    const doneCount = doneRecordsOf(a).length
    const isToday = f.date === vnDateStr(0)
    const isWorking = isToday && a.state === 'assigned'
    const totalSlots = Math.max(MAX_DAILY_RUNS, events.length + (isWorking ? 1 : 0))

    const tableRows = Array.from({ length: totalSlots }, (_, idx) => {
      const rec = events[idx]
      const runNum = idx + 1
      if (rec) {
        const timeIso = rec.event_at || rec.completed_at || rec.checked_at
        if (isErrorRecord(rec)) {
          const reason = rec.error_note || a.error_reason || 'Lỗi đăng nhập mail'
          const who = reporterNameOf(a, rec)
          return h('tr', {},
            h('td', {}, h('strong', {}, `Lần ${runNum}`)),
            h('td', {}, who || '—'),
            h('td', {}, formatTimeVN(timeIso)),
            h('td', {},
              h('span', {
                style: 'background:#fee2e2;color:#b91c1c;padding:2px 8px;border-radius:999px;font-weight:700;font-size:12px;',
              }, `⚠ Lỗi mail: ${reason}`),
            ),
          )
        }

        const mult = Number(rec.storm_multiplier) || 1
        const stormCell = mult > 1
          ? h('span', { style: 'background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:999px;font-weight:700;font-size:12px;' }, `⚡ x${mult} (${rec.storm_window || 'Giờ Bão'})`)
          : h('span', { class: 'muted' }, 'Thường (x1)')

        return h('tr', {},
          h('td', {}, h('strong', {}, `Lần ${runNum}`)),
          h('td', {}, rec.member_name),
          h('td', {}, formatTimeVN(timeIso)),
          h('td', {}, stormCell),
        )
      }
      if (isWorking && idx === events.length) {
        return h('tr', {},
          h('td', {}, h('strong', {}, `Lần ${runNum}`)),
          h('td', {}, tag(`Đang làm: ${a.assigned_to}`, 'assigned')),
          h('td', { class: 'muted' }, '—'),
          h('td', { class: 'muted' }, '—'),
        )
      }
      return h('tr', {},
        h('td', { class: 'muted' }, `Lần ${runNum}`),
        h('td', { class: 'muted' }, 'Chưa có'),
        h('td', { class: 'muted' }, '—'),
        h('td', { class: 'muted' }, '—'),
      )
    })

    openDialog(
      `Lịch sử ngày ${shortDateLabel(f.date)} — ${a.identifier} (${doneCount}/${MAX_DAILY_RUNS})`,
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ...['Lần', 'Member thực hiện', 'Giờ bấm Done', 'Khung Bão / Hệ số'].map((t) => h('th', {}, t)))),
          h('tbody', {}, tableRows),
        ),
      ),
      [],
    )
  }

  async function moveToDirected(a) {
    if (!a?.id || movingIds.has(a.id)) return
    movingIds.add(a.id)
    renderTable()
    try {
      await updateAccount(a.id, {
        type: a.type,
        identifier: a.identifier,
        secret_ref: a.secret_ref ?? '',
        totp_secret: normalizeTotpSecret(a.totp_secret || '') || null,
        status: a.status ?? 'available',
        cooldown_hours: String(a.cooldown_hours ?? defaultHours),
        isassigned: true,
      })
      selectedIds.delete(a.id)
      await broadcastBoardChanged('accounts')
      toast(`Đã chuyển "${a.identifier}" qua Kho Acc Chỉ Định.`, 'ok')
      await load()
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      movingIds.delete(a.id)
      if (alive) renderTable()
    }
  }

  function applyFilterAndSort(source) {
    const filtered = source.filter((a) => {
      if (f.type && a.type !== f.type) return false
      if (f.state && a.state !== f.state) return false
      if (f.q) {
        const matchId = (a.identifier || '').toLowerCase().includes(f.q)
        const matchTotp = (a.totp_secret || '').toLowerCase().includes(f.q)
        const matchHolder = (a.assigned_to || '').toLowerCase().includes(f.q)
        const matchErr = (a.error_reason || '').toLowerCase().includes(f.q)
        const matchReporter = (a.error_reporter_name || '').toLowerCase().includes(f.q)
        const matchRec = (a.records || []).some(
          (r) => (r.member_name || '').toLowerCase().includes(f.q) || (r.error_note || '').toLowerCase().includes(f.q),
        )
        if (!matchId && !matchTotp && !matchHolder && !matchErr && !matchReporter && !matchRec) return false
      }
      if (f.storm) {
        const recs = doneRecordsOf(a)
        const hasStormInDay = recs.some((r) => (Number(r.storm_multiplier) || 1) > 1)
        if (f.storm === 'any_storm' && !hasStormInDay) return false
        if (f.storm === 'normal_only' && (hasStormInDay || !recs.length)) return false
        if (f.storm.startsWith('win:')) {
          const targetWin = f.storm.slice(4)
          if (!recs.some((r) => (Number(r.storm_multiplier) || 1) > 1 && r.storm_window === targetWin)) return false
        }
      }
      return true
    })

    if (f.sort === 'storm_desc') {
      return [...filtered].sort((a, b) => maxStormMultiplier(b) - maxStormMultiplier(a))
    }
    if (f.sort === 'done_desc') {
      return [...filtered].sort((a, b) => doneRecordsOf(b).length - doneRecordsOf(a).length)
    }
    if (f.sort === 'cooldown_asc') {
      return [...filtered].sort((a, b) => {
        const ta = a.state === 'cooldown' && a.available_at ? new Date(a.available_at).getTime() : Number.MAX_SAFE_INTEGER
        const tb = b.state === 'cooldown' && b.available_at ? new Date(b.available_at).getTime() : Number.MAX_SAFE_INTEGER
        return ta - tb
      })
    }
    return filtered
  }

  function renderTable() {
    syncBulkButtons()
    const shown = applyFilterAndSort(rows)
    const totalPages = Math.max(1, Math.ceil(totalCount / ACCOUNTS_PER_PAGE))
    const startIdx = totalCount === 0 ? 0 : (page - 1) * ACCOUNTS_PER_PAGE + 1
    const endIdx = Math.min(totalCount, (page - 1) * ACCOUNTS_PER_PAGE + shown.length)

    const totalDonePage = rows.reduce((sum, a) => sum + doneRecordsOf(a).length, 0)
    const totalStormVotesPage = rows.reduce(
      (sum, a) => sum + doneRecordsOf(a).filter((r) => (Number(r.storm_multiplier) || 1) > 1).length,
      0,
    )

    summaryLeft.textContent = `Hiển thị ${startIdx}–${endIdx} / ${totalCount} tài khoản (Trang ${page}/${totalPages}).`
    summaryRight.textContent = `Trang này (${shortDateLabel(f.date)}): ${totalDonePage} lượt Done (${totalStormVotesPage} lượt giờ Bão ⚡)`

    pageInfoSpan.textContent = `Trang ${page} / ${totalPages}`
    prevPageBtn.disabled = page <= 1
    nextPageBtn.disabled = page >= totalPages

    const allShownChecked = shown.length > 0 && shown.every((a) => selectedIds.has(a.id))
    const someShownChecked = shown.some((a) => selectedIds.has(a.id))

    const selectAllCb = h('input', {
      type: 'checkbox',
      'aria-label': 'Chọn tất cả tài khoản trang này',
      checked: allShownChecked,
      onchange: (e) => {
        if (e.target.checked) {
          for (const a of shown) selectedIds.add(a.id)
        } else {
          for (const a of shown) selectedIds.delete(a.id)
        }
        renderTable()
      },
    })
    selectAllCb.indeterminate = !allShownChecked && someShownChecked

    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {},
        h('th', { style: 'width:36px;' }, selectAllCb),
        ...['Loại', 'Tài khoản', 'Key 2FA', 'Trạng thái', 'Khung Bão Vote', `Tiến độ ngày ${shortDateLabel(f.date)}`, ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((a) => {
        const rowCb = h('input', {
          type: 'checkbox',
          'aria-label': `Chọn ${a.identifier}`,
          checked: selectedIds.has(a.id),
          onchange: (e) => {
            if (e.target.checked) selectedIds.add(a.id)
            else selectedIds.delete(a.id)
            syncBulkButtons()
            const nowAll = shown.length > 0 && shown.every((x) => selectedIds.has(x.id))
            const nowSome = shown.some((x) => selectedIds.has(x.id))
            selectAllCb.checked = nowAll
            selectAllCb.indeterminate = !nowAll && nowSome
          },
        })

        const isMoving = movingIds.has(a.id)

        return h('tr', {},
          h('td', {}, rowCb),
          h('td', {}, typeBadge(a.type)),
          h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
          h('td', {}, totpKeyCell(a)),
          h('td', {}, stateCell(a)),
          h('td', {}, stormSummaryCell(a)),
          h('td', {}, progressCell(a)),
          h('td', { class: 'row-actions' },
            h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openHistory(a) }, 'Chi tiết'),
            h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openForm(a) }, 'Sửa'),
            h('button', { class: 'btn btn-ghost btn-sm btn-text-danger', onclick: () => remove(a) }, 'Xóa'),
            h('button', {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              disabled: isMoving,
              title: 'Chuyển qua Kho Acc Chỉ Định',
              'aria-label': `Chuyển ${a.identifier} qua Kho Acc Chỉ Định`,
              onclick: () => moveToDirected(a),
            }, isMoving ? '…' : '->')
          )
        )
      }))
    ))
  }

  async function remove(a) {
    const warn = a.state === 'assigned' ? ` ${a.assigned_to} đang làm tài khoản này, họ sẽ nhận tài khoản khác.` : ''
    if (!(await confirmDialog(`Xóa tài khoản "${a.identifier}"?${warn}`, 'Xóa'))) return
    try {
      await deleteAccount(a.id)
      selectedIds.delete(a.id)
      await broadcastBoardChanged('accounts')
      toast('Đã xóa')
      load()
    } catch (e) { toast(e.message, 'err') }
  }

  function openForm(item) {
    const typeSel = h('select', { class: 'input' }, ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v, selected: item?.type === v }, l)))
    const identifier = h('input', { class: 'input', value: item?.identifier ?? '', maxLength: 200 })
    const secret = h('input', { class: 'input', value: item?.secret_ref ?? '', autocomplete: 'off' })
    const totpSecret = h('input', {
      class: 'input',
      style: 'font-family:monospace;',
      placeholder: 'Ví dụ: JBSWY3DPEHPK3PXP hoặc otpauth://…',
      value: item?.totp_secret ?? '',
      autocomplete: 'off',
    })
    const status = h('select', { class: 'input' }, ...Object.entries(ACCOUNT_STATUS).map(([v, l]) => h('option', { value: v, selected: (item?.status ?? 'available') === v }, l)))
    const hours = h('input', { class: 'input', type: 'number', min: 0, value: item?.cooldown_hours ?? defaultHours })
    const preset = (value, label) => h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { hours.value = value } }, label)
    const markDone = item ? h('input', { type: 'checkbox' }) : null
    const reset = item?.state === 'cooldown' && h('input', { type: 'checkbox' })

    const save = h('button', {
      class: 'btn btn-primary',
      onclick: async () => {
        const cleanTotp = normalizeTotpSecret(totpSecret.value)
        const row = {
          type: typeSel.value,
          identifier: identifier.value.trim(),
          secret_ref: secret.value.trim(),
          totp_secret: cleanTotp || null,
          status: status.value,
          cooldown_hours: String(hours.value),
        }
        if (!row.identifier) return toast('Nhập identifier', 'err')
        if (!(Number(row.cooldown_hours) >= 0)) return toast('Chu kỳ không hợp lệ', 'err')
        if (markDone?.checked) row.mark_done = true
        if (reset?.checked && !markDone?.checked) row.reset_cooldown = true
        save.disabled = true
        try {
          if (item) await updateAccount(item.id, row)
          else {
            const res = await importAccounts([row])
            if (res.errors.length) throw new Error(res.errors[0].error)
          }
          await broadcastBoardChanged('accounts')
          d.close(); toast('Đã lưu'); load()
        } catch (e) { toast(e.message, 'err'); save.disabled = false }
      },
    }, 'Lưu')

    const d = openDialog(item ? 'Sửa tài khoản' : 'Thêm tài khoản', h('div', { class: 'form' },
      field('Loại', typeSel),
      field('Identifier (tên đăng nhập / email)', identifier),
      field('Mật khẩu / mã tham chiếu', secret, 'Member sẽ thấy và copy được phần này khi nhận tài khoản.'),
      field('Key 2FA (Secret TOTP)', totpSecret, 'Tùy chọn: nếu có sẵn key cố định, member sẽ thấy mã 6 số tự động ở các lượt sau.'),
      field('Trạng thái', status, 'Khóa hoặc vô hiệu: không giao cho ai nữa (người đang giữ vẫn làm tiếp).'),
      field('Chu kỳ đếm ngược sau khi done', h('div', { class: 'inline' }, hours, h('span', {}, 'giờ'),
        preset(defaultHours, `${hoursText(defaultHours)} (mặc định)`), ...COOLDOWN_PRESETS.map((v) => preset(v, hoursText(v))))),
      markDone ? h('label', { class: 'check' }, markDone, 'Xác nhận Done (bắt đầu cooldown)') : null,
      reset ? h('label', { class: 'check' }, reset, 'Bỏ đếm ngược, cho dùng lại ngay') : null), [save])
  }

  const unsubRealtime = onBoardChanged(() => {
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => {
      if (alive && !document.hidden) load()
    }, 1500)
  }, ['accounts', 'assignments'])

  const fallbackSync = setInterval(() => {
    if (alive && !document.hidden) load()
  }, FALLBACK_SYNC_MS)

  load()
  return () => {
    alive = false
    clearInterval(tick)
    clearInterval(fallbackSync)
    clearTimeout(rtTimer)
    clearTimeout(searchTimer)
    unsubRealtime()
  }
}