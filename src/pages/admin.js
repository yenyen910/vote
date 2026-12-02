import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { renderAccountsTab } from '../components/admin/accountsTab.js'
import { renderMembersTab } from '../components/admin/membersTab.js'
import { renderSettingsTab } from '../components/admin/settingsTab.js'

// Admin = mọi thứ của member + Kho tài khoản. Thành viên và Cài đặt nằm trong menu bấm vào tài khoản.
export function renderAdmin(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout, [
    { label: 'Thành viên', onClick: () => tabs.open('members') },
    { label: 'Cài đặt', onClick: () => tabs.open('settings') },
  ])
  const tabs = mountTabs(main, [
    { id: 'work', label: 'Việc của tôi', render: renderMemberArea },
    { id: 'accounts', label: 'Kho tài khoản', render: renderAccountsTab },
    { id: 'members', label: 'Thành viên', render: renderMembersTab, hidden: true },
    { id: 'settings', label: 'Cài đặt', render: renderSettingsTab, hidden: true },
  ], user)
  return tabs.stop
}
