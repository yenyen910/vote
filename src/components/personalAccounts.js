import { h } from '../utils/dom.js'
import { addPersonalAccount, completePersonalAccount, deletePersonalAccount } from '../services/member.js'
import { accountCard } from './accountCard.js'
import { toast } from './toast.js'

export function createPersonalSection({ onStateChange }) {
  let showForm = false
  let mode = 'full' // 'full' | 'alias'
  let submitting = false
  const busy = new Set()

  const toggleBtn = h('button', {
    class: 'btn btn-ghost btn-sm',
    type: 'button',
    onclick: () => {
      showForm = !showForm
      renderForm()
    },
  }, '+ Thêm cá nhân')

  const formWrap = h('div', { class: 'personal-form-wrap' })
  const listWrap = h('div', { class: 'cards personal-cards' })
  const sectionWrap = h('div', { class: 'personal-section' }, listWrap)

  function renderForm() {
    toggleBtn.textContent = showForm ? 'Đóng' : '+ Thêm cá nhân'
    if (!showForm) {
      formWrap.replaceChildren()
      return
    }

    const modeFullBtn = h('button', {
      type: 'button',
      class: `btn btn-sm ${mode === 'full' ? 'btn-primary' : 'btn-ghost'}`,
      onclick: () => { mode = 'full'; renderForm() },
    }, 'Thêm đầy đủ')

    const modeAliasBtn = h('button', {
      type: 'button',
      class: `btn btn-sm ${mode === 'alias' ? 'btn-primary' : 'btn-ghost'}`,
      onclick: () => { mode = 'alias'; renderForm() },
    }, 'Tên gợi nhớ')

    const typeSelect = h('select', { class: 'input' },
      h('option', { value: 'gmail' }, 'Gmail'),
      h('option', { value: 'fb' }, 'Facebook'),
    )
    const idInput = h('input', { class: 'input', placeholder: 'Email / UID / SĐT...' })
    const passInput = h('input', { class: 'input', placeholder: 'Mật khẩu / Ghi chú...' })
    const labelInput = h('input', { class: 'input', placeholder: 'Nhập tên gợi nhớ (VD: Acc chính 1)...' })

    const fields = mode === 'full'
      ? [typeSelect, idInput, passInput]
      : [labelInput]

    const submitBtn = h('button', {
      type: 'submit',
      class: 'btn btn-primary btn-sm',
      disabled: submitting,
    }, submitting ? 'Đang lưu…' : 'Lưu')

    const form = h('form', {
      class: 'card personal-form',
      onsubmit: async (e) => {
        e.preventDefault()
        if (submitting) return
        submitting = true
        submitBtn.disabled = true
        try {
          const nextState = await addPersonalAccount({
            mode,
            type: typeSelect.value,
            label: labelInput.value,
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
      h('div', { class: 'personal-modes' }, modeFullBtn, modeAliasBtn),
      ...fields,
      h('div', { class: 'personal-form-actions' }, submitBtn),
    )

    formWrap.replaceChildren(form)
  }

  async function handleDone(id) {
    busy.add(id)
    onStateChange(null) // vẽ lại trạng thái busy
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
    if (!state) return
    const readyItems = (state.personal_accounts || []).filter((it) => it.is_ready)

    // Ẩn hoàn toàn khu vực danh sách cá nhân nếu:
    // 1. Member không đăng nội dung cá nhân nào (đặc biệt khi đang Bắt đầu ở kho tổng)
    // 2. Hoặc tất cả nội dung cá nhân đều đang đếm ngược (readyItems.length === 0)
    if (!state.has_personal || readyItems.length === 0) {
      sectionWrap.hidden = true
      listWrap.replaceChildren()
      return
    }

    sectionWrap.hidden = false
    const cards = readyItems.map((it) =>
      accountCard(
        {
          id: it.id,
          type: it.mode === 'alias' ? 'alias' : it.type,
          identifier: it.mode === 'alias' ? it.label : it.identifier,
          secret_ref: it.mode === 'alias' ? '' : it.secret_ref,
          is_personal: true,
        },
        {
          busy: busy.has(it.id),
          onDone: handleDone,
          onDelete: handleDelete,
        },
      ),
    )

    listWrap.replaceChildren(
      h('div', { class: 'sub-head' }, h('span', { class: 'badge' }, `Cá nhân (${readyItems.length})`)),
      ...cards,
    )
  }

  return { toggleBtn, formWrap, sectionWrap, render }
}
