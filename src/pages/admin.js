import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { renderAccountsTab } from '../components/admin/accountsTab.js'
import { renderDirectedAccountsTab } from '../components/admin/directedAccountsTab.js'
import { renderMembersTab } from '../components/admin/membersTab.js'
import { renderSettingsTab } from '../components/admin/settingsTab.js'
import { renderStormPanel } from '../components/admin/stormPanel.js'
import { toast } from '../components/toast.js'
import { TEAM_UI } from '../config/constants.js'
import { renderTeamsTab } from '../components/admin/teamsTab.js'
import { renderSubgroupsTab } from '../components/subgroupsTab.js'
import { renderReviewTab } from '../components/reviewTab.js'

// Wrapper cho tab "Bão Vote" — trả về hàm cleanup để hủy realtime listener khi rời tab
function renderStormTab(container, user) {
  return renderStormPanel(container, {
    adminCode: user.code,
    onToast: (msg, type) => {
      const kind = type === 'error' ? 'err' : 'ok'
      toast(msg, kind)
    },
  })
}

// Admin = mọi thứ của member + Kho tài khoản + Kho Acc Chỉ Định + Quản lý Team/Subgroup/KPI + Rà soát vote + Bão Vote.
export function renderAdmin(root, user, onLogout) {
  const { main, cleanup } = renderShell(root, user, onLogout, [
    { label: 'Thành viên', onClick: () => tabs.open('members') },
    { label: 'Cài đặt', onClick: () => tabs.open('settings') },
  ])
  const tabs = mountTabs(main, [
    { id: 'work', label: 'Việc của tôi', render: renderMemberArea },
    { id: 'accounts', label: 'Kho tài khoản', render: renderAccountsTab },
    { id: 'directed', label: 'Kho Acc Chỉ Định', render: renderDirectedAccountsTab },
    ...(TEAM_UI ? [
      { id: 'teams', label: 'Quản lý Team', render: renderTeamsTab },
      { id: 'subgroups', label: 'Nhóm nhỏ & KPI', render: renderSubgroupsTab },
      { id: 'review', label: 'Rà soát vote', render: renderReviewTab },
    ] : []),
    { id: 'storm', label: ' Bão Vote', render: renderStormTab },
    { id: 'members', label: 'Thành viên', render: renderMembersTab, hidden: true },
    { id: 'settings', label: 'Cài đặt', render: renderSettingsTab, hidden: true },
  ], user)

  return () => {
    tabs.stop?.()
    cleanup?.()
  }
}