const GLOBAL_SWEEP_POINTS = [
  { lat: 9.007, lon: 7.263, dist: 250 },    // West Africa / Abuja
  { lat: 48.856, lon: 2.352, dist: 250 },   // Paris / Western Europe
  { lat: 51.5, lon: -0.12, dist: 250 },     // UK
  { lat: 50.11, lon: 8.68, dist: 250 },     // Frankfurt / Central Europe
  { lat: 25.253, lon: 55.365, dist: 250 },   // UAE / Gulf
  { lat: 40.641, lon: -73.778, dist: 250 },  // US East Coast
  { lat: 41.978, lon: -87.904, dist: 250 },  // US Midwest
  { lat: 33.942, lon: -118.408, dist: 250 }, // US West Coast
  { lat: 35.676, lon: 139.65, dist: 250 },   // Tokyo / East Asia
  { lat: 1.359, lon: 103.989, dist: 250 }    // Singapore / SE Asia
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
    for (let i = 0; i < 4; i++) {
      targets.push(GLOBAL_SWEEP_POINTS[(sweepIndex + i) % GLOBAL_SWEEP_POINTS.length]);
    }
    sweepIndex = (sweepIndex + 4) % GLOBAL_SWEEP_POINTS.length;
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