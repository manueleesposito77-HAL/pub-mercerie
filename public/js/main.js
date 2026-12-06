/* ==========================================================================
   PUB MERCERIE - Frontend Home Logic
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  initMobileNav();
  initMenuPreview();
  initBookingSystem();
  initQrModal();
  initGpsCopy();
});

// --- Mobile Navigation ---
function initMobileNav() {
  const btn = document.getElementById('hamburgerBtn');
  const menu = document.getElementById('mobileMenu');
  if (!btn || !menu) return;

  btn.addEventListener('click', () => {
    const isOpen = menu.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(isOpen));
  });

  menu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      menu.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    });
  });
}

// --- Anteprima Menu a Tab ---
let cachedMenu = null;

async function initMenuPreview() {
  const grid = document.getElementById('menuPreviewGrid');
  const tabs = document.querySelectorAll('.menu-tabs .tab-btn');
  if (!grid || !tabs.length) return;

  try {
    const res = await fetch('/api/menu?public=1');
    cachedMenu = await res.json();
    renderMenuCategory('tapList', grid);
  } catch {
    grid.innerHTML = '<p style="color: var(--text-secondary);">Impossibile caricare il menu al momento.</p>';
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      renderMenuCategory(tab.dataset.tab, grid);
    });
  });
}

function renderMenuCategory(category, container) {
  if (!cachedMenu) return;
  const items = (cachedMenu[category] || []).slice(0, 6);

  if (!items.length) {
    container.innerHTML = '<p style="color: var(--text-secondary);">Nessuna proposta disponibile in questa sezione.</p>';
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const badges = [];
      if (item.style) badges.push(`<span class="badge">${escapeHtml(item.style)}</span>`);
      if (item.abv) badges.push(`<span class="badge badge-bordeaux">${escapeHtml(item.abv)} ABV</span>`);
      if (item.format) badges.push(`<span class="badge">${escapeHtml(item.format)}</span>`);
      if (item.category) badges.push(`<span class="badge">${escapeHtml(item.category)}</span>`);

      const subInfo = item.brewery || item.aromaProfile || '';
      const desc = item.description || item.ingredients || '';

      return `
        <article class="menu-card">
          <div>
            <div class="menu-card-head">
              <h3 class="menu-card-title">${escapeHtml(item.name)}</h3>
              <span class="menu-card-price">${escapeHtml(item.price)}</span>
            </div>
            <div class="menu-card-meta" style="margin-top: 0.45rem;">
              ${badges.join('')}
            </div>
          </div>
          ${subInfo ? `<p style="font-size: 0.82rem; color: var(--accent-amber); font-weight: 500;">${escapeHtml(subInfo)}</p>` : ''}
          ${desc ? `<p class="menu-card-desc">${escapeHtml(desc)}</p>` : ''}
        </article>
      `;
    })
    .join('');
}

// --- Sistema di Prenotazione Tavoli con Blocco Automatico ---
function initBookingSystem() {
  const dateInput = document.getElementById('bookDate');
  const guestsSelect = document.getElementById('bookGuests');
  const zoneSelect = document.getElementById('bookZone');
  const slotsContainer = document.getElementById('slotsContainer');
  const timeInput = document.getElementById('bookTime');
  const form = document.getElementById('bookingForm');
  const feedback = document.getElementById('bookingFeedback');

  if (!dateInput || !form) return;

  // Imposta data minima e default ad oggi
  const todayStr = new Date().toISOString().split('T')[0];
  dateInput.min = todayStr;
  dateInput.value = todayStr;

  async function refreshSlots() {
    timeInput.value = '';
    slotsContainer.innerHTML = '<span style="color: var(--text-secondary); font-size: 0.85rem;">Verifica disponibilità...</span>';

    const params = new URLSearchParams({
      date: dateInput.value,
      guests: guestsSelect.value,
      zone: zoneSelect.value
    });

    try {
      const res = await fetch(`/api/availability?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Errore');

      slotsContainer.innerHTML = data.slots
        .map((slot) => {
          const disabledAttr = slot.available ? '' : 'disabled';
          const subText = slot.available ? `${slot.remaining} posti` : (slot.reason || 'Esaurito');
          return `
            <button type="button" class="slot-btn" data-time="${slot.time}" ${disabledAttr}>
              <span>${slot.time}</span>
              <span class="slot-sub">${escapeHtml(subText)}</span>
            </button>
          `;
        })
        .join('');

      slotsContainer.querySelectorAll('.slot-btn:not(:disabled)').forEach((btn) => {
        btn.addEventListener('click', () => {
          slotsContainer.querySelectorAll('.slot-btn').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          timeInput.value = btn.dataset.time;
        });
      });
    } catch (err) {
      slotsContainer.innerHTML = `<span style="color: var(--danger); font-size: 0.85rem;">${escapeHtml(err.message)}</span>`;
    }
  }

  dateInput.addEventListener('change', refreshSlots);
  guestsSelect.addEventListener('change', refreshSlots);
  zoneSelect.addEventListener('change', refreshSlots);
  refreshSlots();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.innerHTML = '';

    if (!timeInput.value) {
      feedback.innerHTML = '<div class="alert alert-error">Seleziona una fascia oraria disponibile prima di confermare.</div>';
      return;
    }

    const payload = {
      date: dateInput.value,
      time: timeInput.value,
      guests: Number(guestsSelect.value),
      zone: zoneSelect.value,
      firstName: document.getElementById('bookFirstName').value.trim(),
      lastName: document.getElementById('bookLastName').value.trim(),
      phone: document.getElementById('bookPhone').value.trim(),
      notes: document.getElementById('bookNotes').value.trim()
    };

    if (!payload.firstName || !payload.lastName || !payload.phone) {
      feedback.innerHTML = '<div class="alert alert-error">Inserisci nome, cognome e numero di telefono/WhatsApp.</div>';
      return;
    }

    const submitBtn = document.getElementById('bookSubmitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifica e conferma...';

    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Impossibile completare la prenotazione.');
      }

      feedback.innerHTML = `
        <div class="alert alert-success">
          <strong>Prenotazione confermata!</strong> Codice: <strong>${escapeHtml(data.booking.id)}</strong><br/>
          Ti aspettiamo il ${escapeHtml(data.booking.date)} alle ${escapeHtml(data.booking.time)} per ${data.booking.guests} persone (${escapeHtml(data.booking.zone)}).
        </div>
      `;
      form.reset();
      dateInput.value = payload.date;
      guestsSelect.value = String(payload.guests);
      zoneSelect.value = payload.zone;
      await refreshSlots();
    } catch (err) {
      feedback.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      await refreshSlots();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Conferma Prenotazione';
    }
  });
}

// --- Modale QR Code ---
function initQrModal() {
  const modal = document.getElementById('qrModal');
  const openBtn = document.getElementById('openQrModalBtn');
  const closeBtn = document.getElementById('closeQrModalBtn');
  const svgBox = document.getElementById('qrSvgContainer');
  const dlLink = document.getElementById('qrDownloadLink');
  if (!modal || !openBtn) return;

  openBtn.addEventListener('click', async () => {
    modal.classList.add('open');
    if (!svgBox.innerHTML) {
      const res = await fetch('/api/qrcode');
      const data = await res.json();
      svgBox.innerHTML = data.svg;
      const svgEl = svgBox.querySelector('svg');
      if (svgEl) {
        svgEl.style.width = '200px';
        svgEl.style.height = '200px';
      }
      dlLink.href = data.dataUrl;
    }
  });

  closeBtn.addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });
}

function initGpsCopy() {
  const copyBtn = document.getElementById('copyGpsBtn');
  if (!copyBtn) return;

  copyBtn.addEventListener('click', async () => {
    const coords = copyBtn.dataset.gps || '41.9351, 12.5343';
    try {
      await navigator.clipboard.writeText(coords);
      const original = copyBtn.textContent;
      copyBtn.textContent = 'Coordinate Copiate!';
      setTimeout(() => {
        copyBtn.textContent = original;
      }, 2000);
    } catch {
      copyBtn.textContent = coords;
    }
  });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
