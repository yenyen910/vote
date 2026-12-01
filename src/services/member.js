import { rpcAuthed } from './api.js'

export const getMyAccounts = () => rpcAuthed('get_my_accounts')
export const completeAccount = (accountId) => rpcAuthed('complete_account', { p_account_id: accountId })
