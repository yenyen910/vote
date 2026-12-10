import { h } from '../utils/dom.js'
import { copyText } from '../utils/clipboard.js'
import { generateTOTP } from '../utils/totp.js'
import { typeBadge } from './badges.js'
import { toast } from './toast.js'
import { openDialog } from './dialog.js'

const MASK = '••••••'

function normalizeSecretInput(val) {
  const raw = String(val || '').trim()
  if (!raw) return ''
  const match = raw.match(/[?&]secret=([A-Za-z2-7]+)/i)
  const candidate = match ? match[1] : raw
  return candidate.toUpperCase().replace(/[^A-Z2-7]/g, '')
}

function copyBtn(value, what) {
  const btn = h('button', {
    class: 'btn btn-outline btn-xs',
    type: 'button',
    onclick: async () => {
      const ok = await copyText(value)
      toast(ok ? `Đã sao chép ${what}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) { btn.textContent = 'Đã chép'; setTimeout(() => (btn.textContent = 'Copy'), 1500) }
    },
  }, 'Copy')
  return btn
}

function getUserLabel(user) {
  const record = Array.isArray(user) ? user[0] : user
  if (!record || typeof record !== 'object') return ''
  const nested = record.users || record.user || record.reporter || record.member || record
  const profile = Array.isArray(nested) ? nested[0] : nested
  if (!profile || typeof profile !== 'object') return ''
  return String(
    profile.name ||
    profile.full_name ||
    profile.code ||
    profile.user_code ||
    profile.member_code ||
    '',
  ).trim()
}

function getLatestErrorAssignment(item) {
  const assignments = [
    ...(Array.isArray(item?.assignments) ? item.assignments : []),
    ...(Array.isArray(item?.records) ? item.records : []),
  ].filter((assignment) => String(assignment?.status || '').toLowerCase() === 'error')

  if (!assignments.length) return null

  const timestamped = assignments
    .map((assignment) => ({
      assignment,
      time: Date.parse(
        assignment?.error_reported_at ||
        assignment?.reported_at ||
        assignment?.event_at ||
        assignment?.created_at ||
        assignment?.checked_at ||
        '',
      ),
    }))
    .filter(({ time }) => Number.isFinite(time))

  if (!timestamped.length) return assignments[assignments.length - 1]
  return timestamped.reduce((latest, candidate) => candidate.time > latest.time ? candidate : latest).assignment
}

function getErrorReporterLabel(item) {
  const reporter = item?.error_reported_by
  const latestError = getLatestErrorAssignment(item)
  const labels = [
    item?.error_reported_by_name,
    item?.error_reported_by_code,
    getUserLabel(reporter),
    latestError?.reporter_name,
    latestError?.member_name,
    latestError?.user_name,
    latestError?.reporter_code,
    latestError?.member_code,
    latestError?.user_code,
    getUserLabel(latestError?.error_reported_by),
    getUserLabel(latestError?.reporter),
    getUserLabel(latestError?.user),
    getUserLabel(latestError?.member),
  ]
  return labels.find((label) => typeof label === 'string' && label.trim()) || 'Thành viên'
}

// Thẻ gọn: hỗ trợ kho chung, cá nhân sẵn sàng, cá nhân đang đếm ngược + 2FA TOTP
export function accountCard(
  item,
  {
    busy,
    disableDone = false,
    onDone,
    onReportError,
    onDelete,
    cooldownText,
    showDirectedStatus = false,
    allowReportAllTypes = false,
    reportErrorLabel = '⚠ Lỗi',
  },
) {
  const isAlias = item.type === 'alias'
  const isLocked = Boolean(item.is_locked || String(item.status || '').toLowerCase() === 'locked')
  const badge = item.type
    ? (isAlias ? h('span', { class: 'badge' }, 'Cá nhân') : typeBadge(item.type))
    : h('span', { class: 'badge' }, 'Cá nhân')

  const rows = []

  if (item.identifier) {
    rows.push(
      h('div', { class: 'line' },
        badge,
        h('span', { class: 'val', title: item.identifier }, item.identifier),
        showDirectedStatus
          ? h(
              'span',
              {
                class: `badge ${isLocked ? 'badge-locked' : 'badge-ready'}`,
                style: isLocked
                  ? 'padding:2px 8px;border-radius:999px;background:#fee2e2;color:#b91c1c;font-size:12px;font-weight:700;'
                  : 'padding:2px 8px;border-radius:999px;background:#dcfce7;color:#166534;font-size:12px;font-weight:700;',
              },
              isLocked ? 'Tạm khóa' : 'Sẵn sàng',
            )
          : null,
        copyBtn(item.identifier, isAlias ? 'tên gợi nhớ' : 'tài khoản')),
    )
  }

  if (showDirectedStatus && isLocked) {
    rows.push(
      h(
        'div',
        {
          class: 'lock-meta',
          style: 'font-size:12px;color:#b91c1c;margin-top:4px;line-height:1.4;',
        },
        h('div', {}, h('strong', {}, 'Báo bởi: '), getErrorReporterLabel(item)),
        h('div', {}, h('strong', {}, 'Lý do: '), item.error_reason || item.error_code || 'Không có lý do'),
      ),
    )
  }

  if (item.secret_ref) {
    let shown = false
    const text = h('span', { class: 'val' }, MASK)
    const toggle = h('button', {
      class: 'btn btn-ghost btn-xs', type: 'button',
      onclick: () => { shown = !shown; text.textContent = shown ? item.secret_ref : MASK; toggle.textContent = shown ? 'Ẩn' : 'Hiện' },
    }, 'Hiện')
    rows.push(
      h('div', { class: 'line' },
        rows.length === 0 ? badge : null,
        h('span', { class: 'lbl', title: 'Mật khẩu / ref' }, 'MK'),
        text,
        toggle,
        copyBtn(item.secret_ref, 'mật khẩu')),
    )
  }

  // --- Khối 2FA TOTP ---
  const initialSecret = normalizeSecretInput(item.totp_secret || '')
  const hasSavedSecret = Boolean(initialSecret)
  let expanded2FA = hasSavedSecret
  let isEditingSecret = !hasSavedSecret

  const secretInput = h('input', {
    class: 'input',
    type: 'text',
    value: initialSecret,
    placeholder: 'Dán Secret 2FA (hoặc otpauth://)…',
    autocomplete: 'off',
    style: 'flex:1;min-width:0;height:30px;font-size:12px;font-family:monospace;padding:0 8px;',
  })

  const otpCodeEl = h('strong', {
    style: 'font-size:15px;letter-spacing:2px;font-variant-numeric:tabular-nums;font-family:monospace;',
  }, '------')

  const otpSecEl = h('span', {
    class: 'box-meta',
    style: 'font-size:12px;font-variant-numeric:tabular-nums;',
  }, '')

  const refreshOtpBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    title: 'Làm mới mã 2FA',
    style: 'padding:0 6px;font-size:13px;line-height:1;',
    onclick: async () => {
      refreshOtpBtn.disabled = true
      try {
        await refreshOtp()
        if (/^\d{6,}$/.test(otpCodeEl.textContent)) {
          toast('Đã làm mới mã 2FA', 'ok')
        }
      } finally {
        refreshOtpBtn.disabled = false
      }
    },
  }, '↻')

  const copyOtpBtn = h('button', {
    class: 'btn btn-outline btn-xs',
    type: 'button',
    onclick: async () => {
      const code = otpCodeEl.textContent
      if (!/^\d{6,}$/.test(code)) {
        toast('Chưa có mã 2FA hợp lệ', 'err')
        return
      }
      const ok = await copyText(code)
      toast(ok ? `Đã sao chép mã ${code}` : 'Không sao chép được', ok ? 'ok' : 'err')
      if (ok) {
        copyOtpBtn.textContent = 'Đã chép'
        setTimeout(() => (copyOtpBtn.textContent = 'Copy'), 1500)
      }
    },
  }, 'Copy')

  const clearOtpBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    onclick: () => {
      secretInput.value = ''
      otpCodeEl.textContent = '------'
      otpSecEl.textContent = ''
      otpSecEl.style.color = ''
      secretInput.focus()
    },
  }, 'Xóa')

  const editKeyBtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
    title: 'Sửa Secret Key 2FA',
    style: 'font-size:11px;',
    onclick: () => {
      isEditingSecret = !isEditingSecret
      inputRow.style.display = isEditingSecret ? 'flex' : 'none'
      editKeyBtn.textContent = isEditingSecret ? 'Ẩn key' : 'Sửa key'
      if (isEditingSecret) secretInput.focus()
    },
  }, isEditingSecret ? 'Ẩn key' : 'Sửa key')

  const inputRow = h('div', {
    style: `display:${isEditingSecret ? 'flex' : 'none'};align-items:center;gap:6px;`,
  }, secretInput, clearOtpBtn)

  let cardEl = null
  let refreshingOtp = false

  async function refreshOtp() {
    if (cardEl && !cardEl.isConnected) {
      stopOtpTimer()
      return
    }
    if (!expanded2FA || refreshingOtp) return
    const clean = normalizeSecretInput(secretInput.value)
    if (!clean) {
      otpCodeEl.textContent = '------'
      otpSecEl.textContent = ''
      otpSecEl.style.color = ''
      return
    }

    refreshingOtp = true
    try {
      const { code, remaining } = await generateTOTP(clean)
      otpCodeEl.textContent = code
      if (code === '------') {
        otpSecEl.style.color = ''
        otpSecEl.textContent = 'Key lỗi'
      } else {
        otpSecEl.style.color = remaining <= 5 ? '#dc2626' : ''
        otpSecEl.textContent = `(${remaining}s)`
      }
    } catch {
      otpCodeEl.textContent = '------'
      otpSecEl.style.color = ''
      otpSecEl.textContent = 'Lỗi'
    } finally {
      refreshingOtp = false
    }
  }

  secretInput.addEventListener('input', refreshOtp)

  let otpTimer = null
  function stopOtpTimer() {
    if (otpTimer) {
      clearInterval(otpTimer)
      otpTimer = null
    }
  }
  function startOtpTimer() {
    stopOtpTimer()
    refreshOtp()
    otpTimer = setInterval(refreshOtp, 1000)
  }

  const panel2FA = h('div', {
    style: `display:${expanded2FA ? 'flex' : 'none'};flex-direction:column;gap:6px;margin-top:6px;padding:8px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;`,
  },
    inputRow,
    h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' },
      h('div', { style: 'display:flex;align-items:center;gap:6px;' }, otpCodeEl, otpSecEl, refreshOtpBtn),
      h('div', { style: 'display:flex;align-items:center;gap:4px;' }, editKeyBtn, copyOtpBtn),
    ),
  )

  const toggle2FABtn = h('button', {
    class: 'btn btn-ghost btn-xs',
    type: 'button',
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
  }, expanded2FA ? '🔐 2FA ▴' : '🔐 2FA ▾')

  rows.push(
    h('div', { class: 'line', style: 'justify-content:flex-end;' }, toggle2FABtn),
    panel2FA,
  )

  if (expanded2FA) {
    startOtpTimer()
  }

  function getValidSecretToSave() {
    const clean = normalizeSecretInput(secretInput.value)
    return clean || null
  }

  const isCooling = Boolean(cooldownText)
  const canReportError =
    (allowReportAllTypes || item.type === 'gmail') &&
    typeof onReportError === 'function' &&
    !isCooling &&
    !isLocked

  function openReportErrorDialog() {
    const report = async (code, reason, button) => {
      button.disabled = true
      try {
        const result = await onReportError({
          ...item,
          error_code: code,
          error_reason: reason,
        })
        if (result === false) {
          button.disabled = false
          return
        }
        stopOtpTimer()
        dlg.close()
      } catch (err) {
        toast(err?.message || 'Không báo lỗi được', 'err')
        button.disabled = false
      }
    }

    const makeQuickBtn = (code, label) =>
      h(
        'button',
        {
          class: 'btn btn-outline',
          type: 'button',
          style: 'width:100%;justify-content:flex-start;padding:12px;',
          onclick: (event) => report(code, label, event.currentTarget),
        },
        label,
      )

    const otherInput = h('textarea', {
      class: 'input',
      rows: 4,
      placeholder: 'Nhập mô tả lỗi...',
    })
    const otherSubmitBtn = h(
      'button',
      {
        class: 'btn btn-danger',
        type: 'button',
        style: 'margin-top:8px;',
        onclick: () => {
          const reason = otherInput.value.trim()
          if (!reason) {
            toast('Vui lòng nhập mô tả lỗi', 'err')
            otherInput.focus()
            return
          }
          report('other', reason, otherSubmitBtn)
        },
      },
      'Xác nhận',
    )
    const otherBox = h('div', {}, otherInput, otherSubmitBtn)
    otherBox.style.display = 'none'

    const dlg = openDialog(
      `Báo lỗi - ${item.identifier}`,
      h(
        'div',
        { style: 'display:flex;flex-direction:column;gap:10px;' },
        makeQuickBtn('identifier', 'Sai email / tài khoản vô hiệu hóa'),
        makeQuickBtn('password', 'Sai mật khẩu'),
        makeQuickBtn('2fa', '2FA'),
        h(
          'button',
          {
            class: 'btn btn-outline',
            type: 'button',
            style: 'width:100%;justify-content:flex-start;padding:12px;',
            onclick: () => {
              otherBox.style.display = otherBox.style.display === 'none' ? 'block' : 'none'
              if (otherBox.style.display === 'block') otherInput.focus()
            },
          },
          'Khác',
        ),
        otherBox,
      ),
    )
  }

  const baseBtnStyle = 'height:38px;padding:0 16px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;line-height:1;font-size:14px;font-weight:600;border-radius:8px;'

  const actions =
    showDirectedStatus && isLocked
      ? []
      : [
          h('button', {
            class: `btn ${isCooling || disableDone ? 'btn-ghost' : 'btn-primary'} acc-done`,
            type: 'button',
            disabled: busy || isCooling || disableDone || isLocked,
            style: `${baseBtnStyle}flex:1;`,
            onclick: async () => {
              if (isCooling || disableDone || isLocked) return
              try {
                await onDone(item.id, getValidSecretToSave())
                stopOtpTimer()
              } catch {
              }
            },
          }, isCooling ? `⏳ Còn ${cooldownText}` : (busy ? 'Đang lưu…' : 'Done')),
        ]

  if (canReportError) {
    actions.push(
      h('button', {
        class: 'btn acc-report-err',
        type: 'button',
        disabled: busy,
        title: allowReportAllTypes ? 'Báo lỗi tài khoản này và tạm khóa' : 'Báo lỗi mail này cho Admin và tạm khóa',
        style: `${baseBtnStyle}flex:0 0 auto;min-width:96px;background:#c83737;color:#ffffff;border:none;`,
        onclick: () => openReportErrorDialog(),
      }, reportErrorLabel),
    )
  }

  if (onDelete) {
    actions.push(
      h('button', {
        class: 'btn btn-ghost btn-xs',
        type: 'button',
        disabled: busy,
        title: 'Xóa mục cá nhân này',
        onclick: () => {
          stopOtpTimer()
          onDelete(item.id)
        },
      }, 'Xóa'),
    )
  }

  cardEl = h('article', { class: `acc ${isCooling ? 'acc-cooling' : ''} ${isLocked ? 'acc-locked' : ''}`.trim() },
    h('div', { class: 'acc-info' }, ...rows),
    actions.length
      ? h('div', { class: 'acc-actions', style: 'display:flex;align-items:stretch;gap:8px;width:100%;' }, ...actions)
      : null)
  return cardEl
}
