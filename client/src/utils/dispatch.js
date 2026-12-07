export const formatMoney = (value) => Number.isFinite(Number(value)) ? `₹${Math.round(Number(value)).toLocaleString('en-IN')}` : '₹—'
export const mapLink = (point) => {
  const coordinatesAreValid = Number.isFinite(point?.lat) && Number.isFinite(point?.lng)
  if (!coordinatesAreValid) return 'https://www.google.com/maps'
  const destination = encodeURIComponent(`${point.lat},${point.lng}`)
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`
}
export const dutyIdOf = (duty) => duty?._id || duty?.dutyId
