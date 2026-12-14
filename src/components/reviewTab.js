import { h } from '../utils/dom.js'
import { rpcAuthed } from '../services/api.js'
import { onBoardChanged } from '../services/realtime.js'
import { toast } from './toast.js'
import { normalizeSecretInput, generateTOTP } from '../utils/totp.js'

const PAGE_SIZE = 30
const VN_OFFSET_MS = 7 * 3600_000
const DAY_MS = 86_400_000

const STATUS_LABELS = {
  pending: 'Chưa check',
  verified: 'Đã check',
  missing: 'Sót / Mất vote',
}

function getVnDateString(offsetDays = 0) {
  return new Date(Date.now() + VN_OFFSET_MS + offsetDays * DAY_MS).toISOString().slice(0, 10)
}

function formatViShortDate(isoDate) {
  if (!isoDate) return ''
  const [, m, d] = String(isoDate).split('-')
  return d && m ? `${d}/${m}` : isoDate
}

function getCooldownUntil(row) {
  const raw =
    row?.available_at ??
    row?.account_available_at ??
    row?.cooldown_until ??
    row?.cooldown_ends_at ??
    null
  if (!raw) return null
  const ts = new Date(raw).getTime()
  return Number.isNaN(ts) ? null : ts
}

function isAccountInCooldown(row) {
  const accStatus = String(
    row?.account_status ?? row?.status_account ?? row?.acc_status ?? ''
  ).toLowerCase()
  if (['locked', 'disabled', 'error', 'checkpoint', 'off'].includes(accStatus)) {
    return false
  }
  const untilMs = getCooldownUntil(row)
  return untilMs === null || untilMs > Date.now()
}

function sortReviewRows(list, sortBy) {
  const arr = [...(list || [])]
  const getTime = (item) => {
    const t = item?.completed_at ? new Date(item.completed_at).getTime() : 0
    return Number.isNaN(t) ? 0 : t
  }

  if (sortBy === 'oldest') {
    return arr.sort((a, b) => getTime(a) - getTime(b))
  }

  if (sortBy === 'member') {
    return arr.sort((a, b) => {
      const nameA = String(a.voter_name || '').trim()
      const nameB = String(b.voter_name || '').trim()
      const keyA = String(a.voter_id || nameA)
      const keyB = String(b.voter_id || nameB)

      if (keyA !== keyB) {
        const byName = nameA.localeCompare(nameB, 'vi', { sensitivity: 'base' })
        if (byName !== 0) return byName
        return keyA.localeCompare(keyB)
      }
      return getTime(b) - getTime(a)
    })
  }

  return arr.sort((a, b) => getTime(b) - getTime(a))
}

export function renderReviewTab(container, user) {
  let alive = true
  let filterStatus = 'pending'
  let sortBy = 'newest'
  let selectedDate = getVnDateString(0)
  let page = 1
  let rawRows = []
  let sortedCache = []
  let sortDirty = true
  let seq = 0
  let reviewInFlight = null
  let pendingReviewLoad = false
  let rtTimer = null
  let pollTimer = null
  let activeModalClose = null

  const todayStr = getVnDateString(0)
  const yesterdayStr = getVnDateString(-1)

  const statusLine = h('p', { class: 'notice', role: 'status' }, 'Đang tải danh sách vote cần rà soát…')
  const listWrap = h('div')
  const pagerWrap = h('div')

  const dateInput = h('input', {
    type: 'date',
    class: 'input',
    value: selectedDate,
    'aria-label': 'Chọn ngày rà soát',
    style: 'max-width: 155px;',
    onchange: (e) => {
      if (!e.target.value) return
      selectedDate = e.target.value
      page = 1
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
        page = 1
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
        page = 1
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

    const activeStyle = 'background:#0f172a;color:#fff;border-color:#0f172a;font-weight:700;'
    todayBtn.style.cssText = selectedDate === curToday ? activeStyle : ''
    yesterdayBtn.style.cssText = selectedDate === curYesterday ? activeStyle : ''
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
        page = 1
        load()
      },
    },
    h('option', { value: 'pending', selected: true }, 'Chưa check'),
    h('option', { value: 'verified' }, 'Đã check'),
    h('option', { value: 'missing' }, 'Sót / Mất vote')
  )

  const sortSelect = h(
    'select',
    {
      class: 'input',
      style: 'max-width: 210px;',
      'aria-label': 'Sắp xếp danh sách rà soát',
      onchange: (e) => {
        sortBy = e.target.value
        sortDirty = true
        page = 1
        renderTable()
      },
    },
    h('option', { value: 'newest', selected: true }, 'Mới nhất'),
    h('option', { value: 'oldest' }, 'Cũ nhất'),
    h('option', { value: 'member' }, 'Sắp xếp theo member')
  )

  const refreshBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: () => {
        page = 1
        load()
      },
    },
    'Làm mới'
  )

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
        sortSelect,
        refreshBtn
      )
    ),
    statusLine,
    listWrap,
    pagerWrap
  )
  container.append(wrap)

  function getActiveCooldownRows() {
    return rawRows.filter(isAccountInCooldown)
  }

  function getSortedRows() {
    if (!sortDirty) return sortedCache
    sortedCache = sortReviewRows(getActiveCooldownRows(), sortBy)
    sortDirty = false
    return sortedCache
  }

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
    if (activeModalClose) activeModalClose(null)

    return new Promise((resolve) => {
      const doneTime = item.completed_at ? new Date(item.completed_at).toLocaleString('vi-VN') : '—'
      const accType = item.account_type ? item.account_type.toUpperCase() : 'ACC'
      const identifier = item.identifier || ''
      const secretOrPass = item.secret_ref || item.password || item.secret || ''
      const extraInfo = item.two_fa || item.totp || item.note || item.account_note || ''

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

      const choiceCards = choices.map((c) => {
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
        return { id: c.id, card, radio }
      })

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
      syncChoiceUi()

      const allText = [
        `Loại: ${accType}`,
        identifier ? `Tài khoản: ${identifier}` : '',
        secretOrPass ? `Mật khẩu / 2FA: ${secretOrPass}` : '',
        extraInfo ? `Thông tin thêm: ${extraInfo}` : '',
        item.voter_name ? `Người vote: ${item.voter_name}` : '',
      ]
        .filter(Boolean)
        .join('\n')

      const rawSecret = item.totp_secret || (extraInfo && !secretOrPass ? extraInfo : '') || ''
      const initialSecret = normalizeSecretInput(rawSecret)
      let expanded2FA = Boolean(initialSecret)
      let isEditingSecret = !initialSecret

      const secretInput = h('input', {
        class: 'input',
        type: 'text',
        value: initialSecret,
        placeholder: 'Dán Secret 2FA (hoặc otpauth://)…',
        autocomplete: 'off',
        style:
          'flex:1;min-width:0;height:30px;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:0 8px;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:6px;',
      })

      const otpCodeEl = h(
        'strong',
        {
          style:
            'font-size:15px;letter-spacing:2px;font-variant-numeric:tabular-nums;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#0f172a;',
        },
        '------'
      )

      const otpSecEl = h(
        'span',
        { style: 'font-size:12px;font-variant-numeric:tabular-nums;color:#64748b;' },
        ''
      )

      async function refreshOtp() {
        if (!expanded2FA) return
        const clean = normalizeSecretInput(secretInput.value)
        if (!clean) {
          otpCodeEl.textContent = '------'
          otpSecEl.textContent = ''
          return
        }
        try {
          const { code, remaining } = await generateTOTP(clean)
          otpCodeEl.textContent = code
          if (code === '------') {
            otpSecEl.style.color = '#dc2626'
            otpSecEl.textContent = 'Key lỗi'
          } else {
            otpSecEl.style.color = remaining <= 5 ? '#dc2626' : '#64748b'
            otpSecEl.textContent = `(${remaining}s)`
          }
        } catch {
          otpCodeEl.textContent = '------'
          otpSecEl.style.color = '#dc2626'
          otpSecEl.textContent = 'Lỗi'
        }
      }

      secretInput.addEventListener('input', refreshOtp)

      const inputRow = h(
        'div',
        { style: `display:${isEditingSecret ? 'flex' : 'none'};align-items:center;gap:6px;` },
        secretInput,
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            style: 'padding:4px 9px;font-size:11.5px;',
            onclick: () => {
              secretInput.value = ''
              otpCodeEl.textContent = '------'
              otpSecEl.textContent = ''
              secretInput.focus()
            },
          },
          'Xóa'
        )
      )

      const editKeyBtn = h(
        'button',
        {
          class: 'btn',
          type: 'button',
          title: 'Sửa Secret Key 2FA',
          style: 'padding:4px 9px;font-size:11.5px;',
          onclick: () => {
            isEditingSecret = !isEditingSecret
            inputRow.style.display = isEditingSecret ? 'flex' : 'none'
            editKeyBtn.textContent = isEditingSecret ? 'Ẩn key' : 'Sửa key'
            if (isEditingSecret) secretInput.focus()
          },
        },
        isEditingSecret ? 'Ẩn key' : 'Sửa key'
      )

      const copyOtpBtn = h(
        'button',
        {
          class: 'btn',
          type: 'button',
          style: 'padding:4px 9px;font-size:11.5px;',
          onclick: () => {
            const code = otpCodeEl.textContent
            if (!/^\d{6,}$/.test(code)) {
              toast('Chưa có mã 2FA hợp lệ', 'err')
              return
            }
            copyText(code, `Đã copy mã ${code}`)
            copyOtpBtn.textContent = 'Đã chép'
            setTimeout(() => {
              if (copyOtpBtn.isConnected) copyOtpBtn.textContent = 'Copy'
            }, 1500)
          },
        },
        'Copy'
      )

      const panel2FA = h(
        'div',
        {
          style: `display:${expanded2FA ? 'flex' : 'none'};flex-direction:column;gap:7px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;`,
        },
        inputRow,
        h(
          'div',
          { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;' },
          h(
            'div',
            { style: 'display:flex;align-items:center;gap:6px;' },
            otpCodeEl,
            otpSecEl,
            h(
              'button',
              {
                class: 'btn',
                type: 'button',
                title: 'Làm mới mã 2FA ngay',
                style: 'padding:3px 7px;font-size:12px;line-height:1.2;',
                onclick: async () => {
                  await refreshOtp()
                  if (/^\d{6,}$/.test(otpCodeEl.textContent)) toast('Đã làm mới mã 2FA', 'ok')
                },
              },
              '↻'
            )
          ),
          h('div', { style: 'display:flex;align-items:center;gap:6px;' }, editKeyBtn, copyOtpBtn)
        )
      )

      let otpTimer = null
      const stopOtpTimer = () => {
        if (otpTimer) {
          clearInterval(otpTimer)
          otpTimer = null
        }
      }
      const startOtpTimer = () => {
        stopOtpTimer()
        refreshOtp()
        otpTimer = setInterval(() => {
          if (!document.hidden && expanded2FA) refreshOtp()
        }, 1000)
      }

      const toggle2FABtn = h(
        'button',
        {
          class: 'btn',
          type: 'button',
          style: 'padding:4px 10px;font-size:12px;',
          onclick: () => {
            expanded2FA = !expanded2FA
            panel2FA.style.display = expanded2FA ? 'flex' : 'none'
            toggle2FABtn.textContent = expanded2FA ? '🔐 2FA ▴' : '🔐 2FA ▾'
            if (expanded2FA) {
              startOtpTimer()
              if (isEditingSecret && !secretInput.value.trim()) secretInput.focus()
            } else {
              stopOtpTimer()
            }
          },
        },
        expanded2FA ? '🔐 2FA ▴' : '🔐 2FA ▾'
      )

      if (expanded2FA) startOtpTimer()

      const close = (result) => {
        stopOtpTimer()
        overlay.remove()
        if (activeModalClose === close) activeModalClose = null
        resolve(result)
      }
      activeModalClose = close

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
          h(
            'div',
            { style: 'display:flex;justify-content:flex-end;gap:6px;align-items:center;flex-wrap:wrap;' },
            toggle2FABtn,
            h(
              'button',
              {
                type: 'button',
                class: 'btn',
                style: 'padding:5px 11px;font-size:12px;',
                onclick: () => copyText(allText, 'Đã copy toàn bộ thông tin tài khoản'),
              },
              'Copy tất cả'
            )
          ),
          panel2FA,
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
            h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'Đóng'),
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
    if (!decision || !alive) return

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

  function renderPager(totalItems, totalPages) {
    if (totalItems <= PAGE_SIZE) {
      pagerWrap.replaceChildren()
      return
    }

    pagerWrap.replaceChildren(
      h(
        'div',
        {
          style:
            'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:12.5px;',
        },
        h('span', { class: 'muted' }, `Hiển thị tối đa ${PAGE_SIZE} acc / trang • Tổng ${totalItems} acc`),
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:8px;' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              disabled: page <= 1,
              onclick: () => {
                if (page <= 1) return
                page -= 1
                renderTable()
              },
            },
            '« Trước'
          ),
          h('strong', {}, `Trang ${page} / ${totalPages}`),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-sm',
              disabled: page >= totalPages,
              onclick: () => {
                if (page >= totalPages) return
                page += 1
                renderTable()
              },
            },
            'Sau »'
          )
        )
      )
    )
  }

  function renderTable() {
    const sortedRows = getSortedRows()
    statusLine.textContent = `Ngày ${selectedDate} — Tổng ${sortedRows.length} lượt vote đang cooldown (${PAGE_SIZE} acc / trang).`
    statusLine.className = 'notice'

    if (!sortedRows.length) {
      listWrap.replaceChildren(
        h('p', { class: 'notice' }, 'Không có lượt vote nào đang trong thời gian cooldown.')
      )
      pagerWrap.replaceChildren()
      return
    }

    const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE))
    if (page > totalPages) page = totalPages

    const startIdx = (page - 1) * PAGE_SIZE
    const pageRows = sortedRows.slice(startIdx, startIdx + PAGE_SIZE)
    const tbody = h('tbody')

    for (const r of pageRows) {
      const doneTime = r.completed_at ? new Date(r.completed_at).toLocaleString('vi-VN') : ''
      const badgeColor =
        r.check_status === 'verified'
          ? '#15803d'
          : r.check_status === 'missing'
            ? '#b91c1c'
            : '#b45309'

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
          h(
            'td',
            {},
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary',
                style: 'padding:5px 12px;font-size:12.5px;font-weight:700;white-space:nowrap;',
                onclick: () => handleOpenCheck(r),
              },
              'Check'
            )
          )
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

    renderPager(sortedRows.length, totalPages)
  }

  function schedulePoll() {
    clearInterval(pollTimer)
    pollTimer = setInterval(() => {
      if (alive && !document.hidden) load()
    }, 120_000)
  }

  async function loadOnce(my) {
    const reqStatus = filterStatus
    const reqDate = selectedDate
    try {
      const data = await rpcAuthed('get_subgroup_review_queue', {
        p_status: reqStatus,
        p_kpi_date: reqDate,
        p_sample_pct: 10,
      })
      if (!alive || my !== seq || pendingReviewLoad) return
      if (reqStatus !== filterStatus || reqDate !== selectedDate) return
      rawRows = Array.isArray(data) ? data : []
      sortDirty = true
      renderTable()
    } catch (err) {
      if (!alive || my !== seq || pendingReviewLoad) return
      statusLine.textContent = err.message
      statusLine.className = 'notice notice-err'
    }
  }

  function load() {
    if (!alive) return Promise.resolve()
    schedulePoll()

    if (reviewInFlight) {
      pendingReviewLoad = true
      return reviewInFlight
    }

    reviewInFlight = (async () => {
      do {
        pendingReviewLoad = false
        await loadOnce(++seq)
      } while (alive && pendingReviewLoad)
    })().finally(() => {
      reviewInFlight = null
    })

    return reviewInFlight
  }

  const unsubRealtime = onBoardChanged(() => {
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => {
      if (alive && !document.hidden) load()
    }, 4000 + Math.random() * 5000)
  }, ['assignments'])

  load()

  const cooldownWatchTimer = setInterval(() => {
    if (!alive || document.hidden || !rawRows.length) return
    const activeCount = getActiveCooldownRows().length
    if (activeCount !== sortedCache.length) {
      sortDirty = true
      renderTable()
    }
  }, 5000)

  return () => {
    alive = false
    if (activeModalClose) activeModalClose(null)
    clearInterval(pollTimer)
    clearInterval(cooldownWatchTimer)
    clearTimeout(rtTimer)
    unsubRealtime()
  }
}