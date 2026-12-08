const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const Airport = require('../models/Airport');
const Aircraft = require('../models/Aircraft');
const Fleet = require('../models/Fleet');
const User = require('../models/User');
const Driver = require('../models/Driver');
const AirOperator = require('../models/AirOperator');

const cityData = [
  { city: 'Delhi', state: 'Delhi', lat: 28.6139, lng: 77.209, names: ['All India Institute of Medical Sciences', 'Indraprastha Apollo Hospital', 'Max Super Speciality Hospital, Saket'], areas: ['Ansari Nagar', 'Jasola', 'Saket'] },
  { city: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, names: ['Kokilaben Dhirubhai Ambani Hospital', 'Lilavati Hospital and Research Centre', 'Tata Memorial Hospital'], areas: ['Andheri West', 'Bandra West', 'Parel'] },
  { city: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, names: ['Apollo Hospitals, Greams Road', 'MIOT International', 'MGM Healthcare'], areas: ['Greams Road', 'Manapakkam', 'Nelson Manickam Road'] },
  { city: 'Bangalore', state: 'Karnataka', lat: 12.9716, lng: 77.5946, names: ['Manipal Hospital, Old Airport Road', 'Narayana Health City', 'Apollo Hospitals, Bannerghatta Road'], areas: ['Old Airport Road', 'Bommasandra', 'Bannerghatta Road'] },
  { city: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, names: ['Apollo Hospitals, Jubilee Hills', 'Yashoda Hospitals, Somajiguda', 'KIMS Hospitals, Secunderabad'], areas: ['Jubilee Hills', 'Somajiguda', 'Minister Road'] },
  { city: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, names: ['Apollo Multispeciality Hospitals', 'Fortis Hospital, Anandapur', 'AMRI Hospitals, Dhakuria'], areas: ['Kestopur', 'Anandapur', 'Dhakuria'] },
  { city: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, names: ['Ruby Hall Clinic', 'Jehangir Hospital', 'Deenanath Mangeshkar Hospital'], areas: ['Sassoon Road', 'Sassoon Road', 'Erandwane'] },
  { city: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, names: ['Apollo Hospitals International', 'Zydus Hospitals', 'Sterling Hospitals'], areas: ['Gandhinagar Highway', 'Thaltej', 'Gurukul'] },
  { city: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, names: ['Sawai Man Singh Hospital', 'Fortis Escorts Hospital', 'Eternal Hospital'], areas: ['Adarsh Nagar', 'Malviya Nagar', 'Jagatpura'] },
  { city: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462, names: ['Sanjay Gandhi Postgraduate Institute of Medical Sciences', 'Medanta Hospital, Lucknow', 'King George’s Medical University'], areas: ['Raebareli Road', 'Sushant Golf City', 'Shah Mina Road'] },
];

const offsetPairs = [[-0.018, 0.012], [0.014, -0.021], [0.027, 0.019]];
const specialities = ['Cardiac', 'Neuro', 'Trauma', 'Cancer', 'Transplant'];
const cityPhoneCodes = ['11', '22', '44', '80', '40', '33', '20', '79', '141', '522'];
const treatmentSet = [
  { name: 'Cardiac care', minCost: 150000, maxCost: 650000 },
  { name: 'Trauma care', minCost: 120000, maxCost: 500000 },
  { name: 'Neurology', minCost: 180000, maxCost: 800000 },
  { name: 'Neonatal care', minCost: 200000, maxCost: 900000 },
];

const hospitals = cityData.flatMap((city, cityIndex) => city.names.map((name, index) => ({
  name,
  city: city.city,
  type: 'specialised',
  speciality: specialities[(cityIndex + index) % specialities.length],
  phone: `+91 ${cityPhoneCodes[cityIndex]} 4000 ${String(1200 + cityIndex * 10 + index).padStart(4, '0')}`,
  state: city.state,
  address: `${city.areas[index]}, ${city.city}, ${city.state}`,
  lat: city.lat + offsetPairs[index][0],
  lng: city.lng + offsetPairs[index][1],
  rating: [4.7, 4.5, 4.3][index],
  image: 'https://images.unsplash.com/photo-1586773860418-d37222d8fce3?auto=format&fit=crop&w=1000&q=80',
  beds: [850, 500, 350][index],
  accreditation: index === 0 ? ['NABH', 'NABL'] : ['NABH'],
  specialties: ['Cardiac care', 'Trauma care', 'Neurology', 'Neonatal care', 'Critical care'],
  treatments: treatmentSet,
})));

const airports = [
  { name: 'Indira Gandhi International Airport', code: 'DEL', city: 'Delhi', lat: 28.5562, lng: 77.1 },
  { name: 'Chhatrapati Shivaji Maharaj International Airport', code: 'BOM', city: 'Mumbai', lat: 19.0896, lng: 72.8656 },
  { name: 'Chennai International Airport', code: 'MAA', city: 'Chennai', lat: 12.9941, lng: 80.1709 },
  { name: 'Kempegowda International Airport', code: 'BLR', city: 'Bangalore', lat: 13.1986, lng: 77.7066 },
  { name: 'Rajiv Gandhi International Airport', code: 'HYD', city: 'Hyderabad', lat: 17.2403, lng: 78.4294 },
  { name: 'Netaji Subhas Chandra Bose International Airport', code: 'CCU', city: 'Kolkata', lat: 22.6547, lng: 88.4467 },
  { name: 'Pune Airport', code: 'PNQ', city: 'Pune', lat: 18.5822, lng: 73.9197 },
  { name: 'Sardar Vallabhbhai Patel International Airport', code: 'AMD', city: 'Ahmedabad', lat: 23.0772, lng: 72.6347 },
  { name: 'Jaipur International Airport', code: 'JAI', city: 'Jaipur', lat: 26.8242, lng: 75.8122 },
  { name: 'Chaudhary Charan Singh International Airport', code: 'LKO', city: 'Lucknow', lat: 26.7606, lng: 80.8893 },
  { name: 'Cochin International Airport', code: 'COK', city: 'Kochi', lat: 10.152, lng: 76.4019 },
  { name: 'Manohar International Airport', code: 'GOX', city: 'North Goa', lat: 15.7443, lng: 73.8606 },
  { name: 'Dabolim Airport', code: 'GOI', city: 'South Goa', lat: 15.3808, lng: 73.8314 },
  { name: 'Shaheed Bhagat Singh International Airport', code: 'IXC', city: 'Chandigarh', lat: 30.6735, lng: 76.7885 },
  { name: 'Lal Bahadur Shastri International Airport', code: 'VNS', city: 'Varanasi', lat: 25.4524, lng: 82.8593 },
  { name: 'Jay Prakash Narayan Airport', code: 'PAT', city: 'Patna', lat: 25.5913, lng: 85.088 },
  { name: 'Biju Patnaik International Airport', code: 'BBI', city: 'Bhubaneswar', lat: 20.2444, lng: 85.8178 },
  { name: 'Thiruvananthapuram International Airport', code: 'TRV', city: 'Thiruvananthapuram', lat: 8.4821, lng: 76.9201 },
];

const aircraft = [
  { name: 'Basic Air Ambulance', type: 'Turboprop air ambulance', capacity: 2, speed: 450, equipment: ['Portable oxygen', 'Basic cardiac monitor', 'Suction unit', 'First-aid kit'], staff: ['Flight nurse', 'Paramedic'], facilities: ['Stretcher', 'Medical oxygen', 'Ground ambulance coordination'], image: 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?auto=format&fit=crop&w=1000&q=80', pricePerKm: 280 },
  { name: 'Advanced ICU', type: 'Dedicated ICU air ambulance', capacity: 2, speed: 650, equipment: ['ICU ventilator', 'Multi-parameter monitor', 'Infusion pumps', 'Defibrillator', 'Portable oxygen'], staff: ['Critical-care doctor', 'Flight nurse', 'Paramedic'], facilities: ['ICU stretcher', 'In-flight critical care', 'Medical oxygen', 'Ground ambulance coordination'], image: 'https://images.unsplash.com/photo-1540962351504-03099e0a754b?auto=format&fit=crop&w=1000&q=80', pricePerKm: 420 },
  { name: 'Critical Care Jet', type: 'Long-range medical jet', capacity: 2, speed: 820, equipment: ['Advanced ICU ventilator', 'Invasive monitoring', 'Infusion pumps', 'Defibrillator', 'Blood gas analyser'], staff: ['Critical-care consultant', 'Two flight nurses', 'Paramedic'], facilities: ['Long-range ICU cabin', 'Critical-care isolation setup', 'Medical oxygen', 'Ground ambulance coordination'], image: 'https://images.unsplash.com/photo-1474302770737-173ee21bab63?auto=format&fit=crop&w=1000&q=80', pricePerKm: 650 },
];

async function seed() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is missing from server/.env');
  await mongoose.connect(process.env.MONGO_URI);
  for (const hospital of hospitals) await Hospital.updateOne({ name: hospital.name }, { $set: hospital }, { upsert: true, runValidators: true });
  for (const airport of airports) await Airport.updateOne({ code: airport.code }, { $set: airport }, { upsert: true, runValidators: true });
  for (const item of aircraft) await Aircraft.updateOne({ name: item.name }, { $set: item }, { upsert: true, runValidators: true });
  const seededAirports = await Airport.find({ code: { $in: airports.map((airport) => airport.code) } }).lean();
  const largeHubs = new Set(['DEL', 'BOM', 'BLR', 'MAA']);
  const fleetRows = [];
  seededAirports.forEach((airport, airportIndex) => {
    const count = largeHubs.has(airport.code) ? 12 + (airportIndex % 4) : 4 + (airportIndex % 3);
    const availableCount = Math.round(count * 0.6);
    const missionCount = Math.round(count * 0.25);
    const returningCount = Math.round(count * 0.1);
    for (let index = 0; index < count; index += 1) {
      const typeIndex = (airportIndex + index) % aircraft.length;
      const type = aircraft[typeIndex];
      const status = index < availableCount ? 'available' : index < availableCount + missionCount ? 'on_mission' : index < availableCount + missionCount + returningCount ? 'returning' : 'maintenance';
      const other = seededAirports[(airportIndex + index + 1) % seededAirports.length];
      fleetRows.push({
        tailNumber: `VT-AMB${String(airportIndex * 20 + index + 1).padStart(3, '0')}`,
        aircraftType: ['Basic Air Ambulance', 'Advanced ICU', 'Critical Care Jet'][typeIndex],
        model: ['Beechcraft King Air C90', 'Learjet 45', 'Pilatus PC-12'][typeIndex],
        baseAirport: airport._id,
        status,
        ...(status === 'on_mission' || status === 'returning' ? { currentRoute: { from: airport._id, to: other._id }, eta: 25 + ((airportIndex * 11 + index * 7) % 130) } : {}),
        capacity: type.capacity,
        cruiseSpeed: type.speed,
        pricePerKm: type.pricePerKm,
        equipment: type.equipment,
        staff: { doctors: typeIndex === 1 ? 1 : typeIndex === 2 ? 1 : 0, paramedics: 1, nurses: typeIndex === 0 ? 1 : 2 },
        facilities: type.facilities,
        pilotName: ['A. Sharma', 'R. Nair', 'M. Singh', 'P. Iyer'][(airportIndex + index) % 4],
        lastServiced: new Date(Date.now() - ((airportIndex + index) % 90) * 86400000),
        image: type.image,
      });
    }
  });
  for (const item of fleetRows) {
    const unsetRoute = item.status !== 'on_mission' && item.status !== 'returning';
    await Fleet.updateOne({ tailNumber: item.tailNumber }, {
      $set: item,
      ...(unsetRoute ? { $unset: { currentRoute: 1, eta: 1 } } : {}),
    }, { upsert: true, runValidators: true });
  }
  const airportByCity = new Map(seededAirports.map((airport) => [airport.city, airport]));
  const demoAccounts = [
    { name: 'Demo Rider', phone: '9000000001', role: 'rider' },
    { name: 'Demo Driver', phone: '9000000002', role: 'driver' },
    { name: 'Demo Operator', phone: '9000000003', role: 'operator' },
    { name: 'Demo Admin', phone: '9000000004', role: 'admin' },
  ];
  const savedDemoUsers = {};
  for (const account of demoAccounts) savedDemoUsers[account.role] = await User.findOneAndUpdate({ phone: account.phone }, { $set: { name: account.name, role: account.role } }, { upsert: true, new: true, runValidators: true });

  const companyNames = ['AeroMed India', 'SkyCare Aviation', 'LifeFlight Services', 'MedWings India', 'CriticalAir Network', 'Airlift Medical', 'RescueJet India', 'CareFlight India'];
  const operatorCities = ['Delhi', 'Mumbai', 'Chennai', 'Bangalore', 'Hyderabad', 'Kolkata', 'Pune', 'Ahmedabad'];
  const savedOperators = [];
  for (let index = 0; index < companyNames.length; index += 1) {
    const city = operatorCities[index];
    const baseAirport = airportByCity.get(city);
    const user = index === 0 ? savedDemoUsers.operator : await User.findOneAndUpdate({ phone: `9000001${String(index).padStart(3, '0')}` }, { $set: { name: `${companyNames[index]} Dispatcher`, role: 'operator' } }, { upsert: true, new: true, runValidators: true });
    const operator = await AirOperator.findOneAndUpdate({ companyName: companyNames[index] }, { $set: { city, contactPhone: user.phone, baseAirports: baseAirport ? [baseAirport._id] : [], users: [user._id] } }, { upsert: true, new: true, runValidators: true });
    savedOperators.push(operator);
    const linkedFleet = await Fleet.find({ baseAirport: baseAirport?._id }).sort({ tailNumber: 1 }).limit(3);
    const pilots = [0, 1, 2].map((pilotIndex) => ({ name: [`${['A. Sharma', 'R. Nair', 'M. Singh', 'P. Iyer'][(index + pilotIndex) % 4]}`, `Captain ${['Kapoor', 'Menon', 'Rao'][(index + pilotIndex) % 3]}`][pilotIndex % 2], licenseNo: `ATPL-${String(index + 1).padStart(2, '0')}-${pilotIndex + 1}`, status: 'available' }));
    for (const aircraftItem of linkedFleet) await Fleet.updateOne({ _id: aircraftItem._id }, { $set: { operator: operator._id, pilots } });
  }
  for (let airportIndex = 0; airportIndex < seededAirports.length; airportIndex += 1) {
    const airport = seededAirports.find((item) => item.code === airports[airportIndex].code);
    if (!airport) continue;
    const fleetAtAirport = await Fleet.find({ baseAirport: airport._id }).sort({ tailNumber: 1 }).limit(6);
    const ownerIndexes = [airportIndex % savedOperators.length, (airportIndex + 1) % savedOperators.length];
    for (let ownerPosition = 0; ownerPosition < ownerIndexes.length; ownerPosition += 1) {
      const operatorIndex = ownerIndexes[ownerPosition];
      const operator = savedOperators[operatorIndex];
      const rows = fleetAtAirport.slice(ownerPosition * 3, ownerPosition * 3 + 3);
      const pilots = [0, 1, 2].map((pilotIndex) => ({ name: ['A. Sharma', 'R. Nair', 'M. Singh', 'P. Iyer'][(operatorIndex + pilotIndex) % 4], licenseNo: `ATPL-${String(operatorIndex + 1).padStart(2, '0')}-${airport.code}-${pilotIndex + 1}`, status: 'available' }));
      for (const aircraftItem of rows) await Fleet.updateOne({ _id: aircraftItem._id }, { $set: { operator: operator._id, pilots } });
      await AirOperator.updateOne({ _id: operator._id }, { $addToSet: { baseAirports: airport._id } });
    }
  }

  const demoOperator = savedOperators[0];
  const busiestAirportCodes = ['DEL', 'BOM', 'MAA', 'BLR', 'HYD', 'CCU'];
  const busiestAirports = seededAirports.filter((airport) => busiestAirportCodes.includes(airport.code));
  for (const airport of busiestAirports) {
    let availableFleet = await Fleet.find({ baseAirport: airport._id, status: 'available' }).sort({ tailNumber: 1 });
    let suffix = 1;
    while (availableFleet.length < 5) {
      const tailNumber = `VT-DEMO-${airport.code}-${String(suffix++).padStart(2, '0')}`;
      if (await Fleet.exists({ tailNumber })) continue;
      const type = aircraft[(availableFleet.length + 1) % aircraft.length];
      const [created] = await Fleet.create([{
        tailNumber, aircraftType: type.type, model: ['Beechcraft King Air C90', 'Learjet 45', 'Pilatus PC-12'][availableFleet.length % 3],
        baseAirport: airport._id, status: 'available', capacity: type.capacity, cruiseSpeed: type.speed, pricePerKm: type.pricePerKm,
        equipment: type.equipment, staff: { doctors: 0, paramedics: 1, nurses: 1 }, facilities: type.facilities,
        pilotName: 'A. Sharma', image: type.image,
      }]);
      availableFleet.push(created);
    }
    availableFleet = availableFleet.slice(0, 5);
    const pilots = [0, 1, 2].map((pilotIndex) => ({
      name: [`Captain A. Sharma`, `Captain R. Nair`, `Captain M. Singh`][pilotIndex],
      licenseNo: `DEMO-${airport.code}-${pilotIndex + 1}`,
      status: 'available',
    }));
    for (const aircraftItem of availableFleet) await Fleet.updateOne({ _id: aircraftItem._id }, { $set: { operator: demoOperator._id, pilots } });
    await AirOperator.updateOne({ _id: demoOperator._id }, { $addToSet: { baseAirports: airport._id } });
  }

  const driverCities = [...new Set([...seededAirports.map((airport) => airport.city), ...cityData.map((item) => item.city)])];
  const seededDriverAccounts = [];
  for (let index = 0; index < 40; index += 1) {
    const city = driverCities[index % driverCities.length];
    const anchor = cityData.find((item) => item.city === city) || { lat: airportByCity.get(city)?.lat || 20.5937, lng: airportByCity.get(city)?.lng || 78.9629 };
    const phone = `900001${String(index + 1).padStart(4, '0')}`;
    const user = await User.findOneAndUpdate({ phone }, { $set: { name: `Ambulance Driver ${String(index + 1).padStart(2, '0')}`, role: 'driver' } }, { upsert: true, new: true, runValidators: true });
    seededDriverAccounts.push({ phone: user.phone, city });
    await Driver.findOneAndUpdate({ user: user._id }, { $set: { user: user._id, vehicleType: index % 4 === 0 ? 'ALS' : 'BLS', vehicleNumber: `KA-AMB-${String(index + 1).padStart(4, '0')}`, licenseNo: `DL-AMB-${String(index + 1).padStart(5, '0')}`, city, location: { lat: anchor.lat + ((index % 5) - 2) * 0.012, lng: anchor.lng + ((index % 7) - 3) * 0.011, updatedAt: new Date() }, isOnline: true, isAvailable: true, rating: [4.6, 4.8, 4.9, 4.7][index % 4], stats: { accepted: index % 13, declined: index % 3, missed: 0, completed: index % 9 }, strikes: 0, missesInRow: 0 } }, { upsert: true, runValidators: true });
  }
  const demoDriverCity = driverCities[0];
  seededDriverAccounts.push({ phone: savedDemoUsers.driver.phone, city: demoDriverCity });
  const demoDriverAnchor = cityData.find((item) => item.city === demoDriverCity) || { lat: 20.5937, lng: 78.9629 };
  await Driver.findOneAndUpdate({ user: savedDemoUsers.driver._id }, { $set: { user: savedDemoUsers.driver._id, vehicleType: 'BLS', vehicleNumber: 'KA-AMB-DEMO', licenseNo: 'DL-AMB-DEMO', city: demoDriverCity, location: { lat: demoDriverAnchor.lat, lng: demoDriverAnchor.lng, updatedAt: new Date() }, isOnline: false, isAvailable: true, rating: 4.9, stats: { accepted: 0, declined: 0, missed: 0, completed: 0 }, strikes: 0, missesInRow: 0 } }, { upsert: true, runValidators: true });
  console.log(`Seed complete: ${hospitals.length} hospitals, ${airports.length} airports, ${aircraft.length} aircraft types, ${fleetRows.length} physical aircraft, 40 drivers, ${savedOperators.length} operators.`);
  console.log('Demo accounts (OTP 123456):');
  for (const account of demoAccounts) console.log(`  ${account.role}: ${account.phone}`);
  console.log('Seeded driver logins (OTP 123456):');
  for (const account of seededDriverAccounts) console.log(`  ${account.phone} | ${account.city}`);
  const allOperators = await AirOperator.find().populate('users', 'phone').populate('baseAirports', 'name code city').sort({ companyName: 1 }).lean();
  console.log('Operator logins (OTP 123456):');
  for (const operator of allOperators) {
    const phones = (operator.users || []).map((user) => user.phone).filter(Boolean).join(', ') || operator.contactPhone || 'no linked phone';
    const bases = (operator.baseAirports || []).map((airport) => airport.code || airport.city).filter(Boolean).join(', ') || 'no base airports';
    console.log(`  ${phones} | ${operator.companyName} | ${bases}`);
  }
}

seed().catch((error) => { console.error(`Seed failed: ${error.message}`); process.exitCode = 1; }).finally(async () => { if (mongoose.connection.readyState !== 0) await mongoose.disconnect(); });
