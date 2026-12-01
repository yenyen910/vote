export function poll(el, fn, ms) {
  const active = () => !document.hidden && el.offsetParent !== null
  const run = () => active() && Promise.resolve().then(fn).catch(() => {})
  let timer, stopped = false, wasActive = active()

  const next = () => {
    if (stopped) return
    const base = typeof ms === 'function' ? ms() : ms
    timer = setTimeout(async () => {
      if (stopped) return
      await run()
      next()
    }, base * (0.8 + Math.random() * 0.4))
  }

  const onVisible = () => { if (!stopped && !document.hidden) run() }
  const onResize = () => {
    if (stopped) return
    const now = active()
    if (now && !wasActive) run()
    wasActive = now
  }

  run()
  next()
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('resize', onResize)

  return () => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('resize', onResize)
  }
}
