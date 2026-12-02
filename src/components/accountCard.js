import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { typeBadge } from './badges.js'
import { toast } from './toast.js'

const MASK = '••••••'

// Nút Copy nhỏ
function copyBtn(value, what) {
  const btn = h('button', {
    class: 'btn btn-outline btn-xs',
    onclick: async () => {
      const ok = await copyText(value)
      toast(ok ? `Đã sao chép ${what}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) { btn.textContent = 'Đã chép'; setTimeout(() => (btn.textContent = 'Copy'), 1500) }
    },
  }, 'Copy')
  return btn
}

// Thẻ gọn: dòng 1 = loại + tài khoản + Copy, dòng 2 = mật khẩu/ref (ẩn mặc định) + Hiện + Copy; Done bên phải
export function accountCard(item, { busy, onDone }) {
  const idRow = h('div', { class: 'line' },
    typeBadge(item.type),
    h('span', { class: 'val', title: item.identifier }, item.identifier),
    copyBtn(item.identifier, 'tài khoản'))

  let secretRow = null
  if (item.secret_ref) {
    let shown = false
    const text = h('span', { class: 'val' }, MASK)
    const toggle = h('button', {
      class: 'btn btn-ghost btn-xs', type: 'button',
      onclick: () => { shown = !shown; text.textContent = shown ? item.secret_ref : MASK; toggle.textContent = shown ? 'Ẩn' : 'Hiện' },
    }, 'Hiện')
    secretRow = h('div', { class: 'line' },
      h('span', { class: 'lbl', title: 'Mật khẩu / ref' }, 'MK'), text, toggle, copyBtn(item.secret_ref, 'mật khẩu'))
  }

  return h('article', { class: 'acc' },
    h('div', { class: 'acc-info' }, idRow, secretRow),
    h('button', { class: 'btn btn-done acc-done', disabled: busy, onclick: () => onDone(item.id) }, busy ? 'Đang lưu…' : 'Done'))
}
