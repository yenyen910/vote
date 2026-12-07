export function normalizeSecretInput(input) {
  return extractSecret(input)
}
function extractSecret(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''

  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw

  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

function base32ToBytes(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = extractSecret(secret)

  let bits = 0
  let value = 0
  const out = []

  for (let i = 0; i < clean.length; i++) {
    const idx = alphabet.indexOf(clean[i])
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

export async function generateTOTP(secret, step = 30, digits = 6, algorithm = 'SHA-1') {
  const keyBytes = base32ToBytes(secret)
  if (!keyBytes.length) return { code: '------', remaining: 0 }

  const epoch = Math.floor(Date.now() / 1000)
  const counter = Math.floor(epoch / step)
  const remaining = step - (epoch % step)

  const buf = new ArrayBuffer(8)
  const view = new DataView(buf)
  view.setBigUint64(0, BigInt(counter), false)

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign']
  )

  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, buf))
  const offset = sig[sig.length - 1] & 0x0f
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff)

  const mod = 10 ** digits
  const code = String(binary % mod).padStart(digits, '0')
  return { code, remaining }
}
