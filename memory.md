# Memory - PubMercerie

## Stato Attuale del Progetto
- **Stato**: Sito web completo, funzionale e testato (pronto per avvio locale o deploy).
- **Ultimo aggiornamento**: 2026-12-06
- **Obiettivo**: Sito web ufficiale per **Pub Mercerie** (Via Maiella 9, Piazza Sempione / Montesacro, Roma).

## Architettura e Stack Tecnologico
- **Backend**: Node.js + Express (`server.js`), porta default `3000` (configurabile via `PORT`).
- **Persistenza Dati**: File JSON atomici in `data/`:
  - `data/menu.json`: Tap List, Bottiglie/Lattine, Cocktail, Food & Sfizi.
  - `data/bookings.json`: Prenotazioni web e telefoniche con codice univoco `PM-XXXXXX`.
  - `data/settings.json`: Capienze per zona (`Interno: 24`, `Bancone: 8`, `Dehors: 12`), slot ogni 30 minuti (`18:00`–`00:30`), finestra occupazione (`3` slot = 1h30), date e slot bloccati.
- **Autenticazione Admin**: Token HMAC-SHA256 via `POST /api/admin/login` (password default `Mercerie2026!`, sovrascrivibile con `ADMIN_PASSWORD`).
- **QR Code**: Generazione dinamica SVG e PNG tramite pacchetto `qrcode` (`GET /api/qrcode`).

## Moduli Chiave
- `public/index.html` + `public/js/main.js`: Home responsive dark mode con Navbar fissa, Hero Section, Concept & Atmosfera, Anteprima Menu a tab, Prenotazione Tavoli con controllo anti-overbooking in tempo reale, Dove Siamo (Google Maps) e Modale QR.
- `public/menu.html` + `public/js/menu.js`: Vista `/menu` mobile-first ottimizzata per QR Code al tavolo, con filtri sticky e ricerca istantanea.
- `public/admin.html` + `public/js/admin.js`: Dashboard `/admin` protetta da password con tabella ordinabile (`makeTableSortable('#bookingsTable')`), inserimento prenotazioni telefoniche, blocchi date/orari, modifica capienze, editor menu e stampa locandina QR.
- `public/css/styles.css`: Design System dark mode (`#121212`, `#1E1E1E`, `#D99B26`, `#6E2626`, `#F4EFE6`, `Playfair Display` + `Plus Jakarta Sans`).

## Decisioni di Design & Fonti
- Ispirato a *Ex Mercerie* / *Mercerie di Piazza Sempione* (`@merceriedipiazzasempione` su Instagram, `Ex Mercerie` su Facebook, `ex-mercerie.eatbu.com`), integrando l'identità rionale di Piazza Sempione / Montesacro.
- Contatti configurati: `+39 324 663 0004`, `exmercerie@gmail.com`, Via Maiella 9, 00141 Roma (`41.9351, 12.5343`, con JSON-LD `BarOrPub` + `GeoCoordinates`).
