// Khóa cổng truy cập: ưu tiên biến môi trường VITE_GATE_KEY trên Vercel, mặc định 'bangtin2026'
const GATE_KEY = import.meta.env.VITE_GATE_KEY || '20MSweyoung26'
const gateParams = new URLSearchParams(window.location.search)

if (gateParams.get('key') === GATE_KEY) {
  sessionStorage.setItem('board_gate_verified', '1')
  // Xóa ngay ?key=... khỏi thanh địa chỉ trình duyệt
  const cleanUrl = window.location.pathname + window.location.hash
  window.history.replaceState({}, '', cleanUrl)
}

if (sessionStorage.getItem('board_gate_verified') !== '1') {
  document.body.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f8fafc;padding:24px;">
      <div style="max-width:400px;background:#fff;padding:28px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.08);text-align:center;">
        <h2 style="margin:0 0 8px;color:#1e293b;font-size:18px;">Liên kết truy cập không hợp lệ</h2>
        <p style="margin:0;color:#64748b;font-size:14px;line-height:1.5;">
          Vui lòng mở trang thông qua nút truy cập trong email được cấp.
        </p>
      </div>
    </div>
  `
  throw new Error('Access gate blocked')
}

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
import { restore, logout } from './services/auth.js'
import { ROLES, TEAM_UI } from './config/constants.js'
import { renderLogin } from './pages/login.js'
import { renderMember } from './pages/member.js'
import { renderAdmin } from './pages/admin.js'
import { renderLeader } from './pages/leader.js'
import { h } from './utils/dom.js'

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
}

restore().then(show)
