import { supabase } from '../config/supabase.js'
import { getCode } from './session.js'

export const STORM_CATEGORY_ORDER = ['artist', 'fandom', 'fanmeeting']

export const STORM_CATEGORY_LABELS = {
  artist: 'Artist',
  fandom: 'Fandom',
  fanmeeting: 'Fanmeeting',
}

const STORM_STATUS_TTL_MS = 20_000
let _stormStatusCache = null
let _stormStatusCachedAt = 0
let _stormStatusInFlight = null

const CATEGORY_SELECTION_TTL_MS = 15_000
const _categorySelectionCache = new Map()
const _categorySelectionInFlight = new Map()

export function invalidateStormStatusCache() {
  _stormStatusCache = null
  _stormStatusCachedAt = 0
}

export function invalidateStormCategorySelectionCache() {
  _categorySelectionCache.clear()
}

function resolveCode(code) {
  return String(code || getCode() || '').trim()
}

export function formatStormLine(catObj) {
  const base = Math.max(0, Number(catObj?.base ?? 0) || 0)
  const bonus = Math.max(0, Number(catObj?.bonus ?? 0) || 0)
  const total = Math.max(0, Number(catObj?.total ?? base + bonus) || 0)
  return `${base.toLocaleString('vi-VN')} lượt (+${bonus.toLocaleString('vi-VN')} bonus) = ${total.toLocaleString('vi-VN')} vote`
}

export async function fetchStormStatusV2(opts = {}) {
  const force = Boolean(opts?.force)
  const ttlMs = Math.max(1_000, Number(opts?.ttlMs ?? STORM_STATUS_TTL_MS) || STORM_STATUS_TTL_MS)
  const now = Date.now()

  if (!force && _stormStatusCache !== null && now - _stormStatusCachedAt < ttlMs) {
    return _stormStatusCache
  }

  if (_stormStatusInFlight) {
    return _stormStatusInFlight
  }

  _stormStatusInFlight = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_storm_status_v2')
      if (error) throw error
      _stormStatusCache = data
      _stormStatusCachedAt = Date.now()
      return data
    } finally {
      _stormStatusInFlight = null
    }
  })()

  return _stormStatusInFlight
}

export async function fetchStormCategorySelection(code, opts = {}) {
  const resolved = resolveCode(code)
  const force = Boolean(opts?.force)
  const key = resolved || '__default__'
  const now = Date.now()

  if (!force) {
    const hit = _categorySelectionCache.get(key)
    if (hit && hit.expiresAt > now) {
      return hit.data
    }
  }

  if (_categorySelectionInFlight.has(key)) {
    return _categorySelectionInFlight.get(key)
  }

  const promise = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_storm_category_selection', {
        p_code: resolved,
      })
      if (error) throw error
      _categorySelectionCache.set(key, {
        data,
        expiresAt: Date.now() + CATEGORY_SELECTION_TTL_MS,
      })
      return data
    } finally {
      _categorySelectionInFlight.delete(key)
    }
  })()

  _categorySelectionInFlight.set(key, promise)
  return promise
}

export async function saveStormCategorySelection(code, categories) {
  const { data, error } = await supabase.rpc('set_storm_category_selection', {
    p_code: resolveCode(code),
    p_categories: categories,
  })
  if (error) throw error
  invalidateStormCategorySelectionCache()
  return data
}

export async function createStormWindow({ code, startAt, durationHours, multiplier }) {
  const { data, error } = await supabase.rpc('admin_create_storm_window', {
    p_code: resolveCode(code),
    p_start_at: new Date(startAt).toISOString(),
    p_duration_hours: Number(durationHours),
    p_multiplier: Number(multiplier),
  })
  if (error) throw error
  invalidateStormStatusCache()
  return data
}

export async function setStormWindowActive({ code, stormId, isActive }) {
  const { error } = await supabase.rpc('admin_update_storm_event', {
    p_code: resolveCode(code),
    p_storm_id: stormId,
    p_is_active: Boolean(isActive),
  })
  if (error) throw error
  invalidateStormStatusCache()
}

export async function deleteStormWindow({ code, stormId }) {
  const { error } = await supabase.rpc('admin_delete_storm_event', {
    p_code: resolveCode(code),
    p_storm_id: stormId,
  })
  if (error) throw error
  invalidateStormStatusCache()
}

export async function fetchStormHistory({ code, limit = 30 }) {
  const { data, error } = await supabase.rpc('admin_storm_history', {
    p_code: resolveCode(code),
    p_limit: Number(limit) || 30,
  })
  if (error) throw error
  return Array.isArray(data) ? data : []
}