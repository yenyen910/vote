import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountTabs } from '../components/tabs.js'
import { renderAccountsTab } from '../components/admin/accountsTab.js'
import { renderMembersTab } from '../components/admin/membersTab.js'
import { renderSettingsTab } from '../components/admin/settingsTab.js'
import { renderStormPanel } from '../components/admin/stormPanel.js'
import { mountStormBanner } from '../components/stormBanner.js'
import { toast } from '../components/toast.js'
import { getSession } from '../services/session.js'

// Tab "Việc của tôi" dành cho Admin: hiển thị Banner Bão Vote phía trên khu vực nhận/trả acc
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

// Tab "Bão Vote": cấu hình lịch Bão, chốt trần và điều chỉnh chế độ đóng băng
function renderStormTab(container, user) {
  const adminCode = user?.code || getSession()?.code || ''
  renderStormPanel(container, {
    adminCode,
    onToast: (msg, type) => {
      const kind = type === 'error' ? 'err' : 'ok'
      toast(msg, kind)
    },
  })
}

// Admin = mọi thứ của member + Kho tài khoản + Bão Vote. Thành viên và Cài đặt nằm trong menu bấm vào tài khoản.
export function renderAdmin(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout, [
    { label: 'Thành viên', onClick: () => tabs.open('members') },
    { label: 'Cài đặt', onClick: () => tabs.open('settings') },
  ])

  const tabs = mountTabs(main, [
    { id: 'work', label: 'Việc của tôi', render: renderAdminWorkTab },
    { id: 'accounts', label: 'Kho tài khoản', render: renderAccountsTab },
    { id: 'storm', label: '⚡ Bão Vote', render: renderStormTab },
    { id: 'members', label: 'Thành viên', render: renderMembersTab, hidden: true },
    { id: 'settings', label: 'Cài đặt', render: renderSettingsTab, hidden: true },
  ], user)

  return tabs.stop
}
