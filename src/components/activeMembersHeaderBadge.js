import { h } from '../utils/dom.js'
import { rpc } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { EVENTS } from '../config/constants.js'

const CLIENT_CACHE_TTL_MS = 10_000
const POLL_INTERVAL_MS = 60_000

function normalizeRole(val) {
  return String(val ?? '').trim().toLowerCase()
}

function extractRoleFromObject(obj) {
  if (!obj || typeof obj !== 'object') return ''
  return (
    obj.role ||
    obj.user_role ||
    obj.userRole ||
    obj.user?.role ||
    obj.profile?.role ||
    obj.member?.role ||
    obj.session?.role ||
    ''
  )
}

function getStoredCode(opts = {}) {
  if (opts?.code) return String(opts.code).trim()
  try {
    return String(
      window.localStorage?.getItem('bb_code') ||
      window.sessionStorage?.getItem('bb_code') ||
      ''
    ).trim()
  } catch {
    return ''
  }
}

function detectCurrentRole(opts = {}) {
  if (opts?.isAdmin === true) return 'admin'

  const explicit = extractRoleFromObject(opts)
  if (explicit) return normalizeRole(explicit)

  try {
    for (const storage of [window.sessionStorage, window.localStorage]) {
      if (!storage) continue

      for (const key of ['role', 'user_role', 'userRole', 'current_role']) {
        const direct = storage.getItem(key)
        if (direct) return normalizeRole(direct)
      }

      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i)
        if (!key) continue
        const raw = storage.getItem(key)
        if (!raw) continue
        const trimmed = raw.trim()
        if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) continue
        const parsed = JSON.parse(trimmed)
        const found = extractRoleFromObject(parsed)
        if (found) return normalizeRole(found)
      }
    }
  } catch {
    // Bỏ qua nếu storage không truy cập được
  }

  return ''
}

function parseCountPayload(data) {
  if (typeof data === 'number') return data
  if (typeof data === 'string' && data.trim() !== '' && !Number.isNaN(Number(data))) {
    return Number(data)
  }
  if (data && typeof data === 'object') {
    const candidate =
      data.count ??
      data.active_members ??
      data.activeCount ??
      data.active_count ??
      data.total ??
      data.value ??
      data.data
    if (typeof candidate === 'number') return candidate
    if (typeof candidate === 'string' && candidate.trim() !== '' && !Number.isNaN(Number(candidate))) {
      return Number(candidate)
    }
  }
  return NaN
}

async function fetchActiveDoneMembersCount(windowMinutes, code = '') {
  const params = new URLSearchParams({
    p_window_minutes: String(windowMinutes),
  })
  if (code) {
    params.set('p_code', code)
  }

  try {
    const resp = await fetch(`/api/active-members?${params.toString()}`, {
      method: 'GET',
      headers: code ? { 'x-user-code': code } : undefined,
    })
    const contentType = resp.headers.get('content-type') || ''
    if (resp.ok && contentType.includes('application/json')) {
      const data = await resp.json()
      const parsed = parseCountPayload(data)
      if (Number.isFinite(parsed)) return parsed
    }
  } catch {
    // Thử fallback qua RPC bên dưới
  }

  const rpcData = await rpc('get_active_done_members_count', {
    p_window_minutes: windowMinutes,
  })
  return parseCountPayload(rpcData)
}

export function mountActiveMembersHeaderBadge(headerTargetEl, opts = {}) {
  if (!headerTargetEl) return () => {}

  const role = detectCurrentRole(opts)
  if (role !== 'admin') {
    headerTargetEl.querySelectorAll('.header-active-members').forEach((node) => node.remove())
    return () => {}
  }

  // Tránh tạo trùng badge nếu mount lại trên cùng header
  headerTargetEl.querySelectorAll('.header-active-members').forEach((node) => node.remove())

  const windowMinutes = Number(opts.windowMinutes) || 15
  const code = getStoredCode(opts)
  let alive = true
  let count = null
  let cachedAt = 0
  let inFlight = null
  let rtTimer = null

  const labelEl = h('span', {}, 'Đang làm: —')
  const badgeEl = h(
    'span',
    {
      class: 'header-active-members',
      title: `Số member có bấm Done ở bất kỳ khung nào trong ${windowMinutes} phút gần đây`,
      style:
        'display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:#ecfdf5;color:#15803d;border:1px solid #bbf7d0;white-space:nowrap;',
    },
    h('span', {
      style: 'width:7px;height:7px;border-radius:50%;background:#16a34a;display:inline-block;',
    }),
    labelEl
  )

  headerTargetEl.append(badgeEl)

  function renderLabel() {
    const nextText = count === null ? 'Đang làm: 0 member' : `Đang làm: ${count} member`
    if (labelEl.textContent !== nextText) {
      labelEl.textContent = nextText
    }
  }

  async function refresh(force = false) {
    if (!alive || document.hidden) return
    const now = Date.now()
    if (!force && count !== null && now - cachedAt < CLIENT_CACHE_TTL_MS) {
      renderLabel()
      return
    }
    if (inFlight) return inFlight

    inFlight = (async () => {
      try {
        const nextVal = await fetchActiveDoneMembersCount(windowMinutes, code)
        if (!alive) return
        count = Number.isFinite(nextVal) ? Math.max(0, nextVal) : 0
        cachedAt = Date.now()
      } catch (err) {
        if (count === null) count = 0
        console.warn('[activeMembersHeaderBadge] Không lấy được số member đang làm:', err)
      } finally {
        renderLabel()
        inFlight = null
      }
    })()

    return inFlight
  }

  const onLocalDone = () => {
    if (!alive) return
    count = Math.max(1, (count ?? 0) + 1)
    renderLabel()
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => refresh(true), 5000)
  }
  document.addEventListener(EVENTS.DONE, onLocalDone)

  const unsubRt = onBoardChanged(
    () => {
      if (!alive || document.hidden) return
      if (Date.now() - cachedAt < CLIENT_CACHE_TTL_MS) return
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => refresh(false), 2500 + Math.random() * 4000)
    },
    ['assignments']
  )

  const onVisibility = () => {
    if (!document.hidden && alive) refresh(false)
  }
  document.addEventListener('visibilitychange', onVisibility)

  const pollTimer = setInterval(() => {
    if (alive && !document.hidden) refresh(false)
  }, POLL_INTERVAL_MS)

  refresh(true)

  return () => {
    alive = false
    clearTimeout(rtTimer)
    clearInterval(pollTimer)
    document.removeEventListener(EVENTS.DONE, onLocalDone)
    document.removeEventListener('visibilitychange', onVisibility)
    unsubRt()
    badgeEl.remove()
  }
}