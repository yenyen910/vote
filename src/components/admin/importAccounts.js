import { parseCsv } from '../../utils/csv.js'
import { importAccounts } from '../../services/admin.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { h } from '../../utils/dom.js'
import { previewImport } from './importPreview.js'

const TYPE_ALIAS = { fb: 'fb', facebook: 'fb', gmail: 'gmail', google: 'gmail' }
const COLUMNS = [
  { key: 'type', label: 'type' },
  { key: 'identifier', label: 'identifier' },
  { key: 'secret_ref', label: 'secret_ref', fmt: (v) => (v ? '••••••' : '') }, // không lộ bí mật trong bản xem trước
  { key: 'totp_secret', label: 'totp_secret', fmt: (v) => (v ? '••••••' : '') },
  { key: 'cooldown_hours', label: 'cooldown_hours' },
]

function normalizeSecretKey(val) {
  const raw = String(val ?? '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  const clean = candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
  return clean.length >= 8 ? clean : ''
}

function pickTotpCol(r) {
  const candidates = [
    r.totp_secret,
    r['2fa_secret'],
    r.secret_2fa,
    r.totp,
    r['2fa'],
    r.secret_key,
  ]
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== '') {
      return String(c).trim()
    }
  }
  return ''
}

export function validateAccounts(records, existingAccounts = []) {
  // Map theo identifier (lowercase) -> danh sách secret_ref hiện có trong kho
  const existingById = new Map()
  for (const a of existingAccounts) {
    const idKey = String(a?.identifier || '').trim().toLowerCase()
    if (!idKey) continue
    if (!existingById.has(idKey)) existingById.set(idKey, new Set())
    existingById.get(idKey).add(String(a?.secret_ref ?? '').trim())
  }

  // Theo dõi cặp (identifier + secret_ref) đã xuất hiện trong chính file CSV
  const seenPairsInCsv = new Set()

  return records.map((r, i) => {
    const type = TYPE_ALIAS[(r.type || 'fb').toLowerCase()]
    const hours = r.cooldown_hours ?? ''
    const rawId = String(r.identifier ?? '').trim()
    const rawSecret = String(r.secret_ref ?? '').trim()
    const cleanTotp = normalizeSecretKey(pickTotpCol(r))

    const cells = {
      type: type ?? r.type,
      identifier: rawId,
      secret_ref: rawSecret,
      totp_secret: cleanTotp,
      cooldown_hours: hours,
    }

    let error = ''
    const idLower = rawId.toLowerCase()
    const pairKey = `${idLower}\u0000${rawSecret}`

    if (!cells.identifier) {
      error = 'Thiếu identifier'
    } else if (!type) {
      error = 'type phải là fb hoặc gmail'
    } else if (hours && !/^\d+$/.test(hours)) {
      error = 'cooldown_hours phải là số nguyên từ 0'
    } else if (seenPairsInCsv.has(pairKey)) {
      error = 'Trùng identifier và secret_ref trong file CSV'
    } else if (existingById.has(idLower) && !existingById.get(idLower).has(rawSecret)) {
      error = 'Trùng identifier nhưng khác secret_ref'
    } else {
      seenPairsInCsv.add(pairKey)
    }

    return { line: i + 2, cells, error }
  })
}

export async function importAccountsFromFile(file, existingAccounts, onDone) {
  try {
    const records = parseCsv(await file.text())
    if (!records.length || !('identifier' in records[0])) {
      return toast('File CSV cần có cột identifier (lưu dạng CSV UTF-8)', 'err')
    }
    const rows = validateAccounts(records, existingAccounts)
    const ok = await previewImport({ title: 'Xem trước tài khoản', columns: COLUMNS, rows })
    if (!ok) return
    const res = await importAccounts(rows.filter((r) => !r.error).map((r) => r.cells))
    onDone()

    const created = Number(res.created) || 0
    const updated = Number(res.updated) || 0
    const summaryText = `Đã thêm ${created}, cập nhật ${updated} tài khoản`

    if (!res.errors?.length) return toast(summaryText)
    openDialog('Kết quả nhập', h('div', {},
      h('p', {}, `${summaryText}, ${res.errors.length} dòng bị bỏ qua:`),
      h('ul', {}, res.errors.map((e) => h('li', {}, `${e.identifier}: ${e.error}`)))))
  } catch (e) { toast(e.message, 'err') }
}
