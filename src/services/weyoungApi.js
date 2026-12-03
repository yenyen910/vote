// src/services/weyoungApi.js
// Module kết nối API bảng xếp hạng WeYoung (Plug-and-Play)

/**
 * Tính điểm trần cộng thêm tối đa theo đúng luật WeYoung:
 * - Bão x2, x3, x4: 10% trung bình lượt bình chọn miễn phí hợp lệ của các đề cử trong hạng mục
 * - Siêu Bão x5: 15% trung bình lượt bình chọn miễn phí hợp lệ của các đề cử trong hạng mục
 */
export function calculateCapBonus(totalValidFreeVotes, nomineeCount, multiplier) {
  const total = Number(totalValidFreeVotes);
  const count = Number(nomineeCount);
  const mult = Number(multiplier);

  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(count) || count <= 0) {
    return null;
  }

  const rate = mult === 5 ? 0.15 : 0.10;
  return Math.ceil((total / count) * rate);
}

/**
 * Hook chờ gắn API của WeYoung lúc bắt đầu Bão Vote (T_start).
 * Khi nào có URL API, thay thế phần bên trong để trả về { totalFreeVotes, nomineeCount }.
 */
export async function fetchWeYoungCategoryStats(/* categoryId */) {
  const apiUrl = import.meta.env.VITE_WEYOUNG_API_URL || '';
  if (!apiUrl) {
    return null; // Chưa cấu hình API -> dùng chế độ Admin nhập/chốt tay
  }

  const res = await fetch(apiUrl);
  if (!res.ok) {
    throw new Error(`Không gọi được API WeYoung (${res.status})`);
  }

  const data = await res.json();
  // TODO: Điều chỉnh mapping field theo JSON thực tế của WeYoung khi mở cổng vote
  // Ví dụ:
  // const nominees = data?.data?.nominees || [];
  // const totalFreeVotes = nominees.reduce((sum, item) => sum + Number(item.free_votes || 0), 0);
  // return { totalFreeVotes, nomineeCount: nominees.length };
  return data;
}
