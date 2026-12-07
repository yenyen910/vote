import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'

const COOLDOWN_COLLAPSE_THRESHOLD_SEC = 5 * 60 // 5 phút = 300 giây

function formatSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const rem = s % 60
  return [hrs, mins, rem].map((n) => String(n).padStart(2, '0')).join(':')
}

export function evaluateDirectedState(list = []) {
  const arr = Array.isArray(list) ? list : []
  if (!arr.length) {
    return {
      visible: false,
      hasAvailable: false,
      shouldCollapseBelowTotal: false,
      availableItems: [],
      cooldownItems: [],
    }
  }

  const availableItems = []
  const cooldownItems = []

  for (const item of arr) {
    const cd = Number(item.cooldown_remaining_sec) || 0
    if (item.directed_state === 'available' && cd <= 0) {
      availableItems.push(item)
    } else if (item.directed_state === 'cooldown' || cd > 0) {
      cooldownItems.push(item)
    }
  }

  const hasAvailable = availableItems.length > 0
  const shouldCollapseBelowTotal =
    !hasAvailable &&
    cooldownItems.length > 0 &&
    cooldownItems.every((x) => (Number(x.cooldown_remaining_sec) || 0) > COOLDOWN_COLLAPSE_THRESHOLD_SEC)

  return {
    visible: true,
    hasAvailable,
    shouldCollapseBelowTotal,
    availableItems,
    cooldownItems,
  }
}

/**
 * Mount Khung Chỉ Định vào `hostEl` và thông báo cho vùng cha mỗi khi trạng thái đổi
 * để cha tự sắp xếp vị trí (lên trên khi có acc available, hoặc xuống dưới khung Tổng khi cooldown > 5m).
 * @param {HTMLElement} hostEl
 * @param {object} opts - { onStateChange?: (state, items) => void, onDoneAccount?: (acc) => Promise<void> | void }
 */
export function mountDirectedWorkBox(hostEl, opts = {}) {
  let alive = true
  let collapsed = false
  let lastAutoCollapsed = null
  let rtTimer = null
  let tickTimer = null
  let items = []

  const boxEl = h('div', { class: 'card directed-work-box', style: 'display:none;margin-bottom:12px;' })
  hostEl.append(boxEl)

  async function handleDone(acc) {
    try {
      // Nếu dự án có RPC riêng cho done hoặc dùng chung RPC hoàn tất assignment của member:
      // Điều chỉnh tên RPC dưới đây cho khớp với RPC done hiện tại của bạn nếu cần.
      await rpcAuthed('member_complete_assignment', {
        p_assignment_id: acc.assignment_id ?? null,
        p_account_id: acc.id,
      })
      toast(`Đã hoàn tất acc chỉ định ${acc.identifier || ''}`, 'ok')
      await refresh(true)
      if (typeof opts.onDoneAccount === 'function') {
        await opts.onDoneAccount(acc)
      }
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  function render() {
    const state = evaluateDirectedState(items)
    if (!state.visible) {
      boxEl.style.display = 'none'
      boxEl.replaceChildren()
      opts.onStateChange?.(state, items)
      return
    }

    // Tự thu gọn khi toàn bộ acc cooldown > 5 phút; tự mở khi có acc available
    if (state.hasAvailable) {
      collapsed = false
      lastAutoCollapsed = false
    } else if (state.shouldCollapseBelowTotal && lastAutoCollapsed !== true) {
      collapsed = true
      lastAutoCollapsed = true
    }

    boxEl.style.display = ''

    const maxCdSec = state.cooldownItems.reduce(
      (max, x) => Math.max(max, Number(x.cooldown_remaining_sec) || 0),
      0
    )

    const toggleBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-sm',
        onclick: () => {
          collapsed = !collapsed
          render()
        },
      },
      collapsed ? 'Mở rộng' : 'Thu gọn'
    )

    const header = h(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;' },
        h('strong', {}, 'Acc Chỉ Định'),
        h(
          'span',
          { style: 'font-size:12px;color:#1d4ed8;font-weight:600;' },
          state.hasAvailable
            ? `${state.availableItems.length} khả dụng`
            : maxCdSec > 0
            ? `Cooldown còn ${formatSec(maxCdSec)}`
            : 'Đã xử lý'
        )
      ),
      toggleBtn
    )

    if (collapsed) {
      boxEl.replaceChildren(header)
      opts.onStateChange?.(state, items)
      return
    }

    const listEl = h('div', { style: 'display:flex;flex-direction:column;gap:8px;margin-top:10px;' })

    for (const acc of items) {
      const cdSec = Number(acc.cooldown_remaining_sec) || 0
      const isAvail = acc.directed_state === 'available' && cdSec <= 0

      const copyBtn = acc.totp_secret
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              onclick: () => {
                navigator.clipboard?.writeText(acc.totp_secret)
                toast('Đã copy 2FA', 'ok')
              },
            },
            `2FA: ${acc.totp_secret}`
          )
        : null

      const actionEl = isAvail
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm',
              onclick: () => handleDone(acc),
            },
            'Done'
          )
        : h(
            'span',
            { style: 'font-size:12px;color:#b45309;font-weight:600;' },
            cdSec > 0 ? `Cooldown ${formatSec(cdSec)}` : acc.directed_state || 'Chờ'
          )

      listEl.append(
        h(
          'div',
          {
            style:
              'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid #e2e8f0;border-radius:8px;',
          },
          h(
            'div',
            {},
            h('strong', {}, acc.identifier || '—'),
            h(
              'span',
              { class: 'muted', style: 'margin-left:8px;font-size:12px;' },
              (acc.type || '').toUpperCase()
            )
          ),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' }, copyBtn, actionEl)
        )
      )
    }

    boxEl.replaceChildren(header, listEl)
    opts.onStateChange?.(state, items)
  }

  async function refresh(notifyParent = false) {
    if (!alive) return
    try {
      const res = await rpcAuthed('member_list_directed_accounts')
      if (!alive) return
      items = Array.isArray(res) ? res : []
      render()
      if (notifyParent) {
        opts.onStateChange?.(evaluateDirectedState(items), items)
      }
    } catch {
      // Không chặn khu làm việc chính nếu member chưa có quyền hoặc lỗi tạm thời
    }
  }

  // Đếm lùi cooldown mỗi giây để tự kích hoạt chuyển vị trí khi qua mốc 5 phút
  tickTimer = setInterval(() => {
    if (!alive || document.hidden || !items.length) return
    let changed = false
    for (const acc of items) {
      if ((Number(acc.cooldown_remaining_sec) || 0) > 0) {
        acc.cooldown_remaining_sec = Number(acc.cooldown_remaining_sec) - 1
        changed = true
      }
    }
    if (changed) render()
  }, 1000)

  const unsub = onBoardChanged(
    () => {
      clearTimeout(rtTimer)
      rtTimer = setTimeout(() => {
        if (alive && !document.hidden) refresh(true)
      }, 1500)
    },
    ['accounts', 'assignments']
  )

  refresh(true)

  return {
    refresh,
    element: boxEl,
    destroy: () => {
      alive = false
      clearInterval(tickTimer)
      clearTimeout(rtTimer)
      unsub()
      boxEl.remove()
    },
  }
}