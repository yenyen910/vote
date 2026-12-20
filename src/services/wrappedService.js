import { supabase } from '../config/supabase.js'

function parseVnDateTime(value) {
  if (!value) return null
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).formatToParts(d)

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  return {
    time: `${map.hour}:${map.minute}`,
    date: `${map.day}/${map.month}/${map.year}`,
  }
}

export function formatDurationParts(totalMinutes = 0) {
  const safeMins = Math.max(0, Math.round(Number(totalMinutes || 0)))
  const hours = Math.floor(safeMins / 60)
  const minutes = safeMins % 60

  let label = `${minutes} phút`
  if (hours > 0 && minutes > 0) {
    label = `${hours} giờ ${minutes} phút`
  } else if (hours > 0 && minutes === 0) {
    label = `${hours} giờ`
  }

  const compactLabel =
    hours > 0 && minutes > 0
      ? `${hours}h${minutes}p`
      : hours > 0
        ? `${hours}h`
        : `${minutes}p`

  return {
    hours,
    minutes,
    totalMinutes: safeMins,
    label,
    compactLabel,
  }
}

export function normalizeWrappedData(raw = {}) {
  const dailyVotes = Array.isArray(raw.dailyVotes) ? raw.dailyVotes : []
  const totalVotes =
    typeof raw.totalVotes === 'number'
      ? Number(raw.totalVotes)
      : dailyVotes.reduce((sum, d) => sum + Number(d.votes || 0), 0)

  const peakEntry = dailyVotes.reduce(
    (best, cur) => (Number(cur.votes || 0) > Number(best.votes || 0) ? cur : best),
    { day: '01/12', votes: 0 }
  )

  const hourSlots = Array.isArray(raw.hourSlots) ? raw.hourSlots : []
  const topSlot = hourSlots.reduce(
    (best, cur) => (Number(cur.pct || 0) > Number(best.pct || 0) ? cur : best),
    { label: '21:00 – 23:59', pct: 0 }
  )

  const storms = Array.isArray(raw.storms) ? raw.storms : []
  const stormCheckedCount = storms.filter((s) => Boolean(s.checked)).length

  const totalMinutes =
    typeof raw.totalMinutes === 'number'
      ? Number(raw.totalMinutes)
      : Number(raw.totalHours || 0) * 60

  const duration = formatDurationParts(totalMinutes)
  const rawDay = String(peakEntry.day || '01/12')
  const peakDay = rawDay.includes('/2026') ? rawDay : `${rawDay}/2026`

  const joinedParsed = parseVnDateTime(raw.joinedAt || raw.joined_at)
  const firstVoteParsed = parseVnDateTime(raw.firstVoteAt || raw.first_vote_at)

  return {
    memberId: raw.id,
    highlightName: raw.displayName || 'Cổ Đông',
    joinedTime: joinedParsed?.time || '--:--',
    joinedDate: joinedParsed?.date || '--/--/2026',
    firstVoteTime: firstVoteParsed?.time || '--:--',
    firstVoteDate: firstVoteParsed?.date || '--/--/2026',
    daysCount: dailyVotes.length || 0,
    peakDay,
    peakVotes: Number(peakEntry.votes || 0),
    totalVotes: Number(totalVotes || 0),
    dailyVotes,
    streak: Number(raw.streak || 0),
    peakRange: topSlot.label,
    hourSlots,
    storms,
    stormCheckedCount,
    rank: raw.rank === null || raw.rank === undefined ? null : Number(raw.rank),
    percentileTop: Number(raw.percentileTop || 20),
    totalMinutes: duration.totalMinutes,
    totalHours: duration.hours,
    durationLabel: duration.label,
    durationCompact: duration.compactLabel,
    voted15to19Dec19: Boolean(raw.voted15to19Dec19),
    voted21to24Dec19: Boolean(raw.voted21to24Dec19),
    teamName: raw.teamName || 'Đại hội Cổ Đông',
  }
}

export async function fetchMemberWrappedData(userIdOrEmail) {
  const key = String(userIdOrEmail || '').trim()
  if (!key) {
    throw new Error('Không tìm thấy định danh người dùng để tải Wrapped 2026.')
  }

  const { data, error } = await supabase.rpc('get_member_wrapped_2026', {
    p_user_id: key,
  })

  if (error) {
    throw error
  }

  return normalizeWrappedData(data || {})
}