import { h } from '../utils/dom.js'
import { addPersonalAccount, completePersonalAccount, deletePersonalAccount } from '../services/member.js'
import { accountCard } from './accountCard.js'
import { toast } from './toast.js'

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0')
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const ss = String(totalSec % 60).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function createPersonalSection({ onStateChange }) {
  let showForm = false
  let expanded = false
  let lastHasReady = null
  let submitting = false
  const busy = new Set()

  const arrowEl = h('span', { class: 'box-arrow' }, '▶')
  const titleEl = h('h3', { class: 'box-title' }, 'Khung cá nhân')
  const statusEl = h('span', { class: 'box-meta' })

  const toggleBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    onclick: (e) => {
      e.stopPropagation()
      showForm = !showForm
      if (showForm) expanded = true
      renderForm()
      onStateChange(null) // cập nhật lại bodyWrap.hidden để bung khung ngay
    },
  }, '+ Thêm cá nhân')

  const headerEl = h('div', {
    class: 'box-head',
    onclick: () => {
      expanded = !expanded
      onStateChange(null)
    },
  },
    h('div', { class: 'box-head-left' }, arrowEl, titleEl, statusEl),
    toggleBtn,
  )

  const formWrap = h('div', { class: 'personal-form-wrap' })
  const listWrap = h('div', { class: 'cards personal-cards' })
  const bodyWrap = h('div', { class: 'box-body' }, formWrap, listWrap)
  const root = h('section', { class: 'work-box work-box-personal' }, headerEl, bodyWrap)

  function renderForm() {
    toggleBtn.textContent = showForm ? 'Đóng' : '+ Thêm cá nhân'
    if (!showForm) {
      formWrap.replaceChildren()
      return
    }

    const typeSelect = h('select', { class: 'input' },
      h('option', { value: '' }, 'Loại (tùy chọn)'),
      h('option', { value: 'gmail' }, 'Gmail'),
      h('option', { value: 'fb' }, 'Facebook'),
    )
    const idInput = h('input', {
      class: 'input',
      required: true,
      placeholder: 'Tên gợi nhớ / Email / UID (bắt buộc)...',
    })
    const passInput = h('input', {
      class: 'input',
      placeholder: 'Mật khẩu / Ghi chú (tùy chọn)...',
    })

    const submitBtn = h('button', {
      type: 'submit',
      class: 'btn btn-primary btn-sm',
      disabled: submitting,
    }, submitting ? 'Đang lưu…' : 'Lưu')

    const form = h('form', {
      class: 'personal-form',
      onsubmit: async (e) => {
        e.preventDefault()
        if (submitting) return
        submitting = true
        submitBtn.disabled = true
        try {
          const nextState = await addPersonalAccount({
            type: typeSelect.value,
            identifier: idInput.value,
            secretRef: passInput.value,
          })
          showForm = false
          renderForm()
          toast('Đã thêm nội dung cá nhân', 'ok')
          onStateChange(nextState)
        } catch (err) {
          toast(err.message, 'err')
        } finally {
          submitting = false
          submitBtn.disabled = false
        }
      },
    },
      typeSelect,
      idInput,
      passInput,
      h('div', { class: 'personal-form-actions' }, submitBtn),
    )

    formWrap.replaceChildren(form)
  }

  async function handleDone(id) {
    busy.add(id)
    onStateChange(null)
    try {
      const nextState = await completePersonalAccount(id)
      onStateChange(nextState)
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      busy.delete(id)
      onStateChange(null)
    }
  }

  async function handleDelete(id) {
    busy.add(id)
    onStateChange(null)
    try {
      const nextState = await deletePersonalAccount(id)
      toast('Đã xóa mục cá nhân', 'ok')
      onStateChange(nextState)
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      busy.delete(id)
      onStateChange(null)
    }
  }

  function render(state) {
    const now = Date.now()
    const allItems = (state?.personal_accounts || []).map((it) => {
      const remainMs = new Date(it.available_at).getTime() - now
      return { ...it, remainMs, isReadyNow: remainMs <= 0 }
    })

    const readyItems = allItems.filter((it) => it.isReadyNow)
    const coolingItems = allItems.filter((it) => !it.isReadyNow)
    const hasReady = readyItems.length > 0

    if (lastHasReady !== hasReady) {
      expanded = hasReady
      lastHasReady = hasReady
    }

    const isOpen = expanded || showForm
    arrowEl.textContent = isOpen ? '▼' : '▶'
    bodyWrap.hidden = !isOpen

    if (allItems.length === 0) {
      statusEl.textContent = '(Chưa có)'
    } else if (hasReady) {
      statusEl.textContent = `(${readyItems.length}/${allItems.length} sẵn sàng)`
    } else {
      const minRemain = Math.min(...coolingItems.map((it) => it.remainMs))
      statusEl.textContent = `(Đang chờ ${coolingItems.length} — ${formatCountdown(minRemain)})`
    }

    if (!isOpen) {
      listWrap.replaceChildren()
      return hasReady
    }

    if (allItems.length === 0) {
      if (showForm) {
        listWrap.replaceChildren()
      } else {
        listWrap.replaceChildren(
          h('p', { class: 'muted small-note' }, 'Chưa có tài khoản cá nhân. Bấm "+ Thêm cá nhân" để thêm.'),
        )
      }
      return hasReady
    }

    const sorted = [...readyItems, ...coolingItems]
    const cards = sorted.map((it) =>
      accountCard(
        {
          id: it.id,
          type: it.mode === 'alias' ? 'alias' : it.type,
          identifier: it.mode === 'alias' ? it.label : it.identifier,
          secret_ref: it.mode === 'alias' ? '' : it.secret_ref,
        },
        {
          busy: busy.has(it.id),
          onDone: handleDone,
          onDelete: handleDelete,
          cooldownText: it.isReadyNow ? null : formatCountdown(it.remainMs),
        },
      ),
    )

    listWrap.replaceChildren(...cards)
    return hasReady
  }

  return { root, render }
}
