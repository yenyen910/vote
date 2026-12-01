import { h } from '../../utils/dom.js'
import { downloadCsv } from '../../utils/csv.js'
import { copyText } from '../../utils/clipboard.js'
import { listUsers, deleteUser, importUsers } from '../../services/admin.js'
import { getCode } from '../../services/session.js'
import { PAGE_SIZE, CSV_COLUMNS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { openDialog, confirmDialog } from '../dialog.js'
import { field } from '../field.js'
import { tag } from '../badges.js'
import { importMembersFromFile } from './importMembers.js'
import { sendCodesFlow } from './sendCodes.js'

export function renderMembersTab(el) {
  let users = [], q = '', limit = PAGE_SIZE
  const selected = new Set()

  const search = h('input', { class: 'input', type: 'search', placeholder: 'Tìm tên, email, mã…', oninput: () => { q = search.value.trim().toLowerCase(); limit = PAGE_SIZE; renderTable() } })
  const target = h('select', { class: 'input', 'aria-label': 'Gửi mã cho' },
    h('option', { value: 'selected' }, 'Đã chọn'), h('option', { value: 'unsent' }, 'Chưa nhận mã'), h('option', { value: 'all' }, 'Tất cả'))
  const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: onFile })
  const summary = h('p', { class: 'muted summary' }, 'Đang tải…')
  const box = h('div', { class: 'table-wrap' })
  const more = h('button', { class: 'btn btn-ghost more', onclick: () => { limit += PAGE_SIZE; renderTable() } }, 'Hiện thêm')

  el.append(
    h('div', { class: 'toolbar' },
      search,
      h('button', { class: 'btn btn-primary', onclick: openAdd }, 'Thêm thành viên'),
      h('button', { class: 'btn btn-ghost', onclick: () => file.click() }, 'Import CSV'),
      h('button', { class: 'btn btn-ghost', onclick: () => downloadCsv('mau-thanh-vien.csv', [{ name: 'Nguyễn Văn A', zalo: '0900000000', email: 'a@example.com', thread: '@a', role: 'member' }], CSV_COLUMNS.members) }, 'Tải file mẫu'),
      h('button', { class: 'btn btn-ghost', onclick: () => downloadCsv('thanh-vien.csv', users, [...CSV_COLUMNS.members, 'code']) }, 'Xuất kèm mã')),
    h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, 'Gửi mã qua email cho:'), target,
      h('button', { class: 'btn btn-outline', onclick: () => sendMail() }, 'Gửi mã')),
    file, summary, box, more)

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
      users = await listUsers()
      for (const id of selected) if (!users.some((u) => u.id === id)) selected.delete(id)
      renderTable()
    } catch (e) { toast(e.message, 'err') }
  }

  function mailTag(u) {
    if (u.mail_status === 'sent') return tag('Đã gửi', 'sent', new Date(u.mail_sent_at).toLocaleString('vi-VN'))
    if (u.mail_status === 'error') return tag('Lỗi gửi', 'error')
    return tag('Chưa gửi', 'none')
  }

  function renderTable() {
    const list = users.filter((u) => !q || [u.name, u.email, u.code, u.thread, u.zalo].some((v) => (v ?? '').toLowerCase().includes(q)))
    const shown = list.slice(0, limit)
    summary.textContent = `Tổng ${users.length} thành viên, ${users.filter((u) => u.role === 'admin').length} admin.`
    more.hidden = list.length <= limit

    const all = h('input', {
      type: 'checkbox', 'aria-label': 'Chọn tất cả', checked: shown.length > 0 && shown.every((u) => selected.has(u.id)),
      onchange: () => { shown.forEach((u) => (all.checked ? selected.add(u.id) : selected.delete(u.id))); renderTable() },
    })
    box.replaceChildren(h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, all), ...['Tên', 'Vai trò', 'Zalo', 'Email', 'Thread', 'Mã', 'Email mã', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, shown.map((u) => h('tr', {},
        h('td', {}, h('input', { type: 'checkbox', checked: selected.has(u.id), 'aria-label': `Chọn ${u.name}`, onchange: (e) => (e.target.checked ? selected.add(u.id) : selected.delete(u.id)) })),
        h('td', {}, u.name),
        h('td', {}, tag(u.role === 'admin' ? 'Admin' : 'Member', u.role === 'admin' ? 'assigned' : 'none')),
        h('td', {}, u.zalo ?? ''), h('td', {}, u.email ?? ''), h('td', {}, u.thread ?? ''),
        h('td', {}, h('button', { class: 'code', title: 'Bấm để sao chép', onclick: async () => toast((await copyText(u.code)) ? 'Đã sao chép mã' : 'Không sao chép được') }, u.code)),
        h('td', {}, mailTag(u)),
        h('td', { class: 'row-actions' },
          u.email ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => sendCodesFlow([u], load) }, 'Gửi mã') : null,
          u.code !== getCode() ? h('button', { class: 'btn btn-ghost btn-sm btn-text-danger', onclick: () => remove(u) }, 'Xóa') : null))))))
  }

  async function remove(u) {
    if (!(await confirmDialog(`Xóa ${u.name}? Tài khoản họ đang giữ sẽ được trả về kho.`, 'Xóa'))) return
    try { await deleteUser(u.id); toast('Đã xóa'); load() } catch (e) { toast(e.message, 'err') }
  }

  function openAdd() {
    const name = h('input', { class: 'input', maxLength: 100 })
    const zalo = h('input', { class: 'input' })
    const email = h('input', { class: 'input', type: 'email' })
    const thread = h('input', { class: 'input' })
    const role = h('select', { class: 'input' }, h('option', { value: 'member' }, 'Member'), h('option', { value: 'admin' }, 'Admin'))
    const save = h('button', {
      class: 'btn btn-primary',
      onclick: async () => {
        if (!name.value.trim()) return toast('Nhập tên', 'err')
        save.disabled = true
        try {
          const res = await importUsers([{ name: name.value, zalo: zalo.value, email: email.value, thread: thread.value, role: role.value }])
          if (res.errors.length) throw new Error(res.errors[0].error)
          d.close(); load(); showNewCode(res.created[0])
        } catch (e) { toast(e.message, 'err'); save.disabled = false }
      },
    }, 'Tạo mã')
    const d = openDialog('Thêm thành viên', h('div', { class: 'form' },
      field('Tên', name), field('Zalo', zalo), field('Email', email), field('Thread', thread), field('Vai trò', role)), [save])
  }

  function showNewCode(u) {
    const d = openDialog('Đã tạo tài khoản', h('div', {},
      h('p', {}, `Mã đăng nhập của ${u.name}:`), h('p', { class: 'bigcode' }, u.code)), [
      h('button', { class: 'btn btn-ghost', onclick: async () => toast((await copyText(u.code)) ? 'Đã sao chép mã' : 'Không sao chép được') }, 'Copy mã'),
      u.email ? h('button', { class: 'btn btn-primary', onclick: () => { d.close(); sendCodesFlow([u], load) } }, 'Gửi qua email') : null,
    ])
  }

  load()
}
