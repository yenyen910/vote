// src/components/admin/stormPanel.js
import {
  getStormStatus,
  getStormSchedule,
  getStormVoteLogs,
  adminCreateStormEvent,
  adminUpdateStormEvent,
} from '../../services/storm.js';
import { calculateCapBonus, fetchWeYoungCategoryStats } from '../../services/weyoungApi.js';
import { downloadCsv } from '../../utils/csv.js';

function formatTime(iso) {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

function formatHourOnly(iso) {
  if (!iso) return '--:--';
  return new Date(iso).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function toLocalDatetimeInput(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function renderStormPanel(container, { adminCode, onToast }) {
  let currentStorm = null;
  let schedule = [];
  let selectedStormId = null; // null = tất cả lượt vote giờ bão, hoặc uuid của 1 khung giờ cụ thể
  let voteLogs = [];
  let loadingLogs = false;
  let logSearch = '';

  const notify = (msg, type = 'info') => {
    if (typeof onToast === 'function') onToast(msg, type);
    else alert(msg);
  };

  async function loadLogs(stormId = null) {
    selectedStormId = stormId;
    loadingLogs = true;
    draw();
    try {
      const data = await getStormVoteLogs({ adminCode, stormId });
      voteLogs = Array.isArray(data) ? data : [];
    } catch (err) {
      console.error('Lỗi tải chi tiết vote Bão:', err);
      voteLogs = [];
    } finally {
      loadingLogs = false;
      draw();
    }
  }

  async function loadAndRender() {
    try {
      const [st, sched, logs] = await Promise.all([
        getStormStatus(),
        getStormSchedule().catch(() => []),
        getStormVoteLogs({ adminCode, stormId: selectedStormId }).catch(() => []),
      ]);
      currentStorm = st;
      schedule = Array.isArray(sched) ? sched : [];
      voteLogs = Array.isArray(logs) ? logs : [];
    } catch (err) {
      console.error('Lỗi tải trạng thái Bão Vote:', err);
    }
    draw();
  }

  function renderScheduleSection() {
    if (!schedule.length) {
      return `
        <div class="storm-history-box" style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;">
          <h4>📅 Lịch Bão Vote hôm nay & sắp tới</h4>
          <p class="muted">Chưa có khung giờ Bão Vote nào trong hôm nay.</p>
        </div>
      `;
    }

    const rows = schedule
      .map((s) => {
        const isSelected = selectedStormId === s.id;
        const statusBadge =
          s.status === 'active'
            ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">🔥 Đang chạy</span>'
            : s.status === 'upcoming'
            ? '<span style="background:#e0f2fe;color:#075985;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">⏰ Sắp tới</span>'
            : '<span style="background:#e2e8f0;color:#475569;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;">Đã kết thúc</span>';

        return `
          <tr style="${isSelected ? 'background:#fffbeb;' : ''}">
            <td><strong>${formatTime(s.start_at)}</strong> → ${formatTime(s.end_at)}</td>
            <td><span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:999px;font-weight:700;">x${s.multiplier}</span></td>
            <td>${Number(s.done_count || 0).toLocaleString('vi-VN')} lượt</td>
            <td>${statusBadge}</td>
            <td>
              <button type="button" class="btn btn-secondary btn-xs" data-view-storm="${s.id}">
                ${isSelected ? 'Đang xem' : '🔍 Xem acc'}
              </button>
            </td>
          </tr>
        `;
      })
      .join('');

    return `
      <div class="storm-history-box" style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h4 style="margin:0;">📅 Lịch Bão Vote hôm nay & sắp tới (${schedule.length} khung)</h4>
          ${
            selectedStormId
              ? `<button type="button" class="btn btn-ghost btn-xs" data-view-storm="all">Xem tất cả khung Bão</button>`
              : ''
          }
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Khung giờ</th>
                <th>Hệ số</th>
                <th>Lượt đã Done</th>
                <th>Trạng thái</th>
                <th>Đối soát</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderVoteLogsSection() {
    const keyword = logSearch.trim().toLowerCase();
    const filtered = keyword
      ? voteLogs.filter(
          (item) =>
            (item.identifier || '').toLowerCase().includes(keyword) ||
            (item.user_name || '').toLowerCase().includes(keyword) ||
            (item.team_name || '').toLowerCase().includes(keyword)
        )
      : voteLogs;

    const selectedStorm = schedule.find((s) => s.id === selectedStormId);
    const titleSuffix = selectedStorm
      ? `khung ${formatTime(selectedStorm.start_at)} – ${formatTime(selectedStorm.end_at)} (x${selectedStorm.multiplier})`
      : 'tất cả khung Bão Vote';

    const rowsHtml = loadingLogs
      ? `<tr><td colspan="6" class="muted">Đang tải danh sách acc...</td></tr>`
      : !filtered.length
      ? `<tr><td colspan="6" class="muted">Chưa có acc nào vote trong ${titleSuffix}.</td></tr>`
      : filtered
          .map(
            (item) => `
          <tr>
            <td><code>${item.identifier || ''}</code></td>
            <td>${(item.account_type || '').toUpperCase()}</td>
            <td>${item.user_name || '—'}</td>
            <td>${item.team_name || 'Chưa phân team'}</td>
            <td>${formatTime(item.done_at)} (${formatHourOnly(item.done_at)})</td>
            <td>
              <span style="background:#fef3c7;color:#92400e;padding:2px 8px;border-radius:999px;font-weight:700;">
                ⚡ x${item.multiplier || 1}
              </span>
            </td>
          </tr>
        `
          )
          .join('');
