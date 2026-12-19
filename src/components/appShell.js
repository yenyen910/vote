import { h } from '../utils/dom.js'
import { ROLES } from '../config/constants.js'
import { mountStormBanner } from './stormBanner.js'
import { mountActiveMembersHeaderBadge } from './activeMembersHeaderBadge.js'
import { mountThankYouPopup } from './thankYouPopup.js'
import { onBoardChanged } from '../services/realtime.js'
import { getTheme, toggleTheme } from '../utils/theme.js'

const ROLE_LABELS = {
  [ROLES.ADMIN]: 'Admin',
  [ROLES.LEADER]: 'Leader',
  [ROLES.REVIEWER]: 'Rà soát vote',
  [ROLES.MEMBER]: 'Member',
}

// Khung chung: thanh trên + vùng nội dung.
// menu: [{ label, onClick }] là các mục hiện khi bấm vào tài khoản (luôn có thêm "Đăng xuất" ở cuối).
export function renderShell(root, user, onLogout, menu = []) {
  const stormHost = h('div', { class: 'storm-banner-shell' })
  const main = h('main', { class: 'page' }, stormHost)
  const stopStormBanner = mountStormBanner(stormHost)
  const stopThankYou = mountThankYouPopup()
  const stopRealtimeKeepalive = onBoardChanged(() => {})

  const headerRight = h('div', {
    class: 'topbar-right',
    style: 'display:flex;align-items:center;gap:10px;',
  })
  const isAdmin = String(user?.role || '').toLowerCase() === ROLES.ADMIN
  const stopActiveBadge = isAdmin
    ? mountActiveMembersHeaderBadge(headerRight, {
        role: user?.role,
        code: user?.code,
        windowMinutes: 15,
      })
    : null

  const cleanupShell = () => {
    if (typeof stopThankYou === 'function') stopThankYou()
    if (typeof stopRealtimeKeepalive === 'function') stopRealtimeKeepalive()
    if (typeof stopActiveBadge === 'function') stopActiveBadge()
    if (typeof stopStormBanner === 'function') stopStormBanner()
    document.removeEventListener('themechange', syncThemeLabel)
  }

  const handleLogout = () => {
    cleanupShell()
    onLogout()
  }

  const item = (label, fn, cls = '') =>
    h('button', { class: `menu-item ${cls}`, role: 'menuitem', onclick: () => { close(); fn() } }, label)
  const pop = h('div', { class: 'menu', role: 'menu', hidden: true },
    ...[...menu.map((m) => item(m.label, m.onClick)),
      menu.length ? h('hr', { class: 'menu-sep' }) : null,
      item('Đăng xuất', handleLogout, 'menu-danger')].filter(Boolean))

  const displayName = String(user?.name || '').trim()
  const avatarChar = (displayName.charAt(0) || '?').toUpperCase()
  const roleText = ROLE_LABELS[user?.role] || (user?.is_reviewer ? 'Rà soát vote' : 'Member')
  const groupTag = [user?.team_name, user?.subgroup_name].filter(Boolean).join(' • ')

  const btn = h('button', { class: 'who-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => (pop.hidden ? open() : close()) },
    h('span', { class: 'avatar' }, avatarChar),
    h('span', { class: 'who-name' }, displayName || 'Tài khoản'),
    groupTag ? h('span', { class: 'role-tag group-tag' }, groupTag) : null,
    h('span', { class: 'role-tag' }, roleText),
    h('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'))
  const who = h('div', { class: 'who' }, btn, pop)

  const themeToggle = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-xs theme-toggle-btn',
      'aria-pressed': 'false',
      onclick: toggleTheme,
    },
  )
  function syncThemeLabel() {
    const isDark = getTheme() === 'dark'
    themeToggle.textContent = isDark ? '☀️ Sáng' : '🌙 Tối'
    themeToggle.setAttribute('aria-pressed', String(isDark))
    themeToggle.title = isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'
  }
  document.addEventListener('themechange', syncThemeLabel)
  syncThemeLabel()

  headerRight.append(themeToggle)
  headerRight.append(who)

  const onDoc = (e) => { if (!who.contains(e.target)) close() }
  const onKey = (e) => { if (e.key === 'Escape') close() }
  function open() {
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true')
    document.addEventListener('click', onDoc); document.addEventListener('keydown', onKey)
  }
  function close() {
    pop.hidden = true; btn.setAttribute('aria-expanded', 'false')
    document.removeEventListener('click', onDoc); document.removeEventListener('keydown', onKey)
  }

  root.append(h('header', { class: 'topbar' }, h('strong', { class: 'brand' }, 'Đại hội Cổ Đông'), headerRight), main)
  return { main, stopStormBanner, cleanup: cleanupShell }
}