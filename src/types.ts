export interface NetworkSpecs {
  cc?: string;
  down?: number;
  up?: number;
  test_history?: string[];
}

export interface ServerSpecs {
  mb?: string;
  cpu?: string;
  cpus?: string;
  ram?: number;
  disk?: string;
  disk_speed?: number;
  gpu?: string;
  gpuram?: number;
  net?: NetworkSpecs;
  backend_version?: number;
  pcie_rev?: number;
  pcie_width?: number;
  xfs?: number;
  pl?: number[];
  stock_pl?: number[];
  stock_oc?: unknown;
}

export interface ServerRating {
  avg?: number;
  cnt?: number;
}

export interface PriceTier {
  bitcoin?: number;
  'CLORE-Blockchain'?: number;
  'USD-Blockchain'?: number;
}

export interface PriceUSD {
  on_demand_btc?: number;
  on_demand_clore?: number;
  on_demand_usd?: number;
  spot?: number;
}

export interface OriginalUSDEntry {
  on_demand?: number;
  spot?: number;
}

export interface ServerPrice {
  on_demand?: PriceTier;
  spot?: PriceTier;
  usd?: PriceUSD;
  original_usd?: Record<string, OriginalUSDEntry>;
}

export interface MarketplaceServer {
  id: number;
  owner?: number;
  autoprice?: string;
  mrl?: number;
  price?: ServerPrice;
  rented?: boolean;
  specs?: ServerSpecs;
  reliability?: number;
  allowed_coins?: string[];
  rating?: ServerRating;
  gpu_array?: unknown[];
  gigaspot?: unknown;
  cuda_version?: string;
  // computed
  gpu_model?: string | null;
  gpu_count?: number;
  ram_gb?: number | null;
  price_usd?: number | null;
  spot_price_usd?: number | null;
  available?: boolean;
  location?: string | null;
}

export interface Wallet {
  name: string;
  deposit?: string | null;
  balance?: number | null;
  withdrawal_fee?: number | null;
}

export interface CurrencyPricing {
  on_demand?: number;
  spot?: number;
}

export interface MyServer {
  id: number;
  name?: string | null;
  connected?: boolean;
  visibility?: string;
  pricing?: Record<string, number>;
  min_spot_pricing?: Record<string, number>;
  online?: boolean;
  is_vpn_enabled?: boolean;
  gpu_array?: unknown[];
  max_fair_price_usd?: number;
  allowed_currencies?: string[];
  mass_price_changeable?: boolean;
  gpu_count?: number;
  usd_pricing?: Record<string, CurrencyPricing>;
  autoprice?: Record<string, string>;
  oc_gpus?: string;
  specs?: ServerSpecs;
  lock_balance?: number;
  lock_balance_initial_update?: string;
  working_properly?: boolean;
  monitoring?: number;
  // computed
  gpu_model?: string | null;
  ram_gb?: number | null;
  status?: string;
}

export interface BackgroundJob {
  times_updated?: number;
  image?: string;
  command?: string;
  env?: Record<string, string>;
}

export interface ServerConfig {
  name?: string | null;
  connected?: boolean;
  visibility?: string;
  pricing?: Record<string, number>;
  usd_pricing?: Record<string, CurrencyPricing>;
  spot_pricing?: Record<string, number>;
  mrl?: number;
  online?: boolean;
  initialized?: boolean;
  id?: number;
  rental_status?: number;
  allowed_coins?: string[];
  is_vpn_enabled?: boolean;
  is_partner_enabled?: boolean;
  remaining_time?: number;
  gpu_array?: unknown[];
  monitoring?: number;
  specs?: ServerSpecs;
  background_job?: BackgroundJob;
  mfp_usd?: number;
  kernel?: string;
  allow_oc?: boolean;
  oc_gpus?: string;
  xorg_valid?: boolean;
  onboard_type?: number;
  clock_lock_ranges?: Record<string, unknown>;
  // computed
  gpu_model?: string | null;
  on_demand_price?: number | null;
  spot_price?: number | null;
}

export interface Order {
  id: number;
  si?: number;
  server_id?: number;
  type?: string;
  image?: string;
  currency?: string;
  price?: number;
  fee?: number;
  creation_fee?: number;
  spend?: number;
  ct?: number;
  mrl?: number;
  p?: number;
  specs?: ServerSpecs;
  pub_cluster?: string[];
  tcp_ports?: string[];
  http_port?: string;
  spot?: boolean;
  expired?: boolean;
  env?: Record<string, string>;
  ssh_password?: string;
  ssh_key?: string;
  command?: string;
  jupyter_token?: string;
}

export interface SpotOffer {
  order_id?: number;
  price?: number;
  server_id?: number;
}

export interface SpotServerInfo {
  min_pricing?: Record<string, number>;
  mrl?: number;
  visibility?: string;
  online?: boolean;
}

export interface SpotMarket {
  currency_rates_in_usd?: Record<string, number>;
  offers?: SpotOffer[];
  server?: SpotServerInfo;
}

export interface APIResponse {
  code: number;
  message?: string;
  data?: unknown;
}

export interface CreateOrderParams {
  server_id: number;
  image: string;
  type: 'on-demand' | 'spot';
  currency: string;
  ssh_password?: string;
  ssh_key?: string;
  ports?: Record<string, string>;
  env?: Record<string, string>;
  jupyter_token?: string;
  command?: string;
  spot_price?: number;
  required_price?: number;
  autossh_entrypoint?: boolean;
}

export interface SetServerSettingsParams {
  name: string;
  availability?: boolean;
  mrl?: number;
  on_demand?: number;
  spot?: number;
}

export interface MarketplaceFilters {
  gpu?: string;
  min_gpu_count?: number;
  min_ram_gb?: number;
  max_price_usd?: number;
  available_only?: boolean;
}

export interface CloreClientOptions {
  api_key?: string | null;
  base_url?: string | null;
  allow_http?: boolean;
  timeout?: number;
  max_retries?: number;
}

export interface CloreClientDefaults {
  base_url: string;
  timeout: number;
  max_retries: number;
}