const ALL_HUBS = [
  { name: 'europe', lat: 50.5, lon: 8.5, dist: 250 },
  { name: 'middle-east', lat: 25.2, lon: 55.3, dist: 250 },
  { name: 'us-east', lat: 40.6, lon: -73.8, dist: 250 },
  { name: 'west-africa', lat: 9.007, lon: 7.263, dist: 250 },
  { name: 'east-asia', lat: 35.6, lon: 139.7, dist: 250 }
];

let extraCursor = 3;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (contact@skyradar.local)'
  };

  const isInit = req.query?.init === '1';
  const hubsToQuery = isInit
    ? ALL_HUBS.slice(0, 3)
    : [ALL_HUBS[extraCursor % ALL_HUBS.length]];

  if (!isInit) {
    extraCursor = (extraCursor + 1) % ALL_HUBS.length;
  }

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

        const filtered = data.ac
          .filter((item) => item && item.lat != null && item.lon != null && item.alt_baro !== 'ground')
          .slice(0, 20)
          .map((item) => ({
            hex: item.hex,
            flight: item.flight,
            r: item.r,
            t: 'A320',
            lat: item.lat,
            lon: item.lon,
            alt_baro: item.alt_baro,
            gs: item.gs,
            track: item.track,
            nav_heading: item.nav_heading,
            baro_rate: item.baro_rate,
            squawk: item.squawk
          }));

        if (filtered.length > 0) return filtered;
      } catch {
        // Try backup source
      }
    }
    return [];
  }

  const results = await Promise.all(hubsToQuery.map(fetchHub));
  const seen = new Set();
  const ac = [];

  const maxLen = Math.max(...results.map((r) => r.length), 0);
  for (let i = 0; i < maxLen && ac.length < 60; i++) {
    for (let h = 0; h < results.length && ac.length < 60; h++) {
      const item = results[h][i];
      if (!item) continue;
      const key = String(item.hex || `${item.lat}_${item.lon}`).trim();
      if (seen.has(key)) continue;
      seen.add(key);
      ac.push(item);
    }
  }

  return res.status(200).json({ ac, fetchedAt: Date.now() });
}