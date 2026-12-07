import { h } from '../utils/dom.js'
import { mountLeaderboardMini } from './leaderboardMini.js'
import { mountLeaderboardMain } from './leaderboardMain.js'
import { mountAccountList } from './accountList.js'
import { mountDirectedWorkBox } from './directedWorkBox.js'

// Khu làm việc: BXH nhỏ (trái) | BXH chính (giữa) | Tài khoản (phải). Member, Reviewer, Leader và Admin dùng chung.
export function renderMemberArea(container) {
  const mini = h('aside', { class: 'col col-mini' })
  const main = h('section', { class: 'col col-main col-main--weyoung' })
  const accounts = h('section', { class: 'col col-content' })
  container.append(h('div', { class: 'layout' }, mini, main, accounts))

  // Hàm sắp xếp vị trí `directedEl` theo trạng thái:
  // - Có acc available -> đẩy lên đầu `accounts` (trên khung Chung / Cá nhân)
  // - Cooldown > 5 phút -> đưa xuống sau khung Tổng (nếu có phần tử [data-total-box], nếu không thì cuối `accounts`)
  function placeDirectedBox(directedEl, state) {
    if (!directedEl || !state?.visible) return
    if (state.hasAvailable) {
      accounts.prepend(directedEl)
    } else if (state.shouldCollapseBelowTotal) {
      const totalBox = accounts.querySelector('[data-total-box]')
      if (totalBox && totalBox.parentElement === accounts) {
        totalBox.insertAdjacentElement('afterend', directedEl)
      } else {
        accounts.append(directedEl)
      }
    }
  }

  let directedCtrl = null

  const stopAccountList = mountAccountList(accounts, {
    onCommonDone: async () => {
      // Sau khi bấm Done 1 acc ở khung chung: nếu khung chỉ định có acc available thì tự dừng chạy chung
      const state = await directedCtrl?.refresh(true)
      if (state?.hasAvailable && typeof window.__stopCommonAutoRun === 'function') {
        window.__stopCommonAutoRun()
      }
    },
  })

  directedCtrl = mountDirectedWorkBox(accounts, {
    onStateChange: (state) => {
      placeDirectedBox(directedCtrl?.element, state)
    },
    onDoneAccount: async () => {
      const state = await directedCtrl?.refresh(true)
      if (state?.hasAvailable && typeof window.__stopCommonAutoRun === 'function') {
        window.__stopCommonAutoRun()
      }
    },
  })

  const stops = [
    mountLeaderboardMini(mini),
    mountLeaderboardMain(main),
    stopAccountList,
    () => directedCtrl?.destroy(),
  ]
  return () => stops.forEach((s) => s())
}