import { rpcAuthed } from './api.js'
import { getCode } from './session.js'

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
  attachNextAvailable(
    await rpcAuthed('get_my_accounts', {
      p_code: getCode(),
      p_type: type,
    }),
    type,
  )

export const startSession = async (type = 'all') =>
  attachNextAvailable(await rpcAuthed('start_session', { p_type: type }), type)

export const stopSession = () => rpcAuthed('stop_session')

export const completeAccount = async (accountId, type = 'all', totpSecret = null) =>
  attachNextAvailable(
    await rpcAuthed('complete_account', {
      p_account_id: accountId,
      p_type: type,
      p_totp_secret: totpSecret || null,
    }),
    type,
  )

export const completePoolAccount = (
  accountId,
  { type = 'all', totpSecret = null } = {},
) => completeAccount(accountId, type, totpSecret)

export const completeDirectedAssignment = ({
  assignmentId = null,
  accountId,
  totpSecret = null,
} = {}) => {
  return rpcAuthed('member_complete_assignment', {
    p_code: getCode(),
    p_assignment_id: assignmentId,
    p_account_id: accountId,
    p_totp_secret: totpSecret || null,
  })
}

export async function reportDirectedAccountError({
  accountId,
  assignmentId = null,
  errorCode = null,
  reason = '',
}) {
  return await rpcAuthed('member_report_assignment_error', {
    p_code: getCode(),
    p_account_id: accountId,
    p_assignment_id: assignmentId,
    p_error_code: errorCode || null,
    p_error_reason: reason || null,
  })
}

export const reportMailError = async (accountId, reason, errorCode, type = 'all') =>
  attachNextAvailable(
    await rpcAuthed('report_mail_error', {
      p_code: getCode(),
      p_account_id: accountId,
      p_reason: reason || null,
      p_error_code: errorCode || null,
      p_type: type || null,
    }),
    type,
  )

export const addPersonalAccount = ({ type = '', identifier = '', secretRef = '' }) =>
  rpcAuthed('add_personal_account', {
    p_mode: 'full',
    p_type: type,
    p_label: '',
    p_identifier: identifier,
    p_secret_ref: secretRef,
  })

export const completePersonalAccount = (personalId) =>
  rpcAuthed('complete_personal_account', {
    p_code: getCode(),
    p_personal_id: personalId,
  })

export const deletePersonalAccount = (personalId) =>
  rpcAuthed('delete_personal_account', { p_personal_id: personalId })
