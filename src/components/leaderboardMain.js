function renderTable() {
    if (error && !rows.length) {
      bodyEl.replaceChildren(h('div', { class: 'notice notice-err' }, error))
      return
    }

    const sorted = rows
      .filter((r) => r.award_name === cur)
      .sort((a, b) => Number(b.votes) - Number(a.votes))

    if (!sorted.length) {
      bodyEl.replaceChildren(h('p', { class: 'notice' }, 'Chưa có dữ liệu cho hạng mục này.'))
      return
    }

    const latestTs = Math.max(...sorted.map((r) => +new Date(r.updated_at || Date.now())))
    updatedText.textContent = `Cập nhật: ${fmtClock(new Date(latestTs).toISOString())}`

    const anchorKey = norm(ANCHOR_NAME)
    const fullAnchorIdx = sorted.findIndex((r) => {
      const hay = `${norm(r.name)} ${norm(r.sapo || '')}`
      return hay.includes(anchorKey)
    })
    const anchorVotes = fullAnchorIdx >= 0 ? Number(sorted[fullAnchorIdx].votes) || 0 : null

    // Chỉ lấy Top 7 (nếu mốc Mason nằm ngoài top 7 thì lấy Top 6 + dòng Mason ở cuối)
    let displayList = sorted.slice(0, 7).map((item, idx) => ({ item, rank: idx + 1 }))
    if (fullAnchorIdx >= 7) {
      displayList = [
        ...sorted.slice(0, 6).map((item, idx) => ({ item, rank: idx + 1 })),
        { item: sorted[fullAnchorIdx], rank: fullAnchorIdx + 1 },
      ]
    }

    const pLabel = getPeriodCfg().label

    const tbody = h(
      'tbody',
      {},
      displayList.map(({ item: r, rank }) => {
        const isAnchor = fullAnchorIdx >= 0 && r.candidate_id === sorted[fullAnchorIdx].candidate_id
        const votes = Number(r.votes) || 0
        const delta = r.candidate_id in base ? Math.max(0, votes - base[r.candidate_id]) : 0
        const diff = anchorVotes !== null && !isAnchor ? votes - anchorVotes : null

        const rankClass = rank === 1 ? 'top-1' : rank === 2 ? 'top-2' : rank === 3 ? 'top-3' : ''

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
          h('td', {}, h('span', { class: `wy-rank-badge ${rankClass}` }, `#${rank}`)),
          h(
            'td',
            {},
            h(
              'div',
              { class: 'wy-cand-cell' },
              r.avatar ? h('img', { class: 'wy-avatar', src: r.avatar, alt: '' }) : null,
              h(
                'div',
                { class: 'wy-cand-info' },
                h('span', { class: 'wy-cand-name', title: r.name }, r.name),
                h('span', { class: 'wy-delta-pill' }, `+${fmt(delta)} / ${pLabel}`)
              )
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
