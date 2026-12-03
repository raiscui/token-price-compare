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

// --- 手算（官方 PAYG）---
// day: 30hit×0.006 + 30miss×0.30 + 12×1.20 = 0.18+9+14.4 = 23.58
// night+weekend: hit 20×0.003 + miss 20×0.15 + out 8×0.60 = 0.06+3+4.8 = 7.86
// total = 31.44
check("A 官方 PAYG", laneCost(lanesA, "official-payg"), 31.44);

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

// --- 官方 PAYG ---
// day: hit 280×0.006+miss 1120×0.30+out 280×1.20 = 1.68+336+336 = 673.68
// night+weekend: hit 120×0.003+miss 480×0.15+out 120×0.60 = 0.36+72+72 = 144.36
// total = 818.04
check("B 官方 PAYG", laneCost(lanesB, "official-payg"), 818.04);

// --- Experiential Pro（超额场景）---
// 目录价: hit 400×0.006+miss 1600×0.30+out 400×1.20 = 2.4+480+480 = 962.4
// 免费额度 $210 → 超额 752.4；总成本 = 20+752.4 = 772.40
check("B experiential pro", laneCost(lanesB, "experiential-pro"), 772.40);

// --- CrowLLM Pro（超 credit 场景）---
// 面值: hit 400×0.00003+miss 1600×0.0015+out 400×0.006 = 0.012+2.4+2.4 = 4.812; 加赠减半 = 2.406
// credit $125 ≥ 2.41 → 总成本 = 25.00
check("B crowllm pro", laneCost(lanesB, "crowllm-pro"), 25.00, 0.01);

// --- 百炼 TokenPlan Pro（超额阻断场景）---
// 面值: day hit 280×0.04+miss 1120×2+out 280×8 = 11.2+2240+2240 = 4491.2
// night 五折: (40×0.02+160×1+40×4)/2 = (0.8+160+160)/2 = 160.4
// weekend: 80×0.04+320×2+80×8 = 3.2+640+640 = 1283.2
// 合计 ¥5934.8 = 593,480cr > 200,000cr 月额度 → 阻断警告；成本仍报 ¥312 但不可达
const bpLane = lanesB.find((x) => x.laneId === "bailian-tokenplan");
const bpBlocked = bpLane.warnings.some((w) => w.includes("阻断"));
console.log(`${bpBlocked ? "✅" : "❌"} B 百炼 TokenPlan 超额阻断警告: ${bpBlocked}`);
bpBlocked ? pass++ : (fail++, failures.push("百炼 TokenPlan 未出现阻断警告"));

// --- 结论排序合理性 ---
const cheapest = lanesB.filter((l) => !l.reference && !l.blocked)[0];
console.log(`ℹ️  场景 B 最便宜管道: ${cheapest.laneLabel} $${cheapest.monthlyUSD}`);

console.log(`\n=== ${pass} pass / ${fail} fail ===`);
if (fail) { console.error(failures.join("\n")); process.exit(1); }
