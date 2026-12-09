import { h } from '../utils/dom.js'

const STORAGE_KEY = 'storm_selected_categories_v1'

export const STORM_CATEGORIES = [
  { key: 'all', label: 'Tất cả', awardIds: ['26', '27', '28'] },
  { key: '26', label: 'Artist', awardIds: ['26'] },
  { key: '27', label: 'Fandom', awardIds: ['27'] },
  { key: '28', label: 'Fanmeeting', awardIds: ['28'] },
]

function loadSavedKeys() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '["all"]')
    if (!Array.isArray(raw) || !raw.length) return ['all']
    if (raw.includes('all')) return ['all']
    const valid = raw.filter((key) => ['26', '27', '28'].includes(key)).slice(0, 2)
    return valid.length ? valid : ['all']
  } catch {
    return ['all']
  }
}

function saveKeys(keys) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(keys))
}

export function getSelectedStormAwardIds() {
  const keys = loadSavedKeys()
  if (keys.includes('all')) return ['26', '27', '28']
  return keys
}

export function mountStormCategoryBar(hostEl, { onChange } = {}) {
  let selectedKeys = loadSavedKeys()
  const btnMap = new Map()

  function syncUI() {
    for (const [key, btn] of btnMap.entries()) {
      const active = selectedKeys.includes(key)
      btn.className = `btn btn-xs ${active ? 'btn-primary' : 'btn-outline'}`
      btn.setAttribute('aria-pressed', active ? 'true' : 'false')
    }
  }

  function handleSelect(key) {
    if (key === 'all') {
      selectedKeys = ['all']
    } else {
      let next = selectedKeys.filter((item) => item !== 'all')
      if (next.includes(key)) {
        next = next.filter((item) => item !== key)
        if (!next.length) next = ['all']
      } else if (next.length >= 2) {
        next = ['all']
      } else {
        next.push(key)
      }
      selectedKeys = next
    }

    saveKeys(selectedKeys)
    syncUI()
    onChange?.(getSelectedStormAwardIds())
  }

  const pills = STORM_CATEGORIES.map((category) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-outline btn-xs',
        style: 'border-radius:999px;padding:4px 12px;font-weight:600;',
        onclick: () => handleSelect(category.key),
      },
      category.label
    )
    btnMap.set(category.key, btn)
    return btn
  })

  const barEl = h(
    'div',
    {
      class: 'storm-category-bar',
      style:
        'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;margin:8px 0 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;',
    },
    h(
      'span',
      { style: 'font-size:13px;font-weight:500;color:#334155;' },
      'Trong khung giờ bão vote, bạn vote những hạng mục nào:'
    ),
    h('div', { style: 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;' }, ...pills)
  )

  syncUI()
  if (hostEl) hostEl.append(barEl)

  return {
    element: barEl,
    getAwardIds: getSelectedStormAwardIds,
    destroy: () => barEl.remove(),
  }
}
