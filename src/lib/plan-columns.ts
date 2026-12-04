// 套餐表列定义与单元格渲染 —— 页面与 verify-calc 共用，
// 这样「套餐表年价列不得出现 promo 值」这类断言校验的就是页面真正渲染的那份定义。
import type { Plan } from "./types";

export interface TierColumn {
  key: string;
  label: string;
  prefix?: string;
  suffix?: string;
}

export function tierCell(v: unknown) {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return String(v);
}

export const tierColumns: Record<string, TierColumn[]> = {
  "bailian-token-plan": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月价 ¥" },
    { key: "creditsPerMonth", label: "月额度 cr" },
    { key: "costPerCredit", label: "每 cr 成本 ¥" },
    { key: "breakevenUtil", label: "回本利用率 %", suffix: "%" },
  ],
  "deeprelay-flat": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    { key: "allowanceInputM", label: "月输入额度 M" },
    { key: "allowanceOutputM", label: "月输出额度 M" },
    { key: "weeklyCapInputM", label: "周上限 in/out M" },
  ],
  "uncensored-30day": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "价格 $" },
    { key: "includedCredit", label: "内含 credit $" },
    { key: "discount", label: "30 天折扣" },
  ],
  "crowllm-subscription": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    { key: "credits", label: "内含 credit $" },
    { key: "multiplier", label: "溢价倍数", suffix: "×" },
  ],
  "bailian-token-plan-team": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月价 ¥" },
    { key: "creditsPerMonth", label: "月额度 cr" },
    { key: "costPerCredit", label: "每 cr 成本 ¥" },
    { key: "breakevenUtil", label: "回本利用率 %", suffix: "%" },
  ],
  "opencode-go": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    { key: "monthlyLimitUsd", label: "V4.1-Flash 月面额 $" },
    { key: "per5h", label: "相对额度/5h" },
    { key: "est5h", label: "估算请求/5h" },
  ],
  "experiential-pro": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    { key: "dailyFreeCredits", label: "每日免费 cr" },
    { key: "planCreditsPerMonth", label: "月 plan credits" },
    { key: "rpm", label: "RPM" },
  ],
  "openkodo-plans": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    { key: "creditsPerMonth", label: "月积分" },
    { key: "creditsPer7d", label: "7 天积分" },
    { key: "creditsPer5h", label: "5h 积分" },
    { key: "rpm", label: "RPM" },
    { key: "concurrency", label: "并发" },
  ],
  "opendesign-go": [
    { key: "name", label: "档" },
    { key: "monthlyFee", label: "月费 $" },
    // 只放常规 7 折口径的标准年价；promo 首年价（黑五 6 折 $720 / 5 折 $1,200）永不进表
    { key: "yearlyStandard", label: "年付（标准）$" },
    { key: "totalCreditsUsd", label: "月总额度 $" },
    { key: "codingCreditsUsd", label: "Coding $" },
    { key: "flagshipCreditsUsd", label: "旗舰按量 $" },
    { key: "concurrency", label: "并发" },
    { key: "window7dUsd", label: "7 天窗 Eco $" },
  ],
};

export function renderPlanCell(plan: Plan, key: string, v: unknown) {
  if (plan.id === "deeprelay-flat" && key === "weeklyCapInputM") {
    return `${tierCell(v)} / —`;
  }
  if (plan.id === "uncensored-30day" && key === "discount") {
    return v != null ? `−${(v as number) * 100}%` : "—";
  }
  if (key === "multiplier") return v != null ? `${v}×` : "—";
  if (key === "breakevenUtil") return v != null ? `${v}%` : "—";
  if (key === "yearlyStandard") return v != null ? `$${tierCell(v)}/年` : "—";
  return tierCell(v);
}
