import { login } from '../services/auth.js'

export function renderLogin(root, onSuccess) {
  root.innerHTML = `
    <main class="login">
      <section class="login-brand">
        <h1>Bảng tin chung cư</h1>
        <p>Nhận tài khoản được giao, sao chép nhanh và đánh dấu khi xong.</p>
      </section>
      <section class="login-form">
        <form id="login-form" novalidate>
          <label for="code">Mã của bạn</label>
          <input id="code" maxlength="8" autocomplete="off" autocapitalize="characters"
                 spellcheck="false" inputmode="text" required />
          <p class="error" role="alert" hidden></p>
          <button class="btn btn-primary" type="submit">Vào bảng tin</button>
        </form>
      </section>
    </main>`

  const form = root.querySelector('#login-form')
  const input = root.querySelector('#code')
  const error = root.querySelector('.error')
  const submit = form.querySelector('button')

  input.addEventListener('input', () => { input.value = input.value.toUpperCase() })
  input.focus()

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    error.hidden = true
    if (!input.value.trim()) return showError('Nhập mã được cấp.')
    submit.disabled = true
    try {
      onSuccess(await login(input.value))
    } catch (err) {
      showError(err.message)
      submit.disabled = false
    }
  })

  function showError(msg) { error.textContent = msg; error.hidden = false }
}
