import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { getMyAccounts, startSession, stopSession, completeAccount } from '../services/member.js'
import { onAccountsChanged } from '../services/realtime.js'
import { PER_MEMBER, POLL, EVENTS, USE_REALTIME } from '../config/constants.js'
import { accountCard } from './accountCard.js'
import { createPersonalSection } from './personalAccounts.js'
import { toast } from './toast.js'

// Cột tài khoản của tôi: hỗ trợ Bắt đầu / Dừng + ưu tiên kho cá nhân. Trả về hàm dọn dẹp.
export function mountAccountList(el) {
  const count = h('span', { class: 'count' })
  const startBtn = h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: handleStart }, 'Bắt đầu')
  const stopBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: handleStop }, 'Dừng')
  const list = h('div', { class: 'cards' })

  let state = null
  let error = ''
  let jitter
  let toggling = false
  const busy = new Set()

  const personal = createPersonalSection({
    onStateChange: (nextState) => {
      if (nextState) state = nextState
      render()
    },
  })

  el.append(
    h('header', { class: 'col-head' },
      h('h2', { class: 'col-title' }, 'Tài khoản của bạn'),
      count,
      h('div', { class: 'col-actions' }, personal.toggleBtn, startBtn, stopBtn),
    ),
    personal.formWrap,
    personal.sectionWrap,
    list,
  )

  function render() {
    const isActive = Boolean(state?.is_active)
    const items = state?.accounts || []
    const readyPersonalCount = (state?.personal_accounts || []).filter((it) => it.is_ready).length

    startBtn.disabled = toggling || isActive
    stopBtn.disabled = toggling || !isActive

    if (!state) {
      count.textContent = ''
      personal.render(null)
      list.replaceChildren(error
        ? h('div', { class: 'notice notice-err' }, error, h('button', { class: 'btn btn-ghost btn-sm', onclick: load }, 'Thử lại'))
        : h('p', { class: 'muted' }, 'Đang tải…'))
      return
    }

    // Cập nhật khối cá nhân (tự ẩn nếu không có hoặc tất cả đang đếm ngược)
    personal.render(state)

    // Chưa bấm Bắt đầu (đang Dừng)
    if (!isActive) {
      count.textContent = readyPersonalCount ? `Cá nhân: ${readyPersonalCount}` : 'Đang dừng'
      list.replaceChildren(
        h('p', { class: 'notice' }, 'Đang tạm dừng nhận tài khoản từ kho chung. Bấm "Bắt đầu" để nhận việc.'),
      )
      return
    }

    // Đang Bắt đầu nhưng ưu tiên làm hết các mục cá nhân đang sẵn sàng trước
    if (state.has_ready_personal) {
      count.textContent = `Cá nhân: ${readyPersonalCount}`
      list.replaceChildren()
      return
    }

    // Không có mục cá nhân sẵn sàng -> hiển thị danh sách kho chung như bình thường
    count.textContent = `${items.length}/${PER_MEMBER}`
    const nodes = items.map((it) => accountCard(it, { busy: busy.has(it.id), onDone: done }))
    if (items.length < PER_MEMBER) {
      nodes.push(h('p', { class: 'notice' }, items.length
        ? `Đang có ${items.length}/${PER_MEMBER} tài khoản. Kho tạm hết, tài khoản mới sẽ tự hiện khi có.`
        : 'Chưa có tài khoản để giao. Tài khoản mới sẽ tự hiện khi admin thêm hoặc hết thời gian đếm ngược.'))
    }
    list.replaceChildren(...nodes)
  }

  async function load() {
    try {
      state = await getMyAccounts()
      error = ''
    } catch (e) {
      if (!state) error = e.message
    }
    render()
  }

  async function handleStart() {
    if (toggling) return
    toggling = true
    render()
    try {
      state = await startSession()
      error = ''
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      toggling = false
      render()
    }
  }

  async function handleStop() {
    if (toggling) return
    toggling = true
    render()
    try {
      state = await stopSession()
      toast('Đã dừng và trả tài khoản về kho chung', 'ok')
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      toggling = false
      render()
    }
  }

  async function done(id) {
    busy.add(id)
    render()
    try {
      state = await completeAccount(id)
      document.dispatchEvent(new CustomEvent(EVENTS.DONE)) // báo BXH nhỏ tải lại
    } catch (e) {
      toast(e.message, 'err')
    }
    busy.delete(id)
    render()
  }

  render()
  const stops = [
    poll(el, load, () => {
      if (!state || !state.is_active) return POLL.accounts
      const items = state.accounts || []
      return (!state.has_ready_personal && items.length < PER_MEMBER) ? POLL.accountsShort : POLL.accounts
    }),
  ]
  if (USE_REALTIME) {
    // Rải ngẫu nhiên 0-5s để 500 người không tải lại cùng một lúc
    stops.push(onAccountsChanged(() => { clearTimeout(jitter); jitter = setTimeout(load, Math.random() * 5000) }))
  }
  return () => { clearTimeout(jitter); stops.forEach((s) => s()) }
}
