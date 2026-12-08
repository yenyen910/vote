import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { accountCard } from './accountCard.js'
import { toast } from './toast.js'

const COOLDOWN_COLLAPSE_THRESHOLD_SEC = 5 * 60 // 300s

function formatSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const hrs = Math.floor(s / 3600)
  const mins = Math.floor((s % 3600) / 60)
  const rem = s % 60
  return [hrs, mins, rem].map((n) => String(n).padStart(2, '0')).join(':')
}

function dedupeItems(list = []) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    const key = String(item.assignment_id || item.id || item.identifier || '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function collapse2faInCard(cardEl) {
  if (!cardEl) return
  const targets = cardEl.querySelectorAll(
    '[data-2fa], [data-totp], .totp-box, .twofa-box, .fa2-section'
  )
  for (const el of targets) {
    if (!el.dataset.defaultCollapsedApplied) {
      el.dataset.defaultCollapsedApplied = '1'
      if (el.tagName === 'DETAILS') {
        el.open = false
      } else {
        el.style.display = 'none'
      }
    }
  }
}

export function evaluateDirectedState(list = []) {
  const arr = dedupeItems(list)
  if (!arr.length) {
    return {
      visible: false,
      hasAvailable: false,
      allCooldownOver5Min: false,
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
  const allCooldownOver5Min =
    !hasAvailable &&
    cooldownItems.length > 0 &&
    cooldownItems.every((x) => (Number(x.cooldown_remaining_sec) || 0) > COOLDOWN_COLLAPSE_THRESHOLD_SEC)

  return {
    visible: true,
    hasAvailable,
    allCooldownOver5Min,
    shouldCollapseBelowTotal: allCooldownOver5Min,
    availableItems,
    cooldownItems,
  }
}

export function mountDirectedWorkBox(hostEl, opts = {}) {
  let alive = true
  let collapsed = false
  let lastAutoCollapsed = null
  let rtTimer = null
  let tickTimer = null
  let items = []
  const busy = new Set()
  const default2faCollapsed = opts.collapse2fa ?? opts.totpCollapsed ?? true

  const metaEl = h('span', { class: 'box-meta' })
  const toggleBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      onclick: () => {
        collapsed = !collapsed
        render()
      },
    },
    'Thu gọn'
  )
  const cardsEl = h('div', { class: 'cards' })
  const bodyEl = h('div', { class: 'box-body' }, cardsEl)

  const boxEl = h(
    'section',
    { class: 'work-box work-box-directed', style: 'display:none;' },
    h(
      'div',
      { class: 'box-head box-head-static' },
      h('div', { class: 'box-head-left' }, h('h3', { class: 'box-title' }, 'Acc Chỉ Định'), metaEl),
      h('div', { class: 'col-actions' }, toggleBtn)
    ),
    bodyEl
  )

  if (hostEl) hostEl.append(boxEl)

  async function handleDone(acc, totpSecret = null) {
    const key = String(acc.assignment_id || acc.id)
    busy.add(key)
    render()
    try {
      await rpcAuthed('member_complete_assignment', {
        p_assignment_id: acc.assignment_id ?? null,
        p_account_id: acc.id,
        p_totp_secret: totpSecret || null,
      })
      toast(`Đã hoàn tất acc chỉ định ${acc.identifier || ''}`, 'ok')
      const nextList = await refresh(true)
      if (typeof opts.onDoneAccount === 'function') {
        await opts.onDoneAccount(acc, nextList)
      }
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      busy.delete(key)
      if (alive) render()
    }
  }

  async function handleReportError(info) {
    const key = String(info.assignment_id || info.id)
    busy.add(key)
    render()
    try {
      await rpcAuthed('member_report_assignment_error', {
        p_assignment_id: info.assignment_id ?? null,
        p_account_id: info.id,
        p_error_code: info.error_code,
        p_error_reason: info.error_reason,
      })
      toast(`Đã báo lỗi ${info.identifier} (${info.error_reason})`, 'ok')
      await refresh(true)
    } catch (err) {
      toast(err?.message || 'Không báo lỗi được', 'err')
      return false
    } finally {
      busy.delete(key)
      if (alive) render()
    }
  }

  function render() {
    items = dedupeItems(items)
    const state = evaluateDirectedState(items)

    if (!state.visible) {
      boxEl.style.display = 'none'
      cardsEl.replaceChildren()
      opts.onStateChange?.(state, items)
      return
    }

    if (state.hasAvailable) {
      collapsed = false
      lastAutoCollapsed = false
    } else if (state.allCooldownOver5Min && lastAutoCollapsed !== true) {
      collapsed = true
      lastAutoCollapsed = true
    }

    boxEl.style.display = ''

    const maxCdSec = state.cooldownItems.reduce(
      (max, x) => Math.max(max, Number(x.cooldown_remaining_sec) || 0),
      0
    )

    metaEl.textContent = state.hasAvailable
      ? `(${state.availableItems.length}/${items.length} khả dụng)`
      : maxCdSec > 0
      ? `(Cooldown ${formatSec(maxCdSec)})`
      : `(${items.length})`

    toggleBtn.textContent = collapsed ? 'Mở rộng' : 'Thu gọn'
    bodyEl.style.display = collapsed ? 'none' : ''

    if (collapsed) {
      opts.onStateChange?.(state, items)
      return
    }

    const nodes = items.map((acc) => {
      const key = String(acc.assignment_id || acc.id)
      const cdSec = Number(acc.cooldown_remaining_sec) || 0
      const isAvail = acc.directed_state === 'available' && cdSec <= 0
      const cdText = !isAvail && cdSec > 0 ? formatSec(cdSec) : ''

      const cardEl = accountCard(acc, {
        busy: busy.has(key),
        disableDone: !isAvail,
        cooldownText: cdText,
        collapse2fa: default2faCollapsed,
        totpCollapsed: default2faCollapsed,
        onDone: (_id, totpSecret) => handleDone(acc, totpSecret),
        onReportError: (item) => handleReportError(item),
      })

      if (default2faCollapsed) {
        collapse2faInCard(cardEl)
      }

      if (!isAvail && cdSec > 0) {
        cardEl.append(
          h(
            'p',
            { class: 'notice', style: 'margin-top:8px;' },
            `Đang cooldown: ${formatSec(cdSec)}`
          )
        )
      }

      return cardEl
    })

    cardsEl.replaceChildren(...nodes)
    opts.onStateChange?.(state, items)
  }

  async function refresh(notifyParent = false) {
    if (!alive) return []
    try {
      const res = await rpcAuthed('member_list_directed_accounts')
      if (!alive) return []
      items = dedupeItems(Array.isArray(res) ? res : [])
      render()
      if (notifyParent) {
        opts.onStateChange?.(evaluateDirectedState(items), items)
      }
      return items
    } catch (err) {
      if (alive) toast(err.message, 'err')
      return items
    }
  }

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