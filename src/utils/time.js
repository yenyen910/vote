const pad = (n) => String(n).padStart(2, '0')

export function cooldownText(iso) {
  const sec = Math.floor((new Date(iso) - Date.now()) / 1000)
  if (Number.isNaN(sec) || sec <= 0) return 'Sẵn sàng'
  const hr = Math.floor(sec / 3600)
  const mi = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return `Còn ${pad(hr)}:${pad(mi)}:${pad(s)}`
}

// 24 -> "1 ngày", 36 -> "36 giờ"
export const hoursText = (h) => (h >= 24 && h % 24 === 0 ? `${h / 24} ngày` : `${h} giờ`)
