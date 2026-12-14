import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const mapboxgl = window.mapboxgl;
if (!mapboxgl) {
  console.error('Mapbox GL JS is not loaded. Include mapbox-gl.js in index.html.');
}

mapboxgl.accessToken = window.MAPBOX_TOKEN || '';
if (!mapboxgl.accessToken) {
  console.error('window.MAPBOX_TOKEN is empty. Check config.js.');
}

// Adjust by 0, 90, -90, or 180 if your a320.glb nose points along a different local axis
const MODEL_NOSE_OFFSET_DEG = -90;

// Shared airport lookup table so flights only need ICAO/IATA codes
const AIRPORTS = {
  DNAA: { code: 'DNAA', name: 'Abuja', coords: [7.263, 9.007] },
  DNMM: { code: 'DNMM', name: 'Lagos', coords: [3.321, 6.577] },
  HAAB: { code: 'HAAB', name: 'Addis Ababa', coords: [38.799, 8.978] },
  OTHH: { code: 'OTHH', name: 'Doha', coords: [51.608, 25.273] },
  EGLL: { code: 'EGLL', name: 'London Heathrow', coords: [-0.461, 51.470] },
  KJFK: { code: 'KJFK', name: 'New York JFK', coords: [-73.778, 40.641] },
  KMIA: { code: 'KMIA', name: 'Miami', coords: [-80.290, 25.796] },
  OMDB: { code: 'OMDB', name: 'Dubai', coords: [55.365, 25.253] },
  OBBI: { code: 'OBBI', name: 'Bahrain', coords: [50.634, 26.271] }
};

const rawSampleFlights = [
  { id: 'eth687', callsign: 'ETH687', airline: 'Ethiopian Airlines', lng: 7.263, lat: 9.007, alt: 1800, lowAlt: 120, heading: 35, fromCode: 'HAAB', toCode: 'DNAA', airport: 'DNAA' },
  { id: 'baw83', callsign: 'BAW83', airline: 'British Airways', lng: 7.310, lat: 9.055, alt: 2600, lowAlt: 140, heading: 215, fromCode: 'EGLL', toCode: 'DNAA', airport: 'DNAA' },
  { id: 'apk7102', callsign: 'APK7102', airline: 'Air Peace', lng: 3.321, lat: 6.577, alt: 2100, lowAlt: 110, heading: 185, fromCode: 'DNAA', toCode: 'DNMM', airport: 'DNMM' },
  { id: 'qtr1405', callsign: 'QTR1405', airline: 'Qatar Airways', lng: 3.390, lat: 6.640, alt: 3400, lowAlt: 150, heading: 260, fromCode: 'OTHH', toCode: 'DNMM', airport: 'DNMM' },
  { id: 'baw117', callsign: 'BAW117', airline: 'British Airways', lng: -0.461, lat: 51.470, alt: 1900, lowAlt: 115, heading: 270, fromCode: 'KJFK', toCode: 'EGLL', airport: 'EGLL' },
  { id: 'vir3', callsign: 'VIR3', airline: 'Virgin Atlantic', lng: -0.380, lat: 51.485, alt: 2800, lowAlt: 135, heading: 90, fromCode: 'EGLL', toCode: 'KJFK', airport: 'EGLL' },
  { id: 'uae7', callsign: 'UAE7', airline: 'Emirates', lng: -0.540, lat: 51.455, alt: 3600, lowAlt: 155, heading: 110, fromCode: 'OMDB', toCode: 'EGLL', airport: 'EGLL' },
  { id: 'dal1', callsign: 'DAL1', airline: 'Delta Air Lines', lng: -73.778, lat: 40.641, alt: 2200, lowAlt: 125, heading: 40, fromCode: 'EGLL', toCode: 'KJFK', airport: 'KJFK' },
  { id: 'aal100', callsign: 'AAL100', airline: 'American Airlines', lng: -73.840, lat: 40.610, alt: 3100, lowAlt: 145, heading: 220, fromCode: 'KJFK', toCode: 'EGLL', airport: 'KJFK' },
  { id: 'jbu502', callsign: 'JBU502', airline: 'JetBlue', lng: -73.720, lat: 40.680, alt: 1700, lowAlt: 105, heading: 310, fromCode: 'KMIA', toCode: 'KJFK', airport: 'KJFK' },
  { id: 'uae201', callsign: 'UAE201', airline: 'Emirates', lng: 55.365, lat: 25.253, alt: 2400, lowAlt: 120, heading: 300, fromCode: 'KJFK', toCode: 'OMDB', airport: 'OMDB' },
  { id: 'uae785', callsign: 'UAE785', airline: 'Emirates', lng: 55.430, lat: 25.210, alt: 3500, lowAlt: 150, heading: 120, fromCode: 'OMDB', toCode: 'DNMM', airport: 'OMDB' },
  { id: 'fdb441', callsign: 'FDB441', airline: 'flydubai', lng: 55.290, lat: 25.290, alt: 1600, lowAlt: 100, heading: 145, fromCode: 'OMDB', toCode: 'OBBI', airport: 'OMDB' }
];

function formatAirportLabel(code) {
  if (!code) return 'Unknown';
  const info = AIRPORTS[code];
  return info ? `${info.code} (${info.name})` : code;
}

function normalizeFlight(raw) {
  const fromCode = raw.fromCode || raw.estDepartureAirport || null;
  const toCode = raw.toCode || raw.estArrivalAirport || raw.airport || null;

  const fromAirport = fromCode ? AIRPORTS[fromCode] : null;
  const toAirport = toCode ? AIRPORTS[toCode] : null;

  const lng = Number(raw.lng ?? raw.longitude);
  const lat = Number(raw.lat ?? raw.latitude);
  const alt = Number(raw.alt ?? raw.baro_altitude ?? 2000);
  const heading = Number(raw.heading ?? raw.true_track ?? 0);

  return {
    id: String(raw.id || raw.icao24 || raw.callsign || `${lng}_${lat}`),
    callsign: String(raw.callsign || raw.icao24 || 'FLT').trim(),
    airline: raw.airline || 'Live / Scheduled Traffic',
    from: formatAirportLabel(fromCode),
    fromCoords: raw.fromCoords || (fromAirport ? fromAirport.coords : null),
    to: formatAirportLabel(toCode),
    toCoords: raw.toCoords || (toAirport ? toAirport.coords : null),
    lng,
    lat,
    alt: Number.isFinite(alt) ? Math.round(alt) : 2000,
    lowAlt: Number(raw.lowAlt ?? 120),
    heading: Number.isFinite(heading) ? Math.round(heading) : 0,
    airport: toCode || fromCode || 'N/A'
  };
}

let flights = rawSampleFlights.map(normalizeFlight);
let selectedFlight = null;
let cameraAnimFrame = null;
let loadedGlbTemplate = null;
let renderErrorLogged = false;
const markerElementsById = new Map();

function getPlaneRenderAlt(flight) {
  return flight.lowAlt ?? 120;
}

function updateMarkerVisibility(activeId) {
  markerElementsById.forEach((el, id) => {
    el.style.opacity = activeId === id ? '0' : '1';
    el.style.pointerEvents = activeId === id ? 'none' : 'auto';
  });
}

function buildRouteFeature(flight) {
  if (!flight || (!flight.fromCoords && !flight.toCoords)) return null;

  const current = [flight.lng, flight.lat];
  const start = flight.fromCoords || current;
  const end = flight.toCoords || current;

  const steps = 24;
  const coords = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const midLng = (start[0] + end[0]) / 2;
    const midLat = (start[1] + end[1]) / 2;
    const arcLift = Math.sin(t * Math.PI) * 1.4;

    const inv = 1 - t;
    const lng = inv * inv * start[0] + 2 * inv * t * midLng + t * t * end[0];
    const lat = inv * inv * start[1] + 2 * inv * t * midLat + t * t * end[1] + arcLift;
    coords.push([lng, lat]);
  }

  coords.splice(Math.floor(steps / 2), 0, current);

  return {
    type: 'Feature',
    properties: {
      id: flight.id
    },
    geometry: {
      type: 'LineString',
      coordinates: coords
    }
  };
}

function buildRouteGeoJSON(activeFlight) {
  const feature = buildRouteFeature(activeFlight);
  return {
    type: 'FeatureCollection',
    features: feature ? [feature] : []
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
  center: [12.0, 24.0],
  zoom: 2.3,
  pitch: 30,
  bearing: 0,
  antialias: true
});

let lastMapErrorMsg = '';
map.on('error', (e) => {
  const msg = e?.error?.message || String(e);
  if (msg !== lastMapErrorMsg) {
    lastMapErrorMsg = msg;
    console.warn('Mapbox notice:', msg);
  }
});

function createFallbackPlaneMesh() {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.ConeGeometry(8, 42, 12),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
  );
  body.rotation.x = Math.PI / 2;

  const wings = new THREE.Mesh(
    new THREE.BoxGeometry(52, 1.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4 })
  );
  wings.position.z = 2;

  const tail = new THREE.Mesh(
    new THREE.BoxGeometry(2, 12, 7),
    new THREE.MeshStandardMaterial({ color: 0x0284c7 })
  );
  tail.position.set(0, 5, -16);

  group.add(body, wings, tail);
  return group;
}

function loadAirplaneModel(scene, onReady) {
  const loader = new GLTFLoader();
  loader.load(
    './models/a320.glb',
    (gltf) => {
      try {
        loadedGlbTemplate = gltf.scene;
        const box = new THREE.Box3().setFromObject(loadedGlbTemplate);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const normScale = 45 / maxDim;
        loadedGlbTemplate.scale.setScalar(normScale);

        scene.add(loadedGlbTemplate);
        onReady(loadedGlbTemplate);
      } catch (err) {
        console.warn('GLB setup fallback:', err.message);
        const fallback = createFallbackPlaneMesh();
        scene.add(fallback);
        onReady(fallback);
      }
    },
    undefined,
    () => {
      const fallback = createFallbackPlaneMesh();
      scene.add(fallback);
      onReady(fallback);
    }
  );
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
      loadAirplaneModel(this.scene, (mesh) => {
        this.planeMesh = mesh;
        if (selectedFlight) map.triggerRepaint();
      });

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
  render(gl, matrix) {
    if (!selectedFlight || !this.planeMesh || !this.renderer) return;

    try {
      const planeAlt = getPlaneRenderAlt(selectedFlight);
      const mercator = mapboxgl.MercatorCoordinate.fromLngLat(
        [selectedFlight.lng, selectedFlight.lat],
        planeAlt
      );
      const scale = mercator.meterInMercatorCoordinateUnits() * 14;

      const compassYawRad = THREE.MathUtils.degToRad(
        -(selectedFlight.heading + MODEL_NOSE_OFFSET_DEG)
      );

      const rotX = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      const rotY = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 1, 0), compassYawRad);

      const m = new THREE.Matrix4().fromArray(matrix);
      const l = new THREE.Matrix4()
        .makeTranslation(mercator.x, mercator.y, mercator.z)
        .scale(new THREE.Vector3(scale, -scale, scale))
        .multiply(rotX)
        .multiply(rotY);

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

function flyCameraTo3DPlane(flight, durationMs = 1000) {
  if (cameraAnimFrame) cancelAnimationFrame(cameraAnimFrame);

  try {
    const planeAlt = getPlaneRenderAlt(flight);
    const startCam = map.getFreeCameraOptions();
    const startPos =
      startCam.position ||
      mapboxgl.MercatorCoordinate.fromLngLat(map.getCenter().toArray(), 40000);

    const headingRad = THREE.MathUtils.degToRad(flight.heading);
    const sideRad = headingRad + Math.PI / 4;
    const distDeg = 0.0045;

    const camLng = flight.lng - Math.sin(sideRad) * distDeg;
    const camLat = flight.lat - Math.cos(sideRad) * distDeg;
    const camAlt = planeAlt + 65;

    const endPos = mapboxgl.MercatorCoordinate.fromLngLat([camLng, camLat], camAlt);
    const startTime = performance.now();

    function step(now) {
      const t = Math.min((now - startTime) / durationMs, 1);
      const ease = 1 - Math.pow(1 - t, 3);

      const cam = map.getFreeCameraOptions();
      cam.position = new mapboxgl.MercatorCoordinate(
        startPos.x + (endPos.x - startPos.x) * ease,
        startPos.y + (endPos.y - startPos.y) * ease,
        startPos.z + (endPos.z - startPos.z) * ease
      );
      cam.lookAtPoint([flight.lng, flight.lat, planeAlt]);
      map.setFreeCameraOptions(cam);

      if (t < 1) {
        cameraAnimFrame = requestAnimationFrame(step);
      }
    }

    cameraAnimFrame = requestAnimationFrame(step);
  } catch {
    map.easeTo({
      center: [flight.lng, flight.lat],
      zoom: 14,
      pitch: 55,
      bearing: flight.heading,
      duration: durationMs
    });
  }
}

function selectFlight(flight) {
  selectedFlight = flight;
  updateMarkerVisibility(flight.id);
  syncFlightPathsLayer();

  const planeAlt = getPlaneRenderAlt(flight);
  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) callsignEl.textContent = `${flight.callsign} • ${flight.airline}`;
  if (detailsEl) {
    detailsEl.textContent =
      `Route: ${flight.from} -> ${flight.to} | Low Pass: ${planeAlt}m (Flight Alt: ${flight.alt}m) | Heading: ${flight.heading}°`;
  }
  if (atcBtn) {
    atcBtn.href = `https://www.liveatc.net/search/?icao=${flight.airport}`;
    atcBtn.classList.remove('hidden');
  }
  if (clearBtn) clearBtn.classList.remove('hidden');

  flyCameraTo3DPlane(flight);
  map.triggerRepaint();
}

function clearSelectedFlight() {
  selectedFlight = null;
  updateMarkerVisibility(null);
  syncFlightPathsLayer();
  if (cameraAnimFrame) cancelAnimationFrame(cameraAnimFrame);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) callsignEl.textContent = 'SkyRadar 3D';
  if (detailsEl) detailsEl.textContent = 'Click a plane marker on the map to spawn its 3D model.';
  if (atcBtn) atcBtn.classList.add('hidden');
  if (clearBtn) clearBtn.classList.add('hidden');
  map.triggerRepaint();
}

const clearBtnEl = document.getElementById('clear-3d-btn');
if (clearBtnEl) {
  clearBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    clearSelectedFlight();
  });
}

function setFlightsData(incomingFlights) {
  if (!Array.isArray(incomingFlights) || incomingFlights.length === 0) return;
  flights = incomingFlights
    .map(normalizeFlight)
    .filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat));
  syncFlightPathsLayer();
}

map.on('style.load', () => {
  if (!map.getSource('flight-paths-source')) {
    map.addSource('flight-paths-source', {
      type: 'geojson',
      data: buildRouteGeoJSON(selectedFlight)
    });
  }

  if (!map.getLayer('flight-paths-layer')) {
    map.addLayer({
      id: 'flight-paths-layer',
      type: 'line',
      source: 'flight-paths-source',
      layout: {
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': '#38bdf8',
        'line-width': 4,
        'line-opacity': 0.95,
        'line-dasharray': [2, 2]
      }
    });
  }

  if (!map.getLayer('active-3d-plane')) {
    map.addLayer(plane3DLayer);
  }

  flights.forEach((flight) => {
    if (markerElementsById.has(flight.id)) return;

    const wrapper = document.createElement('div');
    wrapper.style.width = '36px';
    wrapper.style.height = '36px';
    wrapper.style.display = 'flex';
    wrapper.style.alignItems = 'center';
    wrapper.style.justifyContent = 'center';
    wrapper.style.cursor = 'pointer';
    wrapper.style.userSelect = 'none';

    const icon = document.createElement('span');
    icon.className = 'plane-marker';
    icon.textContent = '✈️';
    icon.style.display = 'inline-block';
    icon.style.transform = `rotate(${flight.heading - 45}deg)`;
    icon.style.transition = 'none';

    wrapper.appendChild(icon);

    wrapper.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      selectFlight(flight);
    });

    markerElementsById.set(flight.id, wrapper);
    new mapboxgl.Marker({ element: wrapper, anchor: 'center' })
      .setLngLat([flight.lng, flight.lat])
      .addTo(map);
  });
});