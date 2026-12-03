// export const MAP_STYLE_URL =
//   import.meta.env.VITE_MAP_STYLE_URL ||
//   "https://tiles.openfreemap.org/styles/liberty";

// // App data is { lat, lng }; MapLibre always receives [lng, lat].
// export const toMapCoordinate = (point) =>
//   Array.isArray(point)
//     ? [Number(point[1]), Number(point[0])]
//     : [Number(point.lng), Number(point.lat)];





export const MAP_STYLE_URL =
  import.meta.env.VITE_MAP_STYLE_URL ||
  "https://tiles.openfreemap.org/styles/liberty";

// App data is { lat, lng } or [lat, lng]. MapLibre needs [lng, lat].
export const toMapCoordinate = (point) =>
  Array.isArray(point)
    ? [Number(point[1]), Number(point[0])]
    : [Number(point.lng), Number(point.lat)];

// OSRM and GeoJSON already give [lng, lat]. Do NOT convert them again.
export const fromOsrm = (coords = []) =>
  coords.map(([lng, lat]) => [Number(lng), Number(lat)]);

// Convert an array of [lat, lng] pairs or {lat, lng} objects.
export const fromLatLngList = (list = []) => list.map(toMapCoordinate);

export const isValidLngLat = (c) =>
  Array.isArray(c) &&
  Number.isFinite(c[0]) &&
  Number.isFinite(c[1]) &&
  Math.abs(c[0]) <= 180 &&
  Math.abs(c[1]) <= 90;

// Dev-only sanity check: warn if a point is outside India.
export const warnIfOutsideIndia = (coords, label = "route") => {
  if (!import.meta.env.DEV) return;
  const bad = coords.find(
    ([lng, lat]) => lat < 6 || lat > 38 || lng < 66 || lng > 98,
  );
  if (bad) console.warn(`[map] ${label} has a point outside India`, bad);
};

// coords are [lng, lat]. Returns [[minLng,minLat],[maxLng,maxLat]] or null.
export const boundsFromCoords = (coords = []) => {
  const valid = coords.filter(isValidLngLat);
  if (valid.length === 0) return null;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of valid) {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  return [[minLng, minLat], [maxLng, maxLat]];
};

// Safe fit: never fits to the world, falls back to flyTo for tiny legs.
export const fitToCoords = (map, coords, padding, options = {}) => {
  const bounds = boundsFromCoords(coords);
  if (!map || !bounds) return;
  const [[w, s], [e, n]] = bounds;
  if (Math.abs(e - w) < 0.0005 && Math.abs(n - s) < 0.0005) {
    map.flyTo({ center: [w, s], zoom: 9, duration: 800 });
    return;
  }
  map.fitBounds(bounds, { padding, maxZoom: 12, duration: 800, ...options });
};

// Bearing in degrees from point a to b (both [lng, lat]), for plane rotation.
export const bearing = (a, b) => {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x =
    Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};


// Accepts [lat,lng], [lng,lat] or {lat,lng}. Returns [lng, lat].
// Auto-detects order using India's range (lat 6-38, lng 66-98).
export const toLngLatSmart = (p) => {
  if (!p) return [NaN, NaN];
  if (!Array.isArray(p)) return [Number(p.lng), Number(p.lat)];
  const a = Number(p[0]);
  const b = Number(p[1]);
  const aLooksLat = a >= 6 && a <= 38;
  const bLooksLng = b >= 66 && b <= 98;
  return aLooksLat && bLooksLng ? [b, a] : [a, b];
};