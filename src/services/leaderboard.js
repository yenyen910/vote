import { rpcAuthed } from './api.js'

export const getMini = () => rpcAuthed('leaderboard_mini')
export const getMainUrl = () => rpcAuthed('get_main_leaderboard_url')

// BXH chính lấy từ web khác. Đổi định dạng API ở ĐÂY: kết quả phải là [{ name, value }].
export async function getMain(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('Không tải được BXH')
  const data = await res.json()
  const list = Array.isArray(data) ? data : data.data ?? data.items ?? []
  return list.slice(0, 20).map((x) => ({
    name: x.name ?? x.username ?? x.user ?? '',
    value: x.score ?? x.count ?? x.points ?? x.value ?? 0,
  }))
}
