import { h } from '../utils/dom.js'

const TRIGGER_EVENT = 'wy:show_thank_you_popup'

function buildAwardCard(subjectName, awardLine) {
  return h(
    'div',
    { class: 'wy-ty-award-card' },
    h('p', { class: 'wy-ty-award-lead' }, 'Chúc mừng'),
    h('p', { class: 'wy-ty-award-name' }, subjectName),
    h('div', { class: 'wy-ty-award-divider' }),
    h('p', { class: 'wy-ty-award-title' }, awardLine)
  )
}

export function mountThankYouPopup() {
  let overlayEl = null

  function closePopup() {
    if (overlayEl) {
      overlayEl.remove()
      overlayEl = null
    }
    document.removeEventListener('keydown', onKeyDown)
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') closePopup()
  }

  function showPopup() {
    if (overlayEl || document.querySelector('.wy-thankyou-overlay')) return

    const okBtn = h(
      'button',
      {
        type: 'button',
        class: 'wy-thankyou-btn',
        onclick: closePopup,
      },
      'Cảm ơn và đóng'
    )

    const modal = h(
      'div',
      {
        class: 'wy-thankyou-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Lời cảm ơn từ Ban điều hành Team Vote Mason Nguyễn We Young 2026',
        onclick: (e) => e.stopPropagation(),
      },
      h(
        'div',
        { class: 'wy-thankyou-header' },
        h('p', { class: 'wy-ty-opening-vi' }, 'Sóng to, bão lớn, cũng đến lúc vượt qua thôi.'),
        h(
          'p',
          { class: 'wy-ty-opening-en' },
          'Tonight, we held all the stars tight and placed them in Mason’s dream.'
        )
      ),
      h(
        'div',
        { class: 'wy-ty-awards' },
        buildAwardCard('Mason Nguyễn', 'trở thành We Young Artist 2026.'),
        buildAwardCard(
          'Fanmeeting Báck Together',
          'trở thành Best Fanmeeting of the Year - We Young 2026.'
        )
      ),
      h(
        'div',
        { class: 'wy-ty-left-block' },
        h(
          'p',
          {},
          'Cảm ơn Bách vì đã luôn cố gắng.',
          h('br'),
          'Cảm ơn mọi người vì chưa từng bỏ cuộc. Các bạn đã đem về cho Mason Nguyễn gần 1.300.000 lượt bình chọn chính thức ở tổng các hạng mục.',
          h('br'),
          'Cảm ơn vì giữa những ngày giông bão, chúng ta vẫn luôn chọn đồng hành cùng nhau.'
        ),
        h(
          'p',
          {},
          'Hành trình này khép lại, nhưng những điều đẹp đẽ mà chúng ta cùng nhau tạo nên sẽ còn ở lại.'
        )
      ),
      h(
        'p',
        { class: 'wy-ty-sign' },
        'Trân trọng,',
        h('br'),
        h('strong', {}, 'Ban điều hành Team Vote Mason Nguyễn We Young 2026.')
      ),
      h('div', { class: 'wy-thankyou-actions' }, okBtn)
    )

    overlayEl = h(
      'div',
      {
        class: 'wy-thankyou-overlay',
        onclick: closePopup,
      },
      modal
    )

    document.body.append(overlayEl)
    document.addEventListener('keydown', onKeyDown)
  }

  document.addEventListener(TRIGGER_EVENT, showPopup)
  showPopup()

  return () => {
    document.removeEventListener(TRIGGER_EVENT, showPopup)
    document.removeEventListener('keydown', onKeyDown)
    if (overlayEl) {
      overlayEl.remove()
      overlayEl = null
    }
  }
}