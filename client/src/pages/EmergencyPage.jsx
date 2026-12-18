import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, Check, Clock3, Cross, HeartPulse, MapPin, PhoneCall, Plane, Play, ShieldCheck, Star, Truck, X, AlertTriangle } from 'lucide-react'
import pricing from '../../../shared/journeyPricing.json'
import EmergencyMap from '../components/EmergencyMap'
import ConsentBlock from '../components/ConsentBlock'
import MissionTypeSelect from '../components/MissionTypeSelect'
import PickupEtaCard from '../components/PickupEtaCard'
import JourneyFleetSection from '../components/JourneyFleetSection'
import { getAirports } from '../services/airportService'
import { getAllHospitals } from '../services/hospitalService'
import { getAircraft, getFleetOverview, getGroundRoute } from '../services/journeyService'
import { reverseLocation } from '../services/locationService'
import api from '../services/api'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { curvedFlightLine, getCurrentPosition, haversineKm, isGeolocationAvailable } from '../utils/geo'
import { shouldUseAirLeg } from '../utils/journeyMode'
import { useFlowStore } from '../state/flowStore'
import './JourneyPlanner.css'
import './JourneyStep3.css'
import './JourneyStep3Overrides.css'
import './JourneyFleetDrawer.css'
import '../components/FleetAvailability.css'

const journeyLegColors = ['#2789cb', '#8057c3', '#e27159']
const journeyLabels = ['Ground ambulance', 'Air ambulance flight', 'Ground ambulance']
const bookingStatuses = ['Requested', 'Confirmed', 'Dispatched', 'In Flight', 'Arrived']

function formatDistance(value) {
  if (!Number.isFinite(value)) return '—'
  return value < 10 ? `${value.toFixed(1)} km` : `${Math.round(value).toLocaleString('en-IN')} km`
}

function formatDuration(minutes) {
  if (!Number.isFinite(minutes)) return '—'
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`
  const hours = Math.floor(minutes / 60)
  const remaining = Math.round(minutes % 60)
  return remaining ? `${hours} hr ${remaining} min` : `${hours} hr`
}

function formatMoney(value) {
  return `₹${Math.round(value || 0).toLocaleString('en-IN')}`
}

function normalizeHospital(hospital) { return { ...hospital, type: hospital.type || 'specialised', speciality: hospital.speciality || 'Critical care' } }

function nearbyCity(coords, cities) {
  if (!coords || !cities.length) return ''
  return cities.reduce((closest, city) => {
    const distance = haversineKm(coords.lat, coords.lng, city.lat, city.lng)
    return !closest || distance < closest.distance ? { name: city.name, distance } : closest
  }, null)?.name || ''
}

function groundFallback(origin, destination, title, from, to, color) {
  const distance = haversineKm(origin.lat, origin.lng, destination.lat, destination.lng) * 1.25
  const cost = Math.round(distance * pricing.groundRatePerKm) + pricing.groundBaseFee
  return {
    type: 'ground', title, from, to,
    geometry: [[origin.lat, origin.lng], [destination.lat, destination.lng]],
    distance, time: distance / pricing.groundSpeedKmph * 60, cost,
    source: 'approximate', color,
  }
}

async function routeGround(origin, destination, title, from, to, color) {
  const fallback = groundFallback(origin, destination, title, from, to, color)
  try {
    const route = await getGroundRoute(origin, destination)
    return {
      ...fallback, ...route, type: 'ground', title, from, to,
      cost: Math.round(route.distance * pricing.groundRatePerKm) + pricing.groundBaseFee,
      color,
    }
  } catch {
    return fallback
  }
}

function airportPair(origin, destination, airports, preferredId) {
  const rank = (point, candidates = airports) => candidates.map((airport) => ({ ...airport, distanceKm: haversineKm(point.lat, point.lng, airport.lat, airport.lng) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
  const availableAirports = airports.filter((airport) => (airport.summary?.available || 0) > 0)
  const departure = availableAirports.find((airport) => airport._id === preferredId) || rank(origin, availableAirports)[0]
  if (!departure) throw new Error('No seeded airports are available. Please try again shortly.')
  const arrival = rank(destination).find((airport) => airport._id !== departure._id && airport.code !== departure.code)
  if (!arrival) throw new Error('We could not find a different destination airport for this journey.')
  return [departure, arrival]
}

function localDateTimeAfter(minutes) {
  const value = new Date(Date.now() + minutes * 60000)
  value.setMinutes(value.getMinutes() - value.getTimezoneOffset())
  return value.toISOString().slice(0, 16)
}

function costSummary(stages) {
  const groundOne = stages[0]?.cost || 0
  const flight = stages.length === 3 ? stages[1].cost : 0
  const groundTwo = stages.length === 3 ? stages[2].cost : 0
  const subtotal = groundOne + flight + groundTwo
  const taxes = Math.round(subtotal * pricing.taxPercent / 100)
  return { groundOne, flight, groundTwo, subtotal, taxes, total: subtotal + taxes }
}

export default function EmergencyPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const geolocationAvailable = isGeolocationAvailable()
  const pickupLocationFromFlow = useFlowStore((state) => state.pickupLocation)
  const selectedHospitalFromFlow = useFlowStore((state) => state.selectedHospital)
  const flowCondition = useFlowStore((state) => state.condition)
  const setFlowPickupLocation = useFlowStore((state) => state.setPickupLocation)
  const setFlowSelectedHospital = useFlowStore((state) => state.setSelectedHospital)
  const setFlowStep = useFlowStore((state) => state.setStep)
  const setNativeBackHandler = useFlowStore((state) => state.setNativeBackHandler)
  const [origin, setOrigin] = useState(() => pickupLocationFromFlow ? { ...pickupLocationFromFlow, label: pickupLocationFromFlow.label || 'Selected pickup' } : null)
  const [locationStatus, setLocationStatus] = useState(pickupLocationFromFlow ? 'ready' : geolocationAvailable ? 'locating' : 'denied')
  const [hospitals, setHospitals] = useState([])
  const [airports, setAirports] = useState([])
  const [fleetAirports, setFleetAirports] = useState([])
  const [fleetDrawerAirport, setFleetDrawerAirport] = useState(null)
  const [preferredDepartureId, setPreferredDepartureId] = useState('')
  const [aircraft, setAircraft] = useState([])
  const [referenceLoading, setReferenceLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [destination, setDestination] = useState(selectedHospitalFromFlow || null)
  const [selectedAircraftId, setSelectedAircraftId] = useState('')
  const [previewAircraftId, setPreviewAircraftId] = useState('')
  const [fleetMessage, setFleetMessage] = useState('')
  const [stages, setStages] = useState([])
  const [airportPairSelected, setAirportPairSelected] = useState([])
  const [journeySummary, setJourneySummary] = useState(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const [selectedLeg, setSelectedLeg] = useState(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewSpeed, setPreviewSpeed] = useState(1)
  const [legendOpen, setLegendOpen] = useState(false)
  const [panelSnap, setPanelSnap] = useState('half')
  const [bookingOpen, setBookingOpen] = useState(false)
  const [bookingStep, setBookingStep] = useState('form')
  const [fleetRefreshKey, setFleetRefreshKey] = useState(0)
  const [bookingLoading, setBookingLoading] = useState(false)
  const [bookingError, setBookingError] = useState('')
  const [bookingResult, setBookingResult] = useState(null)
  const [bookingType, setBookingType] = useState('instant')
  const [missionType, setMissionType] = useState('')
  const [missionDetails, setMissionDetails] = useState({})
  const [missionValid, setMissionValid] = useState(false)
  const [scheduledForInput, setScheduledForInput] = useState(() => localDateTimeAfter(180))
  const [scheduleError, setScheduleError] = useState('')
  const [consentReady, setConsentReady] = useState(false)
  const [consentPayload, setConsentPayload] = useState(null)
  const [patientForm, setPatientForm] = useState(() => ({ name: '', age: '', phone: '', notes: '', attendants: '1', pickupTime: localDateTimeAfter(30), emergencyLevel: 'critical' }))
  const locationStarted = useRef(false)
  const restoredJourney = useRef(false)
  const bookingResume = useRef(null)
  const calculationId = useRef(0)
  const panelTouchY = useRef(null)
  const fleetDrawerRef = useRef(null)
  const onConsentChange = useCallback(({ ready, payload }) => { setConsentReady(ready); setConsentPayload(payload) }, [])

  const cities = useMemo(() => {
    const cityMap = new Map()
    hospitals.forEach((hospital) => {
      const record = cityMap.get(hospital.city) || { name: hospital.city, lat: 0, lng: 0, count: 0 }
      record.lat += hospital.lat
      record.lng += hospital.lng
      record.count += 1
      cityMap.set(hospital.city, record)
    })
    return [...cityMap.values()].map((city) => ({ ...city, lat: city.lat / city.count, lng: city.lng / city.count }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [hospitals])

  const selectedAircraft = aircraft.find((item) => item._id === selectedAircraftId)
  const estimateAircraft = aircraft[0]
  const clearJourney = useCallback(() => {
    calculationId.current += 1
    setFlowSelectedHospital(null)
    setDestination(null)
    setStages([])
    setAirportPairSelected([])
    setJourneySummary(null)
    setRouteLoading(false)
    setSelectedLeg(null)
    setPreviewing(false)
    setRouteError('')
  }, [setFlowSelectedHospital])

  const applyOrigin = useCallback(async (place, city = '') => {
    const next = { lat: Number(place.lat), lng: Number(place.lng), label: place.label || place.name || 'Selected pickup', city: city || place.city || '' }
    setOrigin(next)
    setFlowPickupLocation(next)
    setLocationStatus('ready')
    clearJourney()
    if (!place.label && place.kind !== 'city' && place.kind !== 'hospital') {
      try {
        const label = await reverseLocation(next.lat, next.lng)
        setOrigin((current) => current?.lat === next.lat && current?.lng === next.lng ? { ...current, label } : current)
      } catch { /* The coordinates remain usable when reverse geocoding is unavailable. */ }
    }
  }, [clearJourney, setFlowPickupLocation])

  const calculate = useCallback(async (pickup, target, aircraftId, preferredAirportId = preferredDepartureId) => {
    if (!pickup || !target) return
    const requestId = ++calculationId.current
    setRouteLoading(true)
    setRouteError('')
    setPreviewing(false)
    setSelectedLeg(null)
    setDestination(target)
    try {
      const direct = await routeGround(pickup, target, 'Ground ambulance', pickup.label, target.name, journeyLegColors[0])
      const originCity = pickup.city || nearbyCity(pickup, cities)
      const destinationCity = target.city || nearbyCity(target, cities)
      const differentCities = originCity && destinationCity && originCity.toLowerCase() !== destinationCity.toLowerCase()
      const airAvailable = shouldUseAirLeg(originCity, destinationCity, direct.distance, pricing.airRecommendationRoadKm)

      if (!airAvailable) {
        const stagesNext = [{ ...direct, title: 'Ground ambulance', from: pickup.label, to: target.name }]
        if (requestId !== calculationId.current) return
        const costs = costSummary(stagesNext)
        setStages(stagesNext)
        setAirportPairSelected([])
        setJourneySummary({ totalDistance: direct.distance, groundDistance: direct.distance, airDistance: 0, totalTime: direct.time, costs, mode: 'ground', sameCity: !differentCities, source: direct.source })
        setRouteLoading(false)
        return
      }

      const [departure, arrival] = airportPair(pickup, target, fleetAirports.length ? fleetAirports : airports, preferredAirportId)
      const availableAircraft = await getAircraft(departure._id)
      if (!availableAircraft.length) {
        const alternative = fleetAirports.filter((airport) => airport._id !== departure._id && airport.summary?.available > 0)
          .map((airport) => ({ ...airport, distanceKm: haversineKm(departure.lat, departure.lng, airport.lat, airport.lng) })).sort((a, b) => a.distanceKm - b.distanceKm)[0]
        throw new Error(alternative ? `No aircraft available here. Nearest alternative: ${alternative.name} (${alternative.code}), ${alternative.distanceKm} km away.` : 'No aircraft are currently available at any seeded airport.')
      }
      setAircraft(availableAircraft)
      const aircraftItem = availableAircraft.find((item) => item._id === aircraftId) || availableAircraft[0]
      if (!availableAircraft.some((item) => item._id === aircraftId)) setSelectedAircraftId('')
      if (!aircraftItem) throw new Error('Air ambulance options are still loading. Please try again.')
      const departurePoint = { lat: departure.lat, lng: departure.lng }
      const arrivalPoint = { lat: arrival.lat, lng: arrival.lng }
      const [firstGround, lastGround] = await Promise.all([
        routeGround(pickup, departurePoint, 'Ground ambulance', pickup.label, `${departure.name} (${departure.code})`, journeyLegColors[0]),
        routeGround(arrivalPoint, target, 'Ground ambulance', `${arrival.name} (${arrival.code})`, target.name, journeyLegColors[2]),
      ])
      const flightDistance = haversineKm(departure.lat, departure.lng, arrival.lat, arrival.lng)
      if (departure.code === arrival.code || flightDistance < 1) throw new Error('A non-zero flight between different airports is not available for this route.')
      const flight = {
        type: 'air', title: 'Air ambulance flight',
        from: `${departure.name} (${departure.code})`, to: `${arrival.name} (${arrival.code})`,
        geometry: curvedFlightLine([departure.lat, departure.lng], [arrival.lat, arrival.lng]),
        distance: flightDistance,
        time: flightDistance / aircraftItem.speed * 60 + pricing.takeoffLandingMinutes,
        cost: Math.round(flightDistance * aircraftItem.pricePerKm) + pricing.airBaseFee,
        source: 'estimate', color: journeyLegColors[1],
      }
      const stagesNext = [firstGround, flight, lastGround]
      const costs = costSummary(stagesNext)
      const totalTime = stagesNext.reduce((sum, stage) => sum + stage.time, 0) + 2 * pricing.handoverMinutes
      const groundDistance = firstGround.distance + lastGround.distance
      const totalDistance = groundDistance + flightDistance
      if (requestId !== calculationId.current) return
      setStages(stagesNext)
      setAirportPairSelected([departure, arrival])
      setJourneySummary({ totalDistance, groundDistance, airDistance: flightDistance, totalTime, costs, mode: 'air', sameCity: false, source: [firstGround, lastGround].every((stage) => stage.source === 'osrm') ? 'osrm' : 'approximate' })
      setRouteLoading(false)
    } catch (error) {
      if (requestId !== calculationId.current) return
      setStages([])
      setAirportPairSelected([])
      setJourneySummary(null)
      setRouteError(error.message || 'We could not calculate this journey. Please check both locations and try again.')
      setRouteLoading(false)
    }
  }, [airports, cities, fleetAirports, preferredDepartureId])

  const chooseDestination = (item) => {
    const target = { ...item, displayName: item.displayName || item.name }
    setDestination(target)
    setFlowSelectedHospital(target)
    if (origin) calculate(origin, target, selectedAircraftId)
    else setRouteError('Set a pickup location in the From field to calculate the journey.')
  }

  useEffect(() => {
    if (locationStarted.current || !geolocationAvailable) return undefined
    if (origin) { locationStarted.current = true; return undefined }
    locationStarted.current = true
    getCurrentPosition({ enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 })
      .then(({ coords }) => applyOrigin({ lat: coords.latitude, lng: coords.longitude, label: 'Current location' }))
      .catch(() => setLocationStatus('denied'))
    return undefined
  }, [applyOrigin, geolocationAvailable, origin])

  useEffect(() => {
    let cancelled = false
    Promise.all([getAllHospitals(), getAirports(), getAircraft(), getFleetOverview()])
      .then(([hospitalData, airportData, aircraftData, fleetOverview]) => {
        if (cancelled) return
        const normalized = hospitalData.map(normalizeHospital)
        setHospitals(normalized)
        setAirports(airportData)
        setFleetAirports(fleetOverview)
        setAircraft(aircraftData)
      })
      .catch(() => { if (!cancelled) setLoadError('We could not load the seeded hospitals, airports and aircraft. Check the AirAmbulance server and retry.') })
      .finally(() => { if (!cancelled) setReferenceLoading(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    try {
      const savedIntent = window.sessionStorage.getItem('dispatch_booking_intent')
      if (!savedIntent) return
      bookingResume.current = JSON.parse(savedIntent)
      if (bookingResume.current.patientForm) setPatientForm(bookingResume.current.patientForm)
      if (bookingResume.current.selectedAircraftId) setSelectedAircraftId(bookingResume.current.selectedAircraftId)
      if (bookingResume.current.bookingType) setBookingType(bookingResume.current.bookingType)
      if (bookingResume.current.scheduledForInput) setScheduledForInput(bookingResume.current.scheduledForInput)
      setBookingStep(bookingResume.current.bookingStep === 'review' ? 'review' : 'form')
    } catch { bookingResume.current = null }
  }, [])

  useEffect(() => {
    if (!restoredJourney.current && !referenceLoading && origin && destination && !journeySummary && !routeLoading) {
      restoredJourney.current = true
      calculate(origin, destination, selectedAircraftId)
    }
  }, [calculate, destination, journeySummary, origin, referenceLoading, routeLoading, selectedAircraftId])

  useEffect(() => {
    if (!bookingResume.current || referenceLoading || routeLoading || !journeySummary) return
    setBookingOpen(true)
    bookingResume.current = null
    try { window.sessionStorage.removeItem('dispatch_booking_intent') } catch { /* The booking page still resumes in memory. */ }
  }, [journeySummary, referenceLoading, routeLoading])

  const changeAircraft = (event) => {
    const value = event.target.value
    const item = aircraft.find((candidate) => candidate._id === value)
    if (!item) return
    setSelectedAircraftId(value)
    setPreviewAircraftId(value)
    setFleetMessage(`${item.tailNumber || item.name} selected`)
    window.setTimeout(() => setFleetMessage(''), 3000)
    if (item && journeySummary?.mode === 'air' && stages.length === 3) {
      const distance = stages[1].distance
      const flight = { ...stages[1], time: distance / item.speed * 60 + pricing.takeoffLandingMinutes, cost: Math.round(distance * item.pricePerKm) + pricing.airBaseFee }
      const nextStages = [stages[0], flight, stages[2]]
      const costs = costSummary(nextStages)
      setStages(nextStages)
      setJourneySummary((current) => current ? { ...current, totalTime: nextStages.reduce((sum, stage) => sum + stage.time, 0) + 2 * pricing.handoverMinutes, costs } : current)
    }
    if (origin && destination && journeySummary?.mode === 'air') calculate(origin, destination, value)
  }

  const previewFleetAircraft = (item) => setPreviewAircraftId(item._id)
  const selectFleetAircraft = (item) => changeAircraft({ target: { value: item._id } })
  const switchDepartureAirport = (airport) => {
    setPreferredDepartureId(airport._id)
    setSelectedAircraftId('')
    setPreviewAircraftId('')
    if (origin && destination) calculate(origin, destination, '', airport._id)
  }
  const openFleetDrawer = (airport = airportPairSelected[0], message = '') => {
    if (!airport) return
    if (window.innerWidth < 1024) setPanelSnap('peek')
    setFleetDrawerAirport(airport)
    setPreviewAircraftId('')
    setFleetMessage(message)
    requestAnimationFrame(() => fleetDrawerRef.current?.scrollTo({ top: 0, behavior: 'smooth' }))
  }
  const closeFleetDrawer = () => {
    setFleetDrawerAirport(null)
    setPreviewAircraftId('')
    setFleetMessage('')
  }

  useEffect(() => {
    const handleBack = () => {
      if (bookingOpen) { setBookingOpen(false); return true }
      if (fleetDrawerAirport) { closeFleetDrawer(); return true }
      if (legendOpen) { setLegendOpen(false); return true }
      if (panelSnap !== 'peek') { setPanelSnap('peek'); return true }
      return false
    }
    setNativeBackHandler(handleBack)
    return () => setNativeBackHandler(null)
  }, [bookingOpen, closeFleetDrawer, fleetDrawerAirport, legendOpen, panelSnap, setNativeBackHandler])

  const selectLeg = (index) => {
    setSelectedLeg((current) => current === index ? null : index)
  }

  const onTouchStart = (event) => { panelTouchY.current = event.touches[0].clientY }
  const onTouchEnd = (event) => {
    if (panelTouchY.current === null) return
    const delta = panelTouchY.current - event.changedTouches[0].clientY
    if (delta > 55) setPanelSnap((current) => current === 'peek' ? 'half' : 'full')
    if (delta < -55) setPanelSnap((current) => current === 'full' ? 'half' : 'peek')
    panelTouchY.current = null
  }

  const submitBooking = async () => {
    if (!destination || !origin || !journeySummary) return
    if (!consentReady || !consentPayload) { setBookingError('Please complete the consent step or choose the emergency option before continuing.'); return }
    setBookingLoading(true)
    setBookingError('')
    const bookingMode = journeySummary.mode
    const pickupTimeInput = bookingType === 'scheduled' ? scheduledForInput : patientForm.pickupTime
    const pickupTimeMs = new Date(pickupTimeInput).getTime()
    if (bookingType === 'scheduled' && (!Number.isFinite(pickupTimeMs) || pickupTimeMs < Date.now() + 2 * 60 * 60 * 1000 || pickupTimeMs > Date.now() + 30 * 24 * 60 * 60 * 1000)) {
      setScheduleError('Choose a time at least 2 hours and no more than 30 days from now.')
      return
    }
    const patient = {
      ...patientForm,
      condition: patientForm.notes || flowCondition || destination.speciality || 'Medical transfer',
      age: Number(patientForm.age),
      attendants: Number(patientForm.attendants),
      pickupTime: new Date(pickupTimeInput).toISOString(),
      lat: origin.lat,
      lng: origin.lng,
    }
    const payload = {
      mode: bookingMode,
      type: bookingType,
      missionType,
      missionDetails,
      ...(bookingType === 'scheduled' ? { scheduledFor: new Date(scheduledForInput).toISOString() } : {}),
      patient,
      consent: consentPayload,
      hospitalId: destination._id && !String(destination._id).startsWith('osm-') ? destination._id : undefined,
      hospitalSnapshot: { name: destination.name, type: destination.type || 'specialised', speciality: destination.speciality || '', phone: destination.phone || '', lat: destination.lat, lng: destination.lng },
      ...(bookingMode === 'air' ? {
      aircraftId: selectedAircraftId,
        fleetId: selectedAircraftId,
        departureAirportId: airportPairSelected[0]?._id,
        arrivalAirportId: airportPairSelected[1]?._id,
      } : { distanceKm: stages[0]?.distance || 0, durationMinutes: stages[0]?.time || 0 }),
    }
    try {
      const { data } = await api.post('/bookings', payload)
      if (bookingMode === 'air' && bookingType === 'instant') {
        setAircraft((items) => items.map((item) => item._id === selectedAircraftId ? { ...item, status: 'on_mission' } : item))
        setFleetRefreshKey((key) => key + 1)
        getFleetOverview().then(setFleetAirports).catch(() => {})
      }
      const bookingId = data.booking?._id || data.booking?.id
      if (bookingId) navigate(`/track/${bookingId}`)
      else setBookingResult({ id: bookingId, reference: data.booking?.reference, status: data.booking?.status || 'requested' })
    } catch (error) {
      setBookingError(error.userMessage || 'We could not send the request. Please call 108 for emergency assistance.')
    } finally { setBookingLoading(false) }
  }

  const requestQuote = async () => {
    if (!destination || !origin || !journeySummary || journeySummary.mode !== 'air' || bookingType !== 'instant') return
    if (!selectedAircraftId) { setBookingError('Choose an aircraft before requesting an operator quote.'); setBookingOpen(false); openFleetDrawer(airportPairSelected[0]); return }
    if (!consentReady || !consentPayload) { setBookingError('Please complete the consent step or choose the emergency option before continuing.'); return }
    setBookingLoading(true)
    setBookingError('')
    const patient = {
      ...patientForm,
      condition: patientForm.notes || flowCondition || destination.speciality || 'Medical transfer',
      age: Number(patientForm.age),
      attendants: Number(patientForm.attendants),
      pickupTime: new Date(patientForm.pickupTime).toISOString(),
      lat: origin.lat,
      lng: origin.lng,
    }
    const payload = {
      mode: 'air', type: 'instant', patient, consent: consentPayload, missionType, missionDetails,
      hospitalId: destination._id && !String(destination._id).startsWith('osm-') ? destination._id : undefined,
      hospitalSnapshot: { name: destination.name, type: destination.type || 'specialised', speciality: destination.speciality || '', phone: destination.phone || '', lat: destination.lat, lng: destination.lng },
      aircraftId: selectedAircraftId, fleetId: selectedAircraftId,
      departureAirportId: airportPairSelected[0]?._id, arrivalAirportId: airportPairSelected[1]?._id,
    }
    try {
      const { data } = await api.post('/quotes/requests', payload)
      setBookingOpen(false)
      if (data.quotes?.[0]?._id) navigate(`/quote/${data.quotes[0]._id}`)
      else setBookingError('The quote request was received, but its quote page is not available yet. Find it in My bookings.')
    } catch (error) {
      setBookingError(error.userMessage || 'We could not send the quote request. Please try again.')
    } finally { setBookingLoading(false) }
  }

  const groundDistanceShare = journeySummary?.totalDistance ? journeySummary.groundDistance / journeySummary.totalDistance * 100 : 0
  const finishPreview = useCallback(() => setPreviewing(false), [])

  return <main className={`journey-page snap-${panelSnap} ${fleetDrawerAirport ? 'fleet-drawer-open' : ''} ${bookingOpen ? 'booking-open' : ''}`}>
    <EmergencyMap
      origin={origin}
      destination={destination}
      airports={airportPairSelected}
      stages={stages}
      selectedLeg={selectedLeg}
      onSelectLeg={selectLeg}
      onSelectHospital={chooseDestination}
      hospitals={hospitals}
      previewing={previewing}
      previewSpeed={previewSpeed}
      onPreviewComplete={finishPreview}
      panelSnap={panelSnap}
      fleetAirports={fleetAirports}
      fleetDrawerOpen={Boolean(fleetDrawerAirport)}
      onSelectAirport={(airport) => openFleetDrawer(airport)}
    />

    <header className="journey-topbar journey-step3-topbar">
      <a className="journey-brand" href="/" aria-label="AirAmbulance journey planner home" onClick={(event) => event.preventDefault()}>
        <span className="journey-brand-mark"><Cross size={19} strokeWidth={3} /></span>
        <span><b>AirAmbulance</b><small>JOURNEY OVERVIEW</small></span>
      </a>
      <Link className="journey-my-bookings" to="/my-bookings">My bookings</Link>
      <Link className="journey-my-bookings privacy-center-link" to="/privacy-center">Privacy center</Link>
    </header>

    <div className={`journey-map-legend${legendOpen ? ' open' : ''}`}>
      <button type="button" className="journey-map-legend-toggle" aria-expanded={legendOpen} onClick={() => setLegendOpen((open) => !open)}>Legend</button>
      <div className="journey-map-legend-content"><b>ROUTE KEY</b><span><i className="legend-line ground-blue" /> Ground ambulance</span><span><i className="legend-line flight-purple" /> Air ambulance</span><span><i className="legend-pin pickup" /> Pickup location</span><span><i className="legend-pin hospital" /> Destination hospital</span></div>
    </div>
    <a className="journey-emergency-call" href="tel:108"><PhoneCall size={18} /><span><small>EMERGENCY</small>Call 108</span></a>

    {fleetDrawerAirport && <aside className="journey-fleet-drawer" ref={fleetDrawerRef} aria-label="Airport fleet">
      <JourneyFleetSection
        key={fleetDrawerAirport._id}
        airport={fleetDrawerAirport}
        departureAirport={airportPairSelected[0]}
        selectedId={selectedAircraftId}
        previewId={previewAircraftId}
        onPreview={previewFleetAircraft}
        onSelect={selectFleetAircraft}
        onClose={closeFleetDrawer}
        nearestAlternative={fleetAirports.filter((item) => item._id !== fleetDrawerAirport._id && item.summary?.available > 0).map((item) => ({ ...item, distanceKm: haversineKm(fleetDrawerAirport.lat, fleetDrawerAirport.lng, item.lat, item.lng) })).sort((a, b) => a.distanceKm - b.distanceKm)[0]}
        onSwitchAirport={switchDepartureAirport}
        refreshKey={fleetRefreshKey}
        message={fleetMessage}
      />
    </aside>}

    {(routeError || loadError || (!origin && locationStatus === 'denied')) && <div className="journey-route-alert" role="alert"><AlertTriangle size={16} />{routeError || loadError || 'Pickup location is unavailable. Go back to Step 1 to choose a pickup.'}</div>}
    {routeLoading && <div className="journey-route-loader"><span className="journey-spinner" /> Building your journey and checking roads…</div>}

    {routeLoading && !journeySummary && <aside className="journey-details-panel journey-skeleton-panel" aria-label="Loading journey details">
      <span className="journey-eyebrow">YOUR JOURNEY</span><div className="journey-skeleton journey-skeleton-title" />
      <div className="journey-skeleton-overview"><div className="journey-skeleton" /><div className="journey-skeleton" /></div>
      {[0, 1, 2].map((item) => <div className="journey-skeleton-leg" key={item}><span className="journey-skeleton icon" /><span className="journey-skeleton text" /><span className="journey-skeleton price" /></div>)}
    </aside>}

    {journeySummary && destination && <section className={`journey-details-panel snap-${panelSnap}`} aria-label="Journey details">
      <div className="journey-panel-grabber" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}><i /></div>
      <div className="journey-panel-topline">
        <div className="journey-selected-hospital"><span className="journey-eyebrow">SELECTED HOSPITAL</span><h1>{destination.name}</h1><div className="journey-hospital-summary"><span><Star size={13} fill="currentColor" />{Number(destination.rating || 0).toFixed(1)}</span><i />{flowCondition || destination.speciality || 'Hospital transfer'}<i />{origin?.city || nearbyCity(origin, cities) || 'Pickup'} to {destination.city || 'Hospital'}</div><span className={`journey-recommendation-badge ${journeySummary.mode === 'ground' ? 'ground' : ''}`}>{journeySummary.mode === 'air' ? <><Plane size={12} /> Air ambulance · Recommended</> : <><Truck size={12} /> Ground ambulance · Recommended</>}</span></div>
      <div className="journey-summary-actions"><button className="journey-change-hospital" type="button" onClick={() => setFlowStep('hospitals')}>Change hospital</button></div>
      </div>
      <div className="journey-snap-controls" aria-label="Journey panel size">
        {[['peek', 'Peek'], ['half', 'Half'], ['full', 'Full']].map(([value, label]) => <button key={value} type="button" className={panelSnap === value ? 'active' : ''} onClick={() => setPanelSnap(value)}>{label}</button>)}
      </div>
      {journeySummary.mode === 'ground' && <div className="ground-only-note"><Truck size={16} /><span><b>Ground ambulance is the right fit for this trip.</b><small>{journeySummary.sameCity ? 'This trip stays within the same city, so an airport transfer is not needed.' : 'This short transfer is best handled by road, without an airport handover.'}</small></span></div>}
      <div className="journey-actions-row">
        <div className="journey-preview-controls">
          <button type="button" className="journey-preview-button" onClick={() => setPreviewing((current) => !current)} disabled={!stages.length}><Play size={15} fill="currentColor" />{previewing ? 'Previewing journey…' : 'Preview journey'}</button>
          <div className="journey-preview-speed" role="group" aria-label="Preview speed">
            {[1, 2].map((speed) => <button key={speed} type="button" aria-pressed={previewSpeed === speed} className={previewSpeed === speed ? 'active' : ''} onClick={() => setPreviewSpeed(speed)}>{speed}x</button>)}
          </div>
        </div>
        <span className={`journey-source-badge ${journeySummary.source}`}>{journeySummary.source === 'osrm' ? 'ROAD ROUTES · OSRM' : 'APPROXIMATE ROAD ROUTES'}</span>
      </div>

      <div className="journey-overview-grid">
        <div><small>TOTAL DISTANCE</small><b>{formatDistance(journeySummary.totalDistance)}</b></div>
        <div><small>TOTAL TIME</small><b>{formatDuration(journeySummary.totalTime)}</b></div>
      </div>
      {journeySummary.mode === 'air' && origin && <PickupEtaCard payload={{ lat: origin.lat, lng: origin.lng, departureAirportId: airportPairSelected[0]?._id, aircraftId: selectedAircraftId || undefined, patientToAirportMinutes: stages[0]?.time }} />}
      {journeySummary.mode === 'air' && <div className="journey-aircraft-row"><span className="aircraft-picker-icon"><Plane size={16} /></span><div>{selectedAircraft ? <><b>{selectedAircraft.tailNumber || selectedAircraft.name}</b><small>{selectedAircraft.model} · {selectedAircraft.type} · {formatMoney(selectedAircraft.pricePerKm)}/km</small></> : <><b>No aircraft selected</b><small>Estimated with cheapest available{estimateAircraft ? ` · ${estimateAircraft.tailNumber || estimateAircraft.name}` : ''}</small></>}</div><button type="button" onClick={() => openFleetDrawer(airportPairSelected[0])}>{selectedAircraft ? 'Change' : 'Choose aircraft'}</button></div>}
      <div className="journey-mode-split"><div className="journey-split-labels"><span><i className="split-ground" />Ground {formatDistance(journeySummary.groundDistance)}</span>{journeySummary.airDistance > 0 && <span><i className="split-air" />Air {formatDistance(journeySummary.airDistance)}</span>}</div><div className="journey-split-track"><i style={{ width: `${groundDistanceShare}%` }} /><b style={{ width: `${100 - groundDistanceShare}%` }} /></div></div>

      <div className="journey-itinerary-heading"><b>Trip timeline</b><span>{stages.length} {stages.length === 1 ? 'leg' : 'legs'}</span></div>
      <div className="journey-timeline">
        {stages.map((stage, index) => <div key={`${stage.type}-${index}`}>
          <button type="button" className={`journey-leg-card ${selectedLeg === index ? 'selected' : ''}`} onClick={() => selectLeg(index)} style={{ '--leg-color': stage.color }}>
            <span className="journey-leg-icon">{stage.type === 'air' ? <Plane size={17} /> : <Truck size={17} />}</span>
            <span className="journey-leg-content"><b>{stage.title || journeyLabels[index]}</b><small>{stage.from} <ArrowRight size={12} /> {stage.to}</small><span className="journey-leg-metrics">{formatDistance(stage.distance)} <i /> <Clock3 size={12} /> {formatDuration(stage.time)}</span></span>
            <strong className="journey-leg-cost">{formatMoney(stage.cost)}</strong>
          </button>
          {journeySummary.mode === 'air' && index < 2 && <div className="journey-handover"><span><ArrowDown size={13} /></span><b>Handover</b><small>Patient transfer · {pricing.handoverMinutes} min</small></div>}
        </div>)}
      </div>

      <div className="journey-cost-card">
        <div className="journey-cost-heading"><b>Estimated cost</b><small>Per-mode estimate + base charges</small></div>
        <div className="journey-cost-row"><span>Ground leg 1</span><b>{formatMoney(journeySummary.costs.groundOne)}</b></div>
        {journeySummary.mode === 'air' && <div className="journey-cost-row"><span>Air ambulance + base fee</span><b>{formatMoney(journeySummary.costs.flight)}</b></div>}
        {journeySummary.mode === 'air' && <div className="journey-cost-row"><span>Ground leg 2</span><b>{formatMoney(journeySummary.costs.groundTwo)}</b></div>}
        <div className="journey-cost-row"><span>Taxes &amp; fees ({pricing.taxPercent}%)</span><b>{formatMoney(journeySummary.costs.taxes)}</b></div>
        <div className="journey-grand-total"><span>Estimated total</span><b>{formatMoney(journeySummary.costs.total)}</b></div>
        <p>All costs and ETAs are estimates. Final availability and pricing are confirmed by the ambulance operator.</p>
      </div>
      <div className="journey-panel-footer"><div><small>{selectedAircraft ? 'SELECTED AIRCRAFT' : 'ESTIMATED TOTAL'}</small><b>{formatMoney(journeySummary.costs.total)}</b><span>{selectedAircraft?.tailNumber || (journeySummary.mode === 'ground' ? 'Ground ambulance' : estimateAircraft ? `Estimate: ${estimateAircraft.tailNumber || estimateAircraft.name}` : 'Select aircraft')}</span>{selectedAircraft && <button type="button" className="journey-footer-change" onClick={() => openFleetDrawer(airportPairSelected[0])}>Change aircraft</button>}</div><button type="button" className="journey-request-button" disabled={routeLoading} onClick={() => { if (journeySummary.mode === 'air' && !selectedAircraft) { openFleetDrawer(airportPairSelected[0], 'Please select an aircraft'); return } setBookingError(''); setBookingResult(null); setBookingStep('form'); setBookingOpen(true) }}><HeartPulse size={18} />Request {journeySummary.mode === 'air' ? 'Air' : 'Ground'} Ambulance<ArrowRight size={16} /></button></div>
    </section>}

    {!journeySummary && !routeLoading && !destination && <div className="journey-map-prompt"><span><MapPin size={18} /></span><b>Select a hospital to plan this journey</b><small>Return to the hospital list to choose a destination.</small><button type="button" onClick={() => setFlowStep('hospitals')}>Choose hospital</button></div>}

    {bookingOpen && <div className="journey-modal-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target && !bookingLoading) setBookingOpen(false) }}>
      <section className="journey-booking-modal" aria-label={bookingResult ? 'Booking confirmation' : 'Request air ambulance'}>
        <button className="journey-modal-close" type="button" aria-label="Close dialog" onClick={() => setBookingOpen(false)}><X size={18} /></button>
        {bookingResult ? <div className="journey-confirmation">
          <span className="journey-confirmation-icon"><Check size={26} /></span><span className="journey-eyebrow">REQUEST RECEIVED</span><h2>AirAmbulance has your request.</h2>
          <p>Keep your phone nearby. The dispatch team will coordinate your transfer.</p>
          <div className="journey-booking-reference"><small>BOOKING ID · {selectedAircraft?.tailNumber || 'AIRCRAFT'}</small><b>{bookingResult.reference || bookingResult.id}</b></div>
          <div className="journey-status-tracker">{bookingStatuses.map((status, index) => <div key={status} className={index === 0 ? 'current' : ''}><i>{index === 0 ? <Check size={12} /> : index + 1}</i><span>{status}</span></div>)}</div>
          <a href="tel:108" className="journey-confirmation-call"><PhoneCall size={17} />Emergency: call 108</a>
          <button className="journey-done-button" type="button" onClick={() => { setBookingOpen(false); setBookingResult(null) }}>Back to journey</button>
        </div> : bookingStep === 'review' ? <div className="journey-booking-review"><span className="journey-eyebrow">REVIEW REQUEST</span><h2>{bookingType === 'scheduled' ? 'Review scheduled booking' : 'Confirm the transfer'}</h2><p>{patientForm.name}, age {patientForm.age} · {patientForm.phone}</p><p>{destination?.name} · {journeySummary?.mode === 'air' ? `${selectedAircraft?.tailNumber} · ${selectedAircraft?.model}` : 'Ground ambulance'}</p><p>{patientForm.attendants} attendant(s) · {patientForm.emergencyLevel} · {formatMoney(journeySummary?.costs.total)}</p>{bookingType === 'scheduled' && <><p><b>Scheduled for {new Date(scheduledForInput).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</b></p><p>Ambulances will be assigned about 60 minutes before pickup. Prices are estimates.</p></>}<p>{patientForm.notes || flowCondition || destination?.speciality}</p><MissionTypeSelect value={missionType} details={missionDetails} onChange={(key, fields) => { setMissionType(key); setMissionDetails(fields) }} onValidityChange={setMissionValid} />{!missionValid && <p className="journey-form-error" role="status">Choose a mission type and complete its required fields before continuing.</p>}<ConsentBlock onChange={onConsentChange} />{bookingError && <div className="journey-form-error" role="alert">{bookingError}{bookingError.toLowerCase().includes('authentication') && <> <Link to="/login" state={{ role: 'rider', returnTo: location.pathname }} onClick={() => { try { window.sessionStorage.setItem('dispatch_booking_intent', JSON.stringify({ patientForm, selectedAircraftId, bookingStep, bookingType, scheduledForInput })) } catch { /* The planner retains its current in-memory state where available. */ } }}>Sign in to request this booking</Link></>}</div>}<button className="journey-submit-booking" type="button" disabled={bookingLoading || !consentReady || !missionValid} onClick={submitBooking}>{bookingLoading ? 'Sending request…' : bookingType === 'scheduled' ? 'Confirm scheduled booking' : 'Confirm & request ambulance'}<ArrowRight size={16} /></button><button className="journey-review-back" type="button" onClick={() => setBookingStep('form')}>Back to patient details</button>{journeySummary?.mode === 'air' && bookingType === 'instant' && <div className="journey-quote-option"><button type="button" disabled={bookingLoading || !consentReady || !missionValid} onClick={requestQuote}>Request a quote instead</button><small>An operator will confirm aircraft, crew and price before you pay or the mission is dispatched.</small></div>}<small className="journey-privacy-note">Fleet, prices and times are demo estimates.</small></div> : <>
          <span className="journey-eyebrow">AIRAMBULANCE EMERGENCY RESPONSE</span><h2>Request an ambulance</h2><p className="journey-modal-summary">{destination?.name} · {journeySummary?.mode === 'air' ? `Air ambulance · ${selectedAircraft?.tailNumber || selectedAircraft?.name || ''} · ${formatMoney(selectedAircraft?.pricePerKm)}/km` : 'Ground ambulance'}</p>
          <form className="journey-booking-form" onFocusCapture={(event) => { const field = event.target; if (field.matches('input, textarea, select')) window.setTimeout(() => { if (field.isConnected) field.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, 250) }} onSubmit={(event) => { event.preventDefault(); setBookingError(''); if (bookingType === 'scheduled') { const at = new Date(scheduledForInput).getTime(); if (!Number.isFinite(at) || at < Date.now() + 2 * 60 * 60 * 1000 || at > Date.now() + 30 * 24 * 60 * 60 * 1000) { setScheduleError('Choose a time at least 2 hours and no more than 30 days from now.'); return } }; setScheduleError(''); setBookingStep('review') }}>
            <fieldset className="schedule-choice"><legend>When do you need the ambulance?</legend><label><input type="radio" name="bookingType" checked={bookingType === 'instant'} onChange={() => { setBookingType('instant'); setScheduleError('') }} />Book now</label><label><input type="radio" name="bookingType" checked={bookingType === 'scheduled'} onChange={() => { setBookingType('scheduled'); setScheduleError('') }} />Schedule for later</label></fieldset>
            {bookingType === 'scheduled' && <label>Pickup date and time<input type="datetime-local" required min={localDateTimeAfter(120)} max={localDateTimeAfter(30 * 24 * 60)} value={scheduledForInput} onChange={(event) => { setScheduledForInput(event.target.value); setScheduleError('') }} />{scheduleError && <span className="journey-form-error" role="alert">{scheduleError}</span>}</label>}
            <div className="journey-form-two"><label>Patient name<input required maxLength={120} autoComplete="name" value={patientForm.name} onChange={(event) => setPatientForm({ ...patientForm, name: event.target.value })} /></label><label>Age<input required type="number" min="0" max="120" value={patientForm.age} onChange={(event) => setPatientForm({ ...patientForm, age: event.target.value })} /></label></div>
            <label>Phone number<input required type="tel" inputMode="tel" autoComplete="tel" pattern="[+0-9][0-9 ()-]{6,18}" value={patientForm.phone} onChange={(event) => setPatientForm({ ...patientForm, phone: event.target.value })} placeholder="+91 98765 43210" /></label>
            <label>Notes<textarea maxLength={500} value={patientForm.notes} onChange={(event) => setPatientForm({ ...patientForm, notes: event.target.value })} placeholder="Add any details for the care team" /></label>
            <div className="journey-form-two"><label>Number of attendants<select value={patientForm.attendants} onChange={(event) => setPatientForm({ ...patientForm, attendants: event.target.value })}>{[1, 2, 3, 4, 5, 6, 7, 8].map((count) => <option key={count}>{count}</option>)}</select></label><label>Emergency level<select value={patientForm.emergencyLevel} onChange={(event) => setPatientForm({ ...patientForm, emergencyLevel: event.target.value })}><option value="critical">Critical</option><option value="urgent">Urgent</option><option value="stable">Stable</option></select></label></div>
            {bookingType === 'instant' && <label>Preferred pickup time<input required type="datetime-local" value={patientForm.pickupTime} onChange={(event) => setPatientForm({ ...patientForm, pickupTime: event.target.value })} /></label>}
            {bookingError && <div className="journey-form-error" role="alert">{bookingError}</div>}
            <button type="submit" className="journey-submit-booking"><ArrowRight size={16} />Review request</button>
            <small className="journey-privacy-note"><ShieldCheck size={13} /> No payment is collected. All estimates are indicative.</small>
          </form>
        </>}
      </section>
    </div>}
  </main>
}
