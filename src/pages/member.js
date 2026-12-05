import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { renderReviewTab } from '../components/reviewTab.js'

export function renderMember(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  const canReview = Boolean(user.is_reviewer || user.role === 'reviewer')

  if (!canReview) {
    return renderMemberArea(main, user)
  }

  const tabs = mountTabs(
    main,
    [
      { id: 'work', label: 'Việc của tôi', render: renderMemberArea },
      { id: 'review', label: 'Rà soát vote', render: renderReviewTab },
    ],
    user
  )
  return tabs.stop
}
