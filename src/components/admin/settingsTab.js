import { h } from '../../utils/dom.js'
import { getSettings, setSetting } from '../../services/admin.js'
import { onBoardChanged } from '../../services/realtime.js'
import { DEFAULT_COOLDOWN_HOURS } from '../../config/constants.js'
import { toast } from '../toast.js'
import { field } from '../field.js'

export function renderSettingsTab(el) {
  let alive = true
  const hours = h('input', { class: 'input', type: 'number', min: 0, value: DEFAULT_COOLDOWN_HOURS })
  const url = h('input', { class: 'input', type: 'url', placeholder: 'https://…' })
  const save = h('button', {
    class: 'btn btn-primary',
    onclick: async () => {
      save.disabled = true
      try {
        await setSetting('default_cooldown_hours', String(hours.value))
        await setSetting('main_leaderboard_url', url.value.trim())
        toast('Đã lưu cài đặt')
      } catch (e) { toast(e.message, 'err') }
      save.disabled = false
    },
  }, 'Lưu cài đặt')

  el.append(h('div', { class: 'panel form' },
    h('h2', { class: 'col-title' }, 'Cài đặt chung'),
    field('Chu kỳ đếm ngược mặc định (giờ)', hours, 'Áp dụng cho tài khoản mới nhập, không đổi tài khoản đã có.'),
    field('API bảng xếp hạng chính', url, 'Trả về JSON dạng [{ "name": "...", "score": 0 }] và cho phép web này gọi (CORS). Để trống nếu chưa có.'),
    save))

  function loadSettings() {
    getSettings().then((s) => {
      if (!alive) return
      hours.value = s.default_cooldown_hours || DEFAULT_COOLDOWN_HOURS
      url.value = s.main_leaderboard_url || ''
    }).catch((e) => toast(e.message, 'err'))
  }

  const unsubRealtime = onBoardChanged(() => {
    if (alive) loadSettings()
  }, ['settings'])

  loadSettings()
  return () => {
    alive = false
    unsubRealtime()
  }
}
