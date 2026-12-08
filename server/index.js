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

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.get("/", (req, res) => {
  res.json({ message: "Air Ambulance API is running" });
});

app.use("/api/hospitals", require("./routes/hospitalRoutes"));
app.use("/api/airports", require("./routes/airportRoutes"));
app.use("/api/fleet", require("./routes/fleetRoutes"));
app.use("/api/aircraft", require("./routes/aircraftRoutes"));
app.use("/api/journey", require("./routes/journeyRoutes"));
app.use("/api/bookings", require("./routes/bookingRoutes"));
app.use("/api/auth", require("./routes/authRoutes"));
app.use('/api/driver', require('./routes/driverRoutes'));
app.use('/api/operator', require('./routes/operatorRoutes'));
app.use('/api/duties', require('./routes/dutyRoutes'));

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

async function startServer() {
  if (!process.env.JWT_SECRET?.trim()) console.warn('JWT_SECRET is not configured. Authenticated API and Socket.IO sessions cannot be issued or verified. Set JWT_SECRET in the server environment before deployment.');
  try {
    if (process.env.MONGO_URI) {
      await mongoose.connect(process.env.MONGO_URI);
      console.log("MongoDB connected");
      await dispatch.sweepExpiredOffers();
      const sweeper = setInterval(() => dispatch.sweepExpiredOffers().catch((error) => console.error('Dispatch sweeper failed:', error.message)), 2000);
      sweeper.unref();
      const scheduling = require('./services/scheduleService');
      await scheduling.sweepScheduledBookings();
      const scheduleSweeper = setInterval(() => scheduling.sweepScheduledBookings().catch((error) => console.error('Scheduled booking sweeper failed:', error.message)), 30_000);
      scheduleSweeper.unref();
    } else {
      console.warn(
        "MONGO_URI is not configured. Booking requests will be unavailable.",
      );
    }
  } catch (err) {
    console.error("MongoDB connection error:", err.message);
  }
  server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

if (require.main === module) startServer();

module.exports = { app, server, io, startServer };
