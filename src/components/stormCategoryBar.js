import { h } from '../utils/dom.js'
import {
  STORM_CATEGORY_ORDER,
  STORM_CATEGORY_LABELS,
  fetchStormCategorySelection,
  saveStormCategorySelection,
} from '../services/storm.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'

function normalizeCategories(value) {
  if (!Array.isArray(value)) return [...STORM_CATEGORY_ORDER]
  const selected = STORM_CATEGORY_ORDER.filter((key) => value.includes(key))
  return selected.length ? selected : [...STORM_CATEGORY_ORDER]
}

export function mountStormCategoryBar(hostEl, user = {}) {
  if (!hostEl) {
    return { destroy: () => {}, getSelected: () => [...STORM_CATEGORY_ORDER] }
  }

  const userCode = typeof user === 'string' ? user : user?.code
  const role = typeof user === 'object' ? user?.role : ''
  const title = role === 'admin' || role === 'leader'
    ? 'Hạng mục vote của Team:'
    : 'Hạng mục vote chỉ định của Team:'
  const root = h('div', { class: 'storm-category-bar' })
  hostEl.append(root)

  let alive = true
  let selected = [...STORM_CATEGORY_ORDER]
  let savedCategories = [...selected]
  let canEdit = false
  let saving = false

  function render() {
    if (!alive) return

    const allSelected = STORM_CATEGORY_ORDER.every((key) => selected.includes(key))
    const pills = STORM_CATEGORY_ORDER.map((key) => {
      const active = selected.includes(key)
      const stateClass = active ? 'btn-primary is-active' : 'btn-ghost'
      const className = `btn btn-xs storm-category-pill ${stateClass}`

      if (!canEdit) {
        return h('span', { class: className }, STORM_CATEGORY_LABELS[key])
      }

      return h('button', {
        type: 'button',
        class: className,
        disabled: saving,
        'aria-pressed': String(active),
        onclick: () => {
          if (active && selected.length === 1) {
            toast('Cần chọn ít nhất 1 hạng mục', 'warn')
            return
          }
          selected = active
            ? selected.filter((item) => item !== key)
            : normalizeCategories([...selected, key])
          render()
        },
      }, STORM_CATEGORY_LABELS[key])
    })

    let saveButton = null
    if (canEdit) {
      pills.push(
        h('button', {
          type: 'button',
          class: `btn btn-xs storm-category-pill ${allSelected ? 'btn-primary is-active' : 'btn-ghost'}`,
          disabled: saving,
          'aria-pressed': String(allSelected),
          onclick: () => {
            selected = [...STORM_CATEGORY_ORDER]
            render()
          },
        }, 'Tất cả'),
      )

      const hasChanges = STORM_CATEGORY_ORDER.some((key) =>
        selected.includes(key) !== savedCategories.includes(key))
      saveButton = h('button', {
        type: 'button',
        class: 'btn btn-primary btn-xs',
        disabled: saving || !hasChanges,
        onclick: save,
      }, saving ? 'Đang lưu...' : 'Lưu')
    }

    root.replaceChildren(
      h('div', { class: 'storm-category-bar__inner' },
        h('div', { class: 'storm-category-bar__header' },
          h('span', { class: 'storm-category-bar__title' }, title),
          saveButton,
        ),
        h('div', { class: 'storm-category-bar__options' }, ...pills),
      ),
    )
  }

  async function save() {
    if (saving || !canEdit) return
    saving = true
    render()
    try {
      const result = await saveStormCategorySelection(userCode, selected)
      if (Array.isArray(result?.categories)) {
        selected = normalizeCategories(result.categories)
      }
      savedCategories = [...selected]
      toast('Đã lưu hạng mục vote', 'ok')
    } catch (error) {
      toast(`Lỗi lưu hạng mục: ${error.message || error}`, 'err')
    } finally {
      saving = false
      render()
    }
  }

  async function load() {
    try {
      const result = await fetchStormCategorySelection(userCode)
      if (!alive) return
      canEdit = Boolean(result?.can_edit)
      selected = normalizeCategories(result?.categories)
      savedCategories = [...selected]
      render()
    } catch (error) {
      if (alive) console.error('Lỗi tải hạng mục bão vote:', error)
    }
  }

  render()
  const unsubscribe = onBoardChanged(load, ['storm_category_settings'])
  load()

  return {
    getSelected: () => [...selected],
    reload: load,
    destroy: () => {
      alive = false
      unsubscribe()
      root.remove()
    },
  }
}
