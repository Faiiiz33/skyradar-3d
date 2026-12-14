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

// How often to poll live ADS-B data (in milliseconds)
const LIVE_POLL_INTERVAL_MS = 20000;
const MAX_LIVE_MARKERS = 150;
const FEET_TO_METERS = 0.3048;

function formatAirportLabel(code) {
  return code ? String(code).trim() : 'Unknown';
}

function normalizeFlight(raw) {
  const fromCode = raw.fromCode || raw.estDepartureAirport || null;
  const toCode = raw.toCode || raw.estArrivalAirport || raw.airport || null;

  const lng = Number(raw.lng ?? raw.longitude ?? raw.lon);
  const lat = Number(raw.lat ?? raw.latitude);

  let altMeters = 2000;
  if (raw.alt != null && Number.isFinite(Number(raw.alt))) {
    altMeters = Math.round(Number(raw.alt));
  } else if (raw.baro_altitude != null && Number.isFinite(Number(raw.baro_altitude))) {
    altMeters = Math.round(Number(raw.baro_altitude));
  } else if (raw.alt_baro != null && raw.alt_baro !== 'ground' && Number.isFinite(Number(raw.alt_baro))) {
    altMeters = Math.round(Number(raw.alt_baro) * FEET_TO_METERS);
  }

  const heading = Number(raw.heading ?? raw.true_track ?? raw.track ?? 0);
  const rawCallsign = raw.callsign ?? raw.flight ?? raw.hex ?? raw.icao24 ?? 'FLT';

  return {
    id: String(raw.id || raw.hex || raw.icao24 || `${rawCallsign}_${lng}_${lat}`),
    callsign: String(rawCallsign).trim() || 'FLT',
    airline: raw.airline || (raw.r ? `Reg ${String(raw.r).trim()}` : 'Live ADS-B Traffic'),
    from: formatAirportLabel(fromCode),
    fromCoords: Array.isArray(raw.fromCoords) ? raw.fromCoords : null,
    to: formatAirportLabel(toCode),
    toCoords: Array.isArray(raw.toCoords) ? raw.toCoords : null,
    lng,
    lat,
    alt: Number.isFinite(altMeters) ? altMeters : 2000,
    lowAlt: Number(raw.lowAlt ?? 120),
    heading: Number.isFinite(heading) ? Math.round(heading) : 0,
    airport: toCode || fromCode || 'N/A'
  };
}

let flights = [];
let selectedFlight = null;
let cameraAnimFrame = null;
let loadedGlbTemplate = null;
let renderErrorLogged = false;
let styleReady = false;
let livePollTimer = null;

const markerElementsById = new Map();
const markersById = new Map();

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
        .setLngLat([flight.lng, flight.lat])
        .addTo(map);

      markerElementsById.set(flight.id, wrapper);
      markersById.set(flight.id, marker);
    } else {
      marker.setLngLat([flight.lng, flight.lat]);
    }

    const iconEl = wrapper.querySelector('.plane-marker');
    if (iconEl) {
      iconEl.style.transform = `rotate(${flight.heading - 45}deg)`;
    }

    const isSelected = selectedFlight?.id === flight.id;
    wrapper.style.opacity = isSelected ? '0' : '1';
    wrapper.style.pointerEvents = isSelected ? 'none' : 'auto';

    if (isSelected) {
      selectedFlight = flight;
    }
  });
}

function setFlightsData(incomingFlights) {
  if (!Array.isArray(incomingFlights) || incomingFlights.length === 0) return;

  const normalized = incomingFlights
    .map(normalizeFlight)
    .filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat));

  if (normalized.length === 0) return;

  flights = normalized;
  syncFlightMarkers(flights);
  syncFlightPathsLayer();

  if (selectedFlight) {
    const updatedSelected = flights.find((f) => f.id === selectedFlight.id);
    if (updatedSelected) {
      selectedFlight = updatedSelected;
      map.triggerRepaint();
    }
  }
}

async function fetchLiveFlights() {
  try {
    const center = map.getCenter();
    const params = new URLSearchParams({
      lat: center.lat.toFixed(3),
      lon: center.lng.toFixed(3),
      dist: '250'
    });

    const res = await fetch(`/api/flights?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Flights API HTTP ${res.status}`);
    }

    const data = await res.json();
    if (!Array.isArray(data?.ac)) return;

    const liveItems = data.ac
      .filter((ac) => ac && ac.lat != null && ac.lon != null && ac.alt_baro !== 'ground')
      .slice(0, MAX_LIVE_MARKERS);

    if (liveItems.length > 0) {
      setFlightsData(liveItems);
    }
  } catch (err) {
    console.warn('Live ADS-B feed unavailable:', err.message);
  }
}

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