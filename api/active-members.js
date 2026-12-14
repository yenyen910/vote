export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY

  if (!supabaseUrl || !anonKey) {
    return res.status(500).json({ error: 'Missing Supabase URL or anon key' })
  }

  try {
    const rawWindow =
      req.method === 'POST'
        ? req.body?.p_window_minutes
        : req.query?.p_window_minutes

    const parsedWindow = Number(rawWindow)
    const windowMinutes =
      Number.isFinite(parsedWindow) && parsedWindow > 0
        ? Math.max(1, Math.min(120, Math.floor(parsedWindow)))
        : 15

    const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/get_active_done_members_count`
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_window_minutes: windowMinutes }),
    })

    const responseText = await upstream.text()
    if (!upstream.ok) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(upstream.status).send(responseText)
    }

    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=30')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(200).send(responseText)
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(500).json({ error: err?.message || 'Upstream fetch failed' })
  }
}
