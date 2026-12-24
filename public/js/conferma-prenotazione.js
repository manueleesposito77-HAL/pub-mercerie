/* ==========================================================================
   PUB MERCERIE - Conferma Prenotazione Double Opt-In
   ========================================================================== */

(function () {
  const params = new URLSearchParams(window.location.search);
  const token = (params.get('token') || '').trim();
  if (params.has('token') && window.history && window.history.replaceState) {
    window.history.replaceState(null, '', window.location.pathname);
  }
  const titleEl = document.getElementById('verifyTitle');
  const descEl = document.getElementById('verifyDesc');
  const actionArea = document.getElementById('verifyActionArea');
  const feedback = document.getElementById('verifyFeedback');
  const btn = document.getElementById('verifyConfirmBtn');

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  if (!/^[a-f0-9]{64}$/.test(token)) {
    titleEl.textContent = 'Link non valido';
    descEl.textContent = 'Il link di conferma è incompleto o non valido. Effettua una nuova richiesta dalla pagina prenotazioni.';
    actionArea.style.display = 'none';
    return;
  }

  btn.addEventListener('click', async function () {
    btn.disabled = true;
    btn.textContent = 'Attivazione in corso...';
    feedback.innerHTML = '';

    try {
      const res = await fetch('/api/bookings/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Impossibile attivare la prenotazione.');
      }

      const b = data.booking || {};
      titleEl.textContent = 'Prenotazione attiva!';
      descEl.textContent = 'Grazie! La tua email è stata verificata e il tavolo è confermato.';
      actionArea.style.display = 'none';
      feedback.innerHTML =
        '<div class="alert alert-success">' +
          '<strong>Codice prenotazione: ' + esc(b.id) + '</strong><br/>' +
          'Data: <strong>' + esc(b.date) + '</strong> alle <strong>' + esc(b.time) + '</strong><br/>' +
          'Persone: <strong>' + esc(b.guests) + '</strong> · Zona: <strong>' + esc(b.zone) + '</strong><br/>' +
          'Ti aspettiamo in Via Maiella 9, Roma!' +
        '</div>';
    } catch (err) {
      titleEl.textContent = 'Verifica non riuscita';
      feedback.innerHTML = '<div class="alert alert-error">' + esc(err.message) + '</div>';
      btn.disabled = false;
      btn.textContent = 'Riprova attivazione';
    }
  });
})();
