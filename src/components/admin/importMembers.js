import { h } from '../../utils/dom.js'
import { parseCsv, downloadCsv } from '../../utils/csv.js'
import { importUsers, listSubgroupNames } from '../../services/admin.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { previewImport } from './importPreview.js'
import { sendCodesFlow } from './sendCodes.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Tiêu đề chuẩn của file CSV. Các cột bắt buộc: name, email, role, team, nhóm (subgroup).
// Cột sđt / zalo không bắt buộc; nếu có thì sđt và zalo là MỘT cột (ưu tiên ô có giá trị).
const HEADERS = {
  name: ['name'],
  zalo: ['sdt', 'zalo'],
  email: ['email'],
  role: ['role'],
  team: ['team'],
  subgroup: ['nhom', 'subgroup'],
}
const OPTIONAL_COLS = new Set(['zalo'])
const MISSING_LABEL = { name: 'name', zalo: 'sđt/zalo', email: 'email', role: 'role', team: 'team', subgroup: 'nhóm' }
const STANDARD_HEADER = 'name, email, role, team, nhóm (tùy chọn thêm cột sđt hoặc zalo)'

// Cột hiển thị ở bản xem trước (key là tên gửi lên server)
const COLUMNS = [
  { key: 'name', label: 'name' },
  { key: 'zalo', label: 'sđt/zalo' },
  { key: 'email', label: 'email' },
  { key: 'role', label: 'role' },
  { key: 'team', label: 'team' },
  { key: 'subgroup', label: 'nhóm' },
]

// "SĐT" -> "sdt", "Nhóm" -> "nhom"
const simplify = (k) => k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[\s_-]+/g, '')

// Đưa các dòng CSV về tên cột chuẩn. Chỉ báo thiếu các cột bắt buộc (không bắt buộc zalo/sdt).
export function normalizeMemberRows(records) {
  const present = {} // tên chuẩn -> các cột trong file thuộc nhóm đó
  for (const key of Object.keys(records[0] ?? {})) {
    for (const [canon, names] of Object.entries(HEADERS)) {
      if (names.includes(simplify(key))) (present[canon] = present[canon] || []).push(key)
    }
  }
  const missing = Object.keys(HEADERS)
    .filter((c) => !OPTIONAL_COLS.has(c) && !present[c])
    .map((c) => MISSING_LABEL[c])
  const rows = records.map((r) =>
    Object.fromEntries(
      Object.keys(HEADERS).map((c) => [c, (present[c] ?? []).map((k) => r[k]).find((v) => v)?.trim() ?? ''])
    )
  )
  return { rows, missing }
}

// groups: { teams: [tên], subgroups: [{ team, subgroup }] } từ admin_list_subgroup_names.
// groups = null (không tải được) thì bỏ qua bước đối chiếu tên, admin_import_users vẫn kiểm tra khi lưu.
export function validateMembers(records, existingEmails = [], groups = null) {
  const seen = new Set(existingEmails.map((e) => e.toLowerCase()))
  const teams = groups && new Set(groups.teams.map((t) => t.toLowerCase()))
  const subs = groups && new Set(groups.subgroups.map((s) => `${s.team}|${s.subgroup}`.toLowerCase()))

  return records.map((r, i) => {
    const rawRole = (r.role || '').trim().toLowerCase()
    const isReviewerFlag = ['1', 'true', 'yes', 'x'].includes(String(r.is_reviewer ?? '').trim().toLowerCase())
    const cells = {
      name: (r.name ?? '').trim(),
      zalo: (r.zalo ?? '').trim(),
      email: (r.email ?? '').trim(),
      role: rawRole || (isReviewerFlag ? 'reviewer' : 'member'),
      team: (r.team ?? '').trim(),
      subgroup: (r.subgroup ?? '').trim(),
      ...(isReviewerFlag ? { is_reviewer: true } : {}),
    }
    const inTeam = cells.role !== 'admin' // admin không thuộc team/subgroup nên không kiểm tra
    let error = ''
    if (!cells.name) error = 'Thiếu tên'
    else if (!['member', 'reviewer', 'leader', 'admin'].includes(cells.role)) {
      error = 'Role không hợp lệ (chỉ nhận: member, reviewer, leader, admin)'
    } else if (cells.role === 'leader' && !cells.team) error = 'Leader bắt buộc phải điền cột team'
    else if (inTeam && cells.team && teams && !teams.has(cells.team.toLowerCase())) error = `Không tìm thấy team "${cells.team}"`
    else if (inTeam && cells.subgroup && !cells.team) error = 'Có subgroup thì phải điền team'
    else if (inTeam && cells.subgroup && subs && !subs.has(`${cells.team}|${cells.subgroup}`.toLowerCase())) {
      error = `Không tìm thấy subgroup "${cells.subgroup}" trong team "${cells.team}"`
    } else if (cells.email) {
      const key = cells.email.toLowerCase()
      if (!EMAIL.test(cells.email)) error = 'Email sai định dạng'
      else if (seen.has(key)) error = 'Trùng email'
      else seen.add(key)
    }
    return { line: i + 2, cells, error }
  })
}

function showMissingColumns(missing) {
  openDialog('Thiếu cột trong file CSV', h('div', {},
    h('p', {}, `Thiếu cột: ${missing.join(', ')}`),
    h('p', {}, `Tiêu đề chuẩn: ${STANDARD_HEADER}`),
    h('p', { class: 'muted' }, 'Cột sđt / zalo là tùy chọn; nếu dùng, chỉ cần có sđt hoặc zalo (cả hai thì lấy ô có giá trị). Cột nhóm có thể viết là nhóm, nhom hoặc subgroup. Lưu file dạng CSV UTF-8.')))
}

export async function importMembersFromFile(file, existingUsers, onDone) {
  try {
    const records = parseCsv(await file.text())
    if (!records.length) return toast('File CSV không có dòng dữ liệu nào', 'err')
    const { rows: normalized, missing } = normalizeMemberRows(records)
    if (missing.length) return showMissingColumns(missing)

    let groups = null
    try { groups = await listSubgroupNames() } catch { /* không tải được danh sách nhóm: để server kiểm tra */ }
    const rows = validateMembers(normalized, existingUsers.map((u) => u.email).filter(Boolean), groups)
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
