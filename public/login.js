document.getElementById('toggle-password').addEventListener('click', () => {
      const inp = document.getElementById('password');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btn-login').addEventListener('click', async () => {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      const errorEl = document.getElementById('error');
      errorEl.style.display = 'none';

      if (!email || !password) {
        errorEl.textContent = 'Please enter both email and password.';
        errorEl.style.display = 'block';
        return;
      }

      try {
        await api('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        window.location.href = '/';
      } catch (err) {
        errorEl.textContent = err.message || 'Login failed. Try again.';
        errorEl.style.display = 'block';
      }
    });

// The sign-in banner names this company (each company has its own address and database).
fetch('/api/public/company').then((r) => r.json()).then((r) => {
  const d = r && r.data; const cap = document.querySelector('.ls-login-cap');
  if (cap && d && (d.name || d.city)) cap.textContent = [d.name, d.city].filter(Boolean).join(' · ').toUpperCase();
}).catch(() => {});
