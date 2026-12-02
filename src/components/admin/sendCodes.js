import { h } from '../../utils/dom.js'
import { sendCodes } from '../../services/mail.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'

// Gửi mã đăng nhập qua email cho danh sách users [{id, name, email}]; onFinish() để tải lại bảng
export function sendCodesFlow(users, onFinish) {
  const targets = users.filter((u) => u.email)
  if (!targets.length) return toast('Không có ai có email để gửi', 'err')
  const skipped = users.length - targets.length

  const status = h('p', {}, `Gửi mã Cổ Đông tới ${targets.length} người${skipped ? ` (bỏ qua ${skipped} người chưa có email)` : ''}.`)
  const body = h('div', {}, status, h('p', { class: 'muted' }, 'Mỗi email gồm tên và mã tham gia đại hội của người nhận.'))
  const close = h('button', { class: 'btn btn-ghost', onclick: () => d.close() }, 'Đóng')
  const go = h('button', { class: 'btn btn-primary', onclick: run }, 'Bắt đầu gửi')
  const d = openDialog('Gửi mã qua email', body, [close, go])
  d.el.addEventListener('close', () => onFinish?.())

  async function run() {
    go.disabled = true; close.disabled = true
    try {
      const results = await sendCodes(targets.map((u) => u.id), (done, total) => { status.textContent = `Đã xử lý ${done}/${total}…` })
      const failed = results.filter((r) => r.status !== 'sent')
      const names = new Map(targets.map((u) => [u.id, u.name]))
      status.textContent = `Đã gửi ${results.length - failed.length}/${results.length} email.`
      if (failed.length) body.append(h('ul', {}, failed.map((r) => h('li', {}, `${names.get(r.id)}: ${r.error}`))))
    } catch (e) { status.textContent = e.message }
    go.remove(); close.disabled = false
  }
}
