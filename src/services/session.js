import { STORAGE_KEY } from '../config/constants.js'

export const getCode = () => localStorage.getItem(STORAGE_KEY)
export const setCode = (code) => localStorage.setItem(STORAGE_KEY, code)
export const clearCode = () => localStorage.removeItem(STORAGE_KEY)
