import { h } from '../../utils/dom.js'
import { downloadCsv } from '../../utils/csv.js'
import { openDialog } from '../dialog.js'

export const MULTIPLIERS = [1, 2, 3, 5]
const fmt = (n) => Number(n).toLocaleString('vi-VN')
const count = (n, signed = false) => {
  const v = Number(n)
  if (n == null || !Number.isSafeInteger(v) || (!signed && v < 0)) throw new Error('Dữ liệu báo cáo không hợp lệ')
  return v
}

function buildBonusBadges(row) {
  const items = [2, 3, 5]
    .map((m) => {
      const cnt = Number(row?.[`x${m}`] || 0)
      const bonusVal = cnt * (m - 1)
      return bonusVal > 0 ? { mult: m, bonus: bonusVal } : null
    })
    .filter(Boolean)

  if (!items.length) {
    const totalBonus = Number(row?.bonus || 0)
    if (totalBonus > 0) {
      return h(
        'span',
        {
          style:
            'display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #fde68a;',
        },
        `+${fmt(totalBonus)} ⚡`
      )
    }
    return h('span', { style: 'font-size:0.75rem;color:#94a3b8;' }, 'Không có bonus')
  }

  return h(
    'div',
    { style: 'display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;' },
    ...items.map((it) =>
      h(
        'span',
        {
          style:
            'display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #fde68a;white-space:nowrap;',
        },
        `+${fmt(it.bonus)} (⚡x${it.mult})`
      )
    )
  )
}

// Contract: Done rows recorded in assignments; use recorded points, not scheduled multiplier.
// Unknown is deliberately not treated as x1. Final totals are suppressed if incomplete.
export function summarizeVoteRows(rows) {
  if (!Array.isArray(rows)) throw new Error('Thiếu dữ liệu báo cáo')
  const normalized = rows.map((r) => {
    if (!r || typeof r.team_name !== 'string') throw new Error('Thiếu tên nhóm trong báo cáo')
    const result = {
      team_name: r.team_name,
      unknown: count(r.unknown),
      mismatch: count(r.mismatch),
      missing_date: count(r.missing_date),
      recorded_points: count(r.recorded_points, true),
    }
    for (const m of MULTIPLIERS) result[`x${m}`] = count(r[`x${m}`])
    result.base = result.unknown + MULTIPLIERS.reduce((s, m) => s + result[`x${m}`], 0)
    result.knownFinal = MULTIPLIERS.reduce((s, m) => s + result[`x${m}`] * m, 0)
    result.final = result.unknown ? null : result.knownFinal
    result.bonus = result.unknown ? null : result.final - result.base
    return result
  })
  const sum = { team_name: 'Tổng cộng', unknown: 0, mismatch: 0, missing_date: 0, recorded_points: 0 }
  for (const m of MULTIPLIERS) sum[`x${m}`] = 0
  for (const r of normalized) {
    sum.unknown += r.unknown
    sum.mismatch += r.mismatch
    sum.missing_date += r.missing_date
    sum.recorded_points += r.recorded_points
    for (const m of MULTIPLIERS) sum[`x${m}`] += r[`x${m}`]
  }
  sum.base = sum.unknown + MULTIPLIERS.reduce((s, m) => s + sum[`x${m}`], 0)
  sum.knownFinal = MULTIPLIERS.reduce((s, m) => s + sum[`x${m}`] * m, 0)
  sum.final = sum.unknown ? null : sum.knownFinal
  sum.bonus = sum.unknown ? null : sum.final - sum.base
  return { rows: normalized, total: sum }
}

export function prepareVoteReport(report, period, expectedBase) {
  const source = report?.[period]
  if (!source || typeof report.timezone !== 'string' || typeof report.as_of !== 'string' || typeof report.today_date !== 'string') {
    throw new Error('Thiếu dữ liệu hoặc mốc thời gian báo cáo')
  }
  const model = summarizeVoteRows(source.rows)
  const expected = count(source.raw_count ?? expectedBase)
  return {
    ...model,
    expected,
    reconciled:
      model.total.base === expected &&
      (model.total.unknown > 0 || model.total.final === model.total.recorded_points),
    timezone: report.timezone,
    asOf: report.as_of,
    date: report.today_date,
    period,
  }
}

const headers = [
  'Team',
  ...MULTIPLIERS.map((m) => `Lượt x${m}`),
  'Chưa rõ hệ số',
  'Lượt gốc',
  'Vote cộng thêm',
  'Vote final ghi nhận',
  'Lệch hệ số',
  'Thiếu ngày Done',
]
const rowValues = (r) => [
  r.team_name,
  ...MULTIPLIERS.map((m) => r[`x${m}`]),
  r.unknown,
  r.base,
  r.bonus,
  r.final,
  r.mismatch,
  r.missing_date,
]
const display = (x) => (x == null ? 'Chưa xác định' : typeof x === 'number' ? fmt(x) : x)
const safeCsvText = (s) => (/^[\s]*[=+@-]/.test(s) ? `'${s}` : s)

function exportReport(model) {
  const cols = [
    'Kỳ báo cáo',
    'Ngày báo cáo',
    'Múi giờ',
    'Mốc dữ liệu',
    ...headers,
    'Done gốc cùng snapshot',
    'Khớp dữ liệu ghi nhận',
    'Ghi chú dữ liệu',
  ]
  const rows = [...model.rows, model.total].map((r) => {
    const vals = [
      model.period === 'today' ? 'Hôm nay' : 'Toàn thời gian',
      model.date,
      model.timezone,
      model.asOf,
      ...rowValues(r),
      r === model.total ? model.expected : '',
      model.reconciled ? 'Có' : 'Không',
      'Theo points_earned đã lưu; luồng Done hiện tại có nguy cơ thiếu hệ số',
    ]
    return Object.fromEntries(
      cols.map((c, i) => [c, typeof vals[i] === 'string' ? safeCsvText(vals[i]) : vals[i] ?? 'Chưa xác định'])
    )
  })
  // In case counts disagree, do not export an apparent confirmed system total.
  if (!model.reconciled) rows.at(-1)['Vote final ghi nhận'] = 'Chưa đối soát'
  downloadCsv(`vote-${model.period}-${model.date}.csv`, rows, cols)
}

function showReport(model) {
  const { total } = model
  const warnings = []
  if (!model.reconciled) {
    warnings.push(
      `Chưa đối soát được số lượt hoặc điểm đã lưu: báo cáo ${fmt(total.base)} lượt, nguồn ${fmt(model.expected)} lượt.`
    )
  }
  warnings.push(
    'Báo cáo dựa trên points_earned đã lưu, không phải xác nhận từ ban tổ chức. Backend hiện có luồng Done chưa ghi hệ số; các lượt x1 cũ có thể bị thiếu điểm.'
  )
  if (total.mismatch) warnings.push(`${fmt(total.mismatch)} lượt có points_earned khác storm_multiplier. Báo cáo dùng points_earned.`)
  if (total.missing_date) warnings.push(`${fmt(total.missing_date)} lượt thiếu ngày Done; chỉ có trong báo cáo toàn thời gian.`)
  if (total.unknown) warnings.push(`${fmt(total.unknown)} lượt chưa có hệ số thực tế. Không tự quy về x1.`)

  const body = h(
    'div',
    {},
    h(
      'p',
      { class: 'vote-report-meta' },
      `${model.period === 'today' ? 'Ngày ' + model.date : 'Toàn thời gian'} • ${model.timezone} • Dữ liệu tại ${model.asOf}`
    ),
    ...warnings.map((t) => h('p', { class: 'notice notice-err' }, t)),
    h(
      'p',
      {},
      'Lượt gốc = x1 + x2 + x3 + x5 + chưa rõ. Vote final = x1 + 2×x2 + 3×x3 + 5×x5 (chỉ xác nhận khi đủ dữ liệu).'
    ),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'table vote-report-table' },
        h('thead', {}, h('tr', {}, ...headers.map((c) => h('th', {}, c)))),
        h('tbody', {}, ...model.rows.map((r) => h('tr', {}, ...rowValues(r).map((v) => h('td', {}, display(v)))))),
        h(
          'tfoot',
          {},
          h(
            'tr',
            {},
            ...rowValues(total).map((v, i) =>
              h(
                'td',
                {},
                h(
                  'strong',
                  {},
                  headers[i] === 'Vote final ghi nhận' && !model.reconciled ? 'Chưa đối soát' : display(v)
                )
              )
            )
          )
        )
      )
    )
  )
  const d = openDialog(
    model.period === 'today' ? 'Chi tiết Done hôm nay' : 'Chi tiết Tổng Done toàn hệ thống',
    body,
    [h('button', { class: 'btn btn-primary', type: 'button', onclick: () => exportReport(model) }, 'Export CSV')]
  )
  d.el.classList.add('vote-report-dialog')
}

export function voteKpi(label, expectedBase, report, period, state) {
  let model = null
  try {
    if (report) model = prepareVoteReport(report, period, expectedBase)
  } catch {
    state = 'error'
  }
  const confirmed = model && model.reconciled && model.total.final !== null
  const baseCount = model?.total.base ?? expectedBase

  const bonusNode = confirmed
    ? buildBonusBadges(model.total)
    : h(
        'span',
        { style: 'font-size:0.75rem;color:#94a3b8;' },
        state === 'loading' ? 'Đang tải hệ số…' : 'Chưa xác nhận hệ số'
      )

  return h(
    'div',
    { class: 'team-kpi-box vote-kpi-box', style: 'display:flex;flex-direction:column;gap:4px;' },
    h('div', { class: 'team-kpi-label' }, label),
    h('div', { class: 'team-kpi-value' }, confirmed ? fmt(model.total.final) : fmt(baseCount)),
    h(
      'div',
      { class: 'vote-kpi-detail', style: 'font-size:0.82rem;color:#334155;font-weight:500;' },
      `${fmt(baseCount)} lượt vote`
    ),
    h('div', { style: 'margin:2px 0 4px;' }, bonusNode),
    model?.total.mismatch
      ? h(
          'div',
          { class: 'vote-kpi-detail', style: 'color:#b91c1c;font-size:0.76rem;' },
          `${fmt(model.total.mismatch)} lượt lệch hệ số`
        )
      : null,
    h(
      'div',
      { class: 'vote-kpi-actions', style: 'margin-top:auto;' },
      h(
        'button',
        { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !model, onclick: () => showReport(model) },
        'Xem chi tiết'
      ),
      h(
        'button',
        { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !model, onclick: () => exportReport(model) },
        'Export CSV'
      )
    )
  )
}
