// src/services/storm.js
import { supabase } from '../config/supabase.js';
import { getCode } from './session.js';
import { rpcAuthed } from './api.js';

export async function getStormStatus() {
  const { data, error } = await supabase.rpc('get_storm_status');
  if (error) throw error;
  return data;
}

export async function getStormSchedule() {
  const { data, error } = await supabase.rpc('get_storm_schedule');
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
  const code = (adminCode || getCode() || '').trim();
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
  const code = (adminCode || getCode() || '').trim();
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

export async function adminDeleteStormEvent({ adminCode, stormId }) {
  const code = (adminCode || getCode() || '').trim();
  const { error } = await supabase.rpc('admin_delete_storm_event', {
    p_code: code,
    p_storm_id: stormId,
  });
  if (error) throw error;
}

export async function setStormCategoryCaps(stormId, { cap26, cap27, cap28 }) {
  const toNullableInt = (value) => {
    if (value === '' || value === null || value === undefined) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
  };

  return rpcAuthed('admin_set_storm_category_caps', {
    p_storm_id: stormId,
    p_cap_26: toNullableInt(cap26),
    p_cap_27: toNullableInt(cap27),
    p_cap_28: toNullableInt(cap28),
  });
}

export async function getTeamStormCategories() {
  return rpcAuthed('get_team_storm_categories', {});
}

export async function setTeamStormCategories(awardIds) {
  return rpcAuthed('leader_set_team_storm_categories', {
    p_award_ids: awardIds,
  });
}
