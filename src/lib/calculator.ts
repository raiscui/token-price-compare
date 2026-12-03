// 成本计算器引擎 — 纯函数，无 UI 依赖，可在 Node 里直接验证
// 每个管道返回月成本（USD）+ 分解 + 假设说明。所有近似都写进 notes/assumption，UI 必须展示。

import type { ProvidersData, RateSet, Row } from "./types";

export interface CalcInput {
  monthlyInputM: number; // 月输入 tokens（百万）
  monthlyOutputM: number; // 月输出 tokens（百万）
  cacheHitRate: number; // 缓存命中率 0-1（按输入 tokens 计）
  peakShare: number; // 峰值用量占比 0-1（工作日白天）
  nightShare: number; // 夜间占比 0-1（工作日夜间）
}

export interface Toggles {
  ogwEcoDoubled: boolean; // OpenGateway Eco >256K 输入翻倍
  crowllmBonus: boolean; // CrowLLM 充值 +100% 加赠
  crowllmPlan: "none" | "pro"; // CrowLLM 订阅
  uncensoredPkg: "none" | "developer" | "growth" | "scale"; // 30 天折扣包
  deeprelayPlan: "payg" | "base" | "plus" | "hybrid"; // flat plan
  experientialPro: boolean; // 已订阅 Pro $20
  bailianTokenPlan: "none" | "lite" | "essential" | "standard" | "pro"; // 百炼 Token Plan
  opencodePlan: "none" | "go" | "go-plus"; // OpenCode Go 订阅（月面额池）
  experientialTier: "pro" | "max" | "ultra"; // Experiential 档（experientialPro=true 时生效）
}

export const defaultToggles: Toggles = {
  ogwEcoDoubled: false,
  crowllmBonus: false,
  crowllmPlan: "none",
  uncensoredPkg: "none",
  deeprelayPlan: "hybrid",
  experientialPro: true,
  bailianTokenPlan: "none",
  opencodePlan: "none",
  experientialTier: "pro",
};

export interface CostBreakdown {
  subscriptionFee: number;
  includedUsage: number; // 套餐内消化的面值
  paygCost: number;
  excessCost: number; // 超量部分
}

export interface LaneResult {
  laneId: string;
  laneLabel: string;
  providerId: string;
  monthlyUSD: number;
  nativeCurrency: "USD" | "CNY";
  nativeCost: number; // 原生货币口径（USD 渠道与 monthlyUSD 相同）
  breakdown: CostBreakdown;
  notes: string[];
  assumptions: string[];
  warnings: string[];
  reference?: boolean; // 参照行，不参与"最便宜"评选
  blocked?: boolean; // 例如 crowllm 免费用户用不了付费渠道
  notApplicable?: boolean; // 该 toggle 组合下不出现
  infeasible?: boolean; // 供应量上限 < 用户用量 → 出局到"不可行区"，不参与排名
  supplyM?: number; // 月供应上限（百万 tokens/月，近似换算口径）
  infeasibleReason?: string; // 出局原因（供应上限/物理限速等）
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

function splitBuckets(input: CalcInput) {
  const { monthlyInputM, monthlyOutputM, cacheHitRate, peakShare, nightShare } = input;
  const weekendShare = Math.max(0, 1 - peakShare - nightShare);
  const mk = (share: number) => ({
    inputM: monthlyInputM * share,
    outputM: monthlyOutputM * share,
    hitM: monthlyInputM * share * cacheHitRate,
    missM: monthlyInputM * share * (1 - cacheHitRate),
  });
  return {
    day: mk(peakShare),
    night: mk(nightShare),
    weekend: mk(weekendShare),
    weekendShare,
  };
}

function bucketCost(b: { hitM: number; missM: number; outputM: number }, rates: RateSet, hitRateOverride?: number) {
  const hitRate = hitRateOverride ?? (rates.cachedInput != null ? 1 : 0);
  const cachePrice = rates.cachedInput ?? rates.input;
  return r4(b.hitM * cachePrice + b.missM * rates.input + b.outputM * rates.output);
}

function constantCost(input: CalcInput, rates: RateSet, multiplier = 1) {
  const hitM = input.monthlyInputM * input.cacheHitRate;
  const missM = input.monthlyInputM * (1 - input.cacheHitRate);
  const cachePrice = rates.cachedInput ?? rates.input;
  return r4((hitM * cachePrice + missM * rates.input + input.monthlyOutputM * rates.output) * multiplier);
}

function timeWindowCost(input: CalcInput, row: Row) {
  const buckets = splitBuckets(input);
  const p = row.pricing;
  if (p.kind !== "time-window" || !p.buckets) return null;
  return r4(
    bucketCost(buckets.day, p.buckets.workdayDay) +
    bucketCost(buckets.night, p.buckets.workdayNight) +
    bucketCost(buckets.weekend, p.buckets.weekend)
  );
}

type LaneDraft = Omit<LaneResult, "notes" | "assumptions" | "warnings" | "breakdown" | "monthlyUSD"> &
  Partial<Pick<LaneResult, "notes" | "assumptions" | "warnings" | "breakdown">> & { monthlyUSD: number };

function lane(partial: LaneDraft): LaneResult {
  return { notes: [], assumptions: [], warnings: [], breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: 0, excessCost: 0 }, ...partial, monthlyUSD: r2(partial.monthlyUSD) };
}

const rowById = (data: ProvidersData, id: string) => data.rows.find((r) => r.rowId === id)!;
const planById = (data: ProvidersData, id: string) => data.plans.find((p) => p.id === id)!;

export function computeLanes(data: ProvidersData, input: CalcInput, t: Toggles): LaneResult[] {
  const lanes: LaneResult[] = [];
  const cny = data.cnyPerUsd;

  // ---------- 1. 官方 DeepSeek PAYG ----------
  {
    const row = rowById(data, "deepseek-official");
    const costCny = timeWindowCost(input, row)!;
    lanes.push(lane({
      laneId: "official-payg", laneLabel: "官方 PAYG", providerId: "deepseek-official",
      monthlyUSD: costCny / cny, nativeCurrency: "CNY", nativeCost: r2(costCny),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: costCny / cny, excessCost: 0 },
      notes: [
        "人民币计价（中文官方页为权威口径）：输入 ¥2/¥1、缓存 ¥0.04/¥0.02、输出 ¥8/¥4（峰/闲）",
        "峰值 = 北京时间工作日 9:00-12:00 + 14:00-18:00（英文页的 UTC 01-04/06-10 是同一时段）；周末+法定节假日全天闲时",
        "美元价 $0.30/$0.006/$1.20 为等值换算，国际结算走美元",
        `汇率 ${cny}（推断/约定）`,
        "⚠️ 旧资料里的 deepseek-chat（V3，缓存命中曾 ¥0.5）已下线——官方当前只有 deepseek-flash 与 deepseek-v4-pro 两个模型",
      ],
      assumptions: ["峰值用量占比按你填的数值直接映射到峰值窗口（简化）"],
    }));
  }

  // ---------- 2/3. 百炼 & 硅基 PAYG（参照行） ----------
  for (const [rowId, laneId, label, prov] of [
    ["bailian-payg", "bailian-payg", "百炼按量（参照）", "bailian"],
    ["siliconflow-payg", "siliconflow-payg", "硅基流动按量（参照）", "siliconflow"],
  ] as const) {
    const row = rowById(data, rowId);
    const costCny = timeWindowCost(input, row)!;
    lanes.push(lane({
      laneId, laneLabel: label, providerId: prov,
      monthlyUSD: costCny / cny, nativeCurrency: "CNY", nativeCost: r2(costCny),
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: costCny / cny, excessCost: 0 },
      notes: ["北京时间凌晨 2-8 点闲时；周末不半价", `汇率 ${cny}（推断/约定）`],
      reference: true,
    }));
  }

  // ---------- 4. 百炼 Token Plan ----------
  if (t.bailianTokenPlan !== "none") {
    const plan = planById(data, "bailian-token-plan");
    const tier = plan.tiers.find((x) => x.id === t.bailianTokenPlan)!;
    const fee = tier.monthlyFee as number;
    const credits = tier.creditsPerMonth as number;
    const buckets = splitBuckets(input);
    const row = rowById(data, "bailian-payg");
    const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
    // —— 成本口径（实际，夜间 22-08 五折）：hit tokens 只按缓存价计，不再叠全价输入 ——
    const faceCost = (b: { hitM: number; missM: number; outputM: number }, rates: RateSet, half: boolean) => {
      const base = b.hitM * (rates.cachedInput ?? rates.input) + b.missM * rates.input + b.outputM * rates.output;
      return half ? base / 2 : base;
    };
    const usageFaceCny =
      faceCost(buckets.day, p.buckets!.workdayDay, false) +
      faceCost(buckets.night, p.buckets!.workdayNight, true) +
      faceCost(buckets.weekend, p.buckets!.workdayDay, false); // 周末按目录近似
    const usageCreditsActual = usageFaceCny / 0.01; // 1cr = ¥0.01 面值（官方文档实锤）
    // —— 供应量校验口径（保守）：按非折后峰值 Credits 单价计，夜间五折不提高供应上限 ——
    // Credits 单价：输入 200cr/M、输出 800cr/M、缓存 40cr/M
    const needCreditsConservative =
      input.monthlyInputM * (1 - input.cacheHitRate) * 200 +
      input.monthlyInputM * input.cacheHitRate * 40 +
      input.monthlyOutputM * 800;
    // 最多可加 5 个用量包（20,000cr/个）——供应量上限按"拉满用量包"计
    const maxTopupCredits = 5 * 20000;
    const maxCapacity = credits + maxTopupCredits;
    const effectiveCrPerM = input.monthlyInputM + input.monthlyOutputM > 0
      ? needCreditsConservative / (input.monthlyInputM + input.monthlyOutputM)
      : 1;
    const supplyM = r2(maxCapacity / effectiveCrPerM);
    const totalTokensM = input.monthlyInputM + input.monthlyOutputM;
    const infeasible = needCreditsConservative > maxCapacity;
    // 可行时的真实成本：月费 + 必要用量包（按实际折后消耗）
    const packsNeeded = usageCreditsActual <= credits ? 0 : Math.min(5, Math.ceil((usageCreditsActual - credits) / 20000));
    const enoughWithPacks = usageCreditsActual <= credits + packsNeeded * 20000;
    const topupCost = enoughWithPacks ? packsNeeded * 100 : 0;
    const totalCny = fee + topupCost;
    const usd = totalCny / cny;
    lanes.push(lane({
      laneId: "bailian-tokenplan", laneLabel: `百炼 Token Plan ${tier.name}`, providerId: "bailian",
      monthlyUSD: usd, nativeCurrency: "CNY", nativeCost: r2(totalCny),
      breakdown: { subscriptionFee: fee / cny, includedUsage: Math.min(usageCreditsActual, credits) * 0.01 / cny, paygCost: 0, excessCost: topupCost / cny },
      notes: [
        `月额度 ${credits.toLocaleString()} cr（1cr=¥0.01 官方文档实锤；Credits 单价：输入 200cr/M、输出 800cr/M、缓存峰 40cr/M 闲 20cr/M）；本月用量实际消耗约 ${Math.round(usageCreditsActual).toLocaleString()} cr${packsNeeded > 0 ? `，已超出套餐额度，需加 ${packsNeeded} 个用量包（¥100/个，已计入成本）` : "，套餐额度内消化"}`,
        "每晚 22-08 点 DeepSeek 全系 Credits 5 折",
        "额度用尽即阻断不转按量；仅限编程/智能体交互使用，禁止自动化批量调用；数据用于训练",
        "个人版新用户半价已于 2026-11-30 过期",
      ],
      assumptions: ["夜间用量近似全部落在 22-08 折扣窗内", "周末用量未享受五折（按目录）", "用量包按需加购（最多 5 个），已按实际消耗计入成本"],
      warnings: infeasible
        ? []
        : (!enoughWithPacks ? [`实际消耗 ${Math.round(usageCreditsActual).toLocaleString()}cr 超出套餐+5 个用量包上限，会被阻断`] : []),
      infeasible,
      supplyM,
      infeasibleReason: infeasible
        ? `最大供应 ${supplyM.toLocaleString()}M tokens/月（${tier.name} 额度 ${credits.toLocaleString()}cr + 拉满 5 个用量包共 ${maxCapacity.toLocaleString()}cr，按保守非折后口径需 ${Math.round(needCreditsConservative).toLocaleString()}cr）< 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月——额度用尽即阻断不转按量，供应量硬上限`
        : undefined,
    }));
  }

  // ---------- 5. OpenGateway Eco ----------
  {
    const row = rowById(data, "opengateway-eco");
    const rates = t.ogwEcoDoubled && row.ecoDoubled ? row.ecoDoubled : (row.pricing as RateSet & { kind: string });
    const cost = constantCost(input, rates);
    lanes.push(lane({
      laneId: "ogw-eco", laneLabel: "OpenGateway Eco", providerId: "opengateway",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: ["−90% 常时促销，可能随时结束", "无速度公开数据（未公开吞吐/TTFT）"],
      assumptions: t.ogwEcoDoubled ? ["已开启 >256K 总输入翻倍：全部用量按翻倍价计（保守上界）"] : ["假设单请求输入 ≤256K，未触发翻倍"],
      warnings: ["max_output 仅 64K（官方 384K）"],
    }));
  }

  // ---------- 6. OpenGateway UltraFast ----------
  {
    const row = rowById(data, "opengateway-ultrafast");
    const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
    const s = p.schedule!;
    const buckets = splitBuckets(input);
    // 工作日白天：10-13/15-19 为 −30% 档（7h），13-15/19-24 为 −50% 档（7h），各半加权
    const avgDay: RateSet = {
      input: (s.disc30.input + s.disc50.input) / 2,
      cachedInput: ((s.disc30.cachedInput ?? s.disc30.input) + (s.disc50.cachedInput ?? s.disc50.input)) / 2,
      output: (s.disc30.output + s.disc50.output) / 2,
    };
    const cost = r4(
      bucketCost(buckets.day, avgDay) +
      bucketCost(buckets.night, s.off70) +
      bucketCost(buckets.weekend, s.off70)
    );
    lanes.push(lane({
      laneId: "ogw-ultrafast", laneLabel: "OpenGateway UltraFast", providerId: "opengateway",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: ["KST 分时段：0-10 点+周末全天 −70%；工作日 −30%/−50% 交错", "有 per-key 并发限制（超限 429）"],
      assumptions: ["工作日白天按 −30%/−50% 两档时长各半加权", "夜间用量近似全部落在 0-10 点 −70% 窗口"],
      warnings: ["max_output 仅 64K（官方 384K）", "速度未公开"],
    }));
  }

  // ---------- 6.5 OpenCode PAYG（限时 60% off） ----------
  {
    const row = rowById(data, "opencode-payg");
    const rates = row.pricing as RateSet & { kind: string };
    const cost = constantCost(input, rates);
    lanes.push(lane({
      laneId: "opencode-payg", laneLabel: "OpenCode PAYG（60% off）", providerId: "opencode",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: cost, excessCost: 0 },
      notes: ["目录价与官方一致（$0.30/$1.20）再 6 折促销；不分峰谷", "不限客户端（任何 SDK/agent）"],
      warnings: ["限时促销价——促销结束后成本 ×2.5（结束时间未公布）"],
    }));
  }

  // ---------- 6.6 OpenCode Go 订阅（月面额池） ----------
  if (t.opencodePlan !== "none") {
    const plan = planById(data, "opencode-go");
    const tier = plan.tiers.find((x) => x.id === t.opencodePlan)!;
    const fee = tier.monthlyFee as number;
    const pool = tier.monthlyLimitUsd as number;
    const row = rowById(data, "opencode-payg");
    const saleRates = row.pricing as RateSet & { kind: string };
    // 用量现金成本（PAYG 6 折价）
    const saleCost = constantCost(input, saleRates);
    // 两种面额口径：目录价口径（宽松，额度耐用 2.5×）与 6 折价口径（保守）
    const catalogRates: RateSet = { input: 0.3, cachedInput: 0.006, output: 1.2 };
    const faceCatalog = constantCost(input, catalogRates);
    const faceSale = saleCost;
    const inPoolConservative = faceSale <= pool;
    const inPoolOptimistic = faceCatalog <= pool;
    // 成本估算采用保守口径（6 折价计面额）；超额按 PAYG 价现金补缴（近似：超出比例 × 现金成本）
    const excessRatio = inPoolConservative ? 0 : Math.max(0, (faceSale - pool) / faceSale);
    const excessCost = r4(saleCost * excessRatio);
    const total = r4(fee + excessCost);
    const caliberDisagree = inPoolConservative !== inPoolOptimistic;
    lanes.push(lane({
      laneId: "opencode-go", laneLabel: `OpenCode ${tier.name} $${fee}/月（月面额池 $${pool}）`, providerId: "opencode",
      monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
      breakdown: { subscriptionFee: fee, includedUsage: Math.min(faceSale, pool), paygCost: 0, excessCost },
      notes: [
        `面额口径【待确认】：官方未写明 $${pool}/月面额按目录价 $0.30/$1.20 还是 6 折价 $0.12/$0.48 折算`,
        `保守口径（6 折价折算）：本月用量面值 $${r2(faceSale)}，池 $${pool} → ${inPoolConservative ? "全部消化，边际 $0" : `超额 $${excessCost} 按 PAYG 价补缴`}`,
        `宽松口径（目录价折算）：面值 $${r2(faceCatalog)} → ${inPoolOptimistic ? "也能全部消化" : "同样超额"}${caliberDisagree ? " ⚠️ 两种口径结论相反！" : ""}`,
        `5h 滚动窗相对额度 ${Number(tier.per5h).toLocaleString()}（估算 ${(tier.est5h as number | undefined)?.toLocaleString() ?? "—"} 请求/5h）；5h/周/月三层窗口`,
        "硬约束：仅限 coding agent 流量（客户端须自带 user-agent + session ID；Claude Code/Codex/Pi 已验证）；DeepSeek 需在 Regions 选 Global",
      ],
      assumptions: [
        "成本估算采用保守口径（6 折价计面额）；若实际按目录价计，本成本是上限",
        "月内自由分配（不同于 Experiential 的每日清零）",
        "5h/周滚动窗未建模——均匀用量成立，集中爆发会撞窗",
      ],
      warnings: caliberDisagree ? ["两种面额口径结论相反——实际成本介于本值与纯 PAYG 之间，待官方确认口径"] : [],
    }));
  }

  // ---------- 7. deeprelay ----------
  {
    const row = rowById(data, "deeprelay");
    const p = row.pricing as Extract<typeof row.pricing, { kind: "time-window" }>;
    const buckets = splitBuckets(input);
    const paygCost = timeWindowCost(input, row)!;
    const plan = planById(data, "deeprelay-flat");

    const flatCost = (tierId: string) => {
      const tier = plan.tiers.find((x) => x.id === tierId)!;
      const fee = tier.monthlyFee as number;
      const inCapM = tier.allowanceInputM as number;
      const outCapM = tier.allowanceOutputM as number;
      // 套餐内扣额：输入+缓存都按全价输入扣（缓存不优惠），按 ×1 权重
      const inputUnits = input.monthlyInputM; // hit+miss 同价扣
      const inExcessM = Math.max(0, inputUnits - inCapM);
      const outExcessM = Math.max(0, input.monthlyOutputM - outCapM);
      const inCov = Math.min(inputUnits, inCapM);
      const outCov = Math.min(input.monthlyOutputM, outCapM);
      // 超额按 PAYG 价（桶比例加权近似）；输入/输出分开算超额现金
      const totalIn = input.monthlyInputM || 1;
      const totalOut = input.monthlyOutputM || 1;
      const inCostFull =
        (buckets.day.hitM + buckets.day.missM) * p.buckets!.workdayDay.input +
        (buckets.night.hitM + buckets.night.missM) * p.buckets!.workdayNight.input +
        (buckets.weekend.hitM + buckets.weekend.missM) * p.buckets!.weekend.input;
      const outCostFull =
        buckets.day.outputM * p.buckets!.workdayDay.output +
        buckets.night.outputM * p.buckets!.workdayNight.output +
        buckets.weekend.outputM * p.buckets!.weekend.output;
      const inExcessCost = inCostFull * (inExcessM / totalIn);
      const outExcessCost = outCostFull * (outExcessM / totalOut);
      const excess = r4(inExcessCost + outExcessCost);
      const total = r4(fee + excess);
      const weeklyNote =
        inputUnits / 4.33 > (tier.weeklyCapInputM as number) || input.monthlyOutputM / 4.33 > (tier.weeklyCapOutputM as number)
          ? `注意：月均摊到每周超过周上限（${tier.weeklyCapInputM}M in / ${tier.weeklyCapOutputM}M out），集中使用会被周重置卡住`
          : null;
      return {
        total, fee, excess,
        notes: [
          `额度内消化：输入 ${r2(inCov)}M/${inCapM}M、输出 ${r2(outCov)}M/${outCapM}M`,
          "套餐内缓存命中按全价输入扣额度（不享受缓存折扣）",
          "V4.1-Flash-1017 扣费倍率 ×1",
          `套餐月供应量 ≈ 周上限 ×4.33 = 输入 ${r2((tier.weeklyCapInputM as number) * 4.33)}M / 输出 ${r2((tier.weeklyCapOutputM as number) * 4.33)}M；超出部分转 PAYG（设计内路径，已计入成本）`,
          ...(weeklyNote ? [weeklyNote] : []),
        ],
      };
    };

    if (t.deeprelayPlan === "payg") {
      lanes.push(lane({
        laneId: "deeprelay-payg", laneLabel: "deeprelay PAYG", providerId: "deeprelay",
        monthlyUSD: paygCost, nativeCurrency: "USD", nativeCost: paygCost,
        breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost, excessCost: 0 },
        notes: ["226 tok/s · TTFT 2.0s（7 天 p50）", "唯一三源权重核验", "峰值 = UTC 01-04+06-10 工作日"],
      }));
    } else if (t.deeprelayPlan === "hybrid") {
      const base = flatCost("base");
      const hybrid = r4(base.total);
      lanes.push(lane({
        laneId: "deeprelay-hybrid", laneLabel: "deeprelay Base $0.99 + 超量 PAYG", providerId: "deeprelay",
        monthlyUSD: hybrid, nativeCurrency: "USD", nativeCost: hybrid,
        breakdown: { subscriptionFee: base.fee, includedUsage: 0, paygCost: 0, excessCost: base.excess },
        notes: ["推荐组合：Base 打底 + 超出按 PAYG 扣余额", ...base.notes],
        assumptions: ["周上限未建模，按月额度直接抵扣（用量均匀时成立）", "缓存命中按全价输入扣额度"],
      }));
    } else {
      const fc = flatCost(t.deeprelayPlan);
      lanes.push(lane({
        laneId: `deeprelay-${t.deeprelayPlan}`, laneLabel: `deeprelay ${t.deeprelayPlan === "base" ? "Base $0.99" : "Plus $4.99"}`, providerId: "deeprelay",
        monthlyUSD: fc.total, nativeCurrency: "USD", nativeCost: fc.total,
        breakdown: { subscriptionFee: fc.fee, includedUsage: 0, paygCost: 0, excessCost: fc.excess },
        notes: fc.notes,
        assumptions: ["周上限未建模，按月额度直接抵扣", "缓存命中按全价输入扣额度"],
      }));
    }
  }

  // ---------- 8. UncensoredLabs ----------
  {
    const fast = rowById(data, "uncensored-fast");
    const discount = t.uncensoredPkg === "none" ? 0 : t.uncensoredPkg === "developer" ? 0.025 : t.uncensoredPkg === "growth" ? 0.05 : 0.10;
    const pkgFee = t.uncensoredPkg === "none" ? 0 : t.uncensoredPkg === "developer" ? 20 : t.uncensoredPkg === "growth" ? 50 : 200;
    const base = constantCost(input, fast.pricing as RateSet & { kind: string });
    const cost = r4(base * (1 - discount) + pkgFee * 0); // 套餐费=等额 credit，非纯成本（永不过期）
    const label = t.uncensoredPkg === "none" ? "UncensoredLabs fast PAYG" : `UncensoredLabs fast + ${t.uncensoredPkg} 折扣包`;
    lanes.push(lane({
      laneId: "uncensored-fast", laneLabel: label, providerId: "uncensoredlabs",
      monthlyUSD: cost, nativeCurrency: "USD", nativeCost: cost,
      breakdown: { subscriptionFee: pkgFee, includedUsage: 0, paygCost: r4(base * (1 - discount)), excessCost: 0 },
      notes: [
        "全场最低输出价；114.8 tok/s · TTFT 1.1s",
        "credit 永不过期；折扣包本质是充值送 30 天折扣窗口",
        t.uncensoredPkg !== "none" ? `折扣 −${discount * 100}%（30 天内）；套餐费已含等额 credit，不计为额外成本` : "未购折扣包，按原价",
        "支付仅加密货币，合规风险自担",
      ],
      warnings: ["价格低于成本线（约官方 1/10），权重未经第三方核验"],
    }));
  }

  // ---------- 9. CrowLLM ----------
  {
    const row = rowById(data, "crowllm-discount");
    const baseCost = constantCost(input, row.pricing as RateSet & { kind: string });
    const effMult = t.crowllmBonus ? 0.5 : 1;
    if (t.crowllmPlan === "none") {
      lanes.push(lane({
        laneId: "crowllm-payg", laneLabel: "CrowLLM 折扣渠道 PAYG", providerId: "crowllm",
        monthlyUSD: r4(baseCost * effMult), nativeCurrency: "USD", nativeCost: r4(baseCost * effMult),
        breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: r4(baseCost * effMult), excessCost: 0 },
        notes: [
          `${row.perf?.tps ?? "?"} tok/s，avg latency ~${row.perf?.latencySec ?? "?"}s，成功率 ~${row.perf?.successRate ?? "?"}%`,
          "付费模型挂在 pro group——纯免费账号调不了此渠道，需任意订阅作准入",
        ],
        assumptions: t.crowllmBonus ? [`充值 +100% 加赠生效中（至 ${data.crowllmPromo.endsAtHuman}），PAYG 成本按半价计`] : [],
        warnings: ["延迟高成功率低，大批量需重试预算"],
        blocked: t.crowllmPlan === "none",
      }));
    } else {
      const plan = planById(data, "crowllm-subscription");
      const tier = plan.tiers.find((x) => x.id === "pro")!;
      const fee = tier.monthlyFee as number;
      const credits = tier.credits as number;
      const usage = r4(baseCost * effMult);
      const excess = Math.max(0, usage - credits);
      const total = r4(fee + excess);
      lanes.push(lane({
        laneId: "crowllm-pro", laneLabel: `CrowLLM Pro $${fee} 订阅（含 $${credits} credit）`, providerId: "crowllm",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: Math.min(usage, credits), paygCost: 0, excessCost: r4(excess) },
        notes: [
          `credit 1:1=美元余额且永不重置：本月消化 $${r2(Math.min(usage, credits))}，剩余 $${r2(Math.max(0, credits - usage))} 滚存`,
          "订阅同时是 pro group 准入门槛，并解除每分钟请求上限",
          `credit 溢价 ${tier.multiplier}×（批发价）`,
        ],
        assumptions: [
          "订阅 credit 视为等价现金（永不过期），费用仅计月费 + 超出 credit 的补充充值",
          ...(t.crowllmBonus ? [`充值 +100% 加赠生效中（至 ${data.crowllmPromo.endsAtHuman}）`] : []),
        ],
        warnings: ["延迟高成功率低，大批量需重试预算"],
      }));
    }
  }

  // ---------- 10. Experiential ----------
  {
    const row = rowById(data, "experiential");
    const catIn = 0.3, catOut = 1.2, catCache = 0.006;
    const hitM = input.monthlyInputM * input.cacheHitRate;
    const missM = input.monthlyInputM * (1 - input.cacheHitRate);
    const gross = r4(hitM * catCache + missM * catIn + input.monthlyOutputM * catOut);
    if (t.experientialPro) {
      const plan = planById(data, "experiential-pro");
      const tier = plan.tiers.find((x) => x.id === t.experientialTier) ?? plan.tiers[0];
      const fee = tier.monthlyFee as number;
      const dailyFreeUsd = ((tier.dailyFreeCredits as number) / 100) * 30; // 每日免费池（cr→USD 面值）× 30 天
      const monthlyCreditsUsd = (tier.planCreditsPerMonth as number) / 100; // 月费所含 credits（≈月费等额）
      const freeCovered = Math.min(gross, dailyFreeUsd);
      // 超出每日免费池的部分：先扣月费所含 credits，credits 用尽后才按目录价现金计费（近似上限）
      const overFree = Math.max(0, gross - dailyFreeUsd);
      const creditsCovered = Math.min(overFree, monthlyCreditsUsd);
      const cashExcess = r4(Math.max(0, overFree - monthlyCreditsUsd));
      const total = r4(fee + cashExcess);
      const totalTokensM = input.monthlyInputM + input.monthlyOutputM;
      const monthlySupplyM = r2((tier.dailyTokenCap as number) * 30 / 1e6); // 每日 tokens 上限 × 30 天
      lanes.push(lane({
        laneId: "experiential-pro", laneLabel: `Experiential ${tier.name} $${fee}（限额免费+超额目录价）`, providerId: "experiential",
        monthlyUSD: total, nativeCurrency: "USD", nativeCost: total,
        breakdown: { subscriptionFee: fee, includedUsage: freeCovered + creditsCovered, paygCost: 0, excessCost: cashExcess },
        notes: [
          `每日免费池 ${(tier.dailyFreeCredits as number).toLocaleString()}cr≈$${(tier.dailyFreeCredits as number) / 100}/天 ×30 天 = $${dailyFreeUsd.toLocaleString()} 面值（UTC 00:00 重置；同一池覆盖核心免费+非核心折扣）；本月目录价用量 $${r2(gross)}`,
          freeCovered >= gross
            ? "全部用量落在每日免费池内，边际成本 $0"
            : `超出免费池 $${r2(overFree)}：月费含 ${(tier.planCreditsPerMonth as number).toLocaleString()}cr≈$${monthlyCreditsUsd} 抵扣 $${r2(creditsCovered)}${cashExcess > 0 ? `，credits 用尽后现金补缴 $${cashExcess}（按目录价 $0.30/$1.20）` : "，全部抵扣完"}`,
          `速率上限：${(tier.rpm as number).toLocaleString()} RPM / ${((tier.tpm as number) / 1e6).toLocaleString()}M TPM / ${((tier.dailyTokenCap as number) / 1e6).toLocaleString()}M tokens/天`,
          "260 tok/s · TTFT 0.6s · 99.9% 可用（瀑布路由主路）",
          "ZDR 可强制；BYOK 免限流不计 credit；年付免 2 个月",
        ],
        assumptions: [
          "按月总量 ÷ 30 天均匀分布近似；突增单日用量可能更早触及每日上限",
          "月费所含 credits 视为等额现金抵扣（若当月用不完则高估价值）",
          "超额现金按目录原价计——实际可选暂停而非继续付费",
        ],
        warnings: ["低价 reka 路 76.9 tok/s 明显慢于主路"],
        infeasible: monthlySupplyM < totalTokensM,
        supplyM: monthlySupplyM,
        infeasibleReason: monthlySupplyM < totalTokensM
          ? `最大供应 ${monthlySupplyM.toLocaleString()}M tokens/月（${tier.name} 每日上限 ${((tier.dailyTokenCap as number) / 1e6).toLocaleString()}M tokens × 30 天）< 你的需求 ${r2(totalTokensM).toLocaleString()}M tokens/月——超上限的请求物理上发不出去（429），不是钱的问题`
          : undefined,
      }));
    } else {
      lanes.push(lane({
        laneId: "experiential-catalog", laneLabel: "Experiential 目录价（未订阅）", providerId: "experiential",
        monthlyUSD: gross, nativeCurrency: "USD", nativeCost: gross,
        breakdown: { subscriptionFee: 0, includedUsage: 0, paygCost: gross, excessCost: 0 },
        notes: ["未订阅按目录价 $0.30/$1.20 全价", "免费账号 1M tokens/天 共享核心模型（需 $1 信用卡验证）"],
        warnings: ["低价 reka 路 76.9 tok/s 明显慢于主路"],
        infeasible: 30 < input.monthlyInputM + input.monthlyOutputM,
        supplyM: 30,
        infeasibleReason: 30 < input.monthlyInputM + input.monthlyOutputM
          ? `最大供应 30M tokens/月（免费账号 1M tokens/天 × 30 天共享池）< 你的需求 ${r2(input.monthlyInputM + input.monthlyOutputM).toLocaleString()}M tokens/月——未订阅按目录价也有速率上限`
          : undefined,
      }));
    }
  }

  return lanes.sort((a, b) => a.monthlyUSD - b.monthlyUSD);
}

// 盈亏平衡计算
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
      notFits: ["对延迟/成功率敏感的在线交互场景", "不需要 pro 模型的零氪用户（:free 成功率 3.8% 不可用）"],
      utilizationNote: "credit 永不重置，无利用率门槛——买了不亏，只在别处更便宜时才有机会成本",
    });
  }
  {
    const ex = planById(data, "experiential-pro");
    cards.push({
      planId: ex.id, planName: "Experiential Pro $20/月",
      headline: "每天用量 ≤ $7 面值（约输入 20M+输出 1.5M tokens/天）则边际成本 $0",
      breakeven: "每日 700cr 免费额度 ≈ $7/天 × 30 = $210/月面值；月用量目录价 < $210 时套餐费 $20 是唯一成本",
      mechanism: "限额内免费 + 超额按目录原价 $0.30/$1.20（比其他家贵 5-10 倍）",
      fits: ["编程助手式日常交互使用（你已订阅，重活分流）", "要速度（260 tok/s）+ 稳定性（99.9%）+ ZDR 的场景", "每天用量波动小、很少超限"],
      notFits: ["批量任务——超量部分按目录价太贵", "单日突增型用量（每日上限卡死）"],
    });
  }
  {
    const unc = planById(data, "uncensored-30day");
    cards.push({
      planId: unc.id, planName: "UncensoredLabs 30 天折扣包",
      headline: "30 天内 token 花费超过套餐费的 40 倍才值（Developer $20→折扣 2.5%）",
      breakeven: "Developer：-$20 credit 不打折，净收益 = 用量 × 2.5%；30 天用量 > $800 才跑赢零头——本质是充值送折扣窗口，小额直接 $3 起充即可",
      mechanism: "充值送折扣：额度 1:1 永不过期，折扣 30 天有效不叠加",
      fits: ["30 天内确定要花 $200+ 的重度用户（直接 Scale −10%）", "接受加密货币支付的用户"],
      notFits: ["小额/间歇用户", "需要发票或对公支付的场景", "在意权重未核验风险的场景"],
    });
  }
  {
    const bp = planById(data, "bailian-token-plan");
    const pro = bp.tiers.find((x) => x.id === "pro")!;
    cards.push({
      planId: bp.id, planName: `百炼 Token Plan Pro ¥${pro.monthlyFee}/月`,
      headline: `利用率 ≥ ${pro.breakevenUtil}%（约 ${Math.round((pro.creditsPerMonth as number) * ((pro.breakevenUtil as number) / 100)).toLocaleString()}cr/月面值用量）即回本`,
      breakeven: `每 credit 成本 ¥${pro.costPerCredit} vs 面值 ¥0.01（官方文档实锤）= ${pro.breakevenUtil}% 盈亏平衡利用率；夜间 22-08 五折进一步放大`,
      mechanism: "credits 月度清零；用尽即阻断不转按量；仅限编程/智能体交互使用",
      fits: ["Claude Code/Codex 等编程 agent 交互式消耗", "能利用 22-08 五折窗口的夜间任务", "人民币结算 + 国内合规"],
      notFits: ["自动化批量调用（违反条款）", "用量不稳定（清零制，用不完浪费）", "不接受数据用于训练的场景"],
      utilizationNote: "利用率是核心指标：低于平衡点的月份不如按量",
    });
  }
  {
    const og = planById(data, "opencode-go");
    const goT = og.tiers.find((x) => x.id === "go")!;
    cards.push({
      planId: og.id, planName: `OpenCode Go $${goT.monthlyFee}/月`,
      headline: "面额口径未确认——按目录价折算则月用量超 ~$100 目录面值即回本；按 6 折价折算则超 ~$100 现金成本才回本",
      breakeven: `与纯 PAYG（$0.12/$0.48）对比：若面额按目录价计（宽松），$10 月费在月用量 PAYG 现金成本 > $10 ÷ 0.4 = $25 时回本（目录面值 $100 = PAYG 现金 $40，反而费用上限锁死）；若按 6 折价计（保守），等同预存 $100 PAYG 额度打 1 折。⚠️ 官方未写明口径，本站点不选边——实际回本点在两者之间`,
      mechanism: "月面额池 + 5h/周/月三层滚动窗口；仅限 coding agent 流量（须 user-agent + session ID）；达顶可开 Extra Usage 按 PAYG 价继续",
      fits: ["Claude Code/Codex/Pi 等 coding agent 的日常交互消耗", "月内用量分布不均（池是月度自由分配，不像 Experiential 每日清零）", "想在促销期内用更低成本锁定用量上限的用户"],
      notFits: ["非 coding 场景（无 session ID 的客户端只能用 PAYG）", "集中爆发跑批（5h 滚动窗会卡住）", "需要确定成本上限前想先弄清面额口径的决策——先去官方确认"],
      utilizationNote: "面额口径待确认是核心不确定项：目录价口径 vs 6 折价口径相差 2.5×，决策前建议向 OpenCode 确认",
    });
  }
  return cards;
}
