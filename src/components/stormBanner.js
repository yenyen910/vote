// src/components/stormBanner.js
import { getStormStatus, getStormSchedule } from '../services/storm.js'
import { onBoardChanged } from '../services/realtime.js'
import { renderCategoryProgressHtml } from './stormCategoryProgress.js'

const CATEGORY_META = [
  { id: '26', name: 'Artist' },
  { id: '27', name: 'Fandom' },
  { id: '28', name: 'Fanmeeting' },
]

function formatCountdown(ms) {
  if (ms <= 0) return '00:00:00'
  const totalSec = Math.floor(ms / 1000)
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0')
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const s = String(totalSec % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

function formatHour(iso) {
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}

function formatCategoryCountsText(status) {
  const counts = status?.category_counts || {}
  const caps = status?.category_caps || {}
  const mult = Number(status?.configured_multiplier || 2)
  const bonusPerTurn = Math.max(1, mult - 1)

  return CATEGORY_META.map((category) => {
    const done = Number(counts[category.id] || 0)
    const capBonus = caps[category.id] != null ? Number(caps[category.id]) : null
    const maxTurns = capBonus != null ? Math.floor(capBonus / bonusPerTurn) : null

    return maxTurns != null
      ? `${category.name}: ${done.toLocaleString('vi-VN')}/${maxTurns.toLocaleString('vi-VN')}`
      : `${category.name}: ${done.toLocaleString('vi-VN')}`
  }).join(' • ')
}

function pickNearestSchedule(schedule) {
  if (!schedule || !schedule.length) return null
  return (
    schedule.find((s) => s.status === 'active') ||
    schedule.find((s) => s.status === 'upcoming') ||
    schedule[schedule.length - 1]
  )
}

function renderStickyScheduleBar(schedule, expanded, status) {
  if (!schedule || !schedule.length) return ''

  const nearest = pickNearestSchedule(schedule)
  const otherCount = Math.max(0, schedule.length - 1)
  const catSummary = formatCategoryCountsText(status)

  const statusBadge =
    nearest.status === 'active'
      ? '<span class="storm-pill storm-pill--active">🔥 Đang chạy</span>'
      : nearest.status === 'upcoming'
      ? '<span class="storm-pill storm-pill--upcoming">⏰ Sắp tới</span>'
      : '<span class="storm-pill storm-pill--ended">Đã kết thúc</span>'

  const listHtml = expanded
    ? `
      <div class="storm-sched-dropdown">
        ${schedule
          .map((item) => {
            const pill =
              item.status === 'active'
                ? '<span class="storm-pill storm-pill--active">🔥 Đang chạy</span>'
                : item.status === 'upcoming'
                ? '<span class="storm-pill storm-pill--upcoming">⏰ Sắp tới</span>'
                : '<span class="storm-pill storm-pill--ended">Đã kết thúc</span>'
            return `
              <div class="storm-sched-item ${item.id === nearest.id ? 'is-nearest' : ''}">
                <span>🕒 <strong>${formatHour(item.start_at)} – ${formatHour(item.end_at)}</strong></span>
                <span class="storm-sched-mult">x${item.multiplier}</span>
                <span class="muted">Đã vote: <strong>${Number(item.done_count || 0).toLocaleString('vi-VN')}</strong> lượt</span>
                ${pill}
              </div>
            `
          })
          .join('')}
      </div>
    `
    : ''

  return `
    <div class="storm-fixed-bar">
      <div class="storm-fixed-main">
        <div class="storm-fixed-info">
          <span>⚡ <strong>Lịch Bão gần nhất:</strong> ${formatHour(nearest.start_at)} – ${formatHour(nearest.end_at)}</span>
          <span class="storm-sched-mult">x${nearest.multiplier}</span>
          ${statusBadge}
          <span class="muted" style="font-size:12px;">• Đã vote: <strong>${Number(status?.storm_done_count || 0).toLocaleString('vi-VN')}</strong> lượt (${catSummary})</span>
        </div>
        ${
          otherCount > 0
            ? `<button type="button" class="storm-expand-btn" data-toggle-sched>
                ${expanded ? '▲ Thu gọn' : `▼ +${otherCount} khung khác`}
              </button>`
            : ''
        }
      </div>
      ${listHtml}
    </div>
  `
}

export function mountStormBanner(container) {
  if (document.querySelector('.storm-banner-shell') && !container.classList.contains('storm-banner-shell')) {
    return () => {}
  }

  let state = null
  let schedule = []
  let expanded = false
  let uiTimerId = null
  let boundaryTimerId = null
  let debounceTimerId = null
  let inFlight = null
  let lastFetchAt = 0
  let alive = true

  container.addEventListener('click', (e) => {
    if (e.target.closest('[data-toggle-sched]')) {
      expanded = !expanded
      render()
    }
  })

  function hasStormActivity() {
    if (state && state.phase && state.phase !== 'none') return true
    return schedule.some((s) => s.status === 'active' || s.status === 'upcoming')
  }

  function isStormActiveNow() {
    return state?.phase === 'active_bonus' || schedule.some((s) => s.status === 'active')
  }

  function scheduleBoundaryRefresh() {
    clearTimeout(boundaryTimerId)
    if (!alive) return

    const now = Date.now()
    const candidates = []

    if (state?.start_at) candidates.push(new Date(state.start_at).getTime())
    if (state?.end_at) candidates.push(new Date(state.end_at).getTime())
    for (const item of schedule) {
      if (item?.start_at) candidates.push(new Date(item.start_at).getTime())
      if (item?.end_at) candidates.push(new Date(item.end_at).getTime())
    }

    // Tìm mốc chuyển trạng thái gần nhất trong tương lai (+500ms để server đã qua mốc)
    const nextTransition = candidates
      .filter((t) => Number.isFinite(t) && t > now)
      .sort((a, b) => a - b)[0]

    if (nextTransition) {
      const delay = Math.min(nextTransition - now + 500, 2_147_483_647)
      boundaryTimerId = setTimeout(() => {
        if (alive) refresh(true)
      }, delay)
    }
  }

  function syncUiTimer() {
    if (hasStormActivity() && !document.hidden) {
      if (!uiTimerId) {
        uiTimerId = setInterval(() => {
          if (!document.hidden) render()
        }, 1000)
      }
    } else if (uiTimerId) {
      clearInterval(uiTimerId)
      uiTimerId = null
    }
  }

  async function refresh(force = false) {
    if (!alive) return
    const now = Date.now()

    // Chống gọi dồn dập trong vòng 2 giây trừ khi force
    if (!force && now - lastFetchAt < 2000) return
    if (inFlight) return inFlight

    inFlight = (async () => {
      try {
        const [st, sched] = await Promise.all([
          getStormStatus(),
          getStormSchedule().catch(() => []),
        ])
        if (!alive) return
        lastFetchAt = Date.now()
        state = st
        schedule = Array.isArray(sched) ? sched : []
        render()
        scheduleBoundaryRefresh()
        syncUiTimer()
      } catch (err) {
        console.error('Lỗi tải banner Bão Vote:', err)
      } finally {
        inFlight = null
      }
    })()

    return inFlight
  }

  function scheduleDebouncedRefresh(delayMs = 1200) {
    clearTimeout(debounceTimerId)
    debounceTimerId = setTimeout(() => {
      if (alive && !document.hidden) refresh(true)
    }, delayMs)
  }

  function render() {
    if (!container) return

    const fixedSchedHtml = renderStickyScheduleBar(schedule, expanded, state)
    let activeAlertHtml = ''

    if (state && state.phase !== 'none') {
      const now = Date.now()
      const startMs = new Date(state.start_at).getTime()
      const endMs = new Date(state.end_at).getTime()
      const firstHourEndMs = startMs + 3600 * 1000

      if (state.phase === 'pre_storm') {
        const remain = formatCountdown(startMs - now)
        const isHard = state.freeze_mode === 'hard'
        const isSoft = state.freeze_mode === 'soft'

        activeAlertHtml = `
          <div class="storm-banner storm-banner--pre">
            <div class="storm-banner-title">
              ⚡ SẮP CÓ BÃO VOTE <strong>x${state.configured_multiplier}</strong> (${formatHour(state.start_at)} – ${formatHour(state.end_at)})
              <span class="storm-timer">Mở sau: ${remain}</span>
            </div>
            ${
              isHard
                ? `<p class="storm-banner-desc">🔒 <strong>Kho chung đang tạm đóng băng</strong> để giữ acc ăn trọn <strong>2 lượt Bão Vote</strong> (Lượt 1 lúc ${formatHour(state.start_at)}, Lượt 2 sau 4 tiếng).</p>`
                : isSoft
                ? `<p class="storm-banner-desc">⚠️ <strong>Khuyến nghị đợi:</strong> Các mail sẵn sàng lúc này nếu đợi đến <strong>${formatHour(state.start_at)}</strong> sẽ vote được <strong>2 lần</strong> trong khung Bão x${state.configured_multiplier}!</p>`
                : `<p class="storm-banner-desc">Chuẩn bị sẵn sàng xả vote đồng loạt vào lúc <strong>${formatHour(state.start_at)}</strong>.</p>`
            }
          </div>
        `
      } else if (state.phase === 'active_bonus') {
        const remain = formatCountdown(endMs - now)
        const inFirstHour = now < firstHourEndMs

        activeAlertHtml = `
          <div class="storm-banner storm-banner--active">
            <div class="storm-banner-title">
              🔥 ĐANG BÃO VOTE <strong>x${state.effective_multiplier}</strong>
              <span class="storm-timer">Còn lại: ${remain}</span>
            </div>
            <p class="storm-banner-desc">
              ${
                inFirstHour
                  ? `🚀 <strong>Giờ vàng lượt 1 (trước ${formatHour(new Date(firstHourEndMs).toISOString())}):</strong> Xả ngay bây giờ để 4 tiếng sau kịp hồi vote tiếp lượt 2!`
                  : `⚡ Đang tính điểm nhân <strong>x${state.effective_multiplier}</strong> cho đến khi chạm trần hoặc hết giờ Bão.`
              }
            </p>
            ${renderCategoryProgressHtml(state)}
          </div>
        `
      } else if (state.phase === 'active_capped') {
        activeAlertHtml = `
          <div class="storm-banner storm-banner--capped">
            <div class="storm-banner-title">✅ ĐÃ CHẠM GIỚI HẠN BÃO VOTE (100%)</div>
            ${renderCategoryProgressHtml(state)}
          </div>
        `
      }
    }

    if (!fixedSchedHtml && !activeAlertHtml) {
      container.innerHTML = ''
      return
    }

    container.innerHTML = `
      <div class="storm-sticky-wrap">
        ${fixedSchedHtml}
        ${activeAlertHtml}
      </div>
    `
  }

  // 1. Khi admin thêm/sửa lịch bão hoặc settings -> cập nhật ngay (gom debounce 800ms)
  const unsubConfig = onBoardChanged(
    () => {
      if (alive) scheduleDebouncedRefresh(800)
    },
    ['settings', 'storm_events']
  )

  // 2. Chỉ lắng nghe assignments để cập nhật thanh % tiến độ KHI ĐANG CÓ BÃO CHẠY (debounce 8s)
  const unsubProgress = onBoardChanged(
    () => {
      if (alive && isStormActiveNow()) {
        scheduleDebouncedRefresh(8000)
      }
    },
    ['assignments']
  )

  const handleVisibility = () => {
    if (!alive) return
    syncUiTimer()
    if (!document.hidden && Date.now() - lastFetchAt > 15_000) {
      refresh(true)
    }
  }
  document.addEventListener('visibilitychange', handleVisibility)

  // Chỉ fetch 1 lần duy nhất lúc khởi tạo
  refresh(true)

  return () => {
    alive = false
    clearInterval(uiTimerId)
    clearTimeout(boundaryTimerId)
    clearTimeout(debounceTimerId)
    document.removeEventListener('visibilitychange', handleVisibility)
    unsubConfig()
    unsubProgress()
  }
}