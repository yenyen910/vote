import { h } from '../utils/dom.js'

// tabs: [{ id, label, render(container, user) -> (hàm dọn dẹp)?, hidden? }]
// Tab có hidden: true không hiện trên thanh tab, chỉ mở được bằng open(id) (vd từ menu tài khoản).
// Trả về { open(id), stop() }.
export function mountTabs(container, tabs, user) {
  const nav = h('nav', { class: 'tabs' })
  const title = h('h2', { class: 'tab-title', hidden: true })
  const body = h('div', { class: 'tab-body' })
  container.append(nav, title, body)
  let stop

  const open = (id) => {
    const tab = tabs.find((t) => t.id === id)
    stop?.()
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === id))
    title.textContent = tab.hidden ? tab.label : ''
    title.hidden = !tab.hidden
    body.replaceChildren()
    stop = tab.render(body, user)
  }

  const shown = tabs.filter((t) => !t.hidden)
  shown.forEach((tab) => nav.append(h('button', { class: 'tab', 'data-id': tab.id, onclick: () => open(tab.id) }, tab.label)))
  open(shown[0].id)
  return { open, stop: () => stop?.() }
}
