// src/components/stormBanner.js
import { getStormStatus } from '../services/storm.js';

function formatCountdown(ms) {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function formatHour(iso) {
  return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function mountStormBanner(container) {
  let state = null;
  let timerId = null;

  async function refresh() {
    try {
      state = await getStormStatus();
      render();
    } catch (err) {
      console.error('Lỗi tải banner Bão Vote:', err);
    }
  }

  function render() {
    if (!container) return;
    if (!state || state.phase === 'none') {
      container.innerHTML = '';
      return;
    }

    const now = Date.now();
    const startMs = new Date(state.start_at).getTime();
    const endMs = new Date(state.end_at).getTime();
    const firstHourEndMs = startMs + 3600 * 1000;

    if (state.phase === 'pre_storm') {
      const remain = formatCountdown(startMs - now);
      const isHard = state.freeze_mode === 'hard';
      const isSoft = state.freeze_mode === 'soft';

      container.innerHTML = `
        <div class="storm-banner storm-banner--pre">
          <div class="storm-banner-title">
            ⚡ SẮP CÓ BÃO VOTE <strong>x${state.configured_multiplier}</strong> (${formatHour(state.start_at)} – ${formatHour(state.end_at)})
            <span class="storm-timer">Mở sau: ${remain}</span>
          </div>
          ${
            isHard
              ? `<p class="storm-banner-desc">🔒 <strong>Kho chung đang tạm đóng băng</strong> để giữ acc ăn trọn <strong>2 lượt Bão Vote</strong> (Lượt 1 lúc ${formatHour(state.start_at)}, Lượt 2 sau 4 tiếng). Nếu đang giữ acc cá nhân, hãy đợi đến ${formatHour(state.start_at)} hãy bấm!</p>`
              : isSoft
              ? `<p class="storm-banner-desc">⚠️ <strong>Khuyến nghị đợi:</strong> Các mail đang sẵn sàng lúc này nếu đợi đến <strong>${formatHour(state.start_at)}</strong> sẽ vote được <strong>2 lần</strong> trong khung Bão x${state.configured_multiplier}!</p>`
              : `<p class="storm-banner-desc">Chuẩn bị sẵn sàng xả vote đồng loạt vào lúc <strong>${formatHour(state.start_at)}</strong>.</p>`
          }
        </div>
      `;
      return;
    }

    if (state.phase === 'active_bonus') {
      const remain = formatCountdown(endMs - now);
      const inFirstHour = now < firstHourEndMs;
      const pct = state.max_base_votes
        ? Math.min(100, Math.round((state.storm_done_count / state.max_base_votes) * 100))
        : null;

      container.innerHTML = `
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
      `;
      return;
    }

    if (state.phase === 'active_capped') {
      container.innerHTML = `
        <div class="storm-banner storm-banner--capped">
          <div class="storm-banner-title">
            ✅ ĐÃ CHẠM GIỚI HẠN BÃO VOTE (100%) 
          </div>
          <p class="storm-banner-desc">
           
          </p>
        </div>
      `;
    }
  }

  refresh();
  // Cập nhật đếm ngược mỗi giây và đồng bộ lại số liệu từ server mỗi 15 giây
  let tick = 0;
  timerId = setInterval(() => {
    tick += 1;
    if (tick % 15 === 0) {
      refresh();
    } else {
      render();
    }
  }, 1000);

  return () => clearInterval(timerId);
}
