import { describe, it, expect } from 'vitest';
import { CloreAI } from '../src/index.js';
import type { MarketplaceServer, Wallet, SpotMarket } from '../src/index.js';

const API_KEY = process.env['CLORE_API_KEY'] ?? null;
const hasKey = API_KEY !== null;

const describeAuth = hasKey ? describe : describe.skip;

describe('live: marketplace (unauthenticated)', () => {
  it('returns server list from real API', async () => {
    const client = new CloreAI({ api_key: null });
    const servers: MarketplaceServer[] = await client.marketplace();
    expect(Array.isArray(servers)).toBe(true);
    if (servers.length > 0) {
      const s = servers[0]!;
      expect(s.id).toBeTypeOf('number');
      expect(s.gpu_model).toBeDefined();
      expect(s.gpu_count).toBeTypeOf('number');
      expect(s.available).toBeTypeOf('boolean');
    }
  }, 15_000);

  it('filters by gpu substring', async () => {
    const client = new CloreAI({ api_key: null });
    const all = await client.marketplace({ available_only: false });
    if (all.length === 0) return;
    const gpuName = all[0]!.gpu_model;
    if (!gpuName) return;
    const keyword = gpuName.split(' ').pop()!;
    const filtered = await client.marketplace({ gpu: keyword, available_only: false });
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every(s => s.gpu_model?.toLowerCase().includes(keyword.toLowerCase()))).toBe(true);
  }, 15_000);

  it('spot_marketplace returns data for a known server', async () => {
    const client = new CloreAI({ api_key: API_KEY });
    if (!hasKey) return;
    const servers = await client.marketplace({ available_only: false });
    if (servers.length === 0) return;
    const serverId = servers[0]!.id;
    const spot: SpotMarket = await client.spot_marketplace(serverId);
    expect(spot).toBeDefined();
    if (spot.offers) {
      expect(Array.isArray(spot.offers)).toBe(true);
    }
  }, 15_000);
});

describeAuth('live: authenticated endpoints', () => {
  it('wallets() returns wallet array', async () => {
    const client = new CloreAI();
    const wallets: Wallet[] = await client.wallets();
    expect(Array.isArray(wallets)).toBe(true);
    if (wallets.length > 0) {
      expect(wallets[0]!.name).toBeTypeOf('string');
      expect(wallets[0]!.balance).toBeTypeOf('number');
    }
  }, 15_000);

  it('my_servers() returns server array', async () => {
    const client = new CloreAI();
    const servers = await client.my_servers();
    expect(Array.isArray(servers)).toBe(true);
    for (const s of servers) {
      expect(s.id).toBeTypeOf('number');
      expect(['Online', 'Offline', 'Disconnected', 'Not Working']).toContain(s.status);
    }
  }, 15_000);

  it('my_orders() returns order array', async () => {
    const client = new CloreAI();
    const orders = await client.my_orders();
    expect(Array.isArray(orders)).toBe(true);
    for (const o of orders) {
      expect(o.id).toBeTypeOf('number');
    }
  }, 15_000);

  it('my_orders(true) includes completed', async () => {
    const client = new CloreAI();
    const orders = await client.my_orders(true);
    expect(Array.isArray(orders)).toBe(true);
  }, 15_000);

  it('server_config() returns config for first owned server', async () => {
    const client = new CloreAI();
    const servers = await client.my_servers();
    if (servers.length === 0) return;
    const name = servers[0]!.name;
    if (!name) return;
    const config = await client.server_config(name);
    expect(config).toBeDefined();
    expect(config.name).toBe(name);
  }, 15_000);
});

describe.skip('live: create_order (DANGEROUS - costs money)', () => {
  it('creates and cancels an order', async () => {
    const client = new CloreAI();
    const servers = await client.marketplace({ available_only: true });
    if (servers.length === 0) return;
    const cheapest = servers.sort((a, b) => (a.price_usd ?? Infinity) - (b.price_usd ?? Infinity))[0]!;
    const result = await client.create_order({
      server_id: cheapest.id,
      image: 'cloreai/ubuntu22.04-cuda12',
      type: 'on-demand',
      currency: 'bitcoin',
    });
    expect(result.code).toBe(0);
    const orders = await client.my_orders();
    if (orders.length > 0) {
      const latest = orders[orders.length - 1]!;
      await client.cancel_order(latest.id);
    }
  }, 30_000);
});
