const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Mercerie2026!';
const TOKEN_SECRET = process.env.TOKEN_SECRET || crypto.randomBytes(32).toString('hex');

const DATA_DIR = path.join(__dirname, 'data');
const MENU_FILE = path.join(DATA_DIR, 'menu.json');
const BOOKINGS_FILE = path.join(DATA_DIR, 'bookings.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --- Helpers Persistenza JSON ---
function readJSON(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    console.error(`Errore lettura ${filePath}:`, err);
    return fallback;
  }
}

function writeJSON(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

// --- Helpers Autenticazione Admin ---
function getTokenVersion() {
  const settings = readJSON(SETTINGS_FILE, {});
  return Number(settings.tokenVersion) || 1;
}

function createToken() {
  const payload = Buffer.from(JSON.stringify({
    role: 'admin',
    v: getTokenVersion(),
    exp: Date.now() + 2 * 3600 * 1000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.role === 'admin' && Number(data.v) === getTokenVersion() && data.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!verifyToken(token)) {
    return res.status(401).json({ error: 'Non autorizzato. Effettua il login.' });
  }
  next();
}

// --- Logica Disponibilità & Anti-Overbooking ---
function getOccupiedWindowIndices(slotIndex, totalSlots, occupancyCount) {
  const indices = [];
  for (let i = 0; i < occupancyCount; i++) {
    const idx = slotIndex + i;
    if (idx < totalSlots) indices.push(idx);
  }
  return indices;
}

function computeDateAvailability(date, guests = 2, requestedZone = 'Indifferente') {
  const settings = readJSON(SETTINGS_FILE, {});
  const bookings = readJSON(BOOKINGS_FILE, []);
  const slots = settings.slots || [];
  const occupancyCount = settings.occupancySlotsCount || 3;
  const zoneCapacities = settings.zoneCapacities || { 'Sala Ingresso': 20, 'Sala Interna': 20 };
  const totalCapacity = Object.values(zoneCapacities).reduce((a, b) => a + b, 0);

  const dayOfWeek = new Date(`${date}T12:00:00`).getDay();
  const isWeekendLate = dayOfWeek === 5 || dayOfWeek === 6; // Ven-Sab fino alle 02:00
  const blockedDateEntry = (settings.blockedDates || []).find((b) => b.date === date);
  const activeBookings = bookings.filter((b) => b.date === date && b.status === 'confirmed');

  // Calcola occupazione per ogni indice di slot e per zona
  const occupancyBySlot = slots.map(() => ({
    total: 0,
    byZone: Object.keys(zoneCapacities).reduce((acc, z) => ({ ...acc, [z]: 0 }), {})
  }));

  for (const booking of activeBookings) {
    const startIdx = slots.indexOf(booking.time);
    if (startIdx === -1) continue;
    const indices = getOccupiedWindowIndices(startIdx, slots.length, occupancyCount);
    const zoneKey = zoneCapacities[booking.zone] !== undefined ? booking.zone : 'Sala Ingresso';
    for (const idx of indices) {
      occupancyBySlot[idx].total += booking.guests;
      occupancyBySlot[idx].byZone[zoneKey] = (occupancyBySlot[idx].byZone[zoneKey] || 0) + booking.guests;
    }
  }

  return slots.map((time, idx) => {
    if (!isWeekendLate && (time === '23:30' || time === '00:00' || time === '00:30')) {
      return {
        time,
        available: false,
        remaining: 0,
        reason: 'Chiusura 24:00'
      };
    }

    if (blockedDateEntry) {
      return {
        time,
        available: false,
        remaining: 0,
        reason: blockedDateEntry.reason || 'Chiuso / Evento privato'
      };
    }

    const blockedSlotEntry = (settings.blockedSlots || []).find((s) => s.date === date && s.time === time);
    if (blockedSlotEntry) {
      return {
        time,
        available: false,
        remaining: 0,
        reason: blockedSlotEntry.reason || 'Non disponibile'
      };
    }

    const windowIndices = getOccupiedWindowIndices(idx, slots.length, occupancyCount);
    let minRemaining = Infinity;

    for (const wIdx of windowIndices) {
      const slotOcc = occupancyBySlot[wIdx];
      if (requestedZone !== 'Indifferente' && zoneCapacities[requestedZone] !== undefined) {
        const rem = zoneCapacities[requestedZone] - (slotOcc.byZone[requestedZone] || 0);
        minRemaining = Math.min(minRemaining, rem);
      } else {
        const remTotal = totalCapacity - slotOcc.total;
        minRemaining = Math.min(minRemaining, remTotal);
      }
    }

    const remaining = Math.max(0, minRemaining);
    const available = remaining >= guests;

    return {
      time,
      available,
      remaining,
      occupiedTotal: occupancyBySlot[idx].total,
      totalCapacity,
      reason: available ? null : 'Esaurito'
    };
  });
}

// --- Pagine HTML ---
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/menu', (req, res) => res.sendFile(path.join(__dirname, 'public', 'menu.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// --- API Pubbliche ---
app.get('/api/menu', (req, res) => {
  const menu = readJSON(MENU_FILE, { tapList: [], cocktails: [], wines: [], spirits: [], food: [] });
  if (req.query.public === '1') {
    const filterAvail = (arr) => (arr || []).filter((item) => item.available !== false);
    return res.json({
      tapList: filterAvail(menu.tapList),
      cocktails: filterAvail(menu.cocktails),
      wines: filterAvail(menu.wines),
      spirits: filterAvail(menu.spirits),
      food: filterAvail(menu.food)
    });
  }
  res.json(menu);
});

app.get('/api/availability', (req, res) => {
  const { date, guests = '2', zone = 'Indifferente' } = req.query;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Data non valida (formato richiesto YYYY-MM-DD).' });
  }
  const settings = readJSON(SETTINGS_FILE, {});
  const allowedZones = Object.keys(settings.zoneCapacities || { 'Sala Ingresso': 20, 'Sala Interna': 20 });
  if (zone !== 'Indifferente' && !allowedZones.includes(zone)) {
    return res.status(400).json({ error: 'Zona non valida.' });
  }
  const numGuests = Math.max(1, Math.min(20, parseInt(guests, 10) || 2));
  const availability = computeDateAvailability(date, numGuests, zone);
  res.json({ date, guests: numGuests, zone, slots: availability });
});

app.post('/api/bookings', (req, res) => {
  const { date, time, guests, zone = 'Indifferente', firstName, lastName, phone, notes = '' } = req.body;

  if (!date || !time || !guests || !firstName || !lastName || !phone) {
    return res.status(400).json({ error: 'Compila tutti i campi obbligatori.' });
  }
  const numGuests = parseInt(guests, 10);
  if (isNaN(numGuests) || numGuests < 1 || numGuests > 15) {
    return res.status(400).json({ error: 'Numero di persone non valido (1-15).' });
  }

  const availability = computeDateAvailability(date, numGuests, zone);
  const slotInfo = availability.find((s) => s.time === time);
  if (!slotInfo || !slotInfo.available) {
    return res.status(409).json({
      error: `Lo slot delle ${time} è esaurito o non disponibile per ${numGuests} persone nella zona selezionata.`
    });
  }

  const bookings = readJSON(BOOKINGS_FILE, []);
  const newBooking = {
    id: `PM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    date,
    time,
    guests: numGuests,
    zone,
    firstName: String(firstName).trim(),
    lastName: String(lastName).trim(),
    phone: String(phone).trim(),
    notes: String(notes).trim(),
    source: 'web',
    status: 'confirmed',
    createdAt: new Date().toISOString()
  };

  bookings.push(newBooking);
  writeJSON(BOOKINGS_FILE, bookings);

  res.status(201).json({ message: 'Prenotazione confermata!', booking: newBooking });
});

app.get('/api/qrcode', async (req, res) => {
  try {
    const targetUrl = req.query.url || `${req.protocol}://${req.get('host')}/menu`;
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#121212', light: '#F4EFE6' }
    });
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#121212', light: '#F4EFE6' }
    });
    res.json({ url: targetUrl, svg, dataUrl });
  } catch (err) {
    res.status(500).json({ error: 'Errore nella generazione del QR Code.' });
  }
});

// --- API Admin ---
function hashPassword(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest('hex');
}

function getExpectedPasswordHash() {
  const settings = readJSON(SETTINGS_FILE, {});
  return settings.adminPasswordHash || hashPassword(ADMIN_PASSWORD);
}

const loginFailTracker = new Map();

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const recent = (loginFailTracker.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (recent.length >= 5) {
    res.set('Retry-After', '900');
    return res.status(429).json({ error: 'Troppi tentativi di accesso falliti. Riprova tra 15 minuti.' });
  }
  const { password } = req.body;
  if (!password || hashPassword(password) !== getExpectedPasswordHash()) {
    recent.push(now);
    loginFailTracker.set(ip, recent);
    return res.status(401).json({ error: 'Password errata.' });
  }
  loginFailTracker.delete(ip);
  res.json({ token: createToken() });
});

app.post('/api/admin/change-password', requireAdmin, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword || String(newPassword).length < 6) {
    return res.status(400).json({ error: 'La nuova password deve avere almeno 6 caratteri.' });
  }
  if (hashPassword(currentPassword) !== getExpectedPasswordHash()) {
    return res.status(401).json({ error: 'Password attuale non corretta.' });
  }
  const settings = readJSON(SETTINGS_FILE, {});
  settings.adminPasswordHash = hashPassword(newPassword);
  settings.tokenVersion = getTokenVersion() + 1;
  writeJSON(SETTINGS_FILE, settings);
  res.json({ updated: true });
});

app.get('/api/admin/bookings', requireAdmin, (req, res) => {
  const { date } = req.query;
  const bookings = readJSON(BOOKINGS_FILE, []);
  const filtered = date ? bookings.filter((b) => b.date === date) : bookings;
  filtered.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

  let availability = [];
  if (date) {
    availability = computeDateAvailability(date, 1, 'Indifferente');
  }

  res.json({ bookings: filtered, availability });
});

app.post('/api/admin/bookings', requireAdmin, (req, res) => {
  const { date, time, guests, zone = 'Sala Ingresso', firstName, lastName, phone, notes = '', force = false } = req.body;
  if (!date || !time || !guests || !firstName || !phone) {
    return res.status(400).json({ error: 'Dati mancanti per la prenotazione manuale.' });
  }
  const numGuests = parseInt(guests, 10);

  if (!force) {
    const availability = computeDateAvailability(date, numGuests, zone);
    const slotInfo = availability.find((s) => s.time === time);
    if (!slotInfo || !slotInfo.available) {
      return res.status(409).json({
        error: `Capienza esaurita alle ${time} per ${numGuests} persone. Seleziona "Forza inserimento" se vuoi comunque aggiungerla.`
      });
    }
  }

  const bookings = readJSON(BOOKINGS_FILE, []);
  const newBooking = {
    id: `PM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    date,
    time,
    guests: numGuests,
    zone,
    firstName: String(firstName).trim(),
    lastName: String(lastName || '').trim(),
    phone: String(phone).trim(),
    notes: String(notes).trim(),
    source: 'phone',
    status: 'confirmed',
    createdAt: new Date().toISOString()
  };

  bookings.push(newBooking);
  writeJSON(BOOKINGS_FILE, bookings);
  res.status(201).json({ booking: newBooking });
});

app.patch('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const bookings = readJSON(BOOKINGS_FILE, []);
  const idx = bookings.findIndex((b) => b.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Prenotazione non trovata.' });

  if (req.body.status) {
    const nextStatus = String(req.body.status);
    if (!['confirmed', 'cancelled', 'pending_verification'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Stato prenotazione non valido.' });
    }
    bookings[idx].status = nextStatus;
  }
  writeJSON(BOOKINGS_FILE, bookings);
  res.json({ booking: bookings[idx] });
});

app.delete('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const bookings = readJSON(BOOKINGS_FILE, []);
  const next = bookings.filter((b) => b.id !== req.params.id);
  writeJSON(BOOKINGS_FILE, next);
  res.json({ deleted: true });
});

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  res.json(readJSON(SETTINGS_FILE, {}));
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const settings = readJSON(SETTINGS_FILE, {});
  const { zoneCapacities, occupancySlotsCount } = req.body;
  if (zoneCapacities) settings.zoneCapacities = zoneCapacities;
  if (occupancySlotsCount) settings.occupancySlotsCount = parseInt(occupancySlotsCount, 10);
  writeJSON(SETTINGS_FILE, settings);
  res.json(settings);
});

app.post('/api/admin/blocks', requireAdmin, (req, res) => {
  const { type, date, time, reason = 'Evento privato / Non disponibile' } = req.body;
  if (!date) return res.status(400).json({ error: 'Data richiesta.' });

  const settings = readJSON(SETTINGS_FILE, {});
  settings.blockedDates = settings.blockedDates || [];
  settings.blockedSlots = settings.blockedSlots || [];

  if (type === 'date') {
    if (!settings.blockedDates.some((d) => d.date === date)) {
      settings.blockedDates.push({ date, reason });
    }
  } else if (type === 'slot' && time) {
    if (!settings.blockedSlots.some((s) => s.date === date && s.time === time)) {
      settings.blockedSlots.push({ date, time, reason });
    }
  } else {
    return res.status(400).json({ error: 'Tipo di blocco non valido.' });
  }

  writeJSON(SETTINGS_FILE, settings);
  res.json(settings);
});

app.delete('/api/admin/blocks', requireAdmin, (req, res) => {
  const { type, date, time } = req.body;
  const settings = readJSON(SETTINGS_FILE, {});

  if (type === 'date') {
    settings.blockedDates = (settings.blockedDates || []).filter((d) => d.date !== date);
  } else if (type === 'slot') {
    settings.blockedSlots = (settings.blockedSlots || []).filter((s) => !(s.date === date && s.time === time));
  }

  writeJSON(SETTINGS_FILE, settings);
  res.json(settings);
});

app.put('/api/admin/menu', requireAdmin, (req, res) => {
  const menu = req.body;
  if (!menu || !menu.tapList) {
    return res.status(400).json({ error: 'Struttura menu non valida.' });
  }
  writeJSON(MENU_FILE, menu);
  res.json({ saved: true, menu });
});

// --- API Pubblicazione Social (Meta Graph API) ---
app.post('/api/admin/social/publish', requireAdmin, async (req, res) => {
  const { caption, imageDataUrl, publishFb = true, publishIg = true } = req.body;
  const pageToken = process.env.META_PAGE_TOKEN;
  const pageId = process.env.META_PAGE_ID;
  const igUserId = process.env.META_IG_USER_ID;

  if (!pageToken || (!pageId && !igUserId)) {
    return res.status(400).json({
      error: 'Chiavi API Meta non ancora configurate sul server (META_PAGE_TOKEN, META_PAGE_ID, META_IG_USER_ID). Puoi comunque scaricare immagine e testo qui sopra.'
    });
  }

  if (!caption || !imageDataUrl) {
    return res.status(400).json({ error: 'Immagine e testo del post sono obbligatori.' });
  }

  try {
    // Salva l'immagine su /uploads per ottenere un URL pubblico HTTPS
    const matches = imageDataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/);
    if (!matches) return res.status(400).json({ error: 'Formato immagine non valido.' });

    const ext = matches[1] === 'png' ? 'png' : 'jpg';
    const fileName = `social-${Date.now()}.${ext}`;
    const uploadDir = path.join(__dirname, 'public', 'uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(matches[2], 'base64'));

    const baseUrl = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`;
    const publicImageUrl = `${baseUrl}/uploads/${fileName}`;
    const results = {};

    if (publishFb && pageId) {
      const fbRes = await fetch(`https://graph.facebook.com/v21.0/${pageId}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: publicImageUrl, message: caption, access_token: pageToken })
      });
      results.facebook = await fbRes.json();
    }

    if (publishIg && igUserId) {
      const createRes = await fetch(`https://graph.facebook.com/v21.0/${igUserId}/media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: publicImageUrl, caption, access_token: pageToken })
      });
      const createData = await createRes.json();
      if (createData.id) {
        const pubRes = await fetch(`https://graph.facebook.com/v21.0/${igUserId}/media_publish`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ creation_id: createData.id, access_token: pageToken })
        });
        results.instagram = await pubRes.json();
      } else {
        results.instagram = createData;
      }
    }

    res.json({ published: true, publicImageUrl, results });
  } catch (err) {
    res.status(500).json({ error: `Errore pubblicazione Meta: ${err.message}` });
  }
});

app.listen(PORT, () => {
  console.log(`Pub Mercerie server attivo su http://localhost:${PORT}`);
});
