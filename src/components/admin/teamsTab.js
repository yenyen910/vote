import { h } from '../../utils/dom.js'
import { listTeams, createTeam, directory, setMembership } from '../../services/teams.js'

export function renderTeamsTab(root) {
  let alive = true
  const message = h('p', { role: 'status', class: 'notice' }, 'Đang tải…')
  const content = h('div', { class: 'team-stack' })
  root.append(h('h2', {}, 'Quản lý Team'), message, content)
  const say = (text, error = false) => { if (alive) { message.textContent = text; message.className = error ? 'notice notice-err' : 'notice' } }
  async function load() {
    try {
      const [teams, users] = await Promise.all([listTeams(), directory()])
      if (!alive) return
      content.replaceChildren()
      const name = h('input', { class: 'input', required: true, placeholder: 'Tên team mới', 'aria-label': 'Tên team mới' })
      const add = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Tạo team')
      const form = h('form', { class: 'toolbar', onsubmit: async (e) => {
        e.preventDefault(); if (!name.value.trim()) return; add.disabled = true
        try { await createTeam(name.value.trim()); await load() }
        catch (err) { say(err.message, true) } finally { add.disabled = false }
      } }, name, add)
      content.append(form)
      content.append(h('div', { class: 'team-grid' }, ...teams.map(t => h('section', { class: 'team-card' },
        h('h3', {}, t.name), h('p', {}, `Leader: ${users.filter(u => u.team_id === t.id && u.role === 'leader').length}`),
        h('p', {}, `Member: ${users.filter(u => u.team_id === t.id && u.role === 'member').length}`))),
        h('section', { class: 'team-card' }, h('h3', {}, 'Chưa phân team'), h('p', {}, String(users.filter(u => !u.team_id).length)))))
      const tbody = h('tbody')
      const rows = users.map(u => {
        const team = h('select', { class: 'input', 'aria-label': `Team của ${u.name}` }, h('option', { value: '' }, 'Chưa phân team'), ...teams.map(t => h('option', { value: t.id }, t.name)))
        team.value = u.team_id || ''
        const role = h('select', { class: 'input', 'aria-label': `Vai trò của ${u.name}` }, h('option', { value: 'member' }, 'Member'), h('option', { value: 'leader' }, 'Leader'))
        role.value = u.role
        const save = h('button', { class: 'btn', onclick: async () => {
          if (role.value === 'leader' && !team.value) return say('Leader phải thuộc một team.', true)
          if (!window.confirm(`Xác nhận thay đổi vai trò hoặc team của ${u.name}?`)) return
          save.disabled = true
          try { await setMembership(u.id, team.value || null, role.value); await load() }
          catch (err) { say(err.message, true) } finally { save.disabled = false }
        } }, 'Lưu')
        return h('tr', {}, h('td', {}, u.name), h('td', {}, team), h('td', {}, role), h('td', {}, save))
      })
      tbody.append(...rows)
      content.append(h('h3', {}, 'Phân bổ nhân sự'), h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ...['Tên', 'Team', 'Vai trò', 'Thao tác'].map(t => h('th', {}, t)))), tbody)))
      say('Đã tải danh sách team và nhân sự.')
    } catch (err) { say(err.message, true) }
  }
  load()
  return () => { alive = false }
}
