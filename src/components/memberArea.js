import { h } from '../utils/dom.js'
import { rpc } from '../services/api.js'
import { getCode } from '../services/session.js'
import { EVENTS } from '../config/constants.js'
import { toast } from './toast.js'
import { mountLeaderboardMini } from './leaderboardMini.js'
import { mountLeaderboardMain } from './leaderboardMain.js'
import { mountAccountList } from './accountList.js'

function fmtTimer(sec) {
  const s = Math.max(0, Number(sec) || 0)
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

// Khu làm việc: BXH nhỏ (trái) | BXH chính (giữa) | Tài khoản (phải). Member, Reviewer, Leader và Admin dùng chung.
export function renderMemberArea(container, user) {
  let alive = true
  let sessionActive = Boolean(user?.session_active)
  let remainingSec = Number(user?.remaining_seconds) || 0
  let stopAccounts = null

  const mini = h('aside', { class: 'col col-mini' })
  const main = h('section', { class: 'col col-main' })
  const accountsCol = h('section', { class: 'col col-content' })

  const timerText = h('span', {
    style: 'font-weight:700; font-variant-numeric:tabular-nums; font-size:14px;',
  }, sessionActive ? `⏱ Tự dừng sau: ${fmtTimer(remainingSec)}` : 'Trạng thái: Chưa bắt đầu phiên')

  const subHint = h('div', {
    style: 'font-size:12px; color:var(--muted); margin-top:3px;',
  }, 'Bấm Bắt đầu để nhận tài khoản. Nếu quá 5 phút không bấm Done acc nào, phiên sẽ tự động dừng và thu hồi acc về kho.')

  const toggleBtn = h('button', {
    class: 'btn',
    style: sessionActive
      ? 'background:#dc2626; color:#fff; border-color:#dc2626; min-width:115px;'
      : 'background:#16a34a; color:#fff; border-color:#16a34a; min-width:115px;',
    onclick: () => (sessionActive ? handleStop('manual') : handleStart()),
  }, sessionActive ? '⏹ Dừng phiên' : '▶ Bắt đầu')

  const sessionBar = h('div', {
    style: 'display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px 14px; margin-bottom:12px; border-radius:12px; background:#fff; border:1px solid #d8dfef;',
  },
    h('div', {}, timerText, subHint),
    toggleBtn
  )

  const listMount = h('div')
  accountsCol.append(sessionBar, listMount)
  container.append(h('div', { class: 'layout' }, mini, main, accountsCol))

  function remountAccounts() {
    stopAccounts?.()
    listMount.replaceChildren()
    if (sessionActive) {
      stopAccounts = mountAccountList(listMount)
    } else {
      stopAccounts = null
      listMount.append(
        h('p', { class: 'notice' }, 'Phiên làm việc đang dừng. Bấm nút "▶ Bắt đầu" ở trên để nhận 3 tài khoản vote.')
      )
    }
  }

  function syncBarUI() {
    if (!alive) return
    if (sessionActive) {
      const warnColor = remainingSec <= 60 ? '#dc2626' : '#283365'
      timerText.style.color = warnColor
      timerText.textContent = `⏱ Tự dừng sau: ${fmtTimer(remainingSec)}`
      toggleBtn.textContent = '⏹ Dừng phiên'
      toggleBtn.style.background = '#dc2626'
      toggleBtn.style.borderColor = '#dc2626'
    } else {
      timerText.style.color = '#64748b'
      timerText.textContent = 'Trạng thái: Đang dừng'
      toggleBtn.textContent = '▶ Bắt đầu'
      toggleBtn.style.background = '#16a34a'
      toggleBtn.style.borderColor = '#16a34a'
    }
  }

  async function handleStart() {
    const code = user?.code || getCode()
    toggleBtn.disabled = true
    try {
      const res = await rpc('start_vote_session', { p_code: code })
      if (!alive) return
      sessionActive = Boolean(res?.session_active ?? true)
      remainingSec = Number(res?.remaining_seconds ?? 300)
      syncBarUI()
      remountAccounts()
      toast('Đã bắt đầu phiên! Hoàn thành ít nhất 1 lượt Done trong 5 phút để duy trì phiên.', 'ok')
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      toggleBtn.disabled = false
    }
  }

  async function handleStop(reason = 'manual') {
    const code = user?.code || getCode()
    toggleBtn.disabled = true
    try {
      const res = await rpc('stop_vote_session', { p_code: code, p_reason: reason })
      if (!alive) return
      sessionActive = false
      remainingSec = 0
      syncBarUI()
      remountAccounts()
      const released = res?.released_accounts || 0
      if (reason === 'timeout') {
        toast(`Đã tự động dừng do quá 5 phút chưa bấm Done (${released} acc đã trả về kho).`, 'err')
      } else {
        toast(`Đã dừng phiên làm việc (${released} acc chưa Done đã trả về kho).`, 'ok')
      }
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      toggleBtn.disabled = false
    }
  }

  async function syncFromServer() {
    const code = user?.code || getCode()
    if (!code) return
    try {
      const res = await rpc('check_vote_session', { p_code: code })
      if (!alive) return
      const wasActive = sessionActive
      sessionActive = Boolean(res?.session_active)
      remainingSec = Number(res?.remaining_seconds || 0)
      syncBarUI()
      if (wasActive !== sessionActive) {
        remountAccounts()
        if (wasActive && !sessionActive) {
          toast('Phiên đã tự động dừng do quá 5 phút không có lượt Done nào.', 'err')
        }
      }
    } catch {
      // Bỏ qua lỗi mạng tạm thời khi polling
    }
  }

  // Khi member bấm Done thành công ở bất kỳ thẻ acc nào -> reset đồng hồ về 05:00
  const onDone = () => {
    if (!alive) return
    sessionActive = true
    remainingSec = 300
    syncBarUI()
  }
  window.addEventListener(EVENTS.DONE, onDone)

  // Đếm ngược từng giây trên trình duyệt & tự dừng khi về 00:00
  const tickTimer = setInterval(() => {
    if (!alive || !sessionActive) return
    if (remainingSec > 0) {
      remainingSec -= 1
      syncBarUI()
      if (remainingSec === 0) {
        handleStop('timeout')
      }
    }
  }, 1000)

  // Đồng bộ định kỳ với server mỗi 20 giây
  const serverSyncTimer = setInterval(syncFromServer, 20_000)

  syncBarUI()
  remountAccounts()
  syncFromServer()

 const stops = [mountLeaderboardMini(mini, user), mountLeaderboardMain(main, user)]
  return () => {
    alive = false
    window.removeEventListener(EVENTS.DONE, onDone)
    clearInterval(tickTimer)
    clearInterval(serverSyncTimer)
    stopAccounts?.()
    stops.forEach((s) => s())
  }
}
