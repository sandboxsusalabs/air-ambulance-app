export function shouldUseAirLeg(originCity, destinationCity, roadDistanceKm, thresholdKm) {
  if (!originCity || !destinationCity || !Number.isFinite(roadDistanceKm)) return false
  const differentCities = originCity.trim().toLowerCase() !== destinationCity.trim().toLowerCase()
  return differentCities && roadDistanceKm >= thresholdKm
}
