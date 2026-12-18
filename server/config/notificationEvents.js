const events = {
  booking_created: { recipients: ['rider', 'admin'], title: 'Booking request created', body: 'Your transfer request {bookingRef} is ready for coordination.', link: 'tracking' },
  booking_scheduled: { recipients: ['rider', 'admin'], title: 'Transfer scheduled', body: 'Request {bookingRef} is scheduled for {etaTime}.', link: 'tracking' },
  dispatch_started: { recipients: ['rider', 'driver', 'operator', 'admin'], title: 'Dispatch started', body: 'Dispatch has started for request {bookingRef}.', link: 'tracking' },
  driver_assigned: { recipients: ['rider', 'driver', 'hospital'], title: 'Ambulance assigned', body: 'A ground ambulance has been assigned to request {bookingRef}.', link: 'tracking' },
  en_route_to_pickup: { recipients: ['rider', 'driver', 'hospital'], title: 'Ambulance en route', body: 'The assigned ambulance is heading to pickup for {bookingRef}.', link: 'tracking' },
  arrived_pickup: { recipients: ['rider', 'driver', 'hospital'], title: 'Ambulance at pickup', body: 'The pickup team has arrived for request {bookingRef}.', link: 'tracking' },
  patient_onboard: { recipients: ['rider', 'driver', 'operator', 'hospital'], title: 'Patient on board', body: 'The patient is on board for request {bookingRef}.', link: 'tracking' },
  air_duty_accepted: { recipients: ['rider', 'operator', 'hospital', 'admin'], title: 'Air transfer accepted', body: 'An operator accepted the air duty for {bookingRef}.', link: 'tracking' },
  crew_briefed: { recipients: ['rider', 'operator', 'hospital'], title: 'Air crew briefed', body: 'The air crew briefing was recorded for {bookingRef}.', link: 'tracking' },
  departed: { recipients: ['rider', 'driver', 'operator', 'hospital'], title: 'Aircraft departed', body: 'The aircraft has departed for request {bookingRef}.', link: 'tracking' },
  in_flight: { recipients: ['rider', 'driver', 'operator', 'hospital', 'admin'], title: 'Transfer in flight', body: 'The air transfer for {bookingRef} is in flight.', link: 'tracking' },
  landed: { recipients: ['rider', 'driver', 'operator', 'hospital'], title: 'Aircraft landed', body: 'The aircraft has landed for request {bookingRef}.', link: 'tracking' },
  leg3_assigned: { recipients: ['rider', 'driver', 'hospital'], title: 'Destination ambulance assigned', body: 'A destination ambulance has been assigned to {bookingRef}.', link: 'tracking' },
  leg3_en_route: { recipients: ['rider', 'driver', 'hospital'], title: 'Destination ambulance en route', body: 'The destination ambulance is heading to the airport for {bookingRef}.', link: 'tracking' },
  leg3_arrived: { recipients: ['rider', 'driver', 'hospital'], title: 'Destination ambulance arrived', body: 'The destination ambulance has arrived for request {bookingRef}.', link: 'tracking' },
  journey_completed: { recipients: ['rider', 'driver', 'operator', 'hospital', 'admin'], title: 'Transfer completed', body: 'The coordinated transfer for {bookingRef} is complete.', link: 'tracking' },
  booking_cancelled: { recipients: ['rider', 'driver', 'operator', 'hospital', 'admin'], title: 'Transfer cancelled', body: 'Request {bookingRef} was cancelled.', link: 'tracking' },
  duty_unassigned: { recipients: ['rider', 'driver', 'operator', 'admin'], title: 'Duty needs reassignment', body: 'A duty for request {bookingRef} needs reassignment.', link: 'tracking' },
  quote_requested: { recipients: ['rider', 'operator', 'admin'], title: 'Quote requested', body: 'A transfer quote was requested for {bookingRef}.', link: 'quote' },
  quote_sent: { recipients: ['rider', 'operator', 'admin'], title: 'Operator quote received', body: 'An operator sent a quote for {bookingRef}.', link: 'quote' },
  quote_revised: { recipients: ['rider', 'operator', 'admin'], title: 'Operator quote revised', body: 'An operator revised the quote for {bookingRef}.', link: 'quote' },
  quote_accepted: { recipients: ['rider', 'operator', 'admin'], title: 'Quote accepted', body: 'The quote for {bookingRef} was accepted.', link: 'quote' },
  quote_declined: { recipients: ['rider', 'operator', 'admin'], title: 'Quote declined', body: 'The quote for {bookingRef} was declined.', link: 'quote' },
  quote_expired: { recipients: ['rider', 'operator', 'admin'], title: 'Quote expired', body: 'The quote for {bookingRef} has expired.', link: 'quote' },
  referral_sent: { recipients: ['rider', 'hospital', 'admin'], title: 'Hospital referral sent', body: 'A hospital referral was sent for request {bookingRef}.', link: 'referral' },
  referral_accepted: { recipients: ['rider', 'hospital', 'admin'], title: 'Hospital referral accepted', body: 'The receiving hospital accepted the referral for {bookingRef}.', link: 'referral' },
  referral_declined: { recipients: ['rider', 'hospital', 'admin'], title: 'Hospital referral declined', body: 'The receiving hospital declined the referral for {bookingRef}.', link: 'referral' },
  referral_more_info: { recipients: ['rider', 'hospital', 'admin'], title: 'Hospital requested information', body: 'The hospital requested more information for {bookingRef}.', link: 'referral' },
  referral_cancelled: { recipients: ['rider', 'hospital', 'admin'], title: 'Hospital referral cancelled', body: 'The hospital referral for {bookingRef} was cancelled.', link: 'referral' },
  pickup_change_pending: { recipients: ['rider', 'driver', 'operator', 'admin'], title: 'Pickup change pending review', body: 'A pickup change for {bookingRef} is waiting for review.', link: 'tracking' },
  pickup_change_applied: { recipients: ['rider', 'driver', 'operator'], title: 'Pickup updated', body: 'The pickup location for {bookingRef} was updated.', link: 'tracking' },
  pickup_change_rejected: { recipients: ['rider', 'driver', 'operator'], title: 'Pickup change not applied', body: 'The requested pickup change for {bookingRef} was not applied.', link: 'tracking' },
  feasibility_not_cleared: { recipients: ['rider', 'operator', 'admin'], title: 'Operational review update', body: 'The operator is reviewing operational feasibility.', link: 'tracking', riderBody: 'The operator is reviewing operational feasibility.' },
}

const bellOnlyEvents = new Set([
  'driver_assigned', 'en_route_to_pickup', 'arrived_pickup', 'patient_onboard', 'air_duty_accepted', 'crew_briefed', 'departed', 'in_flight', 'landed',
  'leg3_assigned', 'leg3_en_route', 'leg3_arrived', 'journey_completed', 'booking_cancelled', 'duty_unassigned', 'quote_requested',
  'referral_sent', 'referral_accepted', 'referral_declined', 'referral_more_info', 'referral_cancelled',
  'pickup_change_pending', 'pickup_change_applied', 'pickup_change_rejected', 'feasibility_not_cleared',
])

const allowedPlaceholders = new Set(['bookingRef', 'fromCity', 'toCity', 'status', 'etaTime', 'orgName', 'minutes'])
for (const [key, event] of Object.entries(events)) {
  for (const value of [event.title, event.body]) {
    for (const [, placeholder] of value.matchAll(/\{([^}]+)\}/g)) if (!allowedPlaceholders.has(placeholder)) throw new Error(`Unsupported notification placeholder in ${key}: ${placeholder}`)
  }
}
module.exports = { events, bellOnlyEvents, allowedPlaceholders }
