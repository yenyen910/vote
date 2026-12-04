import { renderShell } from '../components/appShell.js'
import { mountTabs } from '../components/tabs.js'
import { renderTeamsTab } from '../components/admin/teamsTab.js'
import { renderSubgroupsTab } from '../components/subgroupsTab.js'
import { renderReviewTab } from '../components/reviewTab.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountStormBanner } from '../components/stormBanner.js'

function renderLeaderWorkTab(container, user) {
  const stormMount = document.createElement('div')
  container.appendChild(stormMount)

  const memberMount = document.createElement('div')
  container.appendChild(memberMount)

  const stopStorm = mountStormBanner(stormMount)
  const stopMember = renderMemberArea(memberMount, user)

  return () => {
    if (typeof stopStorm === 'function') stopStorm()
    if (typeof stopMember === 'function') stopMember()
  }
}

export function renderLeader(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  const tabs = mountTabs(
    main,
    [
      { id: 'team', label: 'Quản lý Team', render: renderTeamsTab },
      { id: 'subgroups', label: 'Nhóm nhỏ & KPI', render: renderSubgroupsTab },
      { id: 'review', label: '✓ Rà soát vote', render: renderReviewTab },
      { id: 'work', label: 'Việc của tôi', render: renderLeaderWorkTab },
    ],
    user
  )
  return tabs.stop
}
