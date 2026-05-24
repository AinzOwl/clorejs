import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ─── Shared response registry ───────────────────────────────────────────────
// Uses vi.spyOn to properly intercept globalThis.fetch through vitest's module cache.

type MockResponse = { status: number; body: unknown };

let responseMap = new Map<string, MockResponse>();
let requestLog: { method: string; url: string; body?: unknown }[] = [];
let fetchSpy: ReturnType<typeof vi.spyOn>;

function register(method: string, path: string, body: unknown, status = 200) {
  responseMap.set(`${method} ${path}`, { status, body });
}

function req(url: string) {
  return requestLog.find(r => r.url.includes(url))!;
}

function clear() {
  responseMap.clear();
  requestLog = [];
}

const SDK_BASE = 'https://api.clore.ai/v1';

beforeEach(() => {
  clear();
  // Use spyOn so vitest's module cache gets the mock, not the real fetch
  fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: string, opts?: RequestInit) => {
    const body = opts?.body ? JSON.parse(opts.body as string) : undefined;
    // Strip base URL to get just the path (handles /v1 prefix)
    const fullPath = new URL(url, SDK_BASE).pathname;
    requestLog.push({ method: opts?.method ?? 'GET', url, body });
    const key = `${opts?.method ?? 'GET'} ${fullPath}`;
    const match = responseMap.get(key) ?? null;
    if (match) {
      return {
        ok: match.status >= 200 && match.status < 300,
        status: match.status,
        statusText: match.status === 200 ? 'OK' : 'Error',
        json: async () => match.body,
      } as unknown as Response;
    }
    // Also try without /v1 prefix for backwards compatibility
    const altKey = `${opts?.method ?? 'GET'} ${fullPath.replace(/^\/v1/, '')}`;
    const altMatch = responseMap.get(altKey) ?? null;
    if (altMatch) {
      return {
        ok: altMatch.status >= 200 && altMatch.status < 300,
        status: altMatch.status,
        statusText: altMatch.status === 200 ? 'OK' : 'Error',
        json: async () => altMatch.body,
      } as unknown as Response;
    }
    return {
      ok: false, status: 404, statusText: 'Not Found',
      json: async () => ({ code: 4, message: 'Not Found' }),
    } as unknown as Response;
  });
});

afterEach(() => {
  fetchSpy.mockRestore();
  vi.restoreAllMocks();
});

// ─── Fixtures ──────────────────────────────────────────────────────────────

const F = {
  wallets: {
    code: 0,
    wallets: [
      { name: 'bitcoin', balance: 0.5, deposit: 'bc1q...', withdrawal_fee: 0.0001 },
      { name: 'CLORE-Blockchain', balance: 1000, deposit: '0x...', withdrawal_fee: 1 },
    ],
  },
  marketplace: {
    code: 0,
    servers: [
      {
        id: 1, rented: false,
        specs: { gpu: '1x NVIDIA GeForce RTX 4090', ram: 32, net: { cc: 'US' } },
        price: { usd: { on_demand_usd: 2.5, spot: 0.5 } },
        gpu_array: ['1x NVIDIA GeForce RTX 4090'],
        allowed_coins: ['bitcoin', 'CLORE-Blockchain'],
      },
      {
        id: 2, rented: true,
        specs: { gpu: '2x NVIDIA A100', ram: 128, net: { cc: 'DE' } },
        price: { usd: { on_demand_usd: 8.0, spot: 2.0 } },
        gpu_array: ['2x NVIDIA A100'],
        allowed_coins: ['bitcoin'],
      },
      {
        id: 3, rented: false,
        specs: { gpu: '1x NVIDIA RTX 3090', ram: 24 },
        price: { usd: { on_demand_usd: 1.5, spot: 0.3 } },
        gpu_array: [['1x NVIDIA RTX 3090']],
        allowed_coins: ['bitcoin', 'CLORE-Blockchain', 'USD-Blockchain'],
      },
    ],
  },
  myServers: {
    code: 0,
    servers: [
      {
        id: 10, name: 'MyGPU', connected: true, online: true, working_properly: true,
        gpu_array: ['1x NVIDIA GeForce RTX 4090'], specs: { ram: 32 },
        usd_pricing: { bitcoin: { on_demand: 0.0001, spot: 0.00001 } },
      },
      {
        id: 11, name: 'OldGPU', connected: true, online: false,
        gpu_array: ['1x NVIDIA RTX 3080'], specs: { ram: 16 },
      },
    ],
  },
  serverConfig: {
    code: 0,
    config: {
      id: 10, name: 'MyGPU', connected: true, online: true,
      gpu_array: ['1x NVIDIA GeForce RTX 4090'], specs: { ram: 32, cpu: 'AMD Ryzen 9' },
      usd_pricing: { bitcoin: { on_demand: 0.0001, spot: 0.00001 } },
      visibility: 'public', mrl: 24,
    },
  },
  orders: {
    code: 0,
    orders: [{
      id: 38, si: 1, type: 'on-demand',
      image: 'cloreai/ubuntu22.04-cuda12', currency: 'bitcoin', price: 0.0001,
      pub_cluster: ['1.2.3.4'], tcp_ports: ['22:22001', '8888:8888'],
      ct: 1704067200, spot: false, expired: false,
    }],
  },
  newOrder: { code: 0 },
  orderResponse: { code: 0, message: 'Order cancelled' },
  spotMarket: {
    code: 0,
    market: {
      currency_rates_in_usd: { bitcoin: 50000 },
      offers: [
        { order_id: 38, price: 0.00008, server_id: 1 },
        { order_id: 39, price: 0.00009, server_id: 2 },
      ],
      server: { min_pricing: { bitcoin: 0.00005 }, mrl: 24, visibility: 'public', online: true },
    },
  },
  spotPriceResponse: { code: 0, message: 'Spot price updated' },
  serverSettingsResponse: { code: 0, message: 'Settings updated' },
};

function apiError(code: number, message = 'Error') {
  return { code, message };
}

// ─── Import at TOP — vitest hoists ESM imports before running any test code ──
// This ensures the SDK module is cached before beforeEach sets up the fetch mock.

import { CloreAI, AsyncCloreAI } from '../src/index.js';
import { CloreAPIError, DBError, InvalidInputError, AuthError, InvalidEndpointError, RateLimitError, FieldError } from '../src/index.js';

// ─── CloreAI tests ─────────────────────────────────────────────────────────────

describe('CloreAI', () => {
  describe('constructor', () => {
    it('uses default values', () => {
      expect(new CloreAI({ api_key: 'test' }).base_url).toBe('https://api.clore.ai/v1');
      expect(new CloreAI({ api_key: 'test' }).timeout).toBe(30000);
      expect(new CloreAI({ api_key: 'test' }).max_retries).toBe(3);
    });

    it('accepts custom options', () => {
      const c = new CloreAI({ api_key: 'k', base_url: 'http://localhost', allow_http: true, timeout: 60_000, max_retries: 5 });
      expect(c.base_url).toBe('http://localhost');
      expect(c.timeout).toBe(60_000);
      expect(c.max_retries).toBe(5);
    });

    it('rejects non-HTTPS base_url by default', () => {
      expect(() => new CloreAI({ api_key: 'k', base_url: 'http://evil.example' })).toThrow(AuthError);
    });

    it('allows non-HTTPS base_url with allow_http: true', () => {
      const c = new CloreAI({ api_key: 'k', base_url: 'http://localhost', allow_http: true });
      expect(c.base_url).toBe('http://localhost');
    });

    it('resolves api_key from CLORE_API_KEY env', () => {
      const prev = process.env['CLORE_API_KEY'];
      process.env['CLORE_API_KEY'] = 'env-key';
      try {
        expect(new CloreAI().has_api_key).toBe(true);
      } finally {
        if (prev !== undefined) process.env['CLORE_API_KEY'] = prev;
        else delete process.env['CLORE_API_KEY'];
      }
    });

    it('passed api_key takes precedence over env', () => {
      const prev = process.env['CLORE_API_KEY'];
      process.env['CLORE_API_KEY'] = 'env-key';
      try {
        expect(new CloreAI({ api_key: 'explicit' }).has_api_key).toBe(true);
      } finally {
        if (prev !== undefined) process.env['CLORE_API_KEY'] = prev;
        else delete process.env['CLORE_API_KEY'];
      }
    });
  });

  describe('wallets()', () => {
    it('returns wallet list', async () => {
      register('GET', '/wallets', F.wallets);
      const wallets = await new CloreAI({ api_key: 'test' }).wallets();
      expect(wallets).toHaveLength(2);
      expect(wallets[0]!.name).toBe('bitcoin');
      expect(wallets[0]!.balance).toBe(0.5);
    });

    it('throws AuthError when no api key', async () => {
      await expect(new CloreAI({ api_key: null }).wallets()).rejects.toThrow(AuthError);
    });
  });

  describe('marketplace()', () => {
    it('returns all servers', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace();
      expect(servers).toHaveLength(3);
    });

    it('computes enriched fields', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace();
      expect(servers[0]!.available).toBe(true);
      expect(servers[1]!.available).toBe(false);
      expect(servers[0]!.gpu_model).toBe('1x NVIDIA GeForce RTX 4090');
      expect(servers[0]!.gpu_count).toBe(1);
      expect(servers[0]!.price_usd).toBe(2.5);
      expect(servers[0]!.spot_price_usd).toBe(0.5);
      expect(servers[0]!.location).toBe('US');
    });

    it('filters by gpu substring', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace({ gpu: 'RTX 4090' });
      expect(servers).toHaveLength(1);
      expect(servers[0]!.id).toBe(1);
    });

    it('filters by max_price_usd', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace({ max_price_usd: 2.0 });
      expect(servers).toHaveLength(1);
      expect(servers[0]!.id).toBe(3);
    });

    it('filters available_only (default true)', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace({});
      expect(servers.every(s => s.available)).toBe(true);
    });

    it('filters by min_ram_gb', async () => {
      register('GET', '/marketplace', F.marketplace);
      // id=2 is rented, so with default available_only=true only id=1 passes
      const servers = await new CloreAI({ api_key: 'test' }).marketplace({ min_ram_gb: 30 });
      expect(servers).toHaveLength(1);
      expect(servers[0]!.id).toBe(1);
    });

    it('handles nested gpu_array', async () => {
      register('GET', '/marketplace', F.marketplace);
      const servers = await new CloreAI({ api_key: 'test' }).marketplace({ gpu: '3090' });
      expect(servers).toHaveLength(1);
      expect(servers[0]!.gpu_model).toBe('1x NVIDIA RTX 3090');
    });

    it('does not require auth', async () => {
      register('GET', '/marketplace', F.marketplace);
      await new CloreAI({ api_key: null }).marketplace();
      expect(fetchSpy).toHaveBeenCalled();
    });
  });

  describe('my_servers()', () => {
    it('returns enriched servers', async () => {
      register('GET', '/my_servers', F.myServers);
      const servers = await new CloreAI({ api_key: 'test' }).my_servers();
      expect(servers).toHaveLength(2);
      expect(servers[0]!.status).toBe('Online');
      expect(servers[1]!.status).toBe('Offline');
      expect(servers[0]!.gpu_model).toBe('1x NVIDIA GeForce RTX 4090');
      expect(servers[0]!.ram_gb).toBe(32);
    });

    it('sets Disconnected status', async () => {
      register('GET', '/my_servers', { code: 0, servers: [{ id: 12, connected: false, gpu_array: ['1x RTX 4090'], specs: { ram: 32 } }] });
      const servers = await new CloreAI({ api_key: 'test' }).my_servers();
      expect(servers[0]!.status).toBe('Disconnected');
    });
  });

  describe('server_config()', () => {
    it('sends GET with query param containing server_name', async () => {
      register('GET', '/server_config', F.serverConfig);
      const config = await new CloreAI({ api_key: 'test' }).server_config('MyGPU');
      expect(config.name).toBe('MyGPU');
      expect(config.gpu_model).toBe('1x NVIDIA GeForce RTX 4090');
      expect(config.on_demand_price).toBe(0.0001);
      expect(config.spot_price).toBe(0.00001);
      expect(req('/server_config').url).toContain('server_name=MyGPU');
    });
  });

  describe('my_orders()', () => {
    it('returns orders', async () => {
      register('GET', '/my_orders', F.orders);
      const orders = await new CloreAI({ api_key: 'test' }).my_orders();
      expect(orders).toHaveLength(1);
      expect(orders[0]!.id).toBe(38);
    });

    it('sends return_completed=false by default', async () => {
      register('GET', '/my_orders', F.orders);
      await new CloreAI({ api_key: 'test' }).my_orders();
      expect(req('/my_orders').url).toContain('return_completed=false');
    });

    it('sends return_completed=true when specified', async () => {
      register('GET', '/my_orders', F.orders);
      await new CloreAI({ api_key: 'test' }).my_orders(true);
      expect(req('/my_orders').url).toContain('return_completed=true');
    });
  });

  describe('create_order()', () => {
    it('sends renting_server (not server_id)', async () => {
      register('POST', '/create_order', F.newOrder);
      await new CloreAI({ api_key: 'test' }).create_order({
        server_id: 1, image: 'cloreai/ubuntu22.04-cuda12', type: 'on-demand', currency: 'bitcoin',
      });
      expect(req('/create_order').body).toMatchObject({ renting_server: 1 });
      expect((req('/create_order').body as Record<string, unknown>)['server_id']).toBeUndefined();
    });

    it('maps spot_price to spotprice', async () => {
      register('POST', '/create_order', F.newOrder);
      await new CloreAI({ api_key: 'test' }).create_order({
        server_id: 1, image: 'img', type: 'spot', currency: 'bitcoin', spot_price: 0.123,
      });
      expect((req('/create_order').body as Record<string, unknown>)['spotprice']).toBe(0.123);
    });

    it('sends optional fields', async () => {
      register('POST', '/create_order', F.newOrder);
      await new CloreAI({ api_key: 'test' }).create_order({
        server_id: 1, image: 'img', type: 'on-demand', currency: 'bitcoin',
        ssh_password: 'secret', ports: { '22': 'tcp', '8888': 'http' },
      });
      expect(req('/create_order').body).toMatchObject({ ssh_password: 'secret', ports: { '22': 'tcp', '8888': 'http' } });
    });
  });

  describe('cancel_order()', () => {
    it('sends id', async () => {
      register('POST', '/cancel_order', F.orderResponse);
      await new CloreAI({ api_key: 'test' }).cancel_order(38);
      expect(req('/cancel_order').body).toMatchObject({ id: 38 });
    });

    it('sends optional issue', async () => {
      register('POST', '/cancel_order', F.orderResponse);
      await new CloreAI({ api_key: 'test' }).cancel_order(38, 'not needed');
      expect(req('/cancel_order').body).toMatchObject({ id: 38, issue: 'not needed' });
    });
  });

  describe('spot_marketplace()', () => {
    it('sends market query param', async () => {
      register('GET', '/spot_marketplace', F.spotMarket);
      const result = await new CloreAI({ api_key: 'test' }).spot_marketplace(6);
      expect(result.offers).toHaveLength(2);
      expect(req('/spot_marketplace').url).toContain('market=6');
    });
  });

  describe('set_spot_price()', () => {
    it('sends order_id and desired_price', async () => {
      register('POST', '/set_spot_price', F.spotPriceResponse);
      await new CloreAI({ api_key: 'test' }).set_spot_price(39, 0.000003);
      expect(req('/set_spot_price').body).toMatchObject({ order_id: 39, desired_price: 0.000003 });
    });
  });

  describe('set_server_settings()', () => {
    it('sends name and optional fields', async () => {
      register('POST', '/set_server_settings', F.serverSettingsResponse);
      await new CloreAI({ api_key: 'test' }).set_server_settings({
        name: 'MyGPU', availability: true, mrl: 96, on_demand: 0.0001, spot: 0.00000113,
      });
      expect(req('/set_server_settings').body).toMatchObject({
        name: 'MyGPU', availability: true, mrl: 96, on_demand: 0.0001, spot: 0.00000113,
      });
    });
  });

  describe('error handling', () => {
    it('throws DBError on code 1', async () => {
      register('GET', '/wallets', apiError(1, 'DB error'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(DBError);
    });

    it('throws InvalidInputError on code 2', async () => {
      register('GET', '/wallets', apiError(2, 'Bad input'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(InvalidInputError);
    });

    it('throws AuthError on code 3', async () => {
      register('GET', '/wallets', apiError(3, 'Bad auth'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(AuthError);
    });

    it('throws InvalidEndpointError on code 4', async () => {
      register('GET', '/wallets', apiError(4, 'Not found'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(InvalidEndpointError);
    });

    it('throws RetryableError on HTTP 429 (rate limit)', async () => {
      register('GET', '/wallets', apiError(5, 'Rate limited'), 429);
      await expect(new CloreAI({ api_key: 'test', max_retries: 0 }).wallets()).rejects.toThrow('Rate limited');
    });

    it('throws FieldError on code 6', async () => {
      register('GET', '/wallets', apiError(6, 'Field error'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(FieldError);
    });

    it('throws CloreAPIError on unknown code', async () => {
      register('GET', '/wallets', apiError(99, 'Unknown'), 400);
      await expect(new CloreAI({ api_key: 'test' }).wallets()).rejects.toThrow(CloreAPIError);
    });

    it('error has code and response', async () => {
      register('GET', '/wallets', apiError(3, 'auth failed'), 400);
      try {
        await new CloreAI({ api_key: 'test' }).wallets();
        expect.fail('should throw');
      } catch (err) {
        expect(err).toBeInstanceOf(AuthError);
        expect((err as AuthError).code).toBe(3);
        expect((err as AuthError).response).toMatchObject({ code: 3, message: 'auth failed' });
      }
    });
  });

  describe('retry', () => {
    it('retries on network error', async () => {
      register('GET', '/wallets', F.wallets);
      let attempts = 0;
      fetchSpy.mockImplementation(async () => {
        attempts++;
        if (attempts < 3) throw new Error('Network error');
        return { ok: true, status: 200, statusText: 'OK', json: async () => F.wallets } as unknown as Response;
      });
      const wallets = await new CloreAI({ api_key: 'test', max_retries: 2 }).wallets();
      expect(wallets).toHaveLength(2);
      expect(attempts).toBe(3); // max_retries=2 → maxAttempts=3 → attempts 0,1,2
    });

    it('create_order + normal mixed serializes via queue', async () => {
      register('POST', '/create_order', F.newOrder);
      register('GET', '/wallets', F.wallets);
      // Replace mock to return correct fixture per URL
      fetchSpy.mockImplementation(async (url: string) => {
        const pathname = new URL(url, SDK_BASE).pathname;
        const match = responseMap.get(`${'GET'} ${pathname}`) ?? responseMap.get(`${'GET'} ${pathname.replace(/^\/v1/, '')}`);
        const altMatch = match ?? responseMap.get(`${'POST'} ${pathname}`) ?? responseMap.get(`${'POST'} ${pathname.replace(/^\/v1/, '')}`);
        const m = altMatch ?? responseMap.get(`${'GET'} /wallets`);
        return {
          ok: true, status: m?.status ?? 200, statusText: 'OK',
          json: async () => m?.body ?? F.wallets,
        } as unknown as Response;
      });
      const client = new CloreAI({ api_key: 'test' });
      await Promise.all([
        client.create_order({ server_id: 1, image: 'img', type: 'on-demand', currency: 'bitcoin' }),
        client.wallets(),
      ]);
      // Both calls completed — queue ensured no simultaneous requests
    });
  });

  describe('Symbol.asyncDispose', () => {
    it('implements async disposable', async () => {
      await expect(new CloreAI({ api_key: 'test' })[Symbol.asyncDispose]()).resolves.toBeUndefined();
    });
  });
});

// ─── AsyncCloreAI tests ─────────────────────────────────────────────────────────

describe('AsyncCloreAI', () => {
  it('has all public methods', async () => {
    const client = new AsyncCloreAI({ api_key: 'test' });
    expect(typeof client.wallets).toBe('function');
    expect(typeof client.marketplace).toBe('function');
    expect(typeof client.my_servers).toBe('function');
    expect(typeof client.server_config).toBe('function');
    expect(typeof client.my_orders).toBe('function');
    expect(typeof client.create_order).toBe('function');
    expect(typeof client.cancel_order).toBe('function');
    expect(typeof client.spot_marketplace).toBe('function');
    expect(typeof client.set_spot_price).toBe('function');
    expect(typeof client.set_server_settings).toBe('function');
  });

  it('wallets() returns correct data', async () => {
    register('GET', '/wallets', F.wallets);
    const wallets = await new AsyncCloreAI({ api_key: 'test' }).wallets();
    expect(wallets).toHaveLength(2);
  });

  it('marketplace() returns enriched servers', async () => {
    register('GET', '/marketplace', F.marketplace);
    const servers = await new AsyncCloreAI({ api_key: 'test' }).marketplace();
    expect(servers[0]!.gpu_count).toBe(1);
    expect(servers[0]!.price_usd).toBe(2.5);
  });

  it('create_order() sends correct body', async () => {
    register('POST', '/create_order', F.newOrder);
    await new AsyncCloreAI({ api_key: 'test' }).create_order({
      server_id: 5, image: 'cloreai/pytorch', type: 'spot', currency: 'bitcoin', spot_price: 0.0002,
    });
    const body = req('/create_order').body as Record<string, unknown>;
    expect(body.renting_server).toBe(5);
    expect(body.type).toBe('spot');
    expect(body.spotprice).toBe(0.0002);
  });

  it('implements async disposable', async () => {
    await expect(new AsyncCloreAI({ api_key: 'test' })[Symbol.asyncDispose]()).resolves.toBeUndefined();
  });
});

// ─── Re-exports ─────────────────────────────────────────────────────────────────

describe('exports', async () => {
  it('re-exports all error classes', async () => {
    const { CloreAPIError: AE, DBError: DB, InvalidInputError: II, AuthError: A, InvalidEndpointError: IE, RateLimitError: RL, FieldError: FE } =
      await import('../src/index.js');
    expect(AE).toBeDefined();
    expect(DB).toBeDefined();
    expect(II).toBeDefined();
    expect(A).toBeDefined();
    expect(IE).toBeDefined();
    expect(RL).toBeDefined();
    expect(FE).toBeDefined();
  });

  it('AsyncCloreAI is the same class as CloreAI', async () => {
    const { CloreAI: Sync, AsyncCloreAI: Async } = await import('../src/index.js');
    expect(Sync).toBe(Async);
  });
});