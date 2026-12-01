import { parseCsv } from '../../utils/csv.js'
import { importAccounts } from '../../services/admin.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { h } from '../../utils/dom.js'
import { previewImport } from './importPreview.js'

const TYPE_ALIAS = { fb: 'fb', facebook: 'fb', gmail: 'gmail', google: 'gmail' }
const COLUMNS = [
  { key: 'type', label: 'type' }, { key: 'identifier', label: 'identifier' },
  { key: 'secret_ref', label: 'secret_ref', fmt: (v) => (v ? '••••••' : '') }, // không lộ bí mật trong bản xem trước
  { key: 'cooldown_hours', label: 'cooldown_hours' },
]

export function validateAccounts(records, existingIdentifiers = []) {
  const seen = new Set(existingIdentifiers.map((x) => x.toLowerCase()))
  return records.map((r, i) => {
    const type = TYPE_ALIAS[(r.type || 'fb').toLowerCase()]
    const hours = r.cooldown_hours ?? ''
    const cells = { type: type ?? r.type, identifier: r.identifier ?? '', secret_ref: r.secret_ref ?? '', cooldown_hours: hours }
    let error = ''
    if (!cells.identifier) error = 'Thiếu identifier'
    else if (!type) error = 'type phải là fb hoặc gmail'
    else if (hours && !/^\d+$/.test(hours)) error = 'cooldown_hours phải là số nguyên từ 0'
    else if (seen.has(cells.identifier.toLowerCase())) error = 'Trùng identifier'
    else seen.add(cells.identifier.toLowerCase())
    return { line: i + 2, cells, error }
  })
}

export async function importAccountsFromFile(file, existingAccounts, onDone) {
  try {
    const records = parseCsv(await file.text())
    if (!records.length || !('identifier' in records[0])) {
      return toast('File CSV cần có cột identifier (lưu dạng CSV UTF-8)', 'err')
    }
    const rows = validateAccounts(records, existingAccounts.map((a) => a.identifier))
    const ok = await previewImport({ title: 'Xem trước tài khoản', columns: COLUMNS, rows })
    if (!ok) return
    const res = await importAccounts(rows.filter((r) => !r.error).map((r) => r.cells))
    onDone()
    if (!res.errors.length) return toast(`Đã thêm ${res.created} tài khoản`)
    openDialog('Kết quả nhập', h('div', {},
      h('p', {}, `Đã thêm ${res.created} tài khoản, ${res.errors.length} dòng bị bỏ qua:`),
      h('ul', {}, res.errors.map((e) => h('li', {}, `${e.identifier}: ${e.error}`)))))
  } catch (e) { toast(e.message, 'err') }
}
