import { renderShell } from '../components/appShell.js'
import { renderMemberArea } from '../components/memberArea.js'
import { mountStormBanner } from '../components/stormBanner.js'

export function renderMember(root, user, onLogout) {
  const { main } = renderShell(root, user, onLogout)

  // Tạo vùng chứa banner Bão Vote ở đầu khu vực nội dung chính
  const stormMount = document.createElement('div')
  stormMount.id = 'stormBannerMount'
  main.appendChild(stormMount)

  // Tạo vùng chứa khu vực nhận/trả acc bên dưới banner
  const memberMount = document.createElement('div')
  main.appendChild(memberMount)

  const stopStormBanner = mountStormBanner(stormMount)
  const stopMemberArea = renderMemberArea(memberMount, user)

  // Trả về hàm cleanup tổng hợp khi chuyển trang / đăng xuất
  return () => {
    if (typeof stopStormBanner === 'function') stopStormBanner()
    if (typeof stopMemberArea === 'function') stopMemberArea()
  }
}
