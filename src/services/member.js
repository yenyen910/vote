import { rpcAuthed } from './api.js'

export const getMyAccounts = (type = 'all') => rpcAuthed('get_my_accounts', { p_type: type })
export const startSession = (type = 'all') => rpcAuthed('start_session', { p_type: type })
export const stopSession = () => rpcAuthed('stop_session')
export const completeAccount = (accountId, type = 'all') =>
  rpcAuthed('complete_account', { p_account_id: accountId, p_type: type })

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
