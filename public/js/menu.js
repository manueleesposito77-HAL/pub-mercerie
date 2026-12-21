/* ==========================================================================
   PUB MERCERIE - Menu Digitale QR Logic
   ========================================================================== */

document.addEventListener('DOMContentLoaded', async () => {
  const container = document.getElementById('menuContent');
  const filterBtns = document.querySelectorAll('#menuFilterTabs .tab-btn');
  const searchInput = document.getElementById('menuSearchInput');

  let menuData = {};
  let activeCategory = 'all';
  let searchQuery = '';

  const sectionLabels = {
    tapList: 'Birre alla Spina',
    cocktails: 'Cocktail — Tutti a €5',
    wines: 'Vini alla Mescita, Bottiglie & La Vetrina',
    spirits: 'Bottigliera (Gin, Vodka, Whisky, Tequila & Mezcal)',
    food: 'Food (Taglieri, Pinse & Fritti)'
  };

  try {
    let res = await fetch('/api/menu?public=1');
    if (!res.ok) throw new Error('fallback');
    menuData = await res.json();
    render();
  } catch {
    try {
      const localStored = localStorage.getItem('pm_menu');
      if (localStored) {
        menuData = JSON.parse(localStored);
      } else {
        const res = await fetch('data/menu.json');
        menuData = await res.json();
      }
      for (const k of Object.keys(menuData)) {
        menuData[k] = (menuData[k] || []).filter((i) => i.available !== false);
      }
      render();
    } catch {
      container.innerHTML = '<div class="alert alert-error">Errore nel caricamento del menu. Riprova tra poco.</div>';
    }
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      filterBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeCategory = btn.dataset.cat;
      render();
    });
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    render();
  });

  function render() {
    const keys = activeCategory === 'all' ? ['tapList', 'cocktails', 'wines', 'spirits', 'food'] : [activeCategory];
    let html = '';

    for (const key of keys) {
      const items = (menuData[key] || []).filter((item) => {
        if (!searchQuery) return true;
        const haystack = [
          item.name,
          item.brewery,
          item.style,
          item.category,
          item.description,
          item.ingredients,
          item.aromaProfile
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(searchQuery);
      });

      if (!items.length) continue;

      html += `
        <section class="menu-section-block">
          <h2 class="menu-section-heading">${sectionLabels[key]}</h2>
          <div class="menu-grid">
            ${items.map(renderCard).join('')}
          </div>
        </section>
      `;
    }

    container.innerHTML = html || '<p style="color: var(--text-secondary); padding: 2rem 0;">Nessuna voce trovata per la ricerca selezionata.</p>';
  }

  function renderCard(item) {
    const badges = [];
    if (item.style) badges.push(`<span class="badge">${esc(item.style)}</span>`);
    if (item.abv) badges.push(`<span class="badge badge-bordeaux">${esc(item.abv)} ABV</span>`);
    if (item.format) badges.push(`<span class="badge">${esc(item.format)}</span>`);
    if (item.category) badges.push(`<span class="badge">${esc(item.category)}</span>`);

    const sub = item.brewery || item.aromaProfile || '';
    const desc = item.description || item.ingredients || '';
    const allergens = item.allergens ? `<p style="font-size: 0.76rem; color: var(--text-muted); margin-top: 0.3rem;">Allergeni: ${esc(item.allergens)}</p>` : '';
    const thumb = item.image
      ? `<div class="menu-card-thumb"><img src="${esc(item.image)}" alt="${esc(item.name)}" loading="lazy" decoding="async" /></div>`
      : '';

    return `
      <article class="menu-card">
        <div class="menu-card-row">
          ${thumb}
          <div class="menu-card-body">
            <div>
              <div class="menu-card-head">
                <h3 class="menu-card-title">${esc(item.name)}</h3>
                <span class="menu-card-price">${esc(item.price)}</span>
              </div>
              <div class="menu-card-meta" style="margin-top: 0.45rem;">${badges.join('')}</div>
            </div>
            ${sub ? `<p style="font-size: 0.82rem; color: var(--accent-amber); font-weight: 500;">${esc(sub)}</p>` : ''}
            ${desc ? `<p class="menu-card-desc">${esc(desc)}</p>` : ''}
            ${allergens}
          </div>
        </div>
      </article>
    `;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
});
