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
const LIVE_POLL_INTERVAL_MS = 15000;
const MAX_LIVE_MARKERS = 60;
const FEET_TO_METERS = 0.3048;
const KNOTS_TO_MPS = 0.514444;
const EARTH_RADIUS_M = 6371000;

// Scaled altitude range (in meters above ground) so high-altitude jets render cleanly on Mapbox
const MIN_SCALED_ALT_M = 80;
const MAX_SCALED_ALT_M = 1400;
const REFERENCE_MAX_REAL_ALT_M = 12500;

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

function formatClockEta(secondsFromNow) {
  if (!Number.isFinite(secondsFromNow) || secondsFromNow <= 0) return 'N/A';
  const etaDate = new Date(Date.now() + secondsFromNow * 1000);
  return etaDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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

  return {
    id: hex,
    hex,
    callsign,
    reg: reg || 'ADS-B',
    aircraftType: 'A320',
    airline: reg ? `Reg ${reg} • A320` : 'Live ADS-B • A320',
    lng,
    lat,
    baseLng: lng,
    baseLat: lat,
    lastUpdateMs: fetchedAtMs,
    alt: Number.isFinite(altMeters) ? Math.max(0, altMeters) : 3000,
    speedKnots: Math.round(speedKnots),
    speedMps: speedKnots * KNOTS_TO_MPS,
    heading: Number.isFinite(heading) ? ((Math.round(heading) % 360) + 360) % 360 : 0,
    verticalRateFpm: Number.isFinite(Number(raw.baro_rate)) ? Math.round(Number(raw.baro_rate)) : 0,
    squawk: raw.squawk ? String(raw.squawk).trim() : 'N/A',
    fromCoords: Array.isArray(raw.fromCoords) ? raw.fromCoords : null,
    toCoords: Array.isArray(raw.toCoords) ? raw.toCoords : null
  };
}

function getLiveFlightPosition() {
  const wallNow = Date.now();
  const elapsedSec = Math.max(0, Math.min(120, (wallNow - (this?.lastUpdateMs ?? wallNow)) / 1000));
  return { lng: this?.lng, lat: this?.lat, elapsedSec };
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

function getFlightEtaInfo(flight, currentPos) {
  if (Array.isArray(flight.toCoords) && flight.toCoords.length === 2) {
    const [destLng, destLat] = flight.toCoords;
    const distMeters = haversineMeters(currentPos.lat, currentPos.lng, destLat, destLng);
    const speed = Math.max(20, flight.speedMps || 210);
    const etaSec = distMeters / speed;
    return {
      label: `ETA ${formatClockEta(etaSec)} (${formatDuration(etaSec)} • ${(distMeters / 1000).toFixed(0)} km)`,
      targetLng: destLng,
      targetLat: destLat
    };
  }

  const speed = Math.max(30, flight.speedMps || 210);
  const horizonSec = 900;
  const projDistM = speed * horizonSec;
  const projected = destinationPoint(currentPos.lat, currentPos.lng, flight.heading, projDistM);

  return {
    label: `15m Vector ETA ${formatClockEta(horizonSec)} (+${(projDistM / 1000).toFixed(0)} km @ ${flight.speedKnots} kt)`,
    targetLng: projected.lng,
    targetLat: projected.lat
  };
}

let flights = [];
let selectedFlight = null;
let cameraAnimFrame = null;
let loadedGlbTemplate = null;
let renderErrorLogged = false;
let styleReady = false;
let livePollTimer = null;
let moveFetchDebounce = null;
let isFetchingFlights = false;
let lastHudTickMs = 0;

const markerElementsById = new Map();
const markersById = new Map();

function updateMarkerVisibility(activeId) {
  markerElementsById.forEach((el, id) => {
    el.style.opacity = activeId === id ? '0' : '1';
    el.style.pointerEvents = activeId === id ? 'none' : 'auto';
  });
}

function buildRouteFeature(flight) {
  if (!flight) return null;

  const currentPos = computeFlightPosition(flight);
  const etaInfo = getFlightEtaInfo(flight, currentPos);

  const start =
    Array.isArray(flight.fromCoords) && flight.fromCoords.length === 2
      ? flight.fromCoords
      : [currentPos.lng, currentPos.lat];
  const current = [currentPos.lng, currentPos.lat];
  const end = [etaInfo.targetLng, etaInfo.targetLat];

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
  center: [7.263, 9.007],
  zoom: 6.5,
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

function updateFlightHud(flight, currentPos) {
  const scaledAlt = getScaledModelAltitudeMeters(flight);
  const realAltFt = Math.round(flight.alt / FEET_TO_METERS);
  const etaInfo = getFlightEtaInfo(flight, currentPos);

  const callsignEl = document.getElementById('flight-callsign');
  const detailsEl = document.getElementById('flight-details');
  const atcBtn = document.getElementById('liveatc-btn');
  const clearBtn = document.getElementById('clear-3d-btn');

  if (callsignEl) {
    callsignEl.textContent = `${flight.callsign} • ${flight.airline}`;
  }
  if (detailsEl) {
    detailsEl.textContent =
      `Alt: ${flight.alt}m (${realAltFt} ft) • 3D Height: ${scaledAlt}m | GS: ${flight.speedKnots} kt | HDG: ${flight.heading}° | ${etaInfo.label} | Hex: ${flight.hex}`;
  }
  if (atcBtn) {
    atcBtn.href = `https://www.liveatc.net/search/?icao=${flight.hex}`;
    atcBtn.classList.remove('hidden');
  }
  if (clearBtn) {
    clearBtn.classList.remove('hidden');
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
  const livePos = computeFlightPosition(flight);
  selectedFlight = {
    ...flight,
    lng: livePos.lng,
    lat: livePos.lat
  };
  updateMarkerVisibility(selectedFlight.id);
  syncFlightPathsLayer();
  updateFlightHud(selectedFlight, livePos);
  flyCameraTo3DPlane(selectedFlight);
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
  if (detailsEl) detailsEl.textContent = 'Click a plane marker on the map to spawn its 3D A320 model.';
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

function syncFlightMarkers(flightList) {
  if (!styleReady || !mapboxgl) return;

  const activeIds = new Set(flightList.map((f) => f.id));

  markersById.forEach((marker, id) => {
    if (!activeIds.has(id) && selectedFlight?.id !== id) {
      marker.remove();
      markersById.delete(id);
      markerElementsById.delete(id);
    }
  });

  flightList.forEach((flight) => {
    let wrapper = markerElementsById.get(flight.id);
    let marker = markersById.get(flight.id);
    const livePos = computeFlightPosition(flight);

    if (!wrapper || !marker) {
      wrapper = document.createElement('div');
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
      icon.style.transition = 'none';

      wrapper.appendChild(icon);

      wrapper.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const latestFlight = flights.find((item) => item.id === flight.id) || flight;
        selectFlight(latestFlight);
      });

      marker = new mapboxgl.Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([livePos.lng, livePos.lat])
        .addTo(map);

      markerElementsById.set(flight.id, wrapper);
      markersById.set(flight.id, marker);
    } else {
      marker.setLngLat([livePos.lng, livePos.lat]);
    }

    const iconEl = wrapper.querySelector('.plane-marker');
    if (iconEl) {
      iconEl.style.transform = `rotate(${flight.heading - 45}deg)`;
    }

    const isSelected = selectedFlight?.id === flight.id;
    wrapper.style.opacity = isSelected ? '0' : '1';
    wrapper.style.pointerEvents = isSelected ? 'none' : 'auto';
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

    const marker = markersById.get(flight.id);
    if (marker) {
      marker.setLngLat([pos.lng, pos.lat]);
    }
  });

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

function setFlightsData(incomingFlights, fetchedAtMs = Date.now()) {
  if (!Array.isArray(incomingFlights) || incomingFlights.length === 0) return;

  const normalized = incomingFlights
    .map((raw) => normalizeFlight(raw, fetchedAtMs))
    .filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat));

  if (normalized.length === 0) return;

  flights = normalized;
  console.log(`SkyRadar 3D: ${flights.length} live aircraft loaded`);
  syncFlightMarkers(flights);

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

async function fetchLiveFlights() {
  if (isFetchingFlights || !styleReady) return;
  isFetchingFlights = true;

  try {
    const center = map.getCenter();
    const zoom = map.getZoom();
    // Use 250 NM when zoomed out, 180 NM when zoomed in closer
    const dist = zoom < 4.5 ? '250' : '180';

    const params = new URLSearchParams({
      lat: center.lat.toFixed(2),
      lon: center.lng.toFixed(2),
      dist
    });

    const res = await fetch(`/api/flights?${params.toString()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(9000)
    });
    if (!res.ok) {
      throw new Error(`Flights API HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!Array.isArray(data?.ac)) return;

    const liveItems = data.ac
      .filter((ac) => ac && ac.lat != null && ac.lon != null && ac.alt_baro !== 'ground')
      .slice(0, MAX_LIVE_MARKERS);

    if (liveItems.length > 0) {
      setFlightsData(liveItems, Number(data.fetchedAt) || Date.now());
    } else {
      console.warn('SkyRadar 3D: 0 airborne aircraft returned for current map center');
    }
  } catch (err) {
    console.warn('Live ADS-B feed slow/unavailable:', err.message);
  } finally {
    isFetchingFlights = false;
  }
}

map.on('moveend', () => {
  if (!styleReady || selectedFlight) return;
  clearTimeout(moveFetchDebounce);
  moveFetchDebounce = setTimeout(fetchLiveFlights, 600);
});

map.on('style.load', () => {
  styleReady = true;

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

  syncFlightPathsLayer();

  fetchLiveFlights();
  if (!livePollTimer) {
    livePollTimer = setInterval(fetchLiveFlights, LIVE_POLL_INTERVAL_MS);
  }
});

requestAnimationFrame(stepLiveMotion);