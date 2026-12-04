import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { renderAccountsTab } from '../components/admin/accountsTab.js'
import { renderMembersTab } from '../components/admin/membersTab.js'
import { renderSettingsTab } from '../components/admin/settingsTab.js'
import { renderStormPanel } from '../components/admin/stormPanel.js'
import { mountStormBanner } from '../components/stormBanner.js'
import { toast } from '../components/toast.js'
import { TEAM_UI } from '../config/constants.js'
import { renderTeamsTab } from '../components/admin/teamsTab.js'
import { renderSubgroupsTab } from '../components/subgroupsTab.js'
import { renderReviewTab } from '../components/reviewTab.js'
import { renderShell } from '../components/shell.js'
// Wrapper cho tab "Việc của tôi" của Admin có kèm Banner Bão Vote
function renderAdminWorkTab(container, user) {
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

// Wrapper cho tab "Bão Vote"
function renderStormTab(container, user) {
  renderStormPanel(container, {
    adminCode: user.code,
    onToast: (msg, type) => {
      const kind = type === 'error' ? 'err' : 'ok'
      toast(msg, kind)
    },
  })
}

// Admin = mọi thứ của member + Kho tài khoản + Quản lý Team/Subgroup/KPI + Rà soát vote + Bão Vote.
export function renderAdmin(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout, [
    { label: 'Thành viên', onClick: () => tabs.open('members') },
    { label: 'Cài đặt', onClick: () => tabs.open('settings') },
  ])
  const tabs = mountTabs(main, [
    { id: 'work', label: 'Việc của tôi', render: renderAdminWorkTab },
    { id: 'accounts', label: 'Kho tài khoản', render: renderAccountsTab },
    ...(TEAM_UI ? [
      { id: 'teams', label: 'Quản lý Team', render: renderTeamsTab },
      { id: 'subgroups', label: 'Nhóm nhỏ & KPI', render: renderSubgroupsTab },
      { id: 'review', label: '✓ Rà soát vote', render: renderReviewTab },
    ] : []),
    { id: 'storm', label: '⚡ Bão Vote', render: renderStormTab },
    { id: 'members', label: 'Thành viên', render: renderMembersTab, hidden: true },
    { id: 'settings', label: 'Cài đặt', render: renderSettingsTab, hidden: true },
  ], user)
  return tabs.stop
}
