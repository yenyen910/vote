// src/services/storm.js
import { supabase } from '../config/supabase.js';

// Tự động dò tìm mã code đang đăng nhập trong storage của trình duyệt
function resolveAdminCode(passedCode) {
  if (passedCode && String(passedCode).trim()) {
    return String(passedCode).trim();
  }

  const storages = [window.localStorage, window.sessionStorage];
  for (const store of storages) {
    try {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        const raw = store.getItem(key);
        if (!raw) continue;

        // Trường hợp lưu chuỗi mã code trực tiếp (8 ký tự in hoa/số)
        const trimmed = raw.replace(/^"|"$/g, '').trim();
        if (/^[A-Z0-9]{6,12}$/i.test(trimmed)) {
          return trimmed.toUpperCase();
        }

        // Trường hợp lưu object JSON có chứa field code
        if (raw.startsWith('{')) {
          const parsed = JSON.parse(raw);
          const code = parsed?.code || parsed?.user?.code;
          if (code) return String(code).trim().toUpperCase();
        }
      }
    } catch {
      // Bỏ qua nếu không parse được JSON
    }
  }
  return '';
}

export async function getStormStatus() {
  const { data, error } = await supabase.rpc('get_storm_status');
  if (error) throw error;
  return data;
}

export async function adminCreateStormEvent({
  adminCode,
  startAtIso,
  multiplier,
  capBonus = null,
  freezeMode = 'soft',
}) {
  const code = resolveAdminCode(adminCode);
  if (!code) {
    throw new Error('Không tìm thấy mã Admin trong phiên đăng nhập. Hãy đăng xuất và đăng nhập lại.');
  }

  const { data, error } = await supabase.rpc('admin_create_storm_event', {
    p_code: code,
    p_start_at: startAtIso,
    p_multiplier: Number(multiplier),
    p_cap_bonus: capBonus !== null && capBonus !== '' ? Number(capBonus) : null,
    p_freeze_mode: freezeMode,
  });
  if (error) throw error;
  return data;
}

export async function adminUpdateStormEvent({
  adminCode,
  stormId,
  capBonus = undefined,
  freezeMode = undefined,
  isActive = undefined,
}) {
  const code = resolveAdminCode(adminCode);
  if (!code) {
    throw new Error('Không tìm thấy mã Admin trong phiên đăng nhập.');
  }

  const { data, error } = await supabase.rpc('admin_update_storm_event', {
    p_code: code,
    p_storm_id: stormId,
    p_cap_bonus: capBonus === undefined ? null : capBonus,
    p_freeze_mode: freezeMode === undefined ? null : freezeMode,
    p_is_active: isActive === undefined ? null : isActive,
  });
  if (error) throw error;
  return data;
}
