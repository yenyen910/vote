import { h } from '../utils/dom.js'
import { addPersonalAccount, completePersonalAccount, deletePersonalAccount } from '../services/member.js'
import { accountCard } from './accountCard.js'
import { openDialog } from './dialog.js'
import { toast } from './toast.js'
import { EVENTS } from '../config/constants.js'

const ACTIVE_LIMIT = 2
const PAGE_SIZE = 5

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0')
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0')
  const ss = String(totalSec % 60).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function getDisplayName(it) {
  return it?.mode === 'alias' ? (it.label || '') : (it.identifier || '')
}

function getDisplayPass(it) {
  if (it?.mode === 'alias') return ''
  return it?.secret_ref || it?.password || ''
}

function parseCsvPersonalRows(rawText) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (
      i === 0 &&
      /^(type|loai)[,|\t;]/i.test(line) &&
      /(identifier|name|ten|email|uid|account)/i.test(line)
    ) {
      continue
    }

    const parts = line.split(/[,|\t;]/).map((s) => s.trim())
    let type = ''
    let identifier = ''
    let secretRef = ''

    if (parts.length >= 3) {
      const maybeType = parts[0].toLowerCase()
      if (maybeType === 'gmail' || maybeType === 'fb' || maybeType === 'alias') {
        type = maybeType === 'alias' ? '' : maybeType
        identifier = parts[1]
        secretRef = parts[2] || ''
      } else {
        identifier = parts[0]
        secretRef = parts[1] || ''
      }
    } else if (parts.length === 2) {
      const maybeType = parts[0].toLowerCase()
      if (maybeType === 'gmail' || maybeType === 'fb') {
        type = maybeType
        identifier = parts[1]
      } else {
        identifier = parts[0]
        secretRef = parts[1] || ''
      }
    } else {
      identifier = parts[0]
    }

    if (!identifier) continue
    rows.push({ type, identifier, secretRef })
  }
  return rows
}

function copyText(text, label = 'Đã sao chép') {
  if (!text) return
  navigator.clipboard?.writeText(text)
  toast(label, 'ok')
}

export function createPersonalSection({ onStateChange, onDone, getAwardIds }) {
  let showForm = false
  let frameCollapsed = true
  let userToggledFrame = false
  let listCollapsed = false
  let page = 1
  let submitting = false
  let currentState = null
  let previousReadyIds = new Set()
  const previousCooldownIds = new Set()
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
      if (showForm) frameCollapsed = false
      renderForm()
      onStateChange(null)
    },
  }, '+ Thêm cá nhân')

  function openImportCsvDialog() {
    frameCollapsed = false
    const textarea = h('textarea', {
      class: 'input',
      rows: '7',
      placeholder: 'Mỗi dòng 1 acc: ten_acc, mat_khau\nhoặc: gmail, name@gmail.com, pass123',
      style: 'width:100%;font-family:monospace;font-size:12.5px;',
    })

    const fileInput = h('input', {
      type: 'file',
      accept: '.csv,.txt,text/csv,text/plain',
      onchange: async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        textarea.value = await file.text()
      },
    })

    const runImportBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: async () => {
        const rows = parseCsvPersonalRows(textarea.value)
        if (!rows.length) {
          return toast('Không có dòng hợp lệ để import CSV.', 'err')
        }
        runImportBtn.disabled = true
        let latestState = null
        let added = 0
        try {
          for (const row of rows) {
            latestState = await addPersonalAccount(row)
            added += 1
          }
          dlg.close()
          toast(`Đã import ${added} tài khoản cá nhân.`, 'ok')
          if (latestState) onStateChange(latestState)
          else onStateChange(null)
        } catch (err) {
          toast(err.message, 'err')
          runImportBtn.disabled = false
        }
      },
    }, 'Nhập CSV')

    const dlg = openDialog(
      'Import CSV tài khoản cá nhân',
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;' },
        fileInput,
        textarea,
        h('span', { class: 'muted', style: 'font-size:12px;' }, 'Hỗ trợ phân tách bằng dấu phẩy (,), chấm phẩy (;), tab hoặc (|).')),
      [runImportBtn],
    )
  }

  const importCsvBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    onclick: (e) => {
      e.stopPropagation()
      openImportCsvDialog()
    },
  }, 'Import CSV')

  const headerEl = h('div', {
    class: 'box-head',
    onclick: () => {
      userToggledFrame = true
      frameCollapsed = !frameCollapsed
      onStateChange(null)
    },
  },
    h('div', { class: 'box-head-left' }, arrowEl, titleEl, statusEl),
    h('div', { class: 'col-actions', style: 'display:flex;align-items:center;gap:6px;' }, toggleBtn, importCsvBtn),
  )

  const formWrap = h('div', { class: 'personal-form-wrap' })
  const activeWrap = h('div', {
    class: 'cards personal-cards personal-active-vertical',
    style: 'display:flex;flex-direction:column;gap:8px;',
  })
  const cooldownWrap = h('div', { class: 'cooldown-list' })
  const restWrap = h('div', { class: 'personal-rest-wrap', style: 'margin-top:12px;' })
  const bodyWrap = h('div', { class: 'box-body' }, formWrap, activeWrap, cooldownWrap, restWrap)
  const root = h('section', { class: 'work-box work-box-personal' }, headerEl, bodyWrap)

  function renderForm() {
    toggleBtn.textContent = showForm ? 'Đóng' : '+ Thêm acc'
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
      placeholder: 'Tên tài khoản (bắt buộc)',
    })
    const passInput = h('input', {
      class: 'input',
      placeholder: 'Password',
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
          toast('Đã thêm acc cá nhân', 'ok')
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

  function openEditDialog(it) {
    const currentName = getDisplayName(it)
    const currentPass = getDisplayPass(it)
    const nameInput = h('input', {
      class: 'input',
      value: currentName,
      required: true,
      placeholder: 'Tên tài khoản...',
    })
    const passInput = h('input', {
      class: 'input',
      value: currentPass,
      placeholder: 'Mật khẩu...',
    })

    const saveBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-sm',
      onclick: async () => {
        const nextName = nameInput.value.trim()
        if (!nextName) return toast('Tên tài khoản không được để trống.', 'err')
        saveBtn.disabled = true
        busy.add(it.id)
        onStateChange(null)
        try {
          // Xóa bản ghi cũ và thêm lại với tên/pass mới nếu chưa có RPC sửa riêng
          await deletePersonalAccount(it.id)
          const nextState = await addPersonalAccount({
            type: it.mode === 'alias' ? '' : (it.type || ''),
            identifier: nextName,
            secretRef: passInput.value.trim(),
          })
          dlg.close()
          toast('Đã cập nhật', 'ok')
          onStateChange(nextState)
        } catch (err) {
          toast(err.message, 'err')
          saveBtn.disabled = false
        } finally {
          busy.delete(it.id)
          onStateChange(null)
        }
      },
    }, 'Lưu')

    const dlg = openDialog(
      'Sửa tài khoản cá nhân',
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;' },
        h('div', {}, h('div', { style: 'font-size:12.5px;font-weight:600;margin-bottom:4px;' }, 'Tên tài khoản'), nameInput),
        h('div', {}, h('div', { style: 'font-size:12.5px;font-weight:600;margin-bottom:4px;' }, 'Mật khẩu'), passInput)),
      [saveBtn],
    )
  }

  async function handleDone(id) {
    busy.add(id)
    userToggledFrame = false
    onStateChange(null)
    try {
      const awardIds = await getAwardIds?.()
      const nextState = await completePersonalAccount(id, awardIds)
      document.dispatchEvent(new CustomEvent(EVENTS.DONE))
      await onDone?.()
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
      toast('Đã xóa', 'ok')
      onStateChange(nextState)
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      busy.delete(id)
      onStateChange(null)
    }
  }

  function buildActiveItem(it) {
    const name = getDisplayName(it)
    const pass = getDisplayPass(it)
    const isBusy = busy.has(it.id)

    const card = accountCard(
      {
        ...it,
        type: it.mode === 'alias' ? '' : (it.type || ''),
        identifier: name,
        secret_ref: pass,
        totp_secret: '',
      },
      {
        busy: isBusy,
        onDone: () => handleDone(it.id),
        onDelete: () => handleDelete(it.id),
      },
    )

    // Xóa phần 2FA và nút báo lỗi để card giống Khung chung nhưng không có 2FA
    card
      .querySelectorAll('.totp-box, .acc-2fa, [data-2fa], [data-totp], [data-error-btn], [data-delete-btn]')
      .forEach((n) => n.remove())

    card.querySelectorAll('details, button').forEach((n) => {
      if (/\b2FA\b/i.test(n.textContent || '')) {
        n.remove()
      }
    })

    return card
  }

  function renderRestSection(restItems) {
    if (!restItems.length) {
      restWrap.replaceChildren()
      return
    }

    const totalPages = Math.max(1, Math.ceil(restItems.length / PAGE_SIZE))
    if (page > totalPages) page = totalPages

    const arrowIcon = listCollapsed ? '▸' : '▾'
    const collapseHeader = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      style: 'display:flex;align-items:center;gap:6px;font-weight:700;padding:4px 8px;',
      onclick: () => {
        listCollapsed = !listCollapsed
        onStateChange(null)
      },
    },
      h('span', { style: 'font-size:12px;' }, arrowIcon),
      h('span', {}, `Danh sách còn lại (${restItems.length})`),
    )

    if (listCollapsed) {
      restWrap.replaceChildren(collapseHeader)
      return
    }

    const startIdx = (page - 1) * PAGE_SIZE
    const pageSlice = restItems.slice(startIdx, startIdx + PAGE_SIZE)

    const rowsEl = pageSlice.map((it) => {
      const name = getDisplayName(it)
      const isBusy = busy.has(it.id)
      const statusText = it.isReadyNow ? 'Sẵn sàng' : `Cooldown ${formatCountdown(it.remainMs)}`

      return h('div', {
        style:
          'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border:1px solid #e2e8f0;border-radius:6px;font-size:12.5px;',
      },
        h('div', { style: 'display:flex;align-items:center;gap:6px;min-width:0;flex:1;flex-wrap:wrap;' },
          h('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' }, name || '—'),
          name
            ? h('button', {
                type: 'button',
                class: 'btn btn-ghost btn-xs',
                style: 'padding:1px 6px;font-size:11px;',
                onclick: () => copyText(name, 'Đã sao chép tên'),
              }, 'Copy')
            : null,
          h('span', {
            style: `font-size:12px;font-weight:600;color:${it.isReadyNow ? '#15803d' : '#b45309'};`,
          }, statusText),
        ),
        h('div', { style: 'display:flex;align-items:center;gap:4px;flex-shrink:0;' },
          h('button', {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            disabled: isBusy,
            onclick: () => openEditDialog(it),
          }, 'Sửa'),
          h('button', {
            type: 'button',
            class: 'btn btn-ghost btn-xs',
            disabled: isBusy,
            onclick: () => handleDelete(it.id),
          }, 'Xóa'),
        ),
      )
    })

    const pagerEl = totalPages > 1
      ? h('div', {
          style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;font-size:12px;',
        },
          h('span', { class: 'muted' }, `Trang ${page} / ${totalPages}`),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' },
            h('button', {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              disabled: page <= 1,
              onclick: () => {
                page -= 1
                onStateChange(null)
              },
            }, '« Trước'),
            h('button', {
              type: 'button',
              class: 'btn btn-ghost btn-xs',
              disabled: page >= totalPages,
              onclick: () => {
                page += 1
                onStateChange(null)
              },
            }, 'Sau »'),
          ),
        )
      : null

    restWrap.replaceChildren(
      collapseHeader,
      h('div', { style: 'display:flex;flex-direction:column;gap:6px;margin-top:8px;' }, ...rowsEl),
      ...(pagerEl ? [pagerEl] : []),
    )
  }

  function render(state) {
    currentState = state
    const now = Date.now()
    const allItems = (state?.personal_accounts || []).map((it) => {
      const remainMs = new Date(it.available_at).getTime() - now
      return { ...it, remainMs, isReadyNow: remainMs <= 0 }
    })

    const readyItems = allItems.filter((it) => it.isReadyNow)
    const coolingItems = allItems.filter((it) => !it.isReadyNow)
    const hasReady = readyItems.length > 0

    const allCooldown = allItems.length > 0 && coolingItems.length === allItems.length
    let hasNewlyFinished = false
    for (const item of allItems) {
      if (item.isReadyNow && previousCooldownIds.has(String(item.id))) hasNewlyFinished = true
      if (item.isReadyNow) previousCooldownIds.delete(String(item.id))
      else previousCooldownIds.add(String(item.id))
    }
    if (!userToggledFrame && !hasNewlyFinished && allCooldown) frameCollapsed = true
    if (hasNewlyFinished) toast('Ở Khung cá nhân đã có acc cooldown xong.', 'ok')
    previousReadyIds = new Set(readyItems.map((item) => String(item.id)))

    const isOpen = !frameCollapsed || showForm
    arrowEl.textContent = isOpen ? '▼' : '▶'
    bodyWrap.hidden = !isOpen

    if (allItems.length === 0) {
      statusEl.textContent = '(Chưa có)'
    } else if (hasReady) {
      statusEl.textContent = `(${Math.min(ACTIVE_LIMIT, readyItems.length)}/${readyItems.length} đang giao)`
    } else {
      const minRemain = Math.min(...coolingItems.map((it) => it.remainMs))
      statusEl.textContent = `(Đang chờ ${coolingItems.length} — ${formatCountdown(minRemain)})`
    }

    if (!isOpen) {
      activeWrap.replaceChildren()
      cooldownWrap.replaceChildren()
      restWrap.replaceChildren()
      return hasReady
    }

    if (allItems.length === 0) {
      restWrap.replaceChildren()
      cooldownWrap.replaceChildren()
      if (showForm) {
        activeWrap.replaceChildren()
      } else {
        activeWrap.replaceChildren(
          h('p', { class: 'muted small-note' }, 'Chưa có tài khoản. Bấm "+ Thêm acc" hoặc "Import CSV" để thêm.'),
        )
      }
      return hasReady
    }

    // Chỉ giao tối đa 2 acc available xếp dọc; phần còn lại đưa xuống danh sách 5 hàng/trang
    const activeSlice = readyItems.slice(0, ACTIVE_LIMIT)
    const overflowReady = readyItems.slice(ACTIVE_LIMIT)

    activeWrap.replaceChildren(...activeSlice.map(buildActiveItem))
    cooldownWrap.replaceChildren(...coolingItems.map((it) => {
      const isBusy = busy.has(it.id)
      return h('div', { class: 'cooldown-row', 'data-cooldown-id': String(it.id) },
        h('span', { class: 'cooldown-name' }, getDisplayName(it) || '—'),
        h('span', { class: 'cooldown-timer' }, formatCountdown(it.remainMs)),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-xs',
          disabled: isBusy,
          onclick: () => handleDelete(it.id),
        }, 'Xóa'),
      )
    }))
    renderRestSection(overflowReady)

    return hasReady
  }

  function tick() {
    if (!currentState) return
    const now = Date.now()
    const allItems = (currentState.personal_accounts || []).map((item) => ({
      ...item,
      remainMs: new Date(item.available_at).getTime() - now,
      isReadyNow: new Date(item.available_at).getTime() <= now,
    }))
    const readyIds = new Set(allItems.filter((item) => item.isReadyNow).map((item) => String(item.id)))
    if (
      readyIds.size !== previousReadyIds.size ||
      [...readyIds].some((id) => !previousReadyIds.has(id))
    ) {
      render(currentState)
      return
    }

    for (const item of allItems) {
      if (item.isReadyNow) continue
      const row = [...cooldownWrap.querySelectorAll('[data-cooldown-id]')]
        .find((el) => el.dataset.cooldownId === String(item.id))
      const timer = row?.querySelector('.cooldown-timer')
      if (timer) timer.textContent = formatCountdown(item.remainMs)
    }
    const coolingItems = allItems.filter((item) => !item.isReadyNow)
    if (coolingItems.length) {
      const minRemain = Math.min(...coolingItems.map((item) => item.remainMs))
      statusEl.textContent = `(Đang chờ ${coolingItems.length} — ${formatCountdown(minRemain)})`
    }
  }

  return { root, render, tick }
}
