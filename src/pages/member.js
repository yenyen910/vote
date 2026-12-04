import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountStormBanner } from '../components/stormBanner.js'
import { mountTabs } from '../components/tabs.js'
import { renderReviewTab } from '../components/reviewTab.js'

function renderWorkTab(container, user) {
  const stormMount = document.createElement('div')
  container.appendChild(stormMount)

  const memberMount = document.createElement('div')
  container.appendChild(memberMount)

  const stopStormBanner = mountStormBanner(stormMount)
  const stopMemberArea = renderMemberArea(memberMount, user)

  return () => {
    if (typeof stopStormBanner === 'function') stopStormBanner()
    if (typeof stopMemberArea === 'function') stopMemberArea()
  }
}

export function renderMember(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  const canReview = Boolean(user.is_reviewer || user.role === 'reviewer')

  if (!canReview) {
    return renderWorkTab(main, user)
  }

  const tabs = mountTabs(
    main,
    [
      { id: 'work', label: 'Việc của tôi', render: renderWorkTab },
      { id: 'review', label: '✓ Rà soát vote', render: renderReviewTab },
    ],
    user
  )
  return tabs.stop
}
