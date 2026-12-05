import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { typeBadge } from './badges.js'
import { toast } from './toast.js'

const MASK = '••••••'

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

// Thẻ gọn: hỗ trợ kho chung, cá nhân sẵn sàng, và cá nhân đang đếm ngược
export function accountCard(item, { busy, onDone, onReportError, onDelete, cooldownText }) {
  const isAlias = item.type === 'alias'
  const badge = item.type
    ? (isAlias ? h('span', { class: 'badge' }, 'Cá nhân') : typeBadge(item.type))
    : h('span', { class: 'badge' }, 'Cá nhân')

  const rows = []

  if (item.identifier) {
    rows.push(
      h('div', { class: 'line' },
        badge,
        h('span', { class: 'val', title: item.identifier }, item.identifier),
        copyBtn(item.identifier, isAlias ? 'tên gợi nhớ' : 'tài khoản')),
    )
  }

  if (item.secret_ref) {
    let shown = false
    const text = h('span', { class: 'val' }, MASK)
    const toggle = h('button', {
      class: 'btn btn-ghost btn-xs', type: 'button',
      onclick: () => { shown = !shown; text.textContent = shown ? item.secret_ref : MASK; toggle.textContent = shown ? 'Ẩn' : 'Hiện' },
    }, 'Hiện')
    rows.push(
      h('div', { class: 'line' },
        rows.length === 0 ? badge : null,
        h('span', { class: 'lbl', title: 'Mật khẩu / ref' }, 'MK'),
        text,
        toggle,
        copyBtn(item.secret_ref, 'mật khẩu')),
    )
  }

  const isCooling = Boolean(cooldownText)
  const canReportError = item.type === 'gmail' && typeof onReportError === 'function' && !isCooling

  const actions = [
    h('button', {
      class: `btn ${isCooling ? 'btn-ghost' : 'btn-primary'} acc-done`,
      type: 'button',
      disabled: busy || isCooling,
      onclick: () => !isCooling && onDone(item.id),
    }, isCooling ? `⏳ Còn ${cooldownText}` : (busy ? 'Đang lưu…' : 'Done')),
  ]

  if (canReportError) {
    actions.push(
      h('button', {
        class: 'btn btn-xs acc-report-err',
        type: 'button',
        disabled: busy,
        title: 'Báo lỗi mail này cho Admin và tạm khóa',
        style: 'margin-left:auto;background:#fef3c7;color:#b45309;border:1px solid #f59e0b;font-weight:600;',
        onclick: () => onReportError(item),
      }, '⚠ Lỗi'),
    )
  }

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

  return h('article', { class: `acc ${isCooling ? 'acc-cooling' : ''}` },
    h('div', { class: 'acc-info' }, ...rows),
    h('div', { class: 'acc-actions', style: 'display:flex;align-items:center;gap:8px;' }, ...actions))
}
