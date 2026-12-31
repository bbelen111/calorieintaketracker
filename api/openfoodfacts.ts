// Vercel Serverless Function: OpenFoodFacts API Proxy
// Proxies barcode lookups and keeps request headers/config centralized.

import { firstText, isRecord } from './_values.ts';
import type { ApiRequest, ApiResponse } from './_types.ts';

const OPENFOODFACTS_API_BASE =
  process.env.OPENFOODFACTS_API_BASE || 'https://world.openfoodfacts.org';

const OPENFOODFACTS_USER_AGENT =
  process.env.OPENFOODFACTS_USER_AGENT ||
  'EnergyMapCalorieTracker/1.0 (https://calorieintaketracker.vercel.app)';

const PRODUCT_FIELDS = [
  'code',
  'product_name',
  'brands',
  'nutriments',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'quantity',
].join(',');

function normalizeBarcode(barcode: unknown) {
  return String(barcode ?? '')
    .replace(/\D/g, '')
    .trim();
}

async function fetchProductByBarcode(barcode: string) {
  const url = new URL(
    `/api/v2/product/${encodeURIComponent(barcode)}.json`,
    OPENFOODFACTS_API_BASE
  );
  url.searchParams.set('fields', PRODUCT_FIELDS);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': OPENFOODFACTS_USER_AGENT,
    },
  });

  const payload: unknown = await response.json().catch(() => ({}));
  return { response, payload };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { action, barcode } = req.query ?? {};
  const normalizedAction = String(action || 'barcode').toLowerCase();

  if (normalizedAction !== 'barcode') {
    return res.status(400).json({
      error: 'Invalid action',
      validActions: ['barcode'],
    });
  }

  const normalizedBarcode = normalizeBarcode(barcode);
  if (!normalizedBarcode || normalizedBarcode.length < 8) {
    return res.status(400).json({ error: 'Valid barcode parameter required' });
  }

  try {
    const { response, payload } =
      await fetchProductByBarcode(normalizedBarcode);
    const reply = isRecord(payload) ? payload : {};

    const isDev = process.env.NODE_ENV === 'development';

    if (!response.ok) {
      const errorMessage =
        !isDev && response.status >= 500
          ? 'Upstream service error'
          : (firstText(reply.status_verbose) ??
            `OpenFoodFacts error: ${response.status}`);
      return res.status(response.status).json({
        error: errorMessage,
        ...(isDev ? { details: payload } : {}),
      });
    }

    if (reply.status !== 1 || !reply.product) {
      return res.status(404).json({
        error: 'Barcode not found in OpenFoodFacts database',
        ...(isDev ? { details: payload } : {}),
      });
    }

    return res.status(200).json(payload);
  } catch (error) {
    console.error('OpenFoodFacts proxy error:', error);
    return res.status(500).json({
      error: 'Internal server error',
      message:
        process.env.NODE_ENV === 'development'
          ? firstText(isRecord(error) && error.message)
          : undefined,
    });
  }
}
