// 数据类型定义 — 对应 data/providers.json 的 schema
// 加新平台：在 data/manual/seed.json 增加 providers/plans/rows 条目，自动抓取的加 fetcher，这里不用动

export interface RateSet {
  input: number;
  cachedInput: number | null;
  output: number;
}

export interface PricingConstant extends RateSet {
  kind: "constant";
}

export interface PricingTimeWindow {
  kind: "time-window";
  note?: string;
  buckets?: {
    workdayDay: RateSet;
    workdayNight: RateSet;
    weekend: RateSet;
  };
  current?: RateSet & { discountPercent?: number; until?: string | null };
  next?: (RateSet & { discountPercent?: number; at?: string; until?: string | null }) | null;
  schedule?: {
    off70: RateSet;
    disc30: RateSet;
    disc50: RateSet;
  };
}

export type Pricing = PricingConstant | PricingTimeWindow;

export interface Perf {
  tps: number | null;
  ttftSec: number | null;
  successRate: number | null;
  latencySec: number | null;
  requestCount24h?: number | null;
  source?: string;
  measuredAt?: string;
}

export interface Row {
  rowId: string;
  providerId: string;
  modelName: string;
  variant: string;
  currency: "USD" | "CNY";
  pricing: Pricing;
  pricingNote?: string;
  ecoDoubled?: RateSet;
  contextWindow?: number;
  maxOutput?: number;
  perf: Perf | null;
  perfNote?: string;
  notes: string[];
  warnings: string[];
  enableGroups?: string[];
  waterfall?: WaterfallLeg[];
  source: string;
  sourceUrl?: string;
  fetchedAt?: string;
  fallback?: boolean;
}

export interface WaterfallLeg {
  rank: number;
  provider: string;
  input: number;
  output: number;
  uptime: number;
  tps: number;
  ttftMs: number;
}

export interface Provider {
  id: string;
  name: string;
  region: string;
  payment: string;
  refreshMethod: "auto-api" | "auto-html" | "manual";
  refreshNote: string;
  sourceUrl: string;
  verifiedAt: string;
}

export interface PlanTier {
  id: string;
  name: string;
  monthlyFee: number;
  [key: string]: unknown;
}

export interface Plan {
  id: string;
  providerId: string;
  name: string;
  currency: "USD" | "CNY";
  mechanism: string;
  tiers: PlanTier[];
  tiersNote?: string;
  tiersSource?: string;
  rules: Record<string, unknown>;
}

export interface ProvidersData {
  generatedAt: string;
  cnyPerUsd: number;
  cnySourceNote: string;
  providers: Provider[];
  rows: Row[];
  plans: Plan[];
  crowllmPromo: {
    topupBonusPercent: number;
    endsAt: number;
    endsAtHuman: string;
    note: string;
  };
  experientialWaterfall: WaterfallLeg[];
  nonStandardWarnings: string[];
  meta: {
    refreshCapability: Record<string, string>;
    warnings: string[];
  };
}
