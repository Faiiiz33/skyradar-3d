export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (live-flight-portfolio)'
  };

  const hubs = [
    { name: 'west-africa', lat: 9.007, lon: 7.263, dist: 250 },
    { name: 'europe', lat: 50.5, lon: 8.5, dist: 250 },
    { name: 'middle-east', lat: 25.2, lon: 55.3, dist: 250 },
    { name: 'us-east', lat: 40.6, lon: -73.8, dist: 250 },
    { name: 'east-asia', lat: 35.6, lon: 139.7, dist: 250 }
  ];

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
        if (!Array.isArray(data?.ac)) continue;

        return data.ac
          .filter((item) => item && item.lat != null && item.lon != null && item.alt_baro !== 'ground')
          .slice(0, 20)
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
      } catch {
        // Try fallback feed for this hub
      }
    }
    return [];
  }

  const hubLists = await Promise.all(hubs.map(fetchHub));

  // Round-robin across hubs so every region gets represented instead of one hub taking all slots
  const seenHex = new Set();
  const balanced = [];
  const maxPerHub = Math.max(...hubLists.map((list) => list.length), 0);

  for (let i = 0; i < maxPerHub && balanced.length < 80; i++) {
    for (let h = 0; h < hubLists.length && balanced.length < 80; h++) {
      const item = hubLists[h][i];
      if (!item) continue;
      const key = String(item.hex || `${item.lat}_${item.lon}_${item.flight || ''}`).trim();
      if (seenHex.has(key)) continue;
      seenHex.add(key);
      balanced.push(item);
    }
  }

  if (balanced.length === 0) {
    return res.status(502).json({ error: 'All live ADS-B upstream feeds timed out or failed' });
  }

  return res.status(200).json({ ac: balanced, fetchedAt: Date.now() });
}