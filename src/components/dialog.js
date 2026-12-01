import { h } from '../utils/dom.js'

// openDialog(tiêu đề, nội dung, [nút...]) -> { close, el }
export function openDialog(title, body, actions = []) {
  const close = () => dlg.close()
  const dlg = h('dialog', { class: 'dlg' },
    h('header', { class: 'dlg-head' },
      h('h2', {}, title),
      h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Đóng', onclick: close }, '✕')),
    h('div', { class: 'dlg-body' }, body),
    actions.length ? h('footer', { class: 'dlg-foot' }, ...actions) : null)
  dlg.addEventListener('close', () => dlg.remove())
  document.body.append(dlg)
  dlg.showModal()
  return { close, el: dlg }
}

export function confirmDialog(message, okLabel = 'Xác nhận') {
  return new Promise((resolve) => {
    let result = false
    const d = openDialog('Xác nhận', h('p', {}, message), [
      h('button', { class: 'btn btn-ghost', onclick: () => d.close() }, 'Hủy'),
      h('button', { class: 'btn btn-danger', onclick: () => { result = true; d.close() } }, okLabel),
    ])
    d.el.addEventListener('close', () => resolve(result))
  })
}
