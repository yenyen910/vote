// Gửi mã đăng nhập qua email (Resend). Chạy trên Supabase Edge Function, key không lộ ra trình duyệt.
// Secrets cần đặt: RESEND_API_KEY, MAIL_FROM (vd: "Bảng tin <noreply@domain-cua-ban.com>"), SITE_URL (không bắt buộc)
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type User = { id: string; name: string; email: string | null; code: string }

const FROM = Deno.env.get('MAIL_FROM')!
const KEY = Deno.env.get('RESEND_API_KEY')!
const SITE = Deno.env.get('SITE_URL') ?? ''

const buildMail = (u: User) => ({
  from: FROM,
  to: [u.email],
  subject: 'Mã đăng nhập Bảng tin chung cư',
  html: `<p>Chào ${esc(u.name)},</p>
<p>Mã đăng nhập của bạn:</p>
<p style="font-size:26px;font-weight:700;letter-spacing:4px">${esc(u.code)}</p>
${SITE ? `<p>Đăng nhập tại: <a href="${esc(SITE)}">${esc(SITE)}</a></p>` : ''}
<p>Vui lòng không chia sẻ mã này cho người khác.</p>`,
})

async function resend(path: string, body: unknown) {
  const res = await fetch(`https://api.resend.com/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, message: (data as { message?: string }).message ?? `Lỗi ${res.status}` }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { code, user_ids } = await req.json()
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // Chỉ admin mới được gửi
    const { data: admin } = await db.from('users').select('id')
      .eq('code', String(code ?? '').trim().toUpperCase()).eq('role', 'admin').maybeSingle()
    if (!admin) return json({ error: 'Bạn không có quyền gửi mã.' }, 403)
    if (!Array.isArray(user_ids) || user_ids.length === 0 || user_ids.length > 100) {
      return json({ error: 'Danh sách người nhận không hợp lệ.' }, 400)
    }
    if (!KEY || !FROM) return json({ error: 'Chưa cấu hình RESEND_API_KEY / MAIL_FROM.' }, 500)

    const { data: users } = await db.from('users').select('id,name,email,code').in('id', user_ids)
    const result = new Map<string, string | null>() // id -> null (đã gửi) | thông báo lỗi
    const targets: User[] = []
    for (const u of (users ?? []) as User[]) u.email ? targets.push(u) : result.set(u.id, 'Chưa có email')

    // Gửi theo lô; nếu lô lỗi (vd 1 email sai định dạng) thì gửi từng người để biết ai lỗi
    const batch = await resend('emails/batch', targets.map(buildMail))
    if (batch.ok) targets.forEach((u) => result.set(u.id, null))
    else {
      for (const u of targets) {
        const r = await resend('emails', buildMail(u))
        result.set(u.id, r.ok ? null : r.message)
        await sleep(600) // Resend giới hạn ~2 request/giây
      }
    }

    const now = new Date().toISOString()
    const results = [...result].map(([id, error]) => ({ id, status: error ? 'error' : 'sent', error: error ?? undefined }))
    await Promise.all(results.map((r) =>
      db.from('users').update({ mail_status: r.status, mail_sent_at: now }).eq('id', r.id)))
    return json({ results })
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})
