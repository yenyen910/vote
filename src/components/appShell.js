import { h } from '../utils/dom.js'
import { ROLES } from '../config/constants.js'

// Khung chung: thanh trên (tên, vai trò, đăng xuất) + vùng nội dung
export function renderShell(root, user, onLogout) {
  const main = h('main', { class: 'page' })
  root.append(
    h('header', { class: 'topbar' },
      h('strong', { class: 'brand' }, 'Bảng tin chung cư'),
      h('div', { class: 'who' },
        h('span', { class: 'who-name' }, user.name),
        h('span', { class: 'role-tag' }, user.role === ROLES.ADMIN ? 'Admin' : 'Member'),
        h('button', { class: 'btn btn-ghost', onclick: onLogout }, 'Đăng xuất'))),
    main)
  return { main }
}
