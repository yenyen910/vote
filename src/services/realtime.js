// Supabase Realtime (Broadcast): server báo dữ liệu vừa đổi -> client tải lại.
import { supabase } from '../config/supabase.js'
import { clearRpcReadCache } from './api.js'

const listeners = new Set()
let sharedChannel = null
let debounceTimer = null
let pendingPayload = null

const THANK_YOU_AT_MS = new Date('2026-12-20T00:00:00+07:00').getTime()
const THANK_YOU_EVENT_NAME = 'wy:show_thank_you_popup'
let thankYouBroadcastSent = false
let thankYouWatchTimer = null

const TABLE_CACHE_MAP = {
  assignments: [
    'get_subgroup_review_queue',
    'get_subgroup_progress_report',
    'get_member_daily_progress',
    'get_active_done_members_count',
    'team_dashboard_stats',
  ],
  accounts: [
    'get_subgroup_review_queue',
    'get_member_daily_progress',
    'admin_list_accounts_paged',
  ],
  users: [
    'admin_list_users',
    'admin_list_teams_with_subgroups',
    'get_subgroup_progress_report',
    'get_member_daily_progress',
    'team_dashboard_stats',
  ],
  teams: [
    'team_list',
    'admin_list_teams_with_subgroups',
    'get_subgroup_progress_report',
    'team_dashboard_stats',
  ],
  subgroups: [
    'admin_list_teams_with_subgroups',
    'get_subgroup_progress_report',
  ],
  storm_windows: [
    'get_storm_status_v2',
    'get_storm_category_breakdown',
  ],
  storm_category_settings: [
    'get_storm_status_v2',
    'get_storm_category_breakdown',
  ],
  subgroup_daily_kpis: ['get_subgroup_progress_report'],
  member_daily_kpis: ['get_member_daily_progress', 'get_my_progress_kpi'],
}

function emitLocalThankYouPopup() {
  if (typeof document === 'undefined') return
  document.dispatchEvent(new CustomEvent(THANK_YOU_EVENT_NAME))
}

function handleRemoteForceReload() {
  if (typeof window === 'undefined') return
  try {
    const guardKey = `wy_force_reload_${Math.floor(Date.now() / 60000)}`
    if (window.sessionStorage?.getItem(guardKey) === '1') return
    window.sessionStorage?.setItem(guardKey, '1')
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage
  }
  window.location.reload()
}

function invalidateCacheForPayload(payload) {
  const table = payload?.table
  if (!table) {
    clearRpcReadCache('get_subgroup_review_queue')
    clearRpcReadCache('get_subgroup_progress_report')
    clearRpcReadCache('get_member_daily_progress')
    clearRpcReadCache('get_active_done_members_count')
    return
  }

  const prefixes = TABLE_CACHE_MAP[table]
  if (!prefixes || prefixes.length === 0) {
    clearRpcReadCache(table)
    return
  }

  for (const prefix of prefixes) {
    clearRpcReadCache(prefix)
  }
}

function notifyAll(payload) {
  pendingPayload = payload
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    const currentPayload = pendingPayload
    pendingPayload = null
    if (typeof document !== 'undefined' && document.hidden) return

    invalidateCacheForPayload(currentPayload)
    for (const fn of listeners) {
      try {
        fn(currentPayload)
      } catch (e) {
        console.error('Realtime listener error:', e)
      }
    }
  }, 1500)
}

function ensureThankYouWatcher() {
  if (thankYouWatchTimer) return
  const check = () => {
    if (Date.now() >= THANK_YOU_AT_MS) {
      emitLocalThankYouPopup()
      if (!thankYouBroadcastSent) {
        thankYouBroadcastSent = true
        broadcastThankYouPopup()
      }
    }
  }
  check()
  thankYouWatchTimer = setInterval(check, 5000)
}

function ensureChannel() {
  ensureThankYouWatcher()
  if (sharedChannel) return sharedChannel
  sharedChannel = supabase
    .channel('board')
    .on('broadcast', { event: 'board_changed' }, ({ payload }) => notifyAll(payload))
    .on('broadcast', { event: 'accounts' }, ({ payload }) => notifyAll(payload))
    .on('broadcast', { event: 'sync' }, ({ payload }) => notifyAll(payload))
    .on('broadcast', { event: 'thank_you_popup' }, () => emitLocalThankYouPopup())
    .on('broadcast', { event: 'force_reload' }, () => handleRemoteForceReload())
    .subscribe()
  return sharedChannel
}

export async function broadcastThankYouPopup() {
  try {
    const ch = ensureChannel()
    await ch.send({
      type: 'broadcast',
      event: 'thank_you_popup',
      payload: { at: Date.now() },
    })
  } catch (e) {
    console.error('Thank you broadcast error:', e)
  }
}

export async function broadcastForceReload() {
  try {
    const ch = ensureChannel()
    await ch.send({
      type: 'broadcast',
      event: 'force_reload',
      payload: { at: Date.now() },
    })
  } catch (e) {
    console.error('Force reload broadcast error:', e)
  }
}

export async function broadcastBoardChanged(table = 'accounts') {
  try {
    const ch = ensureChannel()
    await ch.send({
      type: 'broadcast',
      event: 'board_changed',
      payload: { table, at: Date.now() },
    })
  } catch (e) {
    console.error('Broadcast error:', e)
  }
}

export function onBoardChanged(callback, tables = null) {
  ensureChannel()
  const handler = (payload) => {
    if (!tables || !payload?.table || tables.includes(payload.table)) {
      callback(payload)
    }
  }
  listeners.add(handler)
  return () => {
    listeners.delete(handler)
    if (listeners.size === 0) {
      clearTimeout(debounceTimer)
      pendingPayload = null
      if (sharedChannel) {
        supabase.removeChannel(sharedChannel)
        sharedChannel = null
      }
    }
  }
}

// Giữ nguyên tên hàm cũ để không ảnh hưởng các file đang import onAccountsChanged
export function onAccountsChanged(callback) {
  return onBoardChanged(callback, ['accounts', 'assignments'])
}