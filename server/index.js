const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
require('dotenv').config();

const app = express();

const capacitorOrigins = ['https://localhost', 'capacitor://localhost', 'http://localhost'];
const allowedOrigins = [...new Set([
  ...capacitorOrigins,
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean),
])];

app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '1mb' }));

app.get('/', (req, res) => {
  res.json({ message: 'Air Ambulance API is running' });
});

app.use('/api/hospitals', require('./routes/hospitalRoutes'));
app.use('/api/airports', require('./routes/airportRoutes'));
app.use('/api/fleet', require('./routes/fleetRoutes'));
app.use('/api/aircraft', require('./routes/aircraftRoutes'));
app.use('/api/journey', require('./routes/journeyRoutes'));
app.use('/api/bookings', require('./routes/bookingRoutes'));

app.use((req, res) => res.status(404).json({ message: 'Endpoint not found.' }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ message: 'Request body contains invalid JSON.' });
  }
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    return res.status(400).json({ message: 'Request validation failed.', details: err.message });
  }
  console.error(err.message);
  res.status(err.status || 500).json({ message: err.status ? err.message : 'Internal server error.' });
});

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    if (process.env.MONGO_URI) {
      await mongoose.connect(process.env.MONGO_URI);
      console.log('MongoDB connected');
    } else {
      console.warn('MONGO_URI is not configured. Booking requests will be unavailable.');
    }
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
  }
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

if (require.main === module) startServer();

module.exports = { app, startServer };
