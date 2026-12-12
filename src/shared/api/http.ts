import { defaultJsonLimit, segment, type QueryValue } from '@stuhelper/sdk/transport';
import {
  BrowserHttp, createBrowserTransport as createScopedBrowserTransport, readLimited, saveBlob,
  type BrowserHttpOptions as HttpOptions, type BrowserRequestOptions,
} from '@stuhelper/sdk/transport/browser';

import { adminFailure, ApiError } from './errors';

export { createScopedBrowserTransport, readLimited, saveBlob, segment, type HttpOptions, type QueryValue };

export type Query = Record<string, QueryValue>;

export interface RequestOptions extends Omit<BrowserRequestOptions, 'query' | 'jsonMaxBytes'> {
  query?: Query | URLSearchParams;
  /** Explicit JSON response budget for bounded detail contracts, at most 16 MiB. */
  maxJsonBytes?: number;
}

export function queryString(values: Query | URLSearchParams = {}) {
  if (values instanceof URLSearchParams) return values.size > 0 ? `?${values.toString()}` : '';
  const entries = Object.entries(values)
    .filter(
      (entry): entry is [string, boolean | number | string] =>
        entry[1] !== undefined && entry[1] !== null && entry[1] !== '',
    )
    .map(([key, value]) => [key, String(value)]);
  return entries.length > 0
    ? `?${new URLSearchParams(entries).toString()}`
    : '';
}

// Keep repeated keys and intentional empty values in URLSearchParams.
function request(path: string, options: RequestOptions): [string, BrowserRequestOptions] {
  const { query, maxJsonBytes, ...rest } = options;
  const suffix = queryString(query);
  return [
    suffix && path.includes('?') ? `${path}&${suffix.slice(1)}` : path + suffix,
    { ...rest, jsonMaxBytes: maxJsonBytes },
  ];
}

export class Http {
  private readonly browser: BrowserHttp;

  constructor(fetcher: typeof fetch, options: HttpOptions = {}) {
    this.browser = new BrowserHttp(fetcher, { ...options, client: 'admin' });
  }

  blob(path: string, limit: number, options: RequestOptions = {}) {
    const [url, init] = request(path, options);
    return this.browser.blob(url, limit, init).catch(adminFailure);
  }

  async json<T>(
    path: string,
    validate: (value: unknown, headers: Headers, status: number) => T,
    options: RequestOptions = {},
  ): Promise<T> {
    const limit = options.maxJsonBytes ?? defaultJsonLimit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 16 * 1024 * 1024)
      throw new ApiError('invalid_input');
    const [url, init] = request(path, options);
    return this.browser.json(url, validate, init).catch(adminFailure);
  }

  send(path: string, options: RequestOptions = {}) {
    return this.browser.send(...request(path, options)).catch(adminFailure);
  }
}
