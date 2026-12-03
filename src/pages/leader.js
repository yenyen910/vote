import { renderShell } from '../components/appShell.js'
import { h } from '../utils/dom.js'
import { listMembers, headcount, editMember } from '../services/leader.js'

export function renderLeader(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  let alive = true
  const status = h('p', { class: 'notice', role: 'status' }, 'Đang tải…')
  const content = h('div', { class: 'team-stack' })
  main.append(h('h2', {}, 'Leader — Quản lý nhân sự'), status, content)
  const say = (text, error = false) => { if (alive) { status.textContent = text; status.className = error ? 'notice notice-err' : 'notice' } }
  if (!user.team_id) { say('Bạn chưa được phân team.', true); return () => { alive = false } }
  async function load() {
    try {
      const [members, counts] = await Promise.all([listMembers(user.team_id), headcount(user.team_id)])
      if (!alive) return
      content.replaceChildren(h('div', { class: 'team-grid' }, ...[['Tổng nhân sự', counts.total], ['Đang hoạt động', counts.active], ['Không hoạt động', counts.total - counts.active]].map(([label, value]) => h('section', { class: 'team-card' }, h('p', {}, label), h('strong', { class: 'team-number' }, String(value))))))
      const tbody = h('tbody')
      for (const m of members) {
        const fields = Object.fromEntries(['name','email','zalo','thread'].map(k => [k,h('input', { class: 'input', value: m[k] || '', 'aria-label': `${k}: ${m.name}` })]))
        const save = h('button', { class: 'btn', onclick: async () => {
          if (!fields.name.value.trim()) return say('Tên không được để trống.', true)
          save.disabled = true
          try { await editMember(m.id, Object.fromEntries(Object.entries(fields).map(([k,v]) => [k,v.value]))); await load() }
          catch (err) { say(err.message, true) } finally { save.disabled = false }
        } }, 'Lưu')
        tbody.append(h('tr', {}, ...Object.values(fields).map(f => h('td', {}, f)), h('td', {}, m.is_active ? 'Hoạt động' : 'Không hoạt động'), h('td', {}, save)))
      }
      content.append(h('h3', {}, 'Member trong team'), h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ...['Tên','Email','Zalo','Thread','Trạng thái','Thao tác'].map(t => h('th', {}, t)))), tbody)))
      say(members.length ? 'Đã tải dữ liệu nhân sự.' : 'Team chưa có Member.')
    } catch (err) { say(err.message, true) }
  }
  load()
  return () => { alive = false }
}
