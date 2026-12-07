const capacitorOrigins = ['https://localhost', 'capacitor://localhost', 'http://localhost'];
const normalize = (origin) => origin.trim().replace(/\/+$/, '');
const allowedOrigins = [...new Set([
  ...capacitorOrigins,
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map(normalize).filter(Boolean),
])];
module.exports = { allowedOrigins, normalize };
