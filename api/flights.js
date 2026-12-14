const GLOBAL_SWEEP_POINTS = [
  // Africa & Middle East
  { lat: 9.007, lon: 7.263, dist: 250 },     // Abuja / West Africa
  { lat: 6.577, lon: 3.321, dist: 250 },     // Lagos
  { lat: -1.319, lon: 36.927, dist: 250 },   // Nairobi / East Africa
  { lat: -26.139, lon: 28.246, dist: 250 },  // Johannesburg / Southern Africa
  { lat: 30.121, lon: 31.405, dist: 250 },   // Cairo / North Africa
  { lat: 25.253, lon: 55.365, dist: 250 },   // UAE / Gulf
  { lat: 25.273, lon: 51.608, dist: 250 },   // Qatar / Doha
  { lat: 24.957, lon: 46.698, dist: 250 },   // Riyadh / Saudi Arabia

  // Europe
  { lat: 51.5, lon: -0.12, dist: 250 },      // UK / London
  { lat: 48.856, lon: 2.352, dist: 250 },    // France / Paris
  { lat: 50.11, lon: 8.68, dist: 250 },      // Germany / Frankfurt
  { lat: 40.493, lon: -3.566, dist: 250 },   // Spain / Madrid
  { lat: 41.8, lon: 12.238, dist: 250 },      // Italy / Rome
  { lat: 52.308, lon: 4.764, dist: 250 },     // Netherlands / Amsterdam
  { lat: 41.275, lon: 28.751, dist: 250 },    // Turkey / Istanbul

  // Asia-Pacific
  { lat: 28.556, lon: 77.1, dist: 250 },      // Delhi / North India
  { lat: 19.089, lon: 72.865, dist: 250 },    // Mumbai / West India
  { lat: 1.359, lon: 103.989, dist: 250 },   // Singapore / SE Asia
  { lat: 13.69, lon: 100.75, dist: 250 },     // Bangkok
  { lat: 22.308, lon: 113.918, dist: 250 },   // Hong Kong
  { lat: 31.144, lon: 121.808, dist: 250 },   // Shanghai
  { lat: 35.676, lon: 139.65, dist: 250 },    // Tokyo
  { lat: -33.946, lon: 151.177, dist: 250 },  // Sydney / Australia

  // Americas
  { lat: 40.641, lon: -73.778, dist: 250 },  // New York / US East
  { lat: 41.978, lon: -87.904, dist: 250 },  // Chicago / US Midwest
  { lat: 25.795, lon: -80.29, dist: 250 },    // Miami / Caribbean corridor
  { lat: 33.942, lon: -118.408, dist: 250 }, // Los Angeles / US West
  { lat: 19.436, lon: -99.072, dist: 250 },  // Mexico City
  { lat: -23.435, lon: -46.473, dist: 250 }  // Sao Paulo / South America
];

let sweepIndex = 0;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (contact@skyradar.local)'
  };

  const routeCallsign = req.query?.routeCallsign
    ? String(req.query.routeCallsign).trim().toUpperCase()
    : '';

  if (routeCallsign) {
    try {
      const rRes = await fetch(
        `https://opensky-network.org/api/routes?callsign=${encodeURIComponent(routeCallsign)}`,
        { headers, signal: AbortSignal.timeout(3500) }
      );
      if (rRes.ok) {
        const rData = await rRes.json();
        if (Array.isArray(rData?.route) && rData.route.length >= 2) {
          return res.status(200).json({
            callsign: routeCallsign,
            origin: rData.route[0],
            destination: rData.route[rData.route.length - 1]
          });
        }
      }
    } catch {
      // Ignore route lookup timeout/error
    }
    return res.status(200).json({ origin: null, destination: null });
  }

  const rawLat = Number(req.query?.lat);
  const rawLon = Number(req.query?.lon);
  const rawDist = Number(req.query?.dist);
  const globalMode = req.query?.global === '1';

  const targets = [];

  if (Number.isFinite(rawLat) && Number.isFinite(rawLon)) {
    const clampedLat = Math.min(85, Math.max(-85, rawLat));
    const clampedLon = ((((rawLon + 180) % 360) + 360) % 360) - 180;
    const clampedDist = Number.isFinite(rawDist)
      ? Math.min(250, Math.max(50, Math.round(rawDist)))
      : 250;
    targets.push({ lat: clampedLat, lon: clampedLon, dist: clampedDist });
  }

  if (globalMode || targets.length === 0) {
    const batchSize = 6;
    for (let i = 0; i < batchSize; i++) {
      targets.push(GLOBAL_SWEEP_POINTS[(sweepIndex + i) % GLOBAL_SWEEP_POINTS.length]);
    }
    sweepIndex = (sweepIndex + batchSize) % GLOBAL_SWEEP_POINTS.length;
  }

  async function fetchPoint(pt) {
    const urls = [
      `https://api.adsb.lol/v2/point/${pt.lat.toFixed(3)}/${pt.lon.toFixed(3)}/${pt.dist}`,
      `https://opendata.adsb.fi/api/v3/lat/${pt.lat.toFixed(3)}/lon/${pt.lon.toFixed(3)}/dist/${pt.dist}`
    ];

    for (const url of urls) {
      try {
        const response = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(4500)
        });
        if (!response.ok) continue;

        const data = await response.json();
        if (!Array.isArray(data?.ac)) continue;

        const items = data.ac
          .filter((item) => item && item.lat != null && item.lon != null && item.alt_baro !== 'ground')
          .slice(0, 120)
          .map((item) => ({
            hex: item.hex,
            flight: item.flight,
            r: item.r,
            t: item.t || 'A320',
            lat: item.lat,
            lon: item.lon,
            alt_baro: item.alt_baro,
            gs: item.gs,
            track: item.track,
            nav_heading: item.nav_heading,
            baro_rate: item.baro_rate,
            squawk: item.squawk
          }));

        if (items.length > 0) return items;
      } catch {
        // Try next source
      }
    }
    return [];
  }

  const lists = await Promise.all(targets.map(fetchPoint));
  const seen = new Set();
  const ac = [];

  for (const list of lists) {
    for (const item of list) {
      const key = String(item.hex || `${item.lat}_${item.lon}_${item.flight || ''}`).trim();
      if (seen.has(key)) continue;
      seen.add(key);
      ac.push(item);
      if (ac.length >= 600) break;
    }
    if (ac.length >= 600) break;
  }

  return res.status(200).json({ ac, fetchedAt: Date.now() });
}