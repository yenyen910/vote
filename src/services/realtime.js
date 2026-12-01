// Supabase Realtime (Broadcast): server báo "account vừa đổi" -> client tải lại.
import { supabase } from '../config/supabase.js'

export function onAccountsChanged(callback) {
  const channel = supabase
    .channel('board')
    .on('broadcast', { event: 'accounts' }, callback)
    .subscribe()
  return () => supabase.removeChannel(channel)
}
