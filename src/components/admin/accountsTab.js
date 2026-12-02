import { h } from '../../utils/dom.js'
import { countdownClock, hoursText } from '../../utils/time.js'
import { listAccounts, importAccounts, updateAccount, deleteAccount, getSettings } from '../../services/admin.js'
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

export function renderAccountsTab(el) {
  let rows = [], defaultHours = DEFAULT_COOLDOWN_HOURS, limit = PAGE_SIZE
  const f = { type: '', state: '', date: vnDateStr(0) }

  // Thanh tab chọn ngày
  const dateBar = h('div', { class: 'toolbar', style: 'margin-bottom:8px;flex-wrap:wrap;gap:6px;' })
  const datePicker = h('input', {
    type: 'date',
    class: 'input',
    style: 'width:auto;',
    value: f.date,
    'aria-label': 'Chọn ngày xem lịch sử',
    onchange: () => {
      if (!datePicker.value) return
      f.date = datePicker.value
      limit = PAGE_SIZE
      renderDateBar()
      load()
    },
  })

  function renderDateBar() {
    const today = vnDateStr(0)
    const presets = [
      { label: `Hôm nay (${shortDateLabel(today)})`, val: today },
      { label: `Hôm qua (${shortDateLabel(vnDateStr(-1))})`, val: vnDateStr(-1) },
      { label: shortDateLabel(vnDateStr(-2)), val: vnDateStr(-2) },
    ]
    datePicker.value = f.date
    dateBar.replaceChildren(
      ...presets.map((p) =>
        h('button', {
          type: 'button',
          class: `btn btn-sm ${f.date === p.val ? 'btn-primary' : 'btn-ghost'}`,
          onclick: () => {
            if (f.date === p.val) return
            f.date = p.val
            limit = PAGE_SIZE
            renderDateBar()
            load()
          },
        }, p.label),
      ),
      datePicker,
    )
  }

  const type = h('select', { class: 'input', 'aria-label': 'Lọc loại', onchange: () => { f.type = type.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi loại'), ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v }, l)))
  const state = h('select', { class: 'input', 'aria-label': 'Lọc trạng thái', onchange: () => { f.state = state.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi trạng thái'), ...Object.entries(STATES).map(([v, l]) => h('option', { value: v }, l)))
  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: onFile })
  const summary = h('p', { class: 'muted summary' }, 'Đang tải…')
  const box = h('div', { class: 'table-wrap' })
  const more = h('button', { class: 'btn btn-ghost more', onclick: () => { limit += PAGE_SIZE; renderTable() } }, 'Hiện thêm')

  el.append(
    dateBar,
    h('div', { class: 'toolbar' },
      type, state,
      h('button', { class: 'btn btn-primary btn-plus push', title: 'Thêm tài khoản', 'aria-label': 'Thêm tài khoản', onclick: () => openForm() }, '+'),
      h('button', { class: 'btn btn-ghost', title: 'Cột CSV: type, identifier, secret_ref, cooldown_hours', onclick: () => file.click() }, 'Import CSV')),
    file, summary, box, more)

  renderDateBar()

  // Đếm ngược hh:mm:ss, cập nhật mỗi giây. Hết giờ thì chuyển sang "Sẵn sàng".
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
      renderTable()
    } catch (e) { toast(e.message, 'err') }
  }

  function stateCell(a) {
    if (a.state === 'assigned') return tag(`Đang làm: ${a.assigned_to}`, 'assigned')
    if (a.state === 'cooldown') {
      const t = tag(countdownClock(a.available_at) || STATES.free, 'cooldown', 'Thời gian còn lại trước khi giao lại')
      t.dataset.until = a.available_at
      return t
    }
    if (a.state === 'off') return tag(ACCOUNT_STATUS[a.status] ?? STATES.off, 'error')
    return tag(STATES.free, 'free')
  }

  function progressCell(a) {
    const recs = a.records || []
    const isToday = f.date === vnDateStr(0)
    const isWorking = isToday && a.state === 'assigned'
    const totalSlots = Math.max(MAX_DAILY_RUNS, recs.length + (isWorking ? 1 : 0))

    const badges = Array.from({ length: totalSlots }, (_, idx) => {
      const rec = recs[idx]
      const runNum = idx + 1
      if (rec) {
        return h('span', {
          title: `Lần ${runNum}: ${rec.member_name} • ${formatTimeVN(rec.completed_at)}`,
          style: 'display:inline-block;padding:2px 6px;border-radius:6px;font-size:12px;font-weight:600;background:#dcfce7;color:#166534;',
        }, `L${runNum} ✓`)
      }
      if (isWorking && idx === recs.length) {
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
      h('span', { class: 'muted', style: 'font-size:12px;margin-left:4px;' }, `(${recs.length}/${MAX_DAILY_RUNS})`),
    )
  }

  function openHistory(a) {
    const recs = a.records || []
    const isToday = f.date === vnDateStr(0)
    const isWorking = isToday && a.state === 'assigned'
    const totalSlots = Math.max(MAX_DAILY_RUNS, recs.length + (isWorking ? 1 : 0))

    const tableRows = Array.from({ length: totalSlots }, (_, idx) => {
      const rec = recs[idx]
      const runNum = idx + 1
      if (rec) {
        return h('tr', {},
          h('td', {}, h('strong', {}, `Lần ${runNum}`)),
          h('td', {}, rec.member_name),
          h('td', {}, formatTimeVN(rec.completed_at)),
        )
      }
      if (isWorking && idx === recs.length) {
        return h('tr', {},
          h('td', {}, h('strong', {}, `Lần ${runNum}`)),
          h('td', {}, tag(`Đang làm: ${a.assigned_to}`, 'assigned')),
          h('td', { class: 'muted' }, '—'),
        )
      }
      return h('tr', {},
        h('td', { class: 'muted' }, `Lần ${runNum}`),
        h('td', { class: 'muted' }, 'Chưa có'),
        h('td', { class: 'muted' }, '—'),
      )
    })

    openDialog(
      `Lịch sử ngày ${shortDateLabel(f.date)} — ${a.identifier} (${recs.length}/${MAX_DAILY_RUNS})`,
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, ...['Lần', 'Member thực hiện', 'Giờ bấm Done'].map((t) => h('th', {}, t)))),
          h('tbody', {}, tableRows),
        ),
      ),
      [],
    )
  }

  function renderTable() {
    const list = rows.filter((a) => (!f.type || a.type === f.type) && (!f.state || a.state === f.state))
    const shown = list.slice(0, limit)
    const n = (s) => rows.filter((a) => a.state === s).length
    const totalDoneToday = rows.reduce((sum, a) => sum + (a.records?.length || 0), 0)
    summary.textContent = `Tổng ${rows.length} tài khoản (${n('free')} sẵn sàng, ${n('assigned')} đang làm, ${n('cooldown')} cooldown, ${n('off')} tạm khóa) • Ngày ${shortDateLabel(f.date)}: đã xong ${totalDoneToday}/${rows.length * MAX_DAILY_RUNS} lượt.`
    more.hidden = list.length <= limit

    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ...['Loại', 'Tài khoản', 'Trạng thái', `Tiến độ ngày ${shortDateLabel(f.date)}`, ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((a) => h('tr', {},
        h('td', {}, typeBadge(a.type)),
        h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
        h('td', {}, stateCell(a)),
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
    const status = h('select', { class: 'input' }, ...Object.entries(ACCOUNT_STATUS).map(([v, l]) => h('option', { value: v, selected: (item?.status ?? 'available') === v }, l)))
    const hours = h('input', { class: 'input', type: 'number', min: 0, value: item?.cooldown_hours ?? defaultHours })
    const preset = (value, label) => h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { hours.value = value } }, label)
    const reset = item?.state === 'cooldown' && h('input', { type: 'checkbox' })

    const save = h('button', {
      class: 'btn btn-primary',
      onclick: async () => {
        const row = { type: typeSel.value, identifier: identifier.value.trim(), secret_ref: secret.value.trim(), status: status.value, cooldown_hours: String(hours.value) }
        if (!row.identifier) return toast('Nhập identifier', 'err')
        if (!(Number(row.cooldown_hours) >= 0)) return toast('Chu kỳ không hợp lệ', 'err')
        if (reset?.checked) row.reset_cooldown = true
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
      field('Trạng thái', status, 'Khóa hoặc vô hiệu: không giao cho ai nữa (người đang giữ vẫn làm tiếp).'),
      field('Chu kỳ đếm ngược sau khi done', h('div', { class: 'inline' }, hours, h('span', {}, 'giờ'),
        preset(defaultHours, `${hoursText(defaultHours)} (mặc định)`), ...COOLDOWN_PRESETS.map((v) => preset(v, hoursText(v))))),
      reset ? h('label', { class: 'check' }, reset, 'Bỏ đếm ngược, cho dùng lại ngay') : null), [save])
  }

  load()
  return () => clearInterval(tick)
}
