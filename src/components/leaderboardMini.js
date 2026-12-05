import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { getMini } from '../services/leaderboard.js'
import { onBoardChanged } from '../services/realtime.js'
import { POLL, EVENTS } from '../config/constants.js'
import { rankList } from './rankList.js'

// BXH nhỏ (trái): top 10 theo số tài khoản đã done
export function mountLeaderboardMini(el) {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Đang tải…'))
  el.append(h('h2', { class: 'col-title' }, 'Top Cổ Đông chăm chỉ tiêu biểu'), h('p', { class: 'hint' }, 'Theo số vote đã vote'), body)

  async function load() {
    const rows = (await getMini()).map((r) => ({ name: r.name, value: r.done_count, is_me: r.is_me }))
    body.replaceChildren(rows.length ? rankList(rows) : h('p', { class: 'muted' }, 'Chưa ai hoàn thành.'))
  }

  const stop = poll(el, load, POLL.mini)
  const onDone = () => load().catch(() => {})
  const unsubRealtime = onBoardChanged(onDone, ['assignments', 'users'])
  document.addEventListener(EVENTS.DONE, onDone)
  return () => {
    stop()
    unsubRealtime()
    document.removeEventListener(EVENTS.DONE, onDone)
  }
}
