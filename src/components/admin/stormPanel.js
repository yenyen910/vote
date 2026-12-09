import {
  getStormStatus,
  getStormSchedule,
  adminCreateStormEvent,
  adminUpdateStormEvent,
  adminDeleteStormEvent,
  setStormCategoryCaps,
} from '../../services/storm.js'
import { onBoardChanged } from '../../services/realtime.js'
import { renderCategoryProgressHtml } from '../stormCategoryProgress.js'

function calculateCapBonus(totalFreeVotes, nomineeCount, multiplier) {
  const total = Number(totalFreeVotes)
  const nominees = Number(nomineeCount)
  const mult = Number(multiplier) || 3
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(nominees) || nominees <= 0) {
    return null
  }
  const rate = mult === 5 ? 0.15 : 0.1
  return Math.round((total / nominees) * rate)
}

async function fetchWeYoungCategoryStats() {
  const apiUrl = import.meta.env.VITE_WEYOUNG_API_URL
  if (!apiUrl) return null
  const res = await fetch(apiUrl)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  const totalFreeVotes = Number(data?.totalFreeVotes ?? data?.total_free_votes ?? 0)
  const nomineeCount = Number(data?.nomineeCount ?? data?.nominee_count ?? 0)
  if (!totalFreeVotes || !nomineeCount) return null
  return { totalFreeVotes, nomineeCount }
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

export function renderManualCapsFormHtml(storm) {
  const caps = storm?.category_caps || {}
  const stormId = storm?.storm_id ?? storm?.id ?? ''
  return `
    <form data-manual-caps-form data-storm-id="${stormId}" style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:10px;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span><strong>Trần Artist</strong> (điểm thưởng)</span>
        <input type="number" min="0" step="1" name="cap26" value="${caps['26'] ?? ''}" placeholder="Bỏ trống = không giới hạn" style="width:165px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span><strong>Trần Fandom</strong> (điểm thưởng)</span>
        <input type="number" min="0" step="1" name="cap27" value="${caps['27'] ?? ''}" placeholder="Bỏ trống = không giới hạn" style="width:165px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:12px;">
        <span><strong>Trần Fanmeeting</strong> (điểm thưởng)</span>
        <input type="number" min="0" step="1" name="cap28" value="${caps['28'] ?? ''}" placeholder="Bỏ trống = không giới hạn" style="width:165px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />
      </label>
      <button type="submit" class="btn btn-primary" style="height:34px;">💾 Áp dụng trần</button>
    </form>
  `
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

  const defaultStart = new Date(Date.now() + 30 * 60 * 1000)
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
            <small id="stormEndPreview" class="storm-hint"></small>
          </div>

          <div class="storm-field">
            <label>2. Loại Bão Vote (Hệ số nhân)</label>
            <div class="storm-mult-group" id="stormMultGroup">
              ${[2, 3, 5]
                .map((m) => `
                  <label class="storm-mult-pill">
                    <input type="radio" name="stormMultiplier" value="${m}" ${m === 3 ? 'checked' : ''} />
                    <span>x${m}${m === 5 ? ' (Siêu Bão)' : ''}</span>
                  </label>
                `)
                .join('')}
            </div>
          </div>

          <div class="storm-field">
            <label for="stormCapBonus">3. Mức trần cộng thêm tối đa (Để trống nếu chờ giờ G chốt)</label>
            <input type="number" id="stormCapBonus" min="0" placeholder="VD: 20000 (hoặc để trống)" />
            <details class="storm-calc-helper">
              <summary>Tính nhanh trần từ số liệu hạng mục</summary>
              <div class="storm-calc-row">
                <input type="number" id="calcTotalVotes" placeholder="Tổng vote free hạng mục" />
                <input type="number" id="calcNominees" placeholder="Số đề cử" />
                <button type="button" class="btn btn-secondary" id="btnCalcCap">Tính trần</button>
              </div>
            </details>
          </div>

          <div class="storm-field">
            <label>4. Đóng băng chờ Bão (Giữ acc ăn 2 lượt trong khung 5h)</label>
            <label class="storm-toggle">
              <input type="checkbox" id="stormFreezeEnabled" checked />
              <span>Bật hỗ trợ giữ acc trước giờ Bão (từ T_start - 4h)</span>
            </label>
            <div id="stormFreezeModeWrapper" class="storm-radio-stack">
              <label>
                <input type="radio" name="stormFreezeMode" value="soft" checked />
                <strong>Chế độ 1 (Khuyến nghị mềm):</strong> Hiện banner cảnh báo vàng khuyên member đợi giờ Bão.
              </label>
              <label>
                <input type="radio" name="stormFreezeMode" value="hard" />
                <strong>Chế độ 2 (Khóa cứng tự động):</strong> Tạm khóa phát acc mới đối với acc đủ điều kiện ăn 2 lượt Bão.
              </label>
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
  const endPreview = container.querySelector('#stormEndPreview')
  const freezeCheck = container.querySelector('#stormFreezeEnabled')
  const freezeWrapper = container.querySelector('#stormFreezeModeWrapper')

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
                <th>Đã vote</th>
                <th>Trần cộng thêm</th>
                <th>Đóng băng</th>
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
                  return `
                    <tr>
                      <td><strong>${formatTime(item.start_at)}</strong> → ${formatTime(item.end_at)}</td>
                      <td><strong>x${item.multiplier}</strong></td>
                      <td>${statusLabel}</td>
                      <td>${Number(item.done_count || 0).toLocaleString('vi-VN')} lượt</td>
                      <td>${item.cap_bonus != null ? `${Number(item.cap_bonus).toLocaleString('vi-VN')} điểm` : 'Không giới hạn'}</td>
                      <td>${item.freeze_mode || 'off'}</td>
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
    const hasActive = currentStorm && currentStorm.phase !== 'none'
    if (formTitleEl) {
      formTitleEl.textContent = hasActive
        ? 'Tạo lịch Bão Vote mới (sẽ thay thế lịch hiện tại)'
        : 'Tạo khung giờ Bão Vote mới'
    }

    if (!hasActive) {
      activeSlot.innerHTML = ''
    } else {
      const pct = currentStorm.max_base_votes
        ? Math.min(100, Math.round((currentStorm.storm_done_count / currentStorm.max_base_votes) * 100))
        : 0
      activeSlot.innerHTML = `
        <div class="storm-active-box">
          <div class="storm-metrics">
            <div><strong>Khung giờ:</strong> ${formatTime(currentStorm.start_at)} → ${formatTime(currentStorm.end_at)} (5 tiếng)</div>
            <div><strong>Hệ số cấu hình:</strong> x${currentStorm.configured_multiplier}
              (Đang áp dụng: <strong>x${currentStorm.effective_multiplier}</strong>)</div>
            <div><strong>Mức trần cộng thêm:</strong> ${
              currentStorm.cap_bonus !== null
                ? `${Number(currentStorm.cap_bonus).toLocaleString('vi-VN')} điểm (Tối đa ${Number(currentStorm.max_base_votes).toLocaleString('vi-VN')} lượt gốc)`
                : '<em>Chưa chốt (Chờ giờ G nhập/quét)</em>'
            }</div>
            <div><strong>Tiến độ Bão:</strong> ${Number(currentStorm.storm_done_count).toLocaleString('vi-VN')} ${
              currentStorm.max_base_votes
                ? `/ ${Number(currentStorm.max_base_votes).toLocaleString('vi-VN')} lượt (${pct}%)`
                : 'lượt đã Done'
            }</div>
            ${renderCategoryProgressHtml(currentStorm)}
          </div>
          ${renderManualCapsFormHtml(currentStorm)}

          <div class="storm-quick-actions">
            <div class="storm-inline-group">
              <label>Chốt / Cập nhật trần điểm thưởng:</label>
              <input type="number" id="stormUpdateCapInput" placeholder="VD: 20000" value="${currentStorm.cap_bonus ?? ''}" />
              <button type="button" class="btn btn-primary" id="btnUpdateCap">Chốt trần</button>
              <button type="button" class="btn btn-secondary" id="btnFetchApiCap" title="Quét tự động khi có API">Quét API</button>
            </div>

            <div class="storm-inline-group">
              <label>Chế độ đóng băng chờ Bão:</label>
              <select id="stormUpdateFreezeSelect">
                <option value="off" ${currentStorm.freeze_mode === 'off' ? 'selected' : ''}>Tắt đóng băng</option>
                <option value="soft" ${currentStorm.freeze_mode === 'soft' ? 'selected' : ''}>Chế độ 1: Khuyến nghị mềm (Banner vàng)</option>
                <option value="hard" ${currentStorm.freeze_mode === 'hard' ? 'selected' : ''}>Chế độ 2: Khóa cứng tự động kho chung</option>
              </select>
              <button type="button" class="btn btn-secondary" id="btnUpdateFreeze">Lưu chế độ</button>
              <button type="button" class="btn btn-danger" id="btnCancelStorm">Kết thúc / Hủy Bão</button>
            </div>
          </div>
        </div>
      `
    }

    scheduleSlot.innerHTML = renderScheduleTable()
    bindEvents()
  }

  function bindFormEvents() {
    const startInput = container.querySelector('#stormStartAt')
    const endPreview = container.querySelector('#stormEndPreview')
    const updateEndPreview = () => {
      if (!startInput?.value) {
        endPreview.textContent = ''
        return
      }
      const start = new Date(startInput.value)
      if (Number.isNaN(start.getTime())) {
        endPreview.textContent = 'Thời gian chưa hợp lệ'
        return
      }
      const end = new Date(start.getTime() + 5 * 3600 * 1000)
      endPreview.textContent = `Giờ kết thúc tự động (+5h): ${formatTime(end.toISOString())}`
    }
    updateEndPreview()
    startInput?.addEventListener('input', updateEndPreview)
    startInput?.addEventListener('change', updateEndPreview)

    const freezeCheck = container.querySelector('#stormFreezeEnabled')
    const freezeWrapper = container.querySelector('#stormFreezeModeWrapper')
    freezeCheck?.addEventListener('change', () => {
      freezeWrapper.style.display = freezeCheck.checked ? 'flex' : 'none'
    })

    container.querySelector('#btnCalcCap')?.addEventListener('click', () => {
      const total = container.querySelector('#calcTotalVotes')?.value
      const nominees = container.querySelector('#calcNominees')?.value
      const mult = container.querySelector('input[name="stormMultiplier"]:checked')?.value || 3
      const cap = calculateCapBonus(total, nominees, mult)
      if (cap === null) {
        notify('Vui lòng nhập Tổng vote và Số đề cử hợp lệ', 'error')
        return
      }
      container.querySelector('#stormCapBonus').value = cap
      notify(`Đã tính mức trần (${mult === '5' ? '15%' : '10%'}): ${cap.toLocaleString('vi-VN')} điểm`)
    })

    container.querySelector('#stormCreateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault()
      const parsedStart = new Date(startInput?.value || '')
      if (!startInput?.value || Number.isNaN(parsedStart.getTime())) {
        notify('Vui lòng chọn thời gian bắt đầu hợp lệ', 'error')
        startInput?.focus()
        return
      }
      try {
        const startIso = parsedStart.toISOString()
        const multiplier = Number(container.querySelector('input[name="stormMultiplier"]:checked').value)
        const capRaw = container.querySelector('#stormCapBonus').value.trim()
        const freezeEnabled = freezeCheck.checked
        const freezeMode = freezeEnabled
          ? container.querySelector('input[name="stormFreezeMode"]:checked').value
          : 'off'
        currentStorm = await adminCreateStormEvent({
          adminCode,
          startAtIso: startIso,
          multiplier,
          capBonus: capRaw === '' ? null : Number(capRaw),
          freezeMode,
        })
        notify('Đã tạo lịch Bão Vote thành công!', 'success')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi tạo Bão Vote: ${err.message}`, 'error')
      }
    })

    activeSlot.addEventListener('submit', async (e) => {
      const target = e.target
      if (!(target instanceof HTMLFormElement) || !target.matches('[data-manual-caps-form]')) return
      e.preventDefault()

      const form = target
      const formData = new FormData(form)
      const submitBtn = form.querySelector('button[type="submit"]')
      if (submitBtn) submitBtn.disabled = true

      try {
        await setStormCategoryCaps(form.dataset.stormId, {
          cap26: formData.get('cap26'),
          cap27: formData.get('cap27'),
          cap28: formData.get('cap28'),
        })
        notify('Đã lưu trần cho các hạng mục.', 'success')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi lưu trần: ${err.message || err}`, 'error')
      } finally {
        if (submitBtn?.isConnected) submitBtn.disabled = false
      }
    })
  }

  function bindEvents() {
    if (!formEventsBound) {
      bindFormEvents()
      formEventsBound = true
    }

    container.querySelector('#btnUpdateCap')?.addEventListener('click', async () => {
      const val = container.querySelector('#stormUpdateCapInput')?.value.trim()
      if (val === '') {
        notify('Nhập con số trần điểm thưởng trước khi bấm Chốt trần', 'error')
        return
      }
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          capBonus: Number(val),
        })
        notify('Đã chốt mức trần Bão Vote!', 'success')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi cập nhật trần: ${err.message}`, 'error')
      }
    })

    container.querySelector('#btnFetchApiCap')?.addEventListener('click', async () => {
      try {
        const stats = await fetchWeYoungCategoryStats()
        if (!stats) {
          notify('Chưa gắn URL API WeYoung (VITE_WEYOUNG_API_URL). Vui lòng nhập tay ô bên cạnh.', 'info')
          return
        }
        const cap = calculateCapBonus(
          stats.totalFreeVotes,
          stats.nomineeCount,
          currentStorm.configured_multiplier
        )
        if (cap !== null) {
          currentStorm = await adminUpdateStormEvent({
            adminCode,
            stormId: currentStorm.storm_id,
            capBonus: cap,
          })
          notify(`Đã tự động chốt trần từ API: ${cap.toLocaleString('vi-VN')} điểm`, 'success')
          await loadAndRender()
        }
      } catch (err) {
        notify(`Lỗi quét API: ${err.message}`, 'error')
      }
    })

    container.querySelector('#btnUpdateFreeze')?.addEventListener('click', async () => {
      const mode = container.querySelector('#stormUpdateFreezeSelect')?.value
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          freezeMode: mode,
        })
        notify('Đã cập nhật chế độ đóng băng!', 'success')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi cập nhật: ${err.message}`, 'error')
      }
    })

    container.querySelector('#btnCancelStorm')?.addEventListener('click', async () => {
      if (!confirm('Xác nhận kết thúc đợt Bão Vote này và mở lại toàn bộ kho?')) return
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          isActive: false,
        })
        notify('Đã kết thúc Bão Vote.', 'info')
        await loadAndRender()
      } catch (err) {
        notify(`Lỗi: ${err.message}`, 'error')
      }
    })

    container.querySelectorAll('[data-delete-storm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Xóa hẳn khung giờ Bão Vote này khỏi database?')) return
        try {
          await adminDeleteStormEvent({ adminCode, stormId: btn.dataset.deleteStorm })
          notify('Đã xóa khung giờ Bão Vote!', 'success')
          await loadAndRender()
        } catch (err) {
          notify(`Lỗi xóa lịch Bão: ${err.message}`, 'error')
        }
      })
    })
  }

  async function loadAndRender() {
    try {
      const [st, sched] = await Promise.all([
        getStormStatus(),
        getStormSchedule().catch(() => []),
      ])
      if (!alive) return
      currentStorm = st
      scheduleList = Array.isArray(sched) ? sched : []
      render()
    } catch (err) {
      if (!alive) return
      notify(`Lỗi tải cấu hình Bão Vote: ${err.message}`, 'error')
    }
  }

  bindEvents()

  const unsubRealtime = onBoardChanged(
    () => {
      if (alive) loadAndRender()
    },
    ['settings', 'assignments', 'storm_events']
  )

  loadAndRender()
  return () => {
    alive = false
    unsubRealtime()
  }
}
