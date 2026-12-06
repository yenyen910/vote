import { createClient } from '@supabase/supabase-js'
import { h } from '../utils/dom.js'
import '../styles/weyoungBoard.css'

const sb = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
)

const ORDER = [
  'weyoung artist',
  'best fandom forever',
  'best fanmeeting of the year',
]

// Các mốc request: 1m, 5m, 15m, 30m, 1h, 1d
const PERIODS = [
  { minutes: 1, label: '1m', pollSec: 60 },
  { minutes: 5, label: '5m', pollSec: 300 },
  { minutes: 15, label: '15m', pollSec: 900 },
  { minutes: 30, label: '30m', pollSec: 1800 },
  { minutes: 60, label: '1h', pollSec: 3600 },
  { minutes: 1440, label: '1d', pollSec: 3600 },
]

const ANCHOR_NAME = 'Mason Nguyễn'

const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN')

function fmtClock(iso) {
  if (!iso) return '--:--:--'
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso))
}

export function mountLeaderboardMain(el) {
  let rows = []
  let awards = []
  let base = {}
  let loading = false
  let error = ''
  let debounceTimer = null

  let cur = localStorage.wyTab || ''
  let period = Number(localStorage.wyP || 1)
  let remainSec = (PERIODS.find((p) => p.minutes === period) || PERIODS[0]).pollSec

  const updatedText = h('span', {}, 'Cập nhật: --:--:--')
  const countdownText = h('span', { class: 'wy-countdown' }, `Làm mới sau: ${remainSec}s`)
  const refreshBtn = h(
    'button',
    {
      type: 'button',
      class: 'wy-refresh-btn',
      onclick: () => manualRefresh(),
    },
    '↻ Làm mới'
  )

  const tabBar = h('div', { class: 'wy-tabs' })
  const periodBar = h('div', { class: 'wy-periods' })
  const bodyEl = h('div', { class: 'wy-body' })

  const root = h(
    'section',
    { class: 'wy-card' },
    h(
      'div',
      { class: 'wy-header' },
      h(
        'div',
        {},
        h('h2', { class: 'wy-title' }, 'Bảng xếp hạng WeYoung'),
        h('p', { class: 'wy-subtitle' }, 'Đối chiếu trực tiếp theo mốc ', h('strong', {}, ANCHOR_NAME))
      ),
      h(
        'div',
        { class: 'wy-status-group' },
        h('div', { class: 'wy-updated-pill' }, h('span', { class: 'wy-dot' }), updatedText),
        refreshBtn
      )
    ),
    h('div', { class: 'wy-tabs-wrap' }, tabBar),
    h('div', { class: 'wy-toolbar' }, periodBar, countdownText),
    bodyEl
  )

  el.replaceChildren(root)

  function getPeriodCfg() {
    return PERIODS.find((p) => p.minutes === period) || PERIODS[0]
  }

  function resetCountdown() {
    remainSec = getPeriodCfg().pollSec
    countdownText.textContent = `Làm mới sau: ${remainSec}s`
  }

  function renderControls() {
    const tabList = awards.length
      ? awards
      : ['WeYoung Artist', 'Best Fandom Forever', 'Best FanMeeting Of The Year']

    tabBar.style.gridTemplateColumns = `repeat(${tabList.length}, 1fr)`
    tabBar.replaceChildren(
      ...tabList.map((a) =>
        h(
          'button',
          {
            type: 'button',
            class: `wy-tab ${a === cur ? 'is-active' : ''}`,
            onclick: async () => {
              if (cur === a) return
              cur = a
              localStorage.wyTab = a
              renderControls()
              await loadBase()
              renderTable()
            },
          },
          a
        )
      )
    )

    periodBar.replaceChildren(
      h('span', { class: 'wy-periods-label' }, 'Mốc request:'),
      ...PERIODS.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: `wy-period-btn ${p.minutes === period ? 'is-active' : ''}`,
            onclick: async () => {
              if (period === p.minutes) return
              period = p.minutes
              localStorage.wyP = String(p.minutes)
              resetCountdown()
              renderControls()
              await loadBase()
              renderTable()
            },
          },
          p.label
        )
      )
    )

    refreshBtn.disabled = loading
    refreshBtn.textContent = loading ? 'Đang tải…' : '↻ Làm mới'
  }

  async function loadBase() {
    base = {}
    const id = rows.find((r) => r.award_name === cur)?.award_id
    if (!id) return
    const { data } = await sb.rpc('wy_votes_at', {
      p_award: id,
      p_minutes: period,
    })
    for (const d of data || []) {
      base[d.candidate_id] = Number(d.votes) || 0
    }
  }

  function renderTable() {
    if (error && !rows.length) {
      bodyEl.replaceChildren(h('div', { class: 'notice notice-err' }, error))
      return
    }

    const list = rows
      .filter((r) => r.award_name === cur)
      .sort((a, b) => Number(b.votes) - Number(a.votes))

    if (!list.length) {
      bodyEl.replaceChildren(h('p', { class: 'notice' }, 'Chưa có dữ liệu cho hạng mục này.'))
      return
    }

    const latestTs = Math.max(...list.map((r) => +new Date(r.updated_at || Date.now())))
    updatedText.textContent = `Cập nhật: ${fmtClock(new Date(latestTs).toISOString())}`

    // Khớp cả name lẫn sapo (để nhận diện Mason Nguyễn, CỔ ĐÔNG, BÁCK TOGETHER)
    const anchorKey = norm(ANCHOR_NAME)
    const anchorIdx = list.findIndex((r) => {
      const hay = `${norm(r.name)} ${norm(r.sapo || '')}`
      return hay.includes(anchorKey)
    })
    const anchorVotes = anchorIdx >= 0 ? Number(list[anchorIdx].votes) || 0 : null
    const pLabel = getPeriodCfg().label

    const tbody = h(
      'tbody',
      {},
      list.map((r, i) => {
        const isAnchor = i === anchorIdx
        const votes = Number(r.votes) || 0
        const delta = r.candidate_id in base ? Math.max(0, votes - base[r.candidate_id]) : 0
        const diff = anchorVotes !== null && !isAnchor ? votes - anchorVotes : null

        const rankClass = i === 0 ? 'top-1' : i === 1 ? 'top-2' : i === 2 ? 'top-3' : ''

        let gapCell
        if (isAnchor || diff === null) {
          gapCell = h('span', { class: 'wy-anchor-dash' }, '-')
        } else if (diff > 0) {
          gapCell = h('span', { class: 'wy-gap-pill is-up' }, `▲ +${fmt(diff)}`)
        } else if (diff < 0) {
          gapCell = h('span', { class: 'wy-gap-pill is-dn' }, `▼ -${fmt(Math.abs(diff))}`)
        } else {
          gapCell = h('span', { class: 'wy-anchor-dash' }, '0')
        }

        return h(
          'tr',
          { class: isAnchor ? 'is-anchor' : '' },
          h('td', {}, h('span', { class: `wy-rank-badge ${rankClass}` }, `#${i + 1}`)),
          h(
            'td',
            {},
            h(
              'div',
              { class: 'wy-cand-cell' },
              r.avatar ? h('img', { class: 'wy-avatar', src: r.avatar, alt: '' }) : null,
              h('span', { class: 'wy-cand-name' }, r.name),
              h('span', { class: 'wy-delta-pill' }, `+${fmt(delta)} / ${pLabel}`)
            )
          ),
          h('td', {}, h('span', { class: 'wy-votes' }, fmt(votes))),
          h('td', {}, gapCell)
        )
      })
    )

    bodyEl.replaceChildren(
      h(
        'div',
        { class: 'wy-table-box' },
        h(
          'table',
          { class: 'wy-table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, 'TOP'),
              h('th', {}, 'ĐỀ CỬ'),
              h('th', {}, 'TỔNG PHIẾU'),
              h('th', {}, 'SO VỚI MASON')
            )
          ),
          tbody
        )
      )
    )
  }

  async function load() {
    if (loading) return
    loading = true
    renderControls()
    try {
      const { data, error: err } = await sb.from('wy_latest').select('*')
      if (err) throw err
      rows = data || []
      awards = [...new Set(rows.map((r) => r.award_name))].sort((a, b) => {
        const x = ORDER.indexOf(norm(a))
        const y = ORDER.indexOf(norm(b))
        return (x < 0 ? 9 : x) - (y < 0 ? 9 : y)
      })
      if (!awards.includes(cur)) cur = awards[0] || ''
      error = ''
      await loadBase()
    } catch (e) {
      error = e.message || 'Không tải được dữ liệu WeYoung'
    } finally {
      loading = false
      renderControls()
      renderTable()
    }
  }

  async function manualRefresh() {
    resetCountdown()
    await load()
  }

  const ticker = setInterval(() => {
    if (document.hidden) return
    remainSec -= 1
    if (remainSec <= 0) {
      resetCountdown()
      load()
    } else {
      countdownText.textContent = `Làm mới sau: ${remainSec}s`
    }
  }, 1000)

  const channel = sb
    .channel('wy_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wy_latest' }, () => {
      clearTimeout(debounceTimer)
      debounceTimer = setTimeout(load, 400)
    })
    .subscribe()

  renderControls()
  load()

  return () => {
    clearInterval(ticker)
    clearTimeout(debounceTimer)
    sb.removeChannel(channel)
  }
}
