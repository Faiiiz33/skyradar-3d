import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';

const mapboxgl = window.mapboxgl;
if (!mapboxgl) {
  console.error('Mapbox GL JS is not loaded. Include mapbox-gl.js in index.html.');
}

mapboxgl.accessToken = window.MAPBOX_TOKEN || '';
if (!mapboxgl.accessToken) {
  console.error('window.MAPBOX_TOKEN is empty. Check config.js.');
}

const MODEL_NOSE_OFFSET_DEG = -90;

const MODEL_NOSE_OFFSETS = {
  a320: 0,
  a340: -90,
  a350: -90,
  a380: -90,
  b737: -90,
  b787: -90,
  b777: -90,
  b747: -90,
  regional: -90,
  cessna: -90
};

function getModelNoseOffsetDeg(modelKey) {
  const key = String(modelKey || 'a320').toLowerCase();
  const extra = Number(MODEL_NOSE_OFFSETS[key] ?? 0);
  return MODEL_NOSE_OFFSET_DEG + (Number.isFinite(extra) ? extra : 0);
}

const MODEL_ATTRIBUTIONS = [
  {
    title: 'Airbus A350-1000',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pAUoo',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'Airbus A340-300',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pAUow',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'A380 model free',
    creator: 'Kitttyyuuuuuuuuhhh',
    url: 'https://skfb.ly/pv8NM',
    license: 'CC BY 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by/4.0/'
  },
  {
    title: 'B737-800 Model',
    creator: 'hakai315',
    url: 'https://skfb.ly/oSG9Q',
    license: 'CC BY 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by/4.0/'
  },
  {
    title: 'Boeing 747-8F',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pAMnU',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'Boeing 787-9',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pAUtx',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'Emirates Boeing 777-200',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pARtT',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'Embraer ERJ-135',
    creator: 'OUTPISTON',
    url: 'https://skfb.ly/pBIMq',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by-nc-sa/4.0/'
  },
  {
    title: 'Piper PA-28 Cherokee - General Aviation Aircraft',
    creator: 'INGSOC1984',
    url: 'https://skfb.ly/pFwzC',
    license: 'CC BY 4.0',
    licenseUrl: 'http://creativecommons.org/licenses/by/4.0/'
  }
];

const TAIL_ZOOM = 15.2;
const TAIL_PITCH = 72;

const UNDERBODY_ZOOM = 15.8;
const UNDERBODY_PITCH = 32;
const UNDERBODY_SIDE_ANGLE_DEG = 125;

const LIVE_POLL_INTERVAL_MS = 12000;
const MAX_LIVE_FLIGHTS = 1200;
const FEET_TO_METERS = 0.3048;
const KNOTS_TO_MPS = 0.514444;
const EARTH_RADIUS_M = 6371000;

const GROUND_THRESHOLD_M = 25;
const MAX_3D_ALTITUDE_M = 12500;
const MAX_VISUAL_HEIGHT_M = 950;

const routeLookupCache = new Map();
const modelTemplateCache = new Map();

const MODEL_FILES = {
  a320: './models/a320.glb',
  a340: './models/a340.glb',
  a350: './models/a350.glb',
  a380: './models/a350.glb',
  b737: './models/b787.glb',
  b787: './models/b787.glb',
  b777: './models/b777.glb',
  b747: './models/b747.glb',
  regional: './models/regional.glb',
  cessna: './models/cessna.glb'
};

const TYPE_TO_MODEL_KEY = {
  A342: 'a340', A343: 'a340', A345: 'a340', A346: 'a340',
  A359: 'a350', A35K: 'a350',
  A388: 'a380',
  B736: 'b737', B737: 'b737', B738: 'b737', B739: 'b737',
  B37M: 'b737', B38M: 'b737', B39M: 'b737', B3XM: 'b737',
  B788: 'b787', B789: 'b787', B78X: 'b787',
  B772: 'b777', B773: 'b777', B77L: 'b777', B77W: 'b777',
  B741: 'b747', B742: 'b747', B743: 'b747', B744: 'b747', B748: 'b747',
  E170: 'regional', E75L: 'regional', E190: 'regional', E195: 'regional',
  E290: 'regional', E295: 'regional', CRJ2: 'regional', CRJ7: 'regional',
  CRJ9: 'regional', CRJX: 'regional', E135: 'regional', E145: 'regional',
  ARJ2: 'regional', C909: 'regional',
  C150: 'cessna', C152: 'cessna', C172: 'cessna', C182: 'cessna',
  C206: 'cessna', C208: 'cessna', C210: 'cessna', C25A: 'cessna',
  C25B: 'cessna', C25C: 'cessna', C510: 'cessna', C525: 'cessna',
  C560: 'cessna', C56X: 'cessna', C650: 'cessna', C680: 'cessna',
  PA28: 'cessna', PA32: 'cessna', PA46: 'cessna', SR20: 'cessna',
  SR22: 'cessna', BE36: 'cessna', BE58: 'cessna', DA40: 'cessna',
  DA42: 'cessna', DA62: 'cessna', GLF4: 'cessna', GLF5: 'cessna',
  GLF6: 'cessna', GLEX: 'cessna', CL35: 'cessna', CL60: 'cessna'
};

function resolveModelKey(typeCode) {
  const code = String(typeCode || '').trim().toUpperCase();
  if (TYPE_TO_MODEL_KEY[code]) return TYPE_TO_MODEL_KEY[code];
  if (code.startsWith('A34')) return 'a340';
  if (code.startsWith('A35')) return 'a350';
  if (code.startsWith('A38')) return 'a380';
  if (code.startsWith('B73') || code.startsWith('B3')) return 'b737';
  if (code.startsWith('B78')) return 'b787';
  if (code.startsWith('B77')) return 'b777';
  if (code.startsWith('B74')) return 'b747';
  if (
    code.startsWith('E17') ||
    code.startsWith('E19') ||
    code.startsWith('E29') ||
    code.startsWith('CRJ')
  ) {
    return 'regional';
  }
  if (
    (code.startsWith('C1') ||
      code.startsWith('C2') ||
      code.startsWith('C5') ||
      code.startsWith('C6') ||
      code.startsWith('PA') ||
      code.startsWith('SR') ||
      code.startsWith('DA')) &&
    code.length === 4
  ) {
    return 'cessna';
  }
  return 'a320';
}

const AIRCRAFT_TYPE_LOOKUP = {
  A19N: { maker: 'Airbus', model: 'A319neo' },
  A20N: { maker: 'Airbus', model: 'A320neo' },
  A21N: { maker: 'Airbus', model: 'A321neo' },
  A318: { maker: 'Airbus', model: 'A318' },
  A319: { maker: 'Airbus', model: 'A319' },
  A320: { maker: 'Airbus', model: 'A320' },
  A321: { maker: 'Airbus', model: 'A321' },
  A332: { maker: 'Airbus', model: 'A330-200' },
  A333: { maker: 'Airbus', model: 'A330-300' },
  A338: { maker: 'Airbus', model: 'A330-800neo' },
  A339: { maker: 'Airbus', model: 'A330-900neo' },
  A342: { maker: 'Airbus', model: 'A340-200' },
  A343: { maker: 'Airbus', model: 'A340-300' },
  A345: { maker: 'Airbus', model: 'A340-500' },
  A346: { maker: 'Airbus', model: 'A340-600' },
  A359: { maker: 'Airbus', model: 'A350-900' },
  A35K: { maker: 'Airbus', model: 'A350-1000' },
  A388: { maker: 'Airbus', model: 'A380-800' },
  BCS1: { maker: 'Airbus', model: 'A220-100' },
  BCS3: { maker: 'Airbus', model: 'A220-300' },
  B37M: { maker: 'Boeing', model: '737 MAX 7' },
  B38M: { maker: 'Boeing', model: '737 MAX 8' },
  B39M: { maker: 'Boeing', model: '737 MAX 9' },
  B3XM: { maker: 'Boeing', model: '737 MAX 10' },
  B737: { maker: 'Boeing', model: '737-700' },
  B738: { maker: 'Boeing', model: '737-800' },
  B739: { maker: 'Boeing', model: '737-900' },
  B744: { maker: 'Boeing', model: '747-400' },
  B748: { maker: 'Boeing', model: '747-8' },
  B752: { maker: 'Boeing', model: '757-200' },
  B763: { maker: 'Boeing', model: '767-300' },
  B772: { maker: 'Boeing', model: '777-200' },
  B773: { maker: 'Boeing', model: '777-300' },
  B77L: { maker: 'Boeing', model: '777-200LR / 777F' },
  B77W: { maker: 'Boeing', model: '777-300ER' },
  B788: { maker: 'Boeing', model: '787-8 Dreamliner' },
  B789: { maker: 'Boeing', model: '787-9 Dreamliner' },
  B78X: { maker: 'Boeing', model: '787-10 Dreamliner' },
  E170: { maker: 'Embraer', model: 'E170' },
  E75L: { maker: 'Embraer', model: 'E175' },
  E190: { maker: 'Embraer', model: 'E190' },
  E195: { maker: 'Embraer', model: 'E195' },
  E290: { maker: 'Embraer', model: 'E190-E2' },
  E295: { maker: 'Embraer', model: 'E195-E2' },
  CRJ9: { maker: 'Bombardier', model: 'CRJ-900' },
  C172: { maker: 'Cessna', model: '172 Skyhawk' },
  C208: { maker: 'Cessna', model: '208 Caravan' },
  AT76: { maker: 'ATR', model: 'ATR 72-600' }
};

function resolveAircraftDetails(typeCode, rawDesc = '') {
  const code = String(typeCode || 'N/A').trim().toUpperCase();
  const known = AIRCRAFT_TYPE_LOOKUP[code];
  if (known) {
    return { code, maker: known.maker, model: known.model };
  }

  let maker = 'Unknown Maker';
  if (code.startsWith('A') || code.startsWith('BCS')) maker = 'Airbus';
  else if (code.startsWith('B')) maker = 'Boeing';
  else if (code.startsWith('C')) maker = 'Cessna / GA';
  else if (code.startsWith('E')) maker = 'Embraer';
  else if (code.startsWith('AT')) maker = 'ATR';
  else if (code.startsWith('CRJ')) maker = 'Bombardier';

  const model = rawDesc ? String(rawDesc).trim() : code || 'N/A';
  return { code, maker, model };
}

const KNOWN_AIRPORTS = [
  { code: 'DNAA', iata: 'ABV', name: 'Abuja Nnamdi Azikiwe', city: 'Abuja', lat: 9.007, lon: 7.263 },
  { code: 'DNMM', iata: 'LOS', name: 'Lagos Murtala Muhammed', city: 'Lagos', lat: 6.577, lon: 3.321 },
  { code: 'DGAA', iata: 'ACC', name: 'Accra Kotoka', city: 'Accra', lat: 5.605, lon: -0.167 },
  { code: 'FAOR', iata: 'JNB', name: 'Johannesburg O.R. Tambo', city: 'Johannesburg', lat: -26.139, lon: 28.246 },
  { code: 'HKJK', iata: 'NBO', name: 'Nairobi Jomo Kenyatta', city: 'Nairobi', lat: -1.319, lon: 36.927 },
  { code: 'HECA', iata: 'CAI', name: 'Cairo Intl', city: 'Cairo', lat: 30.121, lon: 31.405 },
  { code: 'EGLL', iata: 'LHR', name: 'London Heathrow', city: 'London', lat: 51.47, lon: -0.454 },
  { code: 'EGKK', iata: 'LGW', name: 'London Gatwick', city: 'London', lat: 51.153, lon: -0.182 },
  { code: 'EGBB', iata: 'BHX', name: 'Birmingham', city: 'Birmingham', lat: 52.454, lon: -1.748 },
  { code: 'LFPG', iata: 'CDG', name: 'Paris Charles de Gaulle', city: 'Paris', lat: 49.009, lon: 2.548 },
  { code: 'LFPO', iata: 'ORY', name: 'Paris Orly', city: 'Paris', lat: 48.726, lon: 2.365 },
  { code: 'EBBR', iata: 'BRU', name: 'Brussels', city: 'Brussels', lat: 50.901, lon: 4.484 },
  { code: 'EDDF', iata: 'FRA', name: 'Frankfurt', city: 'Frankfurt', lat: 50.033, lon: 8.57 },
  { code: 'EDDM', iata: 'MUC', name: 'Munich', city: 'Munich', lat: 48.354, lon: 11.786 },
  { code: 'EHAM', iata: 'AMS', name: 'Amsterdam Schiphol', city: 'Amsterdam', lat: 52.308, lon: 4.764 },
  { code: 'LSZH', iata: 'ZRH', name: 'Zurich', city: 'Zurich', lat: 47.458, lon: 8.548 },
  { code: 'LIMC', iata: 'MXP', name: 'Milan Malpensa', city: 'Milan', lat: 45.63, lon: 8.723 },
  { code: 'LEMD', iata: 'MAD', name: 'Madrid Barajas', city: 'Madrid', lat: 40.493, lon: -3.566 },
  { code: 'LEBL', iata: 'BCN', name: 'Barcelona El Prat', city: 'Barcelona', lat: 41.297, lon: 2.078 },
  { code: 'LIRF', iata: 'FCO', name: 'Rome Fiumicino', city: 'Rome', lat: 41.8, lon: 12.238 },
  { code: 'OMDB', iata: 'DXB', name: 'Dubai Intl', city: 'Dubai', lat: 25.253, lon: 55.365 },
  { code: 'OTHH', iata: 'DOH', name: 'Doha Hamad', city: 'Doha', lat: 25.273, lon: 51.608 },
  { code: 'VIDP', iata: 'DEL', name: 'Delhi Indira Gandhi', city: 'Delhi', lat: 28.556, lon: 77.1 },
  { code: 'VABB', iata: 'BOM', name: 'Mumbai Chhatrapati Shivaji', city: 'Mumbai', lat: 19.089, lon: 72.865 },
  { code: 'WSSS', iata: 'SIN', name: 'Singapore Changi', city: 'Singapore', lat: 1.359, lon: 103.989 },
  { code: 'VTBS', iata: 'BKK', name: 'Bangkok Suvarnabhumi', city: 'Bangkok', lat: 13.69, lon: 100.75 },
  { code: 'RJTT', iata: 'HND', name: 'Tokyo Haneda', city: 'Tokyo', lat: 35.549, lon: 139.78 },
  { code: 'RKSI', iata: 'ICN', name: 'Seoul Incheon', city: 'Seoul', lat: 37.46, lon: 126.441 },
  { code: 'VHHH', iata: 'HKG', name: 'Hong Kong Intl', city: 'Hong Kong', lat: 22.308, lon: 113.918 },
  { code: 'KJFK', iata: 'JFK', name: 'New York JFK', city: 'New York', lat: 40.641, lon: -73.778 },
  { code: 'KEWR', iata: 'EWR', name: 'Newark Liberty', city: 'Newark', lat: 40.689, lon: -74.174 },
  { code: 'KATL', iata: 'ATL', name: 'Atlanta Hartsfield-Jackson', city: 'Atlanta', lat: 33.64, lon: -84.427 },
  { code: 'KORD', iata: 'ORD', name: 'Chicago OHare', city: 'Chicago', lat: 41.978, lon: -87.904 },
  { code: 'KDFW', iata: 'DFW', name: 'Dallas/Fort Worth', city: 'Dallas', lat: 32.897, lon: -97.038 },
  { code: 'KLAX', iata: 'LAX', name: 'Los Angeles Intl', city: 'Los Angeles', lat: 33.942, lon: -118.408 },
  { code: 'KSFO', iata: 'SFO', name: 'San Francisco Intl', city: 'San Francisco', lat: 37.619, lon: -122.375 },
  { code: 'CYYZ', iata: 'YYZ', name: 'Toronto Pearson', city: 'Toronto', lat: 43.677, lon: -79.631 },
  { code: 'MMMX', iata: 'MEX', name: 'Mexico City Benito Juarez', city: 'Mexico City', lat: 19.436, lon: -99.072 },
  { code: 'SBGR', iata: 'GRU', name: 'Sao Paulo Guarulhos', city: 'Sao Paulo', lat: -23.435, lon: -46.473 }
];

const REGIONS = [
  { id: 'east-us', label: 'East US', center: [-77.0, 38.0], zoom: 4.3, hubs: [{ lat: 40.641, lon: -73.778, dist: 250 }, { lat: 38.944, lon: -77.456, dist: 250 }, { lat: 33.64, lon: -84.427, dist: 250 }, { lat: 25.795, lon: -80.29, dist: 250 }] },
  { id: 'central-us', label: 'Central US', center: [-94.0, 38.5], zoom: 4.2, hubs: [{ lat: 41.978, lon: -87.904, dist: 250 }, { lat: 32.897, lon: -97.038, dist: 250 }, { lat: 29.984, lon: -95.341, dist: 250 }, { lat: 39.861, lon: -104.673, dist: 250 }] },
  { id: 'west-us', label: 'West US', center: [-118.5, 39.5], zoom: 4.2, hubs: [{ lat: 33.942, lon: -118.408, dist: 250 }, { lat: 37.619, lon: -122.375, dist: 250 }, { lat: 33.434, lon: -112.012, dist: 250 }, { lat: 47.449, lon: -122.309, dist: 250 }] },
  { id: 'canada', label: 'Canada', center: [-102.0, 52.0], zoom: 3.4, hubs: [{ lat: 43.677, lon: -79.631, dist: 250 }, { lat: 45.47, lon: -73.741, dist: 250 }, { lat: 51.114, lon: -114.02, dist: 250 }, { lat: 49.195, lon: -123.182, dist: 250 }, { lat: 53.31, lon: -113.58, dist: 250 }] },
  { id: 'mexico', label: 'Mexico', center: [-101.5, 22.5], zoom: 4.4, hubs: [{ lat: 19.436, lon: -99.072, dist: 250 }, { lat: 20.522, lon: -103.311, dist: 250 }, { lat: 25.778, lon: -100.107, dist: 250 }, { lat: 21.037, lon: -86.877, dist: 250 }, { lat: 20.677, lon: -105.254, dist: 250 }] },
  { id: 'sa', label: 'SA', center: [-58.0, -18.0], zoom: 3.3, hubs: [{ lat: -23.435, lon: -46.473, dist: 250 }, { lat: -22.81, lon: -43.25, dist: 250 }, { lat: -15.871, lon: -47.919, dist: 250 }, { lat: -3.776, lon: -38.532, dist: 250 }, { lat: -34.822, lon: -58.536, dist: 250 }, { lat: -33.393, lon: -70.786, dist: 250 }, { lat: -12.022, lon: -77.114, dist: 250 }, { lat: 4.702, lon: -74.147, dist: 250 }] },
  { id: 'west-europe', label: 'W. Europe', center: [-1.5, 49.5], zoom: 4.6, hubs: [{ lat: 51.5, lon: -0.12, dist: 250 }, { lat: 53.421, lon: -6.27, dist: 250 }, { lat: 48.856, lon: 2.352, dist: 250 }, { lat: 45.726, lon: 5.091, dist: 250 }] },
  { id: 'central-europe', label: 'Central Eur.', center: [9.5, 49.0], zoom: 4.7, hubs: [{ lat: 50.11, lon: 8.68, dist: 250 }, { lat: 52.308, lon: 4.764, dist: 250 }, { lat: 48.11, lon: 16.57, dist: 250 }, { lat: 47.458, lon: 8.548, dist: 250 }] },
  { id: 'east-europe', label: 'E. Europe', center: [23.0, 50.0], zoom: 4.3, hubs: [{ lat: 52.166, lon: 20.967, dist: 250 }, { lat: 50.088, lon: 14.421, dist: 250 }, { lat: 47.437, lon: 19.261, dist: 250 }, { lat: 44.571, lon: 26.085, dist: 250 }] },
  { id: 'nordics', label: 'Nordics', center: [15.0, 60.5], zoom: 4.1, hubs: [{ lat: 59.651, lon: 17.918, dist: 250 }, { lat: 60.317, lon: 24.963, dist: 250 }, { lat: 60.194, lon: 11.1, dist: 250 }, { lat: 55.618, lon: 12.656, dist: 250 }] },
  { id: 'iberia-med', label: 'Iberia & Med', center: [6.0, 40.5], zoom: 4.4, hubs: [{ lat: 40.493, lon: -3.566, dist: 250 }, { lat: 41.297, lon: 2.078, dist: 250 }, { lat: 38.774, lon: -9.134, dist: 250 }, { lat: 41.8, lon: 12.238, dist: 250 }, { lat: 37.936, lon: 23.944, dist: 250 }] },
  { id: 'west-africa', label: 'W. Africa', center: [2.5, 9.0], zoom: 4.4, hubs: [{ lat: 9.007, lon: 7.263, dist: 250 }, { lat: 6.577, lon: 3.321, dist: 250 }, { lat: 5.605, lon: -0.167, dist: 250 }, { lat: 14.74, lon: -17.49, dist: 250 }] },
  { id: 'east-africa', label: 'E. Africa', center: [36.0, 1.0], zoom: 4.3, hubs: [{ lat: -1.319, lon: 36.927, dist: 250 }, { lat: 8.978, lon: 38.799, dist: 250 }, { lat: -6.878, lon: 39.203, dist: 250 }, { lat: 0.542, lon: 32.444, dist: 250 }] },
  { id: 'south-africa', label: 'S. Africa', center: [25.0, -26.0], zoom: 4.3, hubs: [{ lat: -26.139, lon: 28.246, dist: 250 }, { lat: -33.971, lon: 18.602, dist: 250 }, { lat: -29.614, lon: 31.119, dist: 250 }] },
  { id: 'north-africa', label: 'N. Africa', center: [15.0, 29.0], zoom: 4.0, hubs: [{ lat: 30.121, lon: 31.405, dist: 250 }, { lat: 33.367, lon: -7.59, dist: 250 }, { lat: 36.851, lon: 10.227, dist: 250 }, { lat: 36.691, lon: 3.215, dist: 250 }] },
  { id: 'me', label: 'Middle East', center: [46.5, 25.5], zoom: 4.3, hubs: [{ lat: 26.271, lon: 50.634, dist: 200 }, { lat: 23.593, lon: 58.284, dist: 200 }, { lat: 31.973, lon: 35.993, dist: 200 }, { lat: 33.821, lon: 35.488, dist: 200 }] },
  { id: 'indian-subcontinent', label: 'Indian Sub.', center: [78.5, 21.0], zoom: 4.1, hubs: [{ lat: 26.824, lon: 75.812, dist: 220 }, { lat: 23.077, lon: 72.635, dist: 220 }, { lat: 17.24, lon: 78.429, dist: 220 }, { lat: 12.994, lon: 80.171, dist: 220 }, { lat: 6.927, lon: 79.861, dist: 220 }, { lat: 27.696, lon: 85.359, dist: 220 }] },
  { id: 'asia-patches', label: 'Asia Patches', center: [104.0, 22.0], zoom: 3.7, hubs: [{ lat: 41.275, lon: 69.281, dist: 220 }, { lat: 21.028, lon: 105.854, dist: 220 }, { lat: 16.907, lon: 96.133, dist: 220 }, { lat: 34.693, lon: 135.502, dist: 220 }, { lat: 30.572, lon: 104.066, dist: 220 }, { lat: 15.87, lon: 108.33, dist: 220 }] },
  { id: 'se-asia', label: 'SE Asia', center: [106.0, 6.0], zoom: 4.0, hubs: [{ lat: 2.745, lon: 101.71, dist: 220 }, { lat: 13.69, lon: 100.75, dist: 220 }, { lat: -6.125, lon: 106.656, dist: 220 }, { lat: 14.508, lon: 121.019, dist: 220 }] },
  { id: 'east-asia', label: 'East Asia', center: [122.0, 29.0], zoom: 3.8, hubs: [{ lat: 37.46, lon: 126.441, dist: 220 }, { lat: 31.144, lon: 121.808, dist: 220 }, { lat: 23.392, lon: 113.299, dist: 220 }, { lat: 25.077, lon: 121.233, dist: 220 }] }
];

function isMobileViewport() {
  return window.innerWidth <= 640;
}

function stableHashInt(str) {
  let hash = 2166136261;
  const s = String(str || 'FLT');
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function destinationPoint(lat, lon, bearingDeg, distanceMeters) {
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const angDist = distanceMeters / EARTH_RADIUS_M;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angDist) +
      Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
      Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: (lat2 * 180) / Math.PI,
    lng: (((lon2 * 180) / Math.PI + 540) % 360) - 180
  };
}

function normalizeSignedAngleDeg(deg) {
  let d = ((Number(deg) || 0) + 180) % 360;
  if (d < 0) d += 360;
  return Math.round(d - 180);
}

function normalizeBearingDeg(deg) {
  return Math.round((((Number(deg) || 0) % 360) + 360) % 360);
}

function clampVal(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function findAirportByQuery(query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return null;
  return (
    KNOWN_AIRPORTS.find(
      (a) =>
        a.code === q ||
        a.iata === q ||
        a.name.toUpperCase().includes(q) ||
        a.city.toUpperCase().includes(q)
    ) || null
  );
}

function findAirportByCode(code) {
  if (!code) return null;
  const upper = String(code).trim().toUpperCase();
  return KNOWN_AIRPORTS.find((a) => a.code === upper || a.iata === upper) || null;
}

function formatAirportDisplay(code, name, fallbackLabel) {
  const matched = findAirportByCode(code);
  if (matched) return `${matched.code} • ${matched.name}`;
  if (code && name) return `${String(code).toUpperCase()} • ${name}`;
  if (code) return String(code).toUpperCase();
  if (name) return name;
  return fallbackLabel;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'N/A';
  const totalMins = Math.round(seconds / 60);
  if (totalMins < 1) return '<1m';
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function formatClockTime(timestampMs) {
  if (!Number.isFinite(timestampMs)) return 'N/A';
  return new Date(timestampMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let useMetricUnits = false;
let isLivePaused = false;
let routeFromQuery = '';
let routeToQuery = '';
let modelFilterQuery = '';
let modelPresetSelect = 'ALL';
let isResolvingRoutes = false;

let isSearchOpen = !isMobileViewport();
let isInfoOpen = !isMobileViewport();

function formatAltitudePair(altMeters) {
  const m = Math.max(0, Math.round(Number(altMeters) || 0));
  const ft = Math.round(m / FEET_TO_METERS);
  return useMetricUnits ? `${m}m (${ft} ft)` : `${ft} ft (${m}m)`;
}

function formatSpeedLabel(speedKnots) {
  const kt = Math.max(0, Math.round(Number(speedKnots) || 0));
  const kmh = Math.round(kt * 1.852);
  return useMetricUnits ? `${kmh} km/h` : `${kt} kt`;
}

function matchesModelFilter(flight) {
  const textQ = modelFilterQuery.trim().toUpperCase();
  const preset = modelPresetSelect;
  const typeCode = String(flight.aircraftType || '').toUpperCase();
  const modelName = String(flight.model || '').toUpperCase();
  const makerName = String(flight.maker || '').toUpperCase();
  const meshKey = resolveModelKey(typeCode).toUpperCase();

  if (preset && preset !== 'ALL') {
    if (preset === 'HEAVY') {
      if (!['A340', 'A350', 'A380', 'B777', 'B787', 'B747'].includes(meshKey) && !typeCode.startsWith('A33')) {
        return false;
      }
    } else if (preset === 'REGIONAL') {
      if (meshKey !== 'REGIONAL' && !typeCode.startsWith('AT')) return false;
    } else if (preset === 'GA') {
      if (meshKey !== 'CESSNA') return false;
    } else {
      const targetPrefix = preset.toUpperCase();
      if (!typeCode.startsWith(targetPrefix) && !modelName.includes(targetPrefix) && meshKey !== targetPrefix) {
        return false;
      }
    }
  }

  if (!textQ) return true;
  return (
    typeCode.includes(textQ) ||
    modelName.includes(textQ) ||
    makerName.includes(textQ) ||
    meshKey.includes(textQ)
  );
}

function airportFieldMatches(codeVal, nameVal, query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return true;
  const hay = `${codeVal || ''} ${nameVal || ''}`.toUpperCase();
  if (hay.includes(q)) return true;
  const matchedAirport = findAirportByQuery(q);
  if (!matchedAirport) return false;
  return (
    hay.includes(matchedAirport.code) ||
    hay.includes(matchedAirport.iata) ||
    hay.includes(matchedAirport.city.toUpperCase())
  );
}

function matchesRouteSearch(flight) {
  const hasFrom = Boolean(routeFromQuery.trim());
  const hasTo = Boolean(routeToQuery.trim());
  if (!hasFrom && !hasTo) return true;

  const fromOk = !hasFrom || airportFieldMatches(flight.originIcao, flight.originName, routeFromQuery);
  const toOk = !hasTo || airportFieldMatches(flight.destinationIcao, flight.destinationName, routeToQuery);
  return fromOk && toOk;
}

function getFilteredFlights() {
  const hasRouteQuery = Boolean(routeFromQuery.trim() || routeToQuery.trim());
  const hasModelQuery = Boolean(modelFilterQuery.trim() || (modelPresetSelect && modelPresetSelect !== 'ALL'));
  if (!hasRouteQuery && !hasModelQuery) return flights;

  return flights.filter((f) => {
    const modelOk = !hasModelQuery || matchesModelFilter(f);
    const routeOk = !hasRouteQuery || matchesRouteSearch(f);
    return modelOk && routeOk;
  });
}

function normalizeFlight(raw, fetchedAtMs = Date.now(), regionId = 'custom') {
  const lng = Number(raw.lng ?? raw.longitude ?? raw.lon);
  const lat = Number(raw.lat ?? raw.latitude);

  let altMeters = 3000;
  const onGround = raw.alt_baro === 'ground' || raw.on_ground === true;
  if (onGround) {
    altMeters = 0;
  } else if (raw.alt != null && Number.isFinite(Number(raw.alt))) {
    altMeters = Math.round(Number(raw.alt));
  } else if (raw.baro_altitude != null && Number.isFinite(Number(raw.baro_altitude))) {
    altMeters = Math.round(Number(raw.baro_altitude));
  } else if (raw.alt_baro != null && Number.isFinite(Number(raw.alt_baro))) {
    altMeters = Math.round(Number(raw.alt_baro) * FEET_TO_METERS);
  }

  const speedKnots =
    raw.gs != null && Number.isFinite(Number(raw.gs))
      ? Math.max(0, Number(raw.gs))
      : raw.speedKnots != null && Number.isFinite(Number(raw.speedKnots))
        ? Math.max(0, Number(raw.speedKnots))
        : 420;

  const heading = Number(raw.heading ?? raw.true_track ?? raw.track ?? raw.nav_heading ?? 0);
  const rawCallsign = raw.callsign ?? raw.flight ?? raw.hex ?? raw.icao24 ?? 'FLT';
  const callsign = String(rawCallsign).trim() || 'FLT';
  const hex = String(raw.hex || raw.icao24 || raw.id || `${callsign}_${lng}_${lat}`).trim().toUpperCase();
  const reg = raw.r ? String(raw.r).trim().toUpperCase() : 'N/A';
  const typeCode = raw.t ? String(raw.t).trim().toUpperCase() : 'A320';
  const rawDesc = raw.desc ? String(raw.desc).trim() : '';
  const details = resolveAircraftDetails(typeCode, rawDesc);

  const rawVRate = Number(raw.baro_rate ?? raw.geom_rate ?? raw.verticalRateFpm ?? 0);
  const verticalRateFpm = onGround ? 0 : Number.isFinite(rawVRate) ? Math.round(rawVRate) : 0;

  const h = stableHashInt(`${hex}:${callsign}`);
  const elapsedAssumedSec = 420 + (h % 12600);
  const remainingAssumedSec = 480 + ((h >>> 7) % 16200);

  return {
    id: hex,
    hex,
    callsign,
    reg,
    aircraftType: details.code,
    maker: details.maker,
    model: details.model,
    airline: reg !== 'N/A' ? `Reg ${reg} • ${details.model}` : `${details.maker} ${details.model}`,
    regionId,
    lng,
    lat,
    baseLng: lng,
    baseLat: lat,
    baseAltMeters: Number.isFinite(altMeters) ? Math.max(0, altMeters) : 3000,
    onGround,
    lastUpdateMs: fetchedAtMs,
    departureMs: fetchedAtMs - elapsedAssumedSec * 1000,
    etaMs: fetchedAtMs + remainingAssumedSec * 1000,
    alt: Number.isFinite(altMeters) ? Math.max(0, altMeters) : 3000,
    speedKnots: Math.round(speedKnots),
    speedMps: speedKnots * KNOTS_TO_MPS,
    heading: Number.isFinite(heading) ? ((Math.round(heading) % 360) + 360) % 360 : 0,
    verticalRateFpm,
    squawk: raw.squawk ? String(raw.squawk).trim() : 'N/A',
    originIcao: raw.originIcao || raw.origin || raw.orig || null,
    destinationIcao: raw.destinationIcao || raw.destination || raw.dest || null,
    originName: raw.originName || null,
    destinationName: raw.destinationName || null,
    fromCoords: Array.isArray(raw.fromCoords) ? raw.fromCoords : null,
    toCoords: Array.isArray(raw.toCoords) ? raw.toCoords : null
  };
}

function computeFlightState(flight) {
  const wallNow = Date.now();
  const elapsedSec = Math.max(0, Math.min(180, (wallNow - (flight.lastUpdateMs || wallNow)) / 1000));
  const speed = Number.isFinite(flight.speedMps) ? flight.speedMps : 210;
  const distMoved = speed * elapsedSec;

  const pos =
    distMoved <= 0.1 || !Number.isFinite(flight.heading)
      ? { lng: flight.baseLng ?? flight.lng, lat: flight.baseLat ?? flight.lat }
      : destinationPoint(
          flight.baseLat ?? flight.lat,
          flight.baseLng ?? flight.lng,
          flight.heading,
          distMoved
        );

  const baseAlt = flight.baseAltMeters ?? flight.alt ?? 3000;
  const vRateMps = ((flight.verticalRateFpm || 0) * FEET_TO_METERS) / 60;
  const liveAlt =
    flight.onGround || baseAlt <= 5
      ? 0
      : Math.max(0, Math.min(14000, Math.round(baseAlt + vRateMps * elapsedSec)));

  return { lng: pos.lng, lat: pos.lat, alt: liveAlt };
}

function getScaledModelAltitudeMeters(stateOrFlight) {
  const realAlt = Math.max(0, Number(stateOrFlight?.alt ?? 0));
  if (stateOrFlight?.onGround || realAlt <= GROUND_THRESHOLD_M) return 0;
  return Math.min(MAX_3D_ALTITUDE_M, Math.round(realAlt));
}

function getVisualMeshAltitudeMeters(stateOrFlight) {
  const realAlt = Math.max(0, Number(stateOrFlight?.alt ?? 0));
  if (stateOrFlight?.onGround || realAlt <= GROUND_THRESHOLD_M) return 0;
  const normalized = clampVal(realAlt / MAX_3D_ALTITUDE_M, 0, 1);
  return Math.round(Math.pow(normalized, 0.65) * MAX_VISUAL_HEIGHT_M);
}

function getFlightProgressAndRoute(flight, currentPos) {
  const nowMs = Date.now();
  const speed = Math.max(45, flight.speedMps || 215);
  const h = stableHashInt(`${flight.id}:${flight.callsign}`);

  const origAirport = findAirportByCode(flight.originIcao);
  const destAirport = findAirportByCode(flight.destinationIcao);

  const hasKnownOrigin = Boolean(
    (Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2) || origAirport
  );
  const hasKnownDest = Boolean(
    (Array.isArray(flight.toCoords) && flight.toCoords.length === 2) || destAirport
  );

  const altFactor = clampVal((currentPos.alt || 2500) / 11000, 0.15, 1.25);
  const remLegSec = Math.round((540 + ((h >>> 5) % 14400)) * (0.55 + altFactor * 0.6));
  const flownLegSec = Math.round(360 + ((h >>> 11) % 12600) * (0.5 + altFactor * 0.55));

  const startLng =
    Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2
      ? flight.fromCoords[0]
      : origAirport
        ? origAirport.lon
        : destinationPoint(currentPos.lat, currentPos.lng, (flight.heading + 180) % 360, speed * flownLegSec).lng;

  const startLat =
    Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2
      ? flight.fromCoords[1]
      : origAirport
        ? origAirport.lat
        : destinationPoint(currentPos.lat, currentPos.lng, (flight.heading + 180) % 360, speed * flownLegSec).lat;

  const targetLng =
    Array.isArray(flight.toCoords) && flight.toCoords.length === 2
      ? flight.toCoords[0]
      : destAirport
        ? destAirport.lon
        : destinationPoint(currentPos.lat, currentPos.lng, flight.heading, speed * remLegSec).lng;

  const targetLat =
    Array.isArray(flight.toCoords) && flight.toCoords.length === 2
      ? flight.toCoords[1]
      : destAirport
        ? destAirport.lat
        : destinationPoint(currentPos.lat, currentPos.lng, flight.heading, speed * remLegSec).lat;

  const flownDistM = haversineMeters(startLat, startLng, currentPos.lat, currentPos.lng);
  const remDistM = haversineMeters(currentPos.lat, currentPos.lng, targetLat, targetLng);
  const totalDistM = Math.max(1, flownDistM + remDistM);
  const progressPct = Math.max(4, Math.min(96, Math.round((flownDistM / totalDistM) * 100)));

  const remainingSec = Math.max(60, remDistM / speed);
  const totalSec = Math.max(remainingSec + 120, totalDistM / speed);
  const etaMs = nowMs + remainingSec * 1000;
  const depMs = etaMs - totalSec * 1000;

  return {
    originLabel: formatAirportDisplay(flight.originIcao, flight.originName, 'Unknown Origin'),
    destinationLabel: formatAirportDisplay(flight.destinationIcao, flight.destinationName, 'Unknown Destination'),
    departureLabel: hasKnownOrigin ? formatClockTime(depMs) : 'Est.',
    etaLabel: hasKnownDest ? formatClockTime(etaMs) : 'Est.',
    remainingLabel: hasKnownDest ? formatDuration(remainingSec) : `~${formatDuration(remainingSec)} (est.)`,
    distanceLabel: useMetricUnits ? `${(remDistM / 1000).toFixed(0)} km` : `${(remDistM / 1852).toFixed(0)} NM`,
    progressPct,
    startLng,
    startLat,
    targetLng,
    targetLat
  };
}

let flights = [];
const activeRegionIds = new Set();
let customPoints = [];
let selectedFlight = null;
let show3DModel = false;
let cameraMode = 'tail';

const tailOffsets = { xOffsetMeters: 0, dirDeltaDeg: 0, angleDeltaDeg: 0 };
const freeCamState = { zoom: 14.8, bearing: 0, pitch: 45, xOffsetMeters: 0 };

let renderErrorLogged = false;
let styleReady = false;
let livePollTimer = null;
let isFetching = false;
let lastHudTickMs = 0;
let lastGeoJsonSyncMs = 0;
let lastCamUpdateMs = 0;
let isProgrammaticCameraMove = false;

const hoverTooltip = document.createElement('div');
hoverTooltip.style.position = 'fixed';
hoverTooltip.style.pointerEvents = 'none';
hoverTooltip.style.zIndex = '40';
hoverTooltip.style.padding = '4px 8px';
hoverTooltip.style.borderRadius = '6px';
hoverTooltip.style.background = 'rgba(15, 23, 42, 0.92)';
hoverTooltip.style.border = '1px solid rgba(56, 189, 248, 0.55)';
hoverTooltip.style.color = '#f8fafc';
hoverTooltip.style.fontSize = '11px';
hoverTooltip.style.fontWeight = '600';
hoverTooltip.style.boxShadow = '0 4px 12px rgba(0,0,0,0.35)';
hoverTooltip.style.display = 'none';
document.body.appendChild(hoverTooltip);

function createPlaneSilhouetteImageData(size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2);

  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.lineTo(4.5, -10);
  ctx.lineTo(23, 4);
  ctx.lineTo(23, 9);
  ctx.lineTo(4.5, 4.5);
  ctx.lineTo(4.5, 16);
  ctx.lineTo(12, 21);
  ctx.lineTo(12, 24);
  ctx.lineTo(0, 20.5);
  ctx.lineTo(-12, 24);
  ctx.lineTo(-12, 21);
  ctx.lineTo(-4.5, 16);
  ctx.lineTo(-4.5, 4.5);
  ctx.lineTo(-23, 9);
  ctx.lineTo(-23, 4);
  ctx.lineTo(-4.5, -10);
  ctx.closePath();

  ctx.fillStyle = '#0284c7';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();

  return ctx.getImageData(0, 0, size, size);
}

function buildFlightsGeoJSON() {
  const hasFilter = Boolean(
    routeFromQuery.trim() ||
      routeToQuery.trim() ||
      modelFilterQuery.trim() ||
      (modelPresetSelect && modelPresetSelect !== 'ALL')
  );

  const features = flights.map((f) => {
    const matched = !hasFilter || (matchesRouteSearch(f) && matchesModelFilter(f));
    const isSelected = selectedFlight && selectedFlight.id === f.id;
    return {
      type: 'Feature',
      properties: {
        id: f.id,
        callsign: f.callsign,
        modelCode: f.aircraftType,
        heading: f.heading,
        altM: f.alt,
        speedKt: f.speedKnots,
        selected: isSelected ? 1 : 0,
        matched: matched ? 1 : 0
      },
      geometry: {
        type: 'Point',
        coordinates: [f.lng, f.lat]
      }
    };
  });

  return { type: 'FeatureCollection', features };
}

function syncPlaneSymbolLayer() {
  if (!styleReady || !map.getSource) return;
  const source = map.getSource('live-planes-source');
  if (source) {
    source.setData(buildFlightsGeoJSON());
  }
}

function buildArcCoords(p1, p2, steps = 16) {
  const coords = [];
  const midLng = (p1[0] + p2[0]) / 2;
  const midLat = (p1[1] + p2[1]) / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arcLift = Math.sin(t * Math.PI) * 0.35;
    const inv = 1 - t;
    coords.push([
      inv * inv * p1[0] + 2 * inv * t * midLng + t * t * p2[0],
      inv * inv * p1[1] + 2 * inv * t * midLat + t * t * p2[1] + arcLift
    ]);
  }
  return coords;
}

function buildRouteGeoJSON(activeFlight) {
  if (!activeFlight) {
    return { type: 'FeatureCollection', features: [] };
  }

  const currentPos = computeFlightState(activeFlight);
  const routeInfo = getFlightProgressAndRoute(activeFlight, currentPos);

  const start = [routeInfo.startLng, routeInfo.startLat];
  const current = [currentPos.lng, currentPos.lat];
  const end = [routeInfo.targetLng, routeInfo.targetLat];

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { id: activeFlight.id, segment: 'covered' },
        geometry: { type: 'LineString', coordinates: buildArcCoords(start, current, 16) }
      },
      {
        type: 'Feature',
        properties: { id: activeFlight.id, segment: 'remaining' },
        geometry: { type: 'LineString', coordinates: buildArcCoords(current, end, 16) }
      }
    ]
  };
}

function syncFlightPathsLayer() {
  if (!map || !map.getSource) return;
  const source = map.getSource('flight-paths-source');
  if (source) {
    source.setData(buildRouteGeoJSON(selectedFlight));
  }
}

const map = new mapboxgl.Map({
  container: 'map',
  style: 'mapbox://styles/mapbox/standard',
  center: [12.0, 22.0],
  zoom: 2.2,
  pitch: 25,
  bearing: 0,
  antialias: true
});

const compassControl = new mapboxgl.NavigationControl({
  showCompass: true,
  showZoom: false,
  visualizePitch: true
});
map.addControl(compassControl, 'bottom-right');

function dockCompass() {
  const ctrl = compassControl?._container;
  if (!ctrl) return;
  const mobile = isMobileViewport();
  ctrl.style.position = 'fixed';
  ctrl.style.bottom = mobile ? '46px' : '50px';
  ctrl.style.right = '12px';
  ctrl.style.left = 'auto';
  ctrl.style.margin = '0';
  ctrl.style.zIndex = '32';
}

function syncInfoDropdownDom() {
  const body = document.getElementById('flight-info-collapsible');
  const arrow = document.getElementById('info-dropdown-arrow');
  if (body) {
    body.setAttribute('data-open', isInfoOpen ? 'true' : 'false');
    body.style.setProperty('display', isInfoOpen ? 'block' : 'none', 'important');
  }
  if (arrow) {
    arrow.textContent = isInfoOpen ? '▲' : '▼';
  }
}

function applyInfoBoxLayout() {
  const mobile = isMobileViewport();
  const hud =
    document.getElementById('flight-hud') ||
    document.getElementById('flight-info') ||
    document.getElementById('flight-card') ||
    document.getElementById('flight-callsign')?.closest('div[id]') ||
    null;

  if (hud) {
    hud.style.position = 'fixed';
    hud.style.top = '12px';
    hud.style.left = '12px';
    hud.style.right = 'auto';
    hud.style.bottom = 'auto';
    hud.style.width = mobile ? '164px' : '296px';
    hud.style.maxWidth = mobile ? 'calc(50vw - 18px)' : '320px';
    hud.style.maxHeight = mobile ? '72vh' : 'calc(100vh - 180px)';
    hud.style.overflowY = 'auto';
    hud.style.padding = mobile ? '7px 8px' : '9px 10px';
    hud.style.borderRadius = '10px';
    hud.style.zIndex = '55';
    hud.style.pointerEvents = 'auto';
    hud.style.touchAction = 'manipulation';
  }

  syncInfoDropdownDom();
}

function getEffectiveCameraValues(flight) {
  const heading = Number(flight?.heading ?? 0);
  const altMeters = Math.max(0, Number(flight?.alt ?? 0));
  const altFactor = clampVal(altMeters / MAX_3D_ALTITUDE_M, 0, 1);

  const dynamicTailZoom = TAIL_ZOOM - 1.0 - altFactor * 2.5;
  const dynamicTailPitch = 36 - altFactor * 10;

  if (cameraMode === 'free') {
    return {
      zoom: clampVal(freeCamState.zoom, 10.0, 18.5),
      bearing: normalizeBearingDeg(freeCamState.bearing),
      pitch: clampVal(freeCamState.pitch, 0, 85)
    };
  }
  if (cameraMode === 'underbody') {
    return {
      zoom: clampVal(UNDERBODY_ZOOM - 0.8 - altFactor * 2.2, 10.5, 18.5),
      bearing: normalizeBearingDeg(heading + UNDERBODY_SIDE_ANGLE_DEG),
      pitch: Math.min(UNDERBODY_PITCH, 30)
    };
  }
  return {
    zoom: clampVal(dynamicTailZoom, 10.0, 18.5),
    bearing: normalizeBearingDeg(heading + tailOffsets.dirDeltaDeg),
    pitch: clampVal(dynamicTailPitch + tailOffsets.angleDeltaDeg, 0, 85)
  };
}

function getActiveXOffsetMeters() {
  if (cameraMode === 'tail') return Number(tailOffsets.xOffsetMeters) || 0;
  if (cameraMode === 'free') return Number(freeCamState.xOffsetMeters) || 0;
  return 0;
}

function syncCameraSliderUI() {
  const panel = document.getElementById('cam-sliders-panel');
  if (!panel) return;

  const supportsSliders = show3DModel && (cameraMode === 'tail' || cameraMode === 'free');
  panel.style.display = supportsSliders ? 'flex' : 'none';
  if (!supportsSliders) return;

  const xInput = document.getElementById('cam-dist-slider');
  const dInput = document.getElementById('cam-dir-slider');
  const aInput = document.getElementById('cam-angle-slider');
  const xVal = document.getElementById('cam-dist-val');
  const dVal = document.getElementById('cam-dir-val');
  const aVal = document.getElementById('cam-angle-val');

  if (cameraMode === 'tail') {
    if (xInput) { xInput.min = '-1000'; xInput.max = '1000'; xInput.step = '10'; xInput.value = String(tailOffsets.xOffsetMeters); }
    if (dInput) { dInput.min = '-180'; dInput.max = '180'; dInput.step = '1'; dInput.value = String(tailOffsets.dirDeltaDeg); }
    if (aInput) { aInput.min = '-55'; aInput.max = '55'; aInput.step = '1'; aInput.value = String(tailOffsets.angleDeltaDeg); }
    if (xVal) xVal.textContent = `${tailOffsets.xOffsetMeters > 0 ? '+' : ''}${tailOffsets.xOffsetMeters}m X`;
    if (dVal) dVal.textContent = `${tailOffsets.dirDeltaDeg > 0 ? '+' : ''}${tailOffsets.dirDeltaDeg}°`;
    if (aVal) aVal.textContent = `${tailOffsets.angleDeltaDeg > 0 ? '+' : ''}${tailOffsets.angleDeltaDeg}°`;
  } else if (cameraMode === 'free') {
    if (xInput) { xInput.min = '-1000'; xInput.max = '1000'; xInput.step = '10'; xInput.value = String(freeCamState.xOffsetMeters); }
    if (dInput) { dInput.min = '0'; dInput.max = '360'; dInput.step = '1'; dInput.value = String(freeCamState.bearing); }
    if (aInput) { aInput.min = '0'; aInput.max = '85'; dInput.step = '1'; dInput.value = String(freeCamState.pitch); }
    if (xVal) xVal.textContent = `${freeCamState.xOffsetMeters > 0 ? '+' : ''}${freeCamState.xOffsetMeters}m X`;
    if (dVal) dVal.textContent = `${freeCamState.bearing}°`;
    if (aVal) aVal.textContent = `${freeCamState.pitch}°`;
  }
}

map.on('moveend', () => {
  if (!isProgrammaticCameraMove && selectedFlight && show3DModel && cameraMode === 'free') {
    freeCamState.zoom = Number(map.getZoom().toFixed(2));
    freeCamState.bearing = normalizeBearingDeg(map.getBearing());
    freeCamState.pitch = clampVal(Math.round(map.getPitch()), 0, 85);
    syncCameraSliderUI();
  }
});

let lastMapErrorMsg = '';
map.on('error', (e) => {
  const msg = e?.error?.message || String(e);
  if (msg.includes('mapbox-terrain-dem-v1')) return;
  if (msg !== lastMapErrorMsg) {
    lastMapErrorMsg = msg;
    console.warn('Mapbox notice:', msg);
  }
});

function createFallbackPlaneMesh() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(7.5, 44, 14),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
  );
  body.rotation.x = Math.PI / 2;
  const wings = new THREE.Mesh(
    new THREE.BoxGeometry(50, 1.4, 11),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4 })
  );
  wings.position.z = 2;
  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(2, 12, 7.5),
    new THREE.MeshStandardMaterial({ color: 0x0284c7 })
  );
  tail.position.set(0, 5, -17);
  group.add(body, wings, tail);
  return group;
}

function normalizeAndCloneTemplate(template) {
  let instance;
  try {
    instance = cloneSkinnedScene(template);
  } catch {
    instance = template.clone(true);
  }
  instance.visible = true;
  return instance;
}

function loadRawGltfTemplate(url) {
  const loader = new GLTFLoader();
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => {
        try {
          const root = gltf.scene;
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z) || 1;
          const normScale = 45 / maxDim;
          root.scale.setScalar(normScale);
          resolve(root);
        } catch {
          resolve(null);
        }
      },
      undefined,
      () => resolve(null)
    );
  });
}

async function getAircraftModelInstance(typeCode) {
  const desiredKey = resolveModelKey(typeCode);
  const candidateKeys = desiredKey === 'a320' ? ['a320'] : [desiredKey, 'a320'];

  for (const key of candidateKeys) {
    if (!modelTemplateCache.has(key)) {
      const url = MODEL_FILES[key] || MODEL_FILES.a320;
      const loaded = await loadRawGltfTemplate(url);
      modelTemplateCache.set(key, loaded);
    }
    const cachedTemplate = modelTemplateCache.get(key);
    if (cachedTemplate) {
      return normalizeAndCloneTemplate(cachedTemplate);
    }
  }

  return createFallbackPlaneMesh();
}

const plane3DLayer = {
  id: 'active-3d-plane',
  type: 'custom',
  renderingMode: '3d',
  onAdd(mapInstance, gl) {
    try {
      this.camera = new THREE.Camera();
      this.scene = new THREE.Scene();

      const light = new THREE.DirectionalLight(0xffffff, 2.2);
      light.position.set(50, 100, 80);
      this.scene.add(light, new THREE.AmbientLight(0xffffff, 0.9));

      this.planeMesh = null;
      this.activeMeshKey = '';
      this.loadToken = 0;

      this.renderer = new THREE.WebGLRenderer({
        canvas: mapInstance.getCanvas(),
        context: gl,
        antialias: true
      });
      this.renderer.autoClear = false;
    } catch (err) {
      if (!renderErrorLogged) {
        renderErrorLogged = true;
        console.warn('3D layer init notice:', err.message);
      }
    }
  },
  syncSelectedModel(flight) {
    if (!this.scene) return;
    if (!flight || !show3DModel) {
      this.loadToken += 1;
      if (this.planeMesh) {
        this.scene.remove(this.planeMesh);
        this.planeMesh = null;
      }
      this.activeMeshKey = '';
      return;
    }

    const modelKey = resolveModelKey(flight.aircraftType);
    const meshSignature = `${flight.id}:${modelKey}`;
    if (this.planeMesh && this.activeMeshKey === meshSignature) return;

    const token = ++this.loadToken;
    getAircraftModelInstance(flight.aircraftType).then((instance) => {
      if (token !== this.loadToken || !show3DModel || !selectedFlight || selectedFlight.id !== flight.id) {
        return;
      }
      if (this.planeMesh) this.scene.remove(this.planeMesh);
      this.planeMesh = instance;
      this.activeMeshKey = meshSignature;
      this.scene.add(this.planeMesh);
      map.triggerRepaint();
    });
  },
  render(gl, matrix) {
    if (!selectedFlight || !show3DModel || !this.renderer) return;
    this.syncSelectedModel(selectedFlight);
    if (!this.planeMesh) return;

    try {
      const liveState = computeFlightState(selectedFlight);
      const visualAltMeters = getVisualMeshAltitudeMeters(liveState);
      const altRatio = clampVal((liveState.alt || 0) / MAX_3D_ALTITUDE_M, 0, 1);

      const mercator = mapboxgl.MercatorCoordinate.fromLngLat(
        [liveState.lng, liveState.lat],
        visualAltMeters
      );
      const meterUnit = mercator.meterInMercatorCoordinateUnits();
      const scale = meterUnit * (38 + altRatio * 20);

      const activeModelKey =
        this.activeMeshKey?.split(':')[1] || resolveModelKey(selectedFlight.aircraftType);
      const compassYawRad = THREE.MathUtils.degToRad(
        -(selectedFlight.heading + getModelNoseOffsetDeg(activeModelKey))
      );
      const climbPitchRad =
        visualAltMeters <= 0
          ? 0
          : THREE.MathUtils.clamp(((selectedFlight.verticalRateFpm || 0) / 3000) * 0.12, -0.16, 0.16);

      const rotX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2 + climbPitchRad);
      const rotY = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 1, 0), compassYawRad);
      const orientMat = new THREE.Matrix4().multiplyMatrices(rotX, rotY);

      const xOffsetMeters = getActiveXOffsetMeters();
      const localX = new THREE.Vector3(xOffsetMeters * meterUnit, 0, 0).applyMatrix4(orientMat);

      const m = new THREE.Matrix4().fromArray(matrix);
      const l = new THREE.Matrix4()
        .makeTranslation(
          mercator.x + localX.x,
          mercator.y - localX.y,
          mercator.z + localX.z
        )
        .scale(new THREE.Vector3(scale, -scale, scale))
        .multiply(orientMat);

      this.camera.projectionMatrix = m.multiply(l);
      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      if (!renderErrorLogged) {
        renderErrorLogged = true;
        console.warn('3D render notice:', err.message);
      }
    }
  }
};

function renderSearchMatchesList() {
  const listEl = document.getElementById('search-results-list');
  if (!listEl) return;

  const hasRoute = Boolean(routeFromQuery.trim() || routeToQuery.trim());
  const hasModel = Boolean(modelFilterQuery.trim() || (modelPresetSelect && modelPresetSelect !== 'ALL'));

  if (!hasRoute && !hasModel) {
    listEl.style.display = 'none';
    listEl.innerHTML = '';
    return;
  }

  const matches = getFilteredFlights().slice(0, 8);
  listEl.style.display = 'flex';

  if (matches.length === 0) {
    listEl.innerHTML = `<div style="font-size:10px;color:#94a3b8;padding:4px 2px;">${
      isResolvingRoutes ? 'Checking routes...' : 'No matches.'
    }</div>`;
    return;
  }

  listEl.innerHTML = matches
    .map((f) => {
      const routeTag =
        f.originIcao || f.destinationIcao
          ? `${escapeHtml(f.originIcao || '?')}→${escapeHtml(f.destinationIcao || '?')}`
          : '—';
      return `
        <button
          type="button"
          data-pick-flight="${escapeHtml(f.id)}"
          style="display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%;text-align:left;padding:4px 6px;border-radius:6px;border:1px solid rgba(148,163,184,0.22);background:rgba(30,41,59,0.85);color:#f8fafc;font-size:10px;cursor:pointer;"
        >
          <span style="font-weight:700;color:#38bdf8;">${escapeHtml(f.callsign)}</span>
          <span style="color:#cbd5e1;">${escapeHtml(f.aircraftType)}</span>
          <span style="color:#94a3b8;">${routeTag}</span>
        </button>
      `;
    })
    .join('');
}

async function resolveRoutesForAirportSearch() {
  const hasRoute = Boolean(routeFromQuery.trim() || routeToQuery.trim());
  if (!hasRoute || isResolvingRoutes || flights.length === 0) return;

  const candidates = flights
    .filter((f) => f.callsign && f.callsign !== 'FLT' && !f.originIcao && !f.destinationIcao)
    .slice(0, 18);

  if (candidates.length === 0) return;
  isResolvingRoutes = true;
  renderSearchMatchesList();

  try {
    await Promise.all(
      candidates.map(async (f) => {
        const key = String(f.callsign).trim().toUpperCase();
        if (routeLookupCache.has(key)) {
          const cached = routeLookupCache.get(key);
          if (cached) applyRouteDataToFlight(f, cached);
          return;
        }
        try {
          const res = await fetch(`/api/flights?routeCallsign=${encodeURIComponent(key)}`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(4000)
          });
          if (!res.ok) return;
          const data = await res.json();
          routeLookupCache.set(key, data || null);
          if (data && (data.origin || data.destination)) {
            applyRouteDataToFlight(f, data);
          }
        } catch {
          // Ignore individual route lookup timeout
        }
      })
    );
  } finally {
    isResolvingRoutes = false;
    syncPlaneSymbolLayer();
    renderSearchMatchesList();
    updateTopRightStatus();
  }
}

function updateTopRightStatus(msg = '') {
  const statusEl = document.getElementById('tr-region-status');
  if (!statusEl) return;
  if (msg) {
    statusEl.textContent = msg;
    return;
  }
  const activeNames = REGIONS.filter((r) => activeRegionIds.has(r.id)).map((r) => r.label);
  const filtered = getFilteredFlights();
  const hasFilter = Boolean(
    routeFromQuery.trim() ||
      routeToQuery.trim() ||
      modelFilterQuery.trim() ||
      (modelPresetSelect && modelPresetSelect !== 'ALL')
  );

  const countText = hasFilter
    ? `${filtered.length}/${flights.length} shown`
    : `${flights.length} flights`;
  const pauseText = isLivePaused ? ' • PAUSED' : '';

  const sourceParts = [];
  if (activeNames.length > 0) sourceParts.push(activeNames.join(', '));
  if (customPoints.length > 0) sourceParts.push(`${customPoints.length} spot(s)`);

  if (sourceParts.length === 0 && flights.length === 0) {
    statusEl.textContent = `Pick region or tap map${pauseText}`;
  } else {
    statusEl.textContent = `${countText}${sourceParts.length ? ` • ${sourceParts.join(' + ')}` : ''}${pauseText}`;
  }
}

function setAttributesDrawerOpen(isOpen) {
  const drawer = document.getElementById('attributes-side-drawer');
  if (!drawer) return;
  drawer.style.transform = isOpen ? 'translateX(0)' : 'translateX(100%)';
}

function toggleAttributesDrawer() {
  const drawer = document.getElementById('attributes-side-drawer');
  if (!drawer) return;
  const currentlyOpen =
    drawer.style.transform === 'translateX(0px)' || drawer.style.transform === 'translateX(0)';
  setAttributesDrawerOpen(!currentlyOpen);
}

function ensureAttributesSideDrawer() {
  if (!document.getElementById('attributes-trigger-btn')) {
    const trigger = document.createElement('button');
    trigger.id = 'attributes-trigger-btn';
    trigger.type = 'button';
    trigger.textContent = 'Attributes';
    trigger.style.cssText = [
      'position:fixed',
      'bottom:12px',
      'right:12px',
      'z-index:36',
      'padding:4px 9px',
      'border-radius:6px',
      'border:1px solid rgba(148,163,184,0.28)',
      'background:rgba(15,23,42,0.88)',
      'backdrop-filter:blur(8px)',
      'color:#94a3b8',
      'font-size:10px',
      'font-weight:600',
      'font-family:system-ui,-apple-system,sans-serif',
      'cursor:pointer',
      'box-shadow:0 4px 14px rgba(0,0,0,0.3)'
    ].join(';');

    trigger.addEventListener('mouseenter', () => {
      trigger.style.color = '#38bdf8';
      trigger.style.borderColor = 'rgba(56,189,248,0.5)';
    });
    trigger.addEventListener('mouseleave', () => {
      trigger.style.color = '#94a3b8';
      trigger.style.borderColor = 'rgba(148,163,184,0.28)';
    });
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleAttributesDrawer();
    });

    document.body.appendChild(trigger);
  }

  if (!document.getElementById('attributes-side-drawer')) {
    const itemsHtml = MODEL_ATTRIBUTIONS.map(
      (item) => `
        <div style="padding:8px 10px;border-radius:8px;background:rgba(30,41,59,0.75);border:1px solid rgba(148,163,184,0.2);">
          <div style="font-size:12px;font-weight:700;color:#f8fafc;">
            <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8;text-decoration:none;">"${escapeHtml(item.title)}"</a>
            <span style="font-weight:500;color:#cbd5e1;"> by ${escapeHtml(item.creator)}</span>
          </div>
          <div style="margin-top:3px;font-size:11px;color:#94a3b8;">
            Licensed under
            <a href="${escapeHtml(item.licenseUrl)}" target="_blank" rel="noopener noreferrer" style="color:#7dd3fc;text-decoration:underline;">${escapeHtml(item.license)}</a>
          </div>
        </div>
      `
    ).join('');

    const drawer = document.createElement('aside');
    drawer.id = 'attributes-side-drawer';
    drawer.setAttribute('aria-label', 'Model Attributions');
    drawer.style.cssText = [
      'position:fixed',
      'top:0',
      'right:0',
      'height:100vh',
      'width:340px',
      'max-width:92vw',
      'z-index:50',
      'background:rgba(15,23,42,0.96)',
      'backdrop-filter:blur(12px)',
      'border-left:1px solid rgba(148,163,184,0.25)',
      'box-shadow:-12px 0 32px rgba(0,0,0,0.45)',
      'color:#f8fafc',
      'font-family:system-ui,-apple-system,sans-serif',
      'display:flex',
      'flex-direction:column',
      'transform:translateX(100%)',
      'transition:transform 0.22s ease',
      'pointer-events:auto'
    ].join(';');

    drawer.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 14px 10px;border-bottom:1px solid rgba(148,163,184,0.2);">
        <div>
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.07em;color:#38bdf8;font-weight:700;">3D Assets &amp; Licenses</div>
          <h2 style="margin:2px 0 0;font-size:15px;font-weight:700;color:#f8fafc;">Model Attributions</h2>
        </div>
        <button id="attributes-close-btn" type="button" aria-label="Close attributions" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#e2e8f0;font-size:12px;font-weight:700;cursor:pointer;">✕</button>
      </div>

      <div style="padding:10px 14px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;flex:1;">
        <p style="margin:0 0 2px;font-size:11px;color:#94a3b8;line-height:1.4;">
          Aircraft 3D models sourced from Sketchfab under Creative Commons licenses:
        </p>
        ${itemsHtml}
      </div>
    `;

    document.body.appendChild(drawer);

    document.getElementById('attributes-close-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      setAttributesDrawerOpen(false);
    });
  }
}

function applySearchBoxLayout() {
  const panel = document.getElementById('tr-region-panel');
  const body = document.getElementById('tr-search-collapsible');
  const arrow = document.getElementById('search-dropdown-arrow');
  if (!panel) return;

  const mobile = isMobileViewport();
  panel.style.top = '12px';
  panel.style.right = '12px';
  panel.style.left = 'auto';
  panel.style.width = mobile ? '156px' : '268px';
  panel.style.maxWidth = mobile ? 'calc(50vw - 18px)' : '290px';
  panel.style.maxHeight = mobile ? '70vh' : 'calc(100vh - 110px)';
  panel.style.overflowY = 'auto';
  panel.style.padding = mobile ? '7px 8px' : '9px 10px';
  panel.style.zIndex = '37';
  panel.style.touchAction = 'manipulation';

  if (body) body.style.display = isSearchOpen ? 'flex' : 'none';
  if (arrow) arrow.textContent = isSearchOpen ? '▲' : '▼';
}

function ensureTopRightRegionDropdown() {
  document.getElementById('tl-region-panel')?.remove();
  if (document.getElementById('tr-region-panel')) {
    applySearchBoxLayout();
    return;
  }

  const panel = document.createElement('div');
  panel.id = 'tr-region-panel';
  panel.style.position = 'fixed';
  panel.style.zIndex = '37';
  panel.style.borderRadius = '10px';
  panel.style.background = 'rgba(15, 23, 42, 0.92)';
  panel.style.backdropFilter = 'blur(8px)';
  panel.style.border = '1px solid rgba(148, 163, 184, 0.25)';
  panel.style.boxShadow = '0 8px 24px rgba(0, 0, 0, 0.35)';
  panel.style.color = '#f8fafc';
  panel.style.fontFamily = 'system-ui, -apple-system, sans-serif';

  const optionsHtml = REGIONS.map(
    (r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.label)}</option>`
  ).join('');

  panel.innerHTML = `
    <button id="search-dropdown-toggle" type="button" style="display:flex;align-items:center;justify-content:space-between;gap:4px;width:100%;background:transparent;border:none;padding:2px 0;color:#38bdf8;font-size:10px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;cursor:pointer;touch-action:manipulation;">
      <span>Search &amp; Region</span>
      <span id="search-dropdown-arrow" style="color:#94a3b8;font-size:10px;">${isSearchOpen ? '▲' : '▼'}</span>
    </button>

    <div id="tr-search-collapsible" style="display:${isSearchOpen ? 'flex' : 'none'};flex-direction:column;margin-top:6px;">
      <div style="display:flex;gap:3px;margin-bottom:5px;flex-wrap:wrap;">
        <button id="qol-refresh-btn" type="button" title="Refresh now (R)" style="padding:2px 5px;border-radius:5px;border:1px solid rgba(56,189,248,0.4);background:rgba(2,132,199,0.25);color:#bae6fd;font-size:9px;cursor:pointer;">Sync</button>
        <button id="qol-pause-btn" type="button" title="Pause/resume polling" style="padding:2px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#e2e8f0;font-size:9px;cursor:pointer;">Pause</button>
        <button id="tr-region-clear" type="button" style="padding:2px 5px;border-radius:5px;border:1px solid rgba(248,113,113,0.4);background:rgba(127,29,29,0.45);color:#fecaca;font-size:9px;cursor:pointer;">Clear</button>
      </div>

      <select
        id="tr-region-select"
        style="width:100%;padding:4px 6px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#f8fafc;font-size:11px;font-weight:600;cursor:pointer;outline:none;"
      >
        <option value="">-- Choose region --</option>
        ${optionsHtml}
      </select>

      <div id="tr-region-status" style="margin-top:4px;font-size:10px;color:#94a3b8;line-height:1.25;"></div>

      <div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.18);display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">
          <span style="font-size:9px;text-transform:uppercase;letter-spacing:0.05em;color:#38bdf8;font-weight:700;">Route</span>
          <button id="route-lookup-btn" type="button" style="padding:2px 5px;border-radius:4px;border:1px solid rgba(56,189,248,0.4);background:rgba(2,132,199,0.28);color:#e0f2fe;font-size:9px;cursor:pointer;">Lookup</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          <input
            id="route-from-input"
            type="text"
            placeholder="From"
            style="width:100%;box-sizing:border-box;padding:3px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#f8fafc;font-size:10px;outline:none;"
          />
          <input
            id="route-to-input"
            type="text"
            placeholder="To"
            style="width:100%;box-sizing:border-box;padding:3px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#f8fafc;font-size:10px;outline:none;"
          />
        </div>
      </div>

      <div style="margin-top:7px;padding-top:6px;border-top:1px solid rgba(148,163,184,0.18);display:flex;flex-direction:column;gap:4px;">
        <span style="font-size:9px;text-transform:uppercase;letter-spacing:0.05em;color:#38bdf8;font-weight:700;">Model Filter</span>
        <select
          id="model-preset-select"
          style="width:100%;padding:3px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#f8fafc;font-size:10px;outline:none;"
        >
          <option value="ALL">All Models</option>
          <option value="A350">Airbus A350/A380</option>
          <option value="A340">Airbus A340</option>
          <option value="B787">Boeing 787/737</option>
          <option value="B777">Boeing 777</option>
          <option value="B747">Boeing 747</option>
          <option value="A320">Airbus A320/Neo</option>
          <option value="HEAVY">All Widebodies</option>
          <option value="REGIONAL">Regional Jets</option>
          <option value="GA">Cessna / GA</option>
        </select>
        <input
          id="model-search-input"
          type="text"
          placeholder="Type (A359, B789)"
          style="width:100%;box-sizing:border-box;padding:3px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#f8fafc;font-size:10px;outline:none;"
        />
      </div>

      <div id="search-results-list" style="display:none;flex-direction:column;gap:3px;margin-top:6px;padding-top:5px;border-top:1px solid rgba(148,163,184,0.18);"></div>

      <div style="margin-top:7px;padding-top:5px;border-top:1px solid rgba(148,163,184,0.18);display:flex;align-items:center;justify-content:space-between;gap:3px;flex-wrap:wrap;">
        <button id="qol-units-btn" type="button" style="padding:2px 5px;border-radius:4px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#e2e8f0;font-size:9px;font-weight:600;cursor:pointer;">FT/KT</button>
        <button id="qol-reset-filters-btn" type="button" style="padding:2px 5px;border-radius:4px;border:1px solid rgba(148,163,184,0.3);background:#1e293b;color:#cbd5e1;font-size:9px;cursor:pointer;">Reset</button>
      </div>
    </div>
  `;

  document.body.appendChild(panel);
  applySearchBoxLayout();

  const searchToggleBtn = document.getElementById('search-dropdown-toggle');
  if (searchToggleBtn) {
    searchToggleBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    searchToggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isSearchOpen = !isSearchOpen;
      applySearchBoxLayout();
    });
  }

  const selectEl = document.getElementById('tr-region-select');
  selectEl?.addEventListener('change', (e) => {
    const regionId = e.target.value;
    if (!regionId) return;
    const region = REGIONS.find((r) => r.id === regionId);
    if (!region) return;

    activeRegionIds.add(region.id);
    map.flyTo({ center: region.center, zoom: region.zoom, duration: 850 });
    fetchPointsForSource(region.hubs, region.id, region.label);
    updateTopRightStatus();
  });

  document.getElementById('tr-region-clear')?.addEventListener('click', (e) => {
    e.stopPropagation();
    activeRegionIds.clear();
    customPoints = [];
    flights = [];
    if (selectEl) selectEl.value = '';
    clearSelectedFlight();
    syncPlaneSymbolLayer();
    renderSearchMatchesList();
    updateTopRightStatus();
  });

  document.getElementById('qol-refresh-btn')?.addEventListener('click', () => {
    refreshActiveSources(true);
  });

  document.getElementById('qol-pause-btn')?.addEventListener('click', (e) => {
    isLivePaused = !isLivePaused;
    e.currentTarget.textContent = isLivePaused ? 'Resume' : 'Pause';
    e.currentTarget.style.borderColor = isLivePaused ? '#f59e0b' : 'rgba(148,163,184,0.35)';
    updateTopRightStatus();
  });

  document.getElementById('qol-units-btn')?.addEventListener('click', (e) => {
    useMetricUnits = !useMetricUnits;
    e.currentTarget.textContent = useMetricUnits ? 'M/KMH' : 'FT/KT';
    if (selectedFlight) {
      updateFlightHud(selectedFlight, computeFlightState(selectedFlight));
    }
  });

  const applyFilterChange = () => {
    routeFromQuery = document.getElementById('route-from-input')?.value || '';
    routeToQuery = document.getElementById('route-to-input')?.value || '';
    modelFilterQuery = document.getElementById('model-search-input')?.value || '';
    modelPresetSelect = document.getElementById('model-preset-select')?.value || 'ALL';
    syncPlaneSymbolLayer();
    renderSearchMatchesList();
    updateTopRightStatus();
  };

  document.getElementById('route-from-input')?.addEventListener('input', applyFilterChange);
  document.getElementById('route-to-input')?.addEventListener('input', applyFilterChange);
  document.getElementById('model-search-input')?.addEventListener('input', applyFilterChange);
  document.getElementById('model-preset-select')?.addEventListener('change', applyFilterChange);

  document.getElementById('route-lookup-btn')?.addEventListener('click', () => {
    applyFilterChange();
    resolveRoutesForAirportSearch();
  });

  document.getElementById('qol-reset-filters-btn')?.addEventListener('click', () => {
    routeFromQuery = '';
    routeToQuery = '';
    modelFilterQuery = '';
    modelPresetSelect = 'ALL';
    const fromEl = document.getElementById('route-from-input');
    const toEl = document.getElementById('route-to-input');
    const searchEl = document.getElementById('model-search-input');
    const presetEl = document.getElementById('model-preset-select');
    if (fromEl) fromEl.value = '';
    if (toEl) toEl.value = '';
    if (searchEl) searchEl.value = '';
    if (presetEl) presetEl.value = 'ALL';
    syncPlaneSymbolLayer();
    renderSearchMatchesList();
    updateTopRightStatus();
  });

  updateTopRightStatus();
}

function syncCameraModeButtons() {
  const toggle3dBtn = document.getElementById('toggle-3d-btn');
  if (toggle3dBtn) {
    toggle3dBtn.textContent = show3DModel ? '3D: ON' : '3D: OFF';
    toggle3dBtn.style.border = show3DModel ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.35)';
    toggle3dBtn.style.background = show3DModel ? '#0284c7' : '#1e293b';
    toggle3dBtn.style.color = '#f8fafc';
  }

  const modeRow = document.getElementById('cam-mode-row');
  if (modeRow) modeRow.style.display = show3DModel ? 'flex' : 'none';

  document.querySelectorAll('[data-cam-mode]').forEach((btn) => {
    const active = btn.getAttribute('data-cam-mode') === cameraMode;
    btn.style.border = active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.3)';
    btn.style.background = active ? '#0284c7' : '#1e293b';
    btn.style.color = '#f8fafc';
  });
}

function handleCameraSliderChange(e) {
  const input = e.target instanceof HTMLInputElement ? e.target : null;
  if (!input || !selectedFlight || !show3DModel) return;

  const val = Number(input.value);
  if (!Number.isFinite(val)) return;

  if (cameraMode === 'tail') {
    if (input.id === 'cam-dist-slider') tailOffsets.xOffsetMeters = clampVal(Math.round(val), -1000, 1000);
    if (input.id === 'cam-dir-slider') tailOffsets.dirDeltaDeg = normalizeSignedAngleDeg(val);
    if (input.id === 'cam-angle-slider') tailOffsets.angleDeltaDeg = clampVal(Math.round(val), -55, 55);
  } else if (cameraMode === 'free') {
    if (input.id === 'cam-dist-slider') freeCamState.xOffsetMeters = clampVal(Math.round(val), -1000, 1000);
    if (input.id === 'cam-dir-slider') freeCamState.bearing = normalizeBearingDeg(val);
    if (input.id === 'cam-angle-slider') freeCamState.pitch = clampVal(Math.round(val), 0, 85);
  }

  syncCameraSliderUI();
  updateAircraftCamera(selectedFlight, computeFlightState(selectedFlight), true);
  map.triggerRepaint();
}

document.addEventListener('input', handleCameraSliderChange);

document.addEventListener(
  'click',
  (e) => {
    if (!(e.target instanceof Element)) return;

    const toggleBtn = e.target.closest('#info-dropdown-toggle');
    if (toggleBtn) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      isInfoOpen = !isInfoOpen;
      syncInfoDropdownDom();
      return;
    }

    const pickBtn = e.target.closest('[data-pick-flight]');
    if (pickBtn) {
      const targetId = pickBtn.getAttribute('data-pick-flight');
      const found = flights.find((f) => f.id === targetId);
      if (found) {
        selectFlight(found);
        map.flyTo({ center: [found.lng, found.lat], zoom: Math.max(map.getZoom(), 6.5), duration: 700 });
      }
      return;
    }

    const target = e.target.closest('#toggle-3d-btn, [data-cam-mode], #cam-reset-btn');
    if (!target || !selectedFlight) return;

    if (target.id === 'toggle-3d-btn') {
      show3DModel = !show3DModel;
      if (show3DModel) {
        cameraMode = 'tail';
        tailOffsets.xOffsetMeters = 0;
        tailOffsets.dirDeltaDeg = 0;
        tailOffsets.angleDeltaDeg = 0;
        plane3DLayer.syncSelectedModel(selectedFlight);
        updateAircraftCamera(selectedFlight, computeFlightState(selectedFlight), true);
      } else {
        plane3DLayer.syncSelectedModel(null);
      }
      syncCameraModeButtons();
      syncCameraSliderUI();
      map.triggerRepaint();
      return;
    }

    if (target.id === 'cam-reset-btn') {
      if (cameraMode === 'tail') {
        tailOffsets.xOffsetMeters = 0;
        tailOffsets.dirDeltaDeg = 0;
        tailOffsets.angleDeltaDeg = 0;
      } else if (cameraMode === 'free') {
        freeCamState.xOffsetMeters = 0;
        freeCamState.zoom = TAIL_ZOOM;
        freeCamState.bearing = normalizeBearingDeg(selectedFlight.heading);
        freeCamState.pitch = 45;
      }
      syncCameraSliderUI();
      updateAircraftCamera(selectedFlight, computeFlightState(selectedFlight), true);
      map.triggerRepaint();
      return;
    }

    const mode = target.getAttribute('data-cam-mode');
    if (!mode || !show3DModel) return;

    cameraMode = mode;
    if (mode === 'free') {
      freeCamState.zoom = clampVal(Number(map.getZoom().toFixed(1)) || 14.8, 11.5, 18.0);
      freeCamState.bearing = normalizeBearingDeg(map.getBearing());
      freeCamState.pitch = clampVal(Math.round(map.getPitch()), 0, 85);
    }
    syncCameraModeButtons();
    syncCameraSliderUI();
    updateAircraftCamera(selectedFlight, computeFlightState(selectedFlight), true);
    map.triggerRepaint();
  },
  true
);

window.addEventListener('resize', () => {
  applyInfoBoxLayout();
  applySearchBoxLayout();
  dockCompass();
  const wrapper = document.getElementById('cam-controls-wrapper');
  if (wrapper) {
    wrapper.style.width = isMobileViewport() ? '176px' : '236px';
  }
});

document.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName?.toLowerCase();
  const isTyping = activeTag === 'input' || activeTag === 'select' || activeTag === 'textarea';

  if (e.key === '/' && !isTyping) {
    e.preventDefault();
    isSearchOpen = true;
    applySearchBoxLayout();
    document.getElementById('route-from-input')?.focus();
  } else if (e.key === 'Escape') {
    setAttributesDrawerOpen(false);
    if (selectedFlight) clearSelectedFlight();
  } else if ((e.key === 'r' || e.key === 'R') && !isTyping) {
    refreshActiveSources(true);
  } else if (e.key === '3' && !isTyping && selectedFlight) {
    document.getElementById('toggle-3d-btn')?.click();
  }
});

function ensureBottomLeft3DBox() {
  let wrapper = document.getElementById('cam-controls-wrapper');
  if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.id = 'cam-controls-wrapper';
    wrapper.style.cssText = [
      'position:fixed',
      'bottom:12px',
      'left:12px',
      'z-index:36',
      'padding:7px 8px',
      'border-radius:10px',
      'background:rgba(15,23,42,0.92)',
      'backdrop-filter:blur(8px)',
      'border:1px solid rgba(148,163,184,0.25)',
      'box-shadow:0 8px 24px rgba(0,0,0,0.35)',
      'display:flex',
      'flex-direction:column',
      'gap:6px',
      'color:#f8fafc',
      'font-family:system-ui,-apple-system,sans-serif',
      'pointer-events:auto'
    ].join(';');

    wrapper.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;color:#38bdf8;font-weight:700;">3D View</span>
        <button id="toggle-3d-btn" type="button" style="padding:2px 7px;border-radius:5px;font-size:10px;font-weight:700;cursor:pointer;">3D: OFF</button>
      </div>

      <div id="cam-mode-row" style="display:none;align-items:center;justify-content:space-between;gap:3px;padding-top:4px;border-top:1px solid rgba(148,163,184,0.16);flex-wrap:wrap;">
        <button data-cam-mode="tail" type="button" style="padding:2px 6px;border-radius:5px;font-size:9px;font-weight:700;cursor:pointer;">Tail</button>
        <button data-cam-mode="free" type="button" style="padding:2px 6px;border-radius:5px;font-size:9px;font-weight:700;cursor:pointer;">Free</button>
        <button data-cam-mode="underbody" type="button" style="padding:2px 6px;border-radius:5px;font-size:9px;font-weight:700;cursor:pointer;">Under</button>
      </div>

      <div id="cam-sliders-panel" style="display:none;flex-direction:column;gap:4px;padding-top:4px;border-top:1px solid rgba(148,163,184,0.16);">
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#cbd5e1;">
          <label for="cam-dist-slider">Distance</label>
          <span id="cam-dist-val" style="color:#38bdf8;font-weight:700;">0m X</span>
        </div>
        <input id="cam-dist-slider" type="range" style="width:100%;accent-color:#38bdf8;cursor:pointer;height:4px;" />

        <div style="display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#cbd5e1;">
          <label for="cam-dir-slider">Direction</label>
          <span id="cam-dir-val" style="color:#38bdf8;font-weight:700;">0°</span>
        </div>
        <input id="cam-dir-slider" type="range" style="width:100%;accent-color:#38bdf8;cursor:pointer;height:4px;" />

        <div style="display:flex;align-items:center;justify-content:space-between;font-size:9px;color:#cbd5e1;">
          <label for="cam-angle-slider">Angle</label>
          <span id="cam-angle-val" style="color:#38bdf8;font-weight:700;">0°</span>
        </div>
        <input id="cam-angle-slider" type="range" style="width:100%;accent-color:#38bdf8;cursor:pointer;height:4px;" />

        <div style="display:flex;justify-content:flex-end;">
          <button id="cam-reset-btn" type="button" style="padding:2px 6px;border-radius:4px;border:1px solid rgba(148,163,184,0.35);background:#1e293b;color:#e2e8f0;font-size:9px;font-weight:600;cursor:pointer;">Reset</button>
        </div>
      </div>
    `;
    document.body.appendChild(wrapper);
  }

  wrapper.style.display = selectedFlight ? 'flex' : 'none';
  wrapper.style.width = isMobileViewport() ? '176px' : '236px';
  syncCameraModeButtons();
  syncCameraSliderUI();
}

function updateFlightHud(flight, currentState) {
  applyInfoBoxLayout();
  ensureBottomLeft3DBox();
  dockCompass();

  const visualAltMeters = getVisualMeshAltitudeMeters(currentState);
  const vRate = flight.verticalRateFpm || 0;
  const vRateLabel =
    currentState.alt <= GROUND_THRESHOLD_M
      ? 'Ground'
      : vRate > 0
        ? `+${vRate} fpm`
        : vRate < 0
          ? `${vRate} fpm`
          : '0 fpm';
  const routeInfo = getFlightProgressAndRoute(flight, currentState);
  const acDetails = resolveAircraftDetails(flight.aircraftType, flight.model);
  const modelKey = resolveModelKey(flight.aircraftType);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) {
    callsignEl.textContent = `${flight.callsign} • ${acDetails.code}`;
  }

  if (detailsEl) {
    const hudParent = detailsEl.parentElement || detailsEl;
    if (!document.getElementById('info-dropdown-toggle')) {
      const headerBtn = document.createElement('button');
      headerBtn.id = 'info-dropdown-toggle';
      headerBtn.type = 'button';
      headerBtn.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;width:100%;background:rgba(30,41,59,0.92);border:1px solid rgba(56,189,248,0.4);border-radius:6px;padding:6px 8px;margin-bottom:4px;color:#38bdf8;font-size:10px;text-transform:uppercase;letter-spacing:0.05em;font-weight:700;cursor:pointer;touch-action:manipulation;position:relative;z-index:56;pointer-events:auto;';
      headerBtn.innerHTML = `<span>Aircraft Info</span><span id="info-dropdown-arrow" style="color:#e2e8f0;font-size:11px;">${isInfoOpen ? '▲' : '▼'}</span>`;
      hudParent.insertBefore(headerBtn, hudParent.firstChild);
    }

    let collapsibleWrap = document.getElementById('flight-info-collapsible');
    if (!collapsibleWrap) {
      collapsibleWrap = document.createElement('div');
      collapsibleWrap.id = 'flight-info-collapsible';
      detailsEl.parentNode?.insertBefore(collapsibleWrap, detailsEl.nextSibling);
      collapsibleWrap.appendChild(detailsEl);
    }

    let telemetryBox = document.getElementById('flight-telemetry-body');
    if (!telemetryBox) {
      telemetryBox = document.createElement('div');
      telemetryBox.id = 'flight-telemetry-body';
      detailsEl.innerHTML = '';
      detailsEl.appendChild(telemetryBox);
    }

    telemetryBox.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:5px;margin-top:4px;font-size:10px;line-height:1.35;">
        <div style="padding:5px 6px;border-radius:7px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.22);">
          <div style="color:#94a3b8;font-size:9px;">From: <b style="color:#f8fafc;">${escapeHtml(routeInfo.originLabel)}</b> (${escapeHtml(routeInfo.departureLabel)})</div>
          <div style="color:#94a3b8;font-size:9px;margin-top:2px;">To: <b style="color:#f8fafc;">${escapeHtml(routeInfo.destinationLabel)}</b> (${escapeHtml(routeInfo.etaLabel)})</div>
          <div style="display:flex;align-items:center;gap:5px;margin-top:4px;">
            <div style="flex:1;height:5px;border-radius:999px;background:rgba(51,65,85,0.9);overflow:hidden;">
              <div style="width:${routeInfo.progressPct}%;height:100%;background:linear-gradient(90deg,#38bdf8,#22d3ee);border-radius:999px;"></div>
            </div>
            <span style="font-weight:700;color:#38bdf8;">${routeInfo.progressPct}%</span>
          </div>
          <div style="margin-top:3px;color:#94a3b8;font-size:9px;">ETA: ${escapeHtml(routeInfo.remainingLabel)} • ${escapeHtml(routeInfo.distanceLabel)}</div>
        </div>

        <div style="padding:5px 6px;border-radius:7px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.22);">
          <div><b>Model:</b> ${escapeHtml(acDetails.maker)} ${escapeHtml(acDetails.model)}</div>
          <div><b>Mesh:</b> ${escapeHtml(modelKey)}.glb • <b>Reg:</b> ${escapeHtml(flight.reg)}</div>
          <div><b>ICAO:</b> ${escapeHtml(flight.hex)} • <b>Sqk:</b> ${escapeHtml(flight.squawk)}</div>
          <div><b>Alt:</b> ${escapeHtml(formatAltitudePair(currentState.alt))}${show3DModel ? ` • <b>3D H:</b> ${visualAltMeters}m` : ''}</div>
          <div><b>V/S:</b> ${escapeHtml(vRateLabel)} • <b>Spd:</b> ${escapeHtml(formatSpeedLabel(flight.speedKnots))} • <b>Hdg:</b> ${flight.heading}°</div>
        </div>
      </div>
    `;

    syncInfoDropdownDom();
  }

  if (atcBtn) {
    atcBtn.href = `https://www.liveatc.net/search/?icao=${flight.hex}`;
    atcBtn.classList.remove('hidden');
  }
  if (clearBtn) {
    clearBtn.classList.remove('hidden');
  }
}

function applyRouteDataToFlight(flight, data) {
  if (!flight || !data) return;
  if (data.origin) flight.originIcao = String(data.origin).trim().toUpperCase();
  if (data.destination) flight.destinationIcao = String(data.destination).trim().toUpperCase();
  if (data.originName) flight.originName = data.originName;
  if (data.destinationName) flight.destinationName = data.destinationName;
  if (Array.isArray(data.originCoords) && data.originCoords.length === 2) {
    flight.fromCoords = data.originCoords;
  }
  if (Array.isArray(data.destinationCoords) && data.destinationCoords.length === 2) {
    flight.toCoords = data.destinationCoords;
  }
}

async function hydrateRouteForSelectedFlight(flight) {
  const lookupKey = String(flight?.callsign || '').trim().toUpperCase();
  if (!flight || !lookupKey || lookupKey === 'FLT') return;

  if (routeLookupCache.has(lookupKey)) {
    const cached = routeLookupCache.get(lookupKey);
    if (cached && selectedFlight?.id === flight.id) {
      applyRouteDataToFlight(selectedFlight, cached);
      const listItem = flights.find((f) => f.id === flight.id);
      if (listItem) applyRouteDataToFlight(listItem, cached);
      syncFlightPathsLayer();
      updateFlightHud(selectedFlight, computeFlightState(selectedFlight));
    }
    return;
  }

  try {
    const res = await fetch(
      `/api/flights?routeCallsign=${encodeURIComponent(lookupKey)}`,
      { cache: 'no-store', signal: AbortSignal.timeout(4500) }
    );
    if (!res.ok) return;
    const data = await res.json();
    routeLookupCache.set(lookupKey, data || null);

    if (data && (data.origin || data.destination) && selectedFlight?.id === flight.id) {
      applyRouteDataToFlight(selectedFlight, data);
      const listItem = flights.find((f) => f.id === flight.id);
      if (listItem) applyRouteDataToFlight(listItem, data);
      syncFlightPathsLayer();
      updateFlightHud(selectedFlight, computeFlightState(selectedFlight));
    }
  } catch {
    // Keep Unknown Origin / Unknown Destination if no route record is returned
  }
}

function updateAircraftCamera(flight, liveState, force = false) {
  if (!flight || !show3DModel) return;

  const now = performance.now();
  if (!force && now - lastCamUpdateMs < 50) return;
  lastCamUpdateMs = now;

  const visualAltMeters = getVisualMeshAltitudeMeters(liveState);
  const camVals = getEffectiveCameraValues({ ...flight, alt: liveState.alt });

  let targetLng = liveState.lng;
  let targetLat = liveState.lat;
  if (cameraMode === 'tail') {
    const backBearing = ((Number(flight.heading ?? 0) + tailOffsets.dirDeltaDeg + 180) % 360 + 360) % 360;
    const backPt = destinationPoint(liveState.lat, liveState.lng, backBearing, 65);
    targetLng = backPt.lng;
    targetLat = backPt.lat;
  }

  isProgrammaticCameraMove = true;
  try {
    const jumpOpts = {
      center: [targetLng, targetLat],
      zoom: camVals.zoom,
      pitch: camVals.pitch,
      bearing: camVals.bearing
    };
    if (typeof map.setElevation === 'function') {
      map.setElevation(visualAltMeters);
    } else if ('elevation' in map) {
      jumpOpts.elevation = visualAltMeters;
    }
    map.jumpTo(jumpOpts);
  } finally {
    queueMicrotask(() => {
      isProgrammaticCameraMove = false;
    });
  }
}

function selectFlight(flight) {
  hoverTooltip.style.display = 'none';
  const liveState = computeFlightState(flight);
  selectedFlight = {
    ...flight,
    lng: liveState.lng,
    lat: liveState.lat,
    alt: liveState.alt
  };
  show3DModel = false;
  cameraMode = 'tail';
  tailOffsets.xOffsetMeters = 0;
  tailOffsets.dirDeltaDeg = 0;
  tailOffsets.angleDeltaDeg = 0;
  plane3DLayer.syncSelectedModel(null);

  if (isMobileViewport()) {
    isInfoOpen = true;
    isSearchOpen = false;
    applySearchBoxLayout();
  }

  syncPlaneSymbolLayer();
  syncFlightPathsLayer();
  updateFlightHud(selectedFlight, liveState);
  hydrateRouteForSelectedFlight(selectedFlight);
}

function clearSelectedFlight() {
  selectedFlight = null;
  show3DModel = false;
  cameraMode = 'tail';
  plane3DLayer.syncSelectedModel(null);
  const wrapper = document.getElementById('cam-controls-wrapper');
  if (wrapper) wrapper.style.display = 'none';
  syncPlaneSymbolLayer();
  syncFlightPathsLayer();

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) callsignEl.textContent = 'SkyRadar 3D';
  if (detailsEl) detailsEl.textContent = 'Tap a plane icon to inspect flight info.';
  if (atcBtn) atcBtn.classList.add('hidden');
  if (clearBtn) clearBtn.classList.add('hidden');
  applyInfoBoxLayout();
  dockCompass();
}

const clearBtnEl = document.getElementById('clear-3d-btn');
if (clearBtnEl) {
  clearBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    clearSelectedFlight();
  });
}

function stepLiveMotion(nowMs) {
  if (!styleReady) {
    requestAnimationFrame(stepLiveMotion);
    return;
  }

  if (!isLivePaused) {
    flights.forEach((flight) => {
      const state = computeFlightState(flight);
      flight.lng = state.lng;
      flight.lat = state.lat;
      flight.alt = state.alt;
    });
  }

  if (nowMs - lastGeoJsonSyncMs >= 150) {
    lastGeoJsonSyncMs = nowMs;
    syncPlaneSymbolLayer();
  }

  if (selectedFlight) {
    const updated = flights.find((f) => f.id === selectedFlight.id) || selectedFlight;
    const state = isLivePaused
      ? { lng: updated.lng, lat: updated.lat, alt: updated.alt }
      : computeFlightState(updated);
    selectedFlight = {
      ...updated,
      lng: state.lng,
      lat: state.lat,
      alt: state.alt
    };

    if (show3DModel) {
      updateAircraftCamera(selectedFlight, state, false);
    }

    if (nowMs - lastHudTickMs > 1000) {
      lastHudTickMs = nowMs;
      syncFlightPathsLayer();
      updateFlightHud(selectedFlight, state);
    }
  }

  requestAnimationFrame(stepLiveMotion);
}

function mergeFlightsData(incomingFlights, fetchedAtMs = Date.now(), regionId = 'custom') {
  if (!Array.isArray(incomingFlights) || incomingFlights.length === 0) return;

  const normalized = incomingFlights
    .map((raw) => normalizeFlight(raw, fetchedAtMs, regionId))
    .filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat));

  if (normalized.length === 0) return;

  const byId = new Map();
  flights.forEach((f) => byId.set(f.id, f));
  normalized.forEach((f) => {
    const existing = byId.get(f.id);
    if (existing) {
      f.originIcao = existing.originIcao || f.originIcao;
      f.destinationIcao = existing.destinationIcao || f.destinationIcao;
      f.originName = existing.originName || f.originName;
      f.destinationName = existing.destinationName || f.destinationName;
      f.fromCoords = existing.fromCoords || f.fromCoords;
      f.toCoords = existing.toCoords || f.toCoords;
      f.regionId = existing.regionId || f.regionId;
    }
    byId.set(f.id, f);
  });

  let merged = Array.from(byId.values());
  if (merged.length > MAX_LIVE_FLIGHTS) {
    const selectedId = selectedFlight?.id;
    const selectedItem = selectedId ? byId.get(selectedId) : null;
    merged = merged.slice(merged.length - MAX_LIVE_FLIGHTS);
    if (selectedItem && !merged.some((f) => f.id === selectedId)) {
      merged[merged.length - 1] = selectedItem;
    }
  }

  flights = merged;
  syncPlaneSymbolLayer();
  renderSearchMatchesList();
  updateTopRightStatus();

  if (selectedFlight) {
    const updatedSelected = flights.find((f) => f.id === selectedFlight.id);
    if (updatedSelected) {
      const state = computeFlightState(updatedSelected);
      selectedFlight = {
        ...updatedSelected,
        lng: state.lng,
        lat: state.lat,
        alt: state.alt
      };
      updateFlightHud(selectedFlight, state);
    }
    syncFlightPathsLayer();
  }
}

async function fetchSinglePoint(pt) {
  const params = new URLSearchParams({
    lat: Number(pt.lat).toFixed(3),
    lon: Number(pt.lon).toFixed(3),
    dist: String(pt.dist || 250)
  });
  const res = await fetch(`/api/flights?${params.toString()}`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(9500)
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.ac) ? data.ac : [];
}

async function fetchPointsForSource(points, regionId, labelText) {
  if (!styleReady || isFetching || !Array.isArray(points) || points.length === 0) return;
  isFetching = true;
  updateTopRightStatus(`Loading ${labelText}...`);

  try {
    const results = await Promise.all(
      points.map((pt) => fetchSinglePoint(pt).catch(() => []))
    );
    const collected = results.flat();

    if (collected.length > 0) {
      mergeFlightsData(collected, Date.now(), regionId);
    } else {
      updateTopRightStatus(`No flights for ${labelText}`);
    }
  } catch (err) {
    console.warn('Region/point fetch failed:', err.message);
    updateTopRightStatus(`Error loading ${labelText}`);
  } finally {
    isFetching = false;
  }
}

async function refreshActiveSources(force = false) {
  if (!styleReady || isFetching) return;
  if (isLivePaused && !force) return;

  const activePoints = [];
  REGIONS.forEach((region) => {
    if (activeRegionIds.has(region.id)) {
      region.hubs.forEach((pt) => activePoints.push({ pt, regionId: region.id }));
    }
  });
  customPoints.slice(-4).forEach((pt) => {
    activePoints.push({ pt, regionId: 'custom' });
  });

  if (activePoints.length === 0) return;

  isFetching = true;
  if (force) updateTopRightStatus('Syncing...');
  try {
    for (const item of activePoints) {
      const ac = await fetchSinglePoint(item.pt).catch(() => []);
      if (ac.length > 0) {
        mergeFlightsData(ac, Date.now(), item.regionId);
      }
    }
  } finally {
    isFetching = false;
    updateTopRightStatus();
  }
}

map.on('click', (e) => {
  if (!styleReady) return;

  const planeFeatures = map.queryRenderedFeatures(e.point, {
    layers: ['live-planes-layer']
  });
  if (planeFeatures && planeFeatures.length > 0) {
    const id = planeFeatures[0]?.properties?.id;
    const found = flights.find((f) => f.id === id);
    if (found) {
      selectFlight(found);
      return;
    }
  }

  const { lng, lat } = e.lngLat;
  const distNm = map.getZoom() > 6 ? 150 : 250;
  const label = `${lat.toFixed(1)}°, ${lng.toFixed(1)}°`;
  const exists = customPoints.some((p) => haversineMeters(p.lat, p.lon, lat, lng) < 120000);
  if (!exists) {
    customPoints.push({ lat, lon: lng, dist: distNm, label });
  }
  fetchPointsForSource([{ lat, lon: lng, dist: distNm }], 'custom', label);
});

map.on('style.load', () => {
  styleReady = true;
  ensureTopRightRegionDropdown();
  ensureAttributesSideDrawer();
  ensureBottomLeft3DBox();
  applyInfoBoxLayout();
  dockCompass();

  const planeImg = createPlaneSilhouetteImageData(64);
  if (!map.hasImage('fr24-plane-icon')) {
    map.addImage('fr24-plane-icon', planeImg);
  }

  if (!map.getSource('flight-paths-source')) {
    map.addSource('flight-paths-source', {
      type: 'geojson',
      data: buildRouteGeoJSON(selectedFlight)
    });
  }

  if (!map.getLayer('flight-path-covered-layer')) {
    map.addLayer({
      id: 'flight-path-covered-layer',
      type: 'line',
      source: 'flight-paths-source',
      filter: ['==', ['get', 'segment'], 'covered'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#38bdf8', 'line-width': 4, 'line-opacity': 0.96 }
    });
  }

  if (!map.getLayer('flight-path-remaining-layer')) {
    map.addLayer({
      id: 'flight-path-remaining-layer',
      type: 'line',
      source: 'flight-paths-source',
      filter: ['==', ['get', 'segment'], 'remaining'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#7dd3fc', 'line-width': 3.5, 'line-opacity': 0.85, 'line-dasharray': [2.5, 2.5] }
    });
  }

  if (!map.getSource('live-planes-source')) {
    map.addSource('live-planes-source', {
      type: 'geojson',
      data: buildFlightsGeoJSON()
    });
  }

  if (!map.getLayer('live-planes-layer')) {
    map.addLayer({
      id: 'live-planes-layer',
      type: 'symbol',
      source: 'live-planes-source',
      layout: {
        'icon-image': 'fr24-plane-icon',
        'icon-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          2, 0.36,
          6, 0.56,
          11, 0.85
        ],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true
      },
      paint: {
        'icon-opacity': [
          'case',
          ['==', ['get', 'matched'], 1],
          1.0,
          0.2
        ]
      }
    });

    map.on('mousemove', 'live-planes-layer', (e) => {
      map.getCanvas().style.cursor = 'pointer';
      const feat = e.features?.[0];
      const props = feat?.properties;
      if (!props) return;
      hoverTooltip.style.display = 'block';
      hoverTooltip.style.left = `${e.point.x + 14}px`;
      hoverTooltip.style.top = `${e.point.y - 10}px`;
      const altText = formatAltitudePair(props.altM).split(' ')[0] + (useMetricUnits ? 'm' : ' ft');
      const spdText = formatSpeedLabel(props.speedKt);
      hoverTooltip.textContent = `${props.callsign} (${props.modelCode || ''}) • ${altText} • ${spdText}`;
    });

    map.on('mouseleave', 'live-planes-layer', () => {
      map.getCanvas().style.cursor = '';
      hoverTooltip.style.display = 'none';
    });
  }

  if (!map.getLayer('active-3d-plane')) {
    map.addLayer(plane3DLayer);
  }

  syncPlaneSymbolLayer();
  syncFlightPathsLayer();

  if (!livePollTimer) {
    livePollTimer = setInterval(() => refreshActiveSources(false), LIVE_POLL_INTERVAL_MS);
  }
});

requestAnimationFrame(stepLiveMotion);