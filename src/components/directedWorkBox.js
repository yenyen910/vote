import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { copyText } from '../utils/clipboard.js'
import { toast } from './toast.js'

const COOLDOWN_COLLAPSE_THRESHOLD_SEC = 5 * 60 // 300s

function formatSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const rem = s % 60
  return [hrs, mins, rem].map((n) => String(n).padStart(2, '0')).join(':')
}

function normalizeTotpSecret(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

function base32ToBytes(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = normalizeTotpSecret(base32)
  let bits = 0
  let value = 0
  const bytes = []

  for (let i = 0; i < clean.length; i++) {
    const idx = alphabet.indexOf(clean[i])
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(bytes)
}

async function generateTotpCode(secretInput, period = 30, digits = 6) {
  const keyBytes = base32ToBytes(secretInput)
  if (!keyBytes.length || !globalThis.crypto?.subtle) return '------'

  const counter = Math.floor(Date.now() / 1000 / period)
  const msg = new ArrayBuffer(8)
  const view = new DataView(msg)
  view.setUint32(0, Math.floor(counter / 0x100000000), false)
  view.setUint32(4, counter >>> 0, false)

  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  )
  const sig = await globalThis.crypto.subtle.sign('HMAC', cryptoKey, msg)
  const hash = new Uint8Array(sig)
  const offset = hash[hash.length - 1] & 0x0f
  const binary =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff)

  const otp = binary % 10 ** digits
  return String(otp).padStart(digits, '0')
}

function dedupeItems(list = []) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const key = String(item.assignment_id || item.id || item.identifier || '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

export function evaluateDirectedState(list = []) {
  const arr = dedupeItems(list)
  if (!arr.length) {
    return {
      visible: false,
      hasAvailable: false,
      allCooldownOver5Min: false,
      shouldCollapseBelowTotal: false,
      availableItems: [],
      cooldownItems: [],
    }
  }

  const availableItems = []
  const cooldownItems = []

  for (const item of arr) {
    const cd = Number(item.cooldown_remaining_sec) || 0
    if (item.directed_state === 'available' && cd <= 0) {
      availableItems.push(item)
    } else if (item.directed_state === 'cooldown' || cd > 0) {
      cooldownItems.push(item)
    }
  }

  const hasAvailable = availableItems.length > 0
  const allCooldownOver5Min =
    !hasAvailable &&
    cooldownItems.length > 0 &&
    cooldownItems.every((x) => (Number(x.cooldown_remaining_sec) || 0) > COOLDOWN_COLLAPSE_THRESHOLD_SEC)

  return {
    visible: true,
    hasAvailable,
    allCooldownOver5Min,
    shouldCollapseBelowTotal: allCooldownOver5Min,
    availableItems,
    cooldownItems,
  }
}

/**
 * Sắp xếp thứ tự giữa Khung Chỉ Định và Khung Chung trong container cha:
 * - Khi tất cả acc chỉ định cooldown > 5 phút: đẩy Khung chung lên trên Khung Chỉ Định.
 * - Ngược lại (khi có acc chỉ định khả dụng hoặc cooldown <= 5 phút): đưa Khung Chỉ Định lên trên Khung Chung.
 */
export function applyDirectedAndGeneralOrder(parentEl, directedBoxEl, generalBoxEl, state) {
  if (!parentEl || !directedBoxEl || !generalBoxEl) return
  if (directedBoxEl.parentElement !== parentEl) parentEl.append(directedBoxEl)
  if (generalBoxEl.parentElement !== parentEl) parentEl.append(generalBoxEl)

  if (state?.visible && state.allCooldownOver5Min) {
    if (generalBoxEl.nextElementSibling !== directedBoxEl) {
      parentEl.insertBefore(generalBoxEl, directedBoxEl)
    }
  } else if (state?.visible) {
    if (directedBoxEl.nextElementSibling !== generalBoxEl) {
      parentEl.insertBefore(directedBoxEl, generalBoxEl)
    }
  }
}

export function mountDirectedWorkBox(hostEl, opts = {}) {
  let alive = true
  let collapsed = false
  let lastAutoCollapsed = null
  let rtTimer = null
  let tickTimer = null
  let items = []

  const open2faMap = new Map()
  const showPassMap = new Map()
  const showSecretKeyMap = new Map()
  const customSecretMap = new Map()
  const otpCodeMap = new Map()

  const boxEl = h('div', {
    class: 'card directed-work-box',
    style:
      'display:none;margin-bottom:12px;padding:14px 16px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,0.05);',
  })
  hostEl.append(boxEl)

  async function refreshOtpForAcc(accKey, secretVal) {
    const clean = normalizeTotpSecret(secretVal)
    if (!clean) {
      otpCodeMap.set(accKey, '------')
      return
    }
    const code = await generateTotpCode(clean)
    if (alive) otpCodeMap.set(accKey, code)
  }

  async function handleDone(acc) {
    try {
      await rpcAuthed('member_complete_assignment', {
        p_assignment_id: acc.assignment_id ?? null,
        p_account_id: acc.id,
      })
      toast(`Đã hoàn tất acc chỉ định ${acc.identifier || ''}`, 'ok')
      await refresh(true)
      if (typeof opts.onDoneAccount === 'function') {
        await opts.onDoneAccount(acc)
      }
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  async function handleReportError(acc) {
    try {
      await rpcAuthed('member_report_assignment_error', {
        p_assignment_id: acc.assignment_id ?? null,
        p_account_id: acc.id,
      }).catch(async () => {
        await rpcAuthed('member_complete_assignment', {
          p_assignment_id: acc.assignment_id ?? null,
          p_account_id: acc.id,
        })
      })
      toast(`Đã báo lỗi acc ${acc.identifier || ''}`, 'ok')
      await refresh(true)
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  function renderAccountCard(acc) {
    const key = String(acc.assignment_id || acc.id || acc.identifier)
    const cdSec = Number(acc.cooldown_remaining_sec) || 0
    const isAvail = acc.directed_state === 'available' && cdSec <= 0

    const typeLabel = (acc.type || 'acc').toLowerCase() === 'gmail' ? 'Gmail' : (acc.type || 'ACC').toUpperCase()
    const passVal = acc.secret_ref || ''
    const isPassShown = !!showPassMap.get(key)
    const is2faOpen = open2faMap.has(key) ? !!open2faMap.get(key) : true
    const isKeyShown = !!showSecretKeyMap.get(key)
    const activeSecret = customSecretMap.has(key)
      ? customSecretMap.get(key)
      : normalizeTotpSecret(acc.totp_secret || '')
    const otpCode = otpCodeMap.get(key) || '------'

    // Phần 1: Loại + Identifier + Copy
    const row1 = h(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:10px;min-width:0;flex:1;' },
        h('strong', { style: 'font-size:14px;color:#0f172a;flex-shrink:0;' }, typeLabel),
        h(
          'span',
          {
            style:
              'font-size:13.5px;color:#1e293b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
            title: acc.identifier || '',
          },
          acc.identifier || '—'
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          style: 'border:1px solid #cbd5e1;border-radius:8px;padding:5px 12px;font-weight:600;',
          onclick: async () => {
            const ok = await copyText(acc.identifier || '')
            toast(ok ? 'Đã copy tài khoản' : 'Không copy được', ok ? 'ok' : 'err')
          },
        },
        'Copy'
      )
    )

    // Phần 2: MK + Hiện/Ẩn + Copy + 2FA ▾
    const passDisplay = passVal ? (isPassShown ? passVal : '••••••') : '••••••'
    const row2 = h(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:8px;',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;min-width:0;' },
        h(
          'span',
          {
            style:
              'padding:2px 7px;border-radius:6px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:700;',
          },
          'MK'
        ),
        h(
          'span',
          {
            style:
              'font-size:13.5px;color:#0f172a;font-family:monospace;letter-spacing:1px;overflow:hidden;text-overflow:ellipsis;',
          },
          passDisplay
        )
      ),
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            style: 'border:1px solid #e2e8f0;border-radius:8px;padding:4px 10px;font-size:12.5px;',
            onclick: () => {
              showPassMap.set(key, !isPassShown)
              render()
            },
          },
          isPassShown ? 'Ẩn' : 'Hiện'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            style: 'border:1px solid #cbd5e1;border-radius:8px;padding:4px 10px;font-size:12.5px;font-weight:600;',
            onclick: async () => {
              const ok = await copyText(passVal)
              toast(ok ? 'Đã copy mật khẩu' : 'Không có mật khẩu để copy', ok ? 'ok' : 'err')
            },
          },
          'Copy'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-ghost btn-sm',
            style:
              'border:1px solid #cbd5e1;border-radius:8px;padding:4px 10px;font-size:12.5px;font-weight:600;',
            onclick: () => {
              open2faMap.set(key, !is2faOpen)
              render()
            },
          },
          `🔐 2FA ${is2faOpen ? '▴' : '▾'}`
        )
      )
    )

    // Phần 3: Khung 2FA (Secret input + Xóa + mã OTP + Refresh + Ẩn/Hiện key + Copy)
    let row3 = null
    if (is2faOpen) {
      const secretInput = h('input', {
        type: 'text',
        class: 'input',
        placeholder: 'Dán Secret 2FA (hoặc otpauth://)...',
        value: activeSecret,
        style:
          'flex:1;min-width:180px;border:2px solid #1e293b;border-radius:8px;padding:6px 10px;font-size:13px;',
        oninput: async (e) => {
          const val = e.target.value
          customSecretMap.set(key, val)
          await refreshOtpForAcc(key, val)
          render()
        },
      })

      const clearSecretBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          style: 'border:1px solid #cbd5e1;border-radius:8px;padding:5px 10px;font-size:12.5px;',
          onclick: () => {
            customSecretMap.set(key, '')
            otpCodeMap.set(key, '------')
            render()
          },
        },
        'Xóa'
      )

      const otpDisplayText = isKeyShown ? (activeSecret || '------') : otpCode

      const row3Otp = h(
        'div',
        {
          style:
            'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:8px;',
        },
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;' },
          h(
            'span',
            {
              style:
                'font-family:monospace;font-size:14px;font-weight:700;letter-spacing:3px;color:#0f172a;',
            },
            otpDisplayText
          ),
          h(
            'button',
            {
              type: 'button',
              title: 'Làm mới mã 2FA',
              style:
                'width:26px;height:26px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-size:12px;',
              onclick: async () => {
                await refreshOtpForAcc(key, activeSecret)
                render()
              },
            },
            '↻'
          )
        ),
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:6px;' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              style: 'border:1px solid #cbd5e1;border-radius:8px;padding:4px 10px;font-size:12.5px;',
              onclick: () => {
                showSecretKeyMap.set(key, !isKeyShown)
                render()
              },
            },
            isKeyShown ? 'Hiện mã' : 'Ẩn key'
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              style:
                'border:1px solid #1e293b;border-radius:8px;padding:4px 12px;font-size:12.5px;font-weight:700;',
              onclick: async () => {
                const toCopy = isKeyShown ? activeSecret : (otpCode !== '------' ? otpCode : activeSecret)
                const ok = await copyText(toCopy)
                toast(ok ? 'Đã copy 2FA' : 'Không copy được 2FA', ok ? 'ok' : 'err')
              },
            },
            'Copy'
          )
        )
      )

      row3 = h(
        'div',
        {
          style:
            'margin-top:10px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;',
        },
        h('div', { style: 'display:flex;align-items:center;gap:8px;' }, secretInput, clearSecretBtn),
        row3Otp
      )
    }

    // Phần 4: Nút Done & Nút ⚠ Lỗi
    const row4 = h(
      'div',
      {
        style:
          'display:flex;align-items:center;gap:10px;margin-top:10px;',
      },
      isAvail
        ? h(
            'button',
            {
              type: 'button',
              style:
                'flex:1;padding:8px 14px;border-radius:8px;border:none;background:#1e293b;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;',
              onclick: () => handleDone(acc),
            },
            'Done'
          )
        : h(
            'div',
            {
              style:
                'flex:1;padding:8px 12px;border-radius:8px;background:#fef3c7;color:#92400e;font-size:12.5px;font-weight:700;text-align:center;',
            },
            cdSec > 0 ? `Cooldown ${formatSec(cdSec)}` : acc.directed_state || 'Chờ'
          ),
      h(
        'button',
        {
          type: 'button',
          style:
            'padding:8px 16px;border-radius:8px;border:none;background:#dc2626;color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;flex-shrink:0;',
          onclick: () => handleReportError(acc),
        },
        '⚠ Lỗi'
      )
    )

    return h(
      'div',
      {
        style:
          'padding:12px 14px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;',
      },
      row1,
      row2,
      row3,
      row4
    )
  }

  function render() {
    items = dedupeItems(items)
    const state = evaluateDirectedState(items)

    if (!state.visible) {
      boxEl.style.display = 'none'
      boxEl.replaceChildren()
      opts.onStateChange?.(state, items)
      return
    }

    // Tất cả acc được giao đều cooldown > 5 phút -> thu gọn và đẩy khung chung lên trên
    if (state.hasAvailable) {
      collapsed = false
      lastAutoCollapsed = false
    } else if (state.allCooldownOver5Min && lastAutoCollapsed !== true) {
      collapsed = true
      lastAutoCollapsed = true
    }

    if (opts.generalBoxEl && boxEl.parentElement) {
      applyDirectedAndGeneralOrder(boxEl.parentElement, boxEl, opts.generalBoxEl, state)
    }

    boxEl.style.display = ''

    const maxCdSec = state.cooldownItems.reduce(
      (max, x) => Math.max(max, Number(x.cooldown_remaining_sec) || 0),
      0
    )

    const toggleBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        style: 'border:1px solid #e2e8f0;border-radius:8px;padding:4px 10px;font-weight:600;',
        onclick: () => {
          collapsed = !collapsed
          render()
        },
      },
      collapsed ? 'Mở rộng' : 'Thu gọn'
    )

    const header = h(
      'div',
      {
        style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h('strong', { style: 'font-size:15px;color:#0f172a;' }, 'Acc Chỉ Định'),
        h(
          'span',
          { style: 'font-size:12.5px;color:#2563eb;font-weight:700;' },
          state.hasAvailable
            ? `${state.availableItems.length} khả dụng`
            : maxCdSec > 0
            ? `Cooldown còn ${formatSec(maxCdSec)}`
            : 'Đã xử lý'
        )
      ),
      toggleBtn
    )

    if (collapsed) {
      boxEl.replaceChildren(header)
      opts.onStateChange?.(state, items)
      return
    }

    const listEl = h(
      'div',
      { style: 'display:flex;flex-direction:column;gap:10px;margin-top:12px;' },
      ...items.map((acc) => renderAccountCard(acc))
    )

    boxEl.replaceChildren(header, listEl)
    opts.onStateChange?.(state, items)
  }

  async function refresh(notifyParent = false) {
    if (!alive) return
    try {
      const res = await rpcAuthed('member_list_directed_accounts')
      if (!alive) return
      items = dedupeItems(Array.isArray(res) ? res : [])
      await Promise.all(
        items.map((acc) => {
          const key = String(acc.assignment_id || acc.id || acc.identifier)
          const secret = customSecretMap.has(key) ? customSecretMap.get(key) : acc.totp_secret
          return refreshOtpForAcc(key, secret)
        })
      )
      render()
      if (notifyParent) {
        opts.onStateChange?.(evaluateDirectedState(items), items)
      }
    } catch (err) {
      if (alive) toast(err.message, 'err')
    }
  }

  tickTimer = setInterval(async () => {
    if (!alive || document.hidden || !items.length) return
    let changed = false
    for (const acc of items) {
      if ((Number(acc.cooldown_remaining_sec) || 0) > 0) {
        acc.cooldown_remaining_sec = Number(acc.cooldown_remaining_sec) - 1
        changed = true
      }
    }
    const secInPeriod = Math.floor(Date.now() / 1000) % 30
    if (secInPeriod === 0) {
      for (const acc of items) {
        const key = String(acc.assignment_id || acc.id || acc.identifier)
        const secret = customSecretMap.has(key) ? customSecretMap.get(key) : acc.totp_secret
        if (normalizeTotpSecret(secret)) {
          await refreshOtpForAcc(key, secret)
          changed = true
        }
      }
    }
    if (changed) render()
  }, 1000)

  const unsub = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) refresh(true)
      }, 1500)
    },
    ['accounts', 'assignments']
  )

  refresh(true)

  return {
    refresh,
    element: boxEl,
    destroy: () => {
      alive = false
      clearInterval(tickTimer)
      clearTimeout(rtTimer)
      unsub()
      boxEl.remove()
    },
  }
}
