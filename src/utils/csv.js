// Đọc CSV (tự nhận dấu , hoặc ;, có ngoặc kép, BOM) -> [{ cột: giá trị }]. Tên cột viết thường.
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '')
  const first = text.split(/\r?\n/, 1)[0]
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === delim) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''; rows.push(row); row = []
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }

  const lines = rows.filter((r) => r.some((x) => x.trim() !== ''))
  if (!lines.length) return []
  const keys = lines[0].map((k) => k.trim().toLowerCase())
  return lines.slice(1).map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}

export function toCsv(rows, cols) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n')
}

// Thêm BOM để Excel đọc đúng tiếng Việt
export function downloadCsv(filename, rows, cols) {
  const blob = new Blob(['\uFEFF' + toCsv(rows, cols)], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
