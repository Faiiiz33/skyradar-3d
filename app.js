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

// Live polling & performance settings
const LIVE_POLL_INTERVAL_MS = 12000;
const MAX_LIVE_FLIGHTS = 1000;
const FEET_TO_METERS = 0.3048;
const KNOTS_TO_MPS = 0.514444;
const EARTH_RADIUS_M = 6371000;

// Scaled altitude range (in meters above ground) so high-altitude jets render cleanly on Mapbox
const MIN_SCALED_ALT_M = 80;
const MAX_SCALED_ALT_M = 1400;
const REFERENCE_MAX_REAL_ALT_M = 12500;

const SUB_AREAS = [
  { label: 'West Africa', lat: 9.007, lon: 7.263, dist: 250, zoom: 5.5 },
  { label: 'W. Europe', lat: 48.856, lon: 2.352, dist: 250, zoom: 5.5 },
  { label: 'Gulf / ME', lat: 25.253, lon: 55.365, dist: 250, zoom: 5.5 },
  { label: 'US East', lat: 40.641, lon: -73.778, dist: 250, zoom: 5.5 },
  { label: 'East Asia', lat: 35.676, lon: 139.65, dist: 250, zoom: 5.5 }
];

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

function normalizeFlight(raw, fetchedAtMs = Date.now()) {
  const lng = Number(raw.lng ?? raw.longitude ?? raw.lon);
  const lat = Number(raw.lat ?? raw.latitude);

  let altMeters = 3000;
  if (raw.alt != null && Number.isFinite(Number(raw.alt))) {
    altMeters = Math.round(Number(raw.alt));
  } else if (raw.baro_altitude != null && Number.isFinite(Number(raw.baro_altitude))) {
    altMeters = Math.round(Number(raw.baro_altitude));
  } else if (raw.alt_baro != null && raw.alt_baro !== 'ground' && Number.isFinite(Number(raw.alt_baro))) {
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
  const hex = String(raw.hex || raw.icao24 || raw.id || `${callsign}_${lng}_${lat}`).trim();
  const reg = raw.r ? String(raw.r).trim() : '';
  const typeCode = raw.t ? String(raw.t).trim() : 'A320';

  let hash = 0;
  for (let i = 0; i < hex.length; i++) {
    hash = (hash * 31 + hex.charCodeAt(i)) % 100000;
  }
  const elapsedAssumedSec = 900 + (hash % 5400);
  const remainingAssumedSec = 900 + ((hash * 7) % 5400);

  return {
    id: hex,
    hex,
    callsign,
    reg: reg || 'ADS-B',
    aircraftType: typeCode,
    airline: reg ? `Reg ${reg} • ${typeCode}` : `Live ADS-B • ${typeCode}`,
    lng,
    lat,
    baseLng: lng,
    baseLat: lat,
    lastUpdateMs: fetchedAtMs,
    departureMs: fetchedAtMs - elapsedAssumedSec * 1000,
    etaMs: fetchedAtMs + remainingAssumedSec * 1000,
    alt: Number.isFinite(altMeters) ? Math.max(0, altMeters) : 3000,
    speedKnots: Math.round(speedKnots),
    speedMps: speedKnots * KNOTS_TO_MPS,
    heading: Number.isFinite(heading) ? ((Math.round(heading) % 360) + 360) % 360 : 0,
    verticalRateFpm: Number.isFinite(Number(raw.baro_rate)) ? Math.round(Number(raw.baro_rate)) : 0,
    squawk: raw.squawk ? String(raw.squawk).trim() : 'N/A',
    originIcao: raw.originIcao || null,
    destinationIcao: raw.destinationIcao || null,
    fromCoords: Array.isArray(raw.fromCoords) ? raw.fromCoords : null,
    toCoords: Array.isArray(raw.toCoords) ? raw.toCoords : null
  };
}

function computeFlightPosition(flight) {
  const wallNow = Date.now();
  const elapsedSec = Math.max(0, Math.min(120, (wallNow - (flight.lastUpdateMs || wallNow)) / 1000));
  const speed = Number.isFinite(flight.speedMps) ? flight.speedMps : 210;
  const distMoved = speed * elapsedSec;

  if (distMoved <= 0.1 || !Number.isFinite(flight.heading)) {
    return {
      lng: flight.lng,
      lat: flight.lat
    };
  }

  const moved = destinationPoint(
    flight.baseLat ?? flight.lat,
    flight.baseLng ?? flight.lng,
    flight.heading,
    distMoved
  );
  return {
    lng: moved.lng,
    lat: moved.lat
  };
}

function getScaledModelAltitudeMeters(flight) {
  const realAlt = Math.max(0, Number(flight?.alt ?? 0));
  const ratio = Math.min(1, realAlt / REFERENCE_MAX_REAL_ALT_M);
  return Math.round(MIN_SCALED_ALT_M + ratio * (MAX_SCALED_ALT_M - MIN_SCALED_ALT_M));
}

function getFlightProgressAndRoute(flight, currentPos) {
  const nowMs = Date.now();
  const speed = Math.max(30, flight.speedMps || 210);

  if (Array.isArray(flight.toCoords) && flight.toCoords.length === 2) {
    const [destLng, destLat] = flight.toCoords;
    const distToDestM = haversineMeters(currentPos.lat, currentPos.lng, destLat, destLng);
    const remainingSec = distToDestM / speed;
    const etaMs = nowMs + remainingSec * 1000;

    let pct = 50;
    let depMs = flight.departureMs || nowMs - 1800000;
    if (Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2) {
      const [origLng, origLat] = flight.fromCoords;
      const totalDistM = Math.max(distToDestM + 1, haversineMeters(origLat, origLng, destLat, destLng));
      const flownM = Math.max(0, Math.min(totalDistM, totalDistM - distToDestM));
      pct = Math.round((flownM / totalDistM) * 100);
      const totalSec = totalDistM / speed;
      depMs = etaMs - totalSec * 1000;
    }

    return {
      originLabel: flight.originIcao || 'ORIGIN',
      destinationLabel: flight.destinationIcao || 'DEST',
      departureLabel: formatClockTime(depMs),
      etaLabel: formatClockTime(etaMs),
      remainingLabel: formatDuration(remainingSec),
      distanceLabel: `${(distToDestM / 1000).toFixed(0)} km`,
      progressPct: Math.max(1, Math.min(99, pct)),
      targetLng: destLng,
      targetLat: destLat
    };
  }

  const depMs = flight.departureMs || nowMs - 2400000;
  const etaMs = flight.etaMs || nowMs + 1800000;
  const spanMs = Math.max(60000, etaMs - depMs);
  const elapsedMs = Math.max(0, Math.min(spanMs, nowMs - depMs));
  const progressPct = Math.max(1, Math.min(99, Math.round((elapsedMs / spanMs) * 100)));
  const remainingSec = Math.max(0, (etaMs - nowMs) / 1000);

  const horizonSec = 900;
  const projected = destinationPoint(currentPos.lat, currentPos.lng, flight.heading, speed * horizonSec);

  return {
    originLabel: flight.originIcao || 'DEPARTED',
    destinationLabel: flight.destinationIcao || 'ARRIVAL',
    departureLabel: formatClockTime(depMs),
    etaLabel: formatClockTime(etaMs),
    remainingLabel: formatDuration(remainingSec),
    distanceLabel: `${((speed * remainingSec) / 1000).toFixed(0)} km`,
    progressPct,
    targetLng: projected.lng,
    targetLat: projected.lat
  };
}

let flights = [];
let loadedAreas = []; // Array of { lat, lon, dist, label } clicked/loaded by user
let selectedFlight = null;
let cameraAnimFrame = null;
let loadedGlbTemplate = null;
let renderErrorLogged = false;
let styleReady = false;
let livePollTimer = null;
let isFetchingArea = false;
let lastHudTickMs = 0;
let lastGeoJsonSyncMs = 0;

// Hover tooltip element for FR24-like callsign hover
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

  // Crisp FR24-style aircraft silhouette pointing straight up (0 deg = North)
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
  const features = flights
    .filter((f) => !selectedFlight || f.id !== selectedFlight.id)
    .map((f) => ({
      type: 'Feature',
      properties: {
        id: f.id,
        callsign: f.callsign,
        heading: f.heading,
        altFt: Math.round(f.alt / FEET_TO_METERS),
        speedKt: f.speedKnots
      },
      geometry: {
        type: 'Point',
        coordinates: [f.lng, f.lat]
      }
    }));

  return {
    type: 'FeatureCollection',
    features
  };
}

function syncPlaneSymbolLayer() {
  if (!styleReady || !map.getSource) return;
  const source = map.getSource('live-planes-source');
  if (source) {
    source.setData(buildFlightsGeoJSON());
  }
}

function buildRouteFeature(flight) {
  if (!flight) return null;

  const currentPos = computeFlightPosition(flight);
  const routeInfo = getFlightProgressAndRoute(flight, currentPos);

  const start =
    Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2
      ? flight.fromCoords
      : [currentPos.lng, currentPos.lat];
  const current = [currentPos.lng, currentPos.lat];
  const end = [routeInfo.targetLng, routeInfo.targetLat];

  const coords = [];
  const hasOrigin =
    Array.isArray(flight.fromCoords) &&
    flight.fromCoords.length === 2 &&
    haversineMeters(start[1], start[0], current[1], current[0]) > 500;

  if (hasOrigin) {
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const midLng = (start[0] + current[0]) / 2;
      const midLat = (start[1] + current[1]) / 2;
      const arcLift = Math.sin(t * Math.PI) * 0.6;
      const inv = 1 - t;
      coords.push([
        inv * inv * start[0] + 2 * inv * t * midLng + t * t * current[0],
        inv * inv * start[1] + 2 * inv * t * midLat + t * t * current[1] + arcLift
      ]);
    }
  } else {
    coords.push(current);
  }

  const fwdSteps = 16;
  for (let i = 1; i <= fwdSteps; i++) {
    const t = i / fwdSteps;
    const midLng = (current[0] + end[0]) / 2;
    const midLat = (current[1] + end[1]) / 2;
    const arcLift = Math.sin(t * Math.PI) * 0.4;
    const inv = 1 - t;
    coords.push([
      inv * inv * current[0] + 2 * inv * t * midLng + t * t * end[0],
      inv * inv * current[1] + 2 * inv * t * midLat + t * t * end[1] + arcLift
    ]);
  }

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
  center: [12.0, 22.0],
  zoom: 2.2,
  pitch: 25,
  bearing: 0,
  antialias: true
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
      const livePos = computeFlightPosition(selectedFlight);
      const scaledAlt = getScaledModelAltitudeMeters(selectedFlight);
      const mercator = mapboxgl.MercatorCoordinate.fromLngLat(
        [livePos.lng, livePos.lat],
        scaledAlt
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

function updateAreaStatusText(customMsg = '') {
  const statusEl = document.getElementById('fr24-search-status');
  if (!statusEl) return;
  if (customMsg) {
    statusEl.textContent = customMsg;
    return;
  }
  if (loadedAreas.length === 0) {
    statusEl.textContent = 'Click any spot on the map or pick a sub-area to load flights.';
  } else {
    const areaNames = loadedAreas.map((a) => a.label).slice(-3).join(', ');
    statusEl.textContent = `${flights.length} flights • Areas: ${areaNames}`;
  }
}

function clearLoadedFlightsAndAreas() {
  flights = [];
  loadedAreas = [];
  selectedFlight = null;
  syncPlaneSymbolLayer();
  syncFlightPathsLayer();
  if (cameraAnimFrame) cancelAnimationFrame(cameraAnimFrame);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) callsignEl.textContent = 'SkyRadar 3D';
  if (detailsEl) {
    detailsEl.textContent = 'Click any continent or sub-area on the map to load flights there.';
  }
  if (atcBtn) atcBtn.classList.add('hidden');
  if (clearBtn) clearBtn.classList.add('hidden');

  updateAreaStatusText();
  map.triggerRepaint();
}

function ensureControlsUi() {
  const detailsEl = document.getElementById('flight-details');
  const host = detailsEl?.parentElement;
  if (!host || document.getElementById('fr24-search-wrap')) return;

  const wrap = document.createElement('div');
  wrap.id = 'fr24-search-wrap';
  wrap.style.marginTop = '8px';
  wrap.style.marginBottom = '4px';

  const presetButtonsHtml = SUB_AREAS.map(
    (area) => `
      <button
        type="button"
        class="fr24-area-btn"
        data-lat="${area.lat}"
        data-lon="${area.lon}"
        data-dist="${area.dist}"
        data-zoom="${area.zoom}"
        data-label="${escapeHtml(area.label)}"
        style="padding:4px 7px;border-radius:6px;border:1px solid rgba(56,189,248,0.35);background:rgba(30,41,59,0.85);color:#e2e8f0;font-size:11px;cursor:pointer;"
      >${escapeHtml(area.label)}</button>
    `
  ).join('');

  wrap.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:6px;">
      ${presetButtonsHtml}
      <button
        id="fr24-clear-areas-btn"
        type="button"
        style="padding:4px 7px;border-radius:6px;border:1px solid rgba(248,113,113,0.4);background:rgba(127,29,29,0.45);color:#fecaca;font-size:11px;cursor:pointer;"
      >Clear Areas</button>
    </div>
    <div style="display:flex;gap:6px;">
      <input
        id="fr24-search-input"
        type="text"
        placeholder="Search callsign / ICAO..."
        style="flex:1;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.85);color:#f8fafc;font-size:12px;outline:none;"
      />
      <button
        id="fr24-search-btn"
        type="button"
        style="padding:6px 10px;border-radius:7px;border:none;background:#0284c7;color:#ffffff;font-size:12px;font-weight:600;cursor:pointer;"
      >Find</button>
    </div>
    <div id="fr24-search-status" style="margin-top:4px;font-size:11px;color:#94a3b8;"></div>
  `;

  if (detailsEl) {
    host.insertBefore(wrap, detailsEl);
  } else {
    host.appendChild(wrap);
  }

  wrap.querySelectorAll('.fr24-area-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const lat = Number(btn.getAttribute('data-lat'));
      const lon = Number(btn.getAttribute('data-lon'));
      const dist = Number(btn.getAttribute('data-dist')) || 250;
      const zoom = Number(btn.getAttribute('data-zoom')) || 5.5;
      const label = btn.getAttribute('data-label') || 'Area';

      map.flyTo({ center: [lon, lat], zoom, duration: 900 });
      loadAreaFlights(lat, lon, dist, label, true);
    });
  });

  document.getElementById('fr24-clear-areas-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearLoadedFlightsAndAreas();
  });

  const input = document.getElementById('fr24-search-input');
  const btn = document.getElementById('fr24-search-btn');

  const runSearch = () => {
    const q = String(input?.value || '').trim().toLowerCase();
    if (!q) {
      updateAreaStatusText();
      return;
    }

    const match = flights.find(
      (f) =>
        f.callsign.toLowerCase().includes(q) ||
        f.hex.toLowerCase().includes(q) ||
        f.reg.toLowerCase().includes(q)
    );

    if (match) {
      updateAreaStatusText(`Tracking ${match.callsign} (${match.hex})`);
      selectFlight(match);
    } else {
      updateAreaStatusText(`No loaded flight matching "${input.value.trim()}"`);
    }
  };

  btn?.addEventListener('click', (e) => {
    e.stopPropagation();
    runSearch();
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  updateAreaStatusText();
}

function updateFlightHud(flight, currentPos) {
  ensureControlsUi();

  const scaledAlt = getScaledModelAltitudeMeters(flight);
  const realAltFt = Math.round(flight.alt / FEET_TO_METERS);
  const routeInfo = getFlightProgressAndRoute(flight, currentPos);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) {
    callsignEl.textContent = `${flight.callsign} • ${flight.airline}`;
  }

  if (detailsEl) {
    detailsEl.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px;font-size:12px;line-height:1.45;">
        <div style="padding:7px 9px;border-radius:8px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.22);">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:#38bdf8;font-weight:700;margin-bottom:3px;">Aircraft &amp; Identity</div>
          <div><b>Callsign:</b> ${escapeHtml(flight.callsign)} &nbsp;|&nbsp; <b>ICAO Hex:</b> ${escapeHtml(flight.hex)} &nbsp;|&nbsp; <b>Type:</b> ${escapeHtml(flight.aircraftType)}</div>
        </div>

        <div style="padding:7px 9px;border-radius:8px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.22);">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:#38bdf8;font-weight:700;margin-bottom:3px;">Altitude &amp; Telemetry</div>
          <div><b>Real Alt:</b> ${flight.alt}m (${realAltFt} ft) &nbsp;|&nbsp; <b>3D Render Alt:</b> ${scaledAlt}m</div>
          <div><b>Ground Speed:</b> ${flight.speedKnots} kt &nbsp;|&nbsp; <b>Heading:</b> ${flight.heading}° &nbsp;|&nbsp; <b>Squawk:</b> ${escapeHtml(flight.squawk)}</div>
        </div>

        <div style="padding:7px 9px;border-radius:8px;background:rgba(15,23,42,0.72);border:1px solid rgba(148,163,184,0.22);">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.06em;color:#38bdf8;font-weight:700;margin-bottom:5px;">Departure &amp; Arrival</div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <div>
              <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Departure</div>
              <div style="font-weight:700;color:#f8fafc;">${escapeHtml(routeInfo.originLabel)} • ${escapeHtml(routeInfo.departureLabel)}</div>
            </div>
            <div style="color:#38bdf8;font-weight:700;">→</div>
            <div style="text-align:right;">
              <div style="font-size:10px;color:#94a3b8;text-transform:uppercase;">Arrival (ETA)</div>
              <div style="font-weight:700;color:#f8fafc;">${escapeHtml(routeInfo.destinationLabel)} • ${escapeHtml(routeInfo.etaLabel)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <div style="flex:1;height:6px;border-radius:999px;background:rgba(51,65,85,0.9);overflow:hidden;">
              <div style="width:${routeInfo.progressPct}%;height:100%;background:linear-gradient(90deg,#38bdf8,#22d3ee);border-radius:999px;"></div>
            </div>
            <span style="font-weight:700;color:#38bdf8;min-width:36px;text-align:right;">${routeInfo.progressPct}%</span>
          </div>
          <div style="margin-top:4px;color:#94a3b8;font-size:11px;">Remaining: ${escapeHtml(routeInfo.remainingLabel)} • Est. Range: ${escapeHtml(routeInfo.distanceLabel)}</div>
        </div>
      </div>
    `;
  }

  if (atcBtn) {
    atcBtn.href = `https://www.liveatc.net/search/?icao=${flight.hex}`;
    atcBtn.classList.remove('hidden');
  }
  if (clearBtn) {
    clearBtn.classList.remove('hidden');
  }
}

async function hydrateRouteForSelectedFlight(flight) {
  if (!flight || flight.callsign === 'FLT') return;
  try {
    const res = await fetch(
      `/api/flights?routeCallsign=${encodeURIComponent(flight.callsign)}`,
      { cache: 'no-store', signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return;
    const data = await res.json();
    if (data?.origin && data?.destination && selectedFlight?.id === flight.id) {
      selectedFlight.originIcao = data.origin;
      selectedFlight.destinationIcao = data.destination;
      const target = flights.find((f) => f.id === flight.id);
      if (target) {
        target.originIcao = data.origin;
        target.destinationIcao = data.destination;
      }
      updateFlightHud(selectedFlight, computeFlightPosition(selectedFlight));
    }
  } catch {
    // Keep estimated departure/arrival times if route endpoint doesn't return a pair
  }
}

function flyCameraTo3DPlane(flight, durationMs = 1000) {
  if (cameraAnimFrame) cancelAnimationFrame(cameraAnimFrame);

  try {
    const livePos = computeFlightPosition(flight);
    const scaledAlt = getScaledModelAltitudeMeters(flight);
    const startCam = map.getFreeCameraOptions();
    const startPos =
      startCam.position ||
      mapboxgl.MercatorCoordinate.fromLngLat(map.getCenter().toArray(), 40000);

    const headingRad = THREE.MathUtils.degToRad(flight.heading);
    const sideRad = headingRad + Math.PI / 4;
    const distDeg = 0.0055;

    const camLng = livePos.lng - Math.sin(sideRad) * distDeg;
    const camLat = livePos.lat - Math.cos(sideRad) * distDeg;
    const camAlt = scaledAlt + 75;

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
      cam.lookAtPoint([livePos.lng, livePos.lat, scaledAlt]);
      map.setFreeCameraOptions(cam);

      if (t < 1) {
        cameraAnimFrame = requestAnimationFrame(step);
      }
    }

    cameraAnimFrame = requestAnimationFrame(step);
  } catch {
    const livePos = computeFlightPosition(flight);
    map.easeTo({
      center: [livePos.lng, livePos.lat],
      zoom: 13.5,
      pitch: 55,
      bearing: flight.heading,
      duration: durationMs
    });
  }
}

function selectFlight(flight) {
  hoverTooltip.style.display = 'none';
  const livePos = computeFlightPosition(flight);
  selectedFlight = {
    ...flight,
    lng: livePos.lng,
    lat: livePos.lat
  };

  syncPlaneSymbolLayer();
  syncFlightPathsLayer();
  updateFlightHud(selectedFlight, livePos);
  hydrateRouteForSelectedFlight(selectedFlight);
  flyCameraTo3DPlane(selectedFlight);
  map.triggerRepaint();
}

function clearSelectedFlight() {
  selectedFlight = null;
  syncPlaneSymbolLayer();
  syncFlightPathsLayer();
  if (cameraAnimFrame) cancelAnimationFrame(cameraAnimFrame);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) callsignEl.textContent = 'SkyRadar 3D';
  if (detailsEl) detailsEl.textContent = 'Click any plane icon on the map to spawn its 3D A320 model.';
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

function stepLiveMotion(nowMs) {
  if (!styleReady) {
    requestAnimationFrame(stepLiveMotion);
    return;
  }

  flights.forEach((flight) => {
    const pos = computeFlightPosition(flight);
    flight.lng = pos.lng;
    flight.lat = pos.lat;
  });

  if (nowMs - lastGeoJsonSyncMs >= 100) {
    lastGeoJsonSyncMs = nowMs;
    syncPlaneSymbolLayer();
  }

  if (selectedFlight) {
    const updated = flights.find((f) => f.id === selectedFlight.id) || selectedFlight;
    const pos = computeFlightPosition(updated);
    selectedFlight = {
      ...updated,
      lng: pos.lng,
      lat: pos.lat
    };

    syncFlightPathsLayer();
    map.triggerRepaint();

    if (nowMs - lastHudTickMs > 1000) {
      lastHudTickMs = nowMs;
      updateFlightHud(selectedFlight, pos);
    }
  }

  requestAnimationFrame(stepLiveMotion);
}

function mergeFlightsData(incomingFlights, fetchedAtMs = Date.now()) {
  if (!Array.isArray(incomingFlights) || incomingFlights.length === 0) return;

  const normalized = incomingFlights
    .map((raw) => normalizeFlight(raw, fetchedAtMs))
    .filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat));

  if (normalized.length === 0) return;

  const byId = new Map();
  flights.forEach((f) => byId.set(f.id, f));
  normalized.forEach((f) => {
    const existing = byId.get(f.id);
    if (existing) {
      f.originIcao = existing.originIcao || f.originIcao;
      f.destinationIcao = existing.destinationIcao || f.destinationIcao;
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
  updateAreaStatusText();

  if (selectedFlight) {
    const updatedSelected = flights.find((f) => f.id === selectedFlight.id);
    if (updatedSelected) {
      const pos = computeFlightPosition(updatedSelected);
      selectedFlight = {
        ...updatedSelected,
        lng: pos.lng,
        lat: pos.lat
      };
      updateFlightHud(selectedFlight, pos);
    }
    syncFlightPathsLayer();
    map.triggerRepaint();
  }
}

async function loadAreaFlights(lat, lon, dist = 250, label = '', recordArea = true) {
  if (!styleReady || isFetchingArea) return;
  isFetchingArea = true;

  const areaLabel = label || `${lat.toFixed(1)}°, ${lon.toFixed(1)}°`;
  updateAreaStatusText(`Loading ${areaLabel}...`);

  try {
    const params = new URLSearchParams({
      lat: lat.toFixed(3),
      lon: lon.toFixed(3),
      dist: String(dist)
    });

    const res = await fetch(`/api/flights?${params.toString()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(9500)
    });
    if (!res.ok) {
      throw new Error(`Flights API HTTP ${res.status}`);
    }

    const data = await res.json();
    if (recordArea) {
      const exists = loadedAreas.some(
        (a) => haversineMeters(a.lat, a.lon, lat, lon) < 120000
      );
      if (!exists) {
        loadedAreas.push({ lat, lon, dist, label: areaLabel });
      }
    }

    if (Array.isArray(data?.ac) && data.ac.length > 0) {
      mergeFlightsData(data.ac, Number(data.fetchedAt) || Date.now());
    } else {
      updateAreaStatusText(`No flights found around ${areaLabel}`);
    }
  } catch (err) {
    console.warn('Area ADS-B fetch failed:', err.message);
    updateAreaStatusText(`Failed to load ${areaLabel}`);
  } finally {
    isFetchingArea = false;
  }
}

async function refreshLoadedAreas() {
  if (loadedAreas.length === 0 || !styleReady) return;
  for (const area of loadedAreas.slice(-3)) {
    await loadAreaFlights(area.lat, area.lon, area.dist, area.label, false);
  }
}

map.on('click', (e) => {
  if (!styleReady) return;

  // If user clicked directly on a plane icon, select that plane instead of loading a new area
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
  loadAreaFlights(lat, lng, distNm, `${lat.toFixed(1)}°, ${lng.toFixed(1)}°`, true);
});

map.on('style.load', () => {
  styleReady = true;
  ensureControlsUi();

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
      hoverTooltip.textContent = `${props.callsign} • ${props.altFt} ft • ${props.speedKt} kt`;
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
    livePollTimer = setInterval(refreshLoadedAreas, LIVE_POLL_INTERVAL_MS);
  }
});

requestAnimationFrame(stepLiveMotion);