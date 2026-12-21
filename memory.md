# Memory - PubMercerie

> **PROMEMORIA RICORRENTE (DA SEGNALARE AD OGNI SESSIONE):**
> Il progetto è attualmente in **DEV / bozza** (`https://manueleesposito77-hal.github.io/pub-mercerie/`). Prima della pubblicazione definitiva su dominio ufficiale, **ottimizzare la SEO completa** (meta tag avanzati, Open Graph `og:image` con URL assoluto, `robots.txt`, `sitemap.xml`, canonical URL, Google Search Console, Google Business Profile e verifica dati strutturati JSON-LD `BarOrPub`).

## Stato Attuale del Progetto
- **Stato**: Bozza in DEV pubblicata su GitHub Pages, in attesa dei dati definitivi dal titolare.
- **Ultimo aggiornamento**: 2026-12-21
- **Nome Locale**: **Mercerie — Bistrot Sempione** (Via Maiella 9, Roma — Montesacro / Piazza Sempione)
- **Contatti ufficiali (da Brief)**: `+39 333 744 2526`, `mercerie_sempione@outlook.it`
- **Orari reali (da Brief)**: Aperti tutti i giorni dalle 16:00 (Lun–Gio e Dom `16:00–24:00`, Ven–Sab `16:00–02:00`).
- **Ancora da definire (non pubblicato)**: Nomi dei cocktail signature (in attesa conferma di Simone).
- **Repository GitHub**: `https://github.com/manueleesposito77-HAL/pub-mercerie` (branch `main`)
- **Sito Live (GitHub Pages)**: `https://manueleesposito77-hal.github.io/pub-mercerie/`
  - Menu QR: `https://manueleesposito77-hal.github.io/pub-mercerie/menu.html`
  - Dashboard Staff: `https://manueleesposito77-hal.github.io/pub-mercerie/admin.html` (password default: `Mercerie2026!`)

## Architettura e Stack Tecnologico
- **Backend (Locale / Produzione Node.js)**: `server.js` (Express, porta `3000`, `npm start`) con persistenza JSON atomica in `data/`:
  - `data/menu.json`: Prezzario ufficiale da Brief: 4 Birre alla Spina (Heineken, Bulldog, Lagunitas IPA, Moretti La Rossa), Cocktail base tutti a €5 (Spritz, Grandi Classici, Personalizzati alla frutta), Vini alla mescita/bottiglia/La Vetrina (14 voci), Bottigliera (Gin, Vodka, Whisky, Tequila & Mezcal), Food (Taglieri €5/persona, Pinse €6–€9, Patatine €3, Mix verdure fritte €3).
  - `data/bookings.json`: Prenotazioni web e telefoniche (`PM-XXXXXX`).
  - `data/settings.json`: Capienze provvisorie (`Interno: 24`, `Bancone: 8`, `Dehors: 12`), slot ogni 30 min (`16:00–00:30`, con chiusura prenotazioni 24:00 Lun–Gio/Dom e 02:00 Ven–Sab), permanenza `3` slot (1h30).
- **Hosting Statico GitHub Pages (`/docs`)**:
  - Cartella `docs/` sincronizzata con `public/` (con `.nojekyll` e percorsi relativi).
  - Fallback automatico lato client (`main.js`, `menu.js`, `admin.js`) su `data/menu.json`, `data/settings.json` e `localStorage` quando `/api/*` non è disponibile.

## Funzionalità & Design Implementati
- **Identità Visiva & CSS (`public/css/styles.css`)**:
  - Dark mode `#121212`, card `#1E1E1E`, ambra/ottone `#D99B26`, bordeaux `#6E2626`, testo `#F4EFE6`, `Playfair Display` + `Plus Jakarta Sans`.
  - Design 100% Mobile-First e Responsive.
  - **Transizioni & Animazioni**: Scroll-reveal con `IntersectionObserver` (`.reveal`), barra di progresso scorrimento (`#scrollProgress`), separatore ornamentale (`.section-divider`), animazione tab menu (`fadeInPanel`), supporto `prefers-reduced-motion`.
  - **Immagini Reali, Logo & Color Grading**:
    - Logo ufficiale **Mercerie Sempione Bistrot (Since 1923)** estratto dal PDF `CamScanner 26-11-26 14.18.pdf` (`logo-mercerie.png`, `logo-icon.png` come favicon) su fondo crema caldo `#F4EFE6`, applicato in Navbar, Hero (`.hero-content` in colonna), e locandina QR `/admin`.
    - Hero con foto reale del bancone ritoccata (`hero-bg.jpg`, 122.2 KB, preload) + foto reali da `ex-mercerie.eatbu.com` (`real-1.jpg` .. `real-4.jpg`) con filtro CSS caldo ambra/bordeaux + vignettatura dark mode.
- **Mappa & GPS (`public/index.html`)**:
  - Coordinate GPS `41.9351° N, 12.5343° E` (Via Maiella 9, 00141 Roma), iframe Google Maps, pulsanti rapidi Google Maps / Apple Maps / Copia GPS, e JSON-LD `BarOrPub` + `GeoCoordinates`.
- **Dashboard Admin (`public/admin.html` + `public/js/admin.js`)**:
  - Login protetto, tabella prenotazioni ordinabile (`makeTableSortable('#bookingsTable')`), prenotazioni telefoniche manuali, blocchi date/orari, capienze per zona, editor menu con form dinamici per sezione, modifica voci, upload/rimozione foto (dimensione fissa `88×88px`) e generatore/stampa QR Code.
- **Documenti per il Titolare**:
  - `QUESTIONARIO_TITOLARE.md` e `QUESTIONARIO_TITOLARE_PubMercerie.pdf` pronti da inviare/stampare.

## Prossimi Passi (Quando si riprende il progetto)
1. Ricevere le risposte dal titolare tramite `QUESTIONARIO_TITOLARE_PubMercerie.pdf`.
2. Aggiornare `data/menu.json` (e `public/data/menu.json`, `docs/data/menu.json`) con i listini definitivi.
3. Tarare `data/settings.json` con la capienza reale dei tavoli/zone e l'eventuale nuova password admin.
4. Inserire Ragione Sociale, P.IVA e Privacy/Cookie Policy nel footer e deployare il backend Node.js (`server.js`) su hosting definitivo (es. Render/Railway) con dominio ufficiale.
5. **Ottimizzazione SEO pre-lancio**: `sitemap.xml`, `robots.txt`, canonical, `og:image` con URL definitivo, JSON-LD completo e collegamento Google Search Console / Google Business Profile.
