import { login } from '../services/auth.js'

export function renderLogin(root, onSuccess) {
  root.innerHTML = `
    <main class="login">
      <section class="login-brand">
        <h1>Chào mừng tham gia<br>đại hội "Cổ Đông"</h1>
        <p>Sự có mặt của quý Cổ Đông là sự góp phần không nhỏ để kéo Mason Nguyễn gần với các giải thưởng hơn!</p>
      </section>
      <section class="login-form">
        <form id="login-form" novalidate>
          <label for="code">Nhập mã Cổ Đông đã cấp của bạn.</label>
          <input id="code" maxlength="8" autocomplete="off" autocapitalize="characters"
                 spellcheck="false" inputmode="text" required />
          <p class="error" role="alert" hidden></p>
          <button class="btn btn-primary" type="submit">Vào đại hội</button>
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
