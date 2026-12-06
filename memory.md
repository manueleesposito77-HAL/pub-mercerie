# Memory - PubMercerie

## Stato Attuale del Progetto
- **Stato**: Bozza completa, ottimizzata e pubblicata online su GitHub Pages, in attesa dei dati definitivi dal titolare.
- **Ultimo aggiornamento**: 2026-12-06
- **Repository GitHub**: `https://github.com/manueleesposito77-HAL/pub-mercerie` (branch `main`)
- **Sito Live (GitHub Pages)**: `https://manueleesposito77-hal.github.io/pub-mercerie/`
  - Menu QR: `https://manueleesposito77-hal.github.io/pub-mercerie/menu.html`
  - Dashboard Staff: `https://manueleesposito77-hal.github.io/pub-mercerie/admin.html` (password default: `Mercerie2026!`)

## Architettura e Stack Tecnologico
- **Backend (Locale / Produzione Node.js)**: `server.js` (Express, porta `3000`, `npm start`) con persistenza JSON atomica in `data/`:
  - `data/menu.json`: Tap List, Bottiglie/Lattine, Signature & Classici, Food & Sfizi (include Guacamole Espresso & Nachos).
  - `data/bookings.json`: Prenotazioni web e telefoniche (`PM-XXXXXX`).
  - `data/settings.json`: Capienze provvisorie (`Interno: 24`, `Bancone: 8`, `Dehors: 12`), slot ogni 30 min (`18:00–00:30`), permanenza `3` slot (1h30), orari `Mar-Dom 18:00 - 02:00 (Lunedì chiuso)`.
- **Hosting Statico GitHub Pages (`/docs`)**:
  - Cartella `docs/` sincronizzata con `public/` (con `.nojekyll` e percorsi relativi).
  - Fallback automatico lato client (`main.js`, `menu.js`, `admin.js`) su `data/menu.json`, `data/settings.json` e `localStorage` quando `/api/*` non è disponibile.

## Funzionalità & Design Implementati
- **Identità Visiva & CSS (`public/css/styles.css`)**:
  - Dark mode `#121212`, card `#1E1E1E`, ambra/ottone `#D99B26`, bordeaux `#6E2626`, testo `#F4EFE6`, `Playfair Display` + `Plus Jakarta Sans`.
  - Design 100% Mobile-First e Responsive.
  - **Transizioni & Animazioni**: Scroll-reveal con `IntersectionObserver` (`.reveal`), barra di progresso scorrimento (`#scrollProgress`), separatore ornamentale (`.section-divider`), animazione tab menu (`fadeInPanel`), supporto `prefers-reduced-motion`.
  - **Immagini Reali & Color Grading**: Foto reali scaricate da `ex-mercerie.eatbu.com` (`real-1.jpg` .. `real-5.jpg`), compresse in JPEG progressivo (Hero `real-5.jpg` 210.4 KB con preload, galleria 19–78 KB) con filtro CSS caldo ambra/bordeaux + vignettatura dark mode e nessun riferimento a cassetti/cassettiere.
- **Mappa & GPS (`public/index.html`)**:
  - Coordinate GPS `41.9351° N, 12.5343° E` (Via Maiella 9, 00141 Roma), iframe Google Maps, pulsanti rapidi Google Maps / Apple Maps / Copia GPS, e JSON-LD `BarOrPub` + `GeoCoordinates`.
- **Dashboard Admin (`public/admin.html` + `public/js/admin.js`)**:
  - Login protetto, tabella prenotazioni ordinabile (`makeTableSortable('#bookingsTable')`), prenotazioni telefoniche manuali, blocchi date/orari, capienze per zona, editor menu e generatore/stampa QR Code.
- **Documenti per il Titolare**:
  - `QUESTIONARIO_TITOLARE.md` e `QUESTIONARIO_TITOLARE_PubMercerie.pdf` pronti da inviare/stampare.

## Prossimi Passi (Quando si riprende il progetto)
1. Ricevere le risposte dal titolare tramite `QUESTIONARIO_TITOLARE_PubMercerie.pdf`.
2. Aggiornare `data/menu.json` (e `public/data/menu.json`, `docs/data/menu.json`) con i listini definitivi.
3. Tarare `data/settings.json` con la capienza reale dei tavoli/zone e l'eventuale nuova password admin.
4. Inserire Ragione Sociale, P.IVA e Privacy/Cookie Policy nel footer e deployare il backend Node.js (`server.js`) su hosting definitivo (es. Render/Railway) con dominio ufficiale.
