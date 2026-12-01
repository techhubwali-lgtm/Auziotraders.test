import type {
  JpDirectListingsResponse,
  JpDirectSearchResponse,
  JpDirectSourceId,
} from '../types/portal';

export async function fetchJpDirectCachedListings(
  signal?: AbortSignal
): Promise<JpDirectListingsResponse> {
  const res = await fetch('/api/dealer-stock/listings', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Unable to load JP Direct Dealer stock (HTTP ${res.status})`);
  }
  return (await res.json()) as JpDirectListingsResponse;
}

export async function searchJpDirectFullStock(
  params: {
    query?: string;
    make?: string;
    model?: string;
    bodyType?: string;
    fuel?: string;
    transmission?: string;
    yearMin?: string;
    yearMax?: string;
    maxMileage?: string;
    maxPriceJpy?: number;
    source?: 'all' | JpDirectSourceId;
    page?: number;
  },
  signal?: AbortSignal
): Promise<JpDirectSearchResponse> {
  const qs = new URLSearchParams();
  if (params.query?.trim()) qs.set('query', params.query.trim());
  if (params.make && params.make !== 'ALL') qs.set('make', params.make);
  if (params.model && params.model !== 'ALL') qs.set('model', params.model);
  if (params.bodyType && params.bodyType !== 'ALL') qs.set('bodyType', params.bodyType);
  if (params.fuel && params.fuel !== 'ALL') qs.set('fuel', params.fuel);
  if (params.transmission && params.transmission !== 'ALL') qs.set('transmission', params.transmission);
  if (params.yearMin?.trim()) qs.set('yearMin', params.yearMin.trim());
  if (params.yearMax?.trim()) qs.set('yearMax', params.yearMax.trim());
  if (params.maxMileage?.trim()) qs.set('maxMileage', params.maxMileage.trim());
  if (params.maxPriceJpy && params.maxPriceJpy > 0) qs.set('maxPriceJpy', String(Math.round(params.maxPriceJpy)));
  if (params.source && params.source !== 'all') qs.set('source', params.source);
  qs.set('page', String(params.page || 1));

  const res = await fetch(`/api/dealer-stock/search?${qs.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Live Japan stock search failed (HTTP ${res.status})`);
  }
  return (await res.json()) as JpDirectSearchResponse;
}

export async function triggerJpDirectManualSync(
  bearerToken: string,
  options?: { force?: boolean; applePages?: number; flexPages?: number }
): Promise<{
  ok: boolean;
  skipped?: boolean;
  listingsStored: number;
  totalAvailableCount: number;
  message: string;
}> {
  const res = await fetch('/api/dealer-stock/sync', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      force: options?.force ?? true,
      applePages: options?.applePages,
      flexPages: options?.flexPages,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Sync failed (HTTP ${res.status})`);
  }
  return data;
}

export async function submitJpDirectInquiry(payload: {
  refId: string;
  source: string;
  make: string;
  model: string;
  trim?: string;
  year: number;
  quotedPriceFormatted: string;
  priceJpy: number;
  currency: string;
  name: string;
  company?: string;
  email: string;
  whatsapp: string;
  message: string;
  trackingCode?: string;
}): Promise<{
  ok: boolean;
  inquiryId: string;
  trackingCode: string;
  emailDispatched: boolean;
  message: string;
}> {
  const res = await fetch('/api/dealer-stock/inquiry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Could not submit inquiry.');
  }
  return data;
}
