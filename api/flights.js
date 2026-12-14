export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (contact@skyradar.local)'
  };

  // Optional single callsign route lookup via OpenSky metadata endpoint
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

  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) {
    return res.status(200).json({ ac: [], fetchedAt: Date.now() });
  }

  const clampedLat = Math.min(85, Math.max(-85, rawLat));
  const clampedLon = ((((rawLon + 180) % 360) + 360) % 360) - 180;
  const clampedDist = Number.isFinite(rawDist)
    ? Math.min(250, Math.max(50, Math.round(rawDist)))
    : 250;

  const urls = [
    `https://api.adsb.lol/v2/point/${clampedLat.toFixed(3)}/${clampedLon.toFixed(3)}/${clampedDist}`,
    `https://opendata.adsb.fi/api/v3/lat/${clampedLat.toFixed(3)}/lon/${clampedLon.toFixed(3)}/dist/${clampedDist}`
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

      const seen = new Set();
      const ac = [];

      for (const item of data.ac) {
        if (!item || item.lat == null || item.lon == null || item.alt_baro === 'ground') continue;
        const key = String(item.hex || `${item.lat}_${item.lon}_${item.flight || ''}`).trim();
        if (seen.has(key)) continue;
        seen.add(key);

        ac.push({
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

        if (ac.length >= 250) break;
      }

      if (ac.length > 0) {
        return res.status(200).json({
          ac,
          area: { lat: clampedLat, lon: clampedLon, dist: clampedDist },
          fetchedAt: Date.now()
        });
      }
    } catch {
      // Try fallback source
    }
  }

  return res.status(200).json({ ac: [], fetchedAt: Date.now() });
}