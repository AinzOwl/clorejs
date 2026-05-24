// Browser detection — this SDK uses Node-only modules (fs, path) and is NOT safe for browser use.
// Keys would be exposed to frontend code. Throw early if loaded in a browser-like global.
{
  const _g: Record<string, unknown> = globalThis as unknown as Record<string, unknown>;
  if (_g['window'] !== undefined && _g['document'] !== undefined) {
    throw new Error(
      'clore-ai-js is not intended for browser use. API keys would be exposed in frontend code. ' +
      'Use this SDK only in server-side Node.js environments.',
    );
  }
}

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CloreClientOptions, CloreClientDefaults, MarketplaceFilters, CreateOrderParams, SetServerSettingsParams, Wallet, MarketplaceServer, MyServer, ServerConfig, Order, SpotMarket, APIResponse } from './types.js';
import {
  AuthError,
  CloreAPIError,
  DBError,
  RateLimitError,
  RetryableError,
  fromCode,
} from './errors.js';

const DEFAULT_BASE_URL = 'https://api.clore.ai/v1';
const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_MAX_RETRIES = 3;

const DEFAULTS: CloreClientDefaults = {
  base_url: DEFAULT_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
  max_retries: DEFAULT_MAX_RETRIES,
};

// ─── Utilities ───────────────────────────────────────────────────────────────

function resolveApiKey(apiKey?: string | null): string | null {
  if (apiKey) return apiKey;
  const env = process.env['CLORE_API_KEY'];
  if (env) return env;
  try {
    const configPath = path.join(process.env['HOME'] ?? '', '.clore', 'config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (raw.api_key) return raw.api_key as string;
    }
  } catch { /* ignore */ }
  return null;
}

function flatGpuArray(arr: unknown[]): string[] {
  const result: string[] = [];
  for (const item of arr) {
    if (Array.isArray(item)) result.push(...flatGpuArray(item));
    else result.push(String(item));
  }
  return result;
}

function enrichMarketplaceServer(srv: MarketplaceServer): MarketplaceServer {
  const gpuArray = srv.gpu_array ?? [];
  const flat = flatGpuArray(gpuArray);
  srv.gpu_count = flat.length;
  srv.gpu_model = flat[0] ?? null;
  srv.ram_gb = srv.specs?.ram ?? null;
  srv.price_usd = srv.price?.usd?.on_demand_usd ?? null;
  srv.spot_price_usd = srv.price?.usd?.spot ?? null;
  srv.available = !srv.rented;
  srv.location = srv.specs?.net?.cc ?? null;
  return srv;
}

function enrichMyServer(srv: MyServer): MyServer {
  const gpuArray = srv.gpu_array ?? [];
  const flat = flatGpuArray(gpuArray);
  srv.gpu_model = flat[0] ?? null;
  srv.ram_gb = srv.specs?.ram ?? null;
  if (!srv.connected) {
    srv.status = 'Disconnected';
  } else if (!srv.online) {
    srv.status = 'Offline';
  } else if (srv.working_properly === false) {
    srv.status = 'Not Working';
  } else {
    srv.status = 'Online';
  }
  return srv;
}

function enrichServerConfig(cfg: ServerConfig): ServerConfig {
  const gpuArray = cfg.gpu_array ?? [];
  const flat = flatGpuArray(gpuArray);
  cfg.gpu_model = flat[0] ?? null;
  const pricingEntries = Object.values(cfg.usd_pricing ?? {});
  cfg.on_demand_price = pricingEntries.find(p => p?.on_demand !== undefined)?.on_demand ?? null;
  cfg.spot_price = pricingEntries.find(p => p?.spot !== undefined)?.spot ?? null;
  return cfg;
}

function enrichOrder(order: Order): Order {
  if (order.si !== undefined && order.server_id === undefined) {
    order.server_id = order.si;
  }
  return order;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sleep(ms: number): Promise<void> {
  await delay(ms);
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeout?: number },
  apiKey?: string | null,
): Promise<Response> {
  const headers = new Headers(options.headers as Record<string, string>);
  if (apiKey) headers.set('auth', apiKey);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const timeout = options.timeout ?? DEFAULTS.timeout;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    return await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildUrl(base: string, endpoint: string, params?: Record<string, string | number | boolean>): string {
  const cleanBase = base.replace(/\/+$/, '');
  const cleanEndpoint = endpoint.replace(/^\/+/, '');
  const url = new URL(`${cleanBase}/${cleanEndpoint}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

// ─── Rate Limiter ────────────────────────────────────────────────────────────

class RateLimiter {
  private queue = Promise.resolve();
  private lastRequest = 0;
  private lastCreateOrder = 0;
  private backoffUntil = 0;
  private readonly minInterval = 1_000;
  private readonly createOrderDelay = 5_000;
  private readonly backoffWindow = 2_000;

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.then(() => {}, () => {});
    return p;
  }

  wait(): Promise<void> {
    return this.enqueue(async () => {
      const now = Date.now();
      const backoffRemaining = this.backoffUntil - now;
      if (backoffRemaining > 0) await sleep(backoffRemaining);
      const sinceLast = Date.now() - this.lastRequest;
      if (sinceLast < this.minInterval) await sleep(this.minInterval - sinceLast);
      this.lastRequest = Date.now();
    });
  }

  waitForCreateOrder(): Promise<void> {
    return this.enqueue(async () => {
      const now = Date.now();
      const backoffRemaining = this.backoffUntil - now;
      if (backoffRemaining > 0) await sleep(backoffRemaining);
      const sinceLast = Date.now() - this.lastRequest;
      if (sinceLast < this.minInterval) await sleep(this.minInterval - sinceLast);
      const sinceLastOrder = Date.now() - this.lastCreateOrder;
      if (sinceLastOrder < this.createOrderDelay) await sleep(this.createOrderDelay - sinceLastOrder);
      // Update BOTH timestamps after all waiting so subsequent normal requests
      // correctly see the create_order as the last request time.
      const requestTime = Date.now();
      this.lastRequest = requestTime;
      this.lastCreateOrder = requestTime;
    });
  }

  setBackoff(): void {
    this.backoffUntil = Date.now() + this.backoffWindow;
  }
}

// ─── Base Client ──────────────────────────────────────────────────────────────

abstract class BaseCloreClient {
  protected readonly _api_key: string | null;
  public readonly base_url: string;
  public readonly timeout: number;
  public readonly max_retries: number;
  protected readonly _rate_limiter: RateLimiter;

  constructor(options: CloreClientOptions = {}) {
    const resolvedKey = resolveApiKey(options.api_key);
    const base = options.base_url ?? DEFAULTS.base_url;

    if (options.base_url != null && !options.base_url.startsWith('https://') && !options.allow_http) {
      throw new AuthError('base_url must use https://. Pass allow_http: true to override.');
    }

    this._api_key = resolvedKey;
    this.base_url = base;
    this.timeout = options.timeout ?? DEFAULTS.timeout;
    this.max_retries = options.max_retries ?? DEFAULTS.max_retries;
    this._rate_limiter = new RateLimiter();
  }

  get has_api_key(): boolean {
    return this._api_key !== null;
  }

  protected abstract _request<T>(
    method: string,
    path: string,
    options?: {
      body?: unknown;
      query?: Record<string, string | number | boolean>;
      requireAuth?: boolean;
      unwrapKey?: string;
      rateLimitType?: 'normal' | 'create_order';
    },
  ): Promise<T>;

  async wallets(): Promise<Wallet[]> {
    return this._request<Wallet[]>('GET', '/wallets', { requireAuth: true, unwrapKey: 'wallets' });
  }

  async marketplace(filters?: MarketplaceFilters): Promise<MarketplaceServer[]> {
    const result = await this._request<MarketplaceServer[]>('GET', '/marketplace', { requireAuth: false, unwrapKey: 'servers' });
    return this._filterMarketplace(result, filters);
  }

  private _filterMarketplace(servers: MarketplaceServer[], filters?: MarketplaceFilters): MarketplaceServer[] {
    let list = servers.map(enrichMarketplaceServer);
    if (!filters) return list;

    if (filters.gpu) {
      const gpuLower = filters.gpu.toLowerCase();
      list = list.filter(s => {
        const gpuModel = s.gpu_model?.toLowerCase() ?? '';
        const flat = flatGpuArray(s.gpu_array ?? []).map(g => g.toLowerCase());
        return gpuModel.includes(gpuLower) || flat.some(g => g.includes(gpuLower));
      });
    }
    if (filters.min_gpu_count !== undefined) {
      list = list.filter(s => (s.gpu_count ?? 0) >= filters.min_gpu_count!);
    }
    if (filters.min_ram_gb !== undefined) {
      list = list.filter(s => (s.ram_gb ?? 0) >= filters.min_ram_gb!);
    }
    if (filters.max_price_usd !== undefined) {
      list = list.filter(s => (s.price_usd ?? Infinity) <= filters.max_price_usd!);
    }
    if (filters.available_only ?? true) {
      list = list.filter(s => s.available);
    }
    return list;
  }

  async my_servers(): Promise<MyServer[]> {
    const result = await this._request<MyServer[]>('GET', '/my_servers', { requireAuth: true, unwrapKey: 'servers' });
    return result.map(enrichMyServer);
  }

  async server_config(server_name: string): Promise<ServerConfig> {
    const result = await this._request<ServerConfig>('GET', '/server_config', {
      query: { server_name },
      requireAuth: true,
      unwrapKey: 'config',
    });
    return enrichServerConfig(result);
  }

  async my_orders(include_completed?: boolean): Promise<Order[]> {
    const result = await this._request<Order[]>('GET', '/my_orders', {
      query: { return_completed: include_completed ?? false },
      requireAuth: true,
      unwrapKey: 'orders',
    });
    return result.map(enrichOrder);
  }

  async create_order(params: CreateOrderParams): Promise<APIResponse> {
    const body: Record<string, unknown> = {
      renting_server: params.server_id,
      image: params.image,
      type: params.type,
      currency: params.currency,
    };
    if (params.ssh_password) body.ssh_password = params.ssh_password;
    if (params.ssh_key) body.ssh_key = params.ssh_key;
    if (params.ports) body.ports = params.ports;
    if (params.env) body.env = params.env;
    if (params.jupyter_token) body.jupyter_token = params.jupyter_token;
    if (params.command) body.command = params.command;
    if (params.spot_price !== undefined) body.spotprice = params.spot_price;
    if (params.required_price !== undefined) body.required_price = params.required_price;
    if (params.autossh_entrypoint !== undefined) body.autossh_entrypoint = params.autossh_entrypoint;
    return this._request<APIResponse>('POST', '/create_order', {
      body,
      requireAuth: true,
      rateLimitType: 'create_order',
    });
  }

  async cancel_order(order_id: number, issue?: string): Promise<APIResponse> {
    const body: Record<string, unknown> = { id: order_id };
    if (issue) body.issue = issue;
    return this._request<APIResponse>('POST', '/cancel_order', { body, requireAuth: true });
  }

  async spot_marketplace(server_id: number): Promise<SpotMarket> {
    return this._request<SpotMarket>('GET', '/spot_marketplace', {
      query: { market: server_id },
      requireAuth: true,
      unwrapKey: 'market',
    });
  }

  async set_spot_price(order_id: number, price: number): Promise<APIResponse> {
    return this._request<APIResponse>('POST', '/set_spot_price', {
      body: { order_id, desired_price: price },
      requireAuth: true,
    });
  }

  async set_server_settings(params: SetServerSettingsParams): Promise<APIResponse> {
    const body: Record<string, unknown> = { name: params.name };
    if (params.availability !== undefined) body.availability = params.availability;
    if (params.mrl !== undefined) body.mrl = params.mrl;
    if (params.on_demand !== undefined) body.on_demand = params.on_demand;
    if (params.spot !== undefined) body.spot = params.spot;
    return this._request<APIResponse>('POST', '/set_server_settings', { body, requireAuth: true });
  }
}

// ─── Client ───

export class CloreAI extends BaseCloreClient {
  async [Symbol.asyncDispose](): Promise<void> {
    // nothing to close with native fetch
  }

  protected async _request<T>(
    method: string,
    path: string,
    opts?: {
      body?: unknown;
      query?: Record<string, string | number | boolean>;
      requireAuth?: boolean;
      unwrapKey?: string;
      rateLimitType?: 'normal' | 'create_order';
    },
  ): Promise<T> {
    const requireAuth = opts?.requireAuth ?? true;
    if (requireAuth && !this._api_key) {
      throw new AuthError('API key is required for this endpoint');
    }

    let backoff = 1_000;
    let lastErr: Error | null = null;
    const maxAttempts = Math.max(1, this.max_retries + 1);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await (opts?.rateLimitType === 'create_order'
        ? this._rate_limiter.waitForCreateOrder()
        : this._rate_limiter.wait());

      let res: Response;
      try {
        const url = buildUrl(this.base_url, path, opts?.query);
        res = await fetchWithTimeout(url, {
          method,
          headers: { Accept: 'application/json' },
          body: opts?.body ? JSON.stringify(opts.body) : undefined,
          timeout: this.timeout,
        }, this._api_key);
      } catch (fetchErr) {
        lastErr = fetchErr as Error;
        if (attempt < this.max_retries) {
          await sleep(backoff);
          backoff *= 2;
          continue;
        }
        throw fetchErr;
      }

      try {
        return await this._handleResponse<T>(res, opts?.unwrapKey);
      } catch (err) {
        lastErr = err as Error;
        if ((err instanceof RetryableError || err instanceof TypeError) && attempt < this.max_retries) {
          await sleep(backoff);
          backoff *= 2;
          continue;
        }

        if (err instanceof RetryableError) {
          const resp = err.response;
          const code = (resp?.code as number | undefined) ?? null;
          const status = (resp?.status as number | undefined) ?? 0;

          if (code === 5 || status === 429) {
            throw new RateLimitError(err.message, resp ?? null);
          }

          if (status >= 500 || code === 1) {
            throw new DBError(err.message, resp ?? null);
          }

          throw new CloreAPIError(err.message, code, resp ?? null);
        }

        throw err;
      }
    }

    // Non-retryable error path (e.g., last attempt failed with non-retryable error)
    throw lastErr ?? new Error('Request failed after retries');
  }

  private async _handleResponse<T>(res: Response, unwrapKey?: string | null): Promise<T> {
    let raw: Record<string, unknown>;
    try {
      raw = await res.json() as Record<string, unknown>;
    } catch {
      throw new CloreAPIError(`Invalid JSON response from Clore API: HTTP ${res.status}`, null, {
        status: res.status,
        statusText: res.statusText,
      });
    }

    const body = { ...raw, status: res.status } as Record<string, unknown>;

    if (!res.ok) {
      const code = (raw.code as number | undefined) ?? (res.status >= 500 ? 1 : 2);

      if (res.status >= 500) {
        this._rate_limiter.setBackoff();
        throw new RetryableError(raw.message as string || `HTTP ${res.status}`, body);
      }

      if (res.status === 429) {
        this._rate_limiter.setBackoff();
        throw new RetryableError(raw.message as string || `HTTP ${res.status}`, body);
      }

      const message = (raw.message as string | undefined) ?? res.statusText;
      throw fromCode(code, message, body);
    }

    const apiRes = raw as unknown as APIResponse;
    if (apiRes.code !== 0 && apiRes.code !== undefined) {
      if (apiRes.code === 5 && this.max_retries > 0) {
        this._rate_limiter.setBackoff();
        throw new RetryableError(apiRes.message ?? 'Rate limited', body);
      }
      const msg = apiRes.message ?? 'Unknown API error';
      throw fromCode(apiRes.code, msg, body);
    }

    if (unwrapKey) {
      if (!(unwrapKey in raw)) {
        throw new CloreAPIError(`Missing expected response field: ${unwrapKey}`, null, body);
      }
      return raw[unwrapKey] as T;
    }
    return raw as T;
  }
}

// ─── Async Client ────────────────────────────────────────────────────────────

export const AsyncCloreAI = CloreAI;

// ─── Re-exports ──────────────────────────────────────────────────────────────

export {
  CloreAPIError,
  DBError,
  InvalidInputError,
  AuthError,
  InvalidEndpointError,
  RateLimitError,
  FieldError,
  fromCode,
} from './errors.js';

// Type-only re-exports from types.js
export type {
  CloreClientOptions,
  MarketplaceFilters,
  CreateOrderParams,
  SetServerSettingsParams,
  APIResponse,
  ServerSpecs,
  NetworkSpecs,
  ServerRating,
  PriceTier,
  PriceUSD,
  CurrencyPricing,
  BackgroundJob,
  Wallet,
  MarketplaceServer,
  MyServer,
  ServerConfig,
  Order,
  SpotMarket,
  SpotOffer,
  SpotServerInfo,
} from './types.js';

export type { MarketplaceServer as Server } from './types.js';
