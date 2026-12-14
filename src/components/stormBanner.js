import { h } from '../utils/dom.js'
import {
  STORM_CATEGORY_ORDER,
  STORM_CATEGORY_LABELS,
  fetchStormStatusV2,
  formatStormLine,
} from '../services/storm.js'
import { onBoardChanged } from '../services/realtime.js'

function formatClockRange(startIso, endIso) {
  const start = new Date(startIso)
  const end = new Date(endIso)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return ''
  const options = { hour: '2-digit', minute: '2-digit' }
  return `${start.toLocaleTimeString('vi-VN', options)} - ${end.toLocaleTimeString('vi-VN', options)}`
}

export function mountStormBanner(container) {
  if (!container) return () => {}
  if (document.querySelector('.storm-banner-shell') && !container.classList.contains('storm-banner-shell')) {
    return () => {}
  }

  let alive = true
  let activePromise = null
  let rtTimer = null

  function render(status) {
    if (!alive) return
    if (status?.is_running !== true) {
      container.replaceChildren()
      return
    }

    const multiplier = Number(status.multiplier) || 1
    const duration = Number(status.duration_hours) || 0
    const timeRange = formatClockRange(status.start_at, status.end_at)
    const categories = status.categories || {}
    const cards = STORM_CATEGORY_ORDER.map((key) => {
      const item = categories[key] || { base: 0, bonus: 0, total: 0 }
      const label = item.label || STORM_CATEGORY_LABELS[key] || key
      return h('div', { class: 'storm-category-card' },
        h('strong', {}, `${label}:`),
        ` ${formatStormLine(item)}`,
      )
    })

    container.replaceChildren(
      h('div', { class: 'storm-sticky-wrap' },
        h('div', { class: 'storm-banner storm-banner--active' },
          h('div', { class: 'storm-banner-title' },
            h('span', {}, `⚡ BÃO VOTE x${multiplier}`),
            h('span', { class: 'storm-timer' },
              timeRange ? `${duration}h (${timeRange})` : `${duration}h`),
          ),
          h('div', { class: 'storm-category-summary' }, ...cards),
        ),
      ),
    )
  }

  async function refresh() {
    if (!alive || document.hidden) return
    if (activePromise) return activePromise

    activePromise = (async () => {
      try {
        const status = await fetchStormStatusV2()
        if (alive) render(status)
      } catch (error) {
        if (alive) console.error('Lỗi tải trạng thái bão vote:', error)
      } finally {
        activePromise = null
      }
    })()

    return activePromise
  }

  const scheduleRealtimeRefresh = () => {
    if (!alive || document.hidden) return
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => {
      if (alive && !document.hidden) refresh()
    }, 1500 + Math.random() * 2000)
  }

  const onVisibility = () => {
    if (!document.hidden && alive) refresh()
  }
  document.addEventListener('visibilitychange', onVisibility)

  const timerId = setInterval(refresh, 30_000)
  const unsubscribe = onBoardChanged(scheduleRealtimeRefresh, ['assignments', 'storm_events'])
  refresh()

  return () => {
    alive = false
    clearTimeout(rtTimer)
    clearInterval(timerId)
    document.removeEventListener('visibilitychange', onVisibility)
    unsubscribe()
    container.replaceChildren()
  }
}