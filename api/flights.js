// api/flights.js
const TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const STATES_URL = 'https://opensky-network.org/api/states/all';

let cachedToken = null;
let tokenExpiresAt = 0;

function formatFetchError(step, err) {
  const cause = err?.cause || {};
  return {
    step,
    error: err?.message || 'Unknown fetch error',
    code: cause.code || err?.code || null,
    causeMessage: cause.message || null,
  };
}

async function fetchTokenWithRetry(body, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.code === 23;
      if (!isTimeout || attempt === retries) {
        err.step = 'token';
        throw err;
      }
    }
  }
}

async function getAccessToken() {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const clientId = process.env.OPENSKY_CLIENT_ID;
  const clientSecret = process.env.OPENSKY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    const missingErr = new Error('Missing OPENSKY_CLIENT_ID or OPENSKY_CLIENT_SECRET');
    missingErr.step = 'config';
    throw missingErr;
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  });

  const res = await fetchTokenWithRetry(body, 1);

  if (!res.ok) {
    const text = await res.text();
    const authErr = new Error(`OpenSky OAuth token error: ${res.status} — ${text}`);
    authErr.step = 'token';
    throw authErr;
  }

  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + (data.expires_in || 1800) * 1000;
  return cachedToken;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { lamin, lomin, lamax, lomax } = req.query;

  if (
    lamin === undefined ||
    lomin === undefined ||
    lamax === undefined ||
    lomax === undefined
  ) {
    return res
      .status(400)
      .json({ error: 'Required query params: lamin, lomin, lamax, lomax' });
  }

  const bounds = {
    lamin: Number(lamin),
    lomin: Number(lomin),
    lamax: Number(lamax),
    lomax: Number(lomax),
  };

  if (Object.values(bounds).some((n) => Number.isNaN(n))) {
    return res.status(400).json({ error: 'Bounding box values must be numbers' });
  }

  try {
    const token = await getAccessToken();

    const params = new URLSearchParams({
      lamin: bounds.lamin.toFixed(2),
      lomin: bounds.lomin.toFixed(2),
      lamax: bounds.lamax.toFixed(2),
      lomax: bounds.lomax.toFixed(2),
    });

    let apiRes;
    try {
      apiRes = await fetch(`${STATES_URL}?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      err.step = 'states';
      throw err;
    }

    const remaining = apiRes.headers.get('X-Rate-Limit-Remaining');
    if (remaining) {
      res.setHeader('X-Rate-Limit-Remaining', remaining);
    }

    if (!apiRes.ok) {
      const errorText = await apiRes.text();
      return res.status(apiRes.status).json({
        error: 'OpenSky states request failed',
        status: apiRes.status,
        details: errorText,
      });
    }

    const payload = await apiRes.json();
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=15');
    return res.status(200).json(payload);
  } catch (err) {
    const details = formatFetchError(err?.step || 'unknown', err);
    console.error('Flight proxy error:', details);
    return res.status(500).json(details);
  }
}