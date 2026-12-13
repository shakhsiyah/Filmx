import { env, isPayloadConfigured } from './env';

/**
 * Thin typed fetch wrapper for the Payload REST API.
 * Content collections are read-only from the mobile client — no auth header
 * needed. Writes (content reports, anything behind auth later) go through
 * their own authenticated clients.
 */

export type PayloadListResponse<T> = {
  docs: T[];
  totalDocs: number;
  limit: number;
  totalPages: number;
  page: number;
  pagingCounter: number;
  hasPrevPage: boolean;
  hasNextPage: boolean;
  prevPage: number | null;
  nextPage: number | null;
};

export type PayloadQuery = {
  where?: Record<string, any>;
  sort?: string;
  limit?: number;
  page?: number;
  depth?: number;
  // Payload supports `select` to narrow fields; use sparingly from mobile.
  select?: Record<string, boolean>;
};

const encodeWhere = (where: Record<string, any>, prefix = 'where'): string => {
  const params: string[] = [];
  const walk = (value: any, path: string) => {
    if (value === null || value === undefined) return;
    if (typeof value !== 'object' || Array.isArray(value)) {
      const v = Array.isArray(value) ? value.join(',') : String(value);
      params.push(`${encodeURIComponent(path)}=${encodeURIComponent(v)}`);
      return;
    }
    for (const [k, v] of Object.entries(value)) {
      walk(v, `${path}[${k}]`);
    }
  };
  walk(where, prefix);
  return params.join('&');
};

const buildQueryString = (query?: PayloadQuery): string => {
  if (!query) return '';
  const parts: string[] = [];
  if (query.where) parts.push(encodeWhere(query.where));
  if (query.sort) parts.push(`sort=${encodeURIComponent(query.sort)}`);
  if (query.limit !== undefined) parts.push(`limit=${query.limit}`);
  if (query.page !== undefined) parts.push(`page=${query.page}`);
  if (query.depth !== undefined) parts.push(`depth=${query.depth}`);
  if (query.select) {
    for (const [k, v] of Object.entries(query.select)) {
      if (v) parts.push(`select[${encodeURIComponent(k)}]=true`);
    }
  }
  return parts.length ? `?${parts.join('&')}` : '';
};

class PayloadError extends Error {
  constructor(message: string, public readonly status: number, public readonly body?: unknown) {
    super(message);
    this.name = 'PayloadError';
  }
}

const request = async <T>(path: string, init?: RequestInit, timeoutMs = 15_000): Promise<T> => {
  if (!isPayloadConfigured()) {
    throw new Error('Payload not configured. Set EXPO_PUBLIC_PAYLOAD_URL.');
  }
  const url = `${env.payloadBaseUrl!.replace(/\/$/, '')}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        // Tell the native HTTP stack (iOS NSURLSession, Android OkHttp) not to
        // serve a stale cached response — always go to the origin for fresh data.
        'Cache-Control': 'no-cache',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (e: any) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') throw new Error(`Request timed out after ${timeoutMs / 1000}s (${url})`);
    throw e;
  }
  clearTimeout(timer);
  if (!res.ok) {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = await res.text().catch(() => null);
    }
    throw new PayloadError(`Payload ${res.status} on ${path}`, res.status, body);
  }
  return res.json() as Promise<T>;
};

export const payload = {
  find: <T>(collection: string, query?: PayloadQuery): Promise<PayloadListResponse<T>> =>
    request<PayloadListResponse<T>>(`/api/${collection}${buildQueryString(query)}`),

  findById: <T>(collection: string, id: string, depth = 1): Promise<T> =>
    request<T>(`/api/${collection}/${id}?depth=${depth}`),

  create: <T>(collection: string, data: Record<string, any>): Promise<{ doc: T; message: string }> =>
    request(`/api/${collection}`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Fetch a Payload Global by slug. Globals are singleton docs (e.g.
  // monetization-settings) living under /api/globals/<slug>.
  findGlobal: <T>(slug: string, depth = 0): Promise<T> =>
    request<T>(`/api/globals/${slug}?depth=${depth}`),
};

export { PayloadError };
