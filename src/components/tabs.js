import { h } from '../utils/dom.js'

// tabs: [{ id, label, render(container, user) -> (hàm dọn dẹp)? }]. Trả về hàm dọn dẹp tab hiện tại.
export function mountTabs(container, tabs, user) {
  const nav = h('nav', { class: 'tabs' })
  const body = h('div', { class: 'tab-body' })
  container.append(nav, body)
  let stop

  const open = (tab) => {
    stop?.()
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === tab.id))
    body.replaceChildren()
    stop = tab.render(body, user)
  }
  tabs.forEach((tab) => nav.append(h('button', { class: 'tab', 'data-id': tab.id, onclick: () => open(tab) }, tab.label)))
  open(tabs[0])
  return () => stop?.()
}
