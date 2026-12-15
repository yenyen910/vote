import { h } from '../utils/dom.js'
import { poll } from '../utils/poll.js'
import { countdownClock } from '../utils/time.js'
import { rpc } from '../services/api.js'
import { getCode } from '../services/session.js'
import { getMyAccounts, startSession, stopSession, completeAccount, reportMailError } from '../services/member.js'
import { onAccountsChanged } from '../services/realtime.js'
import { PER_MEMBER, POLL, EVENTS, USE_REALTIME, SHARED_TABS } from '../config/constants.js'
import { accountCard } from './accountCard.js'
import { createPersonalSection } from './personalAccounts.js'
import { toast } from './toast.js'

const IDLE_TIMEOUT_SEC = 25 * 60 // 25 phút (1500 giây)
const IDLE_TIMEOUT_MIN = IDLE_TIMEOUT_SEC / 60
const SESSION_SYNC_INTERVAL_MS = 60_000 // Đối chiếu check_vote_session tối đa 1 lần / phút

function fmtIdleTimer(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

export function mountAccountList(el, opts = {}) {
  const hasTabs = SHARED_TABS.length > 0
  let activeType = hasTabs ? SHARED_TABS[0].id : 'all'

  const count = h('span', { class: 'box-meta' })
  const idleBadge = h('span', {
    class: 'box-meta idle-timeout-badge',
    style: 'font-weight:700; font-variant-numeric:tabular-nums; margin-left:6px;',
  })
  const startBtn = h('button', { class: 'btn btn-primary btn-xs', type: 'button', onclick: handleStart }, '▶ Bắt đầu')
  const stopBtn = h('button', { class: 'btn btn-ghost btn-xs', type: 'button', onclick: () => handleStop('manual') }, '⏹ Dừng')
  const tabBar = h('div', {
    class: 'shared-tabs',
    style: hasTabs ? `grid-template-columns: repeat(${SHARED_TABS.length}, 1fr)` : '',
  })
  const sharedList = h('div', { class: 'cards' })

  const sharedBox = h('section', { class: 'work-box work-box-shared' },
    h('div', { class: 'box-head box-head-static' },
      h('div', { class: 'box-head-left' }, h('h3', { class: 'box-title' }, 'Khung chung'), count, idleBadge),
      h('div', { class: 'col-actions' }, startBtn, stopBtn),
    ),
    ...(hasTabs ? [tabBar] : []),
    h('div', { class: 'box-body' }, sharedList),
  )

  const layout = h('div', { class: 'work-boxes work-frames-stack' })

  let state = null
  let error = ''
  let jitter
  let toggling = false
  let stopping = false
  let loading = false
  let initialized = false
  let idleRemainingSec = 0
  let idleDeadlineAt = 0
  let lastSessionCheckAt = 0
  let timeoutVerifyInFlight = false
  const busy = new Set()

  function setIdleTimer(sec) {
    const s = Math.max(0, Number(sec) || 0)
    idleRemainingSec = s
    idleDeadlineAt = s > 0 ? Date.now() + s * 1000 : 0
  }

  function isSessionActive() {
    return Boolean(state?.is_active)
  }

  const personal = createPersonalSection({
    onStateChange: (nextState) => {
      if (nextState) state = nextState
      render()
    },
    onDone: opts.onPersonalDone,
  })

  function arrangeBoxes() {
    const directedBox = layout.querySelector('.work-box-directed')
    layout.replaceChildren(...[directedBox, sharedBox, personal.root].filter(Boolean))
  }

  el.append(layout)
  arrangeBoxes()

  function updateIdleBadge(isActive) {
    idleBadge.classList.toggle(
      'is-warning',
      isActive && idleRemainingSec > 0 && idleRemainingSec <= 120,
    )
    if (!isActive || idleRemainingSec <= 0) {
      idleBadge.textContent = ''
      return
    }
    idleBadge.textContent = `⏱ ${fmtIdleTimer(idleRemainingSec)}`
  }

  function renderTabs() {
    if (!hasTabs) return
    tabBar.replaceChildren(
      ...SHARED_TABS.map((t) =>
        h('button', {
          type: 'button',
          class: `shared-tab ${activeType === t.id ? 'is-active' : ''}`,
          onclick: () => {
            if (activeType === t.id) return
            activeType = t.id
            state = null
            render()
            load({ force: true })
          },
        }, t.label),
      ),
    )
  }

  function render() {
    renderTabs()
    const active = isSessionActive()
    const items = state?.accounts || []

    startBtn.disabled = toggling || stopping || active
    stopBtn.disabled = toggling || stopping || !active
    updateIdleBadge(active)

    if (!state) {
      count.textContent = ''
      sharedList.replaceChildren(error
        ? h('div', { class: 'notice notice-err' }, error, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => load({ force: true }) }, 'Thử lại'))
        : h('p', { class: 'muted' }, 'Đang tải…'))
      arrangeBoxes()
      return
    }

    personal.render(state)
    arrangeBoxes()

    if (!active) {
      count.textContent = '(Tạm dừng)'
      sharedList.replaceChildren(
        h('p', { class: 'notice' }, `Đang tạm dừng nhận tài khoản từ kho chung. Bấm "Bắt đầu" để nhận việc (tự dừng nếu quá ${IDLE_TIMEOUT_MIN} phút không Done).`),
      )
      return
    }

    count.textContent = `(${items.length}/${PER_MEMBER})`
    const nodes = items.map((it) =>
      accountCard(it, {
        busy: busy.has(it.id),
        onDone: (id, totpSecret) => done(id, totpSecret),
        onReportError: reportAccountError,
      }),
    )
    if (items.length < PER_MEMBER) {
      if (items.length > 0) {
        nodes.push(h('p', { class: 'notice' }, `Đang có ${items.length}/${PER_MEMBER} tài khoản. Kho acc tạm hết, tài khoản mới sẽ tự hiện khi có.`))
      } else if (state?.next_available_at) {
        const remain = countdownClock(state.next_available_at)
        const clockSpan = h('strong', { 'data-next-until': state.next_available_at }, remain || '00:00:00')
        nodes.push(
          h('p', { class: 'notice' }, 'Tất cả tài khoản đều đang cooldown. Tài khoản gần nhất mở lại sau: ', clockSpan),
        )
      } else {
        nodes.push(
          h('p', { class: 'notice' }, 'Chưa có tài khoản để giao. Tài khoản mới sẽ tự hiện khi admin thêm hoặc hết thời gian đếm ngược.'),
        )
      }
    }
    sharedList.replaceChildren(...nodes)
  }

  async function syncSessionWithServer({ force = false } = {}) {
    const code = getCode()
    if (!code) return null

    const now = Date.now()
    if (!force && now - lastSessionCheckAt < SESSION_SYNC_INTERVAL_MS) {
      return null
    }

    lastSessionCheckAt = now
    const check = await rpc('check_vote_session', { p_code: code }).catch(() => null)
    if (!check) return null

    const serverActive = Boolean(check.session_active ?? check.is_active)
    const serverRem = Math.max(0, Number(check.remaining_seconds ?? 0))

    if (!serverActive || serverRem <= 0) {
      setIdleTimer(0)
      if (isSessionActive()) {
        state = { ...state, is_active: false, accounts: [] }
        await handleStop('timeout', { silent: false, skipRpc: true })
      } else if (state) {
        state = { ...state, is_active: false }
      }
      return { expired: true, remaining_seconds: 0 }
    }

    setIdleTimer(serverRem)
    return { expired: false, remaining_seconds: serverRem }
  }

  async function load({ force = false, checkSession = false } = {}) {
    if (loading || stopping) return
    if (initialized && !isSessionActive() && !force) return

    loading = true
    try {
      const nextState = await getMyAccounts(activeType)
      initialized = true
      state = nextState

      if (Boolean(state?.is_active)) {
        if (idleDeadlineAt <= 0) {
          setIdleTimer(IDLE_TIMEOUT_SEC)
        }
        if (checkSession || Date.now() - lastSessionCheckAt >= SESSION_SYNC_INTERVAL_MS) {
          await syncSessionWithServer({ force: true })
        }
      } else {
        setIdleTimer(0)
      }
      error = ''
    } catch (e) {
      if (!state) error = e.message
    } finally {
      loading = false
      render()
    }
  }

  async function handleStart() {
    if (toggling || stopping) return
    toggling = true
    render()
    try {
      setIdleTimer(IDLE_TIMEOUT_SEC)
      lastSessionCheckAt = Date.now()
      const nextState = await startSession(activeType)
      state = { ...(nextState || {}), is_active: true }
      if (state?.remaining_seconds != null) {
        setIdleTimer(state.remaining_seconds)
      }
      error = ''
    } catch (e) {
      setIdleTimer(0)
      toast(e.message, 'err')
    } finally {
      toggling = false
      render()
    }
  }

  async function handleStop(reason = 'manual', { silent = false, skipRpc = false } = {}) {
    if (stopping) return
    stopping = true
    render()
    try {
      setIdleTimer(0)
      if (!skipRpc) {
        const nextState = await stopSession().catch(() => null)
        state = nextState
          ? { ...nextState, is_active: false }
          : { ...(state || {}), is_active: false, accounts: [] }
      } else {
        state = { ...(state || {}), is_active: false, accounts: [] }
      }
      if (!silent) {
        if (reason === 'timeout') {
          toast(`Đã tự động dừng và trả tài khoản về kho chung do quá ${IDLE_TIMEOUT_MIN} phút không bấm Done.`, 'err')
        } else {
          toast('Đã dừng và trả tài khoản về kho chung', 'ok')
        }
      }
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      stopping = false
      render()
    }
  }

  async function done(id, totpSecret = null) {
    busy.add(id)
    render()
    try {
      const nextState = await completeAccount(id, activeType, totpSecret)
      state = { ...(nextState || {}), is_active: true }
      setIdleTimer(state?.remaining_seconds ?? IDLE_TIMEOUT_SEC)
      lastSessionCheckAt = Date.now()
      document.dispatchEvent(new CustomEvent(EVENTS.DONE))
      if (typeof opts.onCommonDone === 'function') {
        await opts.onCommonDone()
      }
    } catch (err) {
      toast(err?.message || 'Không hoàn thành được tài khoản', 'err')
      throw err
    } finally {
      busy.delete(id)
      render()
    }
  }

  async function reportAccountError(info) {
    busy.add(info.id)
    render()
    try {
      const nextState = await reportMailError(info.id, info.error_reason, info.error_code, activeType)
      state = { ...(nextState || {}), is_active: isSessionActive() || Boolean(nextState?.is_active) }
      setIdleTimer(state?.remaining_seconds ?? IDLE_TIMEOUT_SEC)
      lastSessionCheckAt = Date.now()
      toast(`Đã báo lỗi ${info.identifier} (${info.error_reason})`, 'ok')
    } catch (err) {
      toast(err?.message || 'Không báo lỗi được', 'err')
      return false
    } finally {
      busy.delete(info.id)
      render()
    }
  }

  render()
  load({ force: true, checkSession: true })

  const ticker = setInterval(async () => {
    if (document.hidden) return

    if (state?.personal_accounts?.length) personal.tick()

    if (isSessionActive() && idleDeadlineAt > 0) {
      idleRemainingSec = Math.max(0, Math.ceil((idleDeadlineAt - Date.now()) / 1000))
      updateIdleBadge(true)
      if (idleRemainingSec === 0 && !timeoutVerifyInFlight && !stopping) {
        timeoutVerifyInFlight = true
        try {
          const status = await syncSessionWithServer({ force: true })
          if (!status || !status.expired) {
            // Nếu server vẫn còn phiên thì giữ nguyên trạng thái và làm mới mốc kiểm tra
            if (idleRemainingSec <= 0) setIdleTimer(60)
          }
        } finally {
          timeoutVerifyInFlight = false
        }
      }
    }

    const nextEl = sharedList.querySelector('[data-next-until]')
    if (nextEl) {
      const remain = countdownClock(nextEl.dataset.nextUntil)
      if (!remain) {
        load({ force: true })
      } else {
        nextEl.textContent = remain
      }
    }
  }, 1000)

  const handleVisibility = () => {
    if (!document.hidden && isSessionActive()) {
      load({ force: true, checkSession: true })
    }
  }
  document.addEventListener('visibilitychange', handleVisibility)

  const stops = [
    () => clearInterval(ticker),
    () => document.removeEventListener('visibilitychange', handleVisibility),
    poll(el, () => {
      if (!initialized || isSessionActive()) load()
    }, () => {
      if (!state || !isSessionActive()) return POLL.accounts
      const items = state.accounts || []
      return items.length < PER_MEMBER ? POLL.accountsShort : POLL.accounts
    }),
  ]
  if (USE_REALTIME) {
    stops.push(onAccountsChanged(() => {
      if (!isSessionActive()) return
      clearTimeout(jitter)
      jitter = setTimeout(() => load(), 1000 + Math.random() * 4000)
    }))
  }
  return () => { clearTimeout(jitter); stops.forEach((s) => s()) }
}