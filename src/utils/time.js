const pad = (n) => String(n).padStart(2, '0')

// Thời gian còn lại tới mốc iso, dạng hh:mm:ss (giờ có thể > 24). Trả '' khi đã hết.
export function countdownClock(iso) {
  const s = Math.floor((new Date(iso) - Date.now()) / 1000)
  if (s <= 0) return ''
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

// 24 -> "1 ngày", 36 -> "36 giờ"
export const hoursText = (h) => (h >= 24 && h % 24 === 0 ? `${h / 24} ngày` : `${h} giờ`)
