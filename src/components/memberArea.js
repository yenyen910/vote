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

  let directedCtrl = null

  function placeDirectedBox(directedEl, state) {
    if (!directedEl || !state?.visible) return
    const workBoxes = accounts.querySelector('.work-boxes')
    const sharedBox = accounts.querySelector('.work-box-shared')

    if (state.allCooldownOver5Min) {
      // Tất cả acc chỉ định cooldown > 5 phút -> thu gọn Acc Chỉ Định và đẩy Khung chung lên trên
      if (workBoxes && sharedBox) {
        workBoxes.prepend(sharedBox)
        const totalBox = workBoxes.querySelector('[data-total-box]')
        if (totalBox) {
          totalBox.insertAdjacentElement('afterend', directedEl)
        } else {
          sharedBox.insertAdjacentElement('afterend', directedEl)
        }
      } else {
        accounts.append(directedEl)
      }
    } else if (state.hasAvailable) {
      // Có acc chỉ định khả dụng -> đưa Acc Chỉ Định lên đầu
      if (workBoxes) {
        workBoxes.prepend(directedEl)
      } else {
        accounts.prepend(directedEl)
      }
    } else if (workBoxes && sharedBox) {
      workBoxes.prepend(sharedBox)
      sharedBox.insertAdjacentElement('afterend', directedEl)
    }
  }

  const stopAccountList = mountAccountList(accounts, {
    onCommonDone: async () => {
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