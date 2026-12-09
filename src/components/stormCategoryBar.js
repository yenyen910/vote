import { h } from '../utils/dom.js'
import { getTeamStormCategories, setTeamStormCategories } from '../services/storm.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'

const AWARD_IDS = ['26', '27', '28']
const AWARD_OPTIONS = [
  { id: '26', label: 'Artist' },
  { id: '27', label: 'Fandom' },
  { id: '28', label: 'Fanmeeting' },
]

let currentTeamConfig = {
  team_key: 'DEFAULT',
  can_edit: false,
  award_ids: [...AWARD_IDS],
}
let teamConfigReady = Promise.resolve()

function normalizeAwardIds(value) {
  if (!Array.isArray(value)) return [...AWARD_IDS]
  const valid = [...new Set(value.filter((id) => AWARD_IDS.includes(id)))].sort()
  return valid.length ? valid : [...AWARD_IDS]
}

export function getSelectedStormAwards() {
  return normalizeAwardIds(currentTeamConfig.award_ids)
}

export function waitForTeamStormConfig() {
  return teamConfigReady
}

export const getSelectedStormAwardIds = getSelectedStormAwards

export function mountStormCategoryBar(hostEl, { onChange } = {}) {
  if (!hostEl) return { element: null, getAwardIds: getSelectedStormAwards, destroy: () => {} }

  currentTeamConfig = {
    team_key: 'DEFAULT',
    can_edit: false,
    award_ids: [...AWARD_IDS],
  }

  let alive = true
  let saving = false
  const barEl = h('div', { class: 'storm-category-bar' })
  hostEl.append(barEl)

  function render() {
    const selected = getSelectedStormAwards()
    const allSelected = AWARD_OPTIONS.every((option) => selected.includes(option.id))
    const canEdit = currentTeamConfig.can_edit
    const pills = AWARD_OPTIONS.map((option) => {
      const active = selected.includes(option.id)

      if (!canEdit) {
        return h('span', {
          class: `tag ${active ? 'tag-assigned' : 'tag-none'} storm-category-bar__tag`,
          style: active ? 'background:var(--primary);color:#fff;' : '',
        }, option.label)
      }

      return h('button', {
        type: 'button',
        class: `btn btn-xs ${active ? 'btn-primary' : 'btn-ghost'} storm-category-bar__option`,
        disabled: saving,
        'aria-pressed': active ? 'true' : 'false',
        onclick: () => {
          if (selected.includes(option.id)) {
            if (selected.length > 1) updateAwards(selected.filter((id) => id !== option.id))
          } else {
            updateAwards([...selected, option.id].sort())
          }
        },
      }, option.label)
    })

    const allButton = canEdit
      ? h('button', {
          type: 'button',
          class: `btn btn-xs ${allSelected ? 'btn-primary' : 'btn-outline'} storm-category-bar__option`,
          disabled: saving,
          'aria-pressed': allSelected ? 'true' : 'false',
          onclick: () => updateAwards([...AWARD_IDS]),
        }, 'Tất cả')
      : null

    barEl.replaceChildren(
      h('div', { class: 'storm-category-bar__inner' },
        h('div', { class: 'storm-category-bar__main' },
          h('span', { class: 'storm-category-bar__title' },
            canEdit ? 'Hạng mục vote của Team:' : 'Hạng mục vote chỉ định của Team:'),
          h('div', { class: 'storm-category-bar__options' }, ...pills, allButton),
        ),
        saving ? h('span', { class: 'storm-category-bar__saving' }, 'Đang lưu...') : null,
      ),
    )
  }

  async function loadConfig() {
    try {
      const result = await getTeamStormCategories()
      if (!alive || !result) return
      currentTeamConfig = {
        team_key: result.team_key || 'DEFAULT',
        can_edit: Boolean(result.can_edit),
        award_ids: normalizeAwardIds(result.award_ids),
      }
      render()
      onChange?.(getSelectedStormAwards())
    } catch (error) {
      if (alive) console.error('Lỗi tải hạng mục Bão của team:', error)
    }
  }

  async function updateAwards(nextIds) {
    if (!currentTeamConfig.can_edit || saving || !nextIds.length) return
    const previousIds = [...currentTeamConfig.award_ids]
    currentTeamConfig.award_ids = normalizeAwardIds(nextIds)
    saving = true
    render()

    try {
      const result = await setTeamStormCategories(currentTeamConfig.award_ids)
      if (!alive) return
      if (Array.isArray(result?.award_ids)) {
        currentTeamConfig.award_ids = normalizeAwardIds(result.award_ids)
      }
      onChange?.(getSelectedStormAwards())
    } catch (error) {
      currentTeamConfig.award_ids = previousIds
      if (alive) toast(`Không thể lưu hạng mục của team: ${error.message || error}`, 'err')
    } finally {
      saving = false
      if (alive) render()
    }
  }

  render()
  const unsubscribe = onBoardChanged(() => {
    if (alive) teamConfigReady = loadConfig()
  }, ['team_storm_settings'])
  teamConfigReady = loadConfig()

  return {
    element: barEl,
    getAwardIds: getSelectedStormAwards,
    destroy: () => {
      alive = false
      unsubscribe()
      barEl.remove()
    },
  }
}
