const path = require('node:path')
require('../server/node_modules/dotenv').config({ path: path.resolve(__dirname, '../server/.env') })
const mongoose = require('../server/node_modules/mongoose')
const { server } = require('../server/index')
const Booking = require('../server/models/Booking')
const Duty = require('../server/models/Duty')
const Airport = require('../server/models/Airport')
const Hospital = require('../server/models/Hospital')
const Fleet = require('../server/models/Fleet')
const Driver = require('../server/models/Driver')
const User = require('../server/models/User')
const AirOperator = require('../server/models/AirOperator')
const { signToken } = require('../server/middleware/auth')
const dispatch = require('../server/services/dispatchService')

const port = Number(process.env.LEG3_TEST_PORT || 5065)
const api = `http://127.0.0.1:${port}/api`
let testBookingId
let savedDrivers = []

async function request(url, token, options = {}) {
  let response
  try {
    response = await fetch(`${api}${url}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
    })
  } catch (error) {
    throw new Error(`Could not reach the leg 3 test server at ${api}: ${error.cause?.message || error.message}`)
  }
  const body = await response.json()
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${url} failed (${response.status}): ${body.message || JSON.stringify(body)}`)
  return body
}

async function main() {
  if (!process.env.MONGO_URI || !process.env.JWT_SECRET) throw new Error('MONGO_URI and JWT_SECRET are required in server/.env.')
  await mongoose.connect(process.env.MONGO_URI)
  await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', (error) => error ? reject(error) : resolve()))
  console.log(`Leg 3 test API listening at ${api}.`)

  const [departure, arrival, rider, fleet, hospital] = await Promise.all([
    Airport.findOne({ code: 'DEL' }).lean(), Airport.findOne({ code: 'BOM' }).lean(),
    User.findOne({ phone: '9000000001', role: 'rider' }),
    Fleet.findOne({ status: 'available', operator: { $exists: true, $ne: null } }).populate('baseAirport'),
    Hospital.findOne({ city: 'Mumbai' }).lean(),
  ])
  if (!departure || !arrival || !rider || !hospital) throw new Error('Seed airports, rider and a Mumbai hospital before running this test.')
  const aircraft = fleet?.baseAirport?.code === 'DEL' ? fleet : await Fleet.findOne({ baseAirport: departure._id, status: 'available', operator: { $exists: true, $ne: null } }).populate('baseAirport')
  if (!aircraft) throw new Error('No available Delhi aircraft linked to an operator.')

  const allDrivers = await Driver.find().populate('user', 'phone role')
  const targetDriver = allDrivers.find((driver) => driver.city?.toLowerCase() === arrival.city.toLowerCase() && driver.user?.role === 'driver' && !driver.currentDutyId)
  if (!targetDriver) throw new Error(`No seeded driver in destination city ${arrival.city}.`)
  savedDrivers = allDrivers.map((driver) => ({
    id: driver._id,
    location: driver.location?.toObject?.() || driver.location,
    city: driver.city,
    isOnline: driver.isOnline,
    isAvailable: driver.isAvailable,
    currentDutyId: driver.currentDutyId,
  }))
  await Driver.updateMany({}, { $set: { isOnline: false, isAvailable: false } })

  const created = await request('/bookings', signToken(rider), { method: 'POST', body: JSON.stringify({
    mode: 'air', aircraftId: String(aircraft._id), fleetId: String(aircraft._id),
    departureAirportId: String(departure._id), arrivalAirportId: String(arrival._id), hospitalId: String(hospital._id),
    patient: { name: 'Leg 3 dispatch test', age: 49, phone: rider.phone, condition: 'Dispatch test', attendants: 1, pickupTime: new Date(Date.now() + 3600000).toISOString(), emergencyLevel: 'urgent', lat: departure.lat, lng: departure.lng },
  }) })
  testBookingId = String(created.booking._id)
  const airDutyId = String(created.booking.duties?.[1])
  const airDuty = await Duty.findById(airDutyId).lean()
  const airOffer = airDuty?.offers?.slice().reverse().find((offer) => offer.outcome === 'pending')
  if (!airDuty || !airOffer) throw new Error('The booking did not immediately offer its air duty.')
  const operator = await AirOperator.findById(airOffer.to).populate('users')
  const operatorUser = operator?.users?.find((user) => user.role === 'operator')
  const offeredAircraft = await Fleet.findById(airOffer.aircraft || airDuty.aircraft)
  const pilot = offeredAircraft?.pilots?.find((item) => item.status === 'available')
  if (!operatorUser || !pilot || !offeredAircraft) throw new Error('Offered air operator, aircraft or available pilot is missing.')
  const operatorToken = signToken(operatorUser)
  await request(`/operator/duties/${airDutyId}/accept`, operatorToken, { method: 'POST', body: JSON.stringify({ aircraftId: String(offeredAircraft._id), pilotId: String(pilot._id) }) })
  console.log(`Operator accepted air duty using ${offeredAircraft.tailNumber} and ${pilot.name}.`)

  await Driver.updateOne({ _id: targetDriver._id }, { $set: { city: arrival.city, location: { lat: arrival.lat, lng: arrival.lng, updatedAt: new Date() }, isOnline: true, isAvailable: true }, $unset: { currentDutyId: 1 } })
  const riderToken = signToken(rider)
  for (const status of ['en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'in_transit']) {
    await request(`/duties/${airDutyId}/status`, operatorToken, { method: 'POST', body: JSON.stringify({ status }) })
    console.log(`Air duty transition: ${status}.`)
  }

  const leg3 = await Duty.findOne({ booking: testBookingId, legIndex: 3 }).lean()
  const pendingOffer = leg3?.offers?.slice().reverse().find((offer) => offer.outcome === 'pending')
  if (leg3?.status !== 'offered' || !pendingOffer || String(pendingOffer.to) !== String(targetDriver._id)) {
    throw new Error(`Leg 3 was not offered to the destination driver ${targetDriver.user.phone} in ${arrival.city}.`)
  }
  const tracking = await request(`/bookings/${testBookingId}/tracking`, riderToken)
  const trackingLeg3 = tracking.duties?.find((duty) => duty.legIndex === 3)
  if (trackingLeg3?.status !== 'offered') throw new Error('Rider tracking did not show leg 3 as searching/offered.')
  console.log(`Leg 3 is searching in rider tracking and offered to driver ${targetDriver.user.phone} (${targetDriver.city}) near ${arrival.code}.`)

  await request(`/duties/${airDutyId}/status`, operatorToken, { method: 'POST', body: JSON.stringify({ status: 'completed' }) })
  const releasedFleet = await Fleet.findById(offeredAircraft._id).lean()
  const releasedPilot = releasedFleet?.pilots?.find((item) => String(item._id) === String(pilot._id))
  if (releasedFleet?.status !== 'available' || releasedPilot?.status !== 'available') throw new Error('Landing did not release the aircraft and pilot.')
  console.log('Landed completed the air duty and returned the aircraft and pilot to available.')
  const invalidTransition = await fetch(`${api}/duties/${airDutyId}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` }, body: JSON.stringify({ status: 'completed' }) })
  const invalidBody = await invalidTransition.json()
  if (invalidTransition.status !== 400 || !invalidBody.message?.includes('Invalid transition')) throw new Error(`Invalid transition should return a clear 400 response: ${JSON.stringify(invalidBody)}`)
  console.log(`Invalid repeat transition was rejected clearly (${invalidTransition.status}): ${invalidBody.message}`)
}

main().catch((error) => { console.error(`Leg 3 test failed: ${error.stack || error.message}`); process.exitCode = 1 }).finally(async () => {
  if (testBookingId) {
    const booking = await Booking.findById(testBookingId).lean().catch(() => null)
    if (booking && booking.status !== 'cancelled') await dispatch.cancelBooking(testBookingId, await User.findOne({ phone: '9000000001', role: 'rider' }), 'Leg 3 test cleanup').catch((error) => console.error(`Leg 3 booking cleanup failed: ${error.message}`))
  }
  for (const driver of savedDrivers) {
    const update = { $set: { location: driver.location || {}, city: driver.city, isOnline: driver.isOnline, isAvailable: driver.isAvailable } }
    if (driver.currentDutyId) update.$set.currentDutyId = driver.currentDutyId
    else update.$unset = { currentDutyId: 1 }
    await Driver.updateOne({ _id: driver.id }, update).catch((error) => console.error(`Driver restore failed (${driver.id}): ${error.message}`))
  }
  if (server.listening) await new Promise((resolve) => server.close(resolve))
  if (mongoose.connection.readyState) await mongoose.disconnect()
})
