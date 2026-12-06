import { syncWeyoung } from '../scripts/sync-weyoung.mjs'

let lastRun = 0

export default async function handler(req, res) {
  const now = Date.now()
  if (now - lastRun < 15000) {
    return res.status(200).json({ ok: true, cached: true })
  }
  try {
    lastRun = now
    const result = await syncWeyoung()
    return res.status(200).json({ ok: true, ...result })
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message })
  }
}
