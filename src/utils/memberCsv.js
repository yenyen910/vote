function normalizeHeader(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]/g, '')
}

function splitCsvLine(line, delimiter) {
  const out = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}

const HEADER_ALIASES = {
  name: 'name',
  hoten: 'name',
  ten: 'name',
  sdt: 'sdt',
  sodienthoai: 'sdt',
  phone: 'sdt',
  zalo: 'zalo',
  email: 'email',
  mail: 'email',
  role: 'role',
  vaitro: 'role',
  team: 'team',
  nhom: 'nhom',
  subgroup: 'nhom',
}

/**
 * mode:
 * - 'team': yêu cầu đủ 7 cột -> name, sđt, zalo, email, role, team, nhóm
 * - 'subgroup': yêu cầu đủ 5 cột -> name, sđt, zalo, email, nhóm
 */
export function parseMembersCsv(text, mode = 'team') {
  const cleanText = String(text || '').replace(/^\uFEFF/, '').trim()
  if (!cleanText) {
    throw new Error('File CSV trống.')
  }

  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length < 2) {
    throw new Error('File CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.')
  }

  const headerLine = lines[0]
  const delimiter =
    (headerLine.match(/;/g) || []).length > (headerLine.match(/,/g) || []).length ? ';' : ','

  const rawHeaders = splitCsvLine(headerLine, delimiter)
  const mappedKeys = rawHeaders.map((h) => HEADER_ALIASES[normalizeHeader(h)] || null)

  const required =
    mode === 'subgroup'
      ? [
          { key: 'name', label: 'name' },
          { key: 'sdt', label: 'sđt' },
          { key: 'zalo', label: 'zalo' },
          { key: 'email', label: 'email' },
          { key: 'nhom', label: 'nhóm' },
        ]
      : [
          { key: 'name', label: 'name' },
          { key: 'sdt', label: 'sđt' },
          { key: 'zalo', label: 'zalo' },
          { key: 'email', label: 'email' },
          { key: 'role', label: 'role' },
          { key: 'team', label: 'team' },
          { key: 'nhom', label: 'nhóm' },
        ]

  const missingCols = required.filter((r) => !mappedKeys.includes(r.key)).map((r) => r.label)
  if (missingCols.length) {
    const expectedLine = required.map((r) => r.label).join(', ')
    throw new Error(
      `Thiếu cột: ${missingCols.join(', ')}. Tiêu đề chuẩn phải gồm: ${expectedLine}`
    )
  }

  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter)
    const obj = {}
    mappedKeys.forEach((key, colIdx) => {
      if (key) obj[key] = (cells[colIdx] ?? '').trim()
    })
    if (Object.values(obj).every((v) => !v)) continue
    rows.push(obj)
  }

  if (!rows.length) {
    throw new Error('Không tìm thấy dòng thành viên hợp lệ nào trong file.')
  }

  return rows
}

export function downloadSampleCsv(mode = 'team') {
  const content =
    mode === 'subgroup'
      ? '\uFEFFname,sđt,zalo,email,nhóm\nNguyễn Văn A,0901234567,0901234567,vana@gmail.com,Nhóm 1\n'
      : '\uFEFFname,sđt,zalo,email,role,team,nhóm\nNguyễn Văn A,0901234567,0901234567,vana@gmail.com,member,Team 1,Nhóm 1\n'

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = mode === 'subgroup' ? 'mau_import_nhom.csv' : 'mau_import_team.csv'
  document.body.append(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
