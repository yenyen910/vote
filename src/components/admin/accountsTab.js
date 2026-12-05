import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { copyText } from '../../utils/clipboard.js'
import { listAccounts, importAccounts, updateAccount, deleteAccount, getSettings } from '../../services/admin.js'
import { onBoardChanged } from '../../services/realtime.js'
import { PAGE_SIZE, DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'
import { importAccountsFromFile } from './importAccounts.js'

const MAX_DAILY_RUNS = 6

function normalizeTotpSecret(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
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

export function renderAccountsTab(el) {
  let rows = [], defaultHours = DEFAULT_COOLDOWN_HOURS, limit = PAGE_SIZE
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
      limit = PAGE_SIZE
      renderDateBar()
      load()
    },
  })

  function exportDailyRecordsCsv() {
    const targetList = applyFilterAndSort(rows)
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
              limit = PAGE_SIZE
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
    oninput: () => { f.q = search.value.trim().toLowerCase(); limit = PAGE_SIZE; renderTable() },
  })
  const type = h('select', { class: 'input', 'aria-label': 'Lọc loại', onchange: () => { f.type = type.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi loại'), ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v }, l)))
  const state = h('select', { class: 'input', 'aria-label': 'Lọc trạng thái', onchange: () => { f.state = state.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi trạng thái'), ...Object.entries(STATES).map(([v, l]) => h('option', { value: v }, l)))
  const stormSelect = h('select', { class: 'input', 'aria-label': 'Lọc khung Bão Vote', onchange: () => { f.storm = stormSelect.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi khung giờ'))
  const sortSelect = h('select', { class: 'input', 'aria-label': 'Sắp xếp', onchange: () => { f.sort = sortSelect.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: 'default' }, 'Sắp xếp: Mặc định'),
    h('option', { value: 'storm_desc' }, 'Hệ số Bão: Cao → Thấp'),
    h('option', { value: 'done_desc' }, 'Số lượt Done: Nhiều → Ít'),
    h('option', { value: 'cooldown_asc' }, 'Cooldown: Sắp hồi xong trước'))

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
  const more = h('button', { class: 'btn btn-ghost more', onclick: () => { limit += PAGE_SIZE; renderTable() } }, 'Hiện thêm')

  el.append(
    dateBar,
    h('div', { class: 'toolbar', style: 'flex-wrap:wrap;gap:8px;' },
      search, type, state, stormSelect, sortSelect,
      h('button', { class: 'btn btn-primary btn-plus push', title: 'Thêm tài khoản', 'aria-label': 'Thêm tài khoản', onclick: () => openForm() }, '+'),
      h('button', { class: 'btn btn-ghost', title: 'Cột CSV: type, identifier, secret_ref, totp_secret, cooldown_hours', onclick: () => file.click() }, 'Import CSV')),
    file, summary, box, more)

  renderDateBar()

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
    const now = Date.now()
    let expired = false
    for (const a of rows) if (a.state === 'cooldown' && new Date(a.available_at) <= now) { a.state = 'free'; expired = true }
    if (expired) return renderTable()
    el.querySelectorAll('[data-until]').forEach((n) => { n.textContent = countdownClock(n.dataset.until) })
  }, 1000)

  async function onFile() {
    const fl = file.files[0]; file.value = ''
    if (fl) await importAccountsFromFile(fl, rows, load)
  }

  async function load() {
    try {
      const [list, settings] = await Promise.all([listAccounts(f.date), getSettings()])
      rows = list
      defaultHours = Number(settings.default_cooldown_hours) || DEFAULT_COOLDOWN_HOURS
      rebuildStormFilterOptions()
      renderTable()
    } catch (e) { toast(e.message, 'err') }
  }

  function totpKeyCell(a) {
    const secret = normalizeTotpSecret(a.totp_secret || '')
    if (!secret) {
      return h('span', { class: 'muted', style: 'font-size:12px;' }, 'Chưa có')
    }

    let shown = false
    const valSpan = h('code', {
      style: 'font-size:11px;background:#f1f5f9;padding:2px 6px;border-radius:4px;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle;',
      title: secret,
    }, '••••••')

    const toggleBtn = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      style: 'font-size:11px;padding:1px 5px;',
      onclick: () => {
        shown = !shown
        valSpan.textContent = shown ? secret : '••••••'
        toggleBtn.textContent = shown ? 'Ẩn' : 'Hiện'
      },
    }, 'Hiện')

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
    const list = applyFilterAndSort(rows)
    const shown = list.slice(0, limit)
    const n = (s) => rows.filter((a) => a.state === s).length
    const totalDoneToday = rows.reduce((sum, a) => sum + doneRecordsOf(a).length, 0)
    const totalStormVotesToday = rows.reduce(
      (sum, a) => sum + doneRecordsOf(a).filter((r) => (Number(r.storm_multiplier) || 1) > 1).length,
      0,
    )
    summaryLeft.textContent = `Hiển thị ${list.length}/${rows.length} tài khoản (${n('free')} sẵn sàng, ${n('assigned')} đang làm, ${n('cooldown')} cooldown, ${n('off')} tạm khóa).`
    summaryRight.textContent = `Ngày ${shortDateLabel(f.date)}: ${totalDoneToday} lượt Done (${totalStormVotesToday} lượt giờ Bão ⚡)`
    more.hidden = list.length <= limit

    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ...['Loại', 'Tài khoản', 'Key 2FA', 'Trạng thái', 'Khung Bão Vote', `Tiến độ ngày ${shortDateLabel(f.date)}`, ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((a) => h('tr', {},
        h('td', {}, typeBadge(a.type)),
        h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
        h('td', {}, totpKeyCell(a)),
        h('td', {}, stateCell(a)),
        h('td', {}, stormSummaryCell(a)),
        h('td', {}, progressCell(a)),
        h('td', { class: 'row-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openHistory(a) }, 'Chi tiết'),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openForm(a) }, 'Sửa'),
          h('button', { class: 'btn btn-ghost btn-sm btn-text-danger', onclick: () => remove(a) }, 'Xóa')))))))
  }

  async function remove(a) {
    const warn = a.state === 'assigned' ? ` ${a.assigned_to} đang làm tài khoản này, họ sẽ nhận tài khoản khác.` : ''
    if (!(await confirmDialog(`Xóa tài khoản "${a.identifier}"?${warn}`, 'Xóa'))) return
    try { await deleteAccount(a.id); toast('Đã xóa'); load() } catch (e) { toast(e.message, 'err') }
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
    load()
  }, ['accounts', 'assignments'])

  const fallbackSync = setInterval(() => {
    if (!document.hidden) load()
  }, 15000)

  load()
  return () => {
    clearInterval(tick)
    clearInterval(fallbackSync)
    unsubRealtime()
  }
}
