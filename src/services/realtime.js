// Supabase Realtime (Broadcast): server báo dữ liệu vừa đổi -> client tải lại.
import { supabase } from '../config/supabase.js'

const listeners = new Set()
let sharedChannel = null
let debounceTimer = null

function notifyAll(payload) {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    for (const fn of listeners) {
      try {
        fn(payload)
      } catch (e) {
        console.error('Realtime listener error:', e)
      }
    }
  }, 250)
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
    if (listeners.size === 0 && sharedChannel) {
      supabase.removeChannel(sharedChannel)
      sharedChannel = null
    }
  }
}

// Giữ nguyên tên hàm cũ để không ảnh hưởng các file đang import onAccountsChanged
export function onAccountsChanged(callback) {
  return onBoardChanged(callback, ['accounts', 'assignments'])
}
