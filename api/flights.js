export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=12, stale-while-revalidate=24');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (live-flight-portfolio)'
  };

  // Query multiple busy global airspace hubs so traffic appears across regions, not just one spot
  const hubs = [
    { lat: 9.007, lon: 7.263, dist: 250 },   // West Africa (Abuja / Lagos)
    { lat: 50.5, lon: 8.5, dist: 250 },      // Europe
    { lat: 25.2, lon: 55.3, dist: 250 },     // Middle East (Dubai / Gulf)
    { lat: 40.6, lon: -73.8, dist: 250 },    // US East Coast (NYC)
    { lat: 35.6, lon: 139.7, dist: 250 }     // East Asia (Tokyo)
  ];

  const seenHex = new Set();
  const combined = [];

  async function fetchHub(hub) {
    const urls = [
      `https://api.adsb.lol/v2/point/${hub.lat}/${hub.lon}/${hub.dist}`,
      `https://opendata.adsb.fi/api/v3/lat/${hub.lat}/lon/${hub.lon}/dist/${hub.dist}`
    ];

    for (const url of urls) {
      try {
        const response = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(3500)
        });
        if (!response.ok) continue;

        const data = await response.json();
        if (Array.isArray(data?.ac)) {
          return data.ac;
        }
      } catch {
        // Try fallback feed for this hub
      }
    }
    return [];
  }

  const results = await Promise.all(hubs.map(fetchHub));

  for (const list of results) {
    for (const item of list) {
      if (!item || item.lat == null || item.lon == null || item.alt_baro === 'ground') continue;
      const key = String(item.hex || `${item.lat}_${item.lon}_${item.flight || ''}`).trim();
      if (seenHex.has(key)) continue;
      seenHex.add(key);

      combined.push({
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
      });

      if (combined.length >= 120) break;
    }
    if (combined.length >= 120) break;
  }

  if (combined.length === 0) {
    return res.status(502).json({ error: 'All live ADS-B upstream feeds timed out or failed' });
  }

  return res.status(200).json({ ac: combined, fetchedAt: Date.now() });
}