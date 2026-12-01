// Gọi fn định kỳ. Tự dừng khi tab bị ẩn hoặc phần tử bị ẩn (responsive), chạy lại khi hiện.
// ms: số hoặc hàm trả số. Trả về hàm dừng.
export function poll(el, fn, ms) {
  const active = () => !document.hidden && el.offsetParent !== null
  const run = () => active() && Promise.resolve().then(fn).catch(() => {})
  let timer, wasActive = active()

  const next = () => {
    const base = typeof ms === 'function' ? ms() : ms
    timer = setTimeout(async () => { await run(); next() }, base * (0.8 + Math.random() * 0.4))
  }
  const onVisible = () => { if (!document.hidden) run() }
  const onResize = () => { const now = active(); if (now && !wasActive) run(); wasActive = now }

  run(); next()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('resize', onResize)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('resize', onResize)
  }
}
