import {
  fetchStormStatusV2,
  fetchStormHistory,
  createStormWindow,
  setStormWindowActive,
  deleteStormWindow,
  STORM_CATEGORY_ORDER,
  STORM_CATEGORY_LABELS,
  formatStormLine,
} from '../../services/storm.js'
import { onBoardChanged } from '../../services/realtime.js'

function formatVoteSummaryHtml(categories) {
  if (!categories || typeof categories !== 'object') {
    return '<span class="muted">Chưa có dữ liệu theo hạng mục</span>'
  }

  let totalBase = 0
  let totalBonus = 0
  let totalVotes = 0
  const rows = STORM_CATEGORY_ORDER.map((key) => {
    const stats = categories[key] || { base: 0, bonus: 0, total: 0 }
    const base = Number(stats.base) || 0
    const bonus = Number(stats.bonus) || 0
    const total = Number(stats.total ?? base + bonus) || 0
    totalBase += base
    totalBonus += bonus
    totalVotes += total
    return `${STORM_CATEGORY_LABELS[key]}: ${formatStormLine(stats)}`
  })

  return `<div>${rows.join('<br>')}<strong>Tổng đợt: ${totalBase.toLocaleString('vi-VN')} lượt (+${totalBonus.toLocaleString('vi-VN')} bonus) = ${totalVotes.toLocaleString('vi-VN')} vote</strong></div>`
}

function formatTime(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  })
}

function toLocalDatetimeInput(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function renderStormPanel(container, { adminCode, onToast }) {
  let currentStorm = null
  let scheduleList = []
  let alive = true
  let formEventsBound = false

  const notify = (msg, type = 'success') => {
    if (typeof onToast === 'function') onToast(msg, type)
  }

  if (!container) return () => {}

  const defaultStart = new Date()
  container.innerHTML = `
    <div class="storm-panel">
      <div class="storm-panel-header">
        <h3>⚡ Quản lý Bão Vote (Nhân hệ số khung giờ vàng)</h3>
      </div>

      <div id="stormActiveSlot"></div>

      <form id="stormCreateForm" class="storm-form">
        <h4 id="stormFormTitle">Tạo khung giờ Bão Vote mới</h4>

        <div class="storm-grid">
          <div class="storm-field">
            <label for="stormStartAt">1. Thời gian bắt đầu (T_start)</label>
            <input type="datetime-local" id="stormStartAt" value="${toLocalDatetimeInput(defaultStart)}" required />
          </div>

          <div class="storm-field">
            <label for="stormDurationHours">2. Thời lượng (giờ)</label>
            <input type="number" id="stormDurationHours" min="1" max="72" step="1" value="2" required />
            <small id="stormEndPreview" class="storm-hint"></small>
          </div>

          <div class="storm-field">
            <label>3. Hệ số nhân</label>
            <div class="storm-mult-group" id="stormMultGroup">
              ${[2, 3, 5]
                .map((m) => `
                  <label class="storm-mult-pill">
                    <input type="radio" name="stormMultiplier" value="${m}" ${m === 3 ? 'checked' : ''} />
                    <span>x${m}</span>
                  </label>
                `)
                .join('')}
            </div>
          </div>

        </div>

        <button type="submit" class="btn btn-primary storm-submit">Confirm Add Bão Vote</button>
      </form>

      <div id="stormScheduleSlot"></div>
    </div>
  `

  const activeSlot = container.querySelector('#stormActiveSlot')
  const scheduleSlot = container.querySelector('#stormScheduleSlot')
  const formTitleEl = container.querySelector('#stormFormTitle')
  const startInput = container.querySelector('#stormStartAt')
  const durationInput = container.querySelector('#stormDurationHours')
  const endPreview = container.querySelector('#stormEndPreview')

  function renderScheduleTable() {
    if (!scheduleList.length) {
      return `
        <div class="storm-schedule-box">
          <h4>Lịch sử & Danh sách khung giờ Bão Vote</h4>
          <p class="muted">Chưa có khung giờ Bão Vote nào được tạo.</p>
        </div>
      `
    }

    return `
      <div class="storm-schedule-box">
        <h4>Lịch sử & Danh sách khung giờ Bão Vote (${scheduleList.length})</h4>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Khung giờ</th>
                <th>Hệ số</th>
                <th>Trạng thái</th>
                <th>Thời lượng</th>
                <th>Thống kê lượt vote</th>
                <th>Bật/tắt</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${scheduleList
                .map((item) => {
                  const statusLabel =
                    item.status === 'active'
                      ? '<span class="storm-pill storm-pill--active">🔥 Đang chạy</span>'
                      : item.status === 'upcoming'
                      ? '<span class="storm-pill storm-pill--upcoming">⏰ Sắp tới</span>'
                      : '<span class="storm-pill storm-pill--ended">Đã kết thúc</span>'
                  const enabled = item.enabled !== false
                  return `
                    <tr>
                      <td><strong>${formatTime(item.start_at)}</strong> → ${formatTime(item.end_at)}</td>
                      <td><strong>x${item.multiplier}</strong></td>
                      <td>${statusLabel}</td>
                      <td>${Number(item.duration_hours || 0)} giờ</td>
                      <td>${formatVoteSummaryHtml(item.categories)}</td>
                      <td><button type="button" class="btn btn-ghost btn-sm" data-toggle-storm="${item.id}" data-enabled="${enabled}">${enabled ? 'Tắt' : 'Bật'}</button></td>
                      <td>
                        <button type="button" class="btn btn-ghost btn-sm btn-text-danger" data-delete-storm="${item.id}">
                          Xóa
                        </button>
                      </td>
                    </tr>
                  `
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
  }

  function render() {
    const hasActive = currentStorm?.has_storm === true
    if (formTitleEl) {
      formTitleEl.textContent = 'Tạo khung giờ Bão Vote mới'
    }

    if (!hasActive) {
      activeSlot.innerHTML = ''
    } else {
      const isRunning = currentStorm.is_running === true
      activeSlot.innerHTML = `
        <div class="storm-active-box">
          <div class="storm-metrics">
            <div><strong>Khung giờ:</strong> ${formatTime(currentStorm.start_at)} → ${formatTime(currentStorm.end_at)} (${Number(currentStorm.duration_hours || 0)} giờ)</div>
            <div><strong>Hệ số nhân:</strong> x${currentStorm.multiplier}</div>
            <div><strong>Trạng thái:</strong> ${isRunning ? 'Đang chạy' : 'Sắp tới'}</div>
            <div><strong>Thống kê lượt vote:</strong> ${formatVoteSummaryHtml(currentStorm.categories)}</div>
          </div>
        </div>
      `
    }

    scheduleSlot.innerHTML = renderScheduleTable()
    bindEvents()
  }

  function bindFormEvents() {
    const updateEndPreview = () => {
      if (!startInput.value || !durationInput.value) {
        endPreview.textContent = ''
        return
      }
      const start = new Date(startInput.value)
      const durationHours = Number(durationInput.value)
      if (Number.isNaN(start.getTime()) || !Number.isFinite(durationHours) || durationHours <= 0) {
        endPreview.textContent = 'Vui lòng nhập giờ bắt đầu và thời lượng hợp lệ'
        return
      }
      const end = new Date(start.getTime() + durationHours * 3600 * 1000)
      endPreview.textContent = `Giờ kết thúc tự động (+${durationHours}h): ${formatTime(end.toISOString())}`
    }
    updateEndPreview()
    startInput?.addEventListener('input', updateEndPreview)
    startInput?.addEventListener('change', updateEndPreview)
    durationInput?.addEventListener('input', updateEndPreview)
    durationInput?.addEventListener('change', updateEndPreview)

    container.querySelector('#stormCreateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      const parsedStart = new Date(startInput?.value || '')
      if (!startInput?.value || Number.isNaN(parsedStart.getTime())) {
        notify('Vui lòng chọn thời gian bắt đầu hợp lệ', 'error')
        startInput?.focus()
        return
      }
      const durationHours = Number(durationInput?.value)
      if (!Number.isFinite(durationHours) || durationHours <= 0) {
        notify('Vui lòng nhập thời lượng Bão Vote hợp lệ', 'error')
        durationInput?.focus()
        return
      }
      try {
        const multiplier = Number(container.querySelector('input[name="stormMultiplier"]:checked').value)
        const createdStorm = await createStormWindow({
          code: adminCode,
          startAt: parsedStart,
          durationHours,
          multiplier,
        })
        currentStorm = createdStorm
        notify('Đã tạo lịch Bão Vote thành công!', 'success')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi tạo Bão Vote: ${err.message}`, 'error')
      }
    })
  }

  function bindEvents() {
    if (!formEventsBound) {
      bindFormEvents()
      formEventsBound = true
    }

    container.querySelectorAll('[data-toggle-storm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const enabled = btn.dataset.enabled === 'true'
        const stormId = btn.dataset.toggleStorm
        btn.disabled = true
        try {
          await setStormWindowActive({
            code: adminCode,
            stormId,
            isActive: !enabled,
          })
          notify(!enabled ? 'Đã bật Bão Vote.' : 'Đã tắt Bão Vote.', 'info')
          await loadAndRender()
        } catch (err) {
          notify(`Lỗi cập nhật trạng thái Bão Vote: ${err.message}`, 'error')
          if (btn.isConnected) btn.disabled = false
        }
      })
    })

    container.querySelectorAll('[data-delete-storm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xóa hẳn khung giờ Bão Vote này khỏi database?')) return
        try {
          await deleteStormWindow({ code: adminCode, stormId: btn.dataset.deleteStorm })
          notify('Đã xóa khung giờ Bão Vote!', 'success')
          await loadAndRender()
        } catch (err) {
          notify(`Lỗi xóa lịch Bão: ${err.message}`, 'error')
        }
      })
    })
  }

  let rtTimer = null
  let isLoading = false
  let pendingReload = false

  async function loadAndRender({ force = false } = {}) {
    if (isLoading) {
      pendingReload = true
      return
    }
    isLoading = true
    try {
      const [st, history] = await Promise.all([
        fetchStormStatusV2({ force }),
        fetchStormHistory({ code: adminCode }),
      ])
      if (!alive) return
      currentStorm = st
      scheduleList = history
      render()
    } catch (err) {
      if (!alive) return
      notify(`Lỗi tải cấu hình Bão Vote: ${err.message}`, 'error')
    } finally {
      isLoading = false
      if (alive && pendingReload) {
        pendingReload = false
        loadAndRender()
      }
    }
  }

  bindEvents()

  // Chỉ lắng nghe storm_events và settings (bỏ 'assignments' để tránh bão request mỗi khi member vote),
  // đồng thời gom sự kiện 5 giây và bỏ qua khi tab đang ẩn
  const unsubRealtime = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) loadAndRender({ force: true })
      }, 5000)
    },
    ['settings', 'storm_events']
  )

  loadAndRender({ force: true })
  return () => {
    alive = false
    clearTimeout(rtTimer)
    unsubRealtime()
  }
}