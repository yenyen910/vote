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

    return `
      <div class="storm-logs-box" style="margin-top:20px;padding-top:16px;border-top:1px solid #e2e8f0;">
        <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h4 style="margin:0;">🧾 Chi tiết acc đã vote (${titleSuffix}: ${filtered.length} lượt)</h4>
          <div style="display:flex;gap:8px;align-items:center;">
            <input
              type="search"
              id="stormLogSearchInput"
              placeholder="Tìm acc, người vote, team..."
              value="${logSearch.replace(/"/g, '&quot;')}"
              style="padding:5px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px;"
            />
            <button type="button" class="btn btn-secondary btn-xs" id="btnExportStormLogs" ${!filtered.length ? 'disabled' : ''}>
              Xuất CSV
            </button>
          </div>
        </div>
        <div class="table-wrap" style="max-height:360px;overflow:auto;">
          <table class="table">
            <thead>
              <tr>
                <th>Tài khoản (Identifier)</th>
                <th>Loại</th>
                <th>Người vote</th>
                <th>Team</th>
                <th>Thời gian Done</th>
                <th>Hệ số</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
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
            : ''
        }

        <form id="stormCreateForm" class="storm-form">
          <h4>${hasActive ? 'Tạo lịch Bão Vote mới (sẽ thay thế lịch hiện tại)' : 'Tạo khung giờ Bão Vote mới'}</h4>

          <div class="storm-grid">
            <div class="storm-field">
              <label for="stormStartAt">1. Thời gian bắt đầu (T_start)</label>
              <input type="datetime-local" id="stormStartAt" value="${toLocalDatetimeInput(defaultStart)}" required />
              <small id="stormEndPreview" class="storm-hint"></small>
            </div>

            <div class="storm-field">
              <label>2. Loại Bão Vote (Hệ số nhân)</label>
              <div class="storm-mult-group" id="stormMultGroup">
                ${[2, 3, 4, 5]
                  .map(
                    (m) => `
                  <label class="storm-mult-pill">
                    <input type="radio" name="stormMultiplier" value="${m}" ${m === 3 ? 'checked' : ''} />
                    <span>x${m}${m === 5 ? ' (Siêu Bão)' : ''}</span>
                  </label>
                `
                  )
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

        ${renderScheduleSection()}
        ${renderVoteLogsSection()}
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    const startInput = container.querySelector('#stormStartAt');
    const endPreview = container.querySelector('#stormEndPreview');
    const updateEndPreview = () => {
      if (!startInput?.value) return;
      const start = new Date(startInput.value);
      const end = new Date(start.getTime() + 5 * 3600 * 1000);
      endPreview.textContent = `Giờ kết thúc tự động (+5h): ${formatTime(end.toISOString())}`;
    };
    updateEndPreview();
    startInput?.addEventListener('change', updateEndPreview);

    const freezeCheck = container.querySelector('#stormFreezeEnabled');
    const freezeWrapper = container.querySelector('#stormFreezeModeWrapper');
    freezeCheck?.addEventListener('change', () => {
      freezeWrapper.style.display = freezeCheck.checked ? 'flex' : 'none';
    });

    container.querySelector('#btnCalcCap')?.addEventListener('click', () => {
      const total = container.querySelector('#calcTotalVotes')?.value;
      const nominees = container.querySelector('#calcNominees')?.value;
      const mult = container.querySelector('input[name="stormMultiplier"]:checked')?.value || 3;
      const cap = calculateCapBonus(total, nominees, mult);
      if (cap === null) {
        notify('Vui lòng nhập Tổng vote và Số đề cử hợp lệ', 'error');
        return;
      }
      container.querySelector('#stormCapBonus').value = cap;
      notify(`Đã tính mức trần (${mult === '5' ? '15%' : '10%'}): ${cap.toLocaleString('vi-VN')} điểm`);
    });

    container.querySelector('#stormCreateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const startIso = new Date(startInput.value).toISOString();
        const multiplier = Number(container.querySelector('input[name="stormMultiplier"]:checked').value);
        const capRaw = container.querySelector('#stormCapBonus').value.trim();
        const freezeEnabled = freezeCheck.checked;
        const freezeMode = freezeEnabled
          ? container.querySelector('input[name="stormFreezeMode"]:checked').value
          : 'off';

        currentStorm = await adminCreateStormEvent({
          adminCode,
          startAtIso: startIso,
          multiplier,
          capBonus: capRaw === '' ? null : Number(capRaw),
          freezeMode,
        });
        notify('Đã tạo lịch Bão Vote thành công!', 'success');
        await loadAndRender();
      } catch (err) {
        notify(`Lỗi tạo Bão Vote: ${err.message}`, 'error');
      }
    });

    container.querySelector('#btnUpdateCap')?.addEventListener('click', async () => {
      const val = container.querySelector('#stormUpdateCapInput')?.value.trim();
      if (val === '') {
        notify('Nhập con số trần điểm thưởng trước khi bấm Chốt trần', 'error');
        return;
      }
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          capBonus: Number(val),
        });
        notify('Đã chốt mức trần Bão Vote!', 'success');
        await loadAndRender();
      } catch (err) {
        notify(`Lỗi cập nhật trần: ${err.message}`, 'error');
      }
    });

    container.querySelector('#btnFetchApiCap')?.addEventListener('click', async () => {
      try {
        const stats = await fetchWeYoungCategoryStats();
        if (!stats) {
          notify('Chưa gắn URL API WeYoung (VITE_WEYOUNG_API_URL). Vui lòng nhập tay ô bên cạnh.', 'info');
          return;
        }
        const cap = calculateCapBonus(
          stats.totalFreeVotes,
          stats.nomineeCount,
          currentStorm.configured_multiplier
        );
        if (cap !== null) {
          currentStorm = await adminUpdateStormEvent({
            adminCode,
            stormId: currentStorm.storm_id,
            capBonus: cap,
          });
          notify(`Đã tự động chốt trần từ API: ${cap.toLocaleString('vi-VN')} điểm`, 'success');
          await loadAndRender();
        }
      } catch (err) {
        notify(`Lỗi quét API: ${err.message}`, 'error');
      }
    });

    container.querySelector('#btnUpdateFreeze')?.addEventListener('click', async () => {
      const mode = container.querySelector('#stormUpdateFreezeSelect')?.value;
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          freezeMode: mode,
        });
        notify('Đã cập nhật chế độ đóng băng!', 'success');
        await loadAndRender();
      } catch (err) {
        notify(`Lỗi cập nhật: ${err.message}`, 'error');
      }
    });

    container.querySelector('#btnCancelStorm')?.addEventListener('click', async () => {
      if (!confirm('Xác nhận kết thúc đợt Bão Vote này và mở lại toàn bộ kho?')) return;
      try {
        currentStorm = await adminUpdateStormEvent({
          adminCode,
          stormId: currentStorm.storm_id,
          isActive: false,
        });
        notify('Đã kết thúc Bão Vote.', 'info');
        await loadAndRender();
      } catch (err) {
        notify(`Lỗi: ${err.message}`, 'error');
      }
    });

    // Bấm xem chi tiết acc của từng khung giờ Bão Vote
    container.querySelectorAll('[data-view-storm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.viewStorm;
        loadLogs(target === 'all' ? null : target);
      });
    });

    // Lọc nhanh danh sách acc đã vote
    const searchInput = container.querySelector('#stormLogSearchInput');
    searchInput?.addEventListener('input', (e) => {
      logSearch = e.target.value;
      const caret = e.target.selectionStart;
      draw();
      const nextInput = container.querySelector('#stormLogSearchInput');
      if (nextInput) {
        nextInput.focus();
        nextInput.setSelectionRange(caret, caret);
      }
    });

    // Xuất CSV đối soát acc vote trong khung Bão
    container.querySelector('#btnExportStormLogs')?.addEventListener('click', () => {
      const rows = voteLogs.map((item) => ({
        identifier: item.identifier,
        type: item.account_type,
        user_name: item.user_name || '',
        team: item.team_name || '',
        done_at: formatTime(item.done_at),
        multiplier: `x${item.multiplier || 1}`,
        storm_window: item.storm_start ? `${formatTime(item.storm_start)} - ${formatTime(item.storm_end)}` : '',
      }));
      downloadCsv('doi-soat-bao-vote.csv', rows, [
        'identifier',
        'type',
        'user_name',
        'team',
        'done_at',
        'multiplier',
        'storm_window',
      ]);
    });
  }

  loadAndRender();
}
