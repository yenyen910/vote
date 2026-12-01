import { h } from '../utils/dom.js'
import { TYPES } from '../config/constants.js'

// kind: fb | website | free | assigned | cooldown | sent | error | none
export const tag = (text, kind = 'none', title) => h('span', { class: `tag tag-${kind}`, title }, text)
export const typeBadge = (type) => tag(TYPES[type] ?? type, type)
