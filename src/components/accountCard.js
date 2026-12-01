import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { typeBadge } from './badges.js'
import { toast } from './toast.js'

const MASK = '••••••••'

// Một dòng thông tin: nhãn, giá trị, (nút Hiện/Ẩn nếu là bí mật), nút Copy
function credRow(label, value, { secret = false } = {}) {
  let shown = !secret
  const text = h('span', { class: 'cred-value' }, secret ? MASK : value)
  const toggle = secret && h('button', {
    class: 'btn btn-ghost btn-sm', type: 'button',
    onclick: () => { shown = !shown; text.textContent = shown ? value : MASK; toggle.textContent = shown ? 'Ẩn' : 'Hiện' },
  }, 'Hiện')
  const copy = h('button', {
    class: 'btn btn-outline btn-sm',
    onclick: async () => {
      const ok = await copyText(value)
      toast(ok ? `Đã sao chép ${label.toLowerCase()}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) { copy.textContent = 'Đã chép'; setTimeout(() => (copy.textContent = 'Copy'), 1500) }
    },
  }, 'Copy')
  return h('div', { class: 'cred' },
    h('span', { class: 'cred-label' }, label), text, h('span', { class: 'cred-actions' }, toggle, copy))
}

// Một account được giao: loại, tài khoản, mật khẩu/ref (ẩn mặc định), nút Done
export function accountCard(item, { busy, onDone }) {
  return h('article', { class: 'card' },
    h('header', { class: 'card-head' }, typeBadge(item.type)),
    h('div', { class: 'creds' },
      credRow('Tài khoản', item.identifier),
      item.secret_ref ? credRow('Mật khẩu / ref', item.secret_ref, { secret: true }) : null),
    h('footer', { class: 'card-actions' },
      h('button', { class: 'btn btn-done', disabled: busy, onclick: () => onDone(item.id) }, busy ? 'Đang lưu…' : 'Done')))
}
