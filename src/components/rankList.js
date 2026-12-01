import { h } from '../utils/dom.js'

// rows: [{ name, value, is_me? }]
export const rankList = (rows) =>
  h('ol', { class: 'rank' }, rows.map((r, i) =>
    h('li', { class: r.is_me ? 'rank-row me' : 'rank-row' },
      h('span', { class: 'rank-no' }, i + 1),
      h('span', { class: 'rank-name' }, r.name),
      h('span', { class: 'rank-val' }, r.value))))
