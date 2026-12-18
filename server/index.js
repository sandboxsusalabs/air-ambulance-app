const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const http = require('http');
const { Server } = require('socket.io');
require("dotenv").config();
const { allowedOrigins, normalize } = require('./config/corsOrigins');
const { userFromToken } = require('./middleware/auth');
const realtime = require('./services/realtimeService');
const dispatch = require('./services/dispatchService');

const app = express();

const publicDataRate = new Map();
app.use('/api/public', (req, res, next) => {
  const now = Date.now(), key = req.ip || req.socket?.remoteAddress || 'unknown';
  for (const [ip, entry] of publicDataRate) if (now - entry.start >= 60000) publicDataRate.delete(ip);
  const entry = publicDataRate.get(key) || { start: now, count: 0 }; entry.count += 1; publicDataRate.set(key, entry);
  if (entry.count > 60) return res.status(429).set('Cache-Control', 'no-store').json({ message: 'Too many requests.' });
  next();
});

app.use(
  cors({
    origin: (origin, callback) => {
      // no origin = curl, mobile apps, same-origin
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(normalize(origin))) {
        return callback(null, true);
      }
      console.warn("CORS blocked origin:", origin);
      return callback(null, false);
    },
  }),
);
app.use(express.json({ limit: "1mb" }));

const trackingRate = new Map();
app.use('/api/public/track', (req, res, next) => {
  const now = Date.now(), ip = req.ip || 'unknown';
  for (const [key, value] of trackingRate) if (now - value.start >= 60000) trackingRate.delete(key);
  const take = (key, cap) => { const item = trackingRate.get(key) || { start: now, count: 0 }; item.count += 1; trackingRate.set(key, item); return item.count <= cap; };
  if (!take(`global`, 3000) || !take(`ip:${ip}`, 60)) return res.status(429).set('Cache-Control', 'no-store').json({ message: 'Too many requests.' });
  next();
});
app.use('/api', require('./routes/trackingLinkRoutes'));
app.get('/vendor/maplibre-gl.js', (req, res) => res.sendFile(require('path').join(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl.js')));
app.get('/vendor/maplibre-gl.css', (req, res) => res.sendFile(require('path').join(__dirname, 'node_modules/maplibre-gl/dist/maplibre-gl.css')));
app.get('/t/:token', (req, res) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }).sendFile(require('path').join(__dirname, 'public/tracking.html')));

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/api/auth", require("./routes/authRoutes"));

app.get("/", (req, res) => {
  res.json({ message: "Air Ambulance API is running" });
});

app.use('/api/notices', require('./routes/noticeRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/public', require('./routes/publicListingRoutes'));
app.use('/api/consent', require('./routes/consentRoutes'));
app.use('/api/admin/consent', require('./routes/adminConsentRoutes'));
app.use('/api/admin/notices', require('./routes/adminNoticeRoutes'));
app.use('/api/privacy', require('./routes/privacyRoutes'));
app.use('/api/admin/privacy', require('./routes/adminPrivacyRoutes'));

app.use("/api/hospitals", require("./routes/hospitalPortalPublicRoutes"));
app.use("/api/hospitals", require("./routes/hospitalRoutes"));
app.use("/api/hospital", require("./routes/hospitalPortalRoutes"));
app.use('/api/hospital/referrals', require('./routes/hospitalReferralRoutes'));
app.use("/api/admin/hospitals", require("./routes/hospitalPortalAdminRoutes"));
app.use('/api/admin/console', require('./routes/adminConsoleRoutes'));
app.use('/api', require('./routes/operatorPortalRoutes'));
app.use('/api/feasibility', require('./routes/feasibilityRoutes'));
app.use('/api/referrals', require('./routes/referralRoutes'));
app.use('/api/mission-types', require('./routes/missionTypeRoutes'));
app.use('/api/eta', require('./routes/etaRoutes'));
app.use('/api/admin/eta', require('./routes/adminEtaRoutes'));
app.use('/api/fare', require('./middleware/denyHospitalFare'));
app.use("/api/airports", require("./routes/airportRoutes"));
app.use("/api/fleet", require("./routes/fleetRoutes"));
app.use("/api/aircraft", require("./routes/aircraftRoutes"));
app.use("/api/journey", require("./routes/journeyRoutes"));
app.use('/api/bookings', require('./middleware/denyHospitalBookings'));
app.use("/api/bookings", require("./routes/bookingRoutes"));
app.use('/api/driver', require('./routes/driverRoutes'));
app.use('/api/operator', require('./routes/operatorRoutes'));
app.use('/api/duties', require('./routes/dutyRoutes'));
app.use('/api/quotes', require('./routes/quoteRoutes'));
require('./routes/fareRoutes').register(app);
app.use('/api', require('./routes/pickupChangeRoutes'));

app.use((req, res) => res.status(404).json({ message: "Endpoint not found." }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res
      .status(400)
      .json({ message: "Request body contains invalid JSON." });
  }
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res
      .status(400)
      .json({ message: "Request validation failed.", details: err.message });
  }
  console.error(err.message);
  res
    .status(err.status || 500)
    .json({ message: err.status ? err.message : "Internal server error." });
});

const PORT = process.env.PORT || 5000;
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(normalize(origin))) return callback(null, true);
    callback(new Error('Origin is not allowed by CORS'));
  } },
  transports: ['websocket', 'polling'],
});
realtime.setIo(io);
io.use(async (socket, next) => {
  try {
    const bearer = socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
    const token = socket.handshake.auth?.token || bearer;
    const user = await userFromToken(token);
    if (!user) return next(new Error('Authentication required'));
    socket.data.user = user;
    next();
  } catch { next(new Error('Authentication failed')); }
});
io.on('connection', (socket) => {
  socket.join(String(socket.data.user._id));
  if (socket.data.user.role === 'admin') socket.join('role:admin');
});

let startupPromise;
function startServer() {
  if (!startupPromise) startupPromise = startServerOnce();
  return startupPromise;
}

async function startServerOnce() {
  if (!process.env.MONGO_URI?.trim()) throw new Error('MONGO_URI is required. Set it to the MongoDB connection string before starting the server.');
  if (!process.env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET is required. Set a long random signing secret before starting the server.');
  for (const name of ['ALLOWED_ORIGINS', 'PUBLIC_TRACKING_BASE_URL']) {
    if (!process.env[name]?.trim()) console.warn(`${name} is not configured; its built-in fallback will be used.`);
  }
  try {
      await mongoose.connect(process.env.MONGO_URI);
      console.log("MongoDB connected");
      await dispatch.sweepExpiredOffers();
      const sweeper = setInterval(() => dispatch.sweepExpiredOffers().catch((error) => console.error('Dispatch sweeper failed:', error.message)), 2000);
      sweeper.unref();
      const scheduling = require('./services/scheduleService');
      await scheduling.sweepScheduledBookings();
      const scheduleSweeper = setInterval(() => scheduling.sweepScheduledBookings().catch((error) => console.error('Scheduled booking sweeper failed:', error.message)), 30_000);
      scheduleSweeper.unref();
      const quotes = require('./services/quoteService');
      await quotes.sweepExpiredQuotes();
      const quoteSweeper = setInterval(() => quotes.sweepExpiredQuotes().catch((error) => console.error('Quote sweeper failed:', error.message)), 30_000);
      quoteSweeper.unref();
      const referrals = require('./services/referralService');
      await referrals.expireDue();
      const referralSweeper = setInterval(() => referrals.expireDue().catch((error) => console.error('Referral expiry sweep failed:', error.message)), require('./config/referrals').expirySweepMs);
      referralSweeper.unref();
      const retention = require('./services/retentionService');
      await retention.dailySweep();
      const retentionSweeper = setInterval(() => retention.dailySweep().catch((error) => console.error('Retention dry-run sweep failed:', error.message)), require('./config/privacy').sweepIntervalMs);
      retentionSweeper.unref();
      const notifications = require('./services/notificationService');
      const notificationConfig = require('./config/notifications');
      await notifications.cleanupOldRead().catch((error) => console.error('Notification cleanup failed:', error.message));
      const notificationSweeper = setInterval(() => notifications.cleanupOldRead().catch((error) => console.error('Notification cleanup failed:', error.message)), notificationConfig.cleanupIntervalMs);
      notificationSweeper.unref();
      const operatorPortal = require('./controllers/operatorPortalController');
      await operatorPortal.sweepDocumentExpiry();
      const operatorPortalSweeper = setInterval(() => operatorPortal.sweepDocumentExpiry().catch((error) => console.error('Operator document expiry sweep failed:', error.message)), 24 * 60 * 60 * 1000);
      operatorPortalSweeper.unref();
  } catch (err) {
    throw new Error(`Server startup failed: ${err.message}`, { cause: err });
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, resolve);
  });
  console.log(`Server running on port ${PORT}`);
}

if (require.main === module) startServer().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
  server.close();
});

module.exports = { app, server, io, startServer };
