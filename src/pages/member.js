import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'

export function renderMember(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)
  return renderMemberArea(main, user)
}
