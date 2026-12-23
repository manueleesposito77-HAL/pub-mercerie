<?php
/**
 * PUB MERCERIE — Configurazione server PHP (Tophost)
 *
 * Copia questo file come `api/config.php` SUL SERVER (non committare su Git!).
 * NON inserire qui le credenziali di cPanel, FTP o email: solo i valori runtime.
 */

return [
    // URL pubblico del sito (https dopo attivazione SSL su Tophost)
    'PUBLIC_BASE_URL' => 'https://www.merceriesempione.it',

    // Password iniziale per /admin (una volta cambiata da /admin -> Sicurezza,
    // viene salvata come hash bcrypt in data/admin_auth.json)
    'ADMIN_PASSWORD' => 'INSERISCI_UNA_PASSWORD_FORTE',

    // Stringa casuale lunga (64 caratteri hex) per firmare i token di sessione
    'TOKEN_SECRET' => '',

    // Pubblicazione automatica Meta (opzionale)
    'META_GRAPH_API_VERSION' => 'v21.0',
    'META_PAGE_TOKEN' => '',
    'META_PAGE_ID' => '',
    'META_IG_USER_ID' => '',

    // Notifiche email prenotazioni (SMTP Tophost con fallback a mail())
    'BOOKING_NOTIFY_EMAIL' => 'prenotazioni@merceriesempione.it',
    'MAIL_FROM_ADDRESS' => 'info@merceriesempione.it',
    'MAIL_FROM_NAME' => 'Mercerie — Bistrot Sempione',
    'MAIL_SMTP_HOST' => 'mail.tophost.it',
    'MAIL_SMTP_PORT' => 465,
    'MAIL_SMTP_SECURE' => 'ssl',
    'MAIL_USERNAME' => '',
    'MAIL_PASSWORD' => '',
];
