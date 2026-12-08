import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { getCode } from '../services/session.js'
import { onBoardChanged } from '../services/realtime.js'
import { mountLeaderboardMini } from './leaderboardMini.js'
import { mountLeaderboardMain } from './leaderboardMain.js'
import { mountAccountList } from './accountList.js'
import { mountDirectedWorkBox } from './directedWorkBox.js'
import { EVENTS } from '../config/constants.js'

function resolveCurrentMember(rawUser) {
  const candidates = [
    rawUser,
    rawUser?.user,
    rawUser?.member,
    rawUser?.profile,
    rawUser?.data,
    rawUser?.data?.user,
    rawUser?.data?.member,
  ]

  let id = null
  let code = ''
  for (const item of candidates) {
    if (!item || typeof item !== 'object') continue
    if (id == null) id = item.id ?? item.user_id ?? item.member_id ?? null
    if (!code) code = String(item.code ?? item.user_code ?? item.member_code ?? '').trim().toUpperCase()
  }

  return { id, code: code || String(getCode() || '').trim().toUpperCase() }
}

function getUserCandidates(rawUser) {
  return [
    rawUser,
    rawUser?.user,
    rawUser?.member,
    rawUser?.profile,
    rawUser?.data,
    rawUser?.data?.user,
    rawUser?.data?.member,
  ].filter((item) => item && typeof item === 'object')
}

function isReviewerFlag(value) {
  return value === true || value === 1 || String(value).trim().toLowerCase() === 'true'
}

function hasExplicitNonMemberRole(rawUser) {
  const candidates = getUserCandidates(rawUser)
  const roles = candidates
    .map((item) => String(item.role || '').trim().toLowerCase())
    .filter(Boolean)
  return (
    roles.some((role) => role !== 'member') ||
    candidates.some((item) => isReviewerFlag(item.is_reviewer))
  )
}

function isPureMemberUser(rawUser, statusRow) {
  const roles = [
    ...getUserCandidates(rawUser).map((item) => String(item.role || '').trim().toLowerCase()),
    String(statusRow?.role || '').trim().toLowerCase(),
  ].filter(Boolean)
  const isReviewer =
    getUserCandidates(rawUser).some((item) => isReviewerFlag(item.is_reviewer)) ||
    isReviewerFlag(statusRow?.is_reviewer)
  return roles.length > 0 && roles.every((role) => role === 'member') && !isReviewer
}

// Khu làm việc: BXH nhỏ (trái) | BXH chính (giữa) | Tài khoản (phải). Member, Reviewer, Leader và Admin dùng chung.
export function renderMemberArea(container, user) {
  const mini = h('aside', { class: 'col col-mini' })
  const main = h('section', { class: 'col col-main col-main--weyoung' })
  const accounts = h('section', { class: 'col col-content' })
  container.append(h('div', { class: 'layout' }, mini, main, accounts))

  const kpiHost = h('div')
  accounts.append(kpiHost)

  let kpiRequest = null
  let kpiRefreshPending = false
  let alive = true
  let kpiTimer = null

  function renderTodayKpiCard(kpiStatus) {
    const target = Number(kpiStatus?.target_kpi ?? kpiStatus?.kpi_target) || 0
    const done = Number(kpiStatus?.done_today ?? kpiStatus?.done_count) || 0
    if (target <= 0 || done >= target) return null

    const pct = Math.max(0, Math.min(100, Math.round((done / target) * 100)))
    const remaining = Math.max(0, target - done)
    return h(
      'div',
      {
        class: 'card',
        style:
          'position:sticky;top:12px;z-index:20;margin-bottom:12px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;box-shadow:0 4px 14px rgba(15,23,42,0.06);',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;' },
        h('div', { style: 'font-weight:700;font-size:13.5px;color:#0f172a;' }, 'KPI hôm nay'),
        h(
          'span',
          {
            style:
              'font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;background:#eff6ff;color:#1d4ed8;',
          },
          `${done} / ${target} (${pct}%)`
        )
      ),
      h(
        'div',
        { style: 'width:100%;height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden;' },
        h('div', {
          style: `width:${pct}%;height:100%;border-radius:999px;background:#2563eb;transition:width 0.25s ease;`,
        })
      ),
      h(
        'div',
        { class: 'muted', style: 'font-size:12px;margin-top:6px;' },
        `Còn ${remaining} lượt Done nữa để hoàn thành KPI hôm nay.`
      )
    )
  }

  async function refreshKpiStatus(force = false) {
    if (!alive) return
    if (kpiRequest) {
      if (force) kpiRefreshPending = true
      return kpiRequest
    }
    if (hasExplicitNonMemberRole(user)) {
      kpiHost.replaceChildren()
      return
    }
    const { id: userId, code: userCode } = resolveCurrentMember(user)
    if (userId == null && !userCode) {
      kpiHost.replaceChildren()
      return
    }

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
    kpiRequest = (async () => {
      try {
        const result = await rpcAuthed('get_member_daily_progress', { p_kpi_date: today })
        if (!alive) return
        const rows = Array.isArray(result)
          ? result
          : Array.isArray(result?.items)
            ? result.items
            : Array.isArray(result?.rows)
              ? result.rows
              : result
                ? [result]
                : []
        const ownStatus = rows.find((row) => {
          const rowId = row.user_id ?? row.id
          const rowCode = String(row.user_code ?? row.code ?? '').trim().toUpperCase()
          return (
            (userId != null && rowId != null && String(rowId) === String(userId)) ||
            (userCode && rowCode === userCode)
          )
        }) || (rows.length === 1 ? rows[0] : null)
        if (!ownStatus || !isPureMemberUser(user, ownStatus)) {
          kpiHost.replaceChildren()
          return
        }
        const card = renderTodayKpiCard(ownStatus)
        kpiHost.replaceChildren(...(card ? [card] : []))
        if (accounts.firstElementChild !== kpiHost) accounts.prepend(kpiHost)
      } catch (err) {
        if (!alive) return
        kpiHost.replaceChildren(
          h(
            'div',
            { class: 'notice notice-err' },
            'Không tải được KPI hôm nay: ',
            err.message,
            ' ',
            h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => refreshKpiStatus(true) }, 'Thử lại')
          )
        )
      } finally {
        kpiRequest = null
        if (kpiRefreshPending && alive) {
          kpiRefreshPending = false
          refreshKpiStatus()
        }
      }
    })()
    return kpiRequest
  }

  refreshKpiStatus()
  kpiTimer = setInterval(() => refreshKpiStatus(), 60_000)
  const unsubscribeKpiChanges = onBoardChanged(
    () => refreshKpiStatus(true),
    ['accounts', 'member_daily_kpis']
  )

  let directedCtrl = null

  function placeDirectedBox(directedEl, state) {
    if (!directedEl || !state?.visible) return
    const workBoxes = accounts.querySelector('.work-boxes')
    const sharedBox = accounts.querySelector('.work-box-shared')

    if (state.allCooldownOver5Min) {
      // Tất cả acc chỉ định cooldown > 5 phút -> thu gọn Acc Chỉ Định và đẩy Khung chung lên trên
      if (workBoxes && sharedBox) {
        workBoxes.prepend(sharedBox)
        const totalBox = workBoxes.querySelector('[data-total-box]')
        if (totalBox) {
          totalBox.insertAdjacentElement('afterend', directedEl)
        } else {
          sharedBox.insertAdjacentElement('afterend', directedEl)
        }
      } else {
        accounts.append(directedEl)
      }
    } else if (state.hasAvailable) {
      // Có acc chỉ định khả dụng -> đưa Acc Chỉ Định lên đầu
      if (workBoxes) {
        workBoxes.prepend(directedEl)
      } else {
        accounts.prepend(directedEl)
      }
    } else if (workBoxes && sharedBox) {
      workBoxes.prepend(sharedBox)
      sharedBox.insertAdjacentElement('afterend', directedEl)
    }
    if (accounts.firstElementChild !== kpiHost) accounts.prepend(kpiHost)
  }

  const stopAccountList = mountAccountList(accounts, {
    onCommonDone: async () => {
      await refreshKpiStatus(true)
      const state = await directedCtrl?.refresh(true)
      if (state?.hasAvailable && typeof window.__stopCommonAutoRun === 'function') {
        window.__stopCommonAutoRun()
      }
    },
  })

  directedCtrl = mountDirectedWorkBox(accounts, {
    onStateChange: (state) => {
      placeDirectedBox(directedCtrl?.element, state)
    },
    onDoneAccount: async () => {
      await refreshKpiStatus(true)
      const state = await directedCtrl?.refresh(true)
      if (state?.hasAvailable && typeof window.__stopCommonAutoRun === 'function') {
        window.__stopCommonAutoRun()
      }
    },
  })

  const stops = [
    mountLeaderboardMini(mini),
    mountLeaderboardMain(main),
    stopAccountList,
    () => directedCtrl?.destroy(),
    unsubscribeKpiChanges,
  ]
  return () => {
    alive = false
    clearInterval(kpiTimer)
    stops.forEach((stop) => stop())
  }
}