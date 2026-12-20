import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/login.css'
import './styles/shell.css'
import './styles/accounts.css'
import './styles/leaderboard.css'
import './styles/admin.css'
import './styles/storm.css'
import './styles/leader.css'
import './styles/dark-theme.css'
import { restore, logout } from './services/auth.js'
import { ROLES, TEAM_UI } from './config/constants.js'
import { renderLogin } from './pages/login.js'
import { renderMember } from './pages/member.js'
import { renderAdmin } from './pages/admin.js'
import { renderLeader } from './pages/leader.js'
import { h } from './utils/dom.js'
import { mountWrappedOverlay } from './components/wrappedOverlay.js'

const app = document.getElementById('app')
let stop = null

function show(user) {
  stop?.(); stop = null
  app.replaceChildren()
  if (!user) return renderLogin(app, show)

  const isMemberOrReviewer = user.role === ROLES.MEMBER || user.role === ROLES.REVIEWER || user.is_reviewer
  const page = user.role === ROLES.ADMIN ? renderAdmin
    : user.role === ROLES.LEADER && TEAM_UI ? renderLeader
    : isMemberOrReviewer ? renderMember
    : null
  if (!page) {
    app.append(h('main', { class: 'page' }, h('p', { class: 'notice' }, 'Vai trò này chưa được bật trên môi trường hiện tại.'),
      h('button', { class: 'btn', onclick: () => { logout(); show(null) } }, 'Đăng xuất')))
    return
  }

  stop = page(app, user, () => { logout(); show(null) })

  const memberKey = user?.id || user?.user_id || user?.email || user?.name || null
  if (memberKey) {
    try {
      mountWrappedOverlay({ ...user, id: memberKey })
    } catch (err) {
      console.error('Lỗi mở Wrapped:', err)
    }
  }
}

restore().then(show) 