/* ==========================================================================
   MERCERIE — BISTROT SEMPIONE
   Gestione Consenso Cookie GDPR & Blocco Preventivo Embed (Google Maps)
   ========================================================================== */

(function () {
  const STORAGE_KEY = 'pm_cookie_consent';
  const CONSENT_VERSION = 1;
  const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000; // 6 mesi (Linee Guida Garante Privacy)

  function readConsent() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== CONSENT_VERSION || typeof parsed.ts !== 'number') return null;
      if (Date.now() - parsed.ts > MAX_AGE_MS) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return {
        necessary: true,
        externalMaps: Boolean(parsed.externalMaps),
        ts: parsed.ts,
        v: CONSENT_VERSION
      };
    } catch {
      return null;
    }
  }

  function saveConsent(externalMaps) {
    const record = {
      v: CONSENT_VERSION,
      necessary: true,
      externalMaps: Boolean(externalMaps),
      ts: Date.now()
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignora eventuali errori di storage (es. modalita' privata restrittiva)
    }
    applyConsent(record);
    return record;
  }

  function loadDeferredMaps() {
    document.querySelectorAll('iframe[data-consent-src]').forEach((iframe) => {
      if (!iframe.getAttribute('src')) {
        iframe.setAttribute('src', iframe.getAttribute('data-consent-src'));
      }
      iframe.style.display = 'block';
    });
    document.querySelectorAll('.map-consent-placeholder').forEach((ph) => {
      ph.style.display = 'none';
    });
  }

  function blockDeferredMaps() {
    document.querySelectorAll('iframe[data-consent-src]').forEach((iframe) => {
      iframe.removeAttribute('src');
      iframe.style.display = 'none';
    });
    document.querySelectorAll('.map-consent-placeholder').forEach((ph) => {
      ph.style.display = 'flex';
    });
  }

  function applyConsent(consent) {
    if (consent && consent.externalMaps) {
      loadDeferredMaps();
    } else {
      blockDeferredMaps();
    }
  }

  function buildUi() {
    if (document.getElementById('cookieBanner')) return;

    const banner = document.createElement('div');
    banner.id = 'cookieBanner';
    banner.className = 'cookie-banner-backdrop';
    banner.setAttribute('data-lenis-prevent', '');
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-modal', 'true');
    banner.setAttribute('aria-labelledby', 'cookieBannerTitle');
    banner.innerHTML = `
      <div class="cookie-banner">
        <button type="button" class="cookie-close-btn" id="cbCloseBtn" aria-label="Chiudi e rifiuta cookie non necessari">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </button>
        <div class="cookie-banner-logo">
          <img src="images/logo-mercerie.png" alt="Mercerie — Bistrot Sempione" />
        </div>
        <div class="cookie-banner-copy">
          <h3 class="cookie-banner-title" id="cookieBannerTitle">Rispetto della privacy e gestione cookie</h3>
          <p>
            <strong>Noi rispettiamo la tua privacy.</strong> I dati che inserirai in questo sito non saranno ceduti a terzi,
            ma saranno usati unicamente per lo scopo per cui vengono richiesti (es. prenotazione tavoli).
            Usiamo solo strumenti tecnici necessari e, con il tuo consenso, la mappa interattiva di Google Maps.
            Leggi la <a href="cookie-policy.html">Cookie Policy</a> e l'<a href="privacy-policy.html">Informativa Privacy (GDPR)</a>.
          </p>
        </div>
        <div class="cookie-banner-actions">
          <button type="button" class="btn btn-outline btn-sm cookie-btn-equal" id="cbRejectBtn">Rifiuta non necessari</button>
          <button type="button" class="btn btn-primary btn-sm cookie-btn-equal" id="cbAcceptBtn">Accetta tutti</button>
        </div>
        <button type="button" class="cookie-prefs-link" id="cbPrefsBtn">Personalizza preferenze</button>
      </div>
    `;

    const modal = document.createElement('div');
    modal.id = 'cookiePrefsModal';
    modal.className = 'modal-backdrop';
    modal.setAttribute('data-lenis-prevent', '');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'cookiePrefsTitle');
    modal.innerHTML = `
      <div class="modal-box cookie-prefs-box">
        <div class="cookie-prefs-head">
          <div class="cookie-prefs-brand">
            <span class="cookie-prefs-logo-wrap">
              <img src="images/logo-mercerie.png" alt="Mercerie" />
            </span>
            <h3 id="cookiePrefsTitle">Preferenze Cookie</h3>
          </div>
          <button type="button" class="cookie-close-btn" id="cpCloseBtn" aria-label="Chiudi finestra preferenze">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
        <p class="cookie-prefs-intro">
          Puoi scegliere liberamente quali servizi attivare. La modifica ha effetto immediato e puoi cambiarla in ogni momento dal footer.
        </p>

        <div class="cookie-pref-item">
          <div>
            <strong>Tecnici necessari</strong>
            <p>Indispensabili per ricordare la tua scelta cookie e per il funzionamento del sito.</p>
          </div>
          <span class="cookie-always-on">Sempre attivi</span>
        </div>

        <label class="cookie-pref-item cookie-pref-toggle" for="cpMapsToggle">
          <div>
            <strong>Mappe e contenuti esterni (Google Maps)</strong>
            <p>Abilita la mappa interattiva di Via Maiella 9. Richiede trasmissione dati verso Google.</p>
          </div>
          <input type="checkbox" id="cpMapsToggle" class="cookie-switch" />
        </label>

        <div class="cookie-prefs-actions">
          <button type="button" class="btn btn-outline btn-sm" id="cpRejectAllBtn">Solo necessari</button>
          <button type="button" class="btn btn-primary btn-sm" id="cpSaveBtn">Salva preferenze</button>
        </div>
      </div>
    `;

    document.body.appendChild(banner);
    document.body.appendChild(modal);

    const hideBanner = () => {
      banner.classList.remove('is-visible');
      if (window.pmLenis && typeof window.pmLenis.start === 'function') window.pmLenis.start();
    };
    const showBanner = () => {
      banner.classList.add('is-visible');
      if (window.pmLenis && typeof window.pmLenis.stop === 'function') window.pmLenis.stop();
    };
    const openPrefs = () => {
      const current = readConsent();
      document.getElementById('cpMapsToggle').checked = Boolean(current && current.externalMaps);
      modal.classList.add('open');
    };
    const closePrefs = () => modal.classList.remove('open');

    document.getElementById('cbAcceptBtn').addEventListener('click', () => {
      saveConsent(true);
      hideBanner();
    });
    document.getElementById('cbRejectBtn').addEventListener('click', () => {
      saveConsent(false);
      hideBanner();
    });
    document.getElementById('cbCloseBtn').addEventListener('click', () => {
      saveConsent(false);
      hideBanner();
    });
    document.getElementById('cbPrefsBtn').addEventListener('click', openPrefs);

    document.getElementById('cpCloseBtn').addEventListener('click', closePrefs);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePrefs();
    });
    document.getElementById('cpRejectAllBtn').addEventListener('click', () => {
      saveConsent(false);
      closePrefs();
      hideBanner();
    });
    document.getElementById('cpSaveBtn').addEventListener('click', () => {
      const allowMaps = document.getElementById('cpMapsToggle').checked;
      saveConsent(allowMaps);
      closePrefs();
      hideBanner();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (modal.classList.contains('open')) {
        closePrefs();
      } else if (banner.classList.contains('is-visible')) {
        saveConsent(false);
        hideBanner();
      }
    });

    window.pmOpenCookieSettings = openPrefs;
    window.pmShowCookieBanner = showBanner;
  }

  function init() {
    buildUi();
    const consent = readConsent();
    applyConsent(consent);

    const isLegalPage = /\/(privacy-policy|cookie-policy)(\.html)?\/?$/i.test(window.location.pathname);
    if (!consent && !isLegalPage) {
      window.pmShowCookieBanner();
    }

    document.querySelectorAll('.js-cookie-settings').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        window.pmOpenCookieSettings();
      });
    });

    document.querySelectorAll('.js-load-map-once').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveConsent(true);
        const banner = document.getElementById('cookieBanner');
        if (banner) banner.classList.remove('is-visible');
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
