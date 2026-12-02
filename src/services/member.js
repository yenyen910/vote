import { rpcAuthed } from './api.js'

export const getMyAccounts = () => rpcAuthed('get_my_accounts')
export const startSession = () => rpcAuthed('start_session')
export const stopSession = () => rpcAuthed('stop_session')
export const completeAccount = (accountId) => rpcAuthed('complete_account', { p_account_id: accountId })

export const addPersonalAccount = ({ mode, type = 'gmail', label = '', identifier = '', secretRef = '' }) =>
  rpcAuthed('add_personal_account', {
    p_mode: mode,
    p_type: type,
    p_label: label,
    p_identifier: identifier,
    p_secret_ref: secretRef,
  })

export const completePersonalAccount = (personalId) =>
  rpcAuthed('complete_personal_account', { p_personal_id: personalId })

export const deletePersonalAccount = (personalId) =>
  rpcAuthed('delete_personal_account', { p_personal_id: personalId })
