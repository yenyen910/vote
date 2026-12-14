import { h } from '../utils/dom.js'
import { onBoardChanged } from '../services/realtime.js'
import { EVENTS } from '../config/constants.js'

const CLIENT_CACHE_TTL_MS = 10_000
const POLL_INTERVAL_MS = 60_000

async function fetchActiveDoneMembersCount(windowMinutes) {
  const url = `/api/active-members?p_window_minutes=${encodeURIComponent(windowMinutes)}`
  const resp = await fetch(url, { method: 'GET' })
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`)
  }
  const data = await resp.json()
  if (typeof data === 'number') return data
  if (typeof data?.count === 'number') return data.count
  if (typeof data?.active_members === 'number') return data.active_members
  return Number(data ?? 0)
}

export function mountActiveMembersHeaderBadge(headerTargetEl, opts = {}) {
  if (!headerTargetEl) return () => {}

  const windowMinutes = Number(opts.windowMinutes) || 15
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
    const nextText = count === null ? 'Đang làm: —' : `Đang làm: ${count} member`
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
        const nextVal = await fetchActiveDoneMembersCount(windowMinutes)
        if (!alive) return
        count = Number.isFinite(nextVal) ? Math.max(0, nextVal) : 0
        cachedAt = Date.now()
        renderLabel()
      } catch {
        // Giữ nguyên số hiện tại nếu mất mạng tạm thời
      } finally {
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