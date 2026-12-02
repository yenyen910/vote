import { supabase } from '../config/supabase.js'
import { MAIL_CHUNK } from '../config/constants.js'
import { getCode } from './session.js'

// -> [{ id, status: 'sent' | 'error', error? }]
export async function sendCodes(userIds, onProgress) {
  const results = []
  for (let i = 0; i < userIds.length; i += MAIL_CHUNK) {
    const ids = userIds.slice(i, i + MAIL_CHUNK)
    const { data, error } = await supabase.functions.invoke('smooth-handler', {
      body: { code: getCode(), user_ids: ids },
    })
    if (error || data?.error) {
      let detail = data?.error
      if (!detail && error?.context) {
        try {
          const text = await error.context.text()
          try {
            const parsed = JSON.parse(text)
            detail = parsed?.error || parsed?.message || text
          } catch {
            detail = text
          }
        } catch {}
      }
      const msg = detail || error?.message || 'Không gọi được dịch vụ gửi email'
      ids.forEach((id) => results.push({ id, status: 'error', error: msg }))
    } else results.push(...data.results)
    onProgress?.(Math.min(i + MAIL_CHUNK, userIds.length), userIds.length)
  }
  return results
}
