import { h } from '../../utils/dom.js'
import { downloadCsv } from '../../utils/csv.js'
import { copyText } from '../../utils/clipboard.js'
import { listUsers, deleteUser, updateUser, importUsers } from '../../services/admin.js'
import { listTeams } from '../../services/teams.js'
import { onBoardChanged } from '../../services/realtime.js'
import { getCode } from '../../services/session.js'
import { PAGE_SIZE, CSV_COLUMNS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag } from '../badges.js'
import { importMembersFromFile } from './importMembers.js'
import { sendCodesFlow } from './sendCodes.js'

export function renderMembersTab(el) {
  let alive = true
  let users = [], teams = [], teamMap = {}, q = '', limit = PAGE_SIZE
  const selected = new Set()

  const search = h('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Tìm tên, email, mã, team…',
    oninput: () => { q = search.value.trim().toLowerCase(); limit = PAGE_SIZE; renderTable() },
  })
  const target = h('select', { class: 'input', 'aria-label': 'Gửi mã cho' },
    h('option', { value: 'selected' }, 'Đã chọn'),
    h('option', { value: 'unsent' }, 'Chưa nhận mã'),
    h('option', { value: 'all' }, 'Tất cả'))
  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: onFile })
  const summary = h('p', { class: 'muted summary' }, 'Đang tải…')
  const box = h('div', { class: 'table-wrap' })
  const more = h('button', { class: 'btn btn-ghost more', onclick: () => { limit += PAGE_SIZE; renderTable() } }, 'Hiện thêm')

  el.append(
    h('div', { class: 'toolbar' },
      search,
      h('button', { class: 'btn btn-primary btn-plus', title: 'Thêm thành viên', 'aria-label': 'Thêm thành viên', onclick: openAdd }, '+'),
      h('button', { class: 'btn btn-ghost', title: 'Cột CSV: name, zalo, email, thread, role, team', onclick: () => file.click() }, 'Import CSV'),
      h('button', { class: 'btn btn-ghost', onclick: () => downloadCsv('thanh-vien.csv', users.map((u) => ({ ...u, team: teamMap[u.team_id] || '' })), [...CSV_COLUMNS.members, 'team', 'code']) }, 'Xuất kèm mã')),
    h('div', { class: 'toolbar' },
      h('span', { class: 'muted' }, 'Gửi mã qua email cho:'),
      target,
      h('button', { class: 'btn btn-outline', onclick: () => sendMail() }, 'Gửi mã')),
    file, summary, box, more
  )

  const pick = () => ({
    selected: () => users.filter((u) => selected.has(u.id)),
    unsent: () => users.filter((u) => u.mail_status !== 'sent'),
    all: () => users,
  })[target.value]()
  const sendMail = () => sendCodesFlow(pick(), load)

  async function onFile() {
    const f = file.files[0]; file.value = ''
    if (f) await importMembersFromFile(f, users, load)
  }

  async function load() {
    try {
      const [uList, tList] = await Promise.all([listUsers(), listTeams().catch(() => [])])
      if (!alive) return
      users = uList
      teams = tList
      teamMap = Object.fromEntries(teams.map((t) => [t.id, t.name]))
      for (const id of selected) if (!users.some((u) => u.id === id)) selected.delete(id)
      renderTable()
    } catch (e) { toast(e.message, 'err') }
  }

  function roleBadge(u) {
    if (u.role === 'admin') return tag('Admin', 'assigned')
    if (u.role === 'leader') return h('span', { class: 'role-badge role-badge--leader' }, 'Leader')
    return tag('Member', 'none')
  }

  function mailTag(u) {
    if (u.mail_status === 'sent') return tag('Đã gửi', 'sent', new Date(u.mail_sent_at).toLocaleString('vi-VN'))
    if (u.mail_status === 'error') return tag('Lỗi gửi', 'error')
    return tag('Chưa gửi', 'none')
  }

  function renderTable() {
    const list = users.filter((u) => {
      if (!q) return true
      const tName = teamMap[u.team_id] || ''
      return [u.name, u.email, u.code, u.thread, u.zalo, u.role, tName].some((v) => (v ?? '').toLowerCase().includes(q))
    })
    const shown = list.slice(0, limit)
    const adminCount = users.filter((u) => u.role === 'admin').length
    const leaderCount = users.filter((u) => u.role === 'leader').length
    summary.textContent = `Tổng ${users.length} nhân sự (${adminCount} Admin, ${leaderCount} Leader, ${users.length - adminCount - leaderCount} Member).`
    more.hidden = list.length <= limit

    const all = h('input', {
      type: 'checkbox',
      'aria-label': 'Chọn tất cả',
      checked: shown.length > 0 && shown.every((u) => selected.has(u.id)),
      onchange: () => { shown.forEach((u) => (all.checked ? selected.add(u.id) : selected.delete(u.id))); renderTable() },
    })
    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, all), ...['Tên', 'Vai trò', 'Team', 'Zalo', 'Email', 'Thread', 'Mã', 'Email mã', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((u) => h('tr', {},
        h('td', {}, h('input', { type: 'checkbox', checked: selected.has(u.id), 'aria-label': `Chọn ${u.name}`, onchange: (e) => (e.target.checked ? selected.add(u.id) : selected.delete(u.id)) })),
        h('td', {}, u.name),
        h('td', {}, roleBadge(u)),
        h('td', {}, teamMap[u.team_id] ? h('span', { class: 'team-tag' }, teamMap[u.team_id]) : h('span', { class: 'muted' }, '—')),
        h('td', {}, u.zalo ?? ''),
        h('td', {}, u.email ?? ''),
        h('td', {}, u.thread ?? ''),
        h('td', {}, h('button', { class: 'code', title: 'Bấm để sao chép', onclick: async () => toast((await copyText(u.code)) ? 'Đã sao chép mã' : 'Không sao chép được') }, u.code)),
        h('td', {}, mailTag(u)),
        h('td', { class: 'row-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openEdit(u) }, 'Sửa'),
          u.email ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => sendCodesFlow([u], load) }, 'Gửi mã') : null,
          u.code !== getCode() ? h('button', { class: 'btn btn-ghost btn-sm btn-text-danger', onclick: () => remove(u) }, 'Xóa') : null))))))
  }

  async function remove(u) {
    if (!(await confirmDialog(`Xóa ${u.name}? Tài khoản họ đang giữ sẽ được trả về kho.`, 'Xóa'))) return
    try { await deleteUser(u.id); toast('Đã xóa'); load() } catch (e) { toast(e.message, 'err') }
  }

  function openEdit(u) {
    const isSelf = u.code === getCode()
    const name = h('input', { class: 'input', value: u.name ?? '', maxLength: 100 })
    const codeInput = h('input', { class: 'input', value: u.code ?? '', maxLength: 32, style: 'text-transform:uppercase;', disabled: isSelf })
    const zalo = h('input', { class: 'input', value: u.zalo ?? '' })
    const email = h('input', { class: 'input', type: 'email', value: u.email ?? '' })
    const thread = h('input', { class: 'input', value: u.thread ?? '' })
    const role = h('select', { class: 'input', disabled: isSelf },
      h('option', { value: 'member', selected: u.role === 'member' }, 'Member'),
      h('option', { value: 'leader', selected: u.role === 'leader' }, 'Leader'),
      h('option', { value: 'admin', selected: u.role === 'admin' }, 'Admin'))
    const team = h('select', { class: 'input', disabled: u.role === 'admin' },
      h('option', { value: '' }, '— Chưa phân team —'),
      ...teams.map((t) => h('option', { value: t.id, selected: u.team_id === t.id }, t.name)))

    role.addEventListener('change', () => {
      if (role.value === 'admin') {
        team.value = ''
        team.disabled = true
      } else {
        team.disabled = false
      }
    })

    const save = h('button', {
      class: 'btn btn-primary',
      onclick: async () => {
        const cleanName = name.value.trim()
        const cleanCode = codeInput.value.trim().toUpperCase()
        if (!cleanName) return toast('Nhập tên nhân sự', 'err')
        if (!cleanCode) return toast('Mã đăng nhập không được để trống', 'err')
        if (role.value === 'leader' && !team.value) return toast('Leader bắt buộc phải chọn Team', 'err')

        save.disabled = true
        try {
          await updateUser(u.id, {
            name: cleanName,
            code: cleanCode,
            zalo: zalo.value,
            email: email.value,
            thread: thread.value,
            role: role.value,
            team_id: role.value === 'admin' ? null : (team.value || null),
            is_active: u.is_active ?? true,
          })
          d.close()
          toast('Đã cập nhật thông tin nhân sự')
          load()
        } catch (e) {
          const msg = e.message === 'DUPLICATE_CODE'
            ? 'Mã đăng nhập này đã có người khác sử dụng'
            : e.message
          toast(msg, 'err')
          save.disabled = false
        }
      },
    }, 'Lưu thay đổi')

    const d = openDialog(
      `Chỉnh sửa thông tin — ${u.name}`,
      h('div', { class: 'form' },
        field('Tên', name),
        field('Mã đăng nhập', codeInput, isSelf ? 'Không thể tự đổi mã của chính tài khoản đang đăng nhập.' : 'Viết hoa, không trùng với người khác.'),
        field('Vai trò', role, isSelf ? 'Không thể tự hạ quyền tài khoản Admin đang đăng nhập.' : ''),
        field('Team', team, 'Leader bắt buộc chọn Team; Admin không thuộc Team.'),
        field('Zalo', zalo),
        field('Email', email),
        field('Thread', thread)),
      [save]
    )
  }

  function openAdd() {
    const name = h('input', { class: 'input', maxLength: 100 })
    const zalo = h('input', { class: 'input' })
    const email = h('input', { class: 'input', type: 'email' })
    const thread = h('input', { class: 'input' })
    const role = h('select', { class: 'input' },
      h('option', { value: 'member' }, 'Member'),
      h('option', { value: 'leader' }, 'Leader'),
      h('option', { value: 'admin' }, 'Admin'))
    const team = h('select', { class: 'input' },
      h('option', { value: '' }, '— Chưa phân team —'),
      ...teams.map((t) => h('option', { value: t.id }, t.name)))

    role.addEventListener('change', () => {
      if (role.value === 'admin') {
        team.value = ''
        team.disabled = true
      } else {
        team.disabled = false
      }
    })

    const save = h('button', {
      class: 'btn btn-primary',
      onclick: async () => {
        if (!name.value.trim()) return toast('Nhập tên', 'err')
        if (role.value === 'leader' && !team.value) return toast('Leader bắt buộc phải chọn Team', 'err')
        save.disabled = true
        try {
          const res = await importUsers([{
            name: name.value,
            zalo: zalo.value,
            email: email.value,
            thread: thread.value,
            role: role.value,
            team_id: role.value === 'admin' ? null : (team.value || null),
          }])
          if (res.errors.length) throw new Error(res.errors[0].error)
          d.close(); load(); showNewCode(res.created[0])
        } catch (e) { toast(e.message, 'err'); save.disabled = false }
      },
    }, 'Tạo mã')

    const d = openDialog('Thêm thành viên', h('div', { class: 'form' },
      field('Tên', name),
      field('Vai trò', role),
      field('Team', team),
      field('Zalo', zalo),
      field('Email', email),
      field('Thread', thread)), [save])
  }

  function showNewCode(u) {
    const d = openDialog('Đã tạo tài khoản', h('div', {},
      h('p', {}, `Mã đăng nhập của ${u.name}:`), h('p', { class: 'bigcode' }, u.code)), [
      h('button', { class: 'btn btn-ghost', onclick: async () => toast((await copyText(u.code)) ? 'Đã sao chép mã' : 'Không sao chép được') }, 'Copy mã'),
      u.email ? h('button', { class: 'btn btn-primary', onclick: () => { d.close(); sendCodesFlow([u], load) } }, 'Gửi qua email') : null,
    ])
  }

  const unsubRealtime = onBoardChanged(() => {
    if (alive) load()
  }, ['users', 'teams', 'subgroups'])

  load()
  return () => {
    alive = false
    unsubRealtime()
  }
}
