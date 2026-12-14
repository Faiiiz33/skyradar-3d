const HUBS = [
  { name: 'west-africa', lat: 9.007, lon: 7.263, dist: 250 },
  { name: 'europe', lat: 50.5, lon: 8.5, dist: 250 },
  { name: 'middle-east', lat: 25.2, lon: 55.3, dist: 250 },
  { name: 'us-east', lat: 40.6, lon: -73.8, dist: 250 },
  { name: 'east-asia', lat: 35.6, lon: 139.7, dist: 250 }
];

let hubCursor = 0;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');

  const headers = {
    'User-Agent': 'SkyRadar3D/1.0 (contact@skyradar.local)'
  };

  const startIndex = hubCursor % HUBS.length;
  hubCursor = (hubCursor + 1) % HUBS.length;

  const orderedHubs = [
    ...HUBS.slice(startIndex),
    ...HUBS.slice(0, startIndex)
  ];

  for (const hub of orderedHubs) {
    const urls = [
      `https://api.adsb.lol/v2/point/${hub.lat}/${hub.lon}/${hub.dist}`,
      `https://opendata.adsb.fi/api/v3/lat/${hub.lat}/lon/${hub.lon}/dist/${hub.dist}`
    ];

    for (const url of urls) {
      try {
        const response = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(6500)
        });
        if (!response.ok) continue;

        const data = await response.json();
        if (!Array.isArray(data?.ac)) continue;

        const ac = data.ac
          .filter((item) => item && item.lat != null && item.lon != null && item.alt_baro !== 'ground')
          .slice(0, 25)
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

        if (ac.length > 0) {
          return res.status(200).json({
            hub: hub.name,
            ac,
            fetchedAt: Date.now()
          });
        }
      } catch {
        // Try backup source or next hub
      }
    }
  }

  return res.status(503).json({ error: 'ADS-B upstream temporarily busy' });
}