import { h } from '../../utils/dom.js'
import { parseCsv, downloadCsv } from '../../utils/csv.js'
import { importUsers } from '../../services/admin.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { previewImport } from './importPreview.js'
import { sendCodesFlow } from './sendCodes.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const COLUMNS = ['name', 'zalo', 'email', 'thread', 'role', 'team'].map((key) => ({ key, label: key }))

export function validateMembers(records, existingEmails = []) {
  const seen = new Set(existingEmails.map((e) => e.toLowerCase()))
  return records.map((r, i) => {
    const cells = {
      name: (r.name ?? '').trim(),
      zalo: (r.zalo ?? '').trim(),
      email: (r.email ?? '').trim(),
      thread: (r.thread ?? '').trim(),
      role: (r.role || 'member').trim().toLowerCase(),
      team: (r.team ?? '').trim(),
    }
    let error = ''
    if (!cells.name) error = 'Thiếu tên'
    else if (!['member', 'leader', 'admin'].includes(cells.role)) error = 'role phải là member, leader hoặc admin'
    else if (cells.role === 'leader' && !cells.team) error = 'Leader bắt buộc phải điền cột team'
    else if (cells.email) {
      const key = cells.email.toLowerCase()
      if (!EMAIL.test(cells.email)) error = 'Email sai định dạng'
      else if (seen.has(key)) error = 'Trùng email'
      else seen.add(key)
    }
    return { line: i + 2, cells, error }
  })
}

export async function importMembersFromFile(file, existingUsers, onDone) {
  try {
    const records = parseCsv(await file.text())
    if (!records.length || !('name' in records[0])) return toast('File CSV cần có cột name (lưu dạng CSV UTF-8)', 'err')
    const rows = validateMembers(records, existingUsers.map((u) => u.email).filter(Boolean))
    const ok = await previewImport({ title: 'Xem trước danh sách thành viên', columns: COLUMNS, rows })
    if (!ok) return
    const result = await importUsers(rows.filter((r) => !r.error).map((r) => r.cells))
    onDone()
    showResult(result, onDone)
  } catch (e) { toast(e.message, 'err') }
}

function showResult({ created, errors }, onDone) {
  const withEmail = created.filter((u) => u.email)
  const d = openDialog('Kết quả nhập', h('div', {},
    h('p', {}, `Đã tạo ${created.length} tài khoản${errors.length ? `, ${errors.length} dòng lỗi` : ''}.`),
    h('p', { class: 'muted' }, 'Tải file mã code ngay: mã chỉ hiện đầy đủ ở bảng Thành viên.'),
    errors.length ? h('ul', {}, errors.map((e) => h('li', {}, `${e.name}: ${e.error}`))) : null), [
    h('button', { class: 'btn btn-ghost', disabled: !created.length, onclick: () => downloadCsv('ma-code.csv', created, ['name', 'zalo', 'email', 'code']) }, 'Tải CSV kèm mã code'),
    h('button', { class: 'btn btn-primary', disabled: !withEmail.length, onclick: () => { d.close(); sendCodesFlow(withEmail, onDone) } },
      `Gửi mã qua email (${withEmail.length})`),
  ])
}
