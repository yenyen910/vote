import { h } from '../utils/dom.js'

export function toast(message, kind = 'ok') {
  let box = document.getElementById('toasts')
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box) }
  const t = h('div', { class: `toast toast-${kind}` }, message)
  box.append(t)
  setTimeout(() => t.remove(), 2400)
}
