import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { generateTOTP } from '../utils/totp.js'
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

  // Khối 2FA thu gọn nằm ngay dưới hàng MK, căn lề phải
  let expanded2FA = false
  const secretInput = h('input', {
    class: 'input',
    type: 'text',
    placeholder: 'Dán Secret 2FA (hoặc otpauth://)…',
    autocomplete: 'off',
    style: 'flex:1;min-width:0;height:30px;font-size:12px;font-family:monospace;padding:0 8px;',
  })
  const otpCodeEl = h('strong', {
    style: 'font-size:15px;letter-spacing:2px;font-variant-numeric:tabular-nums;font-family:monospace;',
  }, '------')
  const otpSecEl = h('span', {
    class: 'box-meta',
    style: 'font-size:12px;font-variant-numeric:tabular-nums;',
  }, '')
  const copyOtpBtn = h('button', {
    class: 'btn btn-outline btn-xs',
    type: 'button',
    onclick: async () => {
      const code = otpCodeEl.textContent
      if (!/^\d{6,}$/.test(code)) {
        toast('Chưa có mã 2FA hợp lệ', 'err')
        return
      }
      const ok = await copyText(code)
      toast(ok ? `Đã sao chép mã ${code}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) {
        copyOtpBtn.textContent = 'Đã chép'
        setTimeout(() => (copyOtpBtn.textContent = 'Copy'), 1500)
      }
    },
  }, 'Copy')
  const clearOtpBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    onclick: () => {
      secretInput.value = ''
      otpCodeEl.textContent = '------'
      otpSecEl.textContent = ''
      secretInput.focus()
    },
  }, 'Xóa')

  async function refreshOtp() {
    if (!expanded2FA) return
    const raw = secretInput.value.trim()
    if (!raw) {
      otpCodeEl.textContent = '------'
      otpSecEl.textContent = ''
      return
    }
    try {
      const { code, remaining } = await generateTOTP(raw)
      otpCodeEl.textContent = code
      otpSecEl.textContent = code === '------' ? 'Key lỗi' : `(${remaining}s)`
    } catch {
      otpCodeEl.textContent = '------'
      otpSecEl.textContent = 'Lỗi'
    }
  }

  secretInput.addEventListener('input', refreshOtp)
  const otpTimer = setInterval(refreshOtp, 1000)

  const panel2FA = h('div', {
    style: 'display:none;flex-direction:column;gap:6px;margin-top:6px;padding:8px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;',
  },
    h('div', { style: 'display:flex;align-items:center;gap:6px;' }, secretInput, clearOtpBtn),
    h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' },
      h('div', { style: 'display:flex;align-items:center;gap:6px;' }, otpCodeEl, otpSecEl),
      copyOtpBtn,
    ),
  )

  const toggle2FABtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    onclick: () => {
      expanded2FA = !expanded2FA
      panel2FA.style.display = expanded2FA ? 'flex' : 'none'
      toggle2FABtn.textContent = expanded2FA ? '🔐 2FA ▴' : '🔐 2FA ▾'
      if (expanded2FA) {
        refreshOtp()
        secretInput.focus()
      }
    },
  }, '🔐 2FA ▾')

  rows.push(
    h('div', { class: 'line', style: 'justify-content:flex-end;' }, toggle2FABtn),
    panel2FA,
  )

  const isCooling = Boolean(cooldownText)
  const canReportError = item.type === 'gmail' && typeof onReportError === 'function' && !isCooling

  const baseBtnStyle = 'height:38px;padding:0 16px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;line-height:1;font-size:14px;font-weight:600;border-radius:8px;'

  const actions = [
    h('button', {
      class: `btn ${isCooling ? 'btn-ghost' : 'btn-primary'} acc-done`,
      type: 'button',
      disabled: busy || isCooling,
      style: `${baseBtnStyle}flex:1;`,
      onclick: () => {
        clearInterval(otpTimer)
        if (!isCooling) onDone(item.id)
      },
    }, isCooling ? `⏳ Còn ${cooldownText}` : (busy ? 'Đang lưu…' : 'Done')),
  ]

  if (canReportError) {
    actions.push(
      h('button', {
        class: 'btn acc-report-err',
        type: 'button',
        disabled: busy,
        title: 'Báo lỗi mail này cho Admin và tạm khóa',
        style: `${baseBtnStyle}flex:0 0 auto;min-width:96px;background:#c83737;color:#ffffff;border:none;`,
        onclick: () => {
          clearInterval(otpTimer)
          onReportError(item)
        },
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
        onclick: () => {
          clearInterval(otpTimer)
          onDelete(item.id)
        },
      }, 'Xóa'),
    )
  }

  return h('article', { class: `acc ${isCooling ? 'acc-cooling' : ''}` },
    h('div', { class: 'acc-info' }, ...rows),
    h('div', { class: 'acc-actions', style: 'display:flex;align-items:stretch;gap:8px;width:100%;' }, ...actions))
}
