const STORM_CATEGORY_LIST = [
  { id: '26', name: 'Artist' },
  { id: '27', name: 'Fandom' },
  { id: '28', name: 'Fanmeeting' },
]

export function renderCategoryProgressHtml(status) {
  const counts = status?.category_counts || {}
  const caps = status?.category_caps || {}
  const usedBonus = status?.category_used_bonus || {}

  return `
    <div class="storm-cat-progress-list" style="display:flex;flex-direction:column;gap:8px;margin-top:10px;">
      ${STORM_CATEGORY_LIST.map((category) => {
        const doneCount = Number(counts[category.id] || 0)
        const used = Number(usedBonus[category.id] || 0)
        const cap = caps[category.id] != null && caps[category.id] !== '' ? Number(caps[category.id]) : null

        const pct = cap && cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0
        const isCapped = cap != null && cap > 0 && used >= cap

        const barColor = isCapped ? '#dc2626' : pct >= 80 ? '#f59e0b' : '#16a34a'
        const rightText =
          cap != null
            ? `${doneCount.toLocaleString('vi-VN')} lượt • Trần: ${used.toLocaleString('vi-VN')}/${cap.toLocaleString('vi-VN')} (${pct}%)${isCapped ? ' — Đã chạm trần' : ''}`
            : `${doneCount.toLocaleString('vi-VN')} lượt • Chưa chốt trần`

        return `
          <div style="background:rgba(255,255,255,0.75);border:1px solid rgba(0,0,0,0.08);border-radius:8px;padding:6px 10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:4px;">
              <strong style="color:#1e293b;">${category.name}</strong>
              <span style="color:${isCapped ? '#dc2626' : '#475569'};font-weight:${isCapped ? '700' : '500'};">
                ${rightText}
              </span>
            </div>
            <div style="width:100%;height:7px;background:#e2e8f0;border-radius:999px;overflow:hidden;">
              <div style="width:${cap != null ? pct : 0}%;height:100%;background:${barColor};border-radius:999px;transition:width .25s ease;"></div>
            </div>
          </div>
        `
      }).join('')}
    </div>
  `
}
