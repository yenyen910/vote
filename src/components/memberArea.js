import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { getCode } from '../services/session.js'
import { onBoardChanged } from '../services/realtime.js'
import { EVENTS } from '../config/constants.js'
import { mountLeaderboardMini } from './leaderboardMini.js'
import { mountLeaderboardMain } from './leaderboardMain.js'
import { mountAccountList } from './accountList.js'
import { mountDirectedWorkBox } from './directedWorkBox.js'
import {
  getSelectedStormAwardIds,
  mountStormCategoryBar,
  waitForTeamStormConfig,
} from './stormCategoryBar.js'
import { toast } from './toast.js'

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

// Khu làm việc: BXH nhỏ (trái) | BXH chính (giữa) | Tài khoản (phải). Member, Reviewer, Leader và Admin dùng chung.
export function renderMemberArea(container, user) {
  const mini = h('aside', { class: 'col col-mini' })
  const main = h('section', { class: 'col col-main col-main--weyoung' })
  const accounts = h('section', { class: 'col col-content' })
  container.append(h('div', { class: 'layout' }, mini, main, accounts))

  const kpiHost = h('div')
  accounts.append(kpiHost)
  const stormCategoryBar = mountStormCategoryBar(accounts)
  const getTeamAwardIds = async () => {
    await waitForTeamStormConfig()
    return getSelectedStormAwardIds()
  }

  let kpiRequest = null
  let kpiRefreshPending = false
  let alive = true
  let kpiTimer = null
  let latestProgress = null
  let activeModalCleanup = null

  function renderBarRow(labelText, done, target, barColor, badgeBg, badgeColor) {
    const pct = Math.max(0, Math.min(100, Math.round((done / target) * 100)))
    const remaining = Math.max(0, target - done)
    return h(
      'div',
      { class: 'member-progress-row', style: 'margin-top:8px;' },
      h(
        'div',
        { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;' },
        h('span', { class: 'member-progress-label', style: 'font-size:12.5px;font-weight:600;' }, labelText),
        h(
          'span',
          {
            class: 'member-progress-badge',
            style: `font-size:11.5px;font-weight:700;padding:1px 8px;border-radius:999px;background:${badgeBg};color:${badgeColor};`,
          },
          `${done} / ${target} (${pct}%)`
        )
      ),
      h(
        'div',
        { class: 'member-progress-track', style: 'width:100%;height:7px;border-radius:999px;background:var(--surface-2, #e2e8f0);overflow:hidden;' },
        h('div', {
          class: 'member-progress-fill',
          style: `width:${pct}%;height:100%;border-radius:999px;background:${barColor};transition:width 0.25s ease;`,
        })
      ),
      remaining > 0
        ? h('div', { class: 'muted member-progress-remaining', style: 'font-size:11.5px;margin-top:3px;' }, `Còn ${remaining} acc nữa để hoàn thành.`)
        : h('div', { class: 'member-progress-complete', style: 'font-size:11.5px;margin-top:3px;color:#16a34a;font-weight:600;' }, 'Đã đạt mục tiêu tự đặt!')
    )
  }

  function renderProgressCard(progress) {
    const voted = Number(progress?.today_voted) || 0
    const assignedTarget = Number(progress?.assigned_kpi) || 0
    const personalTarget = Number(progress?.personal_kpi) || 0
    const streakDays = Number(progress?.streak_days) || 0
    const hasFire = Boolean(progress?.has_fire) || voted >= 200
    const assignedDone = assignedTarget > 0 && voted >= assignedTarget

    const fireNode = hasFire
      ? h(
          'span',
          {
            title:
              streakDays >= 2
                ? `Chuỗi ${streakDays} ngày liên tiếp đạt >= 200 acc`
                : 'Hôm nay đã vượt mốc 200 acc',
            style:
              'display:inline-flex;align-items:center;gap:2px;font-weight:800;font-size:13px;color:#ea580c;margin-left:4px;',
          },
          streakDays >= 2 ? `🔥 x${streakDays}` : '🔥'
        )
      : null

    const setKpiBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-xs',
        onclick: handleSetPersonalKpi,
      },
      personalTarget > 0 ? `🎯 Sửa KPI tự đặt (${personalTarget})` : '🎯 Tự đặt KPI'
    )

    // KPI giao: ẩn khi đạt chỉ tiêu (voted >= assignedTarget)
    const assignedSection =
      assignedTarget > 0 && !assignedDone
        ? renderBarRow('KPI được giao hôm nay', voted, assignedTarget, '#2563eb', '#eff6ff', '#1d4ed8')
        : null

    // KPI tự đặt: luôn giữ hiển thị song song nếu user có đặt
    const personalSection =
      personalTarget > 0
        ? renderBarRow('KPI tự đặt', voted, personalTarget, '#16a34a', '#f0fdf4', '#15803d')
        : null

    return h(
      'div',
      {
        class: 'card member-progress-card',
        style:
          'position:sticky;top:12px;z-index:20;margin-bottom:12px;padding:12px 14px;border:1px solid var(--border, #e2e8f0);border-radius:12px;background:var(--surface, #ffffff);color:var(--text, #0f172a);box-shadow:0 4px 14px rgba(15,23,42,0.06);',
      },
      h(
        'div',
        { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;' },
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' },
          h('span', { style: 'font-weight:700;font-size:13.5px;' }, 'Tiến độ hôm nay:'),
          h(
            'span',
            { class: 'member-progress-value', style: 'font-weight:700;font-size:13.5px;color:#2563eb;' },
            `${voted} acc đã vote`
          ),
          fireNode
        ),
        setKpiBtn
      ),
      assignedSection,
      personalSection
    )
  }

  function cleanupKpiModal() {
    if (typeof activeModalCleanup === 'function') {
      activeModalCleanup()
      activeModalCleanup = null
    }
  }

  function handleSetPersonalKpi() {
    cleanupKpiModal()

    const currentPersonal = Number(latestProgress?.personal_kpi) || 0
    const assignedHint = Number(latestProgress?.assigned_kpi) || 0
    const initialValue = currentPersonal > 0
      ? String(currentPersonal)
      : assignedHint > 0
        ? String(assignedHint)
        : '200'

    const inputEl = h('input', {
      type: 'number',
      min: '0',
      max: '100000',
      step: '1',
      class: 'kpi-modal-input',
      value: initialValue,
      placeholder: 'VD: 200 (nhập 0 để xóa)',
    })

    let submitting = false
    let saveBtn
    let clearBtn

    const submitKpi = async (rawVal) => {
      if (submitting) return
      const raw = String(rawVal ?? '').trim()
      const parsed = Number(raw)
      if (!raw || !Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
        toast('Vui lòng nhập số KPI hợp lệ (0–100000)', 'err')
        inputEl.focus()
        return
      }

      const finalKpi = Math.floor(parsed)
      submitting = true
      saveBtn.disabled = true
      clearBtn.disabled = true
      try {
        const updated = await rpcAuthed('set_my_daily_kpi', { p_kpi: finalKpi })
        if (!alive) return
        latestProgress = {
          ...(latestProgress || {}),
          ...(updated && typeof updated === 'object' ? updated : {}),
          personal_kpi: finalKpi,
        }
        const card = renderProgressCard(latestProgress)
        kpiHost.replaceChildren(...(card ? [card] : []))
        if (accounts.firstElementChild !== kpiHost) accounts.prepend(kpiHost)
        cleanupKpiModal()
        toast(finalKpi > 0 ? `Đã đặt KPI tự đặt: ${finalKpi} acc` : 'Đã xóa KPI tự đặt', 'ok')
      } catch (err) {
        toast(err?.message || 'Không lưu được KPI tự đặt', 'err')
      } finally {
        submitting = false
        if (saveBtn) saveBtn.disabled = false
        if (clearBtn) clearBtn.disabled = false
      }
    }

    const closeBtn = h('button', {
      type: 'button',
      class: 'kpi-modal-close',
      title: 'Đóng',
      onclick: cleanupKpiModal,
    }, '×')
    const cancelBtn = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      onclick: cleanupKpiModal,
    }, 'Hủy')
    clearBtn = h('button', {
      type: 'button',
      class: 'btn btn-ghost btn-xs',
      onclick: () => submitKpi(0),
    }, 'Xóa KPI tự đặt')
    saveBtn = h('button', {
      type: 'button',
      class: 'btn btn-primary btn-xs',
      onclick: () => submitKpi(inputEl.value),
    }, 'Lưu')

    const presets = [100, 200, 300, 500].map((val) =>
      h('button', {
        type: 'button',
        class: 'kpi-preset-btn',
        onclick: () => {
          inputEl.value = String(val)
          inputEl.focus()
        },
      }, `${val} acc`)
    )

    inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        submitKpi(inputEl.value)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        cleanupKpiModal()
      }
    })

    const onKeyDownDoc = (event) => {
      if (event.key === 'Escape') cleanupKpiModal()
    }
    const backdrop = h(
      'div',
      {
        class: 'kpi-modal-backdrop',
        onclick: (event) => {
          if (event.target === backdrop) cleanupKpiModal()
        },
      },
      h(
        'div',
        { class: 'kpi-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'kpi-modal-title' },
        h(
          'div',
          { class: 'kpi-modal-head' },
          h('h4', { id: 'kpi-modal-title', class: 'kpi-modal-title' }, '🎯 Tự đặt KPI hôm nay'),
          closeBtn
        ),
        h(
          'p',
          { class: 'kpi-modal-desc' },
          assignedHint > 0
            ? `KPI được giao hôm nay: ${assignedHint} acc. KPI tự đặt sẽ hiển thị song song.`
            : 'Nhập số acc mục tiêu hôm nay cho riêng bạn.'
        ),
        h('div', { class: 'kpi-modal-presets' }, ...presets),
        inputEl,
        h('div', { class: 'kpi-modal-actions' }, clearBtn, cancelBtn, saveBtn)
      )
    )

    document.addEventListener('keydown', onKeyDownDoc)
    document.body.append(backdrop)
    activeModalCleanup = () => {
      document.removeEventListener('keydown', onKeyDownDoc)
      backdrop.remove()
    }
    inputEl.focus()
    inputEl.select()
  }

  async function refreshKpiStatus(force = false) {
    if (!alive) return
    if (kpiRequest) {
      if (force) kpiRefreshPending = true
      return kpiRequest
    }
    const { id: userId, code: userCode } = resolveCurrentMember(user)
    if (userId == null && !userCode) {
      kpiHost.replaceChildren()
      return
    }

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
    kpiRequest = (async () => {
      try {
        const [progressRes, dailyListRes] = await Promise.all([
          rpcAuthed('get_my_progress_kpi', {}).catch(() => null),
          rpcAuthed('get_member_daily_progress', { p_kpi_date: today }).catch(() => null),
        ])
        if (!alive) return

        const rows = Array.isArray(dailyListRes)
          ? dailyListRes
          : Array.isArray(dailyListRes?.items)
            ? dailyListRes.items
            : Array.isArray(dailyListRes?.rows)
              ? dailyListRes.rows
              : dailyListRes
                ? [dailyListRes]
                : []
        const ownRow = rows.find((row) => {
          const rowId = row.user_id ?? row.id
          const rowCode = String(row.user_code ?? row.code ?? '').trim().toUpperCase()
          return (
            (userId != null && rowId != null && String(rowId) === String(userId)) ||
            (userCode && rowCode === userCode)
          )
        }) || (rows.length === 1 ? rows[0] : null)

        const assignedKpi =
          Number(progressRes?.assigned_kpi) ||
          Number(ownRow?.target_kpi ?? ownRow?.kpi_target) ||
          0
        const todayVoted =
          progressRes?.today_voted != null
            ? Number(progressRes.today_voted)
            : Number(ownRow?.done_today ?? ownRow?.done_count) || 0

        latestProgress = {
          today_voted: todayVoted,
          assigned_kpi: assignedKpi,
          personal_kpi: Number(progressRes?.personal_kpi) || 0,
          has_fire: Boolean(progressRes?.has_fire) || todayVoted >= 200,
          streak_days: Number(progressRes?.streak_days) || 0,
        }

        const card = renderProgressCard(latestProgress)
        kpiHost.replaceChildren(...(card ? [card] : []))
        if (accounts.firstElementChild !== kpiHost) accounts.prepend(kpiHost)
      } catch (err) {
        if (!alive) return
        kpiHost.replaceChildren(
          h(
            'div',
            { class: 'notice notice-err' },
            'Không tải được tiến độ hôm nay: ',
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

  const handleAnyDone = () => refreshKpiStatus(true)
  document.addEventListener(EVENTS.DONE, handleAnyDone)

  refreshKpiStatus()
  kpiTimer = setInterval(() => refreshKpiStatus(), 60_000)
  const unsubscribeKpiChanges = onBoardChanged(
    () => refreshKpiStatus(true),
    ['accounts', 'member_daily_kpis', 'users']
  )

  let directedCtrl = null

  function placeDirectedBox(directedEl) {
    if (!directedEl) return
    const workBoxes = accounts.querySelector('.work-boxes')
    if (workBoxes && directedEl.parentElement !== workBoxes) workBoxes.prepend(directedEl)
    if (accounts.firstElementChild !== kpiHost) accounts.prepend(kpiHost)
  }

  const stopAccountList = mountAccountList(accounts, {
    getAwardIds: getTeamAwardIds,
    onCommonDone: async () => {
      const state = await directedCtrl?.refresh(true)
      if (state?.hasAvailable && typeof window.__stopCommonAutoRun === 'function') {
        window.__stopCommonAutoRun()
      }
    },
  })

  directedCtrl = mountDirectedWorkBox(accounts, {
    onStateChange: () => {
      placeDirectedBox(directedCtrl?.element)
    },
    onDoneAccount: async () => {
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
    () => document.removeEventListener(EVENTS.DONE, handleAnyDone),
    cleanupKpiModal,
    () => stormCategoryBar.destroy(),
  ]
  return () => {
    alive = false
    clearInterval(kpiTimer)
    stops.forEach((stop) => stop())
  }
}