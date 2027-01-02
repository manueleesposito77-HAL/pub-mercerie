/* ==========================================================================
   PUB MERCERIE - Frontend Home Logic
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  initMobileNav();
  initMenuPreview();
  initBookingSystem();
  initQrModal();
  initGpsCopy();
  initScrollAnimations();
  initGalleryLightbox();
  initEnvironmentCarousel();
  initEventSplash();
  initUpcomingEvents();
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
    if (!res.ok) throw new Error('fallback');
    cachedMenu = await res.json();
    renderMenuCategory('tapList', grid);
  } catch {
    try {
      const stored = localStorage.getItem('pm_menu');
      cachedMenu = stored ? JSON.parse(stored) : await (await fetch('data/menu.json')).json();
      for (const k of Object.keys(cachedMenu)) {
        cachedMenu[k] = (cachedMenu[k] || []).filter((i) => i.available !== false);
      }
      renderMenuCategory('tapList', grid);
    } catch {
      grid.innerHTML = '<p style="color: var(--text-secondary);">Impossibile caricare il menu al momento.</p>';
    }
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
  const items = (cachedMenu[category] || []).slice(0, 14);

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
      const thumb = item.image
        ? `<div class="menu-card-thumb"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" /></div>`
        : '';

      return `
        <article class="menu-card">
          <div class="menu-card-row">
            ${thumb}
            <div class="menu-card-body">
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
            </div>
          </div>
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

  // Imposta data minima e default ad oggi (ora locale, evita slittamento UTC dopo mezzanotte)
  const nowLocal = new Date();
  const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
  dateInput.min = todayStr;
  dateInput.value = todayStr;

  const formTokenInput = document.getElementById('bookFormToken');
  const honeypotInput = document.getElementById('bookWebsite');

  async function refreshFormToken() {
    if (!formTokenInput) return;
    try {
      const res = await fetch('/api/booking-token', { cache: 'no-store' });
      if (res.ok) {
        const tData = await res.json();
        formTokenInput.value = tData.formToken || '';
      }
    } catch {
      // Fallback statico: nessun token disponibile
    }
  }
  refreshFormToken();

  async function refreshSlots() {
    timeInput.value = '';
    slotsContainer.innerHTML = '<span style="color: var(--text-secondary); font-size: 0.85rem;">Verifica disponibilità...</span>';

    const params = new URLSearchParams({
      date: dateInput.value,
      guests: guestsSelect.value,
      zone: zoneSelect.value
    });

    try {
      let data;
      const res = await fetch(`/api/availability?${params}`);
      if (res.ok) {
        data = await res.json();
      } else if (res.status === 404 || res.status === 405) {
        data = await computeStaticAvailability(dateInput.value, Number(guestsSelect.value), zoneSelect.value);
      } else {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Impossibile verificare la disponibilità.');
      }

      const submitBtn = document.getElementById('bookSubmitBtn');
      if (data.bookingsEnabled === false) {
        slotsContainer.innerHTML = `<div class="alert alert-error" style="grid-column: 1 / -1; margin-top: 0;">${escapeHtml(data.disabledMessage || 'Le prenotazioni online sono momentaneamente sospese.')} <a href="tel:+393337442526" style="color: var(--accent-amber); text-decoration: underline;">Chiama +39 333 744 2526</a></div>`;
        if (submitBtn) submitBtn.style.display = 'none';
        return;
      }
      if (submitBtn) submitBtn.style.display = '';

      const visibleSlots = (data.slots || []).filter((slot) => slot && slot.time);
      if (!visibleSlots.length) {
        slotsContainer.innerHTML = '<span style="color: var(--text-secondary); font-size: 0.88rem; grid-column: 1 / -1;">Per oggi non ci sono più fasce orarie prenotabili online. Seleziona un altro giorno oppure chiamaci al <a href="tel:+393337442526" style="color: var(--accent-amber);">+39 333 744 2526</a>.</span>';
        return;
      }

      slotsContainer.innerHTML = visibleSlots
        .map((slot) => {
          const disabledAttr = slot.available ? '' : 'disabled';
          const subText = slot.available ? `${slot.remaining} posti` : (slot.reason || 'Esaurito');
          const safeTime = escapeHtml(slot.time);
          return `
            <button type="button" class="slot-btn" data-time="${safeTime}" ${disabledAttr}>
              <span>${safeTime}</span>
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
      email: (document.getElementById('bookEmail')?.value || '').trim().toLowerCase(),
      notes: document.getElementById('bookNotes').value.trim(),
      website: honeypotInput ? honeypotInput.value : '',
      formToken: formTokenInput ? formTokenInput.value : ''
    };

    if (!payload.firstName || !payload.lastName || !payload.phone || !payload.email) {
      feedback.innerHTML = '<div class="alert alert-error">Inserisci nome, cognome, telefono/WhatsApp e un indirizzo email valido.</div>';
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      feedback.innerHTML = '<div class="alert alert-error">Inserisci un indirizzo email valido per ricevere il link di attivazione.</div>';
      return;
    }

    const suspiciousRe = /(https?:\/\/|www\.|ftp:|javascript:|<|>|bit\.ly|tinyurl\.com|t\.me|cutt\.ly|wa\.me|[^\s@]+@[^\s@]+\.[^\s@]+)/i;
    if (suspiciousRe.test(payload.firstName) || suspiciousRe.test(payload.lastName) || suspiciousRe.test(payload.phone) || suspiciousRe.test(payload.notes)) {
      feedback.innerHTML = '<div class="alert alert-error">Per motivi di sicurezza anti-phishing non è consentito inserire link, email o codice HTML nella prenotazione.</div>';
      return;
    }

    const submitBtn = document.getElementById('bookSubmitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifica e conferma...';

    try {
      let data;
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        data = await res.json();
      } else if (res.status === 404 || res.status === 405) {
        data = saveStaticBooking(payload);
      } else {
        const errData = await res.json();
        throw new Error(errData.error || 'Impossibile completare la prenotazione.');
      }

      if (data.requiresVerification) {
        feedback.innerHTML = `
          <div class="alert" style="background: rgba(217, 155, 38, 0.14); border: 1px solid var(--accent-amber); color: var(--text-primary);">
            <strong style="color: var(--accent-amber);">Richiesta ricevuta — Prenotazione NON ancora attiva!</strong><br/>
            Codice richiesta: <strong>${escapeHtml(data.booking.id)}</strong><br/>
            La prenotazione <strong>non viene attivata se non clicchi il link</strong> che ti abbiamo appena inviato a <strong>${escapeHtml(payload.email)}</strong> (valido <strong>${data.expiresInMinutes || 20} minuti</strong>).<br/>
            <span style="font-size: 0.85rem; color: var(--text-secondary);">Se non trovi l'email entro un minuto, controlla la cartella <em>Spam</em> o <em>Promozioni</em>.</span>
          </div>
        `;
      } else {
        feedback.innerHTML = `
          <div class="alert alert-success">
            <strong>Prenotazione confermata!</strong> Codice: <strong>${escapeHtml(data.booking.id)}</strong><br/>
            Ti aspettiamo il ${escapeHtml(data.booking.date)} alle ${escapeHtml(data.booking.time)} per ${data.booking.guests} persone (${escapeHtml(data.booking.zone)}).
          </div>
        `;
      }
      form.reset();
      dateInput.value = payload.date;
      guestsSelect.value = String(payload.guests);
      zoneSelect.value = payload.zone;
      await Promise.all([refreshSlots(), refreshFormToken()]);
    } catch (err) {
      feedback.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      await Promise.all([refreshSlots(), refreshFormToken()]);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Invia Richiesta di Prenotazione';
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
    if (!svgBox.dataset.loaded) {
      svgBox.dataset.loaded = '1';
      await renderBrandedQr(svgBox, dlLink, 220);
    }
  });

  closeBtn.addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });
}

async function renderBrandedQr(container, downloadLink, displaySize = 220) {
  const menuUrl = new URL('menu.html', window.location.href).href;
  let qrSrc = '';
  try {
    const res = await fetch('/api/qrcode');
    if (!res.ok) throw new Error('fallback');
    const data = await res.json();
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

    // Riquadro centrale arrotondato crema caldo con bordo ambra per il logo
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

    canvas.style.width = `${displaySize}px`;
    canvas.style.height = `${displaySize}px`;
    canvas.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(canvas);

    downloadLink.href = canvas.toDataURL('image/png');
    downloadLink.removeAttribute('target');
  } catch {
    container.innerHTML = `<img src="${qrSrc}" alt="QR Menu Pub Mercerie" width="${displaySize}" height="${displaySize}" style="display:block;" />`;
    downloadLink.href = qrSrc;
    downloadLink.target = '_blank';
  }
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

// --- Transizioni tra Sezioni & Barra Progresso ---
function initScrollAnimations() {
  const progressBar = document.getElementById('scrollProgress');
  const reveals = document.querySelectorAll('.reveal');
  const navLinks = document.querySelectorAll('.nav-links a[href^="#"]');
  const sections = Array.from(navLinks)
    .map((a) => document.querySelector(a.getAttribute('href')))
    .filter(Boolean);

  // Aggiunge animazione a cascata anche alle card interne
  document.querySelectorAll('.pillar-card, .contact-card').forEach((card, i) => {
    card.classList.add('reveal', `reveal-delay-${(i % 4) + 1}`);
  });
  const allReveals = document.querySelectorAll('.reveal');

  if (allReveals.length && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.16, rootMargin: '0px 0px -70px 0px' }
    );
    allReveals.forEach((el) => observer.observe(el));
  } else {
    allReveals.forEach((el) => el.classList.add('is-visible'));
  }

  window.addEventListener(
    'scroll',
    () => {
      if (progressBar) {
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docHeight > 0 ? Math.min(100, (window.scrollY / docHeight) * 100) : 0;
        progressBar.style.width = `${pct}%`;
      }

      const scrollPos = window.scrollY + 140;
      sections.forEach((sec, idx) => {
        const top = sec.offsetTop;
        const bottom = top + sec.offsetHeight;
        if (scrollPos >= top && scrollPos < bottom) {
          navLinks.forEach((l) => l.classList.remove('active'));
          navLinks[idx]?.classList.add('active');
        }
      });
    },
    { passive: true }
  );
}

// --- Lightbox Galleria ---
function initGalleryLightbox() {
  const items = Array.from(document.querySelectorAll('#galleryStrip .gallery-item, .concept-image-wrap[data-full], .carousel-slide[data-full]'));
  const modal = document.getElementById('galleryLightbox');
  const lbImg = document.getElementById('lbImage');
  const lbCap = document.getElementById('lbCaption');
  if (!items.length || !modal) return;

  let currentIndex = 0;

  function show(idx) {
    currentIndex = (idx + items.length) % items.length;
    const btn = items[currentIndex];
    const imgEl = btn.querySelector('img');
    const prevBtn = document.getElementById('lbPrevBtn');
    const nextBtn = document.getElementById('lbNextBtn');
    if (prevBtn) prevBtn.style.display = '';
    if (nextBtn) nextBtn.style.display = '';
    lbImg.src = btn.dataset.full || imgEl.src;
    lbImg.alt = imgEl.alt || '';
    lbCap.textContent = imgEl.alt || '';
    modal.classList.add('open');
  }

  items.forEach((btn, idx) => btn.addEventListener('click', () => show(idx)));
  document.getElementById('lbCloseBtn').addEventListener('click', () => modal.classList.remove('open'));
  document.getElementById('lbPrevBtn').addEventListener('click', () => show(currentIndex - 1));
  document.getElementById('lbNextBtn').addEventListener('click', () => show(currentIndex + 1));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });
}

// --- Carosello Ambienti ---
function initEnvironmentCarousel() {
  const carousel = document.getElementById('envCarousel');
  const track = document.getElementById('carouselTrack');
  const dotsBox = document.getElementById('carouselDots');
  const prevBtn = document.getElementById('carouselPrev');
  const nextBtn = document.getElementById('carouselNext');
  if (!carousel || !track) return;

  const slides = Array.from(track.querySelectorAll('.carousel-slide'));
  if (!slides.length) return;

  let index = 0;
  let timer = null;
  let touchStartX = 0;

  dotsBox.innerHTML = slides
    .map((_, i) => `<button type="button" class="carousel-dot${i === 0 ? ' active' : ''}" aria-label="Vai alla slide ${i + 1}"></button>`)
    .join('');
  const dots = Array.from(dotsBox.querySelectorAll('.carousel-dot'));

  function goTo(i) {
    index = (i + slides.length) % slides.length;
    track.style.transform = `translateX(-${index * 100}%)`;
    dots.forEach((d, idx) => d.classList.toggle('active', idx === index));
  }

  function startAuto() {
    stopAuto();
    timer = setInterval(() => goTo(index + 1), 5000);
  }

  function stopAuto() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  prevBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    goTo(index - 1);
    startAuto();
  });
  nextBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    goTo(index + 1);
    startAuto();
  });
  dots.forEach((d, idx) =>
    d.addEventListener('click', (e) => {
      e.stopPropagation();
      goTo(idx);
      startAuto();
    })
  );

  carousel.addEventListener('mouseenter', stopAuto);
  carousel.addEventListener('mouseleave', startAuto);
  carousel.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    stopAuto();
  }, { passive: true });
  carousel.addEventListener('touchend', (e) => {
    const diff = e.changedTouches[0].screenX - touchStartX;
    if (Math.abs(diff) > 40) {
      goTo(diff < 0 ? index + 1 : index - 1);
    }
    startAuto();
  }, { passive: true });

  startAuto();
}

// --- Splash Screen Evento (solo dopo Cookie Consent) ---
function initEventSplash() {
  const modal = document.getElementById('eventSplashModal');
  if (!modal) return;

  async function tryShowSplash() {
    try {
      const res = await fetch('/api/splash');
      if (!res.ok) return;
      const data = await res.json();
      const sp = data.splash;
      if (!sp || !sp.image) return;
      if (sessionStorage.getItem(`pm_splash_closed_${sp.id}`)) return;

      document.getElementById('splashImg').src = sp.image;
      const titleEl = document.getElementById('splashTitle');
      const subEl = document.getElementById('splashSubtitle');
      if (sp.title) {
        titleEl.textContent = sp.title;
        titleEl.style.display = 'block';
      }
      if (sp.subtitle) {
        subEl.textContent = sp.subtitle;
        subEl.style.display = 'block';
      }

      const closeFn = () => {
        modal.classList.remove('open');
        sessionStorage.setItem(`pm_splash_closed_${sp.id}`, '1');
      };
      document.getElementById('closeSplashBtn').addEventListener('click', closeFn);
      document.getElementById('splashOkBtn').addEventListener('click', closeFn);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeFn();
      });

      modal.classList.add('open');
    } catch {
      // ignore
    }
  }

  if (localStorage.getItem('pm_cookie_consent')) {
    tryShowSplash();
  } else {
    const waiter = setInterval(() => {
      if (localStorage.getItem('pm_cookie_consent')) {
        clearInterval(waiter);
        setTimeout(tryShowSplash, 350);
      }
    }, 400);
  }
}

// --- Sezione Prossimi Eventi ---
async function initUpcomingEvents() {
  const sec = document.getElementById('prossimi-eventi');
  const grid = document.getElementById('eventsGrid');
  if (!sec || !grid) return;

  try {
    const res = await fetch('/api/events');
    if (!res.ok) return;
    const data = await res.json();
    const events = data.events || [];
    if (!events.length) return;

    document.querySelectorAll('.nav-events-item').forEach((el) => {
      el.style.display = '';
    });
    sec.style.display = '';
    const visibleSections = Array.from(document.querySelectorAll('main > section.section')).filter(
      (s) => s.style.display !== 'none'
    );
    visibleSections.forEach((s, idx) => {
      s.classList.toggle('section-alt', idx % 2 === 1);
    });
    grid.innerHTML = events
      .map((ev) => {
        const when = ev.startsAt ? `Dal ${escapeHtml(ev.startsAt.replace('T', ' '))}` : `Fino al ${escapeHtml((ev.expiresAt || '').replace('T', ' '))}`;
        return `
          <article class="menu-card" style="cursor: pointer;" data-event-img="${escapeHtml(ev.image)}" data-event-title="${escapeHtml(ev.title || 'Evento Mercerie')}" data-event-subtitle="${escapeHtml(ev.subtitle || '')}">
            <div class="menu-card-row">
              <div class="menu-card-thumb" style="width: 110px; height: 140px;">
                <img src="${escapeHtml(ev.image)}" alt="${escapeHtml(ev.title || 'Locandina evento')}" loading="lazy" decoding="async" />
              </div>
              <div class="menu-card-body">
                <div class="menu-card-head">
                  <h3 class="menu-card-title">${escapeHtml(ev.title || 'Evento da Mercerie')}</h3>
                </div>
                <div class="menu-card-meta"><span class="badge">${when}</span></div>
                ${ev.subtitle ? `<p class="menu-card-desc">${escapeHtml(ev.subtitle)}</p>` : ''}
                <p style="font-size: 0.78rem; color: var(--accent-amber); margin-top: auto;">Clicca per ingrandire la locandina →</p>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    grid.addEventListener('click', (e) => {
      const card = e.target.closest('article[data-event-img]');
      if (!card) return;
      const modal = document.getElementById('eventSplashModal');
      const spImg = document.getElementById('splashImg');
      const titleEl = document.getElementById('splashTitle');
      const subEl = document.getElementById('splashSubtitle');
      if (modal && spImg) {
        spImg.src = card.dataset.eventImg;
        spImg.alt = card.dataset.eventTitle || '';
        if (titleEl) {
          if (card.dataset.eventTitle) {
            titleEl.textContent = card.dataset.eventTitle;
            titleEl.style.display = 'block';
          } else {
            titleEl.style.display = 'none';
          }
        }
        if (subEl) {
          if (card.dataset.eventSubtitle) {
            subEl.textContent = card.dataset.eventSubtitle;
            subEl.style.display = 'block';
          } else {
            subEl.style.display = 'none';
          }
        }
        const closeFn = () => modal.classList.remove('open');
        const closeBtn = document.getElementById('closeSplashBtn');
        const okBtn = document.getElementById('splashOkBtn');
        if (closeBtn) closeBtn.onclick = closeFn;
        if (okBtn) okBtn.onclick = closeFn;
        modal.onclick = (ev) => {
          if (ev.target === modal) closeFn();
        };
        modal.classList.add('open');
      }
    });
  } catch {
    // ignore
  }
}

// --- Fallback Statico per GitHub Pages ---
async function computeStaticAvailability(date, guests = 2, requestedZone = 'Indifferente') {
  const storedSettings = localStorage.getItem('pm_settings');
  const settings = storedSettings ? JSON.parse(storedSettings) : await (await fetch('data/settings.json')).json();
  const bookings = JSON.parse(localStorage.getItem('pm_bookings') || '[]');
  const slots = settings.slots || [];
  const occupancyCount = settings.occupancySlotsCount || 3;
  const zoneCapacities = settings.zoneCapacities || { 'Sala Ingresso': 20, 'Sala Interna': 20 };
  const totalCapacity = Object.values(zoneCapacities).reduce((a, b) => a + b, 0);

  const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
  const isTuesdayClosed = dayOfWeek === 2;
  const isWeekendLate = dayOfWeek === 5 || dayOfWeek === 6;
  const blockedDate = (settings.blockedDates || []).find((b) => b.date === date);
  const activeBookings = bookings.filter((b) => b.date === date && b.status === 'confirmed');

  const occ = slots.map(() => ({
    total: 0,
    byZone: Object.keys(zoneCapacities).reduce((acc, z) => ({ ...acc, [z]: 0 }), {})
  }));

  for (const b of activeBookings) {
    const startIdx = slots.indexOf(b.time);
    if (startIdx === -1) continue;
    const zKey = zoneCapacities[b.zone] !== undefined ? b.zone : 'Sala Ingresso';
    for (let i = 0; i < occupancyCount && startIdx + i < slots.length; i++) {
      occ[startIdx + i].total += b.guests;
      occ[startIdx + i].byZone[zKey] += b.guests;
    }
  }

  const now = new Date();
  const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const isToday = date === todayLocal;

  const visibleSlots = slots.filter((time) => {
    const isLate = (time === '23:30' || time === '00:00' || time === '00:30' || time === '01:00' || time === '01:30');
    if (!isWeekendLate && isLate) return false;
    if (!isToday) return true;
    const [hh, mm] = String(time).split(':').map(Number);
    const slotDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
    if (hh < 6) slotDate.setDate(slotDate.getDate() + 1);
    return slotDate.getTime() > now.getTime();
  });

  return {
    date,
    slots: visibleSlots.map((time) => {
      const idx = slots.indexOf(time);
      if (isTuesdayClosed) return { time, available: false, remaining: 0, reason: 'Chiuso (martedì)' };
      if (!isWeekendLate && (time === '23:30' || time === '00:00' || time === '00:30' || time === '01:00' || time === '01:30')) {
        return { time, available: false, remaining: 0, reason: 'Chiusura 24:00' };
      }
      if (blockedDate) return { time, available: false, remaining: 0, reason: blockedDate.reason || 'Chiuso' };
      const blockedSlot = (settings.blockedSlots || []).find((s) => s.date === date && s.time === time);
      if (blockedSlot) return { time, available: false, remaining: 0, reason: blockedSlot.reason || 'Non disponibile' };

      let minRem = Infinity;
      for (let i = 0; i < occupancyCount && idx + i < slots.length; i++) {
        const sOcc = occ[idx + i];
        const rem = requestedZone !== 'Indifferente' && zoneCapacities[requestedZone] !== undefined
          ? zoneCapacities[requestedZone] - (sOcc.byZone[requestedZone] || 0)
          : totalCapacity - sOcc.total;
        minRem = Math.min(minRem, rem);
      }
      const remaining = Math.max(0, minRem);
      return { time, available: remaining >= guests, remaining, reason: remaining >= guests ? null : 'Esaurito' };
    })
  };
}

function saveStaticBooking(payload) {
  const bookings = JSON.parse(localStorage.getItem('pm_bookings') || '[]');
  const code = `PM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`;
  const booking = {
    id: code,
    ...payload,
    source: 'web',
    status: 'confirmed',
    createdAt: new Date().toISOString()
  };
  bookings.push(booking);
  localStorage.setItem('pm_bookings', JSON.stringify(bookings));
  return { message: 'Prenotazione confermata!', booking };
}
