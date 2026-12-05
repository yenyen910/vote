import { h } from '../../utils/dom.js'
import { parseCsv, downloadCsv } from '../../utils/csv.js'
import { importUsers, listSubgroupNames } from '../../services/admin.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { previewImport } from './importPreview.js'
import { sendCodesFlow } from './sendCodes.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Tiêu đề chuẩn của file CSV. Các cột bắt buộc: name, email, role, team, nhóm (subgroup).
// Cột liên hệ có thể đặt là zalo, sđt hoặc sdt (không bắt buộc; nếu có thì gom chung vào zalo).
const HEADERS = {
  name: ['name', 'ten', 'hoten'],
  zalo: ['zalo', 'sdt', 'phone', 'sodienthoai', 'dienthoai', 'sdtzalo'],
  email: ['email', 'mail'],
  role: ['role', 'vaitro'],
  team: ['team', 'doi'],
  subgroup: ['nhom', 'subgroup', 'group', 'manhom'],
}
const OPTIONAL_COLS = new Set(['zalo'])
const MISSING_LABEL = {
  name: 'name',
  zalo: 'zalo / sđt / sdt',
  email: 'email',
  role: 'role',
  team: 'team',
  subgroup: 'nhóm',
}
const STANDARD_HEADER = 'name, email, role, team, nhóm (tùy chọn cột zalo / sđt / sdt)'

// Cột hiển thị ở bản xem trước (key là tên gửi lên server)
const COLUMNS = [
  { key: 'name', label: 'name' },
  { key: 'zalo', label: 'zalo' },
  { key: 'email', label: 'email' },
  { key: 'role', label: 'role' },
  { key: 'team', label: 'team' },
  { key: 'subgroup', label: 'nhóm' },
]

// "SĐT" -> "sdt", "Nhóm" -> "nhom", "Zalo" -> "zalo"
const simplify = (k) =>
  String(k ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '')

// Khôi phục số điện thoại khi xuất CSV từ Excel bị dạng khoa học (8.47E+08) hoặc mất số 0 đầu
function normalizePhone(raw) {
  let val = String(raw ?? '').trim()
  if (!val || /^[-–—n/a]+$/i.test(val)) return ''

  if (/^[+-]?\d+(\.\d+)?e[+-]?\d+$/i.test(val)) {
    const num = Number(val)
    if (Number.isFinite(num)) val = Math.round(num).toString()
  }

  val = val.replace(/[\s().-]+/g, '')
  if (/^84\d{9}$/.test(val)) return '0' + val.slice(2)
  if (/^[35789]\d{8}$/.test(val)) return '0' + val
  return val
}

function normalizeSubgroup(raw) {
  const val = String(raw ?? '').trim()
  if (!val || /^[-–—n/a]+$/i.test(val)) return ''
  return val
}

// Đưa các dòng CSV về tên cột chuẩn. Chỉ báo thiếu các cột bắt buộc (không bắt buộc zalo/sđt/sdt).
export function normalizeMemberRows(records) {
  const present = {} // tên chuẩn -> các cột trong file thuộc nhóm đó
  for (const key of Object.keys(records[0] ?? {})) {
    const simpleKey = simplify(key)
    for (const [canon, names] of Object.entries(HEADERS)) {
      if (names.includes(simpleKey)) {
        ;(present[canon] = present[canon] || []).push(key)
      }
    }
  }

  const missing = Object.keys(HEADERS)
    .filter((c) => !OPTIONAL_COLS.has(c) && !present[c])
    .map((c) => MISSING_LABEL[c])

  const rows = records.map((r) =>
    Object.fromEntries(
      Object.keys(HEADERS).map((c) => {
        const rawVal = (present[c] ?? []).map((k) => r[k]).find((v) => String(v ?? '').trim() !== '') ?? ''
        if (c === 'zalo') return [c, normalizePhone(rawVal)]
        if (c === 'subgroup') return [c, normalizeSubgroup(rawVal)]
        return [c, String(rawVal).trim()]
      })
    )
  )

  return { rows, missing }
}

// groups: { teams: [tên], subgroups: [{ team, subgroup } hoặc tên nhóm] } từ admin_list_subgroup_names.
// groups = null (không tải được) thì bỏ qua bước đối chiếu tên, admin_import_users vẫn kiểm tra khi lưu.
export function validateMembers(records, existingEmails = [], groups = null) {
  const seen = new Set(existingEmails.map((e) => e.toLowerCase()))
  const teams = groups?.teams ? new Set(groups.teams.map((t) => String(t).trim().toLowerCase())) : null

  const teamSubPairs = new Set()
  const allSubNames = new Set()
  for (const s of groups?.subgroups ?? []) {
    if (typeof s === 'string') {
      const subName = s.trim().toLowerCase()
      if (subName) allSubNames.add(subName)
    } else if (s && typeof s === 'object') {
      const subName = String(s.subgroup ?? s.name ?? '').trim().toLowerCase()
      const teamName = String(s.team ?? '').trim().toLowerCase()
      if (subName) allSubNames.add(subName)
      if (teamName && subName) teamSubPairs.add(`${teamName}|${subName}`)
    }
  }

  const hasGroupList = Boolean(groups && (teams?.size || allSubNames.size || teamSubPairs.size))

  return records.map((r, i) => {
    const rawRole = (r.role || '').trim().toLowerCase()
    const isReviewerFlag = ['1', 'true', 'yes', 'x'].includes(String(r.is_reviewer ?? '').trim().toLowerCase())

    const cells = {
      name: (r.name ?? '').trim(),
      zalo: normalizePhone(r.zalo ?? ''),
      email: (r.email ?? '').trim(),
      role: rawRole || (isReviewerFlag ? 'reviewer' : 'member'),
      team: (r.team ?? '').trim(),
      subgroup: normalizeSubgroup(r.subgroup ?? ''),
      ...(isReviewerFlag ? { is_reviewer: true } : {}),
    }

    const inTeam = cells.role !== 'admin' // admin không thuộc team/subgroup nên không kiểm tra
    const subKey = cells.subgroup.toLowerCase()
    const teamKey = cells.team.toLowerCase()

    const subMatched = !cells.subgroup
      ? true
      : !hasGroupList
        ? true
        : teamSubPairs.size
          ? teamSubPairs.has(`${teamKey}|${subKey}`) || (!cells.team && allSubNames.has(subKey))
          : allSubNames.has(subKey)

    let error = ''
    if (!cells.name) error = 'Thiếu tên'
    else if (!['member', 'reviewer', 'leader', 'admin'].includes(cells.role)) {
      error = 'Role không hợp lệ (chỉ nhận: member, reviewer, leader, admin)'
    } else if (cells.role === 'leader' && !cells.team) error = 'Leader bắt buộc phải điền cột team'
    else if (inTeam && cells.team && teams?.size && !teams.has(teamKey)) {
      error = `Không tìm thấy team "${cells.team}"`
    } else if (inTeam && cells.subgroup && !cells.team && teamSubPairs.size) {
      error = 'Có nhóm (nhom) thì phải điền team'
    } else if (inTeam && cells.subgroup && !subMatched) {
      error = `Không tìm thấy nhóm "${cells.subgroup}"${cells.team ? ` trong team "${cells.team}"` : ''}`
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
  openDialog(
    'Thiếu cột trong file CSV',
    h('div', {},
      h('p', {}, `Thiếu cột: ${missing.join(', ')}`),
      h('p', {}, `Tiêu đề chuẩn: ${STANDARD_HEADER}`),
      h('p', { class: 'muted' }, 'Cột liên hệ có thể đặt là zalo, sđt hoặc sdt. Cột nhóm có thể viết là nhom, nhóm hoặc subgroup. Lưu file dạng CSV UTF-8.')
    )
  )
}

export async function importMembersFromFile(file, existingUsers, onDone) {
  try {
    const records = parseCsv(await file.text())
    if (!records.length) return toast('File CSV không có dòng dữ liệu nào', 'err')
    const { rows: normalized, missing } = normalizeMemberRows(records)
    if (missing.length) return showMissingColumns(missing)

    let groups = null
    try {
      groups = await listSubgroupNames()
    } catch {
      /* không tải được danh sách nhóm: để server kiểm tra */
    }

    const rows = validateMembers(normalized, existingUsers.map((u) => u.email).filter(Boolean), groups)
    const ok = await previewImport({ title: 'Xem trước danh sách thành viên', columns: COLUMNS, rows })
    if (!ok) return

    const result = await importUsers(rows.filter((r) => !r.error).map((r) => r.cells))
    onDone()
    showResult(result, onDone)
  } catch (e) {
    toast(e.message, 'err')
  }
}

function showResult({ created, errors }, onDone) {
  const withEmail = created.filter((u) => u.email)
  const d = openDialog(
    'Kết quả nhập',
    h('div', {},
      h('p', {}, `Đã tạo ${created.length} tài khoản${errors.length ? `, ${errors.length} dòng lỗi` : ''}.`),
      h('p', { class: 'muted' }, 'Tải file mã code ngay: mã chỉ hiện đầy đủ ở bảng Thành viên.'),
      errors.length ? h('ul', {}, errors.map((e) => h('li', {}, `${e.name}: ${e.error}`))) : null
    ),
    [
      h('button', {
        class: 'btn btn-ghost',
        disabled: !created.length,
        onclick: () => downloadCsv('ma-code.csv', created, ['name', 'zalo', 'email', 'code']),
      }, 'Tải CSV kèm mã code'),
      h('button', {
        class: 'btn btn-primary',
        disabled: !withEmail.length,
        onclick: () => {
          d.close()
          sendCodesFlow(withEmail, onDone)
        },
      }, `Gửi mã qua email (${withEmail.length})`),
    ]
  )
}
