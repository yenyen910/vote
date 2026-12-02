import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { typeBadge } from './badges.js'
import { toast } from './toast.js'

const MASK = '••••••'

// Nút Copy nhỏ
function copyBtn(value, what) {
  const btn = h('button', {
    class: 'btn btn-outline btn-xs',
    type: 'button',
    onclick: async () => {
      const ok = await copyText(value)
      toast(ok ? `Đã sao chép ${what}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) { btn.textContent = 'Đã chép'; setTimeout(() => (btn.textContent = 'Copy'), 1500) }
    },
  }, 'Copy')
  return btn
}

// Thẻ gọn: hỗ trợ cả nick kho tổng lẫn nội dung cá nhân (đầy đủ hoặc tên gợi nhớ)
export function accountCard(item, { busy, onDone, onDelete }) {
  const isAlias = item.type === 'alias'
  const badge = isAlias
    ? h('span', { class: 'badge' }, 'Cá nhân')
    : typeBadge(item.type)

  const idRow = h('div', { class: 'line' },
    badge,
    h('span', { class: 'val', title: item.identifier }, item.identifier),
    copyBtn(item.identifier, isAlias ? 'tên gợi nhớ' : 'tài khoản'))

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

  const actions = [
    h('button', {
      class: 'btn btn-done acc-done',
      type: 'button',
      disabled: busy,
      onclick: () => onDone(item.id),
    }, busy ? 'Đang lưu…' : 'Done'),
  ]

  if (onDelete) {
    actions.push(
      h('button', {
        class: 'btn btn-ghost btn-xs',
        type: 'button',
        disabled: busy,
        title: 'Xóa mục cá nhân này',
        onclick: () => onDelete(item.id),
      }, 'Xóa'),
    )
  }

  return h('article', { class: 'acc' },
    h('div', { class: 'acc-info' }, idRow, secretRow),
    h('div', { class: 'acc-actions' }, ...actions))
}
