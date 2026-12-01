import { h } from '../../utils/dom.js'
import { openDialog } from '../dialog.js'

const SHOW = 60

// Xem trước CSV trước khi lưu. rows: [{ line, cells: {key: value}, error }]. -> Promise<boolean> (true nếu đồng ý nhập)
export function previewImport({ title, columns, rows, confirmLabel = 'Nhập' }) {
  return new Promise((resolve) => {
    const ok = rows.filter((r) => !r.error)
    const bad = rows.length - ok.length
    const shown = [...rows.filter((r) => r.error), ...ok].slice(0, SHOW) // dòng lỗi lên trước
    let confirmed = false

    const table = h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Dòng'), ...columns.map((c) => h('th', {}, c.label)), h('th', {}, 'Kiểm tra'))),
      h('tbody', {}, shown.map((r) => h('tr', { class: r.error ? 'row-err' : '' },
        h('td', {}, r.line),
        ...columns.map((c) => h('td', { class: 'cell-clip' }, String((c.fmt ? c.fmt(r.cells[c.key]) : r.cells[c.key]) ?? '').slice(0, 80))),
        h('td', {}, r.error || 'OK'))))))

    const d = openDialog(title, h('div', {},
      h('p', {}, `${ok.length} dòng hợp lệ${bad ? `, ${bad} dòng lỗi (sẽ bị bỏ qua)` : ''}.`),
      rows.length > SHOW ? h('p', { class: 'muted' }, `Chỉ hiển thị ${SHOW} dòng đầu, dòng lỗi xếp trước.`) : null,
      table), [
      h('button', { class: 'btn btn-ghost', onclick: () => d.close() }, 'Hủy'),
      h('button', { class: 'btn btn-primary', disabled: ok.length === 0, onclick: () => { confirmed = true; d.close() } },
        `${confirmLabel} ${ok.length} dòng`),
    ])
    d.el.addEventListener('close', () => resolve(confirmed))
  })
}
