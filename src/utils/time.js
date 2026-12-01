export function cooldownText(iso) {
  const m = Math.floor((new Date(iso) - Date.now()) / 60000)
  if (m <= 0) return 'Sẵn sàng'
  const d = Math.floor(m / 1440), hr = Math.floor((m % 1440) / 60), mi = m % 60
  return 'Còn ' + (d ? `${d} ngày ${hr} giờ` : hr ? `${hr} giờ ${mi} phút` : `${mi} phút`)
}

// 24 -> "1 ngày", 36 -> "36 giờ"
export const hoursText = (h) => (h >= 24 && h % 24 === 0 ? `${h / 24} ngày` : `${h} giờ`)
