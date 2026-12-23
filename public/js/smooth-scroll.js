/* ==========================================================================
   MERCERIE — BISTROT SEMPIONE
   Scroll fluido con Lenis.js + Navigazione sezioni senza ancore (#) in URL
   ========================================================================== */

(function () {
  const SCROLL_TARGET_KEY = 'pm_scroll_target';
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lenis = null;

  function getNavbarOffset() {
    const header = document.querySelector('.navbar');
    return header ? -(header.offsetHeight + 10) : -78;
  }

  function initLenis() {
    if (prefersReducedMotion || typeof window.Lenis !== 'function') {
      return null;
    }
    const instance = new window.Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.4
    });

    function raf(time) {
      instance.raf(time);
      requestAnimationFrame(raf);
    }
    requestAnimationFrame(raf);

    window.pmLenis = instance;
    return instance;
  }

  function scrollToTarget(targetId) {
    if (!targetId) return false;
    if (targetId === 'top') {
      if (lenis) {
        lenis.scrollTo(0, { duration: 0.9 });
      } else {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      }
      return true;
    }

    const el = document.getElementById(targetId);
    if (!el) return false;

    const offset = getNavbarOffset();
    if (lenis) {
      lenis.scrollTo(el, { offset: offset, duration: 1.05 });
    } else {
      const top = el.getBoundingClientRect().top + window.scrollY + offset;
      window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    }
    return true;
  }

  function handlePendingScroll() {
    // 1. Eventuale ancora in ingresso da link esterni (#prenota, ecc.) -> scrolla e pulisce subito l'URL
    if (window.location.hash) {
      const rawHash = window.location.hash.slice(1);
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
      if (rawHash) {
        setTimeout(() => scrollToTarget(rawHash), 120);
        return;
      }
    }

    // 2. Eventuale sezione richiesta da una sottopagina (menu, privacy, cookie, conferma)
    try {
      const storedTarget = sessionStorage.getItem(SCROLL_TARGET_KEY);
      if (storedTarget) {
        sessionStorage.removeItem(SCROLL_TARGET_KEY);
        setTimeout(() => scrollToTarget(storedTarget), 120);
      }
    } catch {
      // Ignora errori storage
    }
  }

  function bindNavigationLinks() {
    document.querySelectorAll('[data-scroll-to]').forEach((el) => {
      el.addEventListener('click', (e) => {
        const targetId = (el.getAttribute('data-scroll-to') || '').trim();
        if (!targetId) return;

        // Se la sezione esiste nella pagina corrente -> scroll Lenis senza cambiare URL
        if (targetId === 'top' || document.getElementById(targetId)) {
          e.preventDefault();
          scrollToTarget(targetId);
          return;
        }

        // Se siamo in una sottopagina -> memorizza la destinazione e vai alla home pulita (./)
        e.preventDefault();
        try {
          sessionStorage.setItem(SCROLL_TARGET_KEY, targetId);
        } catch {
          // Fallback: navigazione semplice alla home
        }
        window.location.href = el.getAttribute('href') || './';
      });
    });

    // Difesa extra: intercetta eventuali ancore # residue create dinamicamente
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="#"]');
      if (!link || link.hasAttribute('data-scroll-to')) return;
      const href = link.getAttribute('href') || '';
      if (href.length > 1) {
        const id = href.slice(1);
        if (id === 'top' || document.getElementById(id)) {
          e.preventDefault();
          scrollToTarget(id);
        }
      }
    });
  }

  function init() {
    // Evita che modali interne restino bloccate dallo scroll Lenis
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.setAttribute('data-lenis-prevent', '');
    });

    lenis = initLenis();
    bindNavigationLinks();
    handlePendingScroll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
