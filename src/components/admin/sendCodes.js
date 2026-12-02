import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import nodemailer from "npm:nodemailer@6.9.13"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })

  try {
    const { code, user_ids } = await req.json()
    if (!code || !Array.isArray(user_ids) || !user_ids.length) {
      return json({ error: "Thiếu dữ liệu gửi mail" }, 400)
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    )

    // 1. Kiểm tra mã Admin gọi hàm
    const { data: admin } = await supabase
      .from("users")
      .select("role")
      .eq("code", String(code).trim().toUpperCase())
      .single()

    if (!admin || admin.role !== "admin") {
      return json({ error: "Không có quyền quản trị" }, 403)
    }

    // 2. Lấy danh sách Cổ Đông cần gửi
    const { data: targets, error: fetchErr } = await supabase
      .from("users")
      .select("id, name, email, code")
      .in("id", user_ids)

    if (fetchErr) throw fetchErr

    // 3. Cấu hình kết nối SMTP Gmail cá nhân
    const gmailUser = Deno.env.get("GMAIL_USER")!
    const gmailPass = Deno.env.get("GMAIL_APP_PASSWORD")!
    const appUrl = Deno.env.get("APP_URL") || "https://bang-tin-chung-cu.vercel.app"

    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    })

    const results = []

    for (const u of targets || []) {
      if (!u.email) {
        results.push({ id: u.id, status: "error", error: "Chưa có email" })
        continue
      }

      try {
        await transporter.sendMail({
          from: `"Đại hội Cổ Đông" <${gmailUser}>`,
          to: u.email.trim(),
          subject: `[Đại hội Cổ Đông] Mã tham gia của bạn: ${u.code}`,
          html: `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 520px;">
              <h2 style="color: #1e293b; margin-bottom: 8px;">Chào mừng quý Cổ Đông ${u.name || ""},</h2>
              <p>Mã truy cập đại hội của bạn đã được cấp:</p>
              <div style="font-size: 26px; font-weight: bold; letter-spacing: 5px; padding: 14px 22px; background: #f1f5f9; border-radius: 8px; display: inline-block; color: #0f172a; margin: 8px 0;">
                ${u.code}
              </div>
              <p>Vui lòng truy cập tại <a href="${appUrl}">${appUrl}</a> và nhập mã trên để vào đại hội.</p>
            </div>
          `,
        })

        await supabase
          .from("users")
          .update({ mail_status: "sent", mail_sent_at: new Date().toISOString() })
          .eq("id", u.id)

        results.push({ id: u.id, status: "sent" })
      } catch (err) {
        await supabase
          .from("users")
          .update({ mail_status: "error" })
          .eq("id", u.id)

        results.push({ id: u.id, status: "error", error: err.message })
      }
    }

    return json({ results })
  } catch (err) {
    return json({ error: err.message || "Lỗi hệ thống" }, 500)
  }
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  })
}
