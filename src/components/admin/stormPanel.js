// src/components/admin/stormPanel.js
import {
  getStormStatus,
  getStormSchedule,
  adminCreateStormEvent,
  adminUpdateStormEvent,
  adminDeleteStormEvent,
} from '../../services/storm.js';
import { calculateCapBonus, fetchWeYoungCategoryStats } from '../../services/weyoungApi.js';

function formatTime(iso) {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

function toLocalDatetimeInput(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function renderStormPanel(container, { adminCode, onToast }) {
  let currentStorm = null;
  let schedule = [];

  const notify = (msg, type = 'info') => {
    if (typeof onToast === 'function') onToast(msg, type);
    else alert(msg);
  };

  async function loadAndRender() {
    try {
      const [st, sched] = await Promise.all([
        getStormStatus(),
        getStormSchedule().catch(() => []),
      ]);
      currentStorm = st;
      schedule = Array.isArray(sched) ? sched : [];
    } catch (err) {
      console.error('Lỗi tải trạng thái Bão Vote:', err);
    }
    draw();
  }

  function renderScheduleTable() {
    if (!schedule.length) {
      return `
        <div style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;">
          <h4>📅 Lịch Bão Vote & Thống kê số vote theo khung</h4>
          <p class="muted">Chưa có khung giờ Bão Vote nào trong hôm nay.</p>
        </div>
      `;
    }

    const rows = schedule
      .map((s) => {
        const statusBadge =
          s.status === 'active'
            ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">🔥 Đang chạy</span>'
            : s.status === 'upcoming'
            ? '<span style="background:#e0f2fe;color:#075985;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">⏰ Sắp tới</span>'
            : '<span style="background:#e2e8f0;color:#475569;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">Đã kết thúc</span>';

        return `
          <tr>
            <td><strong>${formatTime(s.start_at)}</strong> → ${formatTime(s.end_at)}</td>
            <td><span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:999px;font-weight:700;">x${s.multiplier}</span></td>
            <td><strong>${Number(s.done_count || 0).toLocaleString('vi-VN')}</strong> vote</td>
            <td>${statusBadge}</td>
            <td>
              <button type="button" class="btn btn-danger btn-xs" data-delete-storm="${s.id}" title="Xóa hẳn khung giờ này khỏi database">
                🗑️ Xóa lịch
              </button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;">
        <h4 style="margin-bottom:10px;">📅 Lịch Bão Vote & Thống kê số vote theo khung (${schedule.length} khung)</h4>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Khung giờ</th>
                <th>Hệ số</th>
                <th>Số vote trong khung</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function draw() {
    const defaultStart = new Date(Date.now() + 4 * 3600 * 1000);
    defaultStart.setMinutes(0, 0, 0);

    const hasActive = currentStorm && currentStorm.phase !== 'none';
    const pct =
      hasActive && currentStorm.max_base_votes
        ? Math.min(100, Math.round((currentStorm.storm_done_count / currentStorm.max_base_votes) * 100))
        : 0;

    container.innerHTML = `
      <div class="storm-admin-card">
        <div class="storm-admin-header">
          <h3>⚡ Điều phối Bão Vote</h3>
          <span class="storm-badge storm-badge--${currentStorm?.phase || 'none'}">
            ${
              currentStorm?.phase === 'pre_storm'
                ? 'Sắp diễn ra (Chờ giờ G)'
                : currentStorm?.phase === 'active_bonus'
                ? `Đang Bão x${currentStorm.effective_multiplier}`
                : currentStorm?.phase === 'active_capped'
                ? 'Đã chạm trần (Đang tính x1)'
                : 'Chưa có lịch Bão'
            }
          </span>
        </div>

        ${
          hasActive
            ? `
          <div class="storm-active-box">
            <div class="storm-metrics">
              <div><strong>Khung giờ:</strong> ${formatTime(currentStorm.start_at)} →${formatTime(currentStorm.end_at)} (5 tiếng)</div>
              <div><strong>Hệ số cấu hình:</strong> x${currentStorm.configured_multiplier} 
                (Đang áp dụng: <strong>x${currentStorm.effective_multiplier}</strong>)</div>
              <div><strong>Mức trần cộng thêm:</strong> ${
                currentStorm.cap_bonus !== null
                  ? `${Number(currentStorm.cap_bonus).toLocaleString('vi-VN')} điểm (Tối đa ${Number(currentStorm.max_base_votes).toLocaleString('vi-VN')} lượt gốc)`
                  : '<em>Chưa chốt (Chờ giờ G nhập/quét)</em>'
              }</div>
              <div><strong>Tiến độ Bão:</strong> ${Number(currentStorm.storm_done_count).toLocaleString('vi-VN')}${
                currentStorm.max_base_votes
                  ? `/ ${Number(currentStorm.max_base_votes).toLocaleString('vi-VN')} lượt (${pct}%)`
                  : 'lượt đã Done'
              }</div>
              <div><strong>Acc đủ điều kiện 2 lượt Bão trong kho:</strong> ${currentStorm.eligible_two_votes_count} acc</div>
            </div>

            ${
              currentStorm.max_base_votes
                ? `<div class="storm-progress"><div class="storm-progress-bar" style="width:${pct}%"></div></div>`
                : ''
            }

            <div class="storm-quick-actions">
              <div class="storm-inline-group">
                <label>Chốt / Cập nhật trần điểm thưởng:</label>
                <input type="number"
