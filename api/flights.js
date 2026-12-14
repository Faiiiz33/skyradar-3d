// api/flights.js
import fs from 'node:fs';
import path from 'node:path';

// Load .env.local if present (useful for local Node runs; Vercel injects env vars automatically)
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  const lines = fs.readFileSync(envLocalPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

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

async function tryGetAccessToken() {
  const now = Date.now();
  if (cachedToken && now < tokenExpiresAt - 60_000) {
    return cachedToken;
  }

  const clientId = process.env.OPENSKY_CLIENT_ID;
  const clientSecret = process.env.OPENSKY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return null;
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  });

  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(6_000),
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.access_token) return null;

    cachedToken = data.access_token;
    tokenExpiresAt = now + (data.expires_in || 1800) * 1000;
    return cachedToken;
  } catch {
    return null;
  }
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
    const token = await tryGetAccessToken();

    const params = new URLSearchParams({
      lamin: bounds.lamin.toFixed(2),
      lomin: bounds.lomin.toFixed(2),
      lamax: bounds.lamax.toFixed(2),
      lomax: bounds.lomax.toFixed(2),
    });

    const headers = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let apiRes;
    try {
      apiRes = await fetch(`${STATES_URL}?${params.toString()}`, {
        headers,
        signal: AbortSignal.timeout(12_000),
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
        authUsed: Boolean(token),
        details: errorText,
      });
    }

    const payload = await apiRes.json();
    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    return res.status(200).json({
      ...payload,
      authUsed: Boolean(token),
    });
  } catch (err) {
    const details = formatFetchError(err?.step || 'unknown', err);
    console.error('Flight proxy error:', details);
    return res.status(500).json(details);
  }
}