// Supabase Realtime (Broadcast): server báo dữ liệu vừa đổi -> client tải lại.
import { supabase } from '../config/supabase.js'
import { clearRpcReadCache } from './api.js'

const listeners = new Set()
let sharedChannel = null
let debounceTimer = null
let pendingPayload = null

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
  subgroup_daily_kpis: ['get_subgroup_progress_report'],
  member_daily_kpis: ['get_member_daily_progress', 'get_my_progress_kpi'],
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

function ensureChannel() {
  if (sharedChannel) return sharedChannel
  sharedChannel = supabase
    .channel('board')
    .on('broadcast', { event: 'board_changed' }, ({ payload }) => notifyAll(payload))
    .on('broadcast', { event: 'accounts' }, ({ payload }) => notifyAll(payload))
    .on('broadcast', { event: 'sync' }, ({ payload }) => notifyAll(payload))
    .subscribe()
  return sharedChannel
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