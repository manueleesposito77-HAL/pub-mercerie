/* ==========================================================================
   PUB MERCERIE - Admin Dashboard Logic
   ========================================================================== */

let authToken = sessionStorage.getItem('pm_admin_token') || '';
let currentMenu = null;

document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.getElementById('loginForm');
  const logoutBtn = document.getElementById('logoutBtn');
  const resetParams = new URLSearchParams(window.location.search);
  const resetToken = (resetParams.get('reset') || '').trim();

  if (resetParams.has('reset') && window.history && window.history.replaceState) {
    window.history.replaceState(null, '', window.location.pathname);
  }

  if (/^[a-f0-9]{64}$/.test(resetToken)) {
    loginForm.style.display = 'none';
    document.getElementById('resetPasswordForm').style.display = 'block';
  } else if (authToken) {
    showDashboard();
  }

  document.getElementById('forgotPasswordBtn').addEventListener('click', () => {
    const box = document.getElementById('forgotBox');
    box.style.display = box.style.display === 'none' ? 'block' : 'none';
  });

  document.getElementById('sendResetEmailBtn').addEventListener('click', async () => {
    const btn = document.getElementById('sendResetEmailBtn');
    const fb = document.getElementById('forgotFeedback');
    fb.innerHTML = '';
    btn.disabled = true;
    btn.textContent = 'Invio in corso...';
    try {
      const res = await fetch('/api/admin/forgot-password', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Impossibile inviare il link di reset.');
      fb.innerHTML = `<div class="alert alert-success">${esc(data.message)}</div>`;
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Invia Link di Reset via Email';
    }
  });

  document.getElementById('resetPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('resetFeedback');
    fb.innerHTML = '';
    const newPassword = document.getElementById('resetNewPass').value;
    const confirmPassword = document.getElementById('resetConfirmPass').value;
    if (newPassword !== confirmPassword) {
      fb.innerHTML = '<div class="alert alert-error">Le due password non coincidono.</div>';
      return;
    }
    try {
      const res = await fetch('/api/admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset non riuscito.');
      fb.innerHTML = '<div class="alert alert-success">Password aggiornata! Reindirizzamento al login...</div>';
      setTimeout(() => { window.location.href = '/admin'; }, 1800);
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('adminPassword').value;
    const errBox = document.getElementById('loginError');
    errBox.innerHTML = '';

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      if (res.status === 404 || res.status === 405) {
        throw new Error('Servizio di amministrazione non disponibile.');
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Accesso negato');
      authToken = data.token;

      sessionStorage.setItem('pm_admin_token', authToken);
      showDashboard();
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  logoutBtn.addEventListener('click', () => {
    sessionStorage.removeItem('pm_admin_token');
    authToken = '';
    location.reload();
  });

  initAdminTabs();
});

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
      'X-Admin-Token': authToken,
      ...(options.headers || {})
    }
  });
  if (res.status === 404 || res.status === 405) {
    throw new Error('Servizio non disponibile.');
  }
  if (res.status === 401) {
    sessionStorage.removeItem('pm_admin_token');
    authToken = '';
    location.reload();
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Errore API');
  return data;
}

function initAdminTabs() {
  const tabs = document.querySelectorAll('#adminNavTabs .tab-btn');
  const panels = document.querySelectorAll('.admin-panel');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('active'));
      panels.forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.panel).classList.add('active');
    });
  });
}

async function showDashboard() {
  document.getElementById('loginSection').style.display = 'none';
  document.getElementById('dashboardSection').style.display = 'block';
  document.getElementById('logoutBtn').style.display = 'inline-flex';

  const today = new Date().toISOString().split('T')[0];
  document.getElementById('adminDateFilter').value = today;
  document.getElementById('mDate').value = today;
  document.getElementById('bDate').value = today;

  await Promise.all([loadBookings(today), loadSettings(), loadAdminMenu(), loadAdminQr(), loadRecoveryEmail(), loadAdminSplashes()]);
  bindAdminForms();
  initSocialPublisher();
}

async function loadRecoveryEmail() {
  try {
    const data = await apiFetch('/api/admin/recovery-email');
    const inp = document.getElementById('recoveryEmailInput');
    if (inp && data.email) inp.value = data.email;
  } catch {
    // ignore
  }
}

// --- Prenotazioni ---
async function loadBookings(date = '') {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  const data = await apiFetch(`/api/admin/bookings${query}`);
  const bookings = data.bookings || [];

  const confirmed = bookings.filter((b) => b.status === 'confirmed');
  document.getElementById('kpiCount').textContent = confirmed.length;
  document.getElementById('kpiGuests').textContent = confirmed.reduce((s, b) => s + b.guests, 0);
  document.getElementById('kpiPhone').textContent = confirmed.filter((b) => b.source === 'phone').length;

  const tbody = document.getElementById('bookingsTbody');
  if (!bookings.length) {
    tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; color: var(--text-secondary);">Nessuna prenotazione trovata.</td></tr>';
    return;
  }

  tbody.innerHTML = bookings
    .map(
      (b) => `
    <tr>
      <td><strong>${esc(b.id)}</strong></td>
      <td>${esc(b.date)}</td>
      <td>${esc(b.time)}</td>
      <td>${esc(b.guests)}</td>
      <td>${esc(b.zone)}</td>
      <td>${esc(b.firstName)} ${esc(b.lastName || '')}${b.notes ? `<br><small style="color:var(--text-muted)">${esc(b.notes)}</small>` : ''}</td>
      <td><a href="tel:${esc(String(b.phone || '').replace(/[^+\d]/g, ''))}" style="color: var(--accent-amber);">${esc(b.phone)}</a>${b.email ? `<br><small style="color:var(--text-muted)">${esc(b.email)}</small>` : ''}</td>
      <td><span class="badge">${b.source === 'phone' ? 'Telefono' : 'Web'}</span></td>
      <td><span class="badge ${b.status === 'cancelled' ? 'badge-bordeaux' : ''}">${b.status === 'confirmed' ? 'Confermata' : (b.status === 'pending_verification' ? 'In attesa email' : 'Annullata')}</span></td>
      <td>
        <div style="display:flex; gap:0.35rem;">
          <button type="button" class="btn btn-outline btn-sm" data-action="toggle-booking" data-id="${esc(b.id)}" data-status="${esc(b.status)}">${b.status === 'confirmed' ? 'Annulla' : (b.status === 'pending_verification' ? 'Conferma' : 'Ripristina')}</button>
          <button type="button" class="btn btn-bordeaux btn-sm" data-action="delete-booking" data-id="${esc(b.id)}">Elimina</button>
        </div>
      </td>
    </tr>
  `
    )
    .join('');

  if (!tbody.dataset.bound) {
    tbody.dataset.bound = '1';
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'toggle-booking') {
        toggleBookingStatus(btn.dataset.id, btn.dataset.status);
      } else if (btn.dataset.action === 'delete-booking') {
        deleteBooking(btn.dataset.id);
      }
    });
  }

  makeTableSortable('#bookingsTable');
}

window.toggleBookingStatus = async (id, currentStatus) => {
  const next = currentStatus === 'confirmed' ? 'cancelled' : 'confirmed';
  await apiFetch(`/api/admin/bookings/${id}`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
  await loadBookings(document.getElementById('adminDateFilter').value);
};

window.deleteBooking = async (id) => {
  if (!confirm('Eliminare definitivamente questa prenotazione?')) return;
  await apiFetch(`/api/admin/bookings/${id}`, { method: 'DELETE' });
  await loadBookings(document.getElementById('adminDateFilter').value);
};

// --- Funzione Universale Ordinamento Tabelle ---
function makeTableSortable(selector) {
  const table = document.querySelector(selector);
  if (!table) return;
  const headers = table.querySelectorAll('thead th:not(.no-sort)');

  headers.forEach((th, colIndex) => {
    if (th.dataset.sortBound) return;
    th.dataset.sortBound = '1';

    let indicator = th.querySelector('.sort-indicator');
    if (!indicator) {
      indicator = document.createElement('span');
      indicator.className = 'sort-indicator';
      th.appendChild(indicator);
    }

    th.addEventListener('click', () => {
      const tbody = table.querySelector('tbody');
      const rows = Array.from(tbody.querySelectorAll('tr'));
      if (rows.length <= 1 && rows[0]?.children.length === 1) return;

      const isAsc = th.dataset.dir !== 'asc';
      headers.forEach((h) => {
        h.dataset.dir = '';
        const ind = h.querySelector('.sort-indicator');
        if (ind) ind.textContent = '';
      });

      th.dataset.dir = isAsc ? 'asc' : 'desc';
      indicator.textContent = isAsc ? '▲' : '▼';

      rows.sort((a, b) => {
        const aText = (a.children[colIndex]?.textContent || '').trim();
        const bText = (b.children[colIndex]?.textContent || '').trim();
        const aNum = parseFloat(aText);
        const bNum = parseFloat(bText);
        if (!isNaN(aNum) && !isNaN(bNum) && String(aNum) === aText && String(bNum) === bText) {
          return isAsc ? aNum - bNum : bNum - aNum;
        }
        return isAsc ? aText.localeCompare(bText, 'it') : bText.localeCompare(aText, 'it');
      });

      rows.forEach((r) => tbody.appendChild(r));
    });
  });
}

// --- Impostazioni, Blocchi & Menu ---
async function loadSettings() {
  const settings = await apiFetch('/api/admin/settings');
  const toggleEl = document.getElementById('bookingsEnabledToggle');
  const msgEl = document.getElementById('bookingsDisabledMsg');
  if (toggleEl) toggleEl.checked = settings.bookingsEnabled !== false;
  if (msgEl && settings.bookingsDisabledMessage) msgEl.value = settings.bookingsDisabledMessage;

  const caps = settings.zoneCapacities || {};
  document.getElementById('capInterno').value = caps['Sala Ingresso'] ?? 20;
  document.getElementById('capBancone').value = caps['Sala Interna'] ?? 20;

  const list = document.getElementById('activeBlocksList');
  const dates = (settings.blockedDates || []).map((d) => ({ type: 'date', ...d }));
  const slots = (settings.blockedSlots || []).map((s) => ({ type: 'slot', ...s }));
  const all = [...dates, ...slots];

  if (!all.length) {
    list.innerHTML = '<p style="color: var(--text-secondary);">Nessun blocco attivo.</p>';
    return;
  }

  list.innerHTML = all
    .map(
      (b) => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:0.65rem 0.9rem; background:var(--bg-primary); border:1px solid var(--border-subtle); border-radius:6px;">
      <div>
        <strong>${esc(b.date)} ${b.time ? `alle ${esc(b.time)}` : '(Intera giornata)'}</strong>
        <span style="color: var(--text-secondary); margin-left: 0.5rem;">— ${esc(b.reason)}</span>
      </div>
      <button type="button" class="btn btn-outline btn-sm" data-action="remove-block" data-type="${esc(b.type)}" data-date="${esc(b.date)}" data-time="${esc(b.time || '')}">Sblocca</button>
    </div>
  `
    )
    .join('');

  if (!list.dataset.bound) {
    list.dataset.bound = '1';
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action="remove-block"]');
      if (!btn) return;
      removeBlock(btn.dataset.type, btn.dataset.date, btn.dataset.time);
    });
  }
}

window.removeBlock = async (type, date, time) => {
  await apiFetch('/api/admin/blocks', {
    method: 'DELETE',
    body: JSON.stringify({ type, date, time })
  });
  await loadSettings();
};

async function loadAdminMenu() {
  const res = await fetch('/api/menu');
  if (!res.ok) throw new Error('Impossibile caricare il menu.');
  currentMenu = await res.json();
  renderAdminMenu();
}

function renderAdminMenu() {
  const container = document.getElementById('adminMenuSections');
  const labels = {
    tapList: 'Birre alla Spina',
    cocktails: 'Cocktail — Tutti a €5',
    wines: 'Vini & La Vetrina',
    spirits: 'Bottigliera (Gin, Vodka, Whisky, Tequila & Mezcal)',
    food: 'Food (Taglieri, Pinse & Fritti)'
  };

  container.innerHTML = Object.keys(labels)
    .map((key) => {
      const items = currentMenu[key] || [];
      return `
        <div class="card-box">
          <h3 style="font-size: 1.25rem; color: var(--accent-amber); margin-bottom: 1rem;">${esc(labels[key])} (${esc(items.length)})</h3>
          <div style="display:flex; flex-direction:column; gap:0.6rem;">
            ${items
              .map(
                (item, idx) => `
              <div data-preview-img="${esc(sp.image)}" data-preview-title="${esc(sp.title || 'Locandina Evento')}" style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg-primary); border:1px solid var(--border-subtle); border-radius:6px; cursor:pointer;">
                <div style="display:flex; align-items:center; gap:0.75rem; min-width: 200px; flex: 1;">
                  ${item.image ? `<img src="${esc(item.image)}" alt="" style="width:48px; height:48px; object-fit:cover; border-radius:4px; flex-shrink:0; border:1px solid var(--border-subtle);" />` : ''}
                  <div>
                    <strong>${esc(item.name)}</strong> — <span style="color: var(--accent-amber);">${esc(item.price)}</span>
                    <div style="font-size:0.8rem; color: var(--text-secondary);">${esc(item.style || item.category || '')} ${esc(item.brewery || item.aromaProfile || '')}</div>
                  </div>
                </div>
                <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-primary btn-sm" data-action="edit-menu" data-section="${esc(key)}" data-idx="${idx}">Modifica</button>
                  <button type="button" class="btn btn-outline btn-sm" data-action="toggle-menu" data-section="${esc(key)}" data-idx="${idx}">${item.available !== false ? 'Segna Esaurito' : 'Riattiva'}</button>
                  <button type="button" class="btn btn-bordeaux btn-sm" data-action="delete-menu" data-section="${esc(key)}" data-idx="${idx}">Elimina</button>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    })
    .join('');

  if (!container.dataset.bound) {
    container.dataset.bound = '1';
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const section = btn.dataset.section;
      const idx = Number(btn.dataset.idx);
      if (btn.dataset.action === 'edit-menu') openEditMenuItem(section, idx);
      else if (btn.dataset.action === 'toggle-menu') toggleMenuItem(section, idx);
      else if (btn.dataset.action === 'delete-menu') deleteMenuItem(section, idx);
    });
  }
}

const SECTION_FIELD_CONFIG = {
  tapList: {
    subLabel: 'Birrificio',
    subPlaceholder: 'Es. Birrificio Rionale Roma',
    showStyle: true,
    styleLabel: 'Stile',
    stylePlaceholder: 'Es. Lager, American IPA, Strong Lager',
    showExtra1: true,
    extra1Label: 'Gradazione (ABV%)',
    extra1Placeholder: 'Es. 6.4%',
    showExtra2: true,
    extra2Label: 'Formato',
    extra2Placeholder: 'Es. 0.4L / 0.2L',
    descLabel: 'Note di degustazione',
    descPlaceholder: 'Note aromatiche della birra'
  },
  bottles: {
    subLabel: 'Birrificio',
    subPlaceholder: 'Es. Fermento Artigiano',
    showStyle: true,
    styleLabel: 'Stile',
    stylePlaceholder: 'Es. Belgian Saison, Imperial Stout',
    showExtra1: true,
    extra1Label: 'Gradazione (ABV%)',
    extra1Placeholder: 'Es. 6.2%',
    showExtra2: true,
    extra2Label: 'Formato',
    extra2Placeholder: 'Es. 33cl Bottiglia / Lattina',
    descLabel: 'Note di degustazione',
    descPlaceholder: 'Note aromatiche della birra'
  },
  cocktails: {
    subLabel: 'Categoria',
    subPlaceholder: 'Spritz oppure Grandi Classici',
    showStyle: true,
    styleLabel: 'Nota / Profilo',
    stylePlaceholder: 'Es. Classico · €5',
    showExtra1: false,
    showExtra2: false,
    descLabel: 'Ingredienti principali',
    descPlaceholder: 'Gin, Vermouth, Bitter...'
  },
  wines: {
    subLabel: 'Categoria',
    subPlaceholder: 'Alla Mescita, Bottiglie Bianchi, Rossi, La Vetrina',
    showStyle: false,
    showExtra1: false,
    showExtra2: false,
    descLabel: 'Descrizione / Cantina',
    descPlaceholder: 'Cantina, annata o note'
  },
  spirits: {
    subLabel: 'Distillato',
    subPlaceholder: 'Gin, Vodka, Whisky, Tequila & Mezcal',
    showStyle: false,
    showExtra1: false,
    showExtra2: false,
    descLabel: 'Etichette e Prezzi',
    descPlaceholder: 'Elenco bottiglie e prezzi liscio/miscelato'
  },
  food: {
    subLabel: 'Categoria',
    subPlaceholder: 'Es. Taglieri, Pinse, Fritti',
    showStyle: false,
    showExtra1: false,
    showExtra2: true,
    extra2Label: 'Allergeni',
    extra2Placeholder: 'Es. Glutine, Lattosio',
    descLabel: 'Descrizione piatto',
    descPlaceholder: 'Ingredienti e preparazione'
  }
};

function applyMenuFormLabels(prefix, section) {
  const cfg = SECTION_FIELD_CONFIG[section] || SECTION_FIELD_CONFIG.tapList;
  document.getElementById(`${prefix}SubLabel`).textContent = cfg.subLabel;
  document.getElementById(`${prefix}Sub`).placeholder = cfg.subPlaceholder;

  const styleGroup = document.getElementById(`${prefix}StyleGroup`);
  styleGroup.style.display = cfg.showStyle ? 'flex' : 'none';
  if (cfg.showStyle) {
    document.getElementById(`${prefix}StyleLabel`).textContent = cfg.styleLabel;
    document.getElementById(`${prefix}Style`).placeholder = cfg.stylePlaceholder;
  }

  const ex1Group = document.getElementById(`${prefix}Extra1Group`);
  ex1Group.style.display = cfg.showExtra1 ? 'flex' : 'none';
  if (cfg.showExtra1) {
    document.getElementById(`${prefix}Extra1Label`).textContent = cfg.extra1Label;
    document.getElementById(`${prefix}Extra1`).placeholder = cfg.extra1Placeholder;
  }

  const ex2Group = document.getElementById(`${prefix}Extra2Group`);
  ex2Group.style.display = cfg.showExtra2 ? 'flex' : 'none';
  if (cfg.showExtra2) {
    document.getElementById(`${prefix}Extra2Label`).textContent = cfg.extra2Label;
    document.getElementById(`${prefix}Extra2`).placeholder = cfg.extra2Placeholder;
  }

  document.getElementById(`${prefix}DescLabel`).textContent = cfg.descLabel;
  document.getElementById(`${prefix}Desc`).placeholder = cfg.descPlaceholder;
}

let pendingEditImage = null;

window.openEditMenuItem = (section, idx) => {
  const item = currentMenu[section][idx];
  applyMenuFormLabels('editMi', section);

  document.getElementById('editMiSection').value = section;
  document.getElementById('editMiIndex').value = String(idx);
  document.getElementById('editMiName').value = item.name || '';
  document.getElementById('editMiPrice').value = item.price || '';
  document.getElementById('editMiSub').value = item.brewery || item.category || '';
  document.getElementById('editMiStyle').value = item.style || item.aromaProfile || '';
  document.getElementById('editMiExtra1').value = item.abv || '';
  document.getElementById('editMiExtra2').value = item.format || item.allergens || '';
  document.getElementById('editMiDesc').value = item.description || item.ingredients || '';
  document.getElementById('editMiPhotoFile').value = '';

  pendingEditImage = item.image || null;
  renderEditPhotoPreview();
  document.getElementById('editMenuModal').classList.add('open');
};

function renderEditPhotoPreview() {
  const box = document.getElementById('editMiPhotoPreview');
  const removeBtn = document.getElementById('editMiRemovePhotoBtn');
  if (pendingEditImage) {
    box.innerHTML = `<img src="${esc(pendingEditImage)}" alt="Anteprima" />`;
    removeBtn.style.display = 'inline-flex';
  } else {
    box.innerHTML = 'Nessuna';
    removeBtn.style.display = 'none';
  }
}

window.toggleMenuItem = async (section, idx) => {
  const item = currentMenu[section][idx];
  item.available = item.available === false;
  await apiFetch('/api/admin/menu', { method: 'PUT', body: JSON.stringify(currentMenu) });
  renderAdminMenu();
};

window.deleteMenuItem = async (section, idx) => {
  currentMenu[section].splice(idx, 1);
  await apiFetch('/api/admin/menu', { method: 'PUT', body: JSON.stringify(currentMenu) });
  renderAdminMenu();
};

async function loadAdminQr() {
  const menuUrl = new URL('menu.html', window.location.href).href;
  document.getElementById('qrTargetUrl').textContent = menuUrl;
  const box = document.getElementById('adminQrBox');
  const dlLink = document.getElementById('adminQrDownload');

  let qrSrc = '';
  try {
    const res = await fetch('/api/qrcode');
    if (!res.ok) throw new Error('fallback');
    const data = await res.json();
    document.getElementById('qrTargetUrl').textContent = data.url;
    qrSrc = data.dataUrl;
  } catch {
    qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=512x512&ecc=H&margin=10&color=121212&bgcolor=F4EFE6&data=${encodeURIComponent(menuUrl)}`;
  }

  const loadImg = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      if (src.startsWith('http')) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  try {
    const [qrImg, logoImg] = await Promise.all([loadImg(qrSrc), loadImg('images/logo-mercerie.png')]);
    const canvas = document.createElement('canvas');
    const size = 512;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.drawImage(qrImg, 0, 0, size, size);

    const badgeW = Math.round(size * 0.28);
    const badgeH = Math.round(badgeW * (logoImg.height / logoImg.width));
    const pad = 8;
    const bx = Math.round((size - badgeW - pad * 2) / 2);
    const by = Math.round((size - badgeH - pad * 2) / 2);
    const bw = badgeW + pad * 2;
    const bh = badgeH + pad * 2;

    ctx.fillStyle = '#F4EFE6';
    ctx.strokeStyle = '#D99B26';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    ctx.drawImage(logoImg, bx + pad, by + pad, badgeW, badgeH);

    canvas.style.width = '240px';
    canvas.style.height = '240px';
    canvas.style.display = 'block';
    box.innerHTML = '';
    box.appendChild(canvas);

    dlLink.href = canvas.toDataURL('image/png');
    dlLink.removeAttribute('target');
  } catch {
    box.innerHTML = `<img src="${qrSrc}" alt="QR Menu Pub Mercerie" width="240" height="240" style="display:block;" />`;
    dlLink.href = qrSrc;
    dlLink.target = '_blank';
  }
}

function bindAdminForms() {
  document.getElementById('printQrBtn')?.addEventListener('click', () => window.print());
  document.getElementById('adminDateFilter').addEventListener('change', (e) => loadBookings(e.target.value));
  document.getElementById('showAllBookingsBtn').addEventListener('click', () => {
    document.getElementById('adminDateFilter').value = '';
    loadBookings('');
  });

  document.getElementById('manualBookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('manualFeedback');
    fb.innerHTML = '';
    try {
      await apiFetch('/api/admin/bookings', {
        method: 'POST',
        body: JSON.stringify({
          date: document.getElementById('mDate').value,
          time: document.getElementById('mTime').value,
          guests: Number(document.getElementById('mGuests').value),
          zone: document.getElementById('mZone').value,
          firstName: document.getElementById('mFirstName').value,
          phone: document.getElementById('mPhone').value,
          notes: document.getElementById('mNotes').value,
          force: document.getElementById('mForce').checked
        })
      });
      fb.innerHTML = '<div class="alert alert-success">Prenotazione telefonica aggiunta e posti aggiornati.</div>';
      e.target.reset();
      document.getElementById('mDate').value = document.getElementById('adminDateFilter').value || new Date().toISOString().split('T')[0];
      await loadBookings(document.getElementById('adminDateFilter').value);
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  document.getElementById('recoveryEmailForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('recoveryEmailFeedback');
    fb.innerHTML = '';
    const email = document.getElementById('recoveryEmailInput').value.trim();
    const currentPassword = document.getElementById('recoveryEmailCurPass').value;
    try {
      const data = await apiFetch('/api/admin/recovery-email', {
        method: 'POST',
        body: JSON.stringify({ email, currentPassword })
      });
      fb.innerHTML = `<div class="alert alert-success">Email di recupero aggiornata: ${esc(data.email)}</div>`;
      document.getElementById('recoveryEmailCurPass').value = '';
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  document.getElementById('bType').addEventListener('change', (e) => {
    document.getElementById('bTimeGroup').style.display = e.target.value === 'slot' ? 'flex' : 'none';
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('passFeedback');
    fb.innerHTML = '';
    const currentPassword = document.getElementById('curPass').value;
    const newPassword = document.getElementById('newPass').value;
    const confirmPassword = document.getElementById('confirmPass').value;

    if (newPassword !== confirmPassword) {
      fb.innerHTML = '<div class="alert alert-error">La nuova password e la conferma non coincidono.</div>';
      return;
    }

    try {
      await apiFetch('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      fb.innerHTML = '<div class="alert alert-success">Password aggiornata con successo!</div>';
      e.target.reset();
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  document.getElementById('blockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/blocks', {
      method: 'POST',
      body: JSON.stringify({
        type: document.getElementById('bType').value,
        date: document.getElementById('bDate').value,
        time: document.getElementById('bTime').value,
        reason: document.getElementById('bReason').value
      })
    });
    await loadSettings();
  });

  document.getElementById('bookingsStatusForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('bookingsStatusFeedback');
    fb.innerHTML = '';
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          bookingsEnabled: document.getElementById('bookingsEnabledToggle').checked,
          bookingsDisabledMessage: document.getElementById('bookingsDisabledMsg').value.trim()
        })
      });
      fb.innerHTML = '<div class="alert alert-success">Stato prenotazioni aggiornato.</div>';
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  document.getElementById('splashForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fb = document.getElementById('splashFeedback');
    fb.innerHTML = '';
    const file = document.getElementById('spImageFile').files[0];
    if (!file) {
      fb.innerHTML = '<div class="alert alert-error">Seleziona un\'immagine locandina.</div>';
      return;
    }
    try {
      const startsAt = document.getElementById('spStartsAt').value;
      const expiresAt = document.getElementById('spExpiresAt').value;
      if (startsAt && expiresAt && new Date(startsAt) >= new Date(expiresAt)) {
        fb.innerHTML = '<div class="alert alert-error">La data di inizio deve essere precedente alla scadenza.</div>';
        return;
      }
      const image = await resizeImageFileToDataUrl(file, 900, 0.84);
      await apiFetch('/api/admin/splash', {
        method: 'POST',
        body: JSON.stringify({
          image,
          title: document.getElementById('spTitle').value.trim(),
          subtitle: document.getElementById('spSubtitle').value.trim(),
          startsAt,
          expiresAt,
          isSplash: document.getElementById('spIsSplash').checked
        })
      });
      fb.innerHTML = '<div class="alert alert-success">Evento pubblicato!</div>';
      e.target.reset();
      await loadAdminSplashes();
    } catch (err) {
      fb.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  document.getElementById('capacitiesForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        zoneCapacities: {
          'Sala Ingresso': Number(document.getElementById('capInterno').value),
          'Sala Interna': Number(document.getElementById('capBancone').value)
        }
      })
    });
    document.getElementById('capFeedback').innerHTML = '<div class="alert alert-success">Capienze salvate.</div>';
  });

  const addSectionSel = document.getElementById('miSection');
  applyMenuFormLabels('mi', addSectionSel.value);
  addSectionSel.addEventListener('change', (e) => applyMenuFormLabels('mi', e.target.value));

  document.getElementById('addMenuItemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const section = addSectionSel.value;
    const item = {
      id: `${section}-${Date.now()}`,
      name: document.getElementById('miName').value.trim(),
      price: document.getElementById('miPrice').value.trim(),
      available: true
    };
    const sub = document.getElementById('miSub').value.trim();
    const style = document.getElementById('miStyle').value.trim();
    const ex1 = document.getElementById('miExtra1').value.trim();
    const ex2 = document.getElementById('miExtra2').value.trim();
    const desc = document.getElementById('miDesc').value.trim();

    if (section === 'tapList' || section === 'bottles') {
      item.brewery = sub;
      item.style = style;
      if (ex1) item.abv = ex1;
      if (ex2) item.format = ex2;
      item.description = desc;
    } else if (section === 'cocktails') {
      item.category = sub || 'Signature';
      item.aromaProfile = style;
      item.ingredients = desc;
    } else {
      item.category = sub || 'Sfizi';
      if (ex2) item.allergens = ex2;
      item.description = desc;
    }
    const photoFile = document.getElementById('miPhoto').files[0];
    if (photoFile) {
      item.image = await resizeImageFileToDataUrl(photoFile);
    }
    currentMenu[section].push(item);
    await apiFetch('/api/admin/menu', { method: 'PUT', body: JSON.stringify(currentMenu) });
    e.target.reset();
    addSectionSel.value = section;
    applyMenuFormLabels('mi', section);
    renderAdminMenu();
  });

  // Modale Modifica Voce Menu
  const editModal = document.getElementById('editMenuModal');
  document.getElementById('closeEditMenuBtn').addEventListener('click', () => editModal.classList.remove('open'));
  editModal.addEventListener('click', (e) => {
    if (e.target === editModal) editModal.classList.remove('open');
  });

  document.getElementById('editMiPhotoFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    pendingEditImage = await resizeImageFileToDataUrl(file);
    renderEditPhotoPreview();
  });

  document.getElementById('editMiRemovePhotoBtn').addEventListener('click', () => {
    pendingEditImage = null;
    document.getElementById('editMiPhotoFile').value = '';
    renderEditPhotoPreview();
  });

  document.getElementById('editMenuItemForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const section = document.getElementById('editMiSection').value;
    const idx = Number(document.getElementById('editMiIndex').value);
    const item = currentMenu[section][idx];
    if (!item) return;

    item.name = document.getElementById('editMiName').value.trim();
    item.price = document.getElementById('editMiPrice').value.trim();
    const sub = document.getElementById('editMiSub').value.trim();
    const style = document.getElementById('editMiStyle').value.trim();
    const ex1 = document.getElementById('editMiExtra1').value.trim();
    const ex2 = document.getElementById('editMiExtra2').value.trim();
    const desc = document.getElementById('editMiDesc').value.trim();

    if (section === 'tapList' || section === 'bottles') {
      item.brewery = sub;
      item.style = style;
      if (ex1) item.abv = ex1; else delete item.abv;
      if (ex2) item.format = ex2; else delete item.format;
      item.description = desc;
    } else if (section === 'cocktails') {
      item.category = sub || 'Signature';
      item.aromaProfile = style;
      item.ingredients = desc;
    } else {
      item.category = sub || 'Sfizi';
      if (ex2) item.allergens = ex2; else delete item.allergens;
      item.description = desc;
    }

    if (pendingEditImage) {
      item.image = pendingEditImage;
    } else {
      delete item.image;
    }

    await apiFetch('/api/admin/menu', { method: 'PUT', body: JSON.stringify(currentMenu) });
    editModal.classList.remove('open');
    renderAdminMenu();
  });
}

function resizeImageFileToDataUrl(file, maxSize = 420, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          if (width >= height) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadAdminSplashes() {
  const box = document.getElementById('splashList');
  if (!box) return;
  try {
    const data = await apiFetch('/api/admin/splash');
    const list = data.splashes || [];
    if (!list.length) {
      box.innerHTML = '<p style="color: var(--text-secondary);">Nessuna splash screen configurata.</p>';
      return;
    }
    const now = Date.now();
    box.innerHTML = list
      .map((sp) => {
        const startMs = sp.startsAt ? new Date(sp.startsAt).getTime() : 0;
        const expMs = sp.expiresAt ? new Date(sp.expiresAt).getTime() : 0;
        const isScheduled = startMs > 0 && startMs > now;
        const isExpired = expMs > 0 && expMs <= now;
        const statusLabel = isExpired ? 'Scaduta' : (!sp.active ? 'Disattivata' : (isScheduled ? 'Programmata' : 'Attiva'));
        const badgeCls = isExpired || !sp.active ? 'badge-bordeaux' : '';
        const isSplash = sp.isSplash !== false;
        return `
          <div data-preview-img="${esc(sp.image)}" data-preview-title="${esc(sp.title || 'Locandina Evento')}" style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg-primary); border:1px solid var(--border-subtle); border-radius:6px; cursor:pointer;">
            <div style="display:flex; align-items:center; gap:0.75rem; flex:1; min-width:220px;">
              <img src="${esc(sp.image)}" alt="" style="width:56px; height:72px; object-fit:cover; border-radius:4px; border:1px solid var(--border-subtle);" />
              <div>
                <strong>${esc(sp.title || 'Locandina Evento')}</strong> <span class="badge ${badgeCls}">${statusLabel}</span> ${isSplash ? '<span class="badge" style="background: rgba(160, 232, 248, 0.15); color: #a0e8f8; border: 1px solid rgba(160, 232, 248, 0.35);">Splash</span>' : '<span class="badge" style="opacity: 0.65;">Solo Evento</span>'}
                <div style="font-size:0.8rem; color: var(--text-secondary);">${sp.startsAt ? `Inizio: ${esc(sp.startsAt)} · ` : ''}Scade: ${esc(sp.expiresAt || 'Mai')}</div>
                ${sp.subtitle ? `<div style="font-size:0.8rem; color: var(--text-muted);">${esc(sp.subtitle)}</div>` : ''}
              </div>
            </div>
            <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" data-action="edit-splash" data-id="${esc(sp.id)}">Modifica</button>
              <button type="button" class="btn btn-outline btn-sm" data-action="toggle-splash" data-id="${esc(sp.id)}" data-active="${sp.active ? '1' : '0'}">${sp.active ? 'Disattiva' : 'Attiva'}</button>
              <button type="button" class="btn btn-bordeaux btn-sm" data-action="delete-splash" data-id="${esc(sp.id)}">Elimina</button>
            </div>
          </div>
        `;
      })
      .join('');

    box._splashList = list;
    if (!box.dataset.bound) {
      box.dataset.bound = '1';
      const previewModal = document.getElementById('splashPreviewModal');
      const closePreviewBtn = document.getElementById('closeSplashPreviewBtn');
      if (closePreviewBtn && previewModal) {
        closePreviewBtn.addEventListener('click', () => previewModal.classList.remove('open'));
        previewModal.addEventListener('click', (ev) => {
          if (ev.target === previewModal) previewModal.classList.remove('open');
        });
      }
      box.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) {
          const card = e.target.closest('[data-preview-img]');
          if (card && previewModal) {
            const img = document.getElementById('splashPreviewImg');
            const title = document.getElementById('splashPreviewTitle');
            if (img) {
              img.src = card.dataset.previewImg;
              img.alt = card.dataset.previewTitle || '';
            }
            if (title) title.textContent = card.dataset.previewTitle || 'Anteprima Locandina';
            previewModal.classList.add('open');
          }
          return;
        }
        const id = btn.dataset.id;
        if (btn.dataset.action === 'edit-splash') {
          const sp = (box._splashList || []).find((x) => x.id === id);
          if (!sp) return;
          document.getElementById('editSpId').value = sp.id;
          document.getElementById('editSpTitle').value = sp.title || '';
          document.getElementById('editSpSubtitle').value = sp.subtitle || '';
          document.getElementById('editSpStartsAt').value = sp.startsAt || '';
          document.getElementById('editSpExpiresAt').value = sp.expiresAt || '';
          document.getElementById('editSpIsSplash').checked = sp.isSplash !== false;
          document.getElementById('editSpImageFile').value = '';
          document.getElementById('editSplashModal').classList.add('open');
        } else if (btn.dataset.action === 'toggle-splash') {
          await apiFetch(`/api/admin/splash/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ active: btn.dataset.active !== '1' })
          });
          await loadAdminSplashes();
        } else if (btn.dataset.action === 'delete-splash') {
          if (!confirm('Eliminare questa splash screen?')) return;
          await apiFetch(`/api/admin/splash/${encodeURIComponent(id)}`, { method: 'DELETE' });
          await loadAdminSplashes();
        }
      });

      const editSpModal = document.getElementById('editSplashModal');
      document.getElementById('closeEditSplashBtn').addEventListener('click', () => editSpModal.classList.remove('open'));
      editSpModal.addEventListener('click', (e) => {
        if (e.target === editSpModal) editSpModal.classList.remove('open');
      });
      document.getElementById('editSplashForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('editSpId').value;
        const startsAt = document.getElementById('editSpStartsAt').value;
        const expiresAt = document.getElementById('editSpExpiresAt').value;
        if (startsAt && expiresAt && new Date(startsAt) >= new Date(expiresAt)) {
          alert('La data di inizio deve essere precedente alla scadenza.');
          return;
        }
        const payload = {
          title: document.getElementById('editSpTitle').value.trim(),
          subtitle: document.getElementById('editSpSubtitle').value.trim(),
          startsAt,
          expiresAt,
          isSplash: document.getElementById('editSpIsSplash').checked
        };
        const file = document.getElementById('editSpImageFile').files[0];
        if (file) {
          payload.image = await resizeImageFileToDataUrl(file, 900, 0.84);
        }
        await apiFetch(`/api/admin/splash/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
        editSpModal.classList.remove('open');
        await loadAdminSplashes();
      });
    }
  } catch {
    box.innerHTML = '<p style="color: var(--text-secondary);">Impossibile caricare le splash screen.</p>';
  }
}

// --- Social Publisher (Anteprima Live 1080x1350 + Pubblicazione API Meta) ---
function initSocialPublisher() {
  const form = document.getElementById('socialPublisherForm');
  const canvas = document.getElementById('socialPreviewCanvas');
  if (!form || !canvas) return;

  const tplSel = document.getElementById('socTemplate');
  const bgSel = document.getElementById('socBgPreset');
  const customInput = document.getElementById('socCustomImg');
  const eyebrowIn = document.getElementById('socEyebrow');
  const titleIn = document.getElementById('socTitle');
  const subIn = document.getElementById('socSub');
  const captionIn = document.getElementById('socCaption');
  const dlBtn = document.getElementById('socDownloadImgBtn');
  const fbBox = document.getElementById('socialFeedback');

  let customImgSrc = null;

  const presets = {
    partita: {
      bg: 'images/sala-tv.jpg',
      eyebrow: 'Sala TV · Grande Schermo',
      title: 'Le Partite da Noi',
      sub: '4 birre alla spina, cocktail a €5, taglieri a €5 e pinse.',
      caption: '⚽ Le partite si guardano insieme da Mercerie — Bistrot Sempione!\nGrande schermo nella nostra Sala TV su parete in pietra, birre alla spina, cocktail a €5, taglieri a €5 a persona e pinse calde.\nVi aspettiamo in Via Maiella 9, Montesacro — arrivate un po\' prima per prendere posto!\n#Montesacro #PiazzaSempione #Roma #PartiteInTV'
    },
    cocktail: {
      bg: 'images/gallery-2.jpg',
      eyebrow: 'Al Bancone di Mercerie',
      title: 'Cocktail Base a €5',
      sub: 'Spritz, Negroni, Boulevardier, Margarita, Whiskey Sour e molto altro.',
      caption: 'Spritz o Grandi Classici? Da noi tutti i cocktail base a €5 🍹\nAperol, Campari, Hugo, Cynar, Sarti Rosa, Negroni, Negrosky, Boulevardier, Margarita, Whiskey Sour, Amaretto Sour e proposte alla frutta.\nVia Maiella 9, Roma — Aperti tutti i giorni dalle 16:00!\n#MercerieBistrot #Montesacro #CocktailRoma'
    },
    aperto: {
      bg: 'images/hero-bg.jpg',
      eyebrow: 'Via Maiella 9 · Montesacro',
      title: 'Siamo Aperti',
      sub: 'Tutti i giorni dalle 16:00. Lun–Gio e Dom fino alle 24:00, Ven–Sab fino alle 02:00.',
      caption: 'Siamo aperti 🍸\nMercerie — Bistrot Sempione, in Via Maiella 9 a Montesacro: un cocktail bar in stile inglese dove bere bene e vedere le partite insieme.\nAperti tutti i giorni dalle 16:00!\n#Montesacro #PiazzaSempione #Roma #CocktailBar'
    },
    libero: {
      bg: 'images/gallery-main.jpg',
      eyebrow: 'Mercerie — Bistrot Sempione',
      title: 'Stasera da Mercerie',
      sub: 'Via Maiella 9, Roma · Aperti tutti i giorni dalle 16:00.',
      caption: 'Vi aspettiamo stasera da Mercerie — Bistrot Sempione in Via Maiella 9, Montesacro! 🍸\n#MercerieBistrot #Montesacro #PiazzaSempione'
    }
  };

  captionIn.value = presets.partita.caption;

  const loadImg = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  async function renderSocialCanvas() {
    const ctx = canvas.getContext('2d');
    const W = 1080;
    const H = 1350;
    const bgSrc = customImgSrc || bgSel.value;

    try {
      const [bgImg, logoImg] = await Promise.all([loadImg(bgSrc), loadImg('images/logo-mercerie.png')]);

      // Cover crop
      const sr = bgImg.width / bgImg.height;
      const tr = W / H;
      let sx = 0, sy = 0, sw = bgImg.width, sh = bgImg.height;
      if (sr > tr) {
        sw = bgImg.height * tr;
        sx = (bgImg.width - sw) / 2;
      } else {
        sh = bgImg.width / tr;
        sy = (bgImg.height - sh) / 2;
      }
      ctx.drawImage(bgImg, sx, sy, sw, sh, 0, 0, W, H);

      // Gradiente dark bottom + top
      const gTop = ctx.createLinearGradient(0, 0, 0, 260);
      gTop.addColorStop(0, 'rgba(18, 18, 18, 0.72)');
      gTop.addColorStop(1, 'rgba(18, 18, 18, 0)');
      ctx.fillStyle = gTop;
      ctx.fillRect(0, 0, W, 260);

      const gBot = ctx.createLinearGradient(0, 560, 0, H);
      gBot.addColorStop(0, 'rgba(18, 18, 18, 0)');
      gBot.addColorStop(0.55, 'rgba(18, 18, 18, 0.85)');
      gBot.addColorStop(1, 'rgba(18, 18, 18, 0.96)');
      ctx.fillStyle = gBot;
      ctx.fillRect(0, 560, W, H - 560);

      // Logo badge in alto a sinistra
      const lw = 160;
      const lh = Math.round(lw * (logoImg.height / logoImg.width));
      ctx.fillStyle = '#F4EFE6';
      ctx.strokeStyle = '#D99B26';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(60, 56, lw + 16, lh + 16, 12);
      ctx.fill();
      ctx.stroke();
      ctx.drawImage(logoImg, 68, 64, lw, lh);

      // Testi
      ctx.fillStyle = '#D99B26';
      ctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
      ctx.fillText((eyebrowIn.value || '').toUpperCase(), 64, 830);

      ctx.fillStyle = '#F4EFE6';
      ctx.font = '700 68px "Playfair Display", Georgia, serif';
      let y = drawWrappedCanvasText(ctx, titleIn.value || '', 64, 910, W - 128, 76);

      ctx.fillStyle = '#B8B0A2';
      ctx.font = '400 32px "Plus Jakarta Sans", sans-serif';
      drawWrappedCanvasText(ctx, subIn.value || '', 64, y + 16, W - 128, 42);

      // Footer pill
      ctx.fillStyle = '#6E2626';
      ctx.strokeStyle = '#D99B26';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(64, H - 120, W - 128, 64, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#F4EFE6';
      ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
      const foot = 'Mercerie — Bistrot Sempione · Via Maiella 9, Roma';
      const fw = ctx.measureText(foot).width;
      ctx.fillText(foot, (W - fw) / 2, H - 80);

      dlBtn.href = canvas.toDataURL('image/jpeg', 0.9);
    } catch {
      // ignore load errors
    }
  }

  function drawWrappedCanvasText(ctx, text, x, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    for (const w of words) {
      const test = (line + ' ' + w).trim();
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y);
        line = w;
        y += lineH;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, y);
      y += lineH;
    }
    return y;
  }

  tplSel.addEventListener('change', () => {
    const p = presets[tplSel.value];
    if (!p) return;
    customImgSrc = null;
    customInput.value = '';
    bgSel.value = p.bg;
    eyebrowIn.value = p.eyebrow;
    titleIn.value = p.title;
    subIn.value = p.sub;
    captionIn.value = p.caption;
    renderSocialCanvas();
  });

  customInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      customImgSrc = reader.result;
      renderSocialCanvas();
    };
    reader.readAsDataURL(file);
  });

  [bgSel, eyebrowIn, titleIn, subIn].forEach((el) => el.addEventListener('input', renderSocialCanvas));

  document.getElementById('socCopyCaptionBtn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(captionIn.value);
    fbBox.innerHTML = '<div class="alert alert-success">Testo copiato negli appunti!</div>';
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    fbBox.innerHTML = '';
    const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const payload = {
      caption: captionIn.value.trim(),
      imageDataUrl,
      publishFb: document.getElementById('socPubFb').checked,
      publishIg: document.getElementById('socPubIg').checked
    };

    try {
      const data = await apiFetch('/api/admin/social/publish', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      fbBox.innerHTML = `<div class="alert alert-success">Pubblicato con successo! Immagine: ${esc(data.publicImageUrl)}</div>`;
    } catch (err) {
      fbBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    }
  });

  renderSocialCanvas();
}
