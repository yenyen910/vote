import { h } from '../utils/dom.js'

const SHOW_AT_MS = new Date('2026-12-20T00:00:00+07:00').getTime()
const STORAGE_KEY = 'weyoung_2026_thank_you_seen_v1'
const CHECK_INTERVAL_MS = 10_000
const TRIGGER_EVENT = 'wy:show_thank_you_popup'

export function mountThankYouPopup() {
  let intervalId = null
  let overlayEl = null

  function hasSeen() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
      return false
    }
  }

  function markSeen() {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      // Bỏ qua nếu trình duyệt chặn storage
    }
  }

  function closePopup() {
    if (overlayEl) {
      overlayEl.remove()
      overlayEl = null
    }
    document.removeEventListener('keydown', onKeyDown)
    markSeen()
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') closePopup()
  }

  function showPopup() {
    if (hasSeen()) return
    if (overlayEl || document.querySelector('.wy-thankyou-overlay')) return

    const okBtn = h(
      'button',
      {
        type: 'button',
        class: 'wy-thankyou-btn',
        onclick: closePopup,
      },
      'Đóng'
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
        h(
          'p',
          {},
          'Chúc mừng ',
          h('strong', {}, 'Mason Nguyễn'),
          ' trở thành ',
          h('strong', {}, 'We Young Artist 2026'),
          '.'
        ),
        h(
          'p',
          {},
          'Chúc mừng ',
          h('strong', {}, 'Fanmeeting Báck Together'),
          ' trở thành ',
          h('strong', {}, 'Best Fanmeeting of the Year - We Young 2026'),
          '.'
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

  function checkTimeAndShow() {
    if (hasSeen()) return
    if (Date.now() >= SHOW_AT_MS) {
      showPopup()
    }
  }

  const onVisibility = () => {
    if (!document.hidden) checkTimeAndShow()
  }

  document.addEventListener(TRIGGER_EVENT, showPopup)
  document.addEventListener('visibilitychange', onVisibility)
  checkTimeAndShow()
  intervalId = setInterval(checkTimeAndShow, CHECK_INTERVAL_MS)

  return () => {
    clearInterval(intervalId)
    document.removeEventListener(TRIGGER_EVENT, showPopup)
    document.removeEventListener('visibilitychange', onVisibility)
    document.removeEventListener('keydown', onKeyDown)
    if (overlayEl) {
      overlayEl.remove()
      overlayEl = null
    }
  }
}