import { h } from '../utils/dom.js'
import { generateTOTP } from '../utils/totp.js'
import { copyText } from '../utils/clipboard.js'
import { toast } from './toast.js'

export function createTotpBox() {
  const input = h('input', {
    class: 'input',
    type: 'text',
    placeholder: 'Dán mã Secret 2FA (ví dụ: JBSWY3DPEHPK3PXP)…',
    autocomplete: 'off',
    style: 'flex:1; min-width:180px; font-family:monospace;',
  })

  const clearBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    title: 'Xóa ô nhập',
    onclick: () => {
      input.value = ''
      codeEl.textContent = '------'
      secEl.textContent = ''
      input.focus()
    },
  }, 'Xóa')

  const codeEl = h('strong', {
    style: 'font-size:18px; letter-spacing:3px; font-variant-numeric:tabular-nums; font-family:monospace;',
  }, '------')

  const secEl = h('span', {
    class: 'box-meta',
    style: 'font-variant-numeric:tabular-nums;',
  }, '')

  const copyBtn = h('button', {
    class: 'btn btn-primary btn-xs',
    type: 'button',
    onclick: async () => {
      const code = codeEl.textContent
      if (!/^\d{6}$/.test(code)) {
        toast('Chưa có mã 2FA hợp lệ để sao chép', 'err')
        return
      }
      const ok = await copyText(code)
      toast(ok ? `Đã copy mã ${code}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) {
        copyBtn.textContent = 'Đã copy'
        setTimeout(() => (copyBtn.textContent = 'Copy'), 1200)
      }
    },
  }, 'Copy')

  async function refreshCode() {
    const raw = input.value.trim()
    if (!raw) {
      codeEl.textContent = '------'
      secEl.textContent = ''
      return
    }
    try {
      const { code, remaining } = await generateTOTP(raw)
      codeEl.textContent = code
      secEl.textContent = code === '------' ? 'Key không hợp lệ' : `(${remaining}s)`
    } catch {
      codeEl.textContent = '------'
      secEl.textContent = 'Lỗi mã'
    }
  }

  input.addEventListener('input', refreshCode)
  const timer = setInterval(refreshCode, 1000)

  const root = h('section', { class: 'work-box', style: 'margin-bottom:10px;' },
    h('div', { class: 'box-head box-head-static' },
      h('div', { class: 'box-head-left' },
        h('h3', { class: 'box-title' }, 'Lấy mã Auth (2FA)'),
        secEl,
      ),
      h('div', { class: 'col-actions' }, clearBtn),
    ),
    h('div', { class: 'box-body', style: 'display:flex; flex-direction:column; gap:8px;' },
      h('div', { style: 'display:flex; gap:6px; align-items:center;' }, input),
      h('div', { style: 'display:flex; align-items:center; justify-content:space-between; gap:8px;' },
        codeEl,
        copyBtn,
      ),
    ),
  )

  return {
    root,
    setSecret(secret) {
      input.value = secret || ''
      refreshCode()
    },
    destroy: () => clearInterval(timer),
  }
}
