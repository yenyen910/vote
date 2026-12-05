// src/components/stormBanner.js
import { getStormStatus, getStormSchedule } from '../services/storm.js'
import { onBoardChanged } from '../services/realtime.js'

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

function pickNearestSchedule(schedule) {
  if (!schedule || !schedule.length) return null
  return (
    schedule.find((s) => s.status === 'active') ||
    schedule.find((s) => s.status === 'upcoming') ||
    schedule[schedule.length - 1]
  )
}

function renderStickyScheduleBar(schedule, expanded) {
  if (!schedule || !schedule.length) return ''

  const nearest = pickNearestSchedule(schedule)
  const otherCount = Math.max(0, schedule.length - 1)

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
          <span class="muted" style="font-size:12px;">• Đã vote: <strong>${Number(nearest.done_count || 0).toLocaleString('vi-VN')}</strong> lượt</span>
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
  // Chống render trùng nếu appShell đã mount banner ở trên cùng
  if (document.querySelector('.storm-banner-shell') && !container.classList.contains('storm-banner-shell')) {
    return () => {}
  }

  let state = null
  let schedule = []
  let expanded = false
  let timerId = null
  let alive = true

  container.addEventListener('click', (e) => {
    if (e.target.closest('[data-toggle-sched]')) {
      expanded = !expanded
      render()
    }
  })

  async function refresh() {
    try {
      const [st, sched] = await Promise.all([
        getStormStatus(),
        getStormSchedule().catch(() => []),
      ])
      if (!alive) return
      state = st
      schedule = Array.isArray(sched) ? sched : []
      render()
    } catch (err) {
      console.error('Lỗi tải banner Bão Vote:', err)
    }
  }

  function render() {
    if (!container) return

    const fixedSchedHtml = renderStickyScheduleBar(schedule, expanded)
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
        const pct = state.max_base_votes
          ? Math.min(100, Math.round((state.storm_done_count / state.max_base_votes) * 100))
          : null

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
            ${
              pct !== null
                ? `
              <div class="storm-progress-wrap">
                <div class="storm-progress"><div class="storm-progress-bar" style="width:${pct}%"></div></div>
                <small>Tiến độ chạm trần: ${Number(state.storm_done_count).toLocaleString('vi-VN')} / ${Number(state.max_base_votes).toLocaleString('vi-VN')} lượt (${pct}%)</small>
              </div>`
                : ''
            }
          </div>
        `
      } else if (state.phase === 'active_capped') {
        activeAlertHtml = `
          <div class="storm-banner storm-banner--capped">
            <div class="storm-banner-title">✅ ĐÃ CHẠM GIỚI HẠN BÃO VOTE (100%)</div>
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

  const unsubRealtime = onBoardChanged(
    () => {
      if (alive) refresh()
    },
    ['settings', 'assignments', 'storm_events']
  )

  refresh()
  let tick = 0
  timerId = setInterval(() => {
    tick += 1
    if (tick % 15 === 0) refresh()
    else render()
  }, 1000)

  return () => {
    alive = false
    clearInterval(timerId)
    unsubRealtime()
  }
}
