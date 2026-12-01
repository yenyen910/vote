import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { getMyAccounts, completeAccount } from '../services/member.js'
import { onAccountsChanged } from '../services/realtime.js'
import { PER_MEMBER, POLL, EVENTS, USE_REALTIME } from '../config/constants.js'
import { accountCard } from './accountCard.js'
import { toast } from './toast.js'

// Cột tài khoản của tôi: luôn hiện đủ 3 account (nếu kho còn). Trả về hàm dọn dẹp.
export function mountAccountList(el) {
  const count = h('span', { class: 'count' })
  const list = h('div', { class: 'cards' })
  el.append(h('header', { class: 'col-head' }, h('h2', { class: 'col-title' }, 'Tài khoản của bạn'), count), list)

  let items = null, error = '', jitter
  const busy = new Set()

  function render() {
    count.textContent = items ? `${items.length}/${PER_MEMBER}` : ''
    if (!items) {
      list.replaceChildren(error
        ? h('div', { class: 'notice notice-err' }, error, h('button', { class: 'btn btn-ghost btn-sm', onclick: load }, 'Thử lại'))
        : h('p', { class: 'muted' }, 'Đang tải…'))
      return
    }
    const nodes = items.map((it) => accountCard(it, { busy: busy.has(it.id), onDone: done }))
    if (items.length < PER_MEMBER) {
      nodes.push(h('p', { class: 'notice' }, items.length
        ? `Đang có ${items.length}/${PER_MEMBER} tài khoản. Kho tạm hết, tài khoản mới sẽ tự hiện khi có.`
        : 'Chưa có tài khoản để giao. Tài khoản mới sẽ tự hiện khi admin thêm hoặc hết thời gian đếm ngược.'))
    }
    list.replaceChildren(...nodes)
  }

  async function load() {
    try { items = await getMyAccounts(); error = '' } catch (e) { if (!items) error = e.message }
    render()
  }

  async function done(id) {
    busy.add(id); render()
    try {
      items = await completeAccount(id)
      document.dispatchEvent(new CustomEvent(EVENTS.DONE)) // báo BXH nhỏ tải lại
    } catch (e) { toast(e.message, 'err') }
    busy.delete(id); render()
  }

  render()
  const stops = [poll(el, load, () => (items && items.length < PER_MEMBER ? POLL.accountsShort : POLL.accounts))]
  if (USE_REALTIME) {
    // Rải ngẫu nhiên 0-5s để 500 người không tải lại cùng một lúc
    stops.push(onAccountsChanged(() => { clearTimeout(jitter); jitter = setTimeout(load, Math.random() * 5000) }))
  }
  return () => { clearTimeout(jitter); stops.forEach((s) => s()) }
}
