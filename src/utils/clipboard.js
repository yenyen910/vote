export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { /* thử cách cũ */ }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.cssText = 'position:fixed;opacity:0'
  document.body.append(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  return ok
}
