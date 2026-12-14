export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');

  const rawLat = Number(req.query?.lat);
  const rawLon = Number(req.query?.lon);
  const rawDist = Number(req.query?.dist);

  const lat = Number.isFinite(rawLat) ? Math.min(90, Math.max(-90, rawLat)) : 9.007;
  const lon = Number.isFinite(rawLon) ? Math.min(180, Math.max(-180, rawLon)) : 7.263;
  const dist = Number.isFinite(rawDist) ? Math.min(250, Math.max(25, Math.round(rawDist))) : 200;

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (live-flight-portfolio)'
  };

  const sources = [
    `https://api.adsb.lol/v2/point/${lat}/${lon}/${dist}`,
    `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${dist}`
  ];

  for (const url of sources) {
    try {
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) continue;

      const data = await response.json();
      if (!Array.isArray(data?.ac)) continue;

      const ac = data.ac
        .filter((item) => item && item.lat != null && item.lon != null && item.alt_baro !== 'ground')
        .slice(0, 80)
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

      return res.status(200).json({ ac, fetchedAt: Date.now() });
    } catch {
      // Try next upstream feed
    }
  }

  return res.status(502).json({ error: 'All live ADS-B upstream feeds timed out or failed' });
}