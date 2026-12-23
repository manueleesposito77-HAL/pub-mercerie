# Memory - PubMercerie

> **PROMEMORIA RICORRENTE (DA SEGNALARE AD OGNI SESSIONE):**
> Il sito è **live in HTTPS su Tophost** (`https://www.merceriesempione.it`) con SSL valido, redirect `HTTP → HTTPS` e `/index.html → /`, HSTS, SEO tecnica completa (`canonical`, Open Graph `og:image`, Twitter Card, JSON-LD `BarOrPub` con `legalName`/`vatID`/`taxID`, `Menu`/`BreadcrumbList`, `robots.txt`, `sitemap.xml`, `site.webmanifest`, `noindex` su `/admin` e `/conferma-prenotazione`), **Google Search Console collegata**, **Google Business Profile configurato (ID `11057784003507867277`, in attesa di verifica del locale)**, dati legali **Mercerie — Bistrot Sempione (P.IVA/C.F. `01400621007`)** nel footer e in `privacy-policy.html`, banner Cookie Policy e GDPR. Restano solo: **verifica Google Business Profile + caricamento foto**, cambio password `/admin` e link social definitivi.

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
  - `data/menu.json`: Prezzario ufficiale da Brief (aggiornato 23/12/2026): 4 Birre alla Spina (Heineken, Bulldog, Lagunitas IPA, Moretti La Rossa, allergeni 1, 12), 17 Cocktail tutti a €5 divisi singolarmente con ingredienti (7 Spritz senza soda — solo prosecco, 9 Grandi Classici, Personalizzati alla frutta; Signature ancora da confermare), Vini alla mescita/bottiglia/La Vetrina (14 voci, allergene 12), Bottigliera (Gin, Vodka, Whisky, Tequila & Mezcal), 16 voci Food con allergeni Reg. UE 1169/2011 e legenda in `menu.html` (3 Taglieri €5/persona, 9 Pinse €6–€9, Patatine/Potato Dippers €3, Mix verdure pastellate €3, Olive all'ascolana 6 pz €3,50, Supplì amatriciana €1,50 con allergeni da confermare).
  - `data/bookings.json`: Prenotazioni web e telefoniche (`PM-XXXXXX`).
  - `data/settings.json`: Capienze attuali (`Sala Ingresso: 20`, `Sala Interna: 20`), slot ogni 30 min (`16:00–01:30`, con chiusura prenotazioni 24:00 Lun–Gio/Dom e 02:00 Ven–Sab — ultima prenotazione 01:30), permanenza `3` slot (1h30).
- **Hosting Statico GitHub Pages (`/docs`)**:
  - Cartella `docs/` sincronizzata con `public/` (con `.nojekyll` e percorsi relativi).
  - Fallback automatico lato client (`main.js`, `menu.js`, `admin.js`) su `data/menu.json`, `data/settings.json` e `localStorage` quando `/api/*` non è disponibile.
- **Backend PHP per Hosting Apache/Tophost (`public/api/`)**:
  - `public/api/index.php` replica tutte le rotte `/api/*` di `server.js` (PHP 7.4+/8.x, zero dipendenze, salvataggio JSON atomico con `flock`, `admin_auth.json` separato con `password_hash`, supporto `X-Admin-Token` per Tophost, Meta Graph API v21.0, QR Code dataUrl, notifica email prenotazioni verso `prenotazioni@merceriesempione.it` via `mail()` PHP nativa su Tophost / SMTP opzionale).
  - **Protezioni anti-phishing / anti-spam / anti-abuse & Double Opt-In attive**: `formToken` HMAC **monouso** `GET /api/booking-token` (tempo minimo 2s, scadenza 2h, anti-replay), **Double Opt-In via email** (campo `email` obbligatorio, stato iniziale `pending_verification` scadenza 20 min, pagina `conferma-prenotazione.html` + `POST /api/bookings/verify` anti-scanner, email cliente con pulsante di attivazione + notifica a `prenotazioni@merceriesempione.it` solo dopo il click), honeypot invisibile `website`, verifica `Origin`/`Referer`, rate limiting per IP e per email in `data/rate_limit.json` (max 5 prenotazioni/15m, max 3 richieste/ora per email, max 8 login errati/15m), blocco link/shortener/email/HTML in nome/cognome/telefono/note e banner antifrode nelle email.
  - **DNS anti-spoofing configurato su Tophost (2026-12-23)**: SPF `v=spf1 include:_spf.th.seeweb.it ~all` e DMARC `_dmarc` `v=DMARC1; p=quarantine; rua=mailto:info@merceriesempione.it; adkim=r; aspf=r; pct=100` attivi e propagati.
  - `public/.htaccess`, `public/api/.htaccess`, `public/data/.htaccess` e `public/api/config.example.php` (da copiare sul server come `api/config.php`).

## Funzionalità & Design Implementati
- **Identità Visiva & CSS (`public/css/styles.css`)**:
  - Dark mode `#121212`, card `#1E1E1E`, ambra/ottone `#D99B26`, bordeaux `#6E2626`, testo `#F4EFE6`, `Fraunces` (optical size, display vintage/bistrot) + `Plus Jakarta Sans`.
  - Design 100% Mobile-First e Responsive.
  - **Transizioni & Animazioni**: Scroll-reveal con `IntersectionObserver` (`.reveal`), barra di progresso scorrimento (`#scrollProgress`), separatore ornamentale (`.section-divider`), animazione tab menu (`fadeInPanel`), supporto `prefers-reduced-motion`.
  - **Immagini Reali, Logo & Color Grading**:
    - Logo ufficiale **Mercerie Sempione Bistrot (Since 1923)** estratto dal PDF `CamScanner 26-11-26 14.18.pdf` (`logo-mercerie.png`, `logo-icon.png` come favicon) su fondo crema caldo `#F4EFE6`, applicato in Navbar, Hero (`.hero-content` in colonna), e locandina QR `/admin`.
    - Hero con foto reale del bancone ritoccata (`hero-bg.jpg`, 122.2 KB, preload) + foto reali da `ex-mercerie.eatbu.com` (`real-1.jpg` .. `real-4.jpg`) con filtro CSS caldo ambra/bordeaux + vignettatura dark mode.
- **Mappa & GPS (`public/index.html`)**:
  - Coordinate GPS `41.9351° N, 12.5343° E` (Via Maiella 9, 00141 Roma), iframe Google Maps, pulsanti rapidi Google Maps / Apple Maps / Copia GPS, e JSON-LD `BarOrPub` + `GeoCoordinates`.
- **Dashboard Admin (`public/admin.html` + `public/js/admin.js`)**:
  - Login protetto, tabella prenotazioni ordinabile (`makeTableSortable('#bookingsTable')`), prenotazioni telefoniche manuali, blocchi date/orari, capienze per zona (`Sala Ingresso (Sala TV & Partite)`, `Sala Interna (Tavoli, Bancone & TV)` — Saletta Lounge / Sala Primo Piano rimossa in quanto riservata), editor menu con form dinamici per sezione, modifica voci, upload/rimozione foto (`88×88px`), generatore/stampa QR Code con logo al centro, **Social Publisher** (anteprima `1080×1350`, upload foto, download/copia e pubblicazione API Meta) e tab **Sicurezza** (cambio password con hash SHA-256).
- **Social Kit & Integrazione Meta (Instagram & Facebook)**:
  - **Materiale grafico pronto** in `Materiale Grafico\Social Kit\`: `01_Profilo_IG_FB_1080x1080.png`, `02_Copertina_Facebook_1640x624.jpg`, 5 copertine Highlight IG (`03..07_Highlight_*.png`), 3 post 4:5 (`08..10_Post_*.jpg`) e `LEGGIMI_TESTI_SOCIAL.txt`.
  - **Cosa serve da Simone per creare i canali e attivare la pubblicazione automatica da `/admin`**:
    1. Creare Pagina Facebook + Account Professionale Instagram (collegati in Meta Business Suite) usando `mercerie_sempione@outlook.it` e `+39 333 744 2526`.
    2. Su `developers.facebook.com` creare App Business → da Graph API Explorer generare Token Pagina esteso (60 gg) con permessi `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`.
    3. Configurare sul server Node.js (`server.js` → `POST /api/admin/social/publish`) le variabili d'ambiente segrete: `META_PAGE_TOKEN`, `META_PAGE_ID`, `META_IG_USER_ID`, `PUBLIC_BASE_URL` (mai esporre il token nel frontend statico!).
    4. Aggiornare i link social nel sito (`index.html`) non appena i nuovi profili IG/FB sono online.
- **Privacy, GDPR & Cookie Policy (`privacy-policy.html`, `cookie-policy.html`, `js/cookie-consent.js`)**:
  - Banner cookie conforme alle Linee Guida Garante Privacy italiano (pulsanti di pari peso *Rifiuta non necessari* / *Accetta tutti*, *Personalizza*, chiusura `X`, validità 6 mesi, revoca dal footer *Preferenze Cookie*), blocco preventivo dell'iframe Google Maps (`data-consent-src`) con segnaposto e checkbox GDPR obbligatoria nel form prenotazioni.
  - Dati legali in footer, JSON-LD e sezione 1 di `privacy-policy.html`: **Mercerie — Bistrot Sempione**, P.IVA / C.F. **`01400621007`**, Via Maiella 9, 00141 Roma (RM).
- **Documenti per il Titolare**:
  - `QUESTIONARIO_TITOLARE.md` e `QUESTIONARIO_PubMercerie.pdf` pronti da inviare/stampare.

## Prossimi Passi (Quando si riprende il progetto)
1. Ricevere le risposte mancanti dal titolare (nomi cocktail signature, capienze reali esatte delle 3 sale, Ragione Sociale/P.IVA).
2. Ricevere da Simone il Token Meta esteso + ID Pagina FB / IG e configurare `.env` su hosting Node.js (`server.js`).
3. Inserire Ragione Sociale, P.IVA e Privacy/Cookie Policy nel footer e deployare `server.js` su dominio ufficiale.
4. **Ottimizzazione SEO pre-lancio**: `sitemap.xml`, `robots.txt`, canonical, `og:image` con URL definitivo, JSON-LD completo e collegamento Google Search Console / Google Business Profile.
