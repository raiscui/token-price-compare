#!/usr/bin/env node
// verify-calc.mjs — 计算器手算核对。两个场景全部手工推导期望值，逐项比对。
// 手算过程写在注释里，报告引用场景 A/B。

import { computeLanes, defaultToggles } from "../src/lib/calculator.ts";
import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync(new URL("../data/providers.json", import.meta.url), "utf8"));

let pass = 0, fail = 0;
const failures = [];

function check(label, actual, expected, tol = 0.51) {
  const ok = Math.abs(actual - expected) <= tol;
  if (ok) pass++;
  else { fail++; failures.push(`${label}: actual=${actual} expected≈${expected}`); }
  console.log(`${ok ? "✅" : "❌"} ${label}: ${actual} (期望 ≈${expected})`);
}

function laneCost(lanes, id) {
  const l = lanes.find((x) => x.laneId === id);
  if (!l) throw new Error(`lane ${id} missing`);
  return l.monthlyUSD;
}

// ============ 场景 A ============
// 输入 100M / 输出 20M / 缓存命中 50% / 峰值占比 60% / 夜间 20%（周末 20%）
// 桶拆分：day: in 60 out 12 (hit 30 miss 30); night: in 20 out 4 (hit 10 miss 10); weekend: in 20 out 4 (hit 10 miss 10)
const inputA = { monthlyInputM: 100, monthlyOutputM: 20, cacheHitRate: 0.5, peakShare: 0.6, nightShare: 0.2 };
const togglesA = { ...defaultToggles, deeprelayPlan: "hybrid", crowllmPlan: "pro", crowllmBonus: true, experientialPro: true, uncensoredPkg: "developer", bailianTokenPlan: "pro", ogwEcoDoubled: false };
const lanesA = computeLanes(data, inputA, togglesA);

// --- 手算（OpenGateway Eco）---
// hit 50×0.0006 + miss 50×0.03 + out 20×0.12 = 0.03+1.5+2.4 = 3.93
check("A OpenGateway Eco", laneCost(lanesA, "ogw-eco"), 3.93);

// --- 手算（deeprelay hybrid = Base $0.99 + 超量 PAYG）---
// 输入 100M ≤ 500M 额度 → 输入超量 0；输出 20M ≤ 50M → 输出超量 0
// 总成本 = $0.99
check("A deeprelay hybrid", laneCost(lanesA, "deeprelay-hybrid"), 0.99, 0.01);

// --- 手算（deeprelay PAYG）---
// day: hit 30×0.0024 + miss 30×0.12 + out 12×0.48 = 0.072+3.6+5.76 = 9.432
// night+weekend: hit 20×0.0012 + miss 20×0.06 + out 8×0.24 = 0.024+1.2+1.92 = 3.144
// total = 12.576 ≈ 12.58
const lanesAp = computeLanes(data, inputA, { ...togglesA, deeprelayPlan: "payg" });
check("A deeprelay PAYG", laneCost(lanesAp, "deeprelay-payg"), 12.58);

// --- 手算（Uncensored fast + developer 折扣包）---
// 原价: 50×0.002 + 50×0.01 + 20×0.08 = 0.1+0.5+1.6 = 2.2; ×0.975 = 2.145 ≈ 2.15
check("A uncensored fast+developer", laneCost(lanesA, "uncensored-fast"), 2.15);

// --- 手算（CrowLLM Pro + 充值加倍）---
// 折扣渠道 PAYG 面值（api ratio×2 换算）：
// input = 0.00075×2 = 0.0015/M, cached = ×0.02 = 0.00003, output = ×4 = 0.006
// 原价: 50×0.00003 + 50×0.0015 + 20×0.006 = 0.0015+0.075+0.12 = 0.1965
// 加赠减半 = 0.0983 ≈ 0.10；Pro $25 含 $125 credit → 全部消化，总成本 = 25.00
check("A crowllm pro", laneCost(lanesA, "crowllm-pro"), 25.00, 0.01);

// --- 手算（Experiential Pro）---
// 目录价: hit 50×0.006 + miss 50×0.30 + out 20×1.20 = 0.3+15+24 = 39.3
// 免费额度 $7×30 = $210 ≥ 39.3 → 超量 0；总成本 = $20
check("A experiential pro", laneCost(lanesA, "experiential-pro"), 20.00, 0.01);

// --- 手算（百炼 Token Plan Pro ¥312，推断 1cr=¥0.01）---
// 用量面值: day hit 30×0.04+miss 30×2+out 12×8 = 1.2+60+96 = 157.2
// night (五折): (10×0.02+10×1+4×4)/2 = (0.2+10+16)/2 = 13.1
// weekend (按目录): 10×0.04+10×2+4×8 = 0.4+20+32 = 52.4
// 面值合计 ¥222.7 → 22,270cr ≤ 200,000cr → 总成本 = ¥312 = $42.74
check("A 百炼 TokenPlan Pro", laneCost(lanesA, "bailian-tokenplan"), 42.74);

// --- 手算（OpenGateway UltraFast）---
// day 加权均价: input (0.21+0.15)/2=0.18, cache (0.0042+0.003)/2=0.0036, output (0.84+0.6)/2=0.72
// day: 30×0.0036+30×0.18+12×0.72 = 0.108+5.4+8.64 = 14.148
// night+weekend (−70%): hit 20×0.0018+miss 20×0.09+out 8×0.36 = 0.036+1.8+2.88 = 4.716
// total = 18.864 ≈ 18.86
check("A ogw ultrafast", laneCost(lanesA, "ogw-ultrafast"), 18.86);

// --- 手算（官方 PAYG 人民币口径）---
// CNY: day hit 30×0.04+miss 30×2+out 12×8 = 1.2+60+96 = 157.2
// night+weekend: hit 20×0.02+miss 20×1+out 8×4 = 0.4+20+32 = 52.4
// total ¥209.6 → USD 209.6/7.3 = 28.71
check("A 官方 PAYG（人民币）", laneCost(lanesA, "official-payg"), 28.71);
const offLaneA = lanesA.find((x) => x.laneId === "official-payg");
const offCnyOk = offLaneA.nativeCurrency === "CNY" && Math.abs(offLaneA.nativeCost - 209.6) < 0.1;
console.log(`${offCnyOk ? "✅" : "❌"} A 官方 native 为 ¥209.6: native=${offLaneA.nativeCost}${offLaneA.nativeCurrency}`);
offCnyOk ? pass++ : (fail++, failures.push(`官方 native 口径错误: ${offLaneA.nativeCost}${offLaneA.nativeCurrency}`));

// --- 手算（OpenCode PAYG 60% off，不分峰谷）---
// hit 50×0.0024 + miss 50×0.12 + out 20×0.48 = 0.12+6+9.6 = 15.72
const lanesAoc = computeLanes(data, inputA, { ...togglesA, opencodePlan: "go" });
check("A OpenCode PAYG", laneCost(lanesAoc, "opencode-payg"), 15.72);

// --- 手算（OpenCode Go $10，保守口径池内）---
// 保守口径（6 折价计面额）: 面值 = 15.72 ≤ 池 $100 → 超额 0；总成本 = $10
check("A OpenCode Go", laneCost(lanesAoc, "opencode-go"), 10.00, 0.01);
const ocLaneA = lanesAoc.find((x) => x.laneId === "opencode-go");
const ocCaliberNote = ocLaneA.notes.some((n) => n.includes("待确认"));
console.log(`${ocCaliberNote ? "✅" : "❌"} A OpenCode Go 面额口径「待确认」提示存在`);
ocCaliberNote ? pass++ : (fail++, failures.push("OpenCode Go 缺面额口径待确认提示"));

// ============ 场景 B ============
// 重度批量：输入 2000M / 输出 400M / 缓存命中 20% / 峰值 70% / 夜间 10%（周末 20%）
// day: in 1400 out 280 (hit 280 miss 1120); night: in 200 out 40 (hit 40 miss 160); weekend: in 400 out 80 (hit 80 miss 320)
const inputB = { monthlyInputM: 2000, monthlyOutputM: 400, cacheHitRate: 0.2, peakShare: 0.7, nightShare: 0.1 };
const lanesB = computeLanes(data, inputB, togglesA);

// --- deeprelay hybrid ---
// 输入 2000M > 500M → 输入超量 1500M (75%)；输出 400M > 50M → 超量 350M (87.5%)
// 全量输入 PAYG 现金流: day 1400×0.12 + night 200×0.06 + weekend 400×0.06 = 168+12+24 = 204
// 输入超量成本 = 204×0.75 = 153
// 全量输出: 280×0.48 + 40×0.24 + 80×0.24 = 134.4+9.6+19.2 = 163.2
// 输出超量成本 = 163.2×0.875 = 142.8
// total = 0.99+153+142.8 = 296.79
check("B deeprelay hybrid", laneCost(lanesB, "deeprelay-hybrid"), 296.79);

// --- OpenGateway Eco ---
// hit 400×0.0006 + miss 1600×0.03 + out 400×0.12 = 0.24+48+48 = 96.24
check("B ogw eco", laneCost(lanesB, "ogw-eco"), 96.24);

// --- Experiential Pro（超额场景）---
// 目录价: hit 400×0.006+miss 1600×0.30+out 400×1.20 = 2.4+480+480 = 962.4
// 每日免费池 $210 → 超出 752.4；月费含 2000cr=$20 credits 抵扣 → 现金超额 732.4
// 总成本 = 20+732.4 = 752.40
check("B experiential pro", laneCost(lanesB, "experiential-pro"), 752.40);

// --- CrowLLM Pro（超 credit 场景）---
// 面值: hit 400×0.00003+miss 1600×0.0015+out 400×0.006 = 0.012+2.4+2.4 = 4.812; 加赠减半 = 2.406
// credit $125 ≥ 2.41 → 总成本 = 25.00
check("B crowllm pro", laneCost(lanesB, "crowllm-pro"), 25.00, 0.01);

// --- 百炼 TokenPlan Pro（供应量不可行场景）---
// 保守校验（非折后峰值单价）: miss 1600×200 + hit 400×40 + out 400×800 = 320k+16k+320k = 656,000cr
// 供应上限: Pro 200k + 5×用量包 100k = 300,000cr < 656,000cr → 不可行（出局）
const bpLane = lanesB.find((x) => x.laneId === "bailian-tokenplan");
const bpInfeasible = bpLane.infeasible === true;
console.log(`${bpInfeasible ? "✅" : "❌"} B 百炼 TokenPlan 供应量不可行出局: ${bpInfeasible}（供应 ${bpLane.supplyM}M tokens/月）`);
bpInfeasible ? pass++ : (fail++, failures.push("百炼 TokenPlan 未标记 infeasible"));

// --- 官方 PAYG B（人民币口径）---
// CNY: day hit 280×0.04+miss 1120×2+out 280×8 = 11.2+2240+2240 = 4491.2
// night+weekend: hit 120×0.02+miss 480×1+out 120×4 = 2.4+480+480 = 962.4
// total ¥5453.6 → USD 747.07
check("B 官方 PAYG（人民币）", laneCost(lanesB, "official-payg"), 747.07);

// --- OpenCode PAYG B ---
// hit 400×0.0024 + miss 1600×0.12 + out 400×0.48 = 0.96+192+192 = 384.96
const lanesBoc = computeLanes(data, inputB, { ...togglesA, opencodePlan: "go" });
check("B OpenCode PAYG", laneCost(lanesBoc, "opencode-payg"), 384.96);

// --- OpenCode Go B（保守口径超额）---
// 面值（6折价）= 384.96 > 池 100 → excessRatio = 284.96/384.96 = 0.74023...
// 超额 = 384.96 × 284.96/384.96 = 284.96；总成本 = 10 + 284.96 = 294.96
check("B OpenCode Go（超额）", laneCost(lanesBoc, "opencode-go"), 294.96);

// ============ 场景 C/D：Quick Setup 高档（100B / 200B tokens/月）+ 供应量分层 ============
// 快速档位假设：输入:输出=10:1、缓存命中 70%、峰值 50%、夜间 20%（周末 30%）
// 100B: in 90909.1M / out 9090.9M；200B: in 181818.2M / out 18181.8M
const preset100B = { monthlyInputM: 90909.1, monthlyOutputM: 9090.9, cacheHitRate: 0.7, peakShare: 0.5, nightShare: 0.2 };
const preset200B = { monthlyInputM: 181818.2, monthlyOutputM: 18181.8, cacheHitRate: 0.7, peakShare: 0.5, nightShare: 0.2 };
const baseToggles = { ...defaultToggles, crowllmPlan: "none" };

function assertBool(name, cond, extra = "") {
  console.log(`${cond ? "✅" : "❌"} ${name}${extra ? `（${extra}）` : ""}`);
  cond ? pass++ : (fail++, failures.push(name));
}

// --- Experiential 供应量上限：Pro 300M / Max 3B / Ultra 30B（每日 tokens 上限 × 30）---
// 100B（总量 100,000M）远超 Ultra 30,000M → 三档全部出局；成本数字仍计算供参考但不参与排名
for (const tier of ["pro", "max", "ultra"]) {
  const lanes = computeLanes(data, preset100B, { ...baseToggles, experientialPro: true, experientialTier: tier });
  const lane = lanes.find((l) => l.laneId === "experiential-pro");
  assertBool(`100B Experiential ${tier} 出局（供应 ${lane.supplyM}M < 100,000M）`, lane.infeasible === true);
}
// 200B 同理
for (const tier of ["pro", "max", "ultra"]) {
  const lanes = computeLanes(data, preset200B, { ...baseToggles, experientialPro: true, experientialTier: tier });
  const lane = lanes.find((l) => l.laneId === "experiential-pro");
  assertBool(`200B Experiential ${tier} 出局`, lane.infeasible === true);
}
// 小用量回归：50B（Ultra 30B 也出局）/ 1B 验证见下
const preset1B = { monthlyInputM: 909.1, monthlyOutputM: 90.9, cacheHitRate: 0.7, peakShare: 0.5, nightShare: 0.2 };
const lanes1Bu = computeLanes(data, preset1B, { ...baseToggles, experientialPro: true, experientialTier: "ultra" });
assertBool("1B Experiential Ultra 回归可行区", lanes1Bu.find((l) => l.laneId === "experiential-pro").infeasible !== true);
const lanes1Bp = computeLanes(data, preset1B, { ...baseToggles, experientialPro: true, experientialTier: "pro" });
// Pro 上限 300M/月 < 1000M → 1B 场景 Pro 也出局（物理限速，非价格问题）
assertBool("1B Experiential Pro 出局（300M < 1000M）", lanes1Bp.find((l) => l.laneId === "experiential-pro").infeasible === true);

// --- 百炼 Token Plan 供应量校验（保守非折后口径）---
// 100B 保守需求: miss 27272.7×200 + hit 63636.4×40 + out 9090.9×800 = 5.45M+2.55M+7.27M ≈ 15.27M cr
// 即便团队尊享坐席 250k cr 也差 60 倍 → 个人版全档（含用量包拉满）全部出局
for (const tier of ["lite", "essential", "standard", "pro"]) {
  const lanes = computeLanes(data, preset100B, { ...baseToggles, bailianTokenPlan: tier });
  const lane = lanes.find((l) => l.laneId === "bailian-tokenplan");
  assertBool(`100B 百炼 TokenPlan ${tier} 出局`, lane.infeasible === true, `供应 ${lane.supplyM}M`);
}
// 1B 小用量回归: 保守需求 miss 272.7×200+hit 636.4×40+out 90.9×800 = 54.5k+25.5k+72.7k = 152.7k cr
// Pro 上限 300k cr → 可行；且应出现在可行排名区
const lanes1Bbp = computeLanes(data, preset1B, { ...baseToggles, bailianTokenPlan: "pro" });
const bpLane1B = lanes1Bbp.find((l) => l.laneId === "bailian-tokenplan");
assertBool("1B 百炼 TokenPlan Pro 回归可行", bpLane1B.infeasible !== true, `供应 ${bpLane1B.supplyM}M，保守需求 ~153k cr`);
// 实际成本：实际消耗（折后）约多少？day in454.55 hit318.2 miss136.4 out45.45
// day: 318.2×0.04+136.4×2+45.45×8 = 12.73+272.8+363.6=649.1; night+weekend 略 → 总量级 ¥800+ → 8万cr < 20万额度 → 只付 ¥312
assertBool("1B 百炼 TokenPlan Pro 成本 = ¥312/$42.74", Math.abs(bpLane1B.monthlyUSD - 42.74) < 0.05, `实际 $${bpLane1B.monthlyUSD}`);

// --- 200B：可行区第一名必须是纯 PAYG 渠道（套餐类全部出局或不占优）---
const lanes200all = computeLanes(data, preset200B, { ...baseToggles, experientialTier: "ultra", bailianTokenPlan: "pro" });
const feasible200 = lanes200all.filter((l) => !l.reference && !l.blocked && !l.infeasible);
const top200 = feasible200[0];
assertBool("200B 可行区第一名为纯 PAYG（uncensored-fast）", top200.laneId === "uncensored-fast", `${top200.laneId} $${top200.monthlyUSD}`);
// 不可行区包含 Experiential Ultra 与百炼 Pro
const infeasible200 = lanes200all.filter((l) => l.infeasible);
assertBool("200B 不可行区含 Experiential", infeasible200.some((l) => l.laneId === "experiential-pro"));
assertBool("200B 不可行区含百炼 TokenPlan", infeasible200.some((l) => l.laneId === "bailian-tokenplan"));

// --- 100B：OpenGateway Eco 必须在可行区（纯 PAYG 无供应上限）---
const lanes100all = computeLanes(data, preset100B, { ...baseToggles, experientialTier: "ultra", bailianTokenPlan: "pro" });
const ecoLane = lanes100all.find((l) => l.laneId === "ogw-eco");
assertBool("100B OpenGateway Eco 在可行区", ecoLane.infeasible !== true && lanes100all.filter((l) => !l.infeasible).some((l) => l.laneId === "ogw-eco"));
// 不可行区每行带"最大供应 X < 需求 Y"信息
const infeasible100 = lanes100all.filter((l) => l.infeasible);
assertBool("100B 不可行区条目均带供应说明", infeasible100.every((l) => typeof l.supplyM === "number" && typeof l.infeasibleReason === "string" && l.infeasibleReason.includes("最大供应")), `${infeasible100.length} 条`);

// --- 场景 A/B 回归：Experiential Pro 小用量仍在可行区 ---
{
  const lanesAsm = computeLanes(data, inputA, { ...togglesA });
  assertBool("场景A Experiential Pro 可行（120M < 300M）", lanesAsm.find((l) => l.laneId === "experiential-pro").infeasible !== true);
  // 场景B 2400M tokens > Pro 300M → Pro 出局（但在 100B 断言已覆盖概念，这里回归场景B）
  const lanesBsm = computeLanes(data, inputB, { ...togglesA });
  assertBool("场景B Experiential Pro 出局（2400M > 300M）", lanesBsm.find((l) => l.laneId === "experiential-pro").infeasible === true);
}

// --- 结论排序合理性 ---
const cheapest = lanesB.filter((l) => !l.reference && !l.blocked)[0];
console.log(`ℹ️  场景 B 最便宜管道: ${cheapest.laneLabel} $${cheapest.monthlyUSD}`);

console.log(`\n=== ${pass} pass / ${fail} fail ===`);
if (fail) { console.error(failures.join("\n")); process.exit(1); }
