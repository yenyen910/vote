// src/services/storm.js
import { supabase } from '../config/supabase.js';
import { getCode } from './session.js';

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

export async function getStormVoteLogs({ adminCode, stormId = null } = {}) {
  const code = (adminCode || getCode() || '').trim();
  const { data, error } = await supabase.rpc('admin_storm_vote_logs', {
    p_code: code,
    p_storm_id: stormId,
  });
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
