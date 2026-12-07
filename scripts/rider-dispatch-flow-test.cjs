const api = process.env.TEST_API || 'http://localhost:5001/api'
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function request(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${api}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`${method} ${path} (${response.status}): ${data.message || 'request failed'}`)
  return data
}
async function login(phone, role) { return (await request('/auth/verify-otp', { method: 'POST', body: { phone, otp: '123456', role } })).token }
async function getDriverToken(driverId) {
  for (let index = 1; index <= 40; index += 1) {
    const token = await login(`900001${String(index).padStart(4, '0')}`, 'driver')
    const { driver } = await request('/driver/profile', { token })
    if (String(driver._id) === String(driverId)) return token
  }
  throw new Error(`No seeded driver account found for ${driverId}`)
}
async function waitFor(predicate, description, timeout = 50000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { const value = await predicate(); if (value) return value; await wait(1000) }
  throw new Error(`Timed out waiting for ${description}`)
}
async function progressDuty(dutyId, token, statuses) {
  for (const status of statuses) await request(`/duties/${dutyId}/status`, { token, method: 'POST', body: { status } })
}

async function main() {
  const riderToken = await login('9000000001', 'rider')
  const [airportsData, hospitalsData] = await Promise.all([request('/airports'), request('/hospitals')])
  const airports = airportsData.airports
  let departure; let selectedAircraft
  for (const airport of airports) {
    const aircraftData = await request(`/aircraft?airportId=${airport._id}`)
    if (aircraftData.aircraft[0]) { departure = airport; selectedAircraft = aircraftData.aircraft[0]; break }
  }
  const arrival = airports.find((airport) => airport.code === 'DEL' && airport._id !== departure?._id) || airports.find((airport) => airport._id !== departure?._id)
  const hospital = hospitalsData.hospitals.find((item) => item.city?.toLowerCase() === arrival?.city?.toLowerCase()) || hospitalsData.hospitals[0]
  if (!selectedAircraft || !arrival || !hospital) throw new Error('Seeded journey fixtures are missing.')
  const bookingResponse = await request('/bookings', { token: riderToken, method: 'POST', body: {
    mode: 'air', patient: { name: 'Dispatch Flow Check', age: 54, gender: 'Other', phone: '9000000010', condition: 'Cardiac emergency', attendants: 1, pickupTime: new Date(Date.now() + 60 * 60_000).toISOString(), emergencyLevel: 'critical', lat: departure.lat, lng: departure.lng },
    hospitalId: hospital._id, aircraftId: selectedAircraft._id, fleetId: selectedAircraft._id, departureAirportId: departure._id, arrivalAirportId: arrival._id,
  } })
  const bookingId = bookingResponse.booking._id
  let tracking = await request(`/bookings/${bookingId}/tracking`, { token: riderToken })
  const firstGround = tracking.duties.find((duty) => duty.legIndex === 1)
  const firstOffer = await waitFor(async () => { const latest = await request(`/bookings/${bookingId}/tracking`, { token: riderToken }); return latest.duties.find((duty) => duty.legIndex === 1)?.offers?.find((offer) => offer.outcome === 'pending') }, 'first ground offer')
  const firstDriverToken = await getDriverToken(firstOffer.to)
  console.log(`Booking ${bookingResponse.booking.reference}: first offer to ${firstOffer.to}; leaving it unanswered for its 30 second timeout.`)
  const moved = await waitFor(async () => {
    const latest = await request(`/bookings/${bookingId}/tracking`, { token: riderToken })
    const duty = latest.duties.find((item) => item.legIndex === 1)
    return duty.offers?.length > 1 && duty.offers[0].outcome === 'missed' ? { duty, offer: duty.offers.find((item) => item.outcome === 'pending') } : null
  }, 'expired offer and next driver', 45000)
  console.log(`First offer outcome: ${moved.duty.offers[0].outcome}; next driver: ${moved.offer.to}`)
  const nextDriverToken = await getDriverToken(moved.offer.to)
  await request(`/duties/${firstGround._id}/accept`, { token: nextDriverToken, method: 'POST' })
  await progressDuty(firstGround._id, nextDriverToken, ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit', 'completed'])

  tracking = await request(`/bookings/${bookingId}/tracking`, { token: riderToken })
  const airDuty = tracking.duties.find((duty) => duty.type === 'air')
  const pendingAir = await waitFor(async () => { const latest = await request(`/bookings/${bookingId}/tracking`, { token: riderToken }); return latest.duties.find((duty) => duty.type === 'air')?.offers?.find((offer) => offer.outcome === 'pending') }, 'air operator offer')
  const operatorPhones = ['9000000003', ...Array.from({ length: 7 }, (_, index) => `9000001${String(index + 1).padStart(3, '0')}`)]
  let operatorToken; let operatorDashboard
  for (const phone of operatorPhones) {
    const candidateToken = await login(phone, 'operator')
    const data = await request('/operator/dashboard', { token: candidateToken })
    if (String(data.operator._id) === String(pendingAir.to)) { operatorToken = candidateToken; operatorDashboard = data; break }
  }
  if (!operatorToken) throw new Error('Could not find an account for the offered operator.')
  const offeredAircraftId = String(pendingAir.aircraft)
  const operatorFleet = operatorDashboard.fleet.find((item) => String(item._id) === offeredAircraftId) || operatorDashboard.fleet.find((item) => ['available', 'on_mission'].includes(item.status) && String(item.baseAirport) === String((awaitDutyPickupAirport(airDuty, airports))._id))
  if (!operatorFleet) throw new Error('No aircraft available to the offered operator.')
  const pilot = operatorFleet.pilots.find((item) => item.status === 'available')
  if (!pilot) throw new Error('No available pilot for the offered operator.')
  await request(`/operator/duties/${airDuty._id}/accept`, { token: operatorToken, method: 'POST', body: { aircraftId: operatorFleet._id, pilotId: pilot._id } })
  await progressDuty(airDuty._id, operatorToken, ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit', 'completed'])
  const finalGround = await waitFor(async () => { const latest = await request(`/bookings/${bookingId}/tracking`, { token: riderToken }); return latest.duties.find((duty) => duty.legIndex === 3 && duty.offers?.some((offer) => offer.outcome === 'pending')) }, 'leg three dispatch')
  const finalOffer = finalGround.offers.find((offer) => offer.outcome === 'pending')
  const finalDriverToken = await getDriverToken(finalOffer.to)
  await request(`/duties/${finalGround._id}/accept`, { token: finalDriverToken, method: 'POST' })
  await progressDuty(finalGround._id, finalDriverToken, ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit', 'completed'])
  const complete = await request(`/bookings/${bookingId}/tracking`, { token: riderToken })
  const statuses = complete.duties.map((duty) => `leg ${duty.legIndex} ${duty.type}: ${duty.status}`).join(' | ')
  console.log(`Completed flow: ${statuses}`)
  console.log(`Tracking URL: /track/${bookingId}`)
  console.log(`Rider tracking read: ${complete.duties.length} duties; My Bookings: ${(await request('/bookings/mine', { token: riderToken })).bookings.some((booking) => booking._id === bookingId) ? 'listed' : 'missing'}`)
  const invalidCancel = await fetch(`${api}/bookings/${bookingId}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${riderToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'x' }) })
  console.log(`Cancel reason validation: ${invalidCancel.status} (expected 400)`)
}

function awaitDutyPickupAirport(duty, airports) { const code = duty.pickup?.name?.match(/\(([A-Z]{3})\)/)?.[1]; return airports.find((airport) => airport.code === code) }

main().catch((error) => { console.error(error); process.exitCode = 1 })
