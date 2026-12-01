import { h } from '../../utils/dom.js'
import { downloadCsv } from '../../utils/csv.js'
import { cooldownText, hoursText } from '../../utils/time.js'
import { listAccounts, importAccounts, updateAccount, deleteAccount, getSettings } from '../../services/admin.js'
import { PAGE_SIZE, CSV_COLUMNS, DEFAULT_COOLDOWN_HOURS, COOLDOWN_PRESETS, TYPES, STATES, ACCOUNT_STATUS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag, typeBadge } from '../badges.js'
import { importAccountsFromFile } from './importAccounts.js'

export function renderAccountsTab(el) {
  let rows = [], defaultHours = DEFAULT_COOLDOWN_HOURS, limit = PAGE_SIZE
  const f = { q: '', type: '', state: '' }

  const search = h('input', { class: 'input', type: 'search', placeholder: 'Tìm identifier…', oninput: () => { f.q = search.value.trim().toLowerCase(); limit = PAGE_SIZE; renderTable() } })
  const type = h('select', { class: 'input', 'aria-label': 'Lọc loại', onchange: () => { f.type = type.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi loại'), ...Object.entries(TYPES).map(([v, l]) => h('option', { value: v }, l)))
  const state = h('select', { class: 'input', 'aria-label': 'Lọc trạng thái', onchange: () => { f.state = state.value; limit = PAGE_SIZE; renderTable() } },
    h('option', { value: '' }, 'Mọi trạng thái'), ...Object.entries(STATES).map(([v, l]) => h('option', { value: v }, l)))
  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: onFile })
  const summary = h('p', { class: 'muted summary' }, 'Đang tải…')
  const box = h('div', { class: 'table-wrap' })
  const more = h('button', { class: 'btn btn-ghost more', onclick: () => { limit += PAGE_SIZE; renderTable() } }, 'Hiện thêm')

  el.append(
    h('div', { class: 'toolbar' },
      search, type, state,
      h('button', { class: 'btn btn-primary', onclick: () => openForm() }, 'Thêm tài khoản'),
      h('button', { class: 'btn btn-ghost', onclick: () => file.click() }, 'Import CSV'),
      h('button', { class: 'btn btn-ghost', onclick: () => downloadCsv('mau-tai-khoan.csv', [{ type: 'fb', identifier: 'tai-khoan-mau', secret_ref: 'ma-tham-chieu', cooldown_hours: '1' }], CSV_COLUMNS.accounts) }, 'Tải file mẫu'),
      h('button', { class: 'btn btn-ghost', onclick: load }, 'Làm mới')),
    file, summary, box, more)

  // Cập nhật chữ đếm ngược mỗi 30 giây
  const tick = setInterval(() => el.querySelectorAll('[data-until]').forEach((n) => { n.textContent = cooldownText(n.dataset.until) }), 30_000)

  async function onFile() {
    const fl = file.files[0]; file.value = ''
    if (fl) await importAccountsFromFile(fl, rows, load)
  }

  async function load() {
    try {
      const [list, settings] = await Promise.all([listAccounts(), getSettings()])
      rows = list
      defaultHours = Number(settings.default_cooldown_hours) || DEFAULT_COOLDOWN_HOURS
      renderTable()
    } catch (e) { toast(e.message, 'err') }
  }

  function stateCell(a) {
    if (a.state === 'assigned') return tag(`Đang làm: ${a.assigned_to}`, 'assigned')
    if (a.state === 'cooldown') {
      const t = tag(cooldownText(a.available_at), 'cooldown')
      t.dataset.until = a.available_at
      return t
    }
    if (a.state === 'off') return tag(ACCOUNT_STATUS[a.status] ?? STATES.off, 'error')
    return tag(STATES.free, 'free')
  }

  function renderTable() {
    const list = rows.filter((a) =>
      (!f.type || a.type === f.type) && (!f.state || a.state === f.state) &&
      (!f.q || a.identifier.toLowerCase().includes(f.q)))
    const shown = list.slice(0, limit)
    const n = (s) => rows.filter((a) => a.state === s).length
    summary.textContent = `Tổng ${rows.length} tài khoản: ${n('free')} sẵn sàng, ${n('assigned')} đang làm, ${n('cooldown')} đang đếm ngược, ${n('off')} tạm khóa.`
    more.hidden = list.length <= limit

    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ...['Loại', 'Tài khoản', 'Trạng thái', 'Chu kỳ', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((a) => h('tr', {},
        h('td', {}, typeBadge(a.type)),
        h('td', { class: 'cell-main' }, h('strong', {}, a.identifier)),
        h('td', {}, stateCell(a)),
        h('td', {}, hoursText(a.cooldown_hours)),
        h('td', { class: 'row-actions' },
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
