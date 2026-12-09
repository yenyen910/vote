import { getSelectedStormAwards, waitForTeamStormConfig } from './stormCategoryBar.js'

const CATEGORIES = [
  { id: '26', label: 'Artist' },
  { id: '27', label: 'Fandom' },
  { id: '28', label: 'Fanmeeting' },
]

function isCategoryCapped(status, categoryId) {
  const capRaw = status?.category_caps?.[categoryId]
  if (capRaw === null || capRaw === undefined || capRaw === '') return false
  const cap = Number(capRaw)
  const used = Number(status?.category_used_bonus?.[categoryId] || 0)
  return Number.isFinite(cap) && cap > 0 && used >= cap
}

export function hasActiveStormWithCap(status) {
  if (!status || status.phase !== 'active_bonus') return false
  return CATEGORIES.some((category) => !isCategoryCapped(status, category.id))
}

export async function promptStormCategories(status, itemCount = 1) {
  await waitForTeamStormConfig()
  const teamDefaults = getSelectedStormAwards()
  if (!hasActiveStormWithCap(status)) {
    return teamDefaults
  }

  return new Promise((resolve) => {
    const openIds = CATEGORIES.filter((category) => !isCategoryCapped(status, category.id))
      .map((category) => category.id)
    const defaultIds = openIds.filter((id) => teamDefaults.includes(id))
    const multiplier = Number(status.effective_multiplier || status.configured_multiplier) || 2
    const overlay = document.createElement('div')
    overlay.style.cssText =
      'position:fixed;inset:0;background:rgba(15,23,42,0.5);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;'
    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" style="background:#fff;border-radius:12px;max-width:400px;width:100%;padding:18px 20px;box-shadow:0 20px 40px rgba(0,0,0,0.2);">
        <div style="font-size:16px;font-weight:700;color:#b91c1c;margin-bottom:6px;">
          🔥 Đang Bão Vote x${multiplier}
        </div>
        <p style="font-size:13px;color:#475569;margin:0 0 12px;">
          Chọn những hạng mục bạn đã vote cho <strong>${itemCount} tài khoản</strong> này:
        </p>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
          ${CATEGORIES.map((category) => {
            const capped = isCategoryCapped(status, category.id)
            return `
              <label style="display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid ${capped ? '#fecaca' : '#cbd5e1'};border-radius:8px;background:${capped ? '#fef2f2' : '#f8fafc'};cursor:${capped ? 'not-allowed' : 'pointer'};opacity:${capped ? '0.65' : '1'};">
                <span style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px;color:#1e293b;">
                  <input type="checkbox" name="storm_cat" value="${category.id}" ${capped ? 'disabled' : defaultIds.includes(category.id) ? 'checked' : ''} />
                  ${category.label}
                </span>
                ${
                  capped
                    ? '<span style="font-size:11px;font-weight:700;color:#dc2626;">Đã chạm trần</span>'
                    : '<span style="font-size:11px;color:#16a34a;font-weight:600;">Còn trần</span>'
                }
              </label>
            `
          }).join('')}
        </div>
        <div data-modal-err style="display:none;color:#dc2626;font-size:12px;margin-bottom:10px;">
          Vui lòng chọn ít nhất 1 hạng mục.
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-ghost btn-sm" data-cancel>
            Hủy
          </button>
          <button type="button" class="btn btn-primary btn-sm" data-confirm>
            Xác nhận Done (${defaultIds.length})
          </button>
        </div>
      </div>
    `

    let settled = false
    const cleanup = (result) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKeyDown)
      overlay.remove()
      resolve(result)
    }
    const checkboxes = [...overlay.querySelectorAll('input[name="storm_cat"]')]
    const confirmBtn = overlay.querySelector('[data-confirm]')
    const errorEl = overlay.querySelector('[data-modal-err]')
    const onKeyDown = (event) => {
      if (event.key === 'Escape') cleanup(null)
    }

    checkboxes.forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const selectedCount = checkboxes.filter((item) => item.checked).length
        confirmBtn.textContent = `Xác nhận Done (${selectedCount})`
        if (selectedCount > 0) errorEl.style.display = 'none'
      })
    })

    overlay.querySelector('[data-cancel]').addEventListener('click', () => cleanup(null))
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) cleanup(null)
    })
    confirmBtn.addEventListener('click', () => {
      const selected = checkboxes.filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value)
      if (!selected.length) {
        errorEl.style.display = 'block'
        return
      }
      cleanup(selected)
    })

    document.addEventListener('keydown', onKeyDown)
    document.body.appendChild(overlay)
  })
}
