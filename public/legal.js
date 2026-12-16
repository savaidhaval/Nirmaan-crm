document.getElementById('p').addEventListener('click', (e) => { e.preventDefault(); window.print(); });

// The cheat sheet names the address it was opened from, so each company prints its own.
const crmHost = document.getElementById('crm-host'); if (crmHost) crmHost.textContent = location.host;
