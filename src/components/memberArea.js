import { h } from '../utils/dom.js'
import { mountLeaderboardMini } from './leaderboardMini.js'
import { mountLeaderboardMain } from './leaderboardMain.js'
import { mountAccountList } from './accountList.js'

// Khu làm việc: BXH nhỏ (trái) | BXH chính (giữa) | Tài khoản (phải). Member, Reviewer, Leader và Admin dùng chung.
export function renderMemberArea(container) {
  const mini = h('aside', { class: 'col col-mini' })
  const main = h('section', { class: 'col col-main col-main--weyoung' })
  const accounts = h('section', { class: 'col col-content' })
  container.append(h('div', { class: 'layout' }, mini, main, accounts))

  const stops = [mountLeaderboardMini(mini), mountLeaderboardMain(main), mountAccountList(accounts)]
  return () => stops.forEach((s) => s())
}
