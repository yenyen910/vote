// scripts/sync-weyoung.mjs
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY

// Điền đủ 3 awardId (26: WeYoung Artist, 27: Best Fandom Forever, 28: Best FanMeeting Of The Year)
const AWARDS = [
  { id: '26', name: 'WeYoung Artist' },
  { id: '27', name: 'Best Fandom Forever' },
  { id: '28', name: 'Best FanMeeting Of The Year' },
]

const WEYOUNG_ENDPOINT =
  'https://voting.net-solutions.vn/voting-backend/v1/vote/IjxdmHfe/final-candidates-count'

const WEYOUNG_HEADERS = {
  accept: '*/*',
  'accept-language': 'en-US,en;q=0.9,vi;q=0.8',
  'content-type': 'application/json',
  origin: 'https://weyoung.vn',
  origin_test: 'server',
  referer: 'https://weyoung.vn/',
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
}

async function fetchAwardCandidates(award) {
  const url = `${WEYOUNG_ENDPOINT}?awards=${encodeURIComponent(award.id)}&sortBy=3&order=3`
  const res = await fetch(url, { headers: WEYOUNG_HEADERS })
  if (!res.ok) {
    throw new Error(`WeYoung API HTTP ${res.status} (awards=${award.id})`)
  }

  const json = await res.json()
  const list = json?.data?.finalCandidates || []
  const now = new Date().toISOString()

  return list
    .map((entry) => {
      const c = entry?.finalCandidate || {}
      const rawId = String(c.id ?? '').trim()
      const name = String(c.name ?? c.title ?? '').trim().replace(/\s+/g, ' ')
      const sapo = String(c.sapo ?? '').trim().replace(/\s+/g, ' ')
      const votes = Number(entry?.voteCount ?? 0) || 0

      return {
        candidate_id: `wy_${award.id}_${rawId || name}`,
        award_id: String(c.awardId ?? award.id),
        award_name: String(c.awardName ?? award.name).trim(),
        name,
        sapo,
        avatar: c.avatar || null,
        votes,
        updated_at: now,
      }
    })
    .filter((row) => row.name)
}

async function sbRest(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      ...(options.headers || {}),
    },
  })
  if (!res.ok) {
    throw new Error(`Supabase ${path} lỗi (${res.status}): ${await res.text()}`)
  }
  return res
}

export async function syncWeyoung() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY')
  }

  const prevRes = await sbRest('wy_latest?select=candidate_id,votes')
  const prevRows = prevRes.ok ? await prevRes.json() : []
  const prevMap = new Map(prevRows.map((r) => [String(r.candidate_id), Number(r.votes)]))

  const latestRows = []
  for (const award of AWARDS) {
    const items = await fetchAwardCandidates(award)
    latestRows.push(...items)
  }

  if (!latestRows.length) {
    return { total: 0, changed: 0 }
  }

  await sbRest('wy_latest?on_conflict=candidate_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(latestRows),
  })

  const historyRows = latestRows
    .filter((r) => prevMap.get(r.candidate_id) !== r.votes)
    .map((r) => ({
      award_id: r.award_id,
      candidate_id: r.candidate_id,
      name: r.name,
      votes: r.votes,
      ts: r.updated_at,
    }))

  if (historyRows.length > 0) {
    await sbRest('wy_history', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(historyRows),
    })
  }

  return { total: latestRows.length, changed: historyRows.length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  syncWeyoung()
    .then((r) => console.log('Đồng bộ WeYoung thành công:', r))
    .catch((err) => {
      console.error(err)
      process.exit(1)
    })
}
