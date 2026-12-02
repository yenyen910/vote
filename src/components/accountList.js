import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { getMyAccounts, startSession, stopSession, completeAccount } from '../services/member.js'
import { onAccountsChanged } from '../services/realtime.js'
import { PER_MEMBER, POLL, EVENTS, USE_REALTIME } from '../config/constants.js'
import { accountCard } from './accountCard.js'
import { createPersonalSection } from './personalAccounts.js'
import { toast } from './toast.js'

// Cột tài khoản của tôi: 2 khung (Cá nhân & Chung) tự động đảo vị trí ưu tiên.
export function mountAccountList(el) {
  const count = h('span', { class: 'box-meta' })
  const startBtn = h('button', { class: 'btn btn-primary btn-xs', type: 'button', onclick: handleStart }, '▶ Bắt đầu')
  const stopBtn = h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onclick: handleStop }, '⏹ Dừng')
  const sharedList = h('div', { class: 'cards' })

  const sharedBox = h('section', { class: 'work-box work-box-shared' },
    h('div', { class: 'box-head box-head-static' },
      h('div', { class: 'box-head-left' }, h('h3', { class: 'box-title' }, 'Khung chung'), count),
      h('div', { class: 'col-actions' }, startBtn, stopBtn),
    ),
    h('div', { class: 'box-body' }, sharedList),
  )

  const layout = h('div', { class: 'work-boxes' })

  let state = null
  let error = ''
  let jitter
  let toggling = false
  let prevHasReadyPersonal = null
  const busy = new Set()

  const personal = createPersonalSection({
    onStateChange: (nextState) => {
      if (nextState) state = nextState
      render()
    },
  })

  el.append(
    h('header', { class: 'col-head' }, h('h2', { class: 'col-title' }, 'Tài khoản của bạn')),
    layout,
  )

  function render() {
    const isActive = Boolean(state?.is_active)
    const items = state?.accounts || []

    startBtn.disabled = toggling || isActive
    stopBtn.disabled = toggling || !isActive

    if (!state) {
      count.textContent = ''
      sharedList.replaceChildren(error
        ? h('div', { class: 'notice notice-err' }, error, h('button', { class: 'btn btn-ghost btn-sm', onclick: load }, 'Thử lại'))
        : h('p', { class: 'muted' }, 'Đang tải…'))
      layout.replaceChildren(sharedBox, personal.root)
      return
    }

    const hasReadyPersonal = personal.render(state)

    // Nếu đang Bắt đầu và có acc cá nhân vừa hết cooldown (chuyển từ false -> true) -> gọi load() để đồng bộ
    if (isActive && prevHasReadyPersonal === false && hasReadyPersonal === true) {
      load()
    }
    prevHasReadyPersonal = hasReadyPersonal

    // Đảo vị trí 2 khung: có acc cá nhân sẵn sàng -> Khung Cá nhân lên trên; ngược lại -> Khung Chung lên trên
    if (hasReadyPersonal) {
      layout.replaceChildren(personal.root, sharedBox)
    } else {
      layout.replaceChildren(sharedBox, personal.root)
    }

    if (!isActive) {
      count.textContent = '(Đang dừng)'
      sharedList.replaceChildren(
        h('p', { class: 'notice' }, 'Đang tạm dừng nhận tài khoản từ kho chung. Bấm "Bắt đầu" để nhận việc.'),
      )
      return
    }

    if (hasReadyPersonal) {
      count.textContent = '(Chờ cá nhân)'
      sharedList.replaceChildren(
        h('p', { class: 'notice' }, 'Đang ưu tiên hoàn thành tài khoản cá nhân ở khung trên…'),
      )
      return
    }

    count.textContent = `(${items.length}/${PER_MEMBER})`
    const nodes = items.map((it) => accountCard(it, { busy: busy.has(it.id), onDone: done }))
    if (items.length < PER_MEMBER) {
      nodes.push(h('p', { class: 'notice' }, items.length
        ? `Đang có ${items.length}/${PER_MEMBER} tài khoản. Kho tạm hết, tài khoản mới sẽ tự hiện khi có.`
        : 'Chưa có tài khoản để giao. Tài khoản mới sẽ tự hiện khi admin thêm hoặc hết thời gian đếm ngược.'))
    }
    sharedList.replaceChildren(...nodes)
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
      document.dispatchEvent(new CustomEvent(EVENTS.DONE))
    } catch (e) {
      toast(e.message, 'err')
    }
    busy.delete(id)
    render()
  }

  render()

  // Cập nhật đồng hồ đếm ngược mỗi 1 giây khi member có acc cá nhân đang cooldown
  const ticker = setInterval(() => {
    if (state?.personal_accounts?.length) render()
  }, 1000)

  const stops = [
    () => clearInterval(ticker),
    poll(el, load, () => {
      if (!state || !state.is_active) return POLL.accounts
      const items = state.accounts || []
      return (!state.has_ready_personal && items.length < PER_MEMBER) ? POLL.accountsShort : POLL.accounts
    }),
  ]
  if (USE_REALTIME) {
    stops.push(onAccountsChanged(() => { clearTimeout(jitter); jitter = setTimeout(load, Math.random() * 5000) }))
  }
  return () => { clearTimeout(jitter); stops.forEach((s) => s()) }
}
