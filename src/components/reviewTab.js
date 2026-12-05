import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'

const STATUS_LABELS = {
  pending: 'Chưa check',
  verified: 'Đã check',
  missing: 'Sót / Mất vote',
}

export function renderReviewTab(container, user) {
  let alive = true
  let filterStatus = 'pending'
  let rows = []

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải danh sách vote cần rà soát…')
  const listWrap = h('div')

  const filterSelect = h(
    'select',
    {
      class: 'input',
      style: 'max-width: 210px;',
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

  const refreshBtn = h('button', { class: 'btn', onclick: () => load() }, 'Làm mới')

  const wrap = h(
    'div',
    { class: 'team-dash-card' },
    h(
      'div',
      { class: 'team-dash-header' },
      h(
        'div',
        {},
        h('h3', {}, `Rà soát vote — ${user.subgroup_name || user.team_name || 'Toàn hệ thống'}`),
        h(
          'p',
          { style: 'margin:4px 0 0; font-size:13px; color:var(--muted);' },
          'Đăng nhập kiểm tra lại các tài khoản vừa được thành viên trong nhóm bấm Done, sau đó bấm Tick Check để cập nhật cho Leader.'
        )
      ),
      h('div', { style: 'display:flex; gap:8px; align-items:center;' }, filterSelect, refreshBtn)
    ),
    statusLine,
    listWrap
  )
  container.append(wrap)

  function openMissingReasonPopup(item) {
    return new Promise((resolve) => {
      const reasons = ['Sót vote', 'Vote cho người khác']
      let selectedReason = reasons.includes(item.check_note) ? item.check_note : 'Sót vote'
      const optionButtons = []

      const syncStyles = () => {
        optionButtons.forEach(({ btn, label, dot }) => {
          const active = selectedReason === label
          btn.style.borderColor = active ? '#dc2626' : '#cbd5e1'
          btn.style.background = active ? '#fef2f2' : '#ffffff'
          btn.style.color = active ? '#991b1b' : '#0f172a'
          btn.style.fontWeight = active ? '700' : '500'
          dot.textContent = active ? '●' : '○'
          dot.style.color = active ? '#dc2626' : '#94a3b8'
        })
      }

      for (const label of reasons) {
        const dot = h('span', { style: 'font-size:14px; line-height:1;' }, '○')
        const btn = h(
          'button',
          {
            type: 'button',
            style:
              'width:100%; text-align:left; padding:10px 12px; border:1.5px solid #cbd5e1; border-radius:8px; background:#ffffff; font-size:14px; cursor:pointer; display:flex; align-items:center; gap:10px;',
            onclick: () => {
              selectedReason = label
              syncStyles()
            },
          },
          dot,
          h('span', {}, label)
        )
        optionButtons.push({ btn, label, dot })
      }
      syncStyles()

      const close = (result) => {
        overlay.remove()
        resolve(result)
      }

      const overlay = h(
        'div',
        {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': 'Chọn nhãn đánh dấu lỗi',
          style:
            'position:fixed; inset:0; background:rgba(15,23,42,0.45); display:flex; align-items:center; justify-content:center; padding:16px; z-index:9999;',
          onclick: (e) => {
            if (e.target === overlay) close(null)
          },
        },
        h(
          'div',
          {
            style:
              'background:#ffffff; border-radius:12px; max-width:360px; width:100%; padding:18px; box-shadow:0 20px 25px -5px rgba(0,0,0,0.18); display:flex; flex-direction:column; gap:12px;',
          },
          h('div', { style: 'font-size:16px; font-weight:700; color:#0f172a;' }, 'Đánh dấu lỗi lượt vote'),
          h(
            'div',
            { style: 'font-size:13px; color:#475569;' },
            `Tài khoản: ${item.identifier || '—'} (${item.voter_name || '—'})`
          ),
          h(
            'div',
            { style: 'display:flex; flex-direction:column; gap:8px;' },
            ...optionButtons.map((o) => o.btn)
          ),
          h(
            'div',
            { style: 'display:flex; justify-content:flex-end; gap:8px; margin-top:4px;' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                onclick: () => close(null),
              },
              'Hủy'
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                style: 'background:#dc2626; color:#fff; border-color:#dc2626;',
                onclick: () => close(selectedReason),
              },
              'Xác nhận'
            )
          )
        )
      )

      document.body.append(overlay)
    })
  }

  async function handleCheck(item, newStatus) {
    let note = null
    if (newStatus === 'missing') {
      note = await openMissingReasonPopup(item)
      if (note === null) return
    }
    try {
      await rpcAuthed('review_vote_assignment', {
        p_assignment_id: item.assignment_id,
        p_status: newStatus,
        p_note: note,
      })
      toast(
        newStatus === 'verified'
          ? `Đã check: ${item.identifier}`
          : note === 'Sót vote'
            ? `Đã đánh dấu "Sót vote" & đưa acc về sẵn sàng: ${item.identifier}`
            : `Đã đánh dấu "${note}" (giữ nguyên cooldown): ${item.identifier}`,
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
      const isAlreadySot = r.check_status === 'missing' && (r.check_note || '').trim().toLowerCase() === 'sót vote'
      const badgeColor =
        r.check_status === 'verified'
          ? '#15803d'
          : r.check_status === 'missing'
            ? '#b91c1c'
            : '#b45309'

      const copyBtn = h(
        'button',
        {
          class: 'btn',
          style: 'padding:4px 8px; font-size:12px;',
          onclick: () => {
            navigator.clipboard?.writeText(`${r.identifier}${r.secret_ref ? ' | ' + r.secret_ref : ''}`)
            toast('Đã sao chép thông tin acc', 'ok')
          },
        },
        'Copy'
      )

      const actions = h(
        'div',
        { style: 'display:flex; gap:6px; align-items:center;' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            title: 'Đã check',
            'aria-label': 'Đã check',
            style:
              'background:#16a34a; color:#fff; border-color:#16a34a; width:32px; height:32px; padding:0; display:inline-flex; align-items:center; justify-content:center; font-size:15px; font-weight:700;',
            disabled: r.check_status === 'verified',
            onclick: () => handleCheck(r, 'verified'),
          },
          '✓'
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            title: isAlreadySot ? 'Acc đã được chuyển về sẵn sàng do Sót vote' : 'Đánh dấu Sót vote / Vote cho người khác',
            'aria-label': 'Đánh dấu Sót vote / Vote cho người khác',
            style:
              'background:#dc2626; color:#fff; border-color:#dc2626; width:32px; height:32px; padding:0; display:inline-flex; align-items:center; justify-content:center; font-size:14px; font-weight:700;',
            disabled: isAlreadySot,
            onclick: () => handleCheck(r, 'missing'),
          },
          '✕'
        )
      )

      tbody.append(
        h(
          'tr',
          {},
          h('td', {}, h('strong', {}, r.account_type?.toUpperCase()), ' ', r.identifier, ' ', copyBtn),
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
            r.checked_by_name ? h('div', { style: 'font-size:11px; color:var(--muted);' }, `Bởi: ${r.checked_by_name}`) : '',
            r.check_note ? h('div', { style: 'font-size:11px; color:#b91c1c; font-weight:600;' }, r.check_note) : ''
          ),
          h('td', {}, actions)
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
              ...['Tài khoản', 'Mật khẩu / 2FA', 'Người vote', 'Giờ Done', 'Trạng thái Check', 'Thao tác'].map((t) =>
                h('th', {}, t)
              )
            )
          ),
          tbody
        )
      )
    )
  }

  async function load() {
    try {
      const data = await rpcAuthed('get_subgroup_review_queue', {
        p_status: filterStatus,
      })
      if (!alive) return
      rows = data || []
      statusLine.textContent = `Hiển thị ${rows.length} lượt vote.`
      statusLine.className = 'notice'
      renderTable()
    } catch (err) {
      if (!alive) return
      statusLine.textContent = err.message
      statusLine.className = 'notice notice-err'
    }
  }

  const unsubRealtime = onBoardChanged(
    () => {
      if (alive) load()
    },
    ['assignments', 'accounts', 'users', 'subgroups']
  )

  load()
  const timer = setInterval(load, 30_000)
  return () => {
    alive = false
    clearInterval(timer)
    unsubRealtime()
  }
}
