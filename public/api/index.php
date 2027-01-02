<?php
/**
 * PUB MERCERIE (Mercerie — Bistrot Sempione)
 * Backend PHP equivalente a server.js per hosting Apache + PHP (Tophost)
 *
 * Compatibile con PHP 7.4+ e PHP 8.x, zero dipendenze esterne.
 * NON richiede CHMOD 777 su Tophost.
 */

declare(strict_types=1);

// Evita che warning HTML rompano le risposte JSON e impedisce ID sessione negli URL
@ini_set('display_errors', '0');
@ini_set('session.use_trans_sid', '0');
@ini_set('session.use_only_cookies', '1');
error_reporting(E_ALL);

date_default_timezone_set('Europe/Rome');

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

// --- Helper compatibili PHP 7.4+ ---
function pm_starts_with(string $haystack, string $needle): bool {
    return $needle === '' || strpos($haystack, $needle) === 0;
}

function pm_ends_with(string $haystack, string $needle): bool {
    if ($needle === '') return true;
    $len = strlen($needle);
    return substr($haystack, -$len) === $needle;
}

function pm_base64url_encode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function pm_base64url_decode(string $data): string {
    $rem = strlen($data) % 4;
    if ($rem > 0) {
        $data .= str_repeat('=', 4 - $rem);
    }
    $decoded = base64_decode(strtr($data, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}

function pm_json_response($payload, int $status = 200): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// Gestione preflight OPTIONS
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// --- Caricamento Configurazione (config.php -> .env -> getenv -> default) ---
function pm_load_dotenv(string $path): array {
    $vars = [];
    if (!is_file($path) || !is_readable($path)) {
        return $vars;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return $vars;
    }
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || pm_starts_with($line, '#')) continue;
        $pos = strpos($line, '=');
        if ($pos === false) continue;
        $key = trim(substr($line, 0, $pos));
        $val = trim(substr($line, $pos + 1));
        if ($key === '') continue;
        if (strlen($val) >= 2 && (
            ($val[0] === '"' && substr($val, -1) === '"') ||
            ($val[0] === "'" && substr($val, -1) === "'")
        )) {
            $val = substr($val, 1, -1);
        }
        $vars[$key] = $val;
    }
    return $vars;
}

$CONFIG = [];
$configFile = __DIR__ . '/config.php';
if (is_file($configFile)) {
    $loaded = require $configFile;
    if (is_array($loaded)) {
        $CONFIG = $loaded;
    }
}

$dotenvFile = dirname(__DIR__) . '/.env';
$DOTENV = pm_load_dotenv($dotenvFile);

function pm_env(string $key, string $default = ''): string {
    global $CONFIG, $DOTENV;
    if (isset($CONFIG[$key]) && $CONFIG[$key] !== '') {
        return (string)$CONFIG[$key];
    }
    if (isset($DOTENV[$key]) && $DOTENV[$key] !== '') {
        return (string)$DOTENV[$key];
    }
    $val = getenv($key);
    if ($val !== false && $val !== '') {
        return (string)$val;
    }
    return $default;
}

// --- Percorsi file dati (struttura Tophost htdocs/data con fallback repo) ---
$ROOT_DIR = dirname(__DIR__);
$DATA_DIR = $ROOT_DIR . '/data';
if (!is_dir($DATA_DIR) && is_dir(dirname($ROOT_DIR) . '/data')) {
    $DATA_DIR = dirname($ROOT_DIR) . '/data';
}
if (!is_dir($DATA_DIR)) {
    @mkdir($DATA_DIR, 0755, true);
}

$MENU_FILE = $DATA_DIR . '/menu.json';
$BOOKINGS_FILE = $DATA_DIR . '/bookings.json';
$SETTINGS_FILE = $DATA_DIR . '/settings.json';
$SPLASH_FILE = $DATA_DIR . '/splash.json';
$ADMIN_AUTH_FILE = $DATA_DIR . '/admin_auth.json';
$RATE_LIMIT_FILE = $DATA_DIR . '/rate_limit.json';
$UPLOAD_DIR = $ROOT_DIR . '/uploads';

// --- Persistenza JSON atomica con file lock ---
function pm_read_json(string $filePath, $fallback) {
    if (!is_file($filePath)) {
        return $fallback;
    }
    $fp = @fopen($filePath, 'rb');
    if (!$fp) {
        return $fallback;
    }
    @flock($fp, LOCK_SH);
    $content = stream_get_contents($fp);
    @flock($fp, LOCK_UN);
    fclose($fp);

    if ($content === false || trim($content) === '') {
        return $fallback;
    }
    $decoded = json_decode($content, true);
    return (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) ? $decoded : $fallback;
}

function pm_write_json(string $filePath, $data): void {
    $dir = dirname($filePath);
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        pm_json_response(['error' => 'Errore serializzazione dati.'], 500);
    }
    $lockFile = $filePath . '.lock';
    $lockFp = @fopen($lockFile, 'cb');
    if ($lockFp) {
        @flock($lockFp, LOCK_EX);
    }
    $tmpFile = $filePath . '.tmp';
    $written = @file_put_contents($tmpFile, $json);
    if ($written === false || !@rename($tmpFile, $filePath)) {
        @unlink($tmpFile);
        if ($lockFp) {
            @flock($lockFp, LOCK_UN);
            fclose($lockFp);
        }
        pm_json_response(['error' => 'Impossibile salvare i dati sul server. Verifica i permessi della cartella data/.'], 500);
    }
    if ($lockFp) {
        @flock($lockFp, LOCK_UN);
        fclose($lockFp);
    }
}

// --- Secret Token persistente (evita invalidazioni ad ogni richiesta PHP) ---
function pm_get_token_secret(): string {
    global $ADMIN_AUTH_FILE;
    $envSecret = pm_env('TOKEN_SECRET', '');
    if ($envSecret !== '') {
        return $envSecret;
    }
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    if (!empty($auth['tokenSecret']) && is_string($auth['tokenSecret'])) {
        return $auth['tokenSecret'];
    }
    $auth['tokenSecret'] = bin2hex(random_bytes(32));
    pm_write_json($ADMIN_AUTH_FILE, $auth);
    return $auth['tokenSecret'];
}

// --- Autenticazione Admin ---
function pm_get_request_token(): string {
    // 1. Header custom X-Admin-Token (compatibile con Tophost PHP che blocca Authorization)
    if (!empty($_SERVER['HTTP_X_ADMIN_TOKEN'])) {
        return trim((string)$_SERVER['HTTP_X_ADMIN_TOKEN']);
    }
    // 2. Authorization: Bearer <token>
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($authHeader === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                $lk = strtolower((string)$k);
                if ($lk === 'authorization') {
                    $authHeader = (string)$v;
                } elseif ($lk === 'x-admin-token' && trim((string)$v) !== '') {
                    return trim((string)$v);
                }
            }
        }
    }
    if (pm_starts_with($authHeader, 'Bearer ')) {
        return trim(substr($authHeader, 7));
    }
    return '';
}

function pm_get_token_version(): int {
    global $ADMIN_AUTH_FILE;
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $v = isset($auth['tokenVersion']) ? (int)$auth['tokenVersion'] : 1;
    return max(1, $v);
}

function pm_create_token(): string {
    $payload = pm_base64url_encode((string)json_encode([
        'role' => 'admin',
        'v' => pm_get_token_version(),
        'exp' => (time() + 2 * 3600) * 1000
    ]));
    $sig = pm_base64url_encode(hash_hmac('sha256', $payload, pm_get_token_secret(), true));
    return $payload . '.' . $sig;
}

function pm_verify_token(string $token): bool {
    if ($token === '' || strpos($token, '.') === false) {
        return false;
    }
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) {
        return false;
    }
    [$payload, $sig] = $parts;
    $expected = pm_base64url_encode(hash_hmac('sha256', $payload, pm_get_token_secret(), true));
    if (!hash_equals($expected, $sig)) {
        return false;
    }
    $data = json_decode(pm_base64url_decode($payload), true);
    if (!is_array($data) || empty($data['exp']) || ($data['role'] ?? '') !== 'admin') {
        return false;
    }
    if ((int)($data['v'] ?? 0) !== pm_get_token_version()) {
        return false;
    }
    return ((int)$data['exp']) > (time() * 1000);
}

function pm_require_admin(): void {
    $token = pm_get_request_token();
    if (!pm_verify_token($token)) {
        pm_json_response(['error' => 'Non autorizzato. Effettua il login.'], 401);
    }
}

function pm_verify_admin_password(string $password): bool {
    global $ADMIN_AUTH_FILE;
    if ($password === '') {
        return false;
    }
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    if (!empty($auth['passwordHash']) && is_string($auth['passwordHash'])) {
        return password_verify($password, $auth['passwordHash']);
    }
    $envPass = pm_env('ADMIN_PASSWORD', '');
    if ($envPass !== '') {
        return hash_equals($envPass, $password);
    }
    return false;
}

function pm_save_admin_password(string $newPassword): void {
    global $ADMIN_AUTH_FILE, $SETTINGS_FILE;
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $auth['passwordHash'] = password_hash($newPassword, PASSWORD_DEFAULT);
    $auth['tokenVersion'] = pm_get_token_version() + 1;
    $auth['updatedAt'] = gmdate('c');
    pm_write_json($ADMIN_AUTH_FILE, $auth);

    // Rimuove eventuale vecchio hash SHA-256 da settings.json per non esporlo
    $settings = pm_read_json($SETTINGS_FILE, []);
    if (isset($settings['adminPasswordHash'])) {
        unset($settings['adminPasswordHash']);
        pm_write_json($SETTINGS_FILE, $settings);
    }
}

function pm_read_body(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (json_last_error() !== JSON_ERROR_NONE || !is_array($decoded)) {
        pm_json_response(['error' => 'Payload JSON non valido.'], 400);
    }
    return $decoded;
}

function pm_get_base_url(): string {
    $configured = rtrim(pm_env('PUBLIC_BASE_URL', ''), '/');
    if ($configured !== '') {
        return $configured;
    }
    $rawHost = strtolower(preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
    $allowedHosts = ['www.merceriesempione.it', 'merceriesempione.it', 'localhost', '127.0.0.1'];
    if (!in_array($rawHost, $allowedHosts, true)) {
        return 'https://www.merceriesempione.it';
    }
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (isset($_SERVER['SERVER_PORT']) && (string)$_SERVER['SERVER_PORT'] === '443')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
    $scheme = $isHttps ? 'https' : 'http';
    return $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? 'www.merceriesempione.it');
}

function pm_validate_image_data_url(string $image, int $maxBytes = 5242880): bool {
    if (!preg_match('#^data:image/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\r\n]+)$#', $image, $m)) {
        return false;
    }
    $binary = base64_decode($m[2], true);
    return $binary !== false && strlen($binary) > 0 && strlen($binary) <= $maxBytes;
}

// --- Protezioni Anti-Phishing, Anti-Spam, Anti-CSRF & Rate Limiting ---
function pm_get_client_ip_hash(): string {
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    return substr(hash('sha256', $ip . '|' . pm_get_token_secret()), 0, 24);
}

function pm_rate_limit_check(string $bucket, int $maxHits, int $windowSec, bool $recordNow = false): bool {
    global $RATE_LIMIT_FILE;
    $now = time();
    $key = $bucket . ':' . pm_get_client_ip_hash();
    $store = pm_read_json($RATE_LIMIT_FILE, []);
    $changed = false;

    // Pulizia voci scadute (> 2 ore), ignorando bucket non numerici come used_form_nonces
    foreach ($store as $k => $timestamps) {
        if ($k === 'used_form_nonces') {
            continue;
        }
        if (!is_array($timestamps)) {
            unset($store[$k]);
            $changed = true;
            continue;
        }
        $fresh = array_values(array_filter($timestamps, function ($t) use ($now): bool {
            return is_numeric($t) && ($now - (int)$t) < 7200;
        }));
        if (count($fresh) !== count($timestamps)) {
            $changed = true;
        }
        if (count($fresh) === 0) {
            unset($store[$k]);
        } else {
            $store[$k] = $fresh;
        }
    }

    $hits = array_values(array_filter($store[$key] ?? [], function ($t) use ($now, $windowSec): bool {
        return ($now - (int)$t) < $windowSec;
    }));

    if (count($hits) >= $maxHits) {
        if ($changed) {
            pm_write_json($RATE_LIMIT_FILE, $store);
        }
        return false;
    }

    if ($recordNow) {
        $store[$key][] = $now;
        $changed = true;
    }
    if ($changed) {
        pm_write_json($RATE_LIMIT_FILE, $store);
    }
    return true;
}

function pm_rate_limit_record(string $bucket): void {
    global $RATE_LIMIT_FILE;
    $now = time();
    $key = $bucket . ':' . pm_get_client_ip_hash();
    $store = pm_read_json($RATE_LIMIT_FILE, []);
    $list = isset($store[$key]) && is_array($store[$key]) ? $store[$key] : [];
    $list[] = $now;
    $store[$key] = array_values(array_filter($list, function ($t) use ($now): bool {
        return is_numeric($t) && ($now - (int)$t) < 7200;
    }));
    pm_write_json($RATE_LIMIT_FILE, $store);
}

function pm_rate_limit_clear(string $bucket): void {
    global $RATE_LIMIT_FILE;
    $key = $bucket . ':' . pm_get_client_ip_hash();
    $store = pm_read_json($RATE_LIMIT_FILE, []);
    if (isset($store[$key])) {
        unset($store[$key]);
        pm_write_json($RATE_LIMIT_FILE, $store);
    }
}

function pm_create_form_token(): string {
    $payload = pm_base64url_encode((string)json_encode([
        'typ' => 'booking_form',
        'iat' => time(),
        'n' => bin2hex(random_bytes(8))
    ]));
    $sig = pm_base64url_encode(hash_hmac('sha256', $payload, pm_get_token_secret(), true));
    return $payload . '.' . $sig;
}

function pm_verify_form_token(string $token): array {
    if ($token === '' || strpos($token, '.') === false) {
        return ['ok' => false, 'error' => 'Sessione del modulo mancante o scaduta. Ricarica la pagina e riprova.', 'nonce' => ''];
    }
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) {
        return ['ok' => false, 'error' => 'Token di sicurezza non valido. Ricarica la pagina.', 'nonce' => ''];
    }
    [$payload, $sig] = $parts;
    $expected = pm_base64url_encode(hash_hmac('sha256', $payload, pm_get_token_secret(), true));
    if (!hash_equals($expected, $sig)) {
        return ['ok' => false, 'error' => 'Token di sicurezza non valido. Ricarica la pagina.', 'nonce' => ''];
    }
    $data = json_decode(pm_base64url_decode($payload), true);
    if (!is_array($data) || ($data['typ'] ?? '') !== 'booking_form' || empty($data['iat']) || empty($data['n'])) {
        return ['ok' => false, 'error' => 'Token di sicurezza non valido. Ricarica la pagina.', 'nonce' => ''];
    }
    $age = time() - (int)$data['iat'];
    if ($age < 2) {
        return ['ok' => false, 'error' => 'Invio troppo rapido rilevato. Attendi qualche secondo e riprova.', 'nonce' => ''];
    }
    if ($age > 7200) {
        return ['ok' => false, 'error' => 'La pagina è rimasta aperta troppo a lungo. Ricarica il modulo e riprova.', 'nonce' => ''];
    }
    $nonce = (string)$data['n'];
    if (pm_is_form_nonce_used($nonce)) {
        return ['ok' => false, 'error' => 'Questo modulo è già stato inviato. Attendi un istante o ricarica la pagina per una nuova prenotazione.', 'nonce' => ''];
    }
    return ['ok' => true, 'error' => '', 'nonce' => $nonce];
}

function pm_is_form_nonce_used(string $nonce): bool {
    global $RATE_LIMIT_FILE;
    $store = pm_read_json($RATE_LIMIT_FILE, []);
    $used = isset($store['used_form_nonces']) && is_array($store['used_form_nonces']) ? $store['used_form_nonces'] : [];
    $now = time();
    foreach ($used as $item) {
        if (is_array($item) && ($item['n'] ?? '') === $nonce && ($now - (int)($item['t'] ?? 0)) < 7200) {
            return true;
        }
    }
    return false;
}

function pm_consume_form_nonce(string $nonce): void {
    global $RATE_LIMIT_FILE;
    if ($nonce === '') return;
    $now = time();
    $store = pm_read_json($RATE_LIMIT_FILE, []);
    $used = isset($store['used_form_nonces']) && is_array($store['used_form_nonces']) ? $store['used_form_nonces'] : [];
    $fresh = array_values(array_filter($used, function ($item) use ($now): bool {
        return is_array($item) && ($now - (int)($item['t'] ?? 0)) < 7200;
    }));
    $fresh[] = ['n' => $nonce, 't' => $now];
    $store['used_form_nonces'] = $fresh;
    pm_write_json($RATE_LIMIT_FILE, $store);
}

function pm_prune_expired_pending_bookings(array $bookings, bool &$changed = false): array {
    $now = time();
    $kept = [];
    foreach ($bookings as $b) {
        if (!is_array($b)) {
            $changed = true;
            continue;
        }
        // Richieste non attivate via email: rimosse automaticamente dopo 20 minuti
        if (($b['status'] ?? '') === 'pending_verification') {
            $exp = (int)($b['expiresAt'] ?? 0);
            if ($exp > 0 && $exp < $now) {
                $changed = true;
                continue;
            }
        }
        // Prenotazioni passate (concluse da oltre 24 ore rispetto allo slot): rimosse automaticamente
        // in conformita' al principio di limitazione della conservazione GDPR (art. 5 par. 1 lett. e)
        $bDate = (string)($b['date'] ?? '');
        $bTime = (string)($b['time'] ?? '23:30');
        if ($bDate !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $bDate)) {
            $slotTs = pm_slot_to_timestamp($bDate, $bTime);
            if ($slotTs > 0 && ($now - $slotTs) > 86400) {
                $changed = true;
                continue;
            }
        }
        $kept[] = $b;
    }
    return $kept;
}

function pm_sanitize_booking_for_output(array $b): array {
    unset($b['verifyTokenHash']);
    return $b;
}

function pm_is_allowed_origin(): bool {
    $allowedHosts = ['merceriesempione.it', 'www.merceriesempione.it', 'localhost', '127.0.0.1'];
    $reqHost = strtolower(preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? '')));
    if ($reqHost !== '') {
        $allowedHosts[] = $reqHost;
    }
    $pubHost = strtolower((string)(parse_url(pm_get_base_url(), PHP_URL_HOST) ?? ''));
    if ($pubHost !== '') {
        $allowedHosts[] = $pubHost;
    }
    $allowedHosts = array_unique($allowedHosts);

    $origin = trim((string)($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '') {
        $originHost = strtolower((string)(parse_url($origin, PHP_URL_HOST) ?? ''));
        return $originHost !== '' && in_array($originHost, $allowedHosts, true);
    }

    $referer = trim((string)($_SERVER['HTTP_REFERER'] ?? ''));
    if ($referer !== '') {
        $refHost = strtolower((string)(parse_url($referer, PHP_URL_HOST) ?? ''));
        return $refHost !== '' && in_array($refHost, $allowedHosts, true);
    }

    // Se entrambi assenti (es. browser privacy-oriented), la verifica HMAC formToken protegge comunque
    return true;
}

function pm_contains_phishing_payload(string $text): bool {
    if ($text === '') return false;
    $lower = mb_strtolower($text, 'UTF-8');

    // Blocca tag HTML / script / URI pericolosi
    if (preg_match('/[<>]/', $text)) return true;
    if (preg_match('/\b(https?|ftp|javascript|vbscript|data)\s*:/i', $text)) return true;
    if (preg_match('/\bwww\.[a-z0-9\-]+\.[a-z]{2,}/i', $text)) return true;

    // Blocca shortener / link sospetti / email iniettate nel testo libero
    if (preg_match('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i', $lower)) return true;
    if (preg_match('/\b(bit\.ly|tinyurl\.com|t\.me|cutt\.ly|rebrand\.ly|goo\.gl|linktr\.ee|rb\.gy|shorturl\.at|is\.gd|wa\.me|telegram\.me)\b/i', $lower)) return true;

    // Blocca domini generici scritti nel testo (es. finto-sito.com, banca.xyz)
    if (preg_match('/\b[a-z0-9\-]{2,}\.(com|net|org|it|eu|info|biz|xyz|top|click|shop|ru|cn|tk|ml|ga|cf|gq|link|cc|vip|app|io|me|ly|co|online|site|store|live|pro)\b/i', $lower)) return true;

    return false;
}

function pm_strlen_utf8(string $s): int {
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

// --- Invio Email Notifiche Prenotazione (SMTP autenticato + fallback mail()) ---
function pm_clean_header_value(string $val): string {
    return trim(str_replace(["\r", "\n", "\0"], ' ', $val));
}

function pm_encode_mime_header(string $val): string {
    $val = pm_clean_header_value($val);
    if (preg_match('/[^\x20-\x7E]/', $val)) {
        return '=?UTF-8?B?' . base64_encode($val) . '?=';
    }
    return $val;
}

function pm_smtp_read($fp): string {
    $resp = '';
    while (!feof($fp)) {
        $line = fgets($fp, 515);
        if ($line === false) break;
        $resp .= $line;
        if (strlen($line) >= 4 && $line[3] === ' ') break;
    }
    return $resp;
}

function pm_smtp_expect($fp, string $cmd, array $expectedCodes): string {
    if ($cmd !== '') {
        fwrite($fp, $cmd . "\r\n");
    }
    $resp = pm_smtp_read($fp);
    $code = (int)substr($resp, 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException('SMTP error (' . $code . '): ' . trim($resp));
    }
    return $resp;
}

function pm_smtp_send(string $to, string $subject, string $rawMessage, string $fromEmail): bool {
    $host = pm_env('MAIL_SMTP_HOST', '');
    $port = (int)pm_env('MAIL_SMTP_PORT', '465');
    $secure = strtolower(pm_env('MAIL_SMTP_SECURE', $port === 465 ? 'ssl' : 'tls'));
    $user = pm_env('MAIL_USERNAME', '');
    $pass = pm_env('MAIL_PASSWORD', '');
    if ($host === '' || $user === '' || $pass === '') {
        return false;
    }

    $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $ctx = stream_context_create([
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
            'allow_self_signed' => false
        ]
    ]);
    $fp = @stream_socket_client($remote, $errno, $errstr, 12, STREAM_CLIENT_CONNECT, $ctx);
    if (!$fp) {
        error_log("PubMercerie SMTP connect failed: {$errno} {$errstr}");
        return false;
    }
    stream_set_timeout($fp, 12);

    try {
        $ehloHost = preg_replace('/[^a-zA-Z0-9.\-]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'merceriesempione.it'));
        if ($ehloHost === '') $ehloHost = 'merceriesempione.it';

        pm_smtp_expect($fp, '', [220]);
        pm_smtp_expect($fp, "EHLO {$ehloHost}", [250]);

        if ($secure === 'tls') {
            pm_smtp_expect($fp, 'STARTTLS', [220]);
            if (!@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                throw new RuntimeException('STARTTLS handshake failed');
            }
            pm_smtp_expect($fp, "EHLO {$ehloHost}", [250]);
        }

        pm_smtp_expect($fp, 'AUTH LOGIN', [334]);
        pm_smtp_expect($fp, base64_encode($user), [334]);
        pm_smtp_expect($fp, base64_encode($pass), [235]);

        pm_smtp_expect($fp, "MAIL FROM:<{$fromEmail}>", [250]);
        pm_smtp_expect($fp, "RCPT TO:<{$to}>", [250, 251]);
        pm_smtp_expect($fp, 'DATA', [354]);

        // Dot-stuffing RFC 5321
        $normalized = str_replace(["\r\n", "\r"], "\n", $rawMessage);
        $normalized = preg_replace('/^\./m', '..', $normalized);
        $normalized = str_replace("\n", "\r\n", (string)$normalized);

        fwrite($fp, $normalized . "\r\n.\r\n");
        pm_smtp_expect($fp, '', [250]);
        @fwrite($fp, "QUIT\r\n");
        fclose($fp);
        return true;
    } catch (Throwable $e) {
        error_log('PubMercerie SMTP error: ' . $e->getMessage());
        @fclose($fp);
        return false;
    }
}

function pm_send_booking_email(array $booking): bool {
    $to = pm_clean_header_value(pm_env('BOOKING_NOTIFY_EMAIL', 'prenotazioni@merceriesempione.it'));
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return false;
    }
    $fromEmail = pm_clean_header_value(pm_env('MAIL_FROM_ADDRESS', 'info@merceriesempione.it'));
    if (!filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
        $fromEmail = 'info@merceriesempione.it';
    }
    $fromName = pm_env('MAIL_FROM_NAME', 'Mercerie — Bistrot Sempione');

    $id = (string)($booking['id'] ?? '');
    $dateIso = (string)($booking['date'] ?? '');
    $dateObj = DateTime::createFromFormat('Y-m-d', $dateIso);
    $dateIt = $dateObj ? $dateObj->format('d/m/Y') : $dateIso;
    $time = (string)($booking['time'] ?? '');
    $guests = (int)($booking['guests'] ?? 0);
    $zone = (string)($booking['zone'] ?? 'Indifferente');
    $fullName = trim((string)($booking['firstName'] ?? '') . ' ' . (string)($booking['lastName'] ?? ''));
    $phone = (string)($booking['phone'] ?? '');
    $email = (string)($booking['email'] ?? '');
    $notes = (string)($booking['notes'] ?? '');
    $source = ($booking['source'] ?? 'web') === 'phone' ? 'Telefono / Staff' : 'Sito Web (email verificata)';
    $adminUrl = pm_get_base_url() . '/admin';

    $waDigits = preg_replace('/\D+/', '', $phone);
    if ($waDigits !== '' && strpos($waDigits, '39') !== 0 && strlen($waDigits) >= 9 && strlen($waDigits) <= 10) {
        $waDigits = '39' . $waDigits;
    }
    $waLink = $waDigits !== '' ? "https://wa.me/{$waDigits}" : '';
    $telLink = $phone !== '' ? 'tel:' . preg_replace('/[^+\d]/', '', $phone) : '';

    $subjectPlain = "Nuova prenotazione {$id} - {$fullName} ({$guests} pers.) - {$dateIt} {$time}";
    $encodedSubject = pm_encode_mime_header($subjectPlain);
    $encodedFrom = pm_encode_mime_header($fromName) . " <{$fromEmail}>";

    $textBody = implode("\n", [
        "NUOVA PRENOTAZIONE — Mercerie — Bistrot Sempione",
        "================================================",
        "Codice:   {$id}",
        "Data:     {$dateIt}",
        "Orario:   {$time}",
        "Persone:  {$guests}",
        "Zona:     {$zone}",
        "Cliente:  {$fullName}",
        "Telefono: {$phone}",
        "Email:    " . ($email !== '' ? $email : '-'),
        "Note:     " . ($notes !== '' ? $notes : '-'),
        "Origine:  {$source}",
        "",
        "SICUREZZA ANTI-PHISHING: questa email proviene unicamente da {$fromEmail}.",
        "Non cliccare mai link esterni o richieste di pagamento/codici eventualmente scritti nelle note.",
        "",
        "Gestisci in Admin: {$adminUrl}"
    ]);

    $e = function (string $s): string {
        return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    };
    $notesHtml = $notes !== '' ? $e($notes) : '<span style="color:#888;">Nessuna nota</span>';
    $actionButtons = '';
    if ($telLink !== '') {
        $actionButtons .= '<a href="' . $e($telLink) . '" style="display:inline-block;padding:10px 16px;background:#D99B26;color:#121212;text-decoration:none;border-radius:6px;font-weight:bold;margin-right:8px;">Chiama</a>';
    }
    if ($waLink !== '') {
        $actionButtons .= '<a href="' . $e($waLink) . '" style="display:inline-block;padding:10px 16px;background:#25D366;color:#121212;text-decoration:none;border-radius:6px;font-weight:bold;margin-right:8px;">WhatsApp</a>';
    }
    $actionButtons .= '<a href="' . $e($adminUrl) . '" style="display:inline-block;padding:10px 16px;background:#6E2626;color:#F4EFE6;text-decoration:none;border-radius:6px;font-weight:bold;">Apri Admin</a>';

    $baseUrl = pm_get_base_url();
    $heroBgUrl = $baseUrl . '/images/hero-bg.jpg';
    $logoUrl = $baseUrl . '/images/logo-mercerie.png';

    $htmlBody = '<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>'
        . '<body style="margin:0;padding:0;background-color:#121212;font-family:Arial,Helvetica,sans-serif;color:#F4EFE6;">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#121212" background="' . $e($heroBgUrl) . '" style="width:100%;background-color:#121212;background-image:url(\'' . $e($heroBgUrl) . '\');background-position:center center;background-size:cover;background-repeat:no-repeat;">'
        . '<tr><td align="center" style="padding:28px 16px;background-color:rgba(18,18,18,0.72);">'
        . '<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:640px;"><v:fill type="frame" src="' . $e($heroBgUrl) . '" color="#121212" /><v:textbox inset="0,0,0,0"><![endif]-->'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;margin:0 auto;background-color:#1E1E1E;background-color:rgba(30,30,30,0.94);border:1px solid rgba(217,155,38,0.35);border-top:4px solid #D99B26;border-radius:10px;overflow:hidden;text-align:left;">'
        . '<tr><td style="padding:22px 24px 18px;border-bottom:1px solid rgba(217,155,38,0.22);text-align:left;">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
        . '<td style="vertical-align:middle;">'
        . '<div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#D99B26;font-weight:bold;">Mercerie — Bistrot Sempione</div>'
        . '<h2 style="margin:6px 0 0;font-size:21px;color:#F4EFE6;font-family:Georgia,serif;">Nuova Prenotazione ' . $e($id) . '</h2>'
        . '</td>'
        . '<td align="right" style="vertical-align:middle;width:96px;">'
        . '<div style="display:inline-block;background-color:#F4EFE6;padding:5px 8px;border-radius:6px;border:1px solid #D99B26;">'
        . '<img src="' . $e($logoUrl) . '" alt="Mercerie" width="76" style="display:block;width:76px;height:auto;border:0;" />'
        . '</div>'
        . '</td>'
        . '</tr></table>'
        . '</td></tr>'
        . '<tr><td style="padding:20px 24px;">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-size:14px;">'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;width:120px;">Data &amp; Ora</td><td style="padding:9px 0;color:#F4EFE6;font-weight:bold;">' . $e($dateIt) . ' alle ' . $e($time) . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Persone</td><td style="padding:9px 0;color:#F4EFE6;font-weight:bold;border-top:1px solid rgba(255,255,255,0.08);">' . $e((string)$guests) . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Zona</td><td style="padding:9px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . $e($zone) . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Cliente</td><td style="padding:9px 0;color:#F4EFE6;font-weight:bold;border-top:1px solid rgba(255,255,255,0.08);">' . $e($fullName) . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Telefono</td><td style="padding:9px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . $e($phone) . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Email</td><td style="padding:9px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . ($email !== '' ? $e($email) : '<span style="color:#888;">-</span>') . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Note</td><td style="padding:9px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . $notesHtml . '</td></tr>'
        . '<tr><td style="padding:9px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Origine</td><td style="padding:9px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . $e($source) . '</td></tr>'
        . '</table>'
        . '<div style="margin-top:22px;">' . $actionButtons . '</div>'
        . '<div style="margin-top:18px;padding:10px 12px;background-color:#162218;border:1px solid #2C4A33;border-radius:6px;font-size:12px;color:#B7D7BD;">'
        . '<strong>&#10003; Richiesta verificata anti-phishing:</strong> origine modulo validata, limiti IP rispettati e nessun link esterno rilevato. Le prenotazioni ufficiali provengono solo da <strong>' . $e($fromEmail) . '</strong>: non aprire mai eventuali link esterni o richieste di dati/pagamenti.'
        . '</div>'
        . '</td></tr>'
        . '<tr><td style="padding:14px 24px;background-color:#141414;font-size:12px;color:#8E8880;border-top:1px solid rgba(217,155,38,0.18);">Via Maiella 9, 00141 Roma — Ricevuta automaticamente dal sito merceriesempione.it</td></tr>'
        . '</table>'
        . '<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->'
        . '</td></tr></table>'
        . '</body></html>';

    $boundary = 'pm_' . bin2hex(random_bytes(8));
    $messageId = '<' . time() . '.' . bin2hex(random_bytes(6)) . '@merceriesempione.it>';
    $dateHeader = gmdate('D, d M Y H:i:s +0000');

    $multipartBody = "--{$boundary}\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($textBody)) . "\r\n"
        . "--{$boundary}\r\n"
        . "Content-Type: text/html; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($htmlBody)) . "\r\n"
        . "--{$boundary}--\r\n";

    $headersForSmtp = implode("\r\n", [
        "Date: {$dateHeader}",
        "From: {$encodedFrom}",
        "To: <{$to}>",
        "Reply-To: {$encodedFrom}",
        "Subject: {$encodedSubject}",
        "Message-ID: {$messageId}",
        'MIME-Version: 1.0',
        "Content-Type: multipart/alternative; boundary=\"{$boundary}\""
    ]);

    // 1. Tentativo via SMTP autenticato (se configurato)
    if (pm_smtp_send($to, $encodedSubject, $headersForSmtp . "\r\n\r\n" . $multipartBody, $fromEmail)) {
        return true;
    }

    // 2. Fallback via mail() nativa PHP (sendmail locale Tophost)
    $headersForMail = implode("\r\n", [
        "From: {$encodedFrom}",
        "Reply-To: {$encodedFrom}",
        "Message-ID: {$messageId}",
        'MIME-Version: 1.0',
        "Content-Type: multipart/alternative; boundary=\"{$boundary}\""
    ]);
    return @mail($to, $encodedSubject, $multipartBody, $headersForMail, "-f{$fromEmail}");
}

function pm_send_verification_email(array $booking, string $verifyToken): bool {
    $to = pm_clean_header_value((string)($booking['email'] ?? ''));
    if ($to === '' || !filter_var($to, FILTER_VALIDATE_EMAIL)) {
        return false;
    }
    $fromEmail = pm_clean_header_value(pm_env('MAIL_FROM_ADDRESS', 'info@merceriesempione.it'));
    if (!filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
        $fromEmail = 'info@merceriesempione.it';
    }
    $fromName = pm_env('MAIL_FROM_NAME', 'Mercerie — Bistrot Sempione');

    $id = (string)($booking['id'] ?? '');
    $dateIso = (string)($booking['date'] ?? '');
    $dateObj = DateTime::createFromFormat('Y-m-d', $dateIso);
    $dateIt = $dateObj ? $dateObj->format('d/m/Y') : $dateIso;
    $time = (string)($booking['time'] ?? '');
    $guests = (int)($booking['guests'] ?? 0);
    $zone = (string)($booking['zone'] ?? 'Indifferente');
    $firstName = (string)($booking['firstName'] ?? '');

    $baseUrl = pm_get_base_url();
    $verifyUrl = $baseUrl . '/conferma-prenotazione.html?token=' . rawurlencode($verifyToken);
    $heroBgUrl = $baseUrl . '/images/hero-bg.jpg';
    $logoUrl = $baseUrl . '/images/logo-mercerie.png';

    $subjectPlain = "Attiva la tua prenotazione {$id} — Mercerie Bistrot Sempione";
    $encodedSubject = pm_encode_mime_header($subjectPlain);
    $encodedFrom = pm_encode_mime_header($fromName) . " <{$fromEmail}>";

    $textBody = implode("\n", [
        "Ciao {$firstName},",
        "",
        "La tua richiesta di prenotazione ({$id}) NON e' ancora attiva.",
        "Per attivarla, clicca il link qui sotto entro 20 minuti:",
        "",
        $verifyUrl,
        "",
        "Riepilogo richiesta:",
        "- Data: {$dateIt} alle {$time}",
        "- Persone: {$guests}",
        "- Zona: {$zone}",
        "",
        "Se non hai richiesto tu questa prenotazione, ignora questa email:",
        "non verra' attivata automaticamente.",
        "",
        "Mercerie — Bistrot Sempione | Via Maiella 9, 00141 Roma | +39 333 744 2526"
    ]);

    $e = function (string $s): string {
        return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
    };

    $htmlBody = '<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>'
        . '<body style="margin:0;padding:0;background-color:#121212;font-family:Arial,Helvetica,sans-serif;color:#F4EFE6;">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#121212" background="' . $e($heroBgUrl) . '" style="width:100%;background-color:#121212;background-image:url(\'' . $e($heroBgUrl) . '\');background-position:center center;background-size:cover;background-repeat:no-repeat;">'
        . '<tr><td align="center" style="padding:28px 16px;background-color:rgba(18,18,18,0.72);">'
        . '<!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:640px;"><v:fill type="frame" src="' . $e($heroBgUrl) . '" color="#121212" /><v:textbox inset="0,0,0,0"><![endif]-->'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;margin:0 auto;background-color:#1E1E1E;background-color:rgba(30,30,30,0.94);border:1px solid rgba(217,155,38,0.35);border-top:4px solid #D99B26;border-radius:10px;overflow:hidden;text-align:left;">'
        . '<tr><td style="padding:22px 24px 18px;border-bottom:1px solid rgba(217,155,38,0.22);">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
        . '<td style="vertical-align:middle;">'
        . '<div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#D99B26;font-weight:bold;">Mercerie — Bistrot Sempione</div>'
        . '<h2 style="margin:6px 0 0;font-size:21px;color:#F4EFE6;font-family:Georgia,serif;">Conferma la tua prenotazione</h2>'
        . '</td>'
        . '<td align="right" style="vertical-align:middle;width:96px;">'
        . '<div style="display:inline-block;background-color:#F4EFE6;padding:5px 8px;border-radius:6px;border:1px solid #D99B26;">'
        . '<img src="' . $e($logoUrl) . '" alt="Mercerie" width="76" style="display:block;width:76px;height:auto;border:0;" />'
        . '</div>'
        . '</td>'
        . '</tr></table>'
        . '</td></tr>'
        . '<tr><td style="padding:22px 24px;">'
        . '<p style="margin:0 0 12px;font-size:15px;color:#F4EFE6;">Ciao <strong>' . $e($firstName) . '</strong>,</p>'
        . '<div style="padding:12px 14px;background-color:#2A1F12;border:1px solid #D99B26;border-radius:6px;font-size:14px;color:#F4EFE6;margin-bottom:18px;">'
        . '<strong>Attenzione:</strong> la tua prenotazione <strong>' . $e($id) . '</strong> <u>non è ancora attiva</u>. Clicca il pulsante qui sotto entro <strong>20 minuti</strong> per attivarla.'
        . '</div>'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px;">'
        . '<tr><td style="padding:7px 0;color:#B8B0A2;width:110px;">Data &amp; Ora</td><td style="padding:7px 0;color:#F4EFE6;font-weight:bold;">' . $e($dateIt) . ' alle ' . $e($time) . '</td></tr>'
        . '<tr><td style="padding:7px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Persone</td><td style="padding:7px 0;color:#F4EFE6;font-weight:bold;border-top:1px solid rgba(255,255,255,0.08);">' . $e((string)$guests) . '</td></tr>'
        . '<tr><td style="padding:7px 0;color:#B8B0A2;border-top:1px solid rgba(255,255,255,0.08);">Zona</td><td style="padding:7px 0;color:#F4EFE6;border-top:1px solid rgba(255,255,255,0.08);">' . $e($zone) . '</td></tr>'
        . '</table>'
        . '<div style="text-align:center;margin:24px 0;">'
        . '<a href="' . $e($verifyUrl) . '" style="display:inline-block;padding:13px 26px;background-color:#D99B26;color:#121212;text-decoration:none;border-radius:6px;font-weight:bold;font-size:15px;">Conferma la mia prenotazione</a>'
        . '</div>'
        . '<p style="margin:14px 0 6px;font-size:12px;color:#B8B0A2;word-break:break-all;">Se il pulsante non funziona, copia questo link nel browser:<br><a href="' . $e($verifyUrl) . '" style="color:#D99B26;">' . $e($verifyUrl) . '</a></p>'
        . '<p style="margin:14px 0 0;font-size:12px;color:#8E8880;">Non hai richiesto tu questa prenotazione? Ignora pure questa email: non verrà attivata e verrà rimossa automaticamente dopo 20 minuti.</p>'
        . '</td></tr>'
        . '<tr><td style="padding:14px 24px;background-color:#141414;font-size:12px;color:#8E8880;border-top:1px solid rgba(217,155,38,0.18);">Via Maiella 9, 00141 Roma · +39 333 744 2526 · merceriesempione.it</td></tr>'
        . '</table>'
        . '<!--[if gte mso 9]></v:textbox></v:rect><![endif]-->'
        . '</td></tr></table>'
        . '</body></html>';

    $boundary = 'pmv_' . bin2hex(random_bytes(8));
    $messageId = '<' . time() . '.' . bin2hex(random_bytes(6)) . '@merceriesempione.it>';
    $dateHeader = gmdate('D, d M Y H:i:s +0000');

    $multipartBody = "--{$boundary}\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($textBody)) . "\r\n"
        . "--{$boundary}\r\n"
        . "Content-Type: text/html; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($htmlBody)) . "\r\n"
        . "--{$boundary}--\r\n";

    $headersForSmtp = implode("\r\n", [
        "Date: {$dateHeader}",
        "From: {$encodedFrom}",
        "To: <{$to}>",
        "Reply-To: {$encodedFrom}",
        "Subject: {$encodedSubject}",
        "Message-ID: {$messageId}",
        'MIME-Version: 1.0',
        "Content-Type: multipart/alternative; boundary=\"{$boundary}\""
    ]);

    if (pm_smtp_send($to, $encodedSubject, $headersForSmtp . "\r\n\r\n" . $multipartBody, $fromEmail)) {
        return true;
    }

    $headersForMail = implode("\r\n", [
        "From: {$encodedFrom}",
        "Reply-To: {$encodedFrom}",
        "Message-ID: {$messageId}",
        'MIME-Version: 1.0',
        "Content-Type: multipart/alternative; boundary=\"{$boundary}\""
    ]);
    return @mail($to, $encodedSubject, $multipartBody, $headersForMail, "-f{$fromEmail}");
}

// --- Logica Disponibilita' & Anti-Overbooking (2 sale attive) ---
function pm_get_occupied_window_indices(int $slotIndex, int $totalSlots, int $occupancyCount): array {
    $indices = [];
    for ($i = 0; $i < $occupancyCount; $i++) {
        $idx = $slotIndex + $i;
        if ($idx < $totalSlots) {
            $indices[] = $idx;
        }
    }
    return $indices;
}

function pm_slot_to_timestamp(string $date, string $time): int {
    $hour = (int)substr($time, 0, 2);
    $baseDate = $date;
    // Slot notturni dopo mezzanotte (es. 00:00, 00:30) appartengono alla notte successiva
    if ($hour < 6) {
        $next = strtotime($date . ' +1 day');
        if ($next !== false) {
            $baseDate = date('Y-m-d', $next);
        }
    }
    $ts = strtotime($baseDate . ' ' . $time . ':00');
    return $ts !== false ? $ts : 0;
}

function pm_compute_date_availability(string $date, int $guests = 2, string $requestedZone = 'Indifferente', bool $hidePastSlots = false): array {
    global $SETTINGS_FILE, $BOOKINGS_FILE;
    $settings = pm_read_json($SETTINGS_FILE, []);
    $bookings = pm_read_json($BOOKINGS_FILE, []);
    $bChanged = false;
    $bookings = pm_prune_expired_pending_bookings($bookings, $bChanged);
    if ($bChanged) {
        pm_write_json($BOOKINGS_FILE, $bookings);
    }
    $slots = isset($settings['slots']) && is_array($settings['slots']) ? array_values($settings['slots']) : [];
    $occupancyCount = isset($settings['occupancySlotsCount']) ? max(1, (int)$settings['occupancySlotsCount']) : 3;
    $zoneCapacities = isset($settings['zoneCapacities']) && is_array($settings['zoneCapacities']) && count($settings['zoneCapacities']) > 0
        ? $settings['zoneCapacities']
        : ['Sala Ingresso' => 20, 'Sala Interna' => 20];

    $totalCapacity = 0;
    foreach ($zoneCapacities as $cap) {
        $totalCapacity += (int)$cap;
    }

    $ts = strtotime($date . ' 12:00:00');
    $dayOfWeek = $ts !== false ? (int)date('w', $ts) : 0; // 2=Mar, 5=Ven, 6=Sab
    $isTuesdayClosed = ($dayOfWeek === 2);
    $isWeekendLate = ($dayOfWeek === 5 || $dayOfWeek === 6);

    $blockedDateEntry = null;
    foreach (($settings['blockedDates'] ?? []) as $bd) {
        if (is_array($bd) && ($bd['date'] ?? '') === $date) {
            $blockedDateEntry = $bd;
            break;
        }
    }

    $blockedSlotsMap = [];
    foreach (($settings['blockedSlots'] ?? []) as $bs) {
        if (is_array($bs) && ($bs['date'] ?? '') === $date && isset($bs['time'])) {
            $blockedSlotsMap[(string)$bs['time']] = $bs;
        }
    }

    $zoneKeys = array_keys($zoneCapacities);
    $defaultZoneKey = $zoneKeys[0] ?? 'Sala Ingresso';

    $occupancyBySlot = [];
    foreach ($slots as $idx => $_) {
        $byZone = [];
        foreach ($zoneKeys as $zk) {
            $byZone[$zk] = 0;
        }
        $occupancyBySlot[$idx] = ['total' => 0, 'byZone' => $byZone];
    }

    foreach ($bookings as $booking) {
        if (!is_array($booking)) continue;
        if (($booking['date'] ?? '') !== $date || ($booking['status'] ?? '') !== 'confirmed') continue;
        $startIdx = array_search((string)($booking['time'] ?? ''), $slots, true);
        if ($startIdx === false) continue;
        $bGuests = max(0, (int)($booking['guests'] ?? 0));
        $indices = pm_get_occupied_window_indices((int)$startIdx, count($slots), $occupancyCount);
        $bZone = (string)($booking['zone'] ?? '');
        $zoneKey = array_key_exists($bZone, $zoneCapacities) ? $bZone : $defaultZoneKey;

        foreach ($indices as $idx) {
            $occupancyBySlot[$idx]['total'] += $bGuests;
            $occupancyBySlot[$idx]['byZone'][$zoneKey] = ($occupancyBySlot[$idx]['byZone'][$zoneKey] ?? 0) + $bGuests;
        }
    }

    $result = [];
    $nowTs = time();
    $todayIso = date('Y-m-d', $nowTs);
    $isToday = ($date === $todayIso);

    foreach ($slots as $idx => $time) {
        $timeStr = (string)$time;
        $isLateNight = ($timeStr === '23:30' || $timeStr === '00:00' || $timeStr === '00:30' || $timeStr === '01:00' || $timeStr === '01:30');

        // Nel form pubblico:
        // - Lun-Gio e Dom (chiusura 24:00): esclude slot oltre le 23:00
        // - Ven-Sab (chiusura 02:00): include fino alle 01:30 come coda della serata
        // - Giorno corrente: nasconde gli slot gia' passati (ora di Roma)
        if ($hidePastSlots) {
            if (!$isWeekendLate && $isLateNight) {
                continue;
            }
            if ($isToday) {
                $slotTs = pm_slot_to_timestamp($date, $timeStr);
                if ($slotTs > 0 && $slotTs <= $nowTs) {
                    continue;
                }
            }
        }

        if (!$isWeekendLate && $isLateNight) {
            $result[] = [
                'time' => $timeStr,
                'available' => false,
                'remaining' => 0,
                'reason' => 'Chiusura 24:00'
            ];
            continue;
        }

        if ($isTuesdayClosed) {
            $result[] = [
                'time' => $timeStr,
                'available' => false,
                'remaining' => 0,
                'reason' => 'Chiuso (martedì)'
            ];
            continue;
        }

        if ($blockedDateEntry !== null) {
            $result[] = [
                'time' => $timeStr,
                'available' => false,
                'remaining' => 0,
                'reason' => (string)($blockedDateEntry['reason'] ?? 'Chiuso / Evento privato')
            ];
            continue;
        }

        if (isset($blockedSlotsMap[$timeStr])) {
            $result[] = [
                'time' => $timeStr,
                'available' => false,
                'remaining' => 0,
                'reason' => (string)($blockedSlotsMap[$timeStr]['reason'] ?? 'Non disponibile')
            ];
            continue;
        }

        $windowIndices = pm_get_occupied_window_indices((int)$idx, count($slots), $occupancyCount);
        $minRemaining = PHP_INT_MAX;

        foreach ($windowIndices as $wIdx) {
            $slotOcc = $occupancyBySlot[$wIdx];
            if ($requestedZone !== 'Indifferente' && array_key_exists($requestedZone, $zoneCapacities)) {
                $rem = (int)$zoneCapacities[$requestedZone] - (int)($slotOcc['byZone'][$requestedZone] ?? 0);
                if ($rem < $minRemaining) $minRemaining = $rem;
            } else {
                $remTotal = $totalCapacity - (int)$slotOcc['total'];
                if ($remTotal < $minRemaining) $minRemaining = $remTotal;
            }
        }

        $remaining = max(0, $minRemaining === PHP_INT_MAX ? 0 : $minRemaining);
        $available = $remaining >= $guests;

        $result[] = [
            'time' => $timeStr,
            'available' => $available,
            'remaining' => $remaining,
            'occupiedTotal' => $occupancyBySlot[$idx]['total'],
            'totalCapacity' => $totalCapacity,
            'reason' => $available ? null : 'Esaurito'
        ];
    }

    return $result;
}

// --- Helper chiamate HTTP esterne (Meta Graph API / QR) ---
function pm_http_post_json(string $url, array $payload): array {
    $body = json_encode($payload);
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_SSL_VERIFYPEER => true
        ]);
        $resp = curl_exec($ch);
        $err = curl_error($ch);
        curl_close($ch);
        if ($resp === false) {
            throw new RuntimeException('Errore cURL: ' . $err);
        }
        $decoded = json_decode($resp, true);
        return is_array($decoded) ? $decoded : ['raw' => $resp];
    }

    $ctx = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/json\r\n",
            'content' => $body,
            'timeout' => 20,
            'ignore_errors' => true
        ]
    ]);
    $resp = @file_get_contents($url, false, $ctx);
    if ($resp === false) {
        throw new RuntimeException('Richiesta HTTP verso Meta fallita.');
    }
    $decoded = json_decode($resp, true);
    return is_array($decoded) ? $decoded : ['raw' => $resp];
}

function pm_http_get_binary(string $url): ?string {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_SSL_VERIFYPEER => true
        ]);
        $resp = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($resp !== false && $code >= 200 && $code < 300 && $resp !== '') {
            return $resp;
        }
        return null;
    }
    $ctx = stream_context_create(['http' => ['timeout' => 10]]);
    $resp = @file_get_contents($url, false, $ctx);
    return ($resp !== false && $resp !== '') ? $resp : null;
}

// --- Routing ---
$reqUri = $_SERVER['REQUEST_URI'] ?? '/';
$reqPath = parse_url($reqUri, PHP_URL_PATH);
$reqPath = is_string($reqPath) ? $reqPath : '/';

// Supporto eventuale query ?route=... oppure path diretto /api/...
if (isset($_GET['route']) && is_string($_GET['route'])) {
    $route = '/' . ltrim($_GET['route'], '/');
} else {
    $apiPos = strpos($reqPath, '/api/');
    if ($apiPos !== false) {
        $route = substr($reqPath, $apiPos + 4); // include leading '/'
    } else {
        $route = $reqPath;
    }
}
$route = '/' . trim($route, '/');
if ($route === '/') {
    pm_json_response(['status' => 'ok', 'service' => 'Pub Mercerie PHP API']);
}

// --- API PUBBLICHE ---

// GET /api/menu
if ($method === 'GET' && $route === '/menu') {
    $menu = pm_read_json($MENU_FILE, [
        'tapList' => [],
        'cocktails' => [],
        'wines' => [],
        'spirits' => [],
        'food' => []
    ]);
    if (($_GET['public'] ?? '') === '1') {
        $filterAvail = function ($arr): array {
            if (!is_array($arr)) return [];
            return array_values(array_filter($arr, function ($item): bool {
                return !is_array($item) || !isset($item['available']) || $item['available'] !== false;
            }));
        };
        pm_json_response([
            'tapList' => $filterAvail($menu['tapList'] ?? []),
            'cocktails' => $filterAvail($menu['cocktails'] ?? []),
            'wines' => $filterAvail($menu['wines'] ?? []),
            'spirits' => $filterAvail($menu['spirits'] ?? []),
            'food' => $filterAvail($menu['food'] ?? [])
        ]);
    }
    pm_json_response($menu);
}

// GET /api/availability
if ($method === 'GET' && $route === '/availability') {
    $date = trim((string)($_GET['date'] ?? ''));
    $guestsRaw = (string)($_GET['guests'] ?? '2');
    $zone = trim((string)($_GET['zone'] ?? 'Indifferente'));
    if ($zone === '') $zone = 'Indifferente';

    if ($date === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        pm_json_response(['error' => 'Data non valida (formato richiesto YYYY-MM-DD).'], 400);
    }

    global $SETTINGS_FILE;
    $settings = pm_read_json($SETTINGS_FILE, []);
    $allowedZones = array_keys(isset($settings['zoneCapacities']) && is_array($settings['zoneCapacities']) && count($settings['zoneCapacities']) > 0
        ? $settings['zoneCapacities']
        : ['Sala Ingresso' => 20, 'Sala Interna' => 20]);
    if ($zone !== 'Indifferente' && !in_array($zone, $allowedZones, true)) {
        pm_json_response(['error' => 'Zona non valida.'], 400);
    }
    if (isset($settings['bookingsEnabled']) && $settings['bookingsEnabled'] === false) {
        pm_json_response([
            'date' => $date,
            'bookingsEnabled' => false,
            'disabledMessage' => (string)($settings['bookingsDisabledMessage'] ?? 'Le prenotazioni online sono momentaneamente sospese. Chiamaci al +39 333 744 2526.'),
            'slots' => []
        ]);
    }

    $numGuests = (int)$guestsRaw;
    if ($numGuests <= 0) $numGuests = 2;
    $numGuests = max(1, min(20, $numGuests));

    $availability = pm_compute_date_availability($date, $numGuests, $zone, true);
    pm_json_response([
        'date' => $date,
        'guests' => $numGuests,
        'zone' => $zone,
        'slots' => $availability
    ]);
}

// GET /api/splash (restituisce il primo evento attivo con isSplash=true e nella finestra startsAt..expiresAt)
if ($method === 'GET' && $route === '/splash') {
    global $SPLASH_FILE;
    $list = pm_read_json($SPLASH_FILE, []);
    $now = time();
    $active = null;
    foreach ($list as $item) {
        if (!is_array($item) || empty($item['active']) || empty($item['image'])) continue;
        $isSplash = !array_key_exists('isSplash', $item) || !empty($item['isSplash']);
        if (!$isSplash) continue;
        $start = !empty($item['startsAt']) ? strtotime((string)$item['startsAt']) : 0;
        if ($start > 0 && $start > $now) continue;
        $exp = !empty($item['expiresAt']) ? strtotime((string)$item['expiresAt']) : 0;
        if ($exp === 0 || $exp > $now) {
            $active = $item;
            break;
        }
    }
    pm_json_response(['splash' => $active]);
}

// GET /api/events (restituisce tutti gli eventi attivi e non scaduti, in corso o programmati)
if ($method === 'GET' && $route === '/events') {
    global $SPLASH_FILE;
    $list = pm_read_json($SPLASH_FILE, []);
    $now = time();
    $events = array_values(array_filter($list, function ($item) use ($now): bool {
        if (!is_array($item) || empty($item['active']) || empty($item['image'])) return false;
        $exp = !empty($item['expiresAt']) ? strtotime((string)$item['expiresAt']) : 0;
        return ($exp === 0 || $exp > $now);
    }));
    pm_json_response(['events' => $events]);
}

// GET /api/booking-token (token anti-bot / anti-CSRF con tempo minimo)
if ($method === 'GET' && $route === '/booking-token') {
    pm_json_response([
        'formToken' => pm_create_form_token(),
        'minSeconds' => 2
    ]);
}

// POST /api/bookings
if ($method === 'POST' && $route === '/bookings') {
    global $SETTINGS_FILE;
    $settingsCheck = pm_read_json($SETTINGS_FILE, []);
    if (isset($settingsCheck['bookingsEnabled']) && $settingsCheck['bookingsEnabled'] === false) {
        pm_json_response([
            'error' => (string)($settingsCheck['bookingsDisabledMessage'] ?? 'Le prenotazioni online sono momentaneamente sospese.')
        ], 403);
    }
    // 1. Verifica Origin / Referer (anti-CSRF cross-site)
    if (!pm_is_allowed_origin()) {
        pm_json_response(['error' => 'Richiesta non autorizzata (origine non valida).'], 403);
    }

    $body = pm_read_body();

    // 2. Honeypot anti-bot (deve restare vuoto)
    if (trim((string)($body['website'] ?? '')) !== '') {
        pm_json_response(['error' => 'Richiesta rifiutata dai controlli di sicurezza.'], 400);
    }

    // 3. Rate limiting per IP (hash SHA-256)
    if (!pm_rate_limit_check('booking_15m', 5, 900, false) || !pm_rate_limit_check('booking_1h', 12, 3600, false)) {
        pm_json_response(['error' => 'Troppe richieste in poco tempo. Riprova tra qualche minuto oppure chiamaci al +39 333 744 2526.'], 429);
    }

    // 4. Verifica token HMAC del modulo (tempo minimo 2s, scadenza 2h)
    $tokenCheck = pm_verify_form_token((string)($body['formToken'] ?? ''));
    if (!$tokenCheck['ok']) {
        pm_json_response(['error' => $tokenCheck['error']], 403);
    }

    $date = trim((string)($body['date'] ?? ''));
    $time = trim((string)($body['time'] ?? ''));
    $guestsRaw = $body['guests'] ?? null;
    $zone = trim((string)($body['zone'] ?? 'Indifferente'));
    if ($zone === '') $zone = 'Indifferente';
    $firstName = trim((string)($body['firstName'] ?? ''));
    $lastName = trim((string)($body['lastName'] ?? ''));
    $phone = trim((string)($body['phone'] ?? ''));
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $notes = trim((string)($body['notes'] ?? ''));

    if ($date === '' || $time === '' || $guestsRaw === null || $firstName === '' || $lastName === '' || $phone === '' || $email === '') {
        pm_json_response(['error' => 'Compila tutti i campi obbligatori (inclusa la tua email per la conferma).'], 400);
    }

    // Validazione email rigorosa + rate limit per indirizzo (anti mail-bomb)
    if (strlen($email) > 120 || preg_match('/[\r\n<>]/', $email) || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        pm_json_response(['error' => 'Inserisci un indirizzo email valido.'], 400);
    }
    $emailBucket = 'booking_email_' . substr(hash('sha256', $email . '|' . pm_get_token_secret()), 0, 16);
    if (!pm_rate_limit_check($emailBucket, 3, 3600, false)) {
        pm_json_response(['error' => 'Sono già state inviate troppe richieste a questa email nell\'ultima ora. Controlla anche Spam/Promozioni o chiamaci al +39 333 744 2526.'], 429);
    }

    // 5. Validazione rigorosa date (formato, data reale, non nel passato, max 90 gg)
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $dm) || !checkdate((int)$dm[2], (int)$dm[3], (int)$dm[1])) {
        pm_json_response(['error' => 'Data non valida (formato richiesto YYYY-MM-DD).'], 400);
    }
    $todayIso = date('Y-m-d');
    $maxIso = date('Y-m-d', strtotime('+90 days'));
    if ($date < $todayIso || $date > $maxIso) {
        pm_json_response(['error' => 'La data selezionata deve essere compresa tra oggi e i prossimi 90 giorni.'], 400);
    }

    // 6. Validazione zona contro le sale attive
    $settings = pm_read_json($SETTINGS_FILE, []);
    $allowedZones = array_keys(isset($settings['zoneCapacities']) && is_array($settings['zoneCapacities']) && count($settings['zoneCapacities']) > 0
        ? $settings['zoneCapacities']
        : ['Sala Ingresso' => 20, 'Sala Interna' => 20]);
    if ($zone !== 'Indifferente' && !in_array($zone, $allowedZones, true)) {
        pm_json_response(['error' => 'Zona selezionata non valida.'], 400);
    }

    // 7. Validazione anti-phishing e formato campi testuali
    if (pm_strlen_utf8($firstName) < 2 || pm_strlen_utf8($firstName) > 50 || !preg_match('/^[\p{L}\s\'\-]+$/u', $firstName)) {
        pm_json_response(['error' => 'Inserisci un nome valido (solo lettere).'], 400);
    }
    if (pm_strlen_utf8($lastName) < 2 || pm_strlen_utf8($lastName) > 50 || !preg_match('/^[\p{L}\s\'\-]+$/u', $lastName)) {
        pm_json_response(['error' => 'Inserisci un cognome valido (solo lettere).'], 400);
    }
    if (!preg_match('/^[+\d\s\-()]{8,22}$/', $phone)) {
        pm_json_response(['error' => 'Inserisci un numero di telefono valido.'], 400);
    }
    $phoneDigits = preg_replace('/\D+/', '', $phone);
    if (strlen((string)$phoneDigits) < 8 || strlen((string)$phoneDigits) > 15) {
        pm_json_response(['error' => 'Il numero di telefono deve contenere tra 8 e 15 cifre.'], 400);
    }
    if (pm_strlen_utf8($notes) > 300) {
        pm_json_response(['error' => 'Le note non possono superare i 300 caratteri.'], 400);
    }
    if (
        pm_contains_phishing_payload($firstName) ||
        pm_contains_phishing_payload($lastName) ||
        pm_contains_phishing_payload($phone) ||
        pm_contains_phishing_payload($notes)
    ) {
        pm_json_response([
            'error' => 'Per motivi di sicurezza anti-phishing non è consentito inserire link, siti web, email o codice HTML nella prenotazione.'
        ], 400);
    }

    $numGuests = (int)$guestsRaw;
    if ($numGuests < 1 || $numGuests > 15) {
        pm_json_response(['error' => 'Numero di persone non valido (1-15).'], 400);
    }

    $availability = pm_compute_date_availability($date, $numGuests, $zone, true);
    $slotInfo = null;
    foreach ($availability as $s) {
        if ($s['time'] === $time) {
            $slotInfo = $s;
            break;
        }
    }
    if ($slotInfo === null || !$slotInfo['available']) {
        pm_json_response([
            'error' => "Lo slot delle {$time} è già passato, esaurito o non disponibile per {$numGuests} persone nella zona selezionata."
        ], 409);
    }

    $bookings = pm_read_json($BOOKINGS_FILE, []);
    $bookingsChanged = false;
    $bookings = pm_prune_expired_pending_bookings($bookings, $bookingsChanged);

    $verifyToken = bin2hex(random_bytes(32));
    $expiresAt = time() + 1200; // 20 minuti per cliccare il link

    $newBooking = [
        'id' => 'PM-' . strtoupper(bin2hex(random_bytes(3))),
        'date' => $date,
        'time' => $time,
        'guests' => $numGuests,
        'zone' => $zone,
        'firstName' => $firstName,
        'lastName' => $lastName,
        'phone' => $phone,
        'email' => $email,
        'notes' => $notes,
        'source' => 'web',
        'status' => 'pending_verification',
        'verifyTokenHash' => hash('sha256', $verifyToken),
        'expiresAt' => $expiresAt,
        'createdAt' => gmdate('c')
    ];

    $bookings[] = $newBooking;
    pm_write_json($BOOKINGS_FILE, $bookings);
    pm_consume_form_nonce($tokenCheck['nonce']);
    pm_rate_limit_record('booking_15m');
    pm_rate_limit_record('booking_1h');
    pm_rate_limit_record($emailBucket);

    $verificationEmailSent = false;
    try {
        $verificationEmailSent = pm_send_verification_email($newBooking, $verifyToken);
    } catch (Throwable $e) {
        error_log('PubMercerie verification email exception: ' . $e->getMessage());
    }

    pm_json_response([
        'message' => 'Prenotazione NON ancora attiva: clicca il link che ti abbiamo inviato via email entro 20 minuti per attivarla.',
        'requiresVerification' => true,
        'expiresInMinutes' => 20,
        'verificationEmailSent' => $verificationEmailSent,
        'booking' => pm_sanitize_booking_for_output($newBooking)
    ], 201);
}

// POST /api/bookings/verify (conferma finale Double Opt-In dopo click utente su conferma-prenotazione.html)
if ($method === 'POST' && $route === '/bookings/verify') {
    if (!pm_is_allowed_origin()) {
        pm_json_response(['error' => 'Richiesta non autorizzata (origine non valida).'], 403);
    }
    if (!pm_rate_limit_check('booking_verify', 20, 900, true)) {
        pm_json_response(['error' => 'Troppi tentativi. Riprova tra qualche minuto.'], 429);
    }

    $body = pm_read_body();
    $token = trim((string)($body['token'] ?? ''));
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        pm_json_response(['error' => 'Link di conferma non valido o incompleto.'], 400);
    }

    $tokenHash = hash('sha256', $token);
    $bookings = pm_read_json($BOOKINGS_FILE, []);
    $changed = false;
    $bookings = pm_prune_expired_pending_bookings($bookings, $changed);

    $foundIdx = -1;
    foreach ($bookings as $idx => $b) {
        if (is_array($b) && !empty($b['verifyTokenHash']) && hash_equals((string)$b['verifyTokenHash'], $tokenHash)) {
            $foundIdx = $idx;
            break;
        }
    }

    if ($foundIdx === -1) {
        if ($changed) {
            pm_write_json($BOOKINGS_FILE, $bookings);
        }
        pm_json_response(['error' => 'Link di conferma non valido, già utilizzato o scaduto (validità 20 minuti). Effettua una nuova prenotazione.'], 404);
    }

    $booking = $bookings[$foundIdx];
    if (($booking['status'] ?? '') === 'confirmed') {
        pm_json_response([
            'message' => 'Questa prenotazione è già stata confermata!',
            'alreadyConfirmed' => true,
            'booking' => pm_sanitize_booking_for_output($booking)
        ]);
    }

    // Ricontrolla disponibilita' reale prima dell'attivazione definitiva
    $availability = pm_compute_date_availability((string)$booking['date'], (int)$booking['guests'], (string)$booking['zone']);
    $slotInfo = null;
    foreach ($availability as $s) {
        if ($s['time'] === (string)$booking['time']) {
            $slotInfo = $s;
            break;
        }
    }
    if ($slotInfo === null || !$slotInfo['available']) {
        unset($bookings[$foundIdx]);
        pm_write_json($BOOKINGS_FILE, array_values($bookings));
        pm_json_response([
            'error' => 'Nel frattempo lo slot selezionato si è esaurito. Riprova con un altro orario o chiamaci al +39 333 744 2526.'
        ], 409);
    }

    $bookings[$foundIdx]['status'] = 'confirmed';
    $bookings[$foundIdx]['verifiedAt'] = gmdate('c');
    unset($bookings[$foundIdx]['verifyTokenHash'], $bookings[$foundIdx]['expiresAt']);
    pm_write_json($BOOKINGS_FILE, $bookings);

    $confirmedBooking = $bookings[$foundIdx];
    $emailSent = false;
    try {
        $emailSent = pm_send_booking_email($confirmedBooking);
    } catch (Throwable $e) {
        error_log('PubMercerie booking email exception: ' . $e->getMessage());
    }

    pm_json_response([
        'message' => 'Prenotazione confermata e attivata!',
        'booking' => pm_sanitize_booking_for_output($confirmedBooking),
        'staffEmailSent' => $emailSent
    ]);
}

// GET /api/qrcode
if ($method === 'GET' && $route === '/qrcode') {
    $targetUrl = trim((string)($_GET['url'] ?? ''));
    if ($targetUrl === '') {
        $targetUrl = pm_get_base_url() . '/menu.html';
    } else {
        $parsed = parse_url($targetUrl);
        $scheme = strtolower((string)($parsed['scheme'] ?? ''));
        $host = strtolower((string)($parsed['host'] ?? ''));
        if ($scheme !== 'https' || !in_array($host, ['www.merceriesempione.it', 'merceriesempione.it'], true)) {
            pm_json_response(['error' => 'URL QR non consentito.'], 400);
        }
    }
    $qrApiUrl = 'https://api.qrserver.com/v1/create-qr-code/?size=512x512&ecc=H&margin=10&color=121212&bgcolor=F4EFE6&data=' . rawurlencode($targetUrl);
    $png = pm_http_get_binary($qrApiUrl);
    $dataUrl = $png !== null ? ('data:image/png;base64,' . base64_encode($png)) : $qrApiUrl;

    pm_json_response([
        'url' => $targetUrl,
        'svg' => '',
        'dataUrl' => $dataUrl
    ]);
}

// --- API ADMIN ---

// POST /api/admin/login
if ($method === 'POST' && $route === '/admin/login') {
    if (!pm_rate_limit_check('admin_login_fail', 5, 900, false)) {
        header('Retry-After: 900');
        pm_json_response(['error' => 'Troppi tentativi di accesso falliti. Riprova tra 15 minuti.'], 429);
    }
    $body = pm_read_body();
    $password = (string)($body['password'] ?? '');
    if (!pm_verify_admin_password($password)) {
        pm_rate_limit_record('admin_login_fail');
        error_log('[PubMercerie] Admin login failed from IP hash ' . pm_get_client_ip_hash() . ' at ' . gmdate('c'));
        pm_json_response(['error' => 'Password errata.'], 401);
    }
    pm_rate_limit_clear('admin_login_fail');
    pm_json_response(['token' => pm_create_token()]);
}

// POST /api/admin/change-password
if ($method === 'POST' && $route === '/admin/change-password') {
    pm_require_admin();
    $body = pm_read_body();
    $currentPassword = (string)($body['currentPassword'] ?? '');
    $newPassword = (string)($body['newPassword'] ?? '');

    if ($currentPassword === '' || strlen($newPassword) < 12) {
        pm_json_response(['error' => 'La nuova password deve avere almeno 12 caratteri.'], 400);
    }
    if (!pm_verify_admin_password($currentPassword)) {
        pm_json_response(['error' => 'Password attuale non corretta.'], 401);
    }
    pm_save_admin_password($newPassword);
    pm_json_response(['updated' => true]);
}

function pm_get_admin_recovery_email(): string {
    global $ADMIN_AUTH_FILE;
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $email = trim((string)($auth['recoveryEmail'] ?? ''));
    return filter_var($email, FILTER_VALIDATE_EMAIL) ? $email : 'info@merceriesempione.it';
}

// GET / POST /api/admin/recovery-email
if ($route === '/admin/recovery-email' && ($method === 'GET' || $method === 'POST')) {
    pm_require_admin();
    if ($method === 'GET') {
        pm_json_response(['email' => pm_get_admin_recovery_email()]);
    }
    $body = pm_read_body();
    $currentPassword = (string)($body['currentPassword'] ?? '');
    if (!pm_verify_admin_password($currentPassword)) {
        pm_json_response(['error' => 'Password attuale non corretta.'], 401);
    }
    $email = trim((string)($body['email'] ?? ''));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 120) {
        pm_json_response(['error' => 'Inserisci un indirizzo email valido.'], 400);
    }
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $auth['recoveryEmail'] = $email;
    $auth['updatedAt'] = gmdate('c');
    pm_write_json($ADMIN_AUTH_FILE, $auth);
    pm_json_response(['saved' => true, 'email' => $email]);
}

// POST /api/admin/forgot-password
if ($method === 'POST' && $route === '/admin/forgot-password') {
    if (!pm_rate_limit_check('admin_forgot_pw', 3, 900, true)) {
        header('Retry-After: 900');
        pm_json_response(['error' => 'Troppe richieste di reset. Riprova tra 15 minuti.'], 429);
    }
    $recoveryEmail = pm_get_admin_recovery_email();
    $rawToken = bin2hex(random_bytes(32));
    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $auth['resetTokenHash'] = hash('sha256', $rawToken);
    $auth['resetExpiresAt'] = time() + 900; // 15 minuti
    pm_write_json($ADMIN_AUTH_FILE, $auth);

    $resetUrl = pm_get_base_url() . '/admin?reset=' . $rawToken;
    $subject = 'Reset Password Admin - Mercerie Bistrot Sempione';
    $textBody = "Hai richiesto il reset della password per la Dashboard Admin.\r\n\r\n"
        . "Apri questo link entro 15 minuti per impostare una nuova password:\r\n"
        . $resetUrl . "\r\n\r\n"
        . "Se non sei stato tu a richiederlo, ignora questa email.\r\n";

    $fromEmail = pm_clean_header_value(pm_env('MAIL_FROM_ADDRESS', 'info@merceriesempione.it'));
    if (!filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
        $fromEmail = 'info@merceriesempione.it';
    }
    $fromName = pm_env('MAIL_FROM_NAME', 'Mercerie — Bistrot Sempione');
    $encodedFrom = pm_encode_mime_header($fromName) . " <{$fromEmail}>";
    $encodedSubject = pm_encode_mime_header($subject);
    $dateHeader = gmdate('D, d M Y H:i:s +0000');
    $messageId = '<' . time() . '.' . bin2hex(random_bytes(6)) . '@merceriesempione.it>';
    $rawSmtpMsg = implode("\r\n", [
        "Date: {$dateHeader}",
        "From: {$encodedFrom}",
        "To: <{$recoveryEmail}>",
        "Reply-To: {$encodedFrom}",
        "Subject: {$encodedSubject}",
        "Message-ID: {$messageId}",
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        '',
        $textBody
    ]);

    if (!pm_smtp_send($recoveryEmail, $encodedSubject, $rawSmtpMsg, $fromEmail)) {
        $headers = [
            "From: {$encodedFrom}",
            "Reply-To: {$encodedFrom}",
            "Message-ID: {$messageId}",
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8'
        ];
        @mail($recoveryEmail, $encodedSubject, $textBody, implode("\r\n", $headers), "-f{$fromEmail}");
    }

    pm_json_response([
        'sent' => true,
        'message' => 'Se l\'email di recupero è configurata, è stato inviato un link di ripristino valido 15 minuti.'
    ]);
}

// POST /api/admin/reset-password
if ($method === 'POST' && $route === '/admin/reset-password') {
    if (!pm_rate_limit_check('admin_reset_pw', 5, 900, true)) {
        header('Retry-After: 900');
        pm_json_response(['error' => 'Troppi tentativi di reset. Riprova tra 15 minuti.'], 429);
    }
    $body = pm_read_body();
    $token = trim((string)($body['token'] ?? ''));
    $newPassword = (string)($body['newPassword'] ?? '');

    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        pm_json_response(['error' => 'Link di reset non valido o scaduto.'], 400);
    }
    if (strlen($newPassword) < 12) {
        pm_json_response(['error' => 'La nuova password deve avere almeno 12 caratteri.'], 400);
    }

    $auth = pm_read_json($ADMIN_AUTH_FILE, []);
    $storedHash = (string)($auth['resetTokenHash'] ?? '');
    $expiresAt = (int)($auth['resetExpiresAt'] ?? 0);

    if ($storedHash === '' || $expiresAt < time() || !hash_equals($storedHash, hash('sha256', $token))) {
        pm_json_response(['error' => 'Link di reset non valido o scaduto. Richiedine uno nuovo.'], 400);
    }

    unset($auth['resetTokenHash'], $auth['resetExpiresAt']);
    pm_write_json($ADMIN_AUTH_FILE, $auth);

    pm_save_admin_password($newPassword);
    pm_rate_limit_clear('admin_login_fail');
    pm_json_response(['reset' => true]);
}

// GET /api/admin/bookings
if ($method === 'GET' && $route === '/admin/bookings') {
    pm_require_admin();
    $date = trim((string)($_GET['date'] ?? ''));
    $bookings = pm_read_json($BOOKINGS_FILE, []);
    $changed = false;
    $bookings = pm_prune_expired_pending_bookings($bookings, $changed);
    if ($changed) {
        pm_write_json($BOOKINGS_FILE, $bookings);
    }
    $filtered = $date !== ''
        ? array_values(array_filter($bookings, function ($b) use ($date): bool {
            return is_array($b) && ($b['date'] ?? '') === $date;
        }))
        : array_values($bookings);

    usort($filtered, function ($a, $b): int {
        $ka = ($a['date'] ?? '') . ' ' . ($a['time'] ?? '');
        $kb = ($b['date'] ?? '') . ' ' . ($b['time'] ?? '');
        return strcmp($ka, $kb);
    });
    $filtered = array_map('pm_sanitize_booking_for_output', $filtered);

    $availability = $date !== '' ? pm_compute_date_availability($date, 1, 'Indifferente') : [];
    pm_json_response(['bookings' => $filtered, 'availability' => $availability]);
}

// POST /api/admin/bookings
if ($method === 'POST' && $route === '/admin/bookings') {
    pm_require_admin();
    $body = pm_read_body();
    $date = trim((string)($body['date'] ?? ''));
    $time = trim((string)($body['time'] ?? ''));
    $guestsRaw = $body['guests'] ?? null;
    $zone = trim((string)($body['zone'] ?? 'Sala Ingresso'));
    if ($zone === '') $zone = 'Sala Ingresso';
    $firstName = trim((string)($body['firstName'] ?? ''));
    $lastName = trim((string)($body['lastName'] ?? ''));
    $phone = trim((string)($body['phone'] ?? ''));
    $notes = trim((string)($body['notes'] ?? ''));
    $force = !empty($body['force']);

    if ($date === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || $time === '' || $guestsRaw === null || $firstName === '' || $phone === '') {
        pm_json_response(['error' => 'Dati mancanti o non validi per la prenotazione manuale.'], 400);
    }
    $numGuests = filter_var($guestsRaw, FILTER_VALIDATE_INT);
    if ($numGuests === false || $numGuests < 1 || $numGuests > 30) {
        pm_json_response(['error' => 'Numero di persone non valido (1-30).'], 400);
    }
    $settings = pm_read_json($SETTINGS_FILE, []);
    $allowedZones = array_keys(isset($settings['zoneCapacities']) && is_array($settings['zoneCapacities']) && count($settings['zoneCapacities']) > 0
        ? $settings['zoneCapacities']
        : ['Sala Ingresso' => 20, 'Sala Interna' => 20]);
    if (!in_array($zone, $allowedZones, true)) {
        pm_json_response(['error' => 'Zona selezionata non valida.'], 400);
    }

    if (!$force) {
        $availability = pm_compute_date_availability($date, $numGuests, $zone);
        $slotInfo = null;
        foreach ($availability as $s) {
            if ($s['time'] === $time) {
                $slotInfo = $s;
                break;
            }
        }
        if ($slotInfo === null || !$slotInfo['available']) {
            pm_json_response([
                'error' => "Capienza esaurita alle {$time} per {$numGuests} persone. Seleziona \"Forza inserimento\" se vuoi comunque aggiungerla."
            ], 409);
        }
    }

    $bookings = pm_read_json($BOOKINGS_FILE, []);
    $newBooking = [
        'id' => 'PM-' . strtoupper(bin2hex(random_bytes(3))),
        'date' => $date,
        'time' => $time,
        'guests' => $numGuests,
        'zone' => $zone,
        'firstName' => $firstName,
        'lastName' => $lastName,
        'phone' => $phone,
        'notes' => $notes,
        'source' => 'phone',
        'status' => 'confirmed',
        'createdAt' => gmdate('c')
    ];

    $bookings[] = $newBooking;
    pm_write_json($BOOKINGS_FILE, $bookings);
    pm_json_response(['booking' => $newBooking], 201);
}

// PATCH /api/admin/bookings/:id  |  DELETE /api/admin/bookings/:id
if (preg_match('#^/admin/bookings/([^/]+)$#', $route, $matches)) {
    pm_require_admin();
    $bookingId = rawurldecode($matches[1]);

    if ($method === 'PATCH') {
        $body = pm_read_body();
        $bookings = pm_read_json($BOOKINGS_FILE, []);
        $foundIdx = -1;
        foreach ($bookings as $idx => $b) {
            if (is_array($b) && ($b['id'] ?? '') === $bookingId) {
                $foundIdx = $idx;
                break;
            }
        }
        if ($foundIdx === -1) {
            pm_json_response(['error' => 'Prenotazione non trovata.'], 404);
        }
        if (!empty($body['status'])) {
            $nextStatus = (string)$body['status'];
            if (!in_array($nextStatus, ['confirmed', 'cancelled', 'pending_verification'], true)) {
                pm_json_response(['error' => 'Stato prenotazione non valido.'], 400);
            }
            $bookings[$foundIdx]['status'] = $nextStatus;
            if ($nextStatus === 'confirmed') {
                unset($bookings[$foundIdx]['verifyTokenHash'], $bookings[$foundIdx]['expiresAt']);
            }
        }
        pm_write_json($BOOKINGS_FILE, $bookings);
        pm_json_response(['booking' => pm_sanitize_booking_for_output($bookings[$foundIdx])]);
    }

    if ($method === 'DELETE') {
        $bookings = pm_read_json($BOOKINGS_FILE, []);
        $next = array_values(array_filter($bookings, function ($b) use ($bookingId): bool {
            return !is_array($b) || ($b['id'] ?? '') !== $bookingId;
        }));
        pm_write_json($BOOKINGS_FILE, $next);
        pm_json_response(['deleted' => true]);
    }
}

// GET /api/admin/settings
if ($method === 'GET' && $route === '/admin/settings') {
    pm_require_admin();
    $settings = pm_read_json($SETTINGS_FILE, []);
    unset($settings['adminPasswordHash']);
    pm_json_response($settings);
}

// PUT /api/admin/settings
if ($method === 'PUT' && $route === '/admin/settings') {
    pm_require_admin();
    $body = pm_read_body();
    $settings = pm_read_json($SETTINGS_FILE, []);
    if (isset($body['zoneCapacities']) && is_array($body['zoneCapacities'])) {
        $cleanCaps = [];
        foreach ($body['zoneCapacities'] as $zName => $zCap) {
            $cleanCaps[(string)$zName] = max(0, (int)$zCap);
        }
        $settings['zoneCapacities'] = $cleanCaps;
    }
    if (!empty($body['occupancySlotsCount'])) {
        $settings['occupancySlotsCount'] = max(1, (int)$body['occupancySlotsCount']);
    }
    if (array_key_exists('bookingsEnabled', $body)) {
        $settings['bookingsEnabled'] = (bool)$body['bookingsEnabled'];
    }
    if (isset($body['bookingsDisabledMessage'])) {
        $settings['bookingsDisabledMessage'] = trim((string)$body['bookingsDisabledMessage']);
    }
    unset($settings['adminPasswordHash']);
    pm_write_json($SETTINGS_FILE, $settings);
    pm_json_response($settings);
}

// POST /api/admin/blocks
if ($method === 'POST' && $route === '/admin/blocks') {
    pm_require_admin();
    $body = pm_read_body();
    $type = (string)($body['type'] ?? '');
    $date = trim((string)($body['date'] ?? ''));
    $time = trim((string)($body['time'] ?? ''));
    $reason = trim((string)($body['reason'] ?? 'Evento privato / Non disponibile'));
    if ($reason === '') $reason = 'Evento privato / Non disponibile';

    if ($date === '') {
        pm_json_response(['error' => 'Data richiesta.'], 400);
    }

    $settings = pm_read_json($SETTINGS_FILE, []);
    $settings['blockedDates'] = isset($settings['blockedDates']) && is_array($settings['blockedDates']) ? $settings['blockedDates'] : [];
    $settings['blockedSlots'] = isset($settings['blockedSlots']) && is_array($settings['blockedSlots']) ? $settings['blockedSlots'] : [];

    if ($type === 'date') {
        $exists = false;
        foreach ($settings['blockedDates'] as $d) {
            if (($d['date'] ?? '') === $date) {
                $exists = true;
                break;
            }
        }
        if (!$exists) {
            $settings['blockedDates'][] = ['date' => $date, 'reason' => $reason];
        }
    } elseif ($type === 'slot' && $time !== '') {
        $exists = false;
        foreach ($settings['blockedSlots'] as $s) {
            if (($s['date'] ?? '') === $date && ($s['time'] ?? '') === $time) {
                $exists = true;
                break;
            }
        }
        if (!$exists) {
            $settings['blockedSlots'][] = ['date' => $date, 'time' => $time, 'reason' => $reason];
        }
    } else {
        pm_json_response(['error' => 'Tipo di blocco non valido.'], 400);
    }

    unset($settings['adminPasswordHash']);
    pm_write_json($SETTINGS_FILE, $settings);
    pm_json_response($settings);
}

// DELETE /api/admin/blocks
if ($method === 'DELETE' && $route === '/admin/blocks') {
    pm_require_admin();
    $body = pm_read_body();
    $type = (string)($body['type'] ?? '');
    $date = trim((string)($body['date'] ?? ''));
    $time = trim((string)($body['time'] ?? ''));
    $settings = pm_read_json($SETTINGS_FILE, []);

    if ($type === 'date') {
        $settings['blockedDates'] = array_values(array_filter($settings['blockedDates'] ?? [], function ($d) use ($date): bool {
            return !is_array($d) || ($d['date'] ?? '') !== $date;
        }));
    } elseif ($type === 'slot') {
        $settings['blockedSlots'] = array_values(array_filter($settings['blockedSlots'] ?? [], function ($s) use ($date, $time): bool {
            return !is_array($s) || !(($s['date'] ?? '') === $date && ($s['time'] ?? '') === $time);
        }));
    }

    unset($settings['adminPasswordHash']);
    pm_write_json($SETTINGS_FILE, $settings);
    pm_json_response($settings);
}

// --- API Admin Splash Screen ---
if ($route === '/admin/splash') {
    pm_require_admin();
    global $SPLASH_FILE;
    if ($method === 'GET') {
        pm_json_response(['splashes' => pm_read_json($SPLASH_FILE, [])]);
    }
    if ($method === 'POST') {
        $body = pm_read_body();
        $image = (string)($body['image'] ?? '');
        $title = trim((string)($body['title'] ?? ''));
        $subtitle = trim((string)($body['subtitle'] ?? ''));
        $startsAt = trim((string)($body['startsAt'] ?? ''));
        $expiresAt = trim((string)($body['expiresAt'] ?? ''));
        if ($image === '' || $expiresAt === '') {
            pm_json_response(['error' => 'Immagine locandina e data di scadenza sono obbligatorie.'], 400);
        }
        if (!pm_validate_image_data_url($image)) {
            pm_json_response(['error' => 'Formato immagine locandina non valido (ammessi solo PNG o JPEG, max 5 MB).'], 400);
        }
        $list = pm_read_json($SPLASH_FILE, []);
        $newItem = [
            'id' => 'SP-' . strtoupper(bin2hex(random_bytes(3))),
            'title' => $title,
            'subtitle' => $subtitle,
            'image' => $image,
            'startsAt' => $startsAt,
            'expiresAt' => $expiresAt,
            'isSplash' => array_key_exists('isSplash', $body) ? (bool)$body['isSplash'] : true,
            'active' => true,
            'createdAt' => gmdate('c')
        ];
        array_unshift($list, $newItem);
        pm_write_json($SPLASH_FILE, $list);
        pm_json_response(['splash' => $newItem], 201);
    }
}

if (preg_match('#^/admin/splash/([^/]+)$#', $route, $m)) {
    pm_require_admin();
    global $SPLASH_FILE;
    $id = rawurldecode($m[1]);
    $list = pm_read_json($SPLASH_FILE, []);
    if ($method === 'PATCH') {
        $body = pm_read_body();
        foreach ($list as $idx => $it) {
            if (($it['id'] ?? '') === $id) {
                if (array_key_exists('active', $body)) $list[$idx]['active'] = (bool)$body['active'];
                if (array_key_exists('isSplash', $body)) $list[$idx]['isSplash'] = (bool)$body['isSplash'];
                if (array_key_exists('title', $body)) $list[$idx]['title'] = trim((string)$body['title']);
                if (array_key_exists('subtitle', $body)) $list[$idx]['subtitle'] = trim((string)$body['subtitle']);
                if (array_key_exists('startsAt', $body)) $list[$idx]['startsAt'] = trim((string)$body['startsAt']);
                if (!empty($body['expiresAt'])) $list[$idx]['expiresAt'] = trim((string)$body['expiresAt']);
                if (!empty($body['image'])) {
                    $nextImage = (string)$body['image'];
                    if (!pm_validate_image_data_url($nextImage)) {
                        pm_json_response(['error' => 'Formato immagine locandina non valido (ammessi solo PNG o JPEG, max 5 MB).'], 400);
                    }
                    $list[$idx]['image'] = $nextImage;
                }
            }
        }
        pm_write_json($SPLASH_FILE, $list);
        pm_json_response(['updated' => true]);
    }
    if ($method === 'DELETE') {
        $list = array_values(array_filter($list, function ($it) use ($id): bool {
            return ($it['id'] ?? '') !== $id;
        }));
        pm_write_json($SPLASH_FILE, $list);
        pm_json_response(['deleted' => true]);
    }
}

// PUT /api/admin/menu
if ($method === 'PUT' && $route === '/admin/menu') {
    pm_require_admin();
    $menu = pm_read_body();
    if (!isset($menu['tapList']) || !is_array($menu['tapList'])) {
        pm_json_response(['error' => 'Struttura menu non valida.'], 400);
    }
    pm_write_json($MENU_FILE, $menu);
    pm_json_response(['saved' => true, 'menu' => $menu]);
}

// POST /api/admin/social/publish
if ($method === 'POST' && $route === '/admin/social/publish') {
    pm_require_admin();
    $body = pm_read_body();
    $caption = trim((string)($body['caption'] ?? ''));
    $imageDataUrl = (string)($body['imageDataUrl'] ?? '');
    $publishFb = isset($body['publishFb']) ? (bool)$body['publishFb'] : true;
    $publishIg = isset($body['publishIg']) ? (bool)$body['publishIg'] : true;

    $pageToken = pm_env('META_PAGE_TOKEN', '');
    $pageId = pm_env('META_PAGE_ID', '');
    $igUserId = pm_env('META_IG_USER_ID', '');
    $graphVersion = pm_env('META_GRAPH_API_VERSION', 'v21.0');

    if ($pageToken === '' || ($pageId === '' && $igUserId === '')) {
        pm_json_response([
            'error' => 'Chiavi API Meta non ancora configurate sul server (META_PAGE_TOKEN, META_PAGE_ID, META_IG_USER_ID). Puoi comunque scaricare immagine e testo qui sopra.'
        ], 400);
    }
    if ($caption === '' || $imageDataUrl === '') {
        pm_json_response(['error' => 'Immagine e testo del post sono obbligatori.'], 400);
    }

    if (!preg_match('#^data:image/(png|jpeg|jpg);base64,(.+)$#s', $imageDataUrl, $matches)) {
        pm_json_response(['error' => 'Formato immagine non valido.'], 400);
    }

    $binary = base64_decode($matches[2], true);
    if ($binary === false || strlen($binary) === 0 || strlen($binary) > 5 * 1024 * 1024) {
        pm_json_response(['error' => 'Immagine non valida o superiore a 5 MB.'], 400);
    }

    $ext = $matches[1] === 'png' ? 'png' : 'jpg';
    $fileName = 'social-' . time() . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
    if (!is_dir($UPLOAD_DIR)) {
        @mkdir($UPLOAD_DIR, 0755, true);
    }
    if (@file_put_contents($UPLOAD_DIR . '/' . $fileName, $binary) === false) {
        pm_json_response(['error' => 'Impossibile salvare l\'immagine nella cartella uploads/.'], 500);
    }

    $publicImageUrl = pm_get_base_url() . '/uploads/' . $fileName;
    $results = [];

    try {
        if ($publishFb && $pageId !== '') {
            $results['facebook'] = pm_http_post_json(
                "https://graph.facebook.com/{$graphVersion}/{$pageId}/photos",
                [
                    'url' => $publicImageUrl,
                    'message' => $caption,
                    'access_token' => $pageToken
                ]
            );
        }
        if ($publishIg && $igUserId !== '') {
            $createData = pm_http_post_json(
                "https://graph.facebook.com/{$graphVersion}/{$igUserId}/media",
                [
                    'image_url' => $publicImageUrl,
                    'caption' => $caption,
                    'access_token' => $pageToken
                ]
            );
            if (!empty($createData['id'])) {
                $results['instagram'] = pm_http_post_json(
                    "https://graph.facebook.com/{$graphVersion}/{$igUserId}/media_publish",
                    [
                        'creation_id' => $createData['id'],
                        'access_token' => $pageToken
                    ]
                );
            } else {
                $results['instagram'] = $createData;
            }
        }
        pm_json_response([
            'published' => true,
            'publicImageUrl' => $publicImageUrl,
            'results' => $results
        ]);
    } catch (Throwable $e) {
        pm_json_response(['error' => 'Errore pubblicazione Meta: ' . $e->getMessage()], 500);
    }
}

pm_json_response(['error' => 'Endpoint API non trovato.', 'route' => $route], 404);
