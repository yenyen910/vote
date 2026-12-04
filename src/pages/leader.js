import { renderShell } from '../components/appShell.js'
import { renderSubgroupsTab } from '../components/subgroupsTab.js'
import { renderReviewTab } from '../components/reviewTab.js'
// ... giữ nguyên các import cũ khác của leader.js (mountTabs, renderLeaderTeamTab, renderLeaderWorkTab...)

export function renderLeader(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  const tabs = mountTabs(
    main,
    [
      { id: 'team', label: 'Quản lý Team', render: renderLeaderTeamTab },
      { id: 'subgroups', label: 'Nhóm nhỏ & KPI', render: renderSubgroupsTab },
      { id: 'review', label: '✓ Rà soát vote', render: renderReviewTab },
      { id: 'work', label: 'Việc của tôi', render: renderLeaderWorkTab },
    ],
    user
  )
  return tabs.stop
}
