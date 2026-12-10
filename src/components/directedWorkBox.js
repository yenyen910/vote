import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { completeDirectedAssignment, reportDirectedAccountError } from '../services/member.js'
import { broadcastBoardChanged, onBoardChanged } from '../services/realtime.js'
import { getStormStatus } from '../services/storm.js'
import { accountCard } from './accountCard.js'
import { promptStormCategories } from './stormCategoryModal.js'
import { toast } from './toast.js'
import { EVENTS } from '../config/constants.js'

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

function isLocked(item) {
  return Boolean(item?.is_locked || String(item?.status || '').toLowerCase() === 'locked')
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
      lockedItems: [],
    }
  }

  const activeItems = arr.filter((item) => !isLocked(item))
  const availableItems = []
  const cooldownItems = []
  const lockedItems = arr.filter(isLocked)

  for (const item of activeItems) {
    const cd = Number(item.cooldown_remaining_sec) || 0
    if (cd <= 0) {
      availableItems.push(item)
    } else {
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
    lockedItems,
  }
}

export function mountDirectedWorkBox(hostEl, opts = {}) {
  let alive = true
  let collapsed = false
  let userToggledFrame = false
  let rtTimer = null
  let tickTimer = null
  let items = []
  const prevCooldownSet = new Set()
  const busy = new Set()
  const default2faCollapsed = opts.collapse2fa ?? opts.totpCollapsed ?? true

  const metaEl = h('span', { class: 'box-meta' })
  function toggleFrame() {
    userToggledFrame = true
    collapsed = !collapsed
    render()
  }

  const toggleBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      onclick: (event) => {
        event.stopPropagation()
        toggleFrame()
      },
    },
    'Thu gọn'
  )
  const cardsEl = h('div', { class: 'cards' })
  const cooldownListEl = h('div', { class: 'cooldown-list' })
  const bodyEl = h('div', { class: 'box-body' }, cardsEl, cooldownListEl)

  const boxEl = h(
    'section',
    { class: 'work-box work-box-directed', style: 'display:none;' },
    h(
      'div',
      { class: 'box-head', onclick: toggleFrame },
      h('div', { class: 'box-head-left' }, h('h3', { class: 'box-title' }, 'Khung chỉ định'), metaEl),
      h('div', { class: 'col-actions' }, toggleBtn)
    ),
    bodyEl
  )

  if (hostEl) hostEl.append(boxEl)

  async function handleDone(acc, totpSecret = null) {
    if (isLocked(acc)) return
    const key = String(acc.assignment_id || acc.id)
    busy.add(key)
    userToggledFrame = false
    render()
    try {
      const stormStatus = await getStormStatus()
      const awardIds = await promptStormCategories(stormStatus)
      if (!awardIds) return

      await completeDirectedAssignment({
        assignmentId: acc.assignment_id ?? null,
        accountId: acc.id,
        totpSecret: totpSecret || null,
        awardIds,
      })
      document.dispatchEvent(new CustomEvent(EVENTS.DONE))
      toast(`Đã hoàn tất acc chỉ định ${acc.identifier || ''}`, 'ok')
      await broadcastBoardChanged('accounts')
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
    const key = String(info.assignment_id || info.id || info.account_id)
    const accountId = info.account_id || info.id
    if (!accountId) {
      toast('Không tìm thấy mã tài khoản để báo lỗi.', 'err')
      return false
    }
    busy.add(key)
    render()
    try {
      await reportDirectedAccountError({
        accountId,
        assignmentId: info.assignment_id ?? null,
        errorCode: info.error_code,
        reason: info.error_reason,
      })
      await broadcastBoardChanged('accounts')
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
    let hasNewlyFinished = false
    const currentCooldownSet = new Set()
    for (const acc of items) {
      const token = `${acc.assignment_id || acc.id}`
      const isCooling = !isLocked(acc) && (Number(acc.cooldown_remaining_sec) || 0) > 0
      if (isCooling) {
        currentCooldownSet.add(token)
        if (!prevCooldownSet.has(token)) prevCooldownSet.add(token)
      } else if (prevCooldownSet.has(token)) {
        hasNewlyFinished = true
        prevCooldownSet.delete(token)
      }
    }
    for (const token of prevCooldownSet) {
      if (!currentCooldownSet.has(token)) prevCooldownSet.delete(token)
    }
    if (hasNewlyFinished) toast('Ở Khung chỉ định đã có acc cooldown xong.', 'ok')
    if (!userToggledFrame && !hasNewlyFinished) {
      collapsed =
        items.length > 0 &&
        items.every((acc) => !isLocked(acc) && (Number(acc.cooldown_remaining_sec) || 0) > 0)
    }

    if (!state.visible) {
      boxEl.style.display = 'none'
      cardsEl.replaceChildren()
      cooldownListEl.replaceChildren()
      opts.onStateChange?.(state, items)
      return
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

    const readyItems = items.filter((acc) => isLocked(acc) || (Number(acc.cooldown_remaining_sec) || 0) <= 0)
    const cooldownItems = items.filter((acc) => !isLocked(acc) && (Number(acc.cooldown_remaining_sec) || 0) > 0)
    const nodes = readyItems.map((acc) => {
      const key = String(acc.assignment_id || acc.id)

      const cardEl = accountCard(acc, {
        busy: busy.has(key),
        collapse2fa: default2faCollapsed,
        totpCollapsed: default2faCollapsed,
        showDirectedStatus: true,
        allowReportAllTypes: true,
        reportErrorLabel: 'Báo lỗi',
        onDone: (_id, totpSecret) => handleDone(acc, totpSecret),
        onReportError: (item) => handleReportError(item),
      })

      if (default2faCollapsed) {
        collapse2faInCard(cardEl)
      }

      return cardEl
    })

    cardsEl.replaceChildren(...nodes)
    cooldownListEl.replaceChildren(...cooldownItems.map((acc) => {
      const key = String(acc.assignment_id || acc.id)
      return h('div', { class: 'cooldown-row', 'data-cooldown-key': key },
        h('span', { class: 'cooldown-name' }, acc.identifier || '—'),
        h('span', { class: 'cooldown-timer' }, formatSec(acc.cooldown_remaining_sec)),
      )
    }))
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
    let finishedCooldown = false
    for (const acc of items) {
      if (isLocked(acc)) continue
      if ((Number(acc.cooldown_remaining_sec) || 0) > 0) {
        acc.cooldown_remaining_sec = Number(acc.cooldown_remaining_sec) - 1
        if (acc.cooldown_remaining_sec <= 0) finishedCooldown = true
        const key = String(acc.assignment_id || acc.id)
        const row = [...cooldownListEl.querySelectorAll('[data-cooldown-key]')]
          .find((el) => el.dataset.cooldownKey === key)
        const timer = row?.querySelector('.cooldown-timer')
        if (timer) timer.textContent = formatSec(acc.cooldown_remaining_sec)
      }
    }
    if (finishedCooldown) refresh(true)
    else {
      const state = evaluateDirectedState(items)
      metaEl.textContent = state.hasAvailable
        ? `(${state.availableItems.length}/${items.length} khả dụng)`
        : `(Cooldown ${formatSec(Math.max(...items.map((item) => Number(item.cooldown_remaining_sec) || 0)))})`
    }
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