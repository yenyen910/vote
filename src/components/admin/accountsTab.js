import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { listAccounts, importAccounts, updateAccount, deleteAccount, getSettings } from '../../services/admin.js'
import { onBoardChanged } from '../../services/realtime.js' // Đổi thành '../../utils/realtime.js' nếu file của bạn nằm ở utils
import { PAGE_SIZE, DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'
import { importAccountsFromFile } from './importAccounts.js'

const MAX_DAILY_RUNS = 6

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

function maxStormMultiplier(a) {
  const recs = a.records || []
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
      'Trạng thái hiện tại',
      'Người đang giữ acc',
      'Tổng lượt Done trong ngày',
      'Lần thứ',
      'Member thực hiện',
      'Giờ bấm Done',
      'Hệ số Bão',
      'Số bonus khung bão',
      'Khung giờ Bão',
    ]

    const stateLabelMap = {
      free: STATES.free || 'Sẵn sàng',
      assigned: STATES.assigned || 'Đang làm',
      cooldown: STATES.cooldown || 'Cooldown',
      off: STATES.off || 'Tạm khóa',
    }

    const csvLines = [headers.map(csvCell).join(',')]

    for (const a of targetList) {
      const recs = a.records || []
      const doneCount = recs.length
      const typeName = TYPES[a.type] || a.type || ''
      const curState =
        a.state === 'off'
          ? (ACCOUNT_STATUS[a.status] || stateLabelMap.off)
          : (stateLabelMap[a.state] || a.state || '')
      const holder = a.state === 'assigned' ? (a.assigned_to || '') : ''

      if (!recs.length) {
        csvLines.push(
          [
            fullDateLabel(f.date),
            typeName,
            a.identifier || '',
            curState,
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
        recs.forEach((rec, idx) => {
          const mult = Number(rec.storm_multiplier) || 1
          const bonus = mult > 1 ? mult - 1 : 0
          csvLines.push(
            [
              fullDateLabel(f.date),
              typeName,
              a.identifier || '',
              curState,
              holder,
              doneCount,
              idx + 1,
              rec.member_name || '',
              formatTimeVN(rec.completed_at),
              `x${mult}`,
              bonus,
              mult > 1 ? (rec.storm_window || 'Giờ Bão') : 'Giờ thường',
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
    placeholder: 'Tìm identifier hoặc người vote…',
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
      h('button', { class: 'btn btn-ghost', title: 'Cột CSV: type, identifier, secret_ref, cooldown_hours', onclick: () => file.click() }, 'Import CSV')),
    file, summary, box, more)

  renderDateBar()

  function rebuildStormFilterOptions() {
    const windowMap = new Map()
    for (const a of rows) {
      for (const r of a.records || []) {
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

  function stateCell(a) {
    if (a.state
