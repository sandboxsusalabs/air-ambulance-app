const commonItems = [
  { key: 'aircraft_confirmed', label: 'Aircraft availability confirmed', group: 'Aircraft and crew', required: true, helpText: 'Confirm the selected aircraft is serviceable and available.' },
  { key: 'crew_ready', label: 'Crew and pilot readiness confirmed', group: 'Aircraft and crew', required: true, helpText: 'Confirm the assigned crew is fit and duty-ready.' },
  { key: 'airport_confirmed', label: 'Departure and receiving airports confirmed', group: 'Landing site or airport', required: true, helpText: 'Confirm operating hours, access and receiving arrangements.' },
  { key: 'weather_reviewed', label: 'Weather conditions reviewed', group: 'Weather', required: true, helpText: 'Record whether conditions are suitable for the planned flight.' },
  { key: 'airspace_permissions', label: 'Airspace and required permissions reviewed', group: 'Airspace and permissions', required: true, helpText: 'Confirm applicable clearances and permissions.' },
  { key: 'patient_fitness', label: 'Patient fitness and handover reviewed', group: 'Patient fitness', required: true, helpText: 'Coordinate patient readiness and clinical handover with the care team.' },
  { key: 'medical_equipment', label: 'Required medical equipment checked', group: 'Medical equipment', required: true, helpText: 'Confirm equipment and supplies for the mission.' },
  { key: 'ground_transfers', label: 'Ground transfers coordinated', group: 'Ground transfers', required: true, helpText: 'Confirm pickup and receiving ground transfer arrangements.' },
];
const variants = [
  { name: 'Default operational feasibility', missionType: 'all', items: commonItems },
  { name: 'Hospital transfer feasibility', missionType: 'hospital_to_hospital', items: [...commonItems, { key: 'hospital_handover', label: 'Referring and receiving hospital handover coordinated', group: 'Ground transfers', required: true, helpText: 'Confirm both facilities know the planned transfer.' }] },
  { name: 'Home pickup feasibility', missionType: 'home_to_hospital', items: [...commonItems, { key: 'home_access', label: 'Home pickup access reviewed', group: 'Ground transfers', required: true, helpText: 'Confirm access information and ground ambulance approach.' }] },
  { name: 'Scene pickup feasibility', missionType: 'scene_to_hospital', items: [...commonItems, { key: 'landing_suitability', label: 'Landing-site suitability confirmed', group: 'Landing site or airport', required: true, helpText: 'Confirm a suitable landing site with the operator.' }, { key: 'scene_access', label: 'Scene access and ground transfer reviewed', group: 'Landing site or airport', required: true, helpText: 'Confirm access, hazards and transfer to the landing site.' }] },
];
module.exports = { disclaimer: "This checklist records the operator's checks. It does not replace the operator's own operational release.", groups: ['Aircraft and crew', 'Landing site or airport', 'Weather', 'Airspace and permissions', 'Patient fitness', 'Medical equipment', 'Ground transfers'], variants, states: ['pass', 'fail', 'not_applicable', 'pending'], overall: ['not_started', 'in_progress', 'cleared', 'not_cleared'] };
