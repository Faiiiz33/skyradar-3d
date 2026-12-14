export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');

  try {
    const response = await fetch('https://opensky-network.org/api/states/all');
    if (!response.ok) {
      return res.status(response.status).json({ error: `OpenSky HTTP ${response.status}` });
    }

    const data = await response.json();
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Failed to reach OpenSky' });
  }
}