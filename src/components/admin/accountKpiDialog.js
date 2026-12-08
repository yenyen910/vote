import { h } from '../../utils/dom.js'
import { rpcAuthed } from '../../services/api.js'
import { broadcastBoardChanged } from '../../services/realtime.js'
import { toast } from '../toast.js'
import { openDialog } from '../dialog.js'
import { field } from '../field.js'

export function openAccountKpiDialog(targetRows, loadAll) {
  const rows = (Array.isArray(targetRows) ? targetRows : []).filter((row) => row?.id != null)
  if (!rows.length) return toast('Hãy chọn ít nhất 1 tài khoản.', 'err')

  const isSingle = rows.length === 1
  const initialTarget = rows[0]?.daily_kpi_target
  const kpiInput = h('input', {
    type: 'number',
    class: 'input',
    min: '0',
    step: '1',
    value: isSingle && initialTarget != null ? String(initialTarget) : '',
    placeholder: 'Nhập KPI riêng cho acc (ví dụ: 5)',
  })

  const saveBtn = h('button', { type: 'button', class: 'btn btn-primary' }, 'Lưu KPI')
  const clearBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, 'Dùng KPI mặc định')
  const d = openDialog(
    isSingle ? `KPI riêng — ${rows[0].identifier}` : `Đặt KPI cho ${rows.length} acc đã chọn`,
    h(
      'div',
      { class: 'form' },
      field('Chỉ tiêu KPI', kpiInput, 'Để trống hoặc dùng KPI mặc định để bỏ KPI riêng.')
    ),
    [clearBtn, saveBtn]
  )

  let saving = false
  async function saveKpi(value) {
    if (saving) return
    saving = true
    saveBtn.disabled = true
    clearBtn.disabled = true
    try {
      await rpcAuthed('admin_set_accounts_kpi', {
        p_account_ids: rows.map((row) => row.id),
        p_daily_kpi_target: value,
      })
      await broadcastBoardChanged('accounts')
      d.close()
      toast(
        value === null
          ? `Đã gỡ KPI riêng cho ${rows.length} acc.`
          : `Đã đặt KPI ${value} cho ${rows.length} acc.`,
        'ok'
      )
      await loadAll()
    } catch (err) {
      toast(err.message, 'err')
    } finally {
      saving = false
      saveBtn.disabled = false
      clearBtn.disabled = false
    }
  }

  saveBtn.onclick = () => {
    const raw = kpiInput.value.trim()
    if (!raw) return saveKpi(null)
    const number = Number(raw)
    if (!Number.isFinite(number) || number < 0) {
      return toast('KPI phải là số >= 0.', 'err')
    }
    return saveKpi(Math.floor(number))
  }
  clearBtn.onclick = () => saveKpi(null)
}
