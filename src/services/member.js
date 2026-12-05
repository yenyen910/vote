import { rpcAuthed } from './api.js'

async function attachNextAvailable(state, type = 'all') {
  if (!state || !state.is_active || (state.accounts && state.accounts.length > 0)) {
    return { ...state, next_available_at: null }
  }
  try {
    const nextAvailableAt = await rpcAuthed('get_next_shared_available', { p_type: type })
    return { ...state, next_available_at: nextAvailableAt || null }
  } catch {
    return { ...state, next_available_at: null }
  }
}

export const getMyAccounts = async (type = 'all') =>
  attachNextAvailable(await rpcAuthed('get_my_accounts', { p_type: type }), type)

export const startSession = async (type = 'all') =>
  attachNextAvailable(await rpcAuthed('start_session', { p_type: type }), type)

export const stopSession = () => rpcAuthed('stop_session')

export const completeAccount = async (accountId, type = 'all') =>
  attachNextAvailable(await rpcAuthed('complete_account', { p_account_id: accountId, p_type: type }), type)

export const addPersonalAccount = ({ type = '', identifier = '', secretRef = '' }) =>
  rpcAuthed('add_personal_account', {
    p_mode: 'full',
    p_type: type,
    p_label: '',
    p_identifier: identifier,
    p_secret_ref: secretRef,
  })

export const completePersonalAccount = (personalId) =>
  rpcAuthed('complete_personal_account', { p_personal_id: personalId })

export const deletePersonalAccount = (personalId) =>
  rpcAuthed('delete_personal_account', { p_personal_id: personalId })
// Thêm vào file src/services/member.js (giữ nguyên các hàm hiện có)
export function reportMailError(accountId, reason, type = null) {
  return rpc('report_mail_error', {
    p_code: getCode(),
    p_account_id: accountId,
    p_reason: reason || null,
    p_type: type || null,
  })
}
