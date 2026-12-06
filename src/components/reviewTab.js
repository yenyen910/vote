import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'

const STATUS_LABELS = {
  pending: 'Chưa check',
  verified: 'Đã check',
  missing: 'Sót / Mất vote',
}

function getVnDateString(offsetDays = 0) {
  const vnNow = new Date(Date.now() + 7 * 3600_000 + offsetDays * 86_400_000)
  return vnNow.toISOString().slice(0, 10)
}

function formatViShortDate(isoDate) {
  if (!isoDate) return ''
  const [, m, d] = String(isoDate).split('-')
  return d && m ? `${d}/${m}` : isoDate
}

export function renderReviewTab(container, user) {
  let alive = true
  let filterStatus = 'pending'
  let selectedDate = getVnDateString(0)
  let rows = []
  let seq = 0
  let rt

  const todayStr = getVnDateString(0)
  const yesterdayStr = getVnDateString(-1)

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải danh sách vote cần rà soát…')
  const listWrap = h('div')

  const dateInput = h('input', {
    type: 'date',
    class: 'input',
    value: selectedDate,
    'aria-label': 'Chọn ngày rà soát',
    style: 'max-width: 155px;',
    onchange: (e) => {
      if (!e.target.value) return
      selectedDate = e.target.value
      syncDateButtons()
      load()
    },
  })

  const todayBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: () => {
        selectedDate = getVnDateString(0)
        dateInput.value = selectedDate
        syncDateButtons()
        load()
      },
    },
    `Hôm nay (${formatViShortDate(todayStr)})`
  )

  const yesterdayBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: () => {
        selectedDate = getVnDateString(-1)
        dateInput.value = selectedDate
        syncDateButtons()
        load()
      },
    },
    `Hôm qua (${formatViShortDate(yesterdayStr)})`
  )

  function syncDateButtons() {
    const curToday = getVnDateString(0)
    const curYesterday = getVnDateString(-1)
    todayBtn.textContent = `Hôm nay (${formatViShortDate(curToday)})`
    yesterdayBtn.textContent = `Hôm qua (${formatViShortDate(curYesterday)})`

    const activeStyle =
      'background:#0f172a;color:#fff;border-color:#0f172a;font-weight:700;'
    const normalStyle = ''

    todayBtn.style.cssText = selectedDate === curToday ? activeStyle : normalStyle
    yesterdayBtn.style.cssText = selectedDate === curYesterday ? activeStyle : normalStyle
  }
  syncDateButtons()

  const filterSelect = h(
    'select',
    {
      class: 'input',
      style: 'max-width: 190px;',
      'aria-label': 'Lọc trạng thái kiểm tra',
      onchange: (e) => {
        filterStatus = e.target.value
        load()
      },
    },
    h('option', { value: 'pending', selected: true }, 'Chưa check'),
    h('option', { value: 'verified' }, 'Đã check'),
    h('option', { value: 'missing' }, 'Sót / Mất vote')
  )

  const refreshBtn = h('button', { type: 'button', class: 'btn', onclick: () => load() }, 'Làm mới')

  const wrap = h(
    'div',
    { class: 'team-dash-card' },
    h(
      'div',
      { class: 'team-dash-header', style: 'flex-wrap:wrap;gap:10px;' },
      h(
        'div',
        {},
        h('h3', {}, `Rà soát vote — ${user.subgroup_name || user.team_name || 'Toàn hệ thống'}`),
        h(
          'p',
          { style: 'margin:4px 0 0; font-size:13px; color:var(--muted);' },
          'Bấm Check để xem đầy đủ thông tin tài khoản, copy và chốt kết quả rà soát.'
        )
      ),
      h(
        'div',
        { style: 'display:flex; gap:6px; align-items:center; flex-wrap:wrap;' },
        todayBtn,
        yesterdayBtn,
        dateInput,
        filterSelect,
        refreshBtn
      )
    ),
    statusLine,
    listWrap
  )
  container.append(wrap)

  function copyText(text, label = 'Đã sao chép') {
    if (!text) return
    navigator.clipboard?.writeText(String(text))
    toast(label, 'ok')
  }

  function buildInfoRow(label, value, mono = false) {
    const displayVal = value ? String(value) : '—'
    return h(
      'div',
      {
        style:
          'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;',
      },
      h(
        'div',
        { style: 'min-width:0;flex:1;' },
        h('div', { style: 'font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;' }, label),
        h(
          'div',
          {
            style: `margin-top:2px;color:#0f172a;word-break:break-all;${
              mono ? 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;' : 'font-weight:600;'
            }`,
          },
          displayVal
        )
      ),
      value
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn',
              style: 'padding:4px 9px;font-size:11.5px;flex-shrink:0;',
              onclick: () => copyText(displayVal, `Đã copy ${label}`),
            },
            'Copy'
          )
        : null
    )
  }

  function openCheckModal(item) {
    return new Promise((resolve) => {
      const doneTime = item.completed_at ? new Date(item.completed_at).toLocaleString('vi-VN') : '—'
      const accType = item.account_type ? item.account_type.toUpperCase() : 'ACC'
      const identifier = item.identifier || ''
      const secretOrPass = item.secret_ref || item.password || item.secret || ''
      const extraInfo = item.two_fa || item.totp || item.note || item.account_note || ''

      // Xác định radio mặc định: 'verified' | 'sot' | 'mat'
      let selectedChoice = 'verified'
      if (item.check_status === 'missing') {
        const noteLower = String(item.check_note || '').trim().toLowerCase()
        selectedChoice = noteLower.includes('mất') ? 'mat' : 'sot'
      }

      const choices = [
        { id: 'verified', label: 'Đã vote' },
        { id: 'sot', label: 'Sót vote' },
        { id: 'mat', label: 'Mất vote' },
      ]

      const radioInputs = []
      const choiceCards = []

      const syncChoiceUi = () => {
        choiceCards.forEach(({ id, card, radio }) => {
          const active = selectedChoice === id
          radio.checked = active
          const isError = id === 'sot' || id === 'mat'
          card.style.borderColor = active ? (isError ? '#dc2626' : '#16a34a') : '#cbd5e1'
          card.style.background = active ? (isError ? '#fef2f2' : '#f0fdf4') : '#ffffff'
          card.style.color = active ? (isError ? '#991b1b' : '#14532d') : '#334155'
          card.style.fontWeight = active ? '700' : '600'
        })
      }

      for (const c of choices) {
        const radio = h('input', {
          type: 'radio',
          name: `review_choice_${item.assignment_id}`,
          value: c.id,
          style: 'margin:0;cursor:pointer;',
          onchange: () => {
            selectedChoice = c.id
            syncChoiceUi()
          },
        })
        radioInputs.push(radio)

        const card = h(
          'label',
          {
            style:
              'flex:1;min-width:105px;display:flex;align-items:center;gap:7px;padding:9px 11px;border:1.5px solid #cbd5e1;border-radius:8px;cursor:pointer;font-size:13px;transition:all .15s;',
            onclick: () => {
              selectedChoice = c.id
              syncChoiceUi()
            },
          },
          radio,
          h('span', {}, c.label)
        )
        choiceCards.push({ id: c.id, card, radio })
      }
      syncChoiceUi()

      const allTextParts = [
        `Loại: ${accType}`,
        identifier ? `Tài khoản: ${identifier}` : '',
        secretOrPass ? `Mật khẩu / 2FA: ${secretOrPass}` : '',
        extraInfo ? `Thông tin thêm: ${extraInfo}` : '',
        item.voter_name ? `Người vote: ${item.voter_name}` : '',
      ].filter(Boolean)

      const copyAllBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          style: 'padding:5px 11px;font-size:12px;',
          onclick: () => copyText(allTextParts.join('\n'), 'Đã copy toàn bộ thông tin tài khoản'),
        },
        'Copy tất cả'
      )

      const close = (result) => {
        overlay.remove()
        resolve(result)
      }

      const overlay = h(
        'div',
        {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': 'Kiểm tra & Rà soát tài khoản',
          style:
            'position:fixed;inset:0;background:rgba(15,23,42,0.48);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9999;',
          onclick: (e) => {
            if (e.target === overlay) close(null)
          },
        },
        h(
          'div',
          {
            style:
              'background:#ffffff;border-radius:12px;max-width:460px;width:100%;padding:18px;box-shadow:0 20px 25px -5px rgba(0,0,0,0.2);display:flex;flex-direction:column;gap:12px;',
          },
          h(
            'div',
            { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' },
            h('div', { style: 'font-size:16px;font-weight:700;color:#0f172a;' }, 'Kiểm tra tài khoản vote'),
            h(
              'button',
              {
                type: 'button',
                style: 'border:none;background:transparent;font-size:18px;line-height:1;color:#64748b;cursor:pointer;',
                'aria-label': 'Đóng',
                onclick: () => close(null),
              },
              '✕'
            )
          ),
          h(
            'div',
            { style: 'font-size:12.5px;color:#475569;display:flex;flex-wrap:wrap;gap:8px;' },
            h('span', {}, `Thành viên: ${item.voter_name || '—'}`),
            item.subgroup_name ? h('span', {}, `• Nhóm: ${item.subgroup_name}`) : null,
            doneTime ? h('span', {}, `• Done: ${doneTime}`) : null
          ),
          h(
            'div',
            { style: 'display:flex;flex-direction:column;gap:7px;' },
            buildInfoRow(`Tài khoản (${accType})`, identifier, true),
            buildInfoRow('Mật khẩu / 2FA', secretOrPass, true),
            extraInfo ? buildInfoRow('Thông tin bổ sung', extraInfo, true) : null
          ),
          h('div', { style: 'display:flex;justify-content:flex-end;' }, copyAllBtn),
          h(
            'div',
            { style: 'border-top:1px solid #e2e8f0;padding-top:10px;' },
            h(
              'div',
              { style: 'font-size:12.5px;font-weight:700;color:#334155;margin-bottom:7px;' },
              'Kết quả kiểm tra:'
            ),
            h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' }, ...choiceCards.map((c) => c.card))
          ),
          h(
            'div',
            { style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:4px;' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                onclick: () => close(null),
              },
              'Đóng'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary',
                onclick: () => {
                  if (selectedChoice === 'verified') {
                    close({ status: 'verified', note: null, choice: 'verified' })
                  } else if (selectedChoice === 'sot') {
                    close({ status: 'missing', note: 'Sót vote', choice: 'sot' })
                  } else {
                    close({ status: 'missing', note: 'Mất vote', choice: 'mat' })
                  }
                },
              },
              'Xác nhận'
            )
          )
        )
      )

      document.body.append(overlay)
    })
  }

  async function handleOpenCheck(item) {
    const decision = await openCheckModal(item)
    if (!decision) return

    try {
      await rpcAuthed('review_vote_assignment', {
        p_assignment_id: item.assignment_id,
        p_status: decision.status,
        p_note: decision.note,
      })
      toast(
        decision.choice === 'verified'
          ? `Đã xác nhận vote hợp lệ: ${item.identifier}`
          : decision.choice === 'sot'
            ? `Đã đánh dấu "Sót vote" & trả acc về kho: ${item.identifier}`
            : `Đã đánh dấu "Mất vote": ${item.identifier}`,
        'ok'
      )
      await load()
    } catch (err) {
      toast(err.message, 'err')
    }
  }

  function renderTable() {
    if (!rows.length) {
      listWrap.replaceChildren(h('p', { class: 'notice' }, 'Không có lượt vote nào trong bộ lọc này.'))
      return
    }

    const tbody = h('tbody')
    for (const r of rows) {
      const doneTime = r.completed_at ? new Date(r.completed_at).toLocaleString('vi-VN') : ''
      const badgeColor =
        r.check_status === 'verified'
          ? '#15803d'
          : r.check_status === 'missing'
            ? '#b91c1c'
            : '#b45309'

      const checkBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary',
          style: 'padding:5px 12px;font-size:12.5px;font-weight:700;white-space:nowrap;',
          onclick: () => handleOpenCheck(r),
        },
        'Check'
      )

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, h('strong', {}, r.account_type?.toUpperCase()), ' ', r.identifier),
          h('td', {}, h('code', { style: 'font-size:12px;' }, r.secret_ref || '—')),
          h(
            'td',
            {},
            r.voter_name,
            r.subgroup_name ? h('div', { style: 'font-size:11px; color:var(--muted);' }, r.subgroup_name) : ''
          ),
          h('td', { style: 'font-size:12px;' }, doneTime),
          h(
            'td',
            {},
            h(
              'span',
              { style: `font-weight:700; color:${badgeColor}; font-size:12px;` },
              STATUS_LABELS[r.check_status] || r.check_status
            ),
            r.checked_by_name
              ? h('div', { style: 'font-size:11px; color:var(--muted);' }, `Bởi: ${r.checked_by_name}`)
              : '',
            r.check_note
              ? h('div', { style: 'font-size:11px; color:#b91c1c; font-weight:600;' }, r.check_note)
              : ''
          ),
          h('td', {}, checkBtn)
        )
      )
    }

    listWrap.replaceChildren(
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'table' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              ...['Tài khoản', 'Mật khẩu / 2FA', 'Người vote', 'Giờ Done', 'Trạng thái Check', 'Thao tác'].map(
                (t) => h('th', {}, t)
              )
            )
          ),
          tbody
        )
      )
    )
  }

  async function load() {
    const my = ++seq
    try {
      const data = await rpcAuthed('get_subgroup_review_queue', {
        p_status: filterStatus,
        p_kpi_date: selectedDate,
        p_sample_pct: 100, // xóa dòng này nếu muốn giữ mẫu 20%
      })
      if (!alive || my !== seq) return
      rows = data || []
      statusLine.textContent = `Ngày ${selectedDate} — Hiển thị ${rows.length} lượt vote.`
      statusLine.className = 'notice'
      renderTable()
    } catch (err) {
      if (!alive || my !== seq) return
      statusLine.textContent = err.message
      statusLine.className = 'notice notice-err'
    }
  }

  // Gom các thay đổi realtime liên tiếp và rải đều thời điểm tải lại
  const unsubRealtime = onBoardChanged(() => {
    clearTimeout(rt)
    rt = setTimeout(() => alive && load(), 1000 + Math.random() * 4000)
  }, ['assignments'])

  load()
  const timer = setInterval(() => {
    if (!document.hidden) load()
  }, 60_000)

  return () => {
    alive = false
    clearInterval(timer)
    clearTimeout(rt)
    unsubRealtime()
  }
}
