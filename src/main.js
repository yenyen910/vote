import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/login.css'
import './styles/shell.css'
import './styles/accounts.css'
import './styles/leaderboard.css'
import './styles/admin.css'
import './styles/storm.css';
import { restore, logout } from './services/auth.js'
import { ROLES } from './config/constants.js'
import { renderLogin } from './pages/login.js'
import { renderMember } from './pages/member.js'
import { renderAdmin } from './pages/admin.js'

const app = document.getElementById('app')
let stop = null // hàm dọn dẹp của trang hiện tại (dừng polling, realtime)

function show(user) {
  stop?.(); stop = null
  app.replaceChildren()
  if (!user) return renderLogin(app, show)
  const page = user.role === ROLES.ADMIN ? renderAdmin : renderMember
  stop = page(app, user, () => { logout(); show(null) })
}

restore().then(show)
