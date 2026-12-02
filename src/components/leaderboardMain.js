import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { getMainUrl, getMain } from '../services/leaderboard.js'
import { POLL } from '../config/constants.js'
import { rankList } from './rankList.js'

// BXH chính (giữa): lấy từ API của web khác. URL do admin đặt trong tab Cài đặt.
export function mountLeaderboardMain(el) {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Đang tải…'))
  el.append(h('h2', { class: 'col-title' }, 'BXH Weyoung 2026'), body)

  const show = (node) => body.replaceChildren(node)

  async function load() {
    const url = await getMainUrl()
    if (!url) return show(h('p', { class: 'muted' }, 'Bảng xếp hạng chính sẽ hiện ở đây khi được kết nối.'))
    try {
      const rows = await getMain(url)
      show(rows.length ? rankList(rows) : h('p', { class: 'muted' }, 'Chưa có dữ liệu xếp hạng.'))
    } catch {
      show(h('p', { class: 'muted' }, 'Chưa tải được bảng xếp hạng, sẽ thử lại sau.'))
    }
  }

  return poll(el, load, POLL.main)
}
