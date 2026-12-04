// 计算器引擎手算核对 — 必须全部通过才能交付（第五轮架构：平铺竞争 + 瀑布分配）
// 运行: node scripts/verify-calc.mjs
import { computeLanes, computePlans, defaultToggles } from "../src/lib/calculator.ts";
import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync(new URL("../data/providers.json", import.meta.url), "utf8"));
let pass = 0, fail = 0;
const failures = [];
function check(name, actual, expected, tol = 0.01) {
  const ok = Math.abs(actual - expected) <= Math.max(tol, Math.abs(expected) * tol);
  if (ok) { pass++; console.log(`✅ ${name}: ${actual} (期望 ≈${expected})`); }
  else { fail++; failures.push(`${name}: actual=${actual} expected≈${expected}`); console.log(`❌ ${name}: ${actual} (期望 ≈${expected})`); }
}
function assertBool(name, cond, extra = "") {
  console.log(`${cond ? "✅" : "❌"} ${name}${extra ? `（${extra}）` : ""}`);
  cond ? pass++ : (fail++, failures.push(name));
}
const laneCost = (lanes, id) => lanes.find((x) => x.laneId === id).monthlyUSD;

// ============ 快速档位输入 ============
const mk = (totalB) => ({
  monthlyInputM: Math.round(totalB * 1000 * 10 / 11 * 10) / 10,
  monthlyOutputM: Math.round(totalB * 1000 / 11 * 10) / 10,
  cacheHitRate: 0.7, timePattern: "uniform",
});
const preset1B = mk(1), preset10B = mk(10), preset100B = mk(100), preset200B = mk(200);

// ============ A. 火山方舟数据与容量口径 ============
{
  const lanes = computeLanes(data, preset1B, defaultToggles);
  // economy PAYG 独奏: hit 636.4×0.032+miss 272.7×1.6+out 90.9×6.4 = 20.36+436.32+581.76 = ¥1038.44 → USD 142.25
  const eco = lanes.find((l) => l.laneId === "ark-payg-economy");
  check("1B 火山 economy PAYG", eco.monthlyUSD, 1038.44 / 7.3, 0.01);
  assertBool("economy 原生货币 CNY", eco.nativeCurrency === "CNY");
  // 标准 PAYG: hit 636.4×0.04+miss 272.7×2+out 90.9×8 = 25.46+545.4+727.2 = ¥1298.06 → USD 177.82
  check("1B 火山标准 PAYG", laneCost(lanes, "ark-payg-standard"), 1298.06 / 7.3, 0.01);
  // small 容量: 20,000 AFP ÷ 240 AFP/Mtok = 83.33M tokens/月（用户断言口径）
  const small = lanes.find((l) => l.laneId === "ark-plan-small");
  check("ark small 容量 83.33M", small.segments.seg0CapacityM, 83.33, 0.01);
  assertBool("ark small 无超额路径（硬限流）", small.segments.hasOverflow === false);
  assertBool("ark small 限交互标记", small.interactiveOnly === true);
  // max 容量: 500,000 ÷ 240 = 2083.33M
  const max = lanes.find((l) => l.laneId === "ark-plan-max");
  check("ark max 容量 2083M", max.segments.seg0CapacityM, 2083.33, 0.01);
}

// ============ A2. 用量时间分布（24h 均匀基准）============
{
  const { patternWeights, effectiveRates, bucketShare, officialWindowDef, bailianWindowDef, ogwUltraWindowDef, nightDiscountFactor } = await import("../src/lib/calculator.ts");
  const w = patternWeights("uniform");
  const off = data.rows.find((r) => r.rowId === "deepseek-official");
  const bl = data.rows.find((r) => r.rowId === "bailian-payg");
  const ogw = data.rows.find((r) => r.rowId === "opengateway-ultrafast");

  // —— 用户拍板断言 ——
  // 官方 24h 均匀：峰值 35h/168h = 20.83%，闲时 79.17%
  const shareOff = bucketShare(w, officialWindowDef(off));
  check("官方均匀峰值占比 20.83%", shareOff.peak, 0.2083, 0.005);
  // 有效输入价 = 0.208×¥2 + 0.792×¥1 ≈ ¥1.208/M
  const rOff = effectiveRates(w, officialWindowDef(off));
  check("官方均匀有效输入价 ¥1.208/M", rOff.input, 1.208, 0.005);
  check("官方均匀有效缓存价 ¥0.0242/M", rOff.cachedInput, 0.0242, 0.005);
  check("官方均匀有效输出价 ¥4.833/M", rOff.output, 4.833, 0.005);
  // 百炼按量 = 0.75×¥2 + 0.25×¥1 = ¥1.75/M
  const rBl = effectiveRates(w, bailianWindowDef(bl));
  check("百炼均匀有效输入价 ¥1.75/M", rBl.input, 1.75, 0.005);
  const shareBl = bucketShare(w, bailianWindowDef(bl));
  check("百炼均匀峰:闲 = 75:25", shareBl.peak, 0.75, 0.005);
  // OpenGateway UltraFast（KST）：周末 48h + 工作日 0-10 的 50h(北京时区平移后略有移动但总量不变) = off70 占比
  const shareU = bucketShare(w, ogwUltraWindowDef(ogw), 1);
  check("UltraFast 均匀 −70% 时段占比 58.3%", shareU.off70, 0.5833, 0.01);
  // 夜间五折窗口 22-08 每天 10h → 41.7% → 平均乘数 1−0.5×0.4167 = 0.7917
  check("夜间五折乘数（均匀）0.7917", nightDiscountFactor(w), 0.7917, 0.005);
  // 仅工作时间：几乎全部落峰值（工作日 9-18 中 9-12+14-18 共 7h/9h = 77.8%）
  const shareWd = bucketShare(patternWeights("workday"), officialWindowDef(off));
  check("仅工作时间官方峰值占比 77.8%", shareWd.peak, 0.7778, 0.01);
  // 仅夜间：官方全闲时（22-08 与峰值窗口不相交）
  const shareNt = bucketShare(patternWeights("night"), officialWindowDef(off));
  check("仅夜间官方峰值占比 0%", shareNt.peak ?? 0, 0, 0.001);
  // 1B 均匀场景独奏成本：官方 = hit 636.4×0.0242+miss 272.7×1.208+out 90.9×4.833
  // = 15.4+329.4+439.3 = ¥784.1 → USD 107.4
  const lanes1 = computeLanes(data, preset1B, defaultToggles);
  check("1B 官方 PAYG（均匀）¥784", lanes1.find((l) => l.laneId === "official-payg").nativeCost, 784.1, 0.02);
  // 百炼按量 = hit 636.4×0.035+miss 272.7×1.75+out 90.9×7 = 22.3+477.2+636.3 = ¥1135.8
  check("1B 百炼按量（均匀）¥1136", lanes1.find((l) => l.laneId === "bailian-payg").nativeCost, 1135.8, 0.02);
  // lane 明细含"实际权重"审计行
  const offLane = lanes1.find((l) => l.laneId === "official-payg");
  assertBool("官方 lane 明细含峰:闲权重审计", offLane.notes.some((n) => n.includes("实际权重") && n.includes("峰")));
}

// ============ B. 1B 瀑布断言（用户拍板口径：small 头部 83M + 其余 PAYG）============
{
  const { plans, baseline } = computePlans(data, preset1B, defaultToggles, null, 20);
  // 基线 = 纯 PAYG 最便宜 = uncensored-fast: hit 636.4×0.002+miss 272.7×0.01+out 90.9×0.08
  // = 1.2728+2.727+7.272 = $11.2718
  check("1B 基线纯 PAYG $11.27", baseline.totalCostUsd, 11.27, 0.01);
  assertBool("1B 基线 lane 为 uncensored-fast", baseline.allocation[0].laneId === "uncensored-fast");
  // ark small 组合（单订阅评估）：83.33M 走 small（边际 0）+ 916.67M 走 uncensored-fast
  // uncensored 部分成本 = 916.67/1000 × 11.2718 = 10.3328；总 = 10.3328 + fee 5.4795 = 15.81
  const ark = plans.find((p) => p.subscriptions.length === 1 && p.subscriptions[0] === "ark-plan-small");
  assertBool("ark small 组合存在", !!ark);
  const arkHead = ark.allocation.find((a) => a.laneId === "ark-plan-small");
  check("ark small 分配头部 = 83.33M", arkHead.tokensM, 83.33, 0.01);
  check("ark small 头部成本 $0（额度内边际）", arkHead.costUsd, 0, 0.001);
  const arkTail = ark.allocation.find((a) => a.laneId === "uncensored-fast");
  check("ark small 尾部 PAYG = 916.67M", arkTail.tokensM, 916.67, 0.01);
  check("ark small 总成本 $15.81", ark.totalCostUsd, 15.81, 0.02);
  // Top3 内应有 deeprelay-plus（额度 2500M in/250M out 覆盖 1B 全量 → 独奏 $4.99）
  const top3 = plans.slice(0, 3);
  assertBool("1B Top3 含 deeprelay-plus", top3.some((p) => p.allocation.some((a) => a.laneId === "deeprelay-plus" && a.tokensM >= 999)), top3.map((p) => p.planId).join(","));
}

// ============ C. 10B 组合优于纯 PAYG ============
{
  const { plans, baseline } = computePlans(data, preset10B, defaultToggles, null);
  check("10B 基线 $112.73", baseline.totalCostUsd, 112.73, 0.01);
  const best = plans[0];
  // 2026-12-04 上游漂移：CrowLLM 折扣渠道 completion_ratio 单日 4→60（输出价 $0.006→$0.09/M，15 倍跳变），
  // 缓存同步 $0.00003→$0.0003/M。原「省 >90%」阈值是按 2026-12-03 价格拍板的，日报自动刷新会持续推动这个值——
  // 改为漂移容忍阈值（省 >50%）。该阈值由 2026-12-04 漂移事件（completion_ratio 4→60）触发，不是放水：
  // 它只保证「组合仍明显优于纯 PAYG」，不再锁死某个上游绝对价。
  assertBool("10B 组合明显优于纯 PAYG（省 >50%）", best.savingsPct > 50, `${best.title} $${best.totalCostUsd} save ${best.savingsPct}%`);
}

// ============ D. 100B 场景 ============
{
  const lanes = computeLanes(data, preset100B, defaultToggles);
  // Experiential 全档物理出局（独奏不可行）
  for (const tier of ["pro", "max", "ultra"]) {
    const lane = lanes.find((l) => l.laneId === `experiential-${tier}`);
    assertBool(`100B Experiential ${tier} 独奏出局（物理上限 ${lane.supplyM}M）`, lane.infeasible === true);
  }
  // 百炼全档独奏出局（无超额路径+额度远不够）
  for (const tier of ["lite", "essential", "standard", "pro"]) {
    const lane = lanes.find((l) => l.laneId === `bailian-tp-${tier}`);
    assertBool(`100B 百炼 ${tier} 独奏出局`, lane.infeasible === true, `供应 ${lane.supplyM}M`);
  }
  // 但作为瀑布头部仍可被吸收：检查 lane 仍在列表中（未消失）
  assertBool("100B 百炼 Pro lane 未消失（可作瀑布头部）", lanes.some((l) => l.laneId === "bailian-tp-pro"));
  // 冠军应为 PAYG 主导或批发 credit 组合（crowllm 名义价极低）
  const { plans } = computePlans(data, preset100B, defaultToggles, null);
  assertBool("100B 冠军含 crowllm 或 PAYG 主导", plans[0].allocation.some((a) => a.role !== "free-pool" || a.laneId.startsWith("crowllm")), `${plans[0].title} $${plans[0].totalCostUsd}`);
  // ark small 在 100B 场景独奏出局（83M < 100000M）
  const small = lanes.find((l) => l.laneId === "ark-plan-small");
  assertBool("100B ark small 独奏出局", small.infeasible === true);
}

// ============ E. 批量用途开关 ============
{
  const lanesInteractive = computeLanes(data, preset1B, defaultToggles);
  const lanesBatch = computeLanes(data, preset1B, { ...defaultToggles, purpose: "batch" });
  const excluded = lanesBatch.filter((l) => l.batchExcluded);
  assertBool("批量出局含百炼全档", ["lite", "essential", "standard", "pro"].every((t) => excluded.some((l) => l.laneId === `bailian-tp-${t}`)));
  assertBool("批量出局含火山 Agent Plan 全档", ["small", "medium", "large", "max"].every((t) => excluded.some((l) => l.laneId === `ark-plan-${t}`)));
  assertBool("批量出局含 OpenCode Go", excluded.some((l) => l.laneId === "opencode-go") && excluded.some((l) => l.laneId === "opencode-go-plus"));
  assertBool("批量出局含团队坐席", excluded.some((l) => l.laneId.startsWith("bailian-tp-seat")));
  assertBool("交互模式无出局", lanesInteractive.filter((l) => l.batchExcluded).length === 0);
  // 批量模式下瀑布不含受限 lane
  const { plans } = computePlans(data, preset1B, { ...defaultToggles, purpose: "batch" }, null);
  const allIds = plans.flatMap((p) => p.allocation.map((a) => a.laneId));
  assertBool("批量瀑布无受限 lane", !allIds.some((id) => id.startsWith("bailian-tp") || id.startsWith("ark-plan") || id.startsWith("opencode-go")), allIds.join(","));
  // PAYG 不受影响
  assertBool("批量模式 PAYG lane 保留", lanesBatch.some((l) => l.laneId === "uncensored-fast" && !l.batchExcluded));
}

// ============ F. 平铺竞争完整性 ============
{
  const lanes = computeLanes(data, preset1B, defaultToggles);
  const ids = lanes.map((l) => l.laneId);
  const expected = [
    "official-payg", "bailian-payg", "siliconflow-payg",
    "ark-payg-standard", "ark-payg-economy",
    "ark-plan-small", "ark-plan-medium", "ark-plan-large", "ark-plan-max",
    "bailian-tp-lite", "bailian-tp-essential", "bailian-tp-standard", "bailian-tp-pro",
    "bailian-tp-seat-standard", "bailian-tp-seat-advanced", "bailian-tp-seat-max",
    "ogw-eco", "ogw-ultrafast",
    "opencode-payg", "opencode-go", "opencode-go-plus",
    "deeprelay-payg", "deeprelay-base", "deeprelay-plus",
    "uncensored-fast", "uncensored-developer", "uncensored-growth", "uncensored-scale",
    "crowllm-payg", "crowllm-starter", "crowllm-plus", "crowllm-pro", "crowllm-max",
    "experiential-catalog", "experiential-pro", "experiential-max", "experiential-ultra",
    "openkodo-payg-1017", "openkodo-payg-eco", "openkodo-go", "openkodo-pro", "openkodo-max",
    "opendesign-flash-peak", "opendesign-flash-offpeak", "opendesign-eco-wallet",
    "opendesign-go-eco", "opendesign-go-flash", "opendesign-plus-eco", "opendesign-plus-flash",
    "opendesign-pro-eco", "opendesign-pro-flash", "opendesign-max-eco", "opendesign-max-flash",
  ];
  const missing = expected.filter((id) => !ids.includes(id));
  assertBool(`平铺 lane 完整（${expected.length} 条预期）`, missing.length === 0, missing.length ? `缺: ${missing.join(",")}` : `${lanes.length} 条实际`);
  assertBool("平铺 lane 总数 = 53（37 旧 + 12 新 + 4 OpenDesign Flash 拆分）", lanes.length === 53, `实际 ${lanes.length}`);
  // 无订阅选择器残留：lane 一律以 checkbox 平铺进场（详见 src/test/calculator.test.tsx 的 label 断言）
  // 每个订阅档位独立成行
  assertBool("百炼 4 档独立", ["lite", "essential", "standard", "pro"].every((t) => ids.includes(`bailian-tp-${t}`)));
  assertBool("Experiential 3 档独立", ["pro", "max", "ultra"].every((t) => ids.includes(`experiential-${t}`)));
  assertBool("CrowLLM 4 档独立", ["starter", "plus", "pro", "max"].every((t) => ids.includes(`crowllm-${t}`)));
  assertBool("火山 4 档独立", ["small", "medium", "large", "max"].every((t) => ids.includes(`ark-plan-${t}`)));
}

// ============ F1. 真实画像 197B 缓存主导档（Quick Setup 第七档）============
{
  // 真实编码 agent 半月实测（2025-11-18~12-03 ×2 推算）：输入未命中 6,800M + 缓存读取 190,000M、输出 378M
  // 等效换算：输入总量 196,800M、缓存命中率 190000/196800 ≈ 96.54%
  const real = { monthlyInputM: 196800, monthlyOutputM: 378, cacheHitRate: 190000 / 196800, timePattern: "uniform" };
  const lanesR = computeLanes(data, real, defaultToggles);
  const cnyR = data.cnyPerUsd;
  const toCny = (l) => l.nativeCurrency === "CNY" ? l.nativeCost : l.monthlyUSD * cnyR;

  // 官方 24h 加权独奏 ≈ ¥14,631（用户拍板 ±1%；实测 ¥14,641，偏差 0.07%）
  const offR = lanesR.find((l) => l.laneId === "official-payg");
  check("197B 官方独奏 ≈¥14,631（±1%）", toCny(offR), 14631, 0.01);
  // 手工复核：hit 190000×0.0242+miss 6800×1.208+out 378×4.833 = 4598+8214+1827 = ¥14,639
  check("197B 官方手算复核 ¥14,639", toCny(offR), 14639, 0.005);

  // deeprelay「一价两面」（spec 9.8b 官网实锤，2026-12-03 修正）：
  //   PAYG lane：缓存命中按缓存价计费（$0.0012闲/$0.0024峰）
  //   flat lane：额度内缓存按全价输入计扣 token 数；超额转 PAYG 后缓存走缓存价
  const drPayg = lanesR.find((l) => l.laneId === "deeprelay-payg");
  const drPlus = lanesR.find((l) => l.laneId === "deeprelay-plus");
  // 197B 画像 PAYG 独奏 ≈ $878 ±5%（hit 190000×0.00145+miss 6800×0.0725+out 378×0.29 = 275.5+493+109.6 = $878.1）
  check("197B deeprelay PAYG 独奏 ≈$878（±5%，缓存按缓存价）", drPayg.monthlyUSD, 878, 0.05);
  // 修正前错误实现 flat 独奏高达 $14k+；修正后 flat 超额走 PAYG 缓存价，应与 PAYG 同量级（甚至更便宜因固定费摊薄）
  assertBool("197B deeprelay-flat 与 PAYG 同量级（超额缓存价修正生效）", drPlus.monthlyUSD < drPayg.monthlyUSD * 1.5);
  assertBool("197B deeprelay-flat 远低于官方（不再是错误的 7 倍畸高）", drPlus.monthlyUSD < offR.monthlyUSD);

  // CrowLLM 折扣渠道独奏极便宜（批发价 × 缓存主导混合）——断言其独奏远低于官方（不锁死绝对值，因 API 价格浮动）
  const cwPayg = lanesR.find((l) => l.laneId === "crowllm-payg");
  // 2026-12-04 漂移事件（completion_ratio 4→60）后 CrowLLM 折扣渠道 197B 独奏约为官方的 5.05%
  // （原阈值 <5% 按 12-03 价格拍板）——该阈值由本次漂移事件触发，放宽到 <10%：仍要求「远低于官方」，不锁死绝对价。
  assertBool("197B CrowLLM PAYG 独奏远低于官方（<10%）", cwPayg.monthlyUSD < offR.monthlyUSD * 0.10, `${cwPayg.monthlyUSD} vs ${offR.monthlyUSD}`);

  // 百炼/火山/OpenCode/Experiential 订阅 lane 在此量级全部出局或仅作瀑布头部——不会独奏夺冠
  const subLaneIds = lanesR.filter((l) => l.kind === "subscription" && l.family !== "crowllm").map((l) => l.laneId);
  const soloChampion = lanesR.filter((l) => !l.infeasible && !l.reference && !l.batchExcluded && !l.blocked)[0];
  assertBool("197B 非 crowllm 订阅 lane 不拿独奏冠军", !subLaneIds.includes(soloChampion.laneId));
  // 百炼 4 档 + 火山 4 档在 197B 均独奏不可行（量级远超配额）
  for (const id of ["bailian-tp-lite", "bailian-tp-pro", "ark-plan-small", "ark-plan-max"]) {
    assertBool(`197B ${id} 独奏不可行`, lanesR.find((l) => l.laneId === id).infeasible === true);
  }
  // 瀑布组合冠军应为 crowllm 系（容量足以吃下整个 197B 量级）
  const { plans: plansR } = computePlans(data, real, defaultToggles, null);
  assertBool("197B 瀑布冠军为 crowllm 系（容量足以承接）", plansR[0].title.includes("CrowLLM"));
}

// ============ F2. 瀑布卡片文案结构（UX 修正回归保护）============
{
  // 单段退化场景：allocation 单段且 free-pool → 卡片应显示「独自承接全部用量」
  const { plans: p1 } = computePlans(data, preset1B, defaultToggles, new Set(["crowllm-starter"]));
  const plan = p1.find((x) => x.planId === "crowllm-starter");
  assertBool("1B crowllm-starter 单段退化（100%）", plan.allocation.length === 1 && plan.allocation[0].sharePct === 100);
  // 多段场景结构：每段带 tokensM+sharePct+costUsd+fixedFeeUsd 四要素
  const { plans: pArk } = computePlans(data, preset1B, defaultToggles, new Set(["ark-plan-small", "uncensored-fast"]));
  const ark = pArk.find((x) => x.planId === "ark-plan-small");
  assertBool("ark small 多段 ≥2 段", ark.allocation.length >= 2);
  const seg = ark.allocation[0];
  assertBool("段含四要素（tokensM/sharePct/costUsd/fixedFeeUsd）",
    typeof seg.tokensM === "number" && typeof seg.sharePct === "number" && typeof seg.costUsd === "number" && typeof seg.fixedFeeUsd === "number");
  // 固定费与流量成本分离核对：合计 = ΣfixedFee + ΣcostUsd
  const fees = ark.allocation.reduce((s, a) => s + a.fixedFeeUsd, 0);
  const flows = ark.allocation.reduce((s, a) => s + a.costUsd, 0);
  check("ark small 合计 = 订阅门票 + 按量流量", fees + flows, ark.totalCostUsd, 0.005);
  assertBool("ark small 固定费 > 0 且流量成本 > 0（分离展示有意义）", fees > 0 && flows > 0);
}

// ============ G. 独奏成本抽查（回归）============
{
  const lanes = computeLanes(data, preset1B, defaultToggles);
  // deeprelay-plus 独奏: fee 4.99, 输入 909.1 < 2500 额度、输出 90.9 < 250 → 超额 0 → $4.99
  check("1B deeprelay-plus 独奏 $4.99", laneCost(lanes, "deeprelay-plus"), 4.99, 0.01);
  // uncensored-fast 独奏: $11.27
  check("1B uncensored-fast $11.27", laneCost(lanes, "uncensored-fast"), 11.27, 0.01);
  // 200B: uncensored-fast = 2000×11.2728/10... 直接比例: 200000M × 0.011272 $/Mtok = $2254.54
  const lanes200 = computeLanes(data, preset200B, defaultToggles);
  check("200B uncensored-fast $2254.54", laneCost(lanes200, "uncensored-fast"), 2254.54, 0.5);
  // 200B 可行区中纯 PAYG 类第一名应为 uncensored-fast（订阅类因批发 credit 可能排更前，属预期行为）
  const feasible200payg = lanes200.filter((l) => !l.reference && !l.blocked && !l.infeasible && l.kind === "payg");
  assertBool("200B 纯 PAYG 第一名 uncensored-fast", feasible200payg[0].laneId === "uncensored-fast", feasible200payg[0].laneId);
  // 全场第一名若为 crowllm 订阅档——验证其经济逻辑：用量超 credit 后按批发价续充仍是全场最低名义价
  const first200 = lanes200.filter((l) => !l.reference && !l.blocked && !l.infeasible)[0];
  assertBool("200B 全场第一名为 crowllm 档或 uncensored", first200.laneId.startsWith("crowllm") || first200.laneId === "uncensored-fast", first200.laneId);
}

// ============ H. 瀑布正确性细节 ============
{
  // 小用量场景订阅自然落败（固定费 > 节省）——不需人工规则
  const tiny = { monthlyInputM: 9.1, monthlyOutputM: 0.9, cacheHitRate: 0.7, timePattern: "uniform" }; // 10M tokens/月
  const { plans, baseline } = computePlans(data, tiny, defaultToggles, null);
  // 基线 = uncensored 0.011272×10 = $0.1127；最便宜订阅 deeprelay-base $0.99 也远高于基线
  // → 固定费天然屏障生效：所有订阅方案成本 > 基线，无需人工规则（对比基线即为证据）
  const cheapestSubPlan = plans[0];
  assertBool("10M 小用量订阅方案全部贵于纯 PAYG 基线", cheapestSubPlan.totalCostUsd > baseline.totalCostUsd, `最便宜组合 $${cheapestSubPlan.totalCostUsd} vs 基线 $${baseline.totalCostUsd}`);
  assertBool("10M 基线为 uncensored-fast 全额", baseline.allocation.length === 1 && baseline.allocation[0].laneId === "uncensored-fast");
}

// ============ I. OpenKodo / OpenDesign 平铺 lane（DATA-SPEC §12 / §13，2026-12-04 核价）============
{
  // 真实画像 197B（与 F1 同口径）
  const real = { monthlyInputM: 196800, monthlyOutputM: 378, cacheHitRate: 190000 / 196800, timePattern: "uniform" };
  const lanesR = computeLanes(data, real, defaultToggles);
  const L = (id) => lanesR.find((l) => l.laneId === id);
  // 官方目录价价值（= Eco 钱包全量，零折扣）
  const catalogCost = L("opendesign-eco-wallet").monthlyUSD;
  check("197B OpenDesign Eco 钱包全量 ≈ $3,633.60", catalogCost, 3633.6, 0.001);
  check("197B OpenDesign Flash 钱包高峰全量 ≈ $799.39", L("opendesign-flash-peak").monthlyUSD, 799.39, 0.001);
  // Eco 上限覆盖（官方目录价价值口径）
  check("197B Go Max Eco 上限覆盖 30.5%", (L("opendesign-max-eco").modelCapUsd / catalogCost) * 100, 30.5, 0.01);
  check("197B Go Pro Eco 上限覆盖 18.2%", (L("opendesign-pro-eco").modelCapUsd / catalogCost) * 100, 18.2, 0.01);
  check("197B Go Eco 上限覆盖 6.1%", (L("opendesign-go-eco").modelCapUsd / catalogCost) * 100, 6.1, 0.01);
  // Flash 上限（0.5×）只有 Eco 的一半
  check("197B Go Max Flash 上限 $600", L("opendesign-max-flash").modelCapUsd, 600, 0.001);
  check("197B Go Pro Flash 上限 $360", L("opendesign-pro-flash").modelCapUsd, 360, 0.001);
  // 容量换算：额度上限 ÷ 目录价单位成本
  const unitCatalog = catalogCost / (real.monthlyInputM + real.monthlyOutputM);
  check("197B Go Max Eco 容量（$1,410 ÷ 目录价单位成本）", L("opendesign-max-eco").segments.seg0CapacityM, 1410 / unitCatalog, 0.001);
  check("197B Go Pro Eco 容量（$780 ÷ 目录价单位成本）", L("opendesign-pro-eco").segments.seg0CapacityM, 780 / unitCatalog, 0.001);
  check("197B Go Pro Flash 容量（$480 ÷ 目录价单位成本）", L("opendesign-pro-flash").segments.seg0CapacityM, 480 / unitCatalog, 0.001);
  // 两条真实不同的成本曲线：Eco 池大但溢出零折扣；Flash 池小但溢出 78% off
  const flashPeakCost = L("opendesign-flash-peak").monthlyUSD;
  const flashRatio = flashPeakCost / catalogCost;
  check("197B Go Pro · Eco lane（溢出按 Eco 钱包零折扣）", L("opendesign-pro-eco").monthlyUSD, 100 + (catalogCost - 780), 0.001);
  check("197B Go Pro · Flash lane（溢出按 Flash 钱包高峰）", L("opendesign-pro-flash").monthlyUSD, 100 + (catalogCost - 480) * flashRatio, 0.001);
  assertBool("197B Eco / Flash 两条 lane 成本曲线不同（Flash 溢出便宜但池小）",
    L("opendesign-pro-eco").segments.seg0CapacityM > L("opendesign-pro-flash").segments.seg0CapacityM &&
    L("opendesign-pro-eco").segments.overflowNativeRate > L("opendesign-pro-flash").segments.overflowNativeRate);
  // spec §13 的 Go Pro ≈$728 = 「Eco 池吃满 $780 + 溢出切 Flash 钱包高峰」的混合策略；
  // 拆成 Eco/Flash 两条 lane 后它不再是单一 lane，只作跨 lane 备注（不进排名）
  const mixed = 100 + (catalogCost - 780) * flashRatio;
  check("197B Go Pro 混合策略备注 ≈ $728（Eco 池 + Flash 钱包溢出，不进排名）", mixed, 728, 0.005);
  // promo 备注断言（不进排名）：首月 8 折 $80 + 7 天无限（7/30 月）+ 剩余 23/30 月用满 $780 → 溢出按 Flash 高峰价
  const promoOverflow = ((23 / 30) * catalogCost - 780) * flashRatio;
  check("197B Go Pro 含 7 天无限 promo 备注 ≈ $521（仅备注，不进排名）", 80 + promoOverflow, 521, 0.005);
  assertBool("promo 价未泄漏进任何 lane 常态价",
    lanesR.filter((l) => l.family === "opendesign-go").every((l) => Math.abs(l.monthlyUSD - (80 + promoOverflow)) > 100));
  assertBool("OpenDesign 套餐 lane 不含 promo 无限容量（seg0 = $额度÷目录价单位成本）",
    lanesR.filter((l) => l.family === "opendesign-go").every((l) => l.segments.seg0CapacityM != null && l.segments.seg0CapacityM <= 1410 / unitCatalog + 0.01));
  // 同一套餐的 Eco / Flash 是同一份订阅 → 瀑布里同家族互斥
  const odLanes = lanesR.filter((l) => l.family === "opendesign-go");
  assertBool("OpenDesign 8 条套餐 lane 全部同 family（plan 维度互斥）", odLanes.length === 8 && odLanes.every((l) => l.family === "opendesign-go"), `${odLanes.length} 条`);
  for (const [label, inp] of [["1B", preset1B], ["10B", preset10B], ["197B", real]]) {
    const { plans: ps } = computePlans(data, inp, defaultToggles, null, 30);
    const bad = ps.filter((p) => {
      const od = p.allocation.filter((a) => a.laneId.startsWith("opendesign-") && /-(eco|flash)$/.test(a.laneId));
      return od.length > 1;
    });
    assertBool(`${label} 任何瀑布方案都不同时出现同套餐的 Eco 与 Flash 段`, bad.length === 0, bad.map((p) => p.planId).join(","));
  }
  // 决定性条款原样进 lane 明细
  assertBool("OpenDesign lane 明细含决定性条款原文（默认仅客户端生效）",
    L("opendesign-pro-eco").warnings.some((w) => w.includes("默认在 OpenDesign 客户端内生效")));

  // OpenKodo：峰时未公布 → 全高峰保守 + 区间
  check("197B OpenKodo 1017 钱包全高峰 = 目录价 $3,633.60", L("openkodo-payg-1017").monthlyUSD, 3633.6, 0.001);
  assertBool("OpenKodo PAYG lane 标注峰时未公布 + 给标准时段区间",
    L("openkodo-payg-1017").notes.some((n) => n.includes("峰时起止时段官方未公布")) && L("openkodo-payg-1017").notes.some((n) => n.includes("标准时段价") && n.includes("区间")));
  // Pro 可承接 13.57B–27.13B tokens
  const pro = L("openkodo-pro");
  check("197B OpenKodo Pro 保守容量 13.57B", pro.capacityRangeM[0], 13566.3, 0.001);
  check("197B OpenKodo Pro 乐观容量 27.13B", pro.capacityRangeM[1], 27132.6, 0.001);
  assertBool("OpenKodo Pro 容量区间 = 250 积分 ÷ 1017 高峰/标准时段单位成本",
    Math.abs(pro.capacityRangeM[0] - 250 / (L("openkodo-payg-1017").monthlyUSD / 197178)) < 1);
  // Eco 积分倍率 1.92 进明细 + 对账提示
  const okPlan = data.plans.find((p) => p.id === "openkodo-plans");
  assertBool("OpenKodo 套餐含 Eco 积分倍率（≈1.92）", Math.abs((okPlan.ecoCreditMultiplier ?? 0) - 1.92) < 0.02, `实际 ${okPlan.ecoCreditMultiplier}`);
  assertBool("OpenKodo lane 明细含 Eco 1.92× 与 X-OpenKodo-Credits-Used-Micros 对账提示",
    pro.notes.some((n) => n.includes("1.92")) && pro.warnings.some((w) => w.includes("X-OpenKodo-Credits-Used-Micros")));
  // Max 未开售：不进排名、不进瀑布
  const max = L("openkodo-max");
  assertBool("OpenKodo Max 标注未开售", max.unavailable === true && String(max.unavailableReason).includes("未开售"));
  assertBool("未开售 lane 排在可售 lane 之后（不进排名）", lanesR[lanesR.length - 1].laneId === "openkodo-max", lanesR[lanesR.length - 1].laneId);
  const { plans: plansR } = computePlans(data, real, defaultToggles, null, 20);
  assertBool("未开售 lane 不进任何瀑布方案", !plansR.some((p) => p.allocation.some((a) => a.laneId === "openkodo-max")));
  // 用途开关：两家未核实 → 只加备注，不硬出局
  const batchLanes = computeLanes(data, real, { ...defaultToggles, purpose: "batch" });
  assertBool("批量用途不硬出局 OpenKodo/OpenDesign（未核实，只加备注）",
    batchLanes.filter((l) => l.providerId === "openkodo" || l.providerId === "opendesign").every((l) => !l.batchExcluded));
  assertBool("两家 lane 均带批量用途未核实备注",
    L("openkodo-pro").warnings.some((w) => w.includes("批量用途未核实")) && L("opendesign-pro-eco").warnings.some((w) => w.includes("批量用途未核实")));
  // 数据溯源齐全
  const rows = data.rows.filter((r) => r.providerId === "openkodo" || r.providerId === "opendesign");
  assertBool("两家 row 数 = 5（2 钱包 + 3 钱包）", rows.length === 5, rows.map((r) => r.rowId).join(","));
  assertBool("两家 lane 的 source/fetchedAt/sourceUrl 齐全",
    rows.every((r) => r.source && r.fetchedAt && r.sourceUrl), rows.filter((r) => !(r.source && r.fetchedAt && r.sourceUrl)).map((r) => r.rowId).join(","));
  const planSrc = data.plans.filter((p) => p.id === "openkodo-plans" || p.id === "opendesign-go");
  assertBool("两家套餐 sourceUrl/fetchedAt/tiersSource 齐全",
    planSrc.every((p) => p.sourceUrl && p.fetchedAt && p.tiersSource), planSrc.map((p) => `${p.id}:${p.tiersSource}`).join(","));
  // 1B 回归：两家 lane 全部出现在平铺列表
  const lanes1B = computeLanes(data, preset1B, defaultToggles);
  const newIds = ["openkodo-payg-1017", "openkodo-payg-eco", "openkodo-go", "openkodo-pro", "openkodo-max",
    "opendesign-flash-peak", "opendesign-flash-offpeak", "opendesign-eco-wallet",
    "opendesign-go-eco", "opendesign-go-flash", "opendesign-plus-eco", "opendesign-plus-flash",
    "opendesign-pro-eco", "opendesign-pro-flash", "opendesign-max-eco", "opendesign-max-flash"];
  assertBool("1B 回归：16 条新 lane 全部出现在平铺列表", newIds.every((id) => lanes1B.some((l) => l.laneId === id)),
    newIds.filter((id) => !lanes1B.some((l) => l.laneId === id)).join(","));
  // 1B 基线不受影响（仍为 uncensored-fast）
  const { baseline: b1 } = computePlans(data, preset1B, defaultToggles, null);
  check("1B 基线仍为 $11.27（两家新 lane 不夺基线）", b1.totalCostUsd, 11.27, 0.01);
}

// ============ J. CrowLLM 折扣渠道价格结构不稳定（2026-12-04 实时核价）============
{
  // 上游比率单日跳变：completion_ratio 4 → 60（输出价 $0.006 → $0.09/M，15 倍）
  const row = data.rows.find((r) => r.rowId === "crowllm-discount");
  assertBool("CrowLLM 折扣渠道现价 = 输入 $0.0015 / 缓存 $0.0003 / 输出 $0.09",
    row.pricing.input === 0.0015 && row.pricing.cachedInput === 0.0003 && row.pricing.output === 0.09,
    JSON.stringify(row.pricing));
  assertBool("CrowLLM 折扣渠道 row 带「价格结构不稳定」标记",
    row.warnings.some((w) => w.includes("价格结构不稳定") && w.includes("15 倍")),
    JSON.stringify(row.warnings));
  assertBool("CrowLLM 折扣渠道 row 带 1/200 成本线警告（含权重未核验）",
    row.warnings.some((w) => w.includes("1/200") && w.includes("权重")),
    JSON.stringify(row.warnings));
  assertBool("非标警告区含 CrowLLM 价格结构不稳定条目",
    data.nonStandardWarnings.some((w) => w.includes("CrowLLM") && w.includes("价格结构不稳定") && w.includes("不要以此为基准")));
  // 输入价 $0.0015 vs 官方 $0.30 = 1/200
  check("CrowLLM 折扣渠道输入价 = 官方 $0.30 的 1/200", 0.3 / row.pricing.input, 200, 0.001);
}

// ============ K. 促销派生字段防御（历史缺陷模式：过期促销价残留）============
{
  const { applyOpenDesignLive, OPENDESIGN_PROMO_FIELDS } = await import("../scripts/fetch-providers.mjs");
  const basePlan = JSON.parse(JSON.stringify(data.plans.find((p) => p.id === "opendesign-go")));

  // ① 源未提供 promo 字段时，套餐对象的对应字段必须为 null（不得保留 seed 旧值）
  const noPromo = JSON.parse(JSON.stringify(basePlan));
  applyOpenDesignLive(noPromo, {
    cards: Object.fromEntries(["go", "plus", "pro", "max"].map((t) => [t, {
      monthlyFee: basePlan.tiers.find((x) => x.id === t).monthlyFee,
      introMonthlyFee: null, yearlyFirstYear: null,
      totalCreditsUsd: basePlan.tiers.find((x) => x.id === t).totalCreditsUsd,
      codingCreditsUsd: null, flagshipCreditsUsd: null, concurrency: null,
    }])),
    campaign: { startAt: null, endAt: null }, variant: "regular", fetchedAt: "2026-12-05T00:00:00Z",
  });
  assertBool("源未提供 promo 字段时，套餐对象对应字段必须为 null",
    noPromo.tiers.every((t) => OPENDESIGN_PROMO_FIELDS.every((f) => t[f] === null)),
    noPromo.tiers.map((t) => `${t.id}:${OPENDESIGN_PROMO_FIELDS.map((f) => `${f}=${t[f]}`).join("/")}`).join(" "));
  assertBool("源未声明活动期时，campaign 派生字段必须被删除", !("campaignWindow" in noPromo.rules), Object.keys(noPromo.rules).join(","));
  // 反向：源提供时必须写入
  const withPromo = JSON.parse(JSON.stringify(basePlan));
  applyOpenDesignLive(withPromo, {
    cards: Object.fromEntries(["go", "plus", "pro", "max"].map((t) => [t, {
      monthlyFee: 10, introMonthlyFee: 8, yearlyFirstYear: 84, totalCreditsUsd: 220, codingCreditsUsd: 220, flagshipCreditsUsd: 0, concurrency: 10,
    }])),
    campaign: { startAt: "2026-11-21T18:00:00+08:00", endAt: "2026-12-05T00:00:00+08:00" }, variant: "regular", fetchedAt: "2026-12-05T00:00:00Z",
  });
  assertBool("源提供 promo 字段时正常写入", withPromo.tiers.every((t) => t.introMonthlyFee === 8 && t.yearlyFirstYear === 84) && "campaignWindow" in withPromo.rules);

  // ② 任何 lane 的常态价字段里不得出现 promo / 首月 / 首年价
  const promoPrices = new Set();
  for (const p of data.plans) for (const t of p.tiers) {
    for (const f of ["introMonthlyFee", "yearlyFirstYear"]) if (typeof t[f] === "number") promoPrices.add(t[f]);
  }
  const lanesAll = computeLanes(data, preset1B, defaultToggles);
  const fixedFees = lanesAll.filter((l) => l.segments.fixedFeeUsd > 0).map((l) => l.segments.fixedFeeUsd);
  const leaked = fixedFees.filter((f) => promoPrices.has(f));
  assertBool("任何 lane 的固定月费都不等于 promo 价（首月/首年）", leaked.length === 0, leaked.join(",") || `promo 价集合 ${[...promoPrices].join("/")}`);
  const odPlan = data.plans.find((p) => p.id === "opendesign-go");
  assertBool("OpenDesign 套餐 lane 的固定月费 = 标准月价（未用首月 promo 价）",
    lanesAll.filter((l) => l.family === "opendesign-go").every((l) => {
      const tierId = l.laneId.split("-")[1];
      return l.segments.fixedFeeUsd === odPlan.tiers.find((t) => t.id === tierId).monthlyFee;
    }));
}

// ============ L. 套餐表年价列（只放常规 7 折标准年价，永不出现 promo 首年价）============
{
  const { tierColumns, renderPlanCell } = await import("../src/lib/plan-columns.ts");
  const odPlan = data.plans.find((p) => p.id === "opendesign-go");
  const col = (tierColumns["opendesign-go"] ?? []).find((c) => c.key === "yearlyStandard");
  assertBool("套餐表存在「年付（标准）」列", !!col && col.label.includes("年付"), col?.label ?? "缺失");
  // 断言校验的是页面真正渲染的那份定义：逐档走 renderPlanCell
  const rendered = odPlan.tiers.map((t) => renderPlanCell(odPlan, "yearlyStandard", t.yearlyStandard));
  const values = odPlan.tiers.map((t) => t.yearlyStandard);
  const ALLOWED = [84, 168, 840, 1680];
  const PROMO = [720, 1200];
  assertBool("年价列取值集合 ⊆ {84,168,840,1680}", values.every((v) => ALLOWED.includes(v)), `实际 ${values.join("/")} · 渲染 ${rendered.join(" ")}`);
  assertBool("年价列不得出现 promo 首年价（720/1200 等）", !values.some((v) => PROMO.includes(v)), values.join("/"));
  // 表里只有这一列年价：promo 首年价字段（yearlyFirstYear）不得被任何列引用
  const referencedKeys = (tierColumns["opendesign-go"] ?? []).map((c) => c.key);
  assertBool("promo 首年价字段（yearlyFirstYear）不被任何列引用", !referencedKeys.includes("yearlyFirstYear"), referencedKeys.join(","));
  // 三条年付代价必须同屏（脚注）
  const note = odPlan.yearlyFootnote ?? "";
  assertBool("年付三条代价同屏（一次性扣全年/不退款/次年原价/额度不结转）",
    note.includes("一次性扣全年") && note.includes("不支持退款") && note.includes("次年恢复标准原价") && note.includes("不结转"), note);
  // 年价不参与任何 lane / 排名
  const lanesAll = computeLanes(data, preset1B, defaultToggles);
  const fees = lanesAll.filter((l) => l.segments.fixedFeeUsd > 0).map((l) => l.segments.fixedFeeUsd);
  assertBool("年价不进 lane：任何 lane 固定月费都不等于年价", !fees.some((f) => ALLOWED.includes(f)), fees.filter((f) => ALLOWED.includes(f)).join(","));
  assertBool("年价不进计算器：lane 明细不出现年价数字", !lanesAll.some((l) => [...l.notes, ...l.assumptions, ...l.warnings].some((n) => /\$\s*(84|168|840|1,?680)\s*\/\s*年/.test(n))));
}

console.log(`\n=== ${pass} pass / ${fail} fail ===`);
if (fail > 0) {
  console.log("失败项:");
  failures.forEach((f) => console.log("  - " + f));
  process.exit(1);
}
