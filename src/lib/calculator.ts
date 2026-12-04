// 成本计算器引擎 — 纯函数，无 UI 依赖，可在 Node 里直接验证
// 架构（spec 9.11）：全档位平铺竞争 + 瀑布分配组合优化
// - 每个套餐档位 = 独立 lane，与 PAYG 同场排名
// - 供应量规则：物理速率上限才硬出局（独奏排名）；额度不足走瀑布分配
// - 瀑布：用户需求按边际成本从低到高灌满各 lane 段落，输出 Top 3 组合

import type { ProvidersData, RateSet, Row } from "./types";

export type TimePattern = "uniform" | "workday" | "night" | "custom";

export interface CalcInput {
  monthlyInputM: number; // 月输入 tokens（百万）
  monthlyOutputM: number; // 月输出 tokens（百万）
  cacheHitRate: number; // 缓存命中率 0-1（按输入 tokens 计）
  timePattern: TimePattern; // 用量时间分布：24h 均匀 / 仅工作时间 / 仅夜间 / 自定义
  customPeakShare?: number; // custom 模式下落在"峰值型时段"的占比（官方 9-12+14-18 工作日口径）0-1
}

// —— 积分式时间分布引擎 ——
// 把一周 168 小时按小时离散；每种时间分布给出小时权重；每个渠道按自己的峰谷窗口映射到计费桶
// 时间基准：官方/deeprelay/百炼/硅基 = 北京时间（UTC+8）；OpenGateway = KST（UTC+9，比北京快 1 小时）
// 为简化，所有分布预设按北京时间定义，ogw 在查询时 +1h 平移

const HOURS_IN_WEEK = 168;

// 时间分布权重：返回长度 168 的数组（周一 0 点起，北京时间），总和 = 1
export function patternWeights(pattern: TimePattern, customPeakShare = 0.6): number[] {
  const w = new Array<number>(HOURS_IN_WEEK).fill(0);
  const isWeekday = (h: number) => Math.floor(h / 24) < 5;
  if (pattern === "uniform") {
    for (let h = 0; h < HOURS_IN_WEEK; h++) w[h] = 1 / HOURS_IN_WEEK;
    return w;
  }
  if (pattern === "workday") {
    // 仅工作时间：工作日 9-18 点（每天 9h，共 45h）均匀
    let count = 0;
    for (let h = 0; h < HOURS_IN_WEEK; h++) {
      if (isWeekday(h) && h % 24 >= 9 && h % 24 < 18) { w[h] = 1; count++; }
    }
    return w.map((x) => x / count);
  }
  if (pattern === "night") {
    // 仅夜间：每天 22-08 点（每天 10h，共 70h）均匀
    let count = 0;
    for (let h = 0; h < HOURS_IN_WEEK; h++) {
      const hr = h % 24;
      if (hr >= 22 || hr < 8) { w[h] = 1; count++; }
    }
    return w.map((x) => x / count);
  }
  // custom：峰值占比 p 摊到工作日 9-12+14-18（35h），其余 (1-p) 摊到剩下 133h
  const p = Math.min(1, Math.max(0, customPeakShare));
  let peakCount = 0, offCount = 0;
  for (let h = 0; h < HOURS_IN_WEEK; h++) {
    const hr = h % 24;
    const isPeak = isWeekday(h) && ((hr >= 9 && hr < 12) || (hr >= 14 && hr < 18));
    if (isPeak) { w[h] = 1; peakCount++; } else { offCount++; }
  }
  return w.map((x, h) => (x === 1 ? p / peakCount : (1 - p) / offCount));
}

// 渠道计费桶映射：给定北京时间小时，返回该小时的费率乘数类型
// bucket 类型由各渠道自己定义；此函数返回每周各小时的权重在该渠道各 bucket 的分布
export interface ChannelWindowDef {
  // 输入: 北京时间小时（0-167，周一 0 点起）; 输出: bucket key
  bucketOf: (hourOfWeek: number) => string;
  bucketRate: Record<string, RateSet>; // 每 bucket 的费率
}

// 渠道有效费率：按时间分布加权平均出 hit/miss/output 的有效单价（按百万 tokens）
export function effectiveRates(weights: number[], def: ChannelWindowDef, hourShift = 0): { input: number; cachedInput: number; output: number } {
  const acc: Record<string, { input: number; cached: number; output: number; w: number }> = {};
  for (let h = 0; h < HOURS_IN_WEEK; h++) {
    if (weights[h] === 0) continue;
    const shifted = (h + hourShift + HOURS_IN_WEEK) % HOURS_IN_WEEK;
    const bucket = def.bucketOf(shifted);
    const rates = def.bucketRate[bucket];
    const cachedRate = rates.cachedInput != null ? rates.cachedInput : rates.input;
    const a = (acc[bucket] ??= { input: 0, cached: 0, output: 0, w: 0 });
    a.input += rates.input * weights[h];
    a.cached += cachedRate * weights[h];
    a.output += rates.output * weights[h];
    a.w += weights[h];
  }
  let input = 0, cached = 0, output = 0;
  for (const b of Object.values(acc)) {
    input += b.input;
    cached += b.cached;
    output += b.output;
  }
  // 不提前舍入：缓存在低价渠道的提前舍入会显著放大成本误差（如 deeprelay $0.00145→$0.0015 在 197B 画像下放大 $9.6）
  return { input, cachedInput: cached, output };
}

// 各 bucket 权重分布（用于"每渠道实际被套用的峰:闲权重"审计展示）
export function bucketShare(weights: number[], def: ChannelWindowDef, hourShift = 0): Record<string, number> {
  const acc: Record<string, number> = {};
  for (let h = 0; h < HOURS_IN_WEEK; h++) {
    if (weights[h] === 0) continue;
    const shifted = (h + hourShift + HOURS_IN_WEEK) % HOURS_IN_WEEK;
    const bucket = def.bucketOf(shifted);
    acc[bucket] = (acc[bucket] ?? 0) + weights[h];
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(acc)) out[k] = r4(v);
  return out;
}

const isWeekdayHour = (h: number) => Math.floor(h / 24) < 5;

// 官方/deeprelay 窗口定义（北京时间）：峰值 = 工作日 9-12+14-18；其余（含周末）闲时
export function officialWindowDef(row: Row): ChannelWindowDef {
  const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
  return {
    bucketOf: (h) => {
      const hr = h % 24;
      const peak = isWeekdayHour(h) && ((hr >= 9 && hr < 12) || (hr >= 14 && hr < 18));
      return peak ? "peak" : "offpeak";
    },
    bucketRate: {
      peak: p.buckets!.workdayDay,
      offpeak: p.buckets!.workdayNight, // 官方闲时价 = 夜间价（周末同价，数据已验证一致）
    },
  };
}

// 百炼/硅基窗口定义（北京时间）：闲时 = 每天凌晨 2-8；其余峰值（含周末全天）
export function bailianWindowDef(row: Row): ChannelWindowDef {
  const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
  return {
    bucketOf: (h) => {
      const hr = h % 24;
      return hr >= 2 && hr < 8 ? "offpeak" : "peak";
    },
    bucketRate: {
      peak: p.buckets!.workdayDay,
      offpeak: p.buckets!.workdayNight,
    },
  };
}

// OpenGateway UltraFast 窗口定义（KST）：调用时 hourShift=+1（北京→KST 快 1 小时，即同一时刻 KST 小时数 +1）
export function ogwUltraWindowDef(row: Row): ChannelWindowDef {
  const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
  const s = p.schedule!;
  return {
    bucketOf: (h) => {
      const hr = h % 24;
      if (!isWeekdayHour(h)) return "off70"; // 周末全天 −70%
      if (hr < 10) return "off70"; // 工作日 0-10 −70%
      if ((hr >= 10 && hr < 13) || (hr >= 15 && hr < 19)) return "disc30";
      return "disc50"; // 13-15、19-24
    },
    bucketRate: { off70: s.off70, disc30: s.disc30, disc50: s.disc50 },
  };
}

// 百炼 Token Plan 夜间五折窗口：22-08 每天 → 折扣乘数加权（用于成本而非容量）
export function nightDiscountFactor(weights: number[]): number {
  // 返回平均费率乘数：夜间小时 ×0.5，其余 ×1
  let nightW = 0;
  for (let h = 0; h < HOURS_IN_WEEK; h++) {
    const hr = h % 24;
    if (hr >= 22 || hr < 8) nightW += weights[h];
  }
  return r4(1 - 0.5 * nightW);
}

export type Purpose = "interactive" | "batch";

export interface Toggles {
  ogwEcoDoubled: boolean; // OpenGateway Eco >256K 输入翻倍
  crowllmBonus: boolean; // CrowLLM 充值 +100% 加赠
  purpose: Purpose; // 用途：交互编码 / 自动化批量
}

export const defaultToggles: Toggles = {
  ogwEcoDoubled: false,
  crowllmBonus: false,
  purpose: "interactive",
};

export interface CostBreakdown {
  subscriptionFee: number;
  includedUsage: number; // 套餐内消化的面值
  paygCost: number;
  excessCost: number; // 超量部分
}

// —— 段落模型：瀑布分配的最小单元 ——
export interface LaneSegments {
  fixedFeeUsd: number; // 订阅固定月费（USD 折算）；被分配到量才计入
  seg0CapacityM: number | null; // 额度内（边际≈0）可覆盖的 tokens/月（百万）；null = 无免费段
  overflowNativeRate: number | null; // 超额部分的本家边际成本（$/M tokens，混合口径）；null = 无超额路径（硬阻断）或无超额概念
  paygRate: number; // 纯 PAYG 混合边际成本（$/M tokens）；订阅 lane 也计算供独奏成本参考
  hasOverflow: boolean; // 是否存在设计内超额路径
}

export interface LaneResult {
  laneId: string;
  laneLabel: string;
  providerId: string;
  family: string; // 同 family 的订阅档互斥（枚举组合时用）
  kind: "payg" | "subscription" | "discounted-payg";
  monthlyUSD: number; // 独奏全量成本（fee + 本家超额路径全部消化）
  nativeCurrency: "USD" | "CNY";
  nativeCost: number;
  breakdown: CostBreakdown;
  notes: string[];
  assumptions: string[];
  warnings: string[];
  reference?: boolean;
  blocked?: boolean; // 需订阅准入等（crowllm-payg）
  infeasible?: boolean; // 独奏不可行（物理上限 or 无超额路径的额度硬顶）
  supplyM?: number; // 独奏供应上限（百万 tokens/月）
  infeasibleReason?: string;
  unavailable?: boolean; // 未开售/即将上线——保留在平铺列表但不进排名、不进瀑布
  unavailableReason?: string;
  capacityRangeM?: [number, number]; // 套餐免费容量区间 [保守, 乐观]（百万 tokens/月）
  modelCapUsd?: number; // 该 lane 依赖的每模型月度使用额度上限（官方目录价价值口径，USD）
  interactiveOnly?: boolean; // 服务条款限交互编码流量；批量用途硬出局
  batchExcluded?: boolean; // 当前 purpose=batch 时被服务条款排除
  segments: LaneSegments; // 瀑布分配用的段落模型
}

// —— 瀑布分配结果 ——
export interface AllocationItem {
  laneId: string;
  laneLabel: string;
  tokensM: number; // 分配到该 lane 的 tokens（百万，输入+输出合计）
  sharePct: number;
  costUsd: number; // 该 lane 承担的成本（固定费分摊到整 lane + 边际）
  fixedFeeUsd: number;
  role: "free-pool" | "overflow-native" | "payg";
}

export interface PlanOption {
  planId: string;
  title: string;
  totalCostUsd: number;
  savingsVsBaselineUsd: number;
  savingsPct: number;
  subscriptions: string[]; // 激活的订阅 laneIds
  allocation: AllocationItem[];
  notes: string[];
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const fmtFee = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

type LaneDraft = Omit<LaneResult, "notes" | "assumptions" | "warnings" | "breakdown" | "monthlyUSD"> &
  Partial<Pick<LaneResult, "notes" | "assumptions" | "warnings" | "breakdown">> & { monthlyUSD: number };

function lane(partial: LaneDraft): LaneResult {
  return { notes: [], assumptions: [], warnings: [], breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: 0, excessCost: 0 }, ...partial, monthlyUSD: r2(partial.monthlyUSD) };
}

const rowById = (data: ProvidersData, id: string) => data.rows.find((r) => r.rowId === id)!;
const planById = (data: ProvidersData, id: string) => data.plans.find((p) => p.id === id)!;


function constantCost(input: CalcInput, rates: RateSet, multiplier = 1) {
  const hitM = input.monthlyInputM * input.cacheHitRate;
  const missM = input.monthlyInputM * (1 - input.cacheHitRate);
  const cachePrice = rates.cachedInput ?? rates.input;
  return r4((hitM * cachePrice + missM * rates.input + input.monthlyOutputM * rates.output) * multiplier);
}

function costWithWindow(input: CalcInput, weights: number[], def: ChannelWindowDef, hourShift = 0) {
  const rates = effectiveRates(weights, def, hourShift);
  const hitM = input.monthlyInputM * input.cacheHitRate;
  const missM = input.monthlyInputM * (1 - input.cacheHitRate);
  return r4(hitM * rates.cachedInput + missM * rates.input + input.monthlyOutputM * rates.output);
}

function ratesWithWindow(input: CalcInput, weights: number[], def: ChannelWindowDef, hourShift = 0) {
  return effectiveRates(weights, def, hourShift);
}

// ============ 平铺竞争：生成全部 lane ============
export function computeLanes(data: ProvidersData, input: CalcInput, t: Toggles): LaneResult[] {
  const lanes: LaneResult[] = [];
  const cny = data.cnyPerUsd;
  const weights = patternWeights(input.timePattern, input.customPeakShare ?? 0.6);
  const totalTokensM = input.monthlyInputM + input.monthlyOutputM;
  const effMult = t.crowllmBonus ? 0.5 : 1;
  const INTERACTIVE_NOTE = "服务条款限制：仅限交互式编码/智能体流量";

  // ---------- 官方 DeepSeek PAYG ----------
  {
    const row = rowById(data, "deepseek-official");
    const costCny = costWithWindow(input, weights, officialWindowDef(row));
    const usd = costCny / cny;
    const share = bucketShare(weights, officialWindowDef(row));
    const r8 = ratesWithWindow(input, weights, officialWindowDef(row));
    lanes.push(lane({
      laneId: "official-payg", laneLabel: "官方 PAYG", providerId: "deepseek-official",
      family: "official", kind: "payg",
      monthlyUSD: usd, nativeCurrency: "CNY", nativeCost: r2(costCny),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: usd, excessCost: 0 },
      notes: [
        "人民币计价（中文官方页为权威口径）：输入 ¥2/¥1、缓存 ¥0.04/¥0.02、输出 ¥8/¥4（峰/闲）",
        `按你的时间分布实际权重：峰 ${(share.peak * 100).toFixed(1)}% : 闲 ${((share.offpeak ?? 0) * 100).toFixed(1)}% → 有效价 输入 ¥${r8.input}/缓存 ¥${r8.cachedInput}/输出 ¥${r8.output}`,
        "峰值 = 北京时间工作日 9:00-12:00 + 14:00-18:00；周末+法定节假日全天闲时",
        `汇率 ${cny}（推断/约定）`,
      ],
      assumptions: ["用量按一周 168 小时积分加权到峰值/闲时窗口（均匀假设已含周末）"],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? usd / totalTokensM : 0, hasOverflow: true },
    }));
  }

  // ---------- 百炼 & 硅基 PAYG（参照行） ----------
  for (const [rowId, laneId, label, prov] of [
    ["bailian-payg", "bailian-payg", "百炼按量（参照）", "bailian"],
    ["siliconflow-payg", "siliconflow-payg", "硅基流动按量（参照）", "siliconflow"],
  ] as const) {
    const row = rowById(data, rowId);
    const costCny = costWithWindow(input, weights, bailianWindowDef(row));
    const usd = costCny / cny;
    const shareRef = bucketShare(weights, bailianWindowDef(row));
    lanes.push(lane({
      laneId, laneLabel: label, providerId: prov,
      family: prov, kind: "payg",
      monthlyUSD: usd, nativeCurrency: "CNY", nativeCost: r2(costCny),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: usd, excessCost: 0 },
      notes: [`按你的时间分布实际权重：峰 ${(shareRef.peak * 100).toFixed(1)}% : 闲 ${((shareRef.offpeak ?? 0) * 100).toFixed(1)}%（闲时 = 每天凌晨 2-8，周末不半价）`, `汇率 ${cny}（推断/约定）`],
      reference: true,
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? usd / totalTokensM : 0, hasOverflow: true },
    }));
  }

  // ---------- 火山方舟 PAYG：标准 + economy ----------
  for (const [rowId, laneId, label, extra] of [
    ["ark-standard", "ark-payg-standard", "火山方舟 标准 PAYG", "与官方目录一致、无峰谷；FlexInference 异步弹性半价"],
    ["ark-economy", "ark-payg-economy", "火山方舟 economy PAYG", "独家经济档，同权重、速度略慢；Batch 再半价"],
  ] as const) {
    const row = rowById(data, rowId);
    const costCny = constantCost(input, row.pricing as RateSet & { kind: string });
    const usd = costCny / cny;
    lanes.push(lane({
      laneId, laneLabel: label, providerId: "volcengine-ark",
      family: "ark", kind: "payg",
      monthlyUSD: usd, nativeCurrency: "CNY", nativeCost: r2(costCny),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: usd, excessCost: 0 },
      notes: [extra, `汇率 ${cny}（推断/约定）`, "输出价横向偏高——方舟 PAYG 优势在套餐不在输出重场景"],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? usd / totalTokensM : 0, hasOverflow: true },
    }));
  }

  // ---------- 火山方舟 Agent Plan 四档（AFP 信用额） ----------
  {
    const plan = planById(data, "ark-agent-plan");
    // AFP 容量换算：用户实测混合口径 ¥240/百万 tokens（spec 9.10 原文「¥0.24/Mtok」按其数字口径解读：
    // 20,000 AFP ÷ 240 = 83.3M tokens/月，与 spec 9.10「≈ 83M tokens」及断言口径完全一致）
    const AFP_COST_PER_MTOK = 240;
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const afp = tier.afpPerMonth as number;
      const capacityM = r2(afp / AFP_COST_PER_MTOK);
      const feeUsd = fee / cny;
      const canServe = totalTokensM <= capacityM;
      lanes.push(lane({
        laneId: `ark-plan-${tier.id}`, laneLabel: `火山方舟 Agent Plan ${tier.name} ¥${fee}`, providerId: "volcengine-ark",
        family: "ark-plan", kind: "subscription",
        monthlyUSD: feeUsd, nativeCurrency: "CNY", nativeCost: fee,
        breakdown: { subscriptionFee: feeUsd, includedUsage: 0, paygCost: 0, excessCost: 0 },
        notes: [
          `月 ${afp.toLocaleString()} AFP（1 AFP ≈ ¥1 目录面值）≈ ${capacityM.toLocaleString()}M tokens/月等效吞吐（按用户实测混合口径 ¥240/百万 tokens 实测口径）`,
          tier.afpPer5h ? `限速窗：5h ${Number(tier.afpPer5h).toLocaleString()} AFP ≈ ${r2((tier.afpPer5h as number) / AFP_COST_PER_MTOK)}M tokens/5h（吞吐容量约束）` : "5h/周窗数据待核实",
          tier.note ? String(tier.note) : "",
          `面值倍率 ${Math.round(afp / fee)}×（¥${fee}→¥${afp.toLocaleString()} 面值）`,
          "deepseek-v4-1-flash 与 economy 均在套餐模型清单内",
        ].filter(Boolean),
        assumptions: [
          "AFP 消耗按用户实测混合口径 ¥240/百万 tokens 折算容量；纯 DeepSeek 高缓存场景实际消耗更低（容量更大），此值为保守估计",
          "AFP 不可转按量——超额即限流（无段2）",
        ],
        interactiveOnly: true,
        batchExcluded: t.purpose === "batch",
        infeasible: !canServe,
        supplyM: capacityM,
        infeasibleReason: !canServe
          ? `最大供应 ${capacityM.toLocaleString()}M tokens/月（${afp.toLocaleString()} AFP ÷ ¥240/Mtok 实测口径）< 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月——AFP 用尽即限流，无设计内超额路径；可作为瀑布头部吸收`
          : undefined,
        segments: { fixedFeeUsd: feeUsd, seg0CapacityM: capacityM, overflowNativeRate: null, paygRate: 0, hasOverflow: false },
      }));
    }
  }

  // ---------- 百炼 Token Plan 个人版四档 + 团队坐席三档 ----------
  for (const planId of ["bailian-token-plan", "bailian-token-plan-team"] as const) {
    const plan = planById(data, planId);
    const isTeam = planId.includes("team");
    for (const tier of plan.tiers) {
      if (tier.id === "topup-pack" || tier.id === "team-pack") continue; // 用量包不是独立订阅 lane
      const fee = tier.monthlyFee as number;
      const credits = tier.creditsPerMonth as number;
      // 供应量保守校验：非折后峰值单价（输入 200cr/M、输出 800cr/M、缓存 40cr/M）
      const needCrPerMtok =
        (input.monthlyInputM * (1 - input.cacheHitRate) * 200 +
          input.monthlyInputM * input.cacheHitRate * 40 +
          input.monthlyOutputM * 800) / Math.max(1, totalTokensM);
      const capacityM = r2(credits / Math.max(needCrPerMtok, 1));
      const feeUsd = fee / cny;
      const canServe = totalTokensM <= capacityM;
      const teamNote = isTeam ? "团队坐席制（需管理员分配；数据不用于训练）" : "个人版（数据用于训练）";
      lanes.push(lane({
        laneId: `bailian-tp-${tier.id}`, laneLabel: `百炼 Token Plan ${isTeam ? "团队" : ""}${tier.name} ¥${fee}`, providerId: "bailian",
        family: isTeam ? "bailian-tp-team" : "bailian-tp", kind: "subscription",
        monthlyUSD: feeUsd, nativeCurrency: "CNY", nativeCost: fee,
        breakdown: { subscriptionFee: feeUsd, includedUsage: 0, paygCost: 0, excessCost: 0 },
        notes: [
          `月额度 ${credits.toLocaleString()} cr（1cr=¥0.01 官方实锤）≈ ${capacityM.toLocaleString()}M tokens/月（保守非折后口径 ¥${r2(needCrPerMtok / 100)}cr/Mtok）`,
          "每晚 22-08 点 DeepSeek 全系 Credits 5 折（降成本不提高供应上限）",
          "额度用尽即阻断不转按量；个人版最多加 5 个用量包救急（瀑布模型按裸额度计）",
          teamNote,
        ],
        assumptions: ["容量按保守非折后峰值单价折算；实际夜间五折消耗更低"],
        interactiveOnly: true,
        batchExcluded: t.purpose === "batch",
        infeasible: !canServe,
        supplyM: capacityM,
        infeasibleReason: !canServe
          ? `最大供应 ${capacityM.toLocaleString()}M tokens/月（${credits.toLocaleString()}cr 保守口径）< 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月——硬阻断不转按量；可作为瀑布头部吸收`
          : undefined,
        segments: { fixedFeeUsd: feeUsd, seg0CapacityM: capacityM, overflowNativeRate: null, paygRate: 0, hasOverflow: false },
      }));
    }
  }

  // ---------- OpenGateway Eco / UltraFast ----------
  {
    const row = rowById(data, "opengateway-eco");
    const rates = t.ogwEcoDoubled && row.ecoDoubled ? row.ecoDoubled : (row.pricing as RateSet & { kind: string });
    const cost = constantCost(input, rates);
    lanes.push(lane({
      laneId: "ogw-eco", laneLabel: "OpenGateway Eco", providerId: "opengateway",
      family: "ogw", kind: "payg",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: ["−90% 常时促销，可能随时结束", "无速度公开数据"],
      assumptions: t.ogwEcoDoubled ? ["已开启 >256K 输入翻倍（保守上界）"] : ["假设单请求输入 ≤256K"],
      warnings: ["max_output 仅 64K（官方 384K）"],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? cost / totalTokensM : 0, hasOverflow: true },
    }));
  }
  {
    const row = rowById(data, "opengateway-ultrafast");
    const defU = ogwUltraWindowDef(row);
    // 输入权重按北京时间；KST = 北京+1，即同一小时在 KST 是 h+1 → 查询时 +1 平移
    const cost = costWithWindow(input, weights, defU, 1);
    const shareU = bucketShare(weights, defU, 1);
    const rU = effectiveRates(weights, defU, 1);
    lanes.push(lane({
      laneId: "ogw-ultrafast", laneLabel: "OpenGateway UltraFast", providerId: "opengateway",
      family: "ogw", kind: "payg",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: [
        `按你的时间分布实际权重（KST 窗口）：−70% 时段 ${(shareU.off70 * 100).toFixed(1)}% / −50% ${(shareU.disc50 * 100).toFixed(1)}% / −30% ${(shareU.disc30 * 100).toFixed(1)}% → 有效价 输入 $${rU.input}/缓存 $${rU.cachedInput}/输出 $${rU.output}`,
        "KST 分时段 −30%/−50%/−70%（比北京时间快 1 小时，已换算）",
        "有 per-key 并发限制",
      ],
      warnings: ["max_output 仅 64K", "速度未公开"],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? cost / totalTokensM : 0, hasOverflow: true },
    }));
  }

  // ---------- OpenCode PAYG + Go / Go Plus ----------
  {
    const row = rowById(data, "opencode-payg");
    const rates = row.pricing as RateSet & { kind: string };
    const cost = constantCost(input, rates);
    lanes.push(lane({
      laneId: "opencode-payg", laneLabel: "OpenCode PAYG（60% off）", providerId: "opencode",
      family: "opencode", kind: "payg",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: ["目录价与官方一致再 6 折促销；不限客户端"],
      warnings: ["限时促销价——促销结束后成本 ×2.5"],
      interactiveOnly: false,
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? cost / totalTokensM : 0, hasOverflow: true },
    }));
    const plan = planById(data, "opencode-go");
    for (const tier of plan.tiers) {
      if (tier.monthlyLimitUsd == null) continue; // Go Teams 是按席位团队产品（min 2 人），不进个人成本计算器 lane
      const fee = tier.monthlyFee as number;
      const pool = tier.monthlyLimitUsd as number;
      // 容量：保守 6 折价口径（每 Mtok 现金成本）
      const costPerMtok = totalTokensM > 0 ? cost / totalTokensM : 0;
      const capacityM = costPerMtok > 0 ? r2(pool / costPerMtok) : Infinity;
      // 独奏：面额内免费 + 超额按本家 PAYG 现金价（设计内路径）
      const inPool = cost <= pool;
      const excessRatio = inPool ? 0 : (cost - pool) / cost;
      const excess = r4(cost * excessRatio);
      const total = r4(fee + excess);
      lanes.push(lane({
        laneId: `opencode-${tier.id}`, laneLabel: `OpenCode ${tier.name} $${fee}/月`, providerId: "opencode",
        family: "opencode-go", kind: "subscription",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: Math.min(cost, pool), paygCost: 0, excessCost: excess },
        notes: [
          `月面额池 $${pool} ≈ ${capacityM === Infinity ? "∞" : capacityM.toLocaleString()}M tokens（保守 6 折价口径）；面额口径【待确认】`,
          "超面额转 Extra Usage 按 PAYG 价（设计内路径）",
          `5h 滚动窗 ${Number(tier.per5h).toLocaleString()} 相对额度`,
          "硬约束：仅 coding agent 流量（user-agent + session ID）；DeepSeek 需 Regions=Global",
        ],
        assumptions: ["容量按保守 6 折价口径；若面额按目录价折算容量 ×2.5", "5h/周滚动窗未建模"],
        interactiveOnly: true,
        batchExcluded: t.purpose === "batch",
        infeasible: false, // 有设计内超额路径，永远可独奏
        segments: {
          fixedFeeUsd: fee, seg0CapacityM: capacityM === Infinity ? null : capacityM,
          overflowNativeRate: costPerMtok, paygRate: costPerMtok, hasOverflow: true,
        },
      }));
    }
  }

  // ---------- OpenKodo：钱包 PAYG（峰时未公布 → 全高峰保守口径）+ Go / Pro / Max ----------
  {
    const row1017 = rowById(data, "openkodo-payg-1017");
    const rowEco = rowById(data, "openkodo-payg-eco");
    const peakOf = (row: Row) => row.pricing as RateSet & { kind: string };
    const stdOf = (row: Row) => (row.standardRates ?? row.pricing) as RateSet & { kind: string };
    for (const [row, laneId, label] of [
      [row1017, "openkodo-payg-1017", "OpenKodo 钱包 PAYG 1017（全高峰保守）"],
      [rowEco, "openkodo-payg-eco", "OpenKodo 钱包 PAYG Eco（全高峰保守）"],
    ] as const) {
      const peak = peakOf(row);
      const std = stdOf(row);
      const costPeak = constantCost(input, peak);
      const costStd = constantCost(input, std);
      lanes.push(lane({
        laneId, laneLabel: label, providerId: "openkodo",
        family: "openkodo", kind: "payg",
        monthlyUSD: costPeak, nativeCurrency: "USD", nativeCost: costPeak,
        breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: costPeak, excessCost: 0 },
        notes: [
          `高峰价（全高峰保守口径）$${peak.input}/$${peak.cachedInput}/$${peak.output} → $${costPeak}/月`,
          `标准时段价 $${std.input}/$${std.cachedInput}/$${std.output} → $${costStd}/月（区间 $${costStd}–$${costPeak}）`,
          "峰时起止时段官方未公布——24h 均匀场景按保守口径（全高峰）计费，不做时间加权",
          "月池耗尽后先扣剩余赠额，再按有效目录价 1:1 扣钱包；月余到期清零",
          "短窗（5h/7 天）先触顶返回 429，可用余额全空返回 402",
        ],
        assumptions: ["峰时窗口未公布：按全高峰计费，实际成本可能落在区间下界（标准时段）"],
        warnings: ["峰时起止时段官方未公布", "未核实未缓存输入 TPM 保证；是否限制自动化批量用途未核实（只加备注，不做硬出局）"],
        segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? costPeak / totalTokensM : 0, hasOverflow: true },
      }));
    }

    // 套餐 lane（按 1017 口径；Eco 的积分消耗倍率为 1017 的 ecoMult 倍）
    const plan = planById(data, "openkodo-plans");
    const ecoMult = plan.ecoCreditMultiplier ?? 1.92;
    const peak = peakOf(row1017);
    const std = stdOf(row1017);
    const unitPeak = totalTokensM > 0 ? constantCost(input, peak) / totalTokensM : 0;
    const unitStd = totalTokensM > 0 ? constantCost(input, std) / totalTokensM : 0;
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const credits = tier.creditsPerMonth as number;
      const capPeakM = unitPeak > 0 ? r2(credits / unitPeak) : null;
      const capStdM = unitStd > 0 ? r2(credits / unitStd) : null;
      const overflow = capPeakM == null ? 0 : r4(Math.max(0, totalTokensM - capPeakM) * unitPeak);
      const total = r4(fee + overflow);
      const comingSoon = tier.comingSoon === true;
      lanes.push(lane({
        laneId: `openkodo-${tier.id}`, laneLabel: `OpenKodo ${tier.name} $${fmtFee(fee)}/月`, providerId: "openkodo",
        family: "openkodo-plan", kind: "subscription",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: Math.min(credits, r4(capPeakM == null ? 0 : Math.min(totalTokensM, capPeakM) * unitPeak)), paygCost: 0, excessCost: overflow },
        notes: [
          `月积分池 ${credits}（1 积分 = $1 用量面值）· 7 天 ${tier.creditsPer7d} · 5 小时 ${tier.creditsPer5h}；RPM ${tier.rpm} / 并发 ${tier.concurrency}`,
          `按 1017 口径的免费容量：保守（全高峰）${capPeakM?.toLocaleString() ?? "∞"}M tokens，乐观（全标准时段）${capStdM?.toLocaleString() ?? "∞"}M tokens`,
          `⚠️ 关键坑：同一笔请求 Eco 钱包价低 20%，但套餐积分消耗约为 1017 的 ${Math.round(ecoMult * 100) / 100} 倍（API 实时反推 ${ecoMult}，由官网估算器示例得）→ 换成 Eco 后套餐容量约除以 ${Math.round(ecoMult * 100) / 100}`,
          "月池耗尽后先扣剩余赠额，再按有效目录价 1:1 扣钱包（本站溢出按 1017 高峰钱包价计）",
          "所有模型共享滚动 5 小时 / 7 天额度与当期月池；短窗先触顶 429，余额全空 402",
        ],
        assumptions: [
          "积分按 1017 标准时段钱包价 1:1 扣减（官网估算器反推：100K 输入 90% 命中 + 500 输出 = $0.00207/请求，Go 月池 = 48,309 请求，完全吻合）",
          "峰时是否同比例翻倍积分消耗未核实——保守口径按翻倍计（容量区间下界）",
          "5h/7 天滚动窗未建模（均匀用量成立，集中突发会撞窗）",
        ],
        warnings: ["峰时起止时段官方未公布", "Eco 积分倍率仅由示例推得——实扣可用非流式响应头 X-OpenKodo-Credits-Used-Micros 对账", "是否限制自动化批量用途未核实（只加备注，不做硬出局）"],
        unavailable: comingSoon,
        unavailableReason: comingSoon ? "即将上线（API 返回 coming_soon=true）——尚未开售，不参与排名与瀑布分配" : undefined,
        capacityRangeM: capPeakM != null && capStdM != null ? [capPeakM, capStdM] : undefined,
        modelCapUsd: credits,
        segments: { fixedFeeUsd: fee, seg0CapacityM: capPeakM, overflowNativeRate: unitPeak, paygRate: unitPeak, hasOverflow: true },
      }));
    }
  }

  // ---------- OpenDesign：钱包 PAYG 三条 + Go / Go Plus / Go Pro / Go Max ----------
  {
    const flashPeakRow = rowById(data, "opendesign-flash-peak");
    const flashOffRow = rowById(data, "opendesign-flash-offpeak");
    const ecoRow = rowById(data, "opendesign-eco-wallet");
    const rateOf = (row: Row) => row.pricing as RateSet & { kind: string };
    for (const [row, laneId, label, extra] of [
      [flashPeakRow, "opendesign-flash-peak", "OpenDesign Flash 钱包 · 高峰", "闲时再降 50%——见「OpenDesign Flash 钱包 · 闲时」lane（闲时起止时段未公布，不做时间加权）"],
      [flashOffRow, "opendesign-flash-offpeak", "OpenDesign Flash 钱包 · 闲时", "闲时价 = 高峰价再降 50%；缓存闲时价页面未列，按同比例推断"],
      [ecoRow, "opendesign-eco-wallet", "OpenDesign Eco 钱包（官方原价）", "Eco 套餐倍率 0.27×——是唯一能吃满整池 Coding 额度的 DeepSeek 变体"],
    ] as const) {
      const rates = rateOf(row);
      const cost = constantCost(input, rates);
      lanes.push(lane({
        laneId, laneLabel: label, providerId: "opendesign",
        family: "opendesign-wallet", kind: "payg",
        monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
        breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
        notes: [
          `钱包价 $${rates.input}/$${rates.cachedInput}/$${rates.output}（未命中/缓存/输出）`,
          extra,
          "全上下文统一费率，无长上下文加价；钱包余额永不过期",
          "多路由故障转移 + 锁定公开单价 + ZDR 零数据留存",
        ],
        assumptions: ["峰/闲时起止时段页面未公布——高峰/闲时拆成两条独立 lane，不做时间加权"],
        warnings: [
          ...(row.warnings ?? []),
          "是否限制自动化批量用途未核实（只加备注，不做硬出局）",
        ],
        segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? cost / totalTokensM : 0, hasOverflow: true },
      }));
    }

    const plan = planById(data, "opendesign-go");
    const catalog = rateOf(ecoRow); // Eco 钱包 = 官方目录价（零折扣）→ 官方目录价价值口径
    const flashRates = rateOf(flashPeakRow);
    const catalogCost = constantCost(input, catalog);
    const flashCost = constantCost(input, flashRates);
    const unitCatalog = totalTokensM > 0 ? catalogCost / totalTokensM : 0;
    const unitFlash = totalTokensM > 0 ? flashCost / totalTokensM : 0;
    const caps = plan.modelCapsUsd ?? {};
    // 同一套餐的 Eco / Flash 是同一份订阅（共享月费与旗舰额度）→ family 同为 opendesign-go，瀑布里互斥
    const VARIANTS = [
      {
        key: "eco" as const, label: "Eco", multiplier: "0.27×", capKey: "eco", rates: catalog, unit: unitCatalog,
        overflowNote: "溢出按 Eco 钱包价计（= 官方目录价，零折扣）——这是全场最贵的 DeepSeek 钱包价",
      },
      {
        key: "flash" as const, label: "Flash", multiplier: "0.5×", capKey: "flash", rates: flashRates, unit: unitFlash,
        overflowNote: `溢出按 Flash 钱包高峰价计（目录价的 ${unitCatalog > 0 ? Math.round((unitFlash / unitCatalog) * 100) : "?"}%）`,
      },
    ];
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const flagship = (tier.flagshipCreditsUsd as number | undefined) ?? 0;
      for (const v of VARIANTS) {
        const cap = (caps[v.capKey]?.[tier.id] as number | undefined) ?? (tier.codingCreditsUsd as number);
        const otherCap = caps[v.key === "eco" ? "flash" : "eco"]?.[tier.id] as number | undefined;
        const usableUsd = cap + flagship;
        const capOnlyM = unitCatalog > 0 ? r2(cap / unitCatalog) : null;
        const capFullM = unitCatalog > 0 ? r2(usableUsd / unitCatalog) : null;
        const overflow = capFullM == null ? 0 : r4(Math.max(0, totalTokensM - capFullM) * v.unit);
        const total = r4(fee + overflow);
        const coverage = catalogCost > 0 ? r2((cap / catalogCost) * 100) : null;
        lanes.push(lane({
          laneId: `opendesign-${tier.id}-${v.key}`,
          laneLabel: `OpenDesign ${tier.name} $${fmtFee(fee)}/月 · ${v.label}`,
          providerId: "opendesign",
          family: "opendesign-go", kind: "subscription",
          monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
          breakdown: { subscriptionFee: fee, includedUsage: Math.min(usableUsd, catalogCost), paygCost: 0, excessCost: overflow },
          notes: [
            `${v.label} 每月使用额度上限 $${cap}（倍率 ${v.multiplier}，官方目录价价值口径）≈ ${capOnlyM?.toLocaleString() ?? "∞"}M tokens；Coding 用尽后续扣旗舰额度 $${flagship} → 合计 $${usableUsd} ≈ ${capFullM?.toLocaleString() ?? "∞"}M tokens`,
            `你的用量目录价价值 $${catalogCost}：${v.label} 上限覆盖 ${coverage ?? "—"}%`,
            otherCap != null ? `同档另一变体上限 $${otherCap}（${v.key === "eco" ? "Flash 0.5×，只有 Eco 能吃满整池" : "Eco 0.27×，免费容量更大但溢出钱包价零折扣"}）——两条 lane 是同一份订阅，瀑布里互斥` : "",
            `抵扣顺序：Coding → 旗舰额度（Go 无旗舰额度）；全用尽则停，除非开自动充值 → ${v.overflowNote}`,
            `并发 ${tier.concurrency}（工作空间共享）；Coding 额度 7 天滚动${tier.window5hUsd != null ? ` + Go 5h 窗（Eco $${tier.window5hUsd} / Flash $${tier.window5hFlashUsd}）` : "（本档无 5h 窗）"}；未用完不结转`,
            "促销权益（黑五首月 8 折、Pro/Max 7×24 小时 DeepSeek 无限用）不建模为免费容量，仅作 promo 备注",
          ].filter(Boolean),
          assumptions: [
            "容量换算：免费容量（USD 额度）÷ 你用量结构下的官方目录价单位成本（输入/输出/缓存比例折算）",
            "旗舰额度续扣是否受每模型月度上限约束未确认——本站按可续扣计（保守下界 = 仅 Coding 上限，见容量区间）",
            "7 天滚动窗未建模（均匀用量成立，集中突发会撞窗）",
          ],
          warnings: [
            "⚠️ 帮助中心原文：「套餐附带的免费用量和客户端限时活动默认在 OpenDesign 客户端内生效；如需用于 MCP、CLI 或 Cloud API，请先查看对应活动的适用范围说明。」→ 促销权益默认仅客户端",
            "闲时起止时段页面未公布；是否限制自动化批量用途未核实（只加备注，不做硬出局）",
            "model-credits 页「首充赠 50% 最高 $1,500」与定价页口径不一致——以结账页为准",
          ],
          capacityRangeM: capOnlyM != null && capFullM != null ? [capOnlyM, capFullM] : undefined,
          modelCapUsd: cap,
          segments: { fixedFeeUsd: fee, seg0CapacityM: capFullM, overflowNativeRate: v.unit, paygRate: v.unit, hasOverflow: true },
        }));
      }
    }
  }

  // ---------- deeprelay PAYG + Base / Plus ----------
  {
    const row = rowById(data, "deeprelay");
    const defD = officialWindowDef(row);
    const paygCost = costWithWindow(input, weights, defD);
    const shareD = bucketShare(weights, defD);
    const rD = effectiveRates(weights, defD);
    lanes.push(lane({
      laneId: "deeprelay-payg", laneLabel: "deeprelay PAYG", providerId: "deeprelay",
      family: "deeprelay", kind: "payg",
      monthlyUSD: paygCost, nativeCurrency: "USD", nativeCost: paygCost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost, excessCost: 0 },
      notes: [
        `按你的时间分布实际权重：峰 ${(shareD.peak * 100).toFixed(1)}% : 闲 ${((shareD.offpeak ?? 0) * 100).toFixed(1)}% → 有效价 输入 $${rD.input}/输出 $${rD.output}`,
        "226 tok/s · TTFT 2.0s",
        "唯一三源权重核验",
      ],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: totalTokensM > 0 ? paygCost / totalTokensM : 0, hasOverflow: true },
    }));
    const plan = planById(data, "deeprelay-flat");
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const inCapM = tier.allowanceInputM as number;
      const outCapM = tier.allowanceOutputM as number;
      const inputUnits = input.monthlyInputM;
      const inExcessM = Math.max(0, inputUnits - inCapM);
      const outExcessM = Math.max(0, input.monthlyOutputM - outCapM);
      // 「一价两面」官网实锤（spec 9.8b）：
      //   ① 额度扣减：缓存命中按全价输入计 token 数（inCapM/outCapM 是 token 上限，与价格无关）——容量端已正确
      //   ② 超额转 PAYG：按 PAYG 价目计——缓存命中走缓存价（hit×cachedInput + miss×input），不是全价输入
      const paygInputCostPerMtok = input.cacheHitRate * rD.cachedInput + (1 - input.cacheHitRate) * rD.input;
      const inExcessCost = inExcessM * paygInputCostPerMtok;
      const outExcessCost = outExcessM * rD.output;
      const excess = r4(inExcessCost + outExcessCost);
      const total = r4(fee + excess);
      // 超额段混合边际成本（$/M token）：按 PAYG 口径加权
      const paygMixCost = inputUnits * paygInputCostPerMtok + input.monthlyOutputM * rD.output;
      // 容量近似：额度按输入+输出tokens上限加权（输出额度更紧）
      const capApproxM = r2(Math.min(inCapM / Math.max(0.01, inputUnits / Math.max(1, totalTokensM)), outCapM / Math.max(0.01, input.monthlyOutputM / Math.max(1, totalTokensM))));
      lanes.push(lane({
        laneId: `deeprelay-${tier.id}`, laneLabel: `deeprelay ${tier.name} $${fee}/月`, providerId: "deeprelay",
        family: "deeprelay-flat", kind: "subscription",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: 0, paygCost: 0, excessCost: excess },
        notes: [
          `月额度：输入 ${inCapM}M / 输出 ${outCapM}M（周上限 ×4.33 ≈ 输入 ${r2((tier.weeklyCapInputM as number) * 4.33)}M）`,
          "「一价两面」：额度内缓存按全价输入计扣额 token 数；超量转 PAYG 后缓存命中按缓存价计费（官网实锤）",
          "226 tok/s · 三源权重核验",
        ],
        assumptions: ["周上限未建模，按月额度直接抵扣"],
        segments: {
          fixedFeeUsd: fee, seg0CapacityM: capApproxM,
          overflowNativeRate: totalTokensM > 0 ? paygMixCost / totalTokensM : 0,
          paygRate: totalTokensM > 0 ? paygMixCost / totalTokensM : 0, hasOverflow: true,
        },
      }));
    }
  }

  // ---------- UncensoredLabs：原价 + 三折扣包 ----------
  {
    const fast = rowById(data, "uncensored-fast");
    const base = constantCost(input, fast.pricing as RateSet & { kind: string });
    const ratePerMtok = totalTokensM > 0 ? base / totalTokensM : 0;
    lanes.push(lane({
      laneId: "uncensored-fast", laneLabel: "UncensoredLabs fast PAYG", providerId: "uncensoredlabs",
      family: "uncensored", kind: "payg",
      monthlyUSD: base, nativeCurrency: "USD", nativeCost: base,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: base, excessCost: 0 },
      notes: ["全场最低输出价；114.8 tok/s · TTFT 1.1s", "credit 永不过期", "支付仅加密货币"],
      warnings: ["价格低于成本线（约官方 1/10），权重未经第三方核验"],
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: ratePerMtok, hasOverflow: true },
    }));
    for (const [pkg, discount, fee, name] of [
      ["developer", 0.025, 20, "Developer $20"],
      ["growth", 0.05, 50, "Growth $50"],
      ["scale", 0.10, 200, "Scale $200"],
    ] as const) {
      const cost = r4(base * (1 - discount) + fee);
      lanes.push(lane({
        laneId: `uncensored-${pkg}`, laneLabel: `UncensoredLabs fast + ${name}折扣包`, providerId: "uncensoredlabs",
        family: "uncensored", kind: "discounted-payg",
        monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
        breakdown: { subscriptionFee: fee, includedUsage: 0, paygCost: r4(base * (1 - discount)), excessCost: 0 },
        notes: [
          `折扣 −${discount * 100}%（30 天窗口）；包费含等额 credit，此处保守计为纯成本`,
          "credit 永不过期；支付仅加密货币",
        ],
        warnings: ["价格低于成本线，权重未经第三方核验"],
        segments: { fixedFeeUsd: fee, seg0CapacityM: null, overflowNativeRate: null, paygRate: ratePerMtok * (1 - discount), hasOverflow: true },
      }));
    }
  }

  // ---------- CrowLLM：PAYG（blocked）+ 四档订阅 ----------
  {
    const row = rowById(data, "crowllm-discount");
    const baseCost = constantCost(input, row.pricing as RateSet & { kind: string });
    const effRate = totalTokensM > 0 ? (baseCost * effMult) / totalTokensM : 0;
    // 价格结构不稳定 / 成本线警告随 row 走（由 fetcher 按实时比率生成，避免两处文案漂移）
    const rowRiskWarnings = (row.warnings ?? []).filter((w) => w.includes("价格结构不稳定") || w.includes("成本线"));
    lanes.push(lane({
      laneId: "crowllm-payg", laneLabel: "CrowLLM 折扣渠道 PAYG", providerId: "crowllm",
      family: "crowllm", kind: "payg",
      monthlyUSD: r4(baseCost * effMult), nativeCurrency: "USD", nativeCost: r4(baseCost * effMult),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: r4(baseCost * effMult), excessCost: 0 },
      notes: [
        `${row.perf?.tps ?? "?"} tok/s，成功率 ~${row.perf?.successRate ?? "?"}%`,
        "付费模型挂 pro group——纯免费账号调不了，需任意订阅作准入",
      ],
      assumptions: t.crowllmBonus ? [`充值 +100% 加赠生效（至 ${data.crowllmPromo.endsAtHuman}），成本按半价`] : [],
      warnings: ["延迟高成功率低，大批量需重试预算", ...rowRiskWarnings],
      blocked: true,
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: effRate, hasOverflow: true },
    }));
    const plan = planById(data, "crowllm-subscription");
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const credits = tier.credits as number;
      const usage = r4(baseCost * effMult);
      const excess = Math.max(0, usage - credits);
      const total = r4(fee + excess);
      lanes.push(lane({
        laneId: `crowllm-${tier.id}`, laneLabel: `CrowLLM ${tier.name} $${fee}/月`, providerId: "crowllm",
        family: "crowllm", kind: "subscription",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: Math.min(usage, credits), paygCost: 0, excessCost: r4(excess) },
        notes: [
          `$${credits} credit（1:1 美元、永不重置）· ${tier.multiplier}× 批发`,
          "订阅同时是 pro group 准入 + 解除 RPM 上限",
          `${row.perf?.tps ?? "?"} tok/s，成功率 ~${row.perf?.successRate ?? "?"}%`,
        ],
        assumptions: ["credit 视为等价现金；超出 credit 按折扣价续充"],
        warnings: ["延迟高成功率低（~94%），在线场景不适用", ...rowRiskWarnings],
        segments: {
          fixedFeeUsd: fee,
          seg0CapacityM: effRate > 0 ? r2(credits / effRate) : null, // credit 覆盖量（边际 0）
          overflowNativeRate: effRate, paygRate: effRate, hasOverflow: true,
        },
      }));
    }
  }

  // ---------- Experiential：目录价 + Pro/Max/Ultra ----------
  {
    const catIn = 0.3, catOut = 1.2, catCache = 0.006;
    const hitM = input.monthlyInputM * input.cacheHitRate;
    const missM = input.monthlyInputM * (1 - input.cacheHitRate);
    const gross = r4(hitM * catCache + missM * catIn + input.monthlyOutputM * catOut);
    const catRate = totalTokensM > 0 ? gross / totalTokensM : 0;
    // 未订阅目录价（免费账号 30M/月硬上限）
    lanes.push(lane({
      laneId: "experiential-catalog", laneLabel: "Experiential 目录价（未订阅）", providerId: "experiential",
      family: "experiential", kind: "payg",
      monthlyUSD: gross, nativeCurrency: "USD", nativeCost: gross,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: gross, excessCost: 0 },
      notes: ["未订阅按目录价 $0.30/$1.20 全价", "免费账号 1M tokens/天共享池"],
      warnings: ["低价 reka 路 76.9 tok/s 明显慢于主路"],
      infeasible: 30 < totalTokensM,
      supplyM: 30,
      infeasibleReason: 30 < totalTokensM ? `免费账号 1M tokens/天 × 30 = 30M tokens/月 < 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月` : undefined,
      segments: { fixedFeeUsd: 0, seg0CapacityM: null, overflowNativeRate: null, paygRate: catRate, hasOverflow: true },
    }));
    const plan = planById(data, "experiential-pro");
    for (const tier of plan.tiers) {
      const fee = tier.monthlyFee as number;
      const dailyCapM = (tier.dailyTokenCap as number) / 1e6;
      const monthlySupplyM = r2(dailyCapM * 30);
      const dailyFreeUsd = ((tier.dailyFreeCredits as number) / 100) * 30;
      const monthlyCreditsUsd = (tier.planCreditsPerMonth as number) / 100;
      const freeCovered = Math.min(gross, dailyFreeUsd);
      const overFree = Math.max(0, gross - dailyFreeUsd);
      const creditsCovered = Math.min(overFree, monthlyCreditsUsd);
      const cashExcess = r4(Math.max(0, overFree - monthlyCreditsUsd));
      const total = r4(fee + cashExcess);
      const physicallyCapped = totalTokensM > monthlySupplyM;
      lanes.push(lane({
        laneId: `experiential-${tier.id}`, laneLabel: `Experiential ${tier.name} $${fee}/月`, providerId: "experiential",
        family: "experiential", kind: "subscription",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: freeCovered + creditsCovered, paygCost: 0, excessCost: cashExcess },
        notes: [
          `每日免费池 ${(tier.dailyFreeCredits as number).toLocaleString()}cr≈$${(tier.dailyFreeCredits as number) / 100}/天 ×30 = $${dailyFreeUsd.toLocaleString()} 面值（UTC 重置）`,
          `速率上限：${(tier.rpm as number).toLocaleString()} RPM / ${dailyCapM.toLocaleString()}M tokens/天 → 月供应上限 ${monthlySupplyM.toLocaleString()}M tokens`,
          "260 tok/s · 99.9% 可用；ZDR 可强制",
        ],
        assumptions: ["按月总量 ÷30 天均匀分布近似", "月费含 credits 视为等额现金抵扣"],
        warnings: ["低价 reka 路 76.9 tok/s 明显慢于主路"],
        infeasible: physicallyCapped,
        supplyM: monthlySupplyM,
        infeasibleReason: physicallyCapped
          ? `最大供应 ${monthlySupplyM.toLocaleString()}M tokens/月（${tier.name} 每日 ${dailyCapM.toLocaleString()}M tokens × 30）< 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月——超上限请求物理上发不出去（429）；可作为瀑布头部吸收`
          : undefined,
        segments: {
          fixedFeeUsd: fee,
          seg0CapacityM: monthlySupplyM, // 每日池+credits 在物理上限内近似全覆盖（近似）
          overflowNativeRate: catRate, paygRate: catRate, hasOverflow: false, // 物理上限即封顶，无超额路径
        },
      }));
    }
  }

  // 未开售 lane 不进排名：排在全部可售 lane 之后
  return lanes.sort((a, b) => {
    if (!!a.unavailable !== !!b.unavailable) return a.unavailable ? 1 : -1;
    return a.monthlyUSD - b.monthlyUSD;
  });
}

// ============ 瀑布分配：组合方案优化 ============
export function computePlans(
  data: ProvidersData,
  input: CalcInput,
  t: Toggles,
  activeLaneIds: Set<string> | null,
  count = 3,
): { plans: PlanOption[]; baseline: PlanOption } {
  const allLanes = computeLanes(data, input, t);
  const totalTokensM = input.monthlyInputM + input.monthlyOutputM;
  // 可用 lane：未被用户取消、未因用途排除、非参照行、非 blocked
  const usable = allLanes.filter((l) =>
    !l.reference && !l.blocked && !l.batchExcluded && !l.unavailable && (activeLaneIds === null || activeLaneIds.has(laneKey(l)))
  );
  const paygLanes = usable.filter((l) => l.kind === "payg" || l.kind === "discounted-payg");
  const subLanes = usable.filter((l) => l.kind === "subscription");

  // —— 组合评估器：给定激活的"付费段"集合（订阅 + 折扣包），瀑布分配求总成本 ——
  // 付费段 = 任何带固定费的 lane：subscription（免费额度段）与 discounted-payg（纯低价段）
  function evaluate(active: LaneResult[]): PlanOption {
    // 防御：同一 family（同一家套餐）的多个 lane 是同一份订阅，不可能同时激活——只保留第一个
    const seenFamily = new Set<string>();
    const dedupedActive = active.filter((l) => (seenFamily.has(l.family) ? false : (seenFamily.add(l.family), true)));
    active = dedupedActive;
    // 基线 PAYG 段：只有无固定费的纯 PAYG（参照行不参与）
    const openPayg = paygLanes.filter((l) => l.kind === "payg" && l.segments.fixedFeeUsd === 0);

    let remaining = totalTokensM;
    const allocation: AllocationItem[] = [];
    let fixedFees = 0;
    const notes: string[] = [];

    // 1) 订阅免费段（边际 0）按容量从大到小灌
    const subsSorted = active
      .filter((l) => l.kind === "subscription")
      .sort((a, b) => (b.segments.seg0CapacityM ?? 0) - (a.segments.seg0CapacityM ?? 0));
    const overflowSources: { rate: number; laneId: string; label: string }[] = [];
    for (const sub of subsSorted) {
      const cap = sub.segments.seg0CapacityM ?? 0;
      const take = Math.min(remaining, cap);
      fixedFees += sub.segments.fixedFeeUsd;
      if (take > 0) {
        allocation.push({
          laneId: sub.laneId, laneLabel: sub.laneLabel, tokensM: r2(take),
          sharePct: r2((take / totalTokensM) * 100), costUsd: 0, fixedFeeUsd: r2(sub.segments.fixedFeeUsd),
          role: "free-pool",
        });
        remaining -= take;
      } else if (cap === 0 || cap == null) {
        fixedFees -= sub.segments.fixedFeeUsd; // 容量为 0 的订阅不产生价值，不计费（防御）
      }
      if (sub.segments.hasOverflow && sub.segments.overflowNativeRate != null) {
        overflowSources.push({ rate: sub.segments.overflowNativeRate, laneId: sub.laneId, label: `${sub.laneLabel} 超额` });
      }
    }

    // 2) 激活的折扣包 lane：低价段，固定费计入
    const discountedActive = active.filter((l) => l.kind === "discounted-payg");
    const discountSegments = discountedActive.map((l) => ({
      rate: l.segments.paygRate, laneId: l.laneId, label: l.laneLabel, fee: l.segments.fixedFeeUsd,
    }));

    // 3) 剩余需求交给最便宜的可用段：min(折扣包激活价, 订阅本家超额价, 纯 PAYG 价)
    const segments: { rate: number; laneId: string; label: string; fee: number; role: AllocationItem["role"] }[] = [];
    for (const s of discountSegments) segments.push({ ...s, role: "payg" });
    for (const src of overflowSources) segments.push({ rate: src.rate, laneId: src.laneId, label: src.label, fee: 0, role: "overflow-native" });
    for (const l of openPayg) segments.push({ rate: l.segments.paygRate, laneId: l.laneId, label: l.laneLabel, fee: 0, role: "payg" });
    segments.sort((a, b) => a.rate - b.rate);

    if (remaining > 0) {
      const best = segments[0];
      if (!best) {
        notes.push("⚠️ 没有可用的 PAYG 段消化剩余需求");
      } else {
        fixedFees += best.fee;
        allocation.push({
          laneId: best.laneId, laneLabel: best.label, tokensM: r2(remaining),
          sharePct: r2((remaining / totalTokensM) * 100), costUsd: r4(remaining * best.rate), fixedFeeUsd: r2(best.fee),
          role: best.role,
        });
        remaining = 0;
      }
    }

    // 同 lane 的免费段与超额段合并显示（crowllm 这类「订阅后统一批发价」的情况）
    const merged = new Map<string, AllocationItem>();
    for (const a of allocation) {
      const prev = merged.get(a.laneId);
      if (!prev) { merged.set(a.laneId, { ...a }); continue; }
      prev.tokensM = r2(prev.tokensM + a.tokensM);
      prev.costUsd = r4(prev.costUsd + a.costUsd);
      prev.sharePct = r2((prev.tokensM / totalTokensM) * 100);
      prev.fixedFeeUsd = r2(Math.max(prev.fixedFeeUsd, a.fixedFeeUsd));
      if (prev.role === "overflow-native" && a.role === "free-pool") prev.role = "free-pool";
    }
    allocation.length = 0;
    allocation.push(...merged.values());

    const marginalCost = allocation.reduce((s, a) => s + a.costUsd, 0);
    const totalCost = r4(fixedFees + marginalCost);
    const subIds = active.map((s) => s.laneId);
    return {
      planId: subIds.length > 0 ? subIds.join("+") : "baseline",
      title: "",
      totalCostUsd: totalCost,
      savingsVsBaselineUsd: 0,
      savingsPct: 0,
      subscriptions: subIds,
      allocation: allocation.sort((a, b) => b.tokensM - a.tokensM),
      notes,
    };
  }

  // —— 枚举：基线 + 单付费段 + 互不冲突的付费段对 ——
  const baseline = evaluate([]);
  baseline.planId = "baseline";
  baseline.title = "纯 PAYG 基线（无订阅）";

  // 付费段全集 = 订阅 + 折扣包
  const feeLanes = usable.filter((l) => l.kind === "subscription" || l.kind === "discounted-payg");
  const candidates: PlanOption[] = [];
  const familyOf = (l: LaneResult) => l.family;
  const seen = new Set<string>();
  const push = (plan: PlanOption) => {
    const key = [...plan.subscriptions].sort().join("|") + "::" + plan.allocation.map((a) => `${a.laneId}:${a.tokensM}`).join(",");
    if (!seen.has(key)) { seen.add(key); candidates.push(plan); }
  };
  for (const l of feeLanes) push(evaluate([l]));
  for (let i = 0; i < feeLanes.length; i++) {
    for (let j = i + 1; j < feeLanes.length; j++) {
      if (familyOf(feeLanes[i]) === familyOf(feeLanes[j])) continue;
      push(evaluate([feeLanes[i], feeLanes[j]]));
    }
  }
  candidates.sort((a, b) => a.totalCostUsd - b.totalCostUsd);
  // 去重：相同分配瀑布（谁分多少）只保留总成本最低的一个方案
  const deduped: PlanOption[] = [];
  const allocSeen = new Set<string>();
  for (const c of candidates) {
    const sig = c.allocation.map((a) => `${a.laneId}:${a.tokensM}`).join(",");
    if (!allocSeen.has(sig)) { allocSeen.add(sig); deduped.push(c); }
  }
  candidates.length = 0;
  candidates.push(...deduped);

  // 标题与节省额
  const baseCost = baseline.totalCostUsd;
  const plans = candidates.slice(0, count).map((p) => {
    const subNames = p.allocation.filter((a) => a.role === "free-pool").map((a) => a.laneLabel.replace(/ ¥\d+$| \$[\d.]+\/月/g, ""));
    const discountNames = p.allocation.filter((a) => a.role === "payg" && a.fixedFeeUsd > 0).map((a) => a.laneLabel);
    const parts = [...subNames, ...discountNames];
    p.title = parts.length > 0 ? `${parts.join(" + ")} 组合` : "纯 PAYG 组合";
    p.savingsVsBaselineUsd = r4(baseCost - p.totalCostUsd);
    p.savingsPct = baseCost > 0 ? r2(((baseCost - p.totalCostUsd) / baseCost) * 100) : 0;
    return p;
  });
  baseline.savingsVsBaselineUsd = 0;
  baseline.savingsPct = 0;

  return { plans, baseline };
}

function laneKey(l: LaneResult) { return l.laneId; }

// 盈亏平衡计算（保留原接口，页面未改）
export interface BreakevenCard {
  planId: string;
  planName: string;
  headline: string;
  breakeven: string;
  mechanism: string;
  fits: string[];
  notFits: string[];
  utilizationNote?: string;
}

export function breakevenCards(data: ProvidersData): BreakevenCard[] {
  const cards: BreakevenCard[] = [];
  const dr = planById(data, "deeprelay-flat");
  {
    cards.push({
      planId: dr.id, planName: "deeprelay Base $0.99/月",
      headline: "月输出 > ~4M tokens（闲时）或 ~2M（峰值）即回本",
      breakeven: "按 PAYG 闲时输出 $0.24/M：$0.99 ÷ $0.24 ≈ 4.1M 输出 tokens；峰值 $0.48/M 减半",
      mechanism: "flat plan：500M 输入 + 50M 输出/月额度（周上限 125M+12.5M），缓存按全价输入扣，超量转 PAYG",
      fits: ["每月输出稳定超过 4M tokens 的几乎所有用户", "批量任务打底 + PAYG 兜底", "看重权重核验（三源）的用户"],
      notFits: ["用量极小且不稳定的尝鲜用户（直接 PAYG 即可）", "需要 >62.5M/周 输出的集中跑批（撞周上限）"],
    });
  }
  {
    const cl = planById(data, "crowllm-subscription");
    const pro = cl.tiers.find((x) => x.id === "pro")!;
    cards.push({
      planId: cl.id, planName: `CrowLLM Pro $${pro.monthlyFee}/月`,
      headline: `打算在 CrowLLM 月花超过 $${pro.monthlyFee} 就是纯赚（credit ${pro.multiplier}× 批发）`,
      breakeven: `$${pro.monthlyFee} 买 $${pro.credits} credit（1:1 美元余额、永不重置）——即使只用一半也回本；且是 pro group 准入门槛`,
      mechanism: "订阅=批发 credit + pro group 准入；credit 永不重置；另解除每分钟请求上限",
      fits: ["已在用 CrowLLM 折扣渠道的用户", "能接受高延迟（~18s）低成功率（~94%）的离线批量", "叠加充值 +100% 加赠的双倍杠杆"],
      notFits: ["对延迟/成功率敏感的在线交互场景", "低使用量（<$25/月）的零星用户", "叠加充值加赠前的双倍杠杆"],
    });
  }
  {
    const ep = planById(data, "experiential-pro");
    const pro = ep.tiers.find((x) => x.id === "pro")!;
    cards.push({
      planId: ep.id, planName: "Experiential Pro $20/月",
      headline: "每天用量 ≤ $7 面值（约输入 20M+输出 1.5M tokens/天）则边际成本 $0",
      breakeven: `每日 700cr 免费额度 = $7/天 × 30 = $210/月面值；月用量目录价 < $210 时套餐费 $20 是唯一成本`,
      mechanism: "限额免费+超额目录价（目录 $0.30/$1.20 比 Eco/uncensored 贵 5-10 倍）；每日清零",
      fits: ["编程助手式日常交互使用（你已订阅，重度适用）", "要速度（260 tok/s）+稳定性（99.9%）+ ZDR 的场景", "每天用量波动小、很少超限"],
      notFits: ["批量任务——超量部分按目录价太贵", "单日突增型用量（每日上限锁死）"],
    });
  }
  {
    const bp = planById(data, "bailian-token-plan");
    const pro = bp.tiers.find((x) => x.id === "pro")!;
    cards.push({
      planId: bp.id, planName: `百炼 Token Plan Pro ¥${pro.monthlyFee}/月`,
      headline: `利用率 ≥ ${pro.breakevenUtil}%（约 ¥${Math.round((pro.monthlyFee as number) / 0.01).toLocaleString()}cr/月面值用量）即回本`,
      breakeven: `每 credit 成本 ¥${pro.costPerCredit} vs 面值 ¥0.01（官方文档实锤）= ${pro.breakevenUtil}% 盈亏平衡利用率；夜间 22-08 五折进一步放大`,
      mechanism: "credits 月度清零制；用尽即阻断不转按量；仅限编程/智能体交互使用",
      fits: ["Claude Code/Codex/Pi 等 coding agent 日常交互消耗", "能利用 22-08 五折窗口的夜间任务", "人民币结算+国内合规"],
      notFits: ["自动化批量调用（违反条款）", "用量不稳定（清零制，用不完浪费）", "不接受数据用于训练的场景"],
    });
  }
  {
    const unc = planById(data, "uncensored-30day");
    cards.push({
      planId: unc.id, planName: "UncensoredLabs 30 天折扣包",
      headline: "30 天内 token 花费超过套餐费的 40 倍才值（Developer $20→折扣 2.5%）",
      breakeven: "Developer：$20 credit 不打折，净收益 = 用量×2.5%；30 天用量 > $800 才跑赢零头——本质是充值送折扣窗口，小额直接 $3 起充即可",
      mechanism: "充值送折扣：credit 1:1 永不过期，折扣 30 天有效不叠加",
      fits: ["30 天内确定要花 $200+ 的重度用户（直接 Scale −10%）", "接受加密货币支付的用户"],
      notFits: ["小额间歇用户", "需要发票或对公支付的场景", "在意权重未核验风险的场景"],
    });
  }
  {
    const og = planById(data, "opencode-go");
    cards.push({
      planId: og.id, planName: "OpenCode Go $10/月",
      headline: "面额口径未确认——按目录价折算月用量超 ~$100 目录面值即回本；按 6 折价折算则超 ~$100 现金成本才回本",
      breakeven: "与纯 PAYG（$0.12/$0.48）对比：若面额按目录价计，$10 月费在月用量 PAYG 现金成本 >$10 ÷ 0.4 = $25 时回本（面额内全免）；若按 6 折价计，等同预存 $100 额度打 1 折。口径未确认前按保守（6 折价）估算 ⚠️",
      mechanism: "月面额池 + 5h/周/月三层滚动窗；超面额 Extra Usage 按 PAYG 价；仅限 coding agent 流量",
      fits: ["Claude Code/Codex/Pi 等 coding agent 的日常交互消耗", "月内用量分布不均（池是月度自由分配，不像 Experiential 每日清零）", "想锁定成本上限的用户"],
      notFits: ["非 coding 场景（无 session ID 的客户端只能用 PAYG）", "集中突发跑批（5h 滚动窗会卡住）", "需要确定成本上限前想先弄清面额口径的决策——先去官方确认"],
    });
  }
  return cards;
}
