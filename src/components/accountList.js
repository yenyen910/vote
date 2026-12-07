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
import { mountDirectedWorkBox, evaluateDirectedState } from './directedWorkBox.js'
import { openDialog } from './dialog.js'
import { toast } from './toast.js'

const IDLE_TIMEOUT_SEC = 15 * 60 // 15 phút (900 giây)
const SESSION_SYNC_INTERVAL_MS = 60_000 // Chỉ đối chiếu check_vote_session tối đa 1 lần / phút

const ERROR_PRESETS = [
  'Sai mật khẩu',
  'Bị khóa / 2FA',
  'Vô hiệu hóa / Die',
  'Bắt xác minh SĐT',
  'Không đăng nhập được web',
  'Khác',
]

function fmtIdleTimer(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

export function mountAccountList(el) {
  const hasTabs = SHARED_TABS.length > 0
  let activeType = hasTabs ? SHARED_TABS[0].id : 'all'

  const count = h('span', { class: 'box-meta' })
  const idleBadge = h('span', {
    class: 'box-meta',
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

  const layout = h('div', { class: 'work-boxes' })

  let state = null
  let error = ''
  let jitter
  let toggling = false
  let loading = false
  let hasClickedStart = false
  let initialized = false
  let prevHasReadyPersonal = null
  let idleRemainingSec = 0
  let lastSessionCheckAt = 0
  let directedState = evaluateDirectedState([])
  const busy = new Set()

  const personal = createPersonalSection({
    onStateChange: (nextState) => {
      if (nextState) state = nextState
      render()
    },
  })

  let directedCtrl = null

  function arrangeBoxes() {
    const directedEl = directedCtrl?.element
    const baseOrder = prevHasReadyPersonal
      ? [personal.root, sharedBox]
      : [sharedBox, personal.root]

    if (!directedEl || !directedState?.visible) {
      layout.replaceChildren(...baseOrder)
      return
    }

    if (directedState.hasAvailable) {
      // Có acc chỉ định khả dụng -> đẩy lên trên cùng
      layout.replaceChildren(directedEl, ...baseOrder)
    } else if (directedState.shouldCollapseBelowTotal) {
      // Toàn bộ acc chỉ định cooldown > 5m -> thu gọn và nằm dưới khung Tổng (nếu có [data-total-box])
      const totalBox = layout.querySelector('[data-total-box]') || el.querySelector('[data-total-box]')
      layout.replaceChildren(...baseOrder)
      if (totalBox && totalBox.parentElement === layout) {
        totalBox.insertAdjacentElement('afterend', directedEl)
      } else {
        layout.append(directedEl)
      }
    } else {
      layout.replaceChildren(...baseOrder)
    }
  }

  directedCtrl = mountDirectedWorkBox(layout, {
    onStateChange: (nextDirState) => {
      directedState = nextDirState
      arrangeBoxes()
    },
    onDoneAccount: async () => {
      await load({ force: true })
    },
  })

  el.append(
    h('header', { class: 'col-head' }, h('h2', { class: 'col-title' }, 'Tài khoản của bạn')),
    layout,
  )

  function updateIdleBadge(isActive) {
    if (!isActive || idleRemainingSec <= 0) {
      idleBadge.textContent = ''
      return
    }
    idleBadge.style.color = idleRemainingSec <= 120 ? '#dc2626' : '#283365'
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
            load()
          },
        }, t.label),
      ),
    )
  }

  function render() {
    renderTabs()
    const isActive = hasClickedStart && Boolean(state?.is_active)
    const items = state?.accounts || []

    startBtn.disabled = toggling || isActive
    stopBtn.disabled = toggling || !isActive
    updateIdleBadge(isActive)

    if (!state) {
      count.textContent = ''
      sharedList.replaceChildren(error
        ? h('div', { class: 'notice notice-err' }, error, h('button', { class: 'btn btn-ghost btn-sm', onclick: load }, 'Thử lại'))
        : h('p', { class: 'muted' }, 'Đang tải…'))
      prevHasReadyPersonal = false
      arrangeBoxes()
      return
    }

    const hasReadyPersonal = personal.render(state)

    if (isActive && prevHasReadyPersonal === false && hasReadyPersonal === true) {
      load()
    }

    prevHasReadyPersonal = hasReadyPersonal
    arrangeBoxes()

    if (!isActive) {
      count.textContent = '(Tạm dừng)'
      sharedList.replaceChildren(
        h('p', { class: 'notice' }, 'Đang tạm dừng nhận tài khoản từ kho chung. Bấm "Bắt đầu" để nhận việc (tự dừng nếu quá 15 phút không Done).'),
      )
      return
    }

    if (hasReadyPersonal) {
      count.textContent = '(Chờ xong acc cá nhân)'
      sharedList.replaceChildren(
        h('p', { class: 'notice' }, 'Đang ưu tiên hoàn thành tài khoản cá nhân ở khung trên…'),
      )
      return
    }

    count.textContent = `(${items.length}/${PER_MEMBER})`
    const nodes = items.map((it) =>
      accountCard(it, {
        busy: busy.has(it.id),
        onDone: (id, totpSecret) => done(id, totpSecret),
        onReportError: openReportErrorDialog,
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

  async function load({ force = false, checkSession = false } = {}) {
    if (loading) return
    if (initialized && !hasClickedStart && !force) return

    loading = true
    try {
      if (!initialized) {
        initialized = true
        state = await stopSession().catch(() => getMyAccounts(activeType))
      } else {
        state = await getMyAccounts(activeType)
        const now = Date.now()
        if (hasClickedStart && (checkSession || now - lastSessionCheckAt >= SESSION_SYNC_INTERVAL_MS)) {
          lastSessionCheckAt = now
          const check = await rpc('check_vote_session', { p_code: getCode() }).catch(() => null)
          if (check && !check.session_active) {
            hasClickedStart = false
            idleRemainingSec = 0
            state = await stopSession().catch(() => state)
            toast('Đã tự động dừng do quá 15 phút không có lượt Done nào.', 'err')
          } else if (check) {
            idleRemainingSec = Number(check.remaining_seconds || idleRemainingSec)
          }
        }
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
    if (toggling) return
    toggling = true
    render()
    try {
      hasClickedStart = true
      idleRemainingSec = IDLE_TIMEOUT_SEC
      lastSessionCheckAt = Date.now()
      await rpc('start_vote_session', { p_code: getCode() }).catch(() => null)
      state = await startSession(activeType)
      error = ''
    } catch (e) {
      hasClickedStart = false
      idleRemainingSec = 0
      toast(e.message, 'err')
    } finally {
      toggling = false
      render()
    }
  }

  async function handleStop(reason = 'manual', { silent = false } = {}) {
    if (toggling) return
    toggling = true
    render()
    try {
      hasClickedStart = false
      idleRemainingSec = 0
      await rpc('stop_vote_session', { p_code: getCode(), p_reason: reason }).catch(() => null)
      state = await stopSession()
      if (!silent) {
        if (reason === 'timeout') {
          toast('Đã tự động dừng và trả tài khoản về kho chung do quá 15 phút không bấm Done.', 'err')
        } else {
          toast('Đã dừng và trả tài khoản về kho chung', 'ok')
        }
      }
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      toggling = false
      render()
    }
  }

  async function done(id, totpSecret = null) {
    busy.add(id)
    render()
    try {
      state = await completeAccount(id, activeType, totpSecret)
      idleRemainingSec = IDLE_TIMEOUT_SEC
      lastSessionCheckAt = Date.now()
      document.dispatchEvent(new CustomEvent(EVENTS.DONE))

      // Sau khi Done 1 acc ở khung chung: kiểm tra khung Chỉ Định
      const latestDir = await directedCtrl?.refresh(true)
      const nextDirState = evaluateDirectedState(latestDir || [])
      directedState = nextDirState
      if (nextDirState.hasAvailable && hasClickedStart) {
        await handleStop('manual', { silent: true })
        toast('Có acc chỉ định khả dụng — đã tự dừng khung chung và ưu tiên khung Chỉ Định.', 'ok')
      }
    } catch (e) {
      toast(e.message, 'err')
    } finally {
      busy.delete(id)
      render()
    }
  }

  function openReportErrorDialog(item) {
    let selectedPreset = ERROR_PRESETS[0]
    const noteLabel = h('div', { style: 'font-size:13px;font-weight:600;margin-bottom:6px;' }, 'Ghi chú thêm')
    const noteInput = h('input', {
      class: 'input',
      type: 'text',
      maxLength: 160,
      placeholder: 'Nhập chi tiết lỗi',
    })

    const chipButtons = ERROR_PRESETS.map((label) => {
      const btn = h('button', {
        type: 'button',
        class: 'btn btn-sm',
        onclick: () => {
          selectedPreset = selectedPreset === label ? '' : label
          syncChips()
        },
      }, label)
      return { label, btn }
    })

    function syncNoteRequirement() {
      const requireNote = selectedPreset === 'Khác' || !selectedPreset
      noteLabel.textContent = requireNote ? 'Ghi chú thêm (bắt buộc):' : 'Ghi chú thêm'
      noteInput.placeholder = requireNote ? 'Nhập chi tiết lỗi (bắt buộc)…' : 'Nhập chi tiết lỗi'
    }

    function syncChips() {
      for (const { label, btn } of chipButtons) {
        const active = selectedPreset === label
        btn.style.cssText = active
          ? 'background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-weight:700;'
          : 'background:#f8fafc;color:#334155;border:1px solid #cbd5e1;'
      }
      syncNoteRequirement()
    }
    syncChips()

    const submitBtn = h('button', {
      type: 'button',
      class: 'btn',
      style: 'background:#f59e0b;color:#fff;border:1px solid #d97706;font-weight:700;',
      onclick: async () => {
        const extra = noteInput.value.trim()
        if ((selectedPreset === 'Khác' || !selectedPreset) && !extra) {
          toast('Vui lòng nhập ghi chú khi chọn "Khác"', 'err')
          noteInput.focus()
          return
        }
        const finalReason = [selectedPreset, extra].filter(Boolean).join(' — ')
        submitBtn.disabled = true
        busy.add(item.id)
        render()
        try {
          state = await reportMailError(item.id, finalReason, activeType)
          d.close()
          toast(`Đã báo lỗi mail ${item.identifier}`, 'ok')
        } catch (e) {
          toast(e.message, 'err')
          submitBtn.disabled = false
        } finally {
          busy.delete(item.id)
          render()
        }
      },
    }, 'Báo lỗi')

    const d = openDialog(
      'Báo lỗi tài khoản Mail',
      h('div', { class: 'form', style: 'display:flex;flex-direction:column;gap:12px;' },
        h('div', {},
          h('span', { class: 'muted', style: 'font-size:13px;' }, 'Mail: '),
          h('strong', {}, item.identifier)),
        h('div', {},
          h('div', { style: 'font-size:13px;font-weight:600;margin-bottom:6px;' }, 'Nguyên nhân lỗi:'),
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;' }, ...chipButtons.map((c) => c.btn))),
        h('div', {},
          noteLabel,
          noteInput)),
      [submitBtn],
    )
  }

  render()

  const ticker = setInterval(() => {
    if (document.hidden) return

    if (state?.personal_accounts?.length) {
      personal.render(state)
    }

    if (hasClickedStart && state?.is_active && idleRemainingSec > 0) {
      idleRemainingSec -= 1
      updateIdleBadge(true)
      if (idleRemainingSec === 0) {
        handleStop('timeout')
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
    if (!document.hidden && hasClickedStart) {
      load({ force: true, checkSession: true })
    }
  }
  document.addEventListener('visibilitychange', handleVisibility)

  const stops = [
    () => directedCtrl?.destroy(),
    () => clearInterval(ticker),
    () => document.removeEventListener('visibilitychange', handleVisibility),
    poll(el, () => {
      if (!initialized || hasClickedStart) load()
    }, () => {
      if (!state || !hasClickedStart || !state.is_active) return POLL.accounts
      const items = state.accounts || []
      return (!state.has_ready_personal && items.length < PER_MEMBER) ? POLL.accountsShort : POLL.accounts
    }),
  ]
  if (USE_REALTIME) {
    stops.push(onAccountsChanged(() => {
      if (!hasClickedStart) return
      clearTimeout(jitter)
      jitter = setTimeout(() => load(), 1000 + Math.random() * 4000)
    }))
  }
  return () => { clearTimeout(jitter); stops.forEach((s) => s()) }
}