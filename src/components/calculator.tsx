"use client";

import { useMemo, useState } from "react";
import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from "@ui-sdk/react/accordion";
import { Button } from "@ui-sdk/react/button";
import { Checkbox } from "@ui-sdk/react/checkbox";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { computeLanes, computePlans, defaultToggles, type CalcInput, type TimePattern, type Toggles } from "@/lib/calculator";
import { data } from "@/lib/data";

const inputCls =
  "w-full rounded-md border border-stone-300 bg-white px-2 py-1 text-sm outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:focus:border-stone-400";

function NumField({
  label, desc, value, onChange, min = 0, max, step = 1, suffix,
}: {
  label: string; desc?: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string;
}) {
  return (
    <Field>
      <FieldLabel className="mb-1 block text-sm font-medium">{label}</FieldLabel>
      <NumberInput value={value} onValueChange={(v) => onChange(v ?? 0)} min={min} max={max} step={step}>
        <NumberInputGroup className="flex items-stretch">
          <NumberInputDecrement aria-label={`减少${label}`} className="w-7 rounded-l-md border border-stone-300 text-stone-500 dark:border-stone-700" />
          <NumberInputControl aria-label={label} className={inputCls} />
          {suffix && <span aria-hidden="true" className="flex shrink-0 items-center whitespace-nowrap border-y border-stone-300 px-1.5 text-[11px] text-stone-400 dark:border-stone-700">{suffix}</span>}
          <NumberInputIncrement aria-label={`增加${label}`} className="w-7 rounded-r-md border border-stone-300 text-stone-500 dark:border-stone-700" />
        </NumberInputGroup>
      </NumberInput>
      {desc && (
        <FieldDescription className="mt-1 text-xs text-stone-400 dark:text-stone-500">{desc}</FieldDescription>
      )}
    </Field>
  );
}

function ToggleRow({
  label, desc, checked, onChange,
}: {
  label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-stone-200 px-3 py-2 dark:border-stone-800">
      <span className="text-sm">
        <span>{label}</span>
        {desc && <span className="mt-0.5 block text-xs text-stone-400 dark:text-stone-500">{desc}</span>}
      </span>
      <Switch aria-label={label} checked={checked} onCheckedChange={(next) => onChange(next === true)}>
        <SwitchThumb />
      </Switch>
    </div>
  );
}

interface QuickPreset {
  totalB: number;
  scene: string;
  labelOverride?: string;
  customInput?: CalcInput;
  fullRow?: boolean;
}

const quickPresets: QuickPreset[] = [
  { totalB: 1, scene: "轻度个人" },
  { totalB: 10, scene: "重度个人" },
  { totalB: 30, scene: "小团队级" },
  { totalB: 50, scene: "高强度" },
  { totalB: 100, scene: "团队级" },
  { totalB: 200, scene: "超强度/平台" },
  {
    totalB: 197, scene: "缓存主导·编码agent实测", labelOverride: "真实画像 197B", fullRow: true,
    customInput: {
      // 真实编码 agent 半月实测（2025-11-18~12-03 ×2 推算）：输入未命中 6,800M + 缓存读取 190,000M
      // 等效换算：输入总量 196,800M，缓存命中率 190000/196800 ≈ 96.54%，输出 378M，24h 均匀
      monthlyInputM: 196800,
      monthlyOutputM: 378,
      cacheHitRate: 190000 / 196800,
      timePattern: "uniform" as const,
    },
  },
];

const r1 = (v: number) => Math.round(v * 10) / 10;

// 编码场景默认比例：输入:输出 = 10:1，缓存命中率 70%，时间分布 24h 均匀不间断
function presetToInput(totalB: number): CalcInput {
  const totalM = totalB * 1000;
  return {
    monthlyInputM: r1((totalM * 10) / 11),
    monthlyOutputM: r1(totalM / 11),
    cacheHitRate: 0.7,
    timePattern: "uniform",
  };
}

const SEG_COLORS = {
  "free-pool": "bg-emerald-500",
  "overflow-native": "bg-blue-400 dark:bg-blue-500",
  "payg": "bg-stone-400 dark:bg-stone-500",
} as const;

const SEG_DOT_COLORS = {
  "free-pool": "bg-emerald-500",
  "overflow-native": "bg-blue-400",
  "payg": "bg-stone-400",
} as const;

const NUM_MARKS = ["①", "②", "③", "④", "⑤", "⑥"];

function shortLaneName(label: string): string {
  return label
    .replace(/UncensoredLabs fast PAYG/, "Uncensored PAYG")
    .replace(/UncensoredLabs fast/, "Uncensored")
    .replace(/火山方舟 Agent Plan/, "火山")
    .replace(/百炼 Token Plan/, "百炼 TP")
    .replace(/Experiential/, "Exp")
    .replace(/OpenGateway/, "OGW")
    .replace(/OpenDesign/, "OD")
    .replace(/OpenKodo/, "OK")
    .replace(/ \$[\d.]+\/月/, "")
    .replace(/ 超额$/, "");
}

// 一句话总结分配策略
function summarizePlan(allocation: import("@/lib/calculator").AllocationItem[], totalTokensM: number): string {
  if (allocation.length === 1) {
    const a = allocation[0];
    if (a.role === "free-pool") return `该套餐独自承接全部 ${totalTokensM.toLocaleString()}M tokens 用量——额度内边际成本 $0，只付固定订阅费`;
    return `全部 ${totalTokensM.toLocaleString()}M tokens 用量走 ${shortLaneName(a.laneLabel)} 按量计费`;
  }
  const parts: string[] = [];
  const freeSegs = allocation.filter((a) => a.role === "free-pool");
  const paygSegs = allocation.filter((a) => a.role !== "free-pool");
  for (const a of freeSegs) {
    parts.push(`头部 ${a.sharePct}% 用量（${a.tokensM.toLocaleString()}M）用 ${shortLaneName(a.laneLabel)} 套餐额度吃掉`);
  }
  for (const a of paygSegs) {
    parts.push(`剩余 ${a.sharePct}%（${a.tokensM.toLocaleString()}M）走 ${shortLaneName(a.laneLabel)}${a.role === "overflow-native" ? "（本家超额）" : "按量"}`);
  }
  return parts.join("，") + "。";
}

export function Calculator() {
  const [input, setInput] = useState<CalcInput>({
    monthlyInputM: 100,
    monthlyOutputM: 20,
    cacheHitRate: 0.5,
    timePattern: "uniform",
    customPeakShare: 0.6,
  });
  const [toggles, setToggles] = useState<Toggles>({ ...defaultToggles });
  const [disabledLanes, setDisabledLanes] = useState<Set<string>>(new Set());
  const [activePreset, setActivePreset] = useState<number | null>(null);

  const lanes = useMemo(() => computeLanes(data, input, toggles), [input, toggles]);
  const activeIds = useMemo(() => {
    const all = new Set(lanes.map((l) => l.laneId));
    for (const id of disabledLanes) all.delete(id);
    return all;
  }, [lanes, disabledLanes]);
  const { plans, baseline } = useMemo(
    () => computePlans(data, input, toggles, activeIds),
    [input, toggles, activeIds]
  );

  const valid = true;
  const totalTokensM = input.monthlyInputM + input.monthlyOutputM;

  const set = (patch: Partial<CalcInput>) => { setActivePreset(null); setInput((s) => ({ ...s, ...patch })); };
  const setT = (patch: Partial<Toggles>) => setToggles((s) => ({ ...s, ...patch }));
  const applyPreset = (p: QuickPreset) => {
    setInput(p.customInput ?? presetToInput(p.totalB));
    setActivePreset(p.totalB);
  };
  const toggleLane = (id: string) => {
    setDisabledLanes((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // 平铺展示：排除参照行与批量用途出局行之外，可行区按独奏成本排序；不可行/出局区单独展示
  const feasibleLanes = lanes.filter((l) => !l.infeasible && !l.batchExcluded && !l.blocked && !l.unavailable);
  const outLanes = lanes.filter((l) => l.infeasible || l.batchExcluded || l.blocked);
  const maxCost = valid ? Math.max(...feasibleLanes.map((l) => l.monthlyUSD), 1) : 1;
  const cheapest = valid ? feasibleLanes.filter((l) => !l.reference)[0] : null;

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      {/* 输入区 */}
      <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <section aria-labelledby="usage-h" className="space-y-3 rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 id="usage-h" className="text-sm font-semibold">月用量</h2>
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">快速档位（一键填充，可再微调）</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {quickPresets.map((p) => (
                <Button
                  key={p.totalB}
                  aria-label={`快速档位 ${p.labelOverride ?? `${p.totalB}B`} tokens/月（${p.scene}）`}
                  onClick={() => applyPreset(p)}
                  title={p.customInput
                    ? "真实编码 agent 半月实测（2025-11-18~12-03）月推算：输入未命中 6,800M + 缓存读取 190,000M、输出 378M。输入:输出 ≈ 520:1、缓存命中率 96.6%——成本由缓存读取单价主导，与常规 10:1/70% 画像截然不同。24h 均匀"
                    : `按编码场景默认比例填充：输入:输出=10:1、缓存命中率 70%、时间分布 24h 均匀不间断。月总量 ${p.totalB}B tokens`}
                  className={`min-w-0 overflow-hidden rounded-md border px-2 py-1.5 text-left text-xs transition-colors ${p.fullRow ? "col-span-3" : ""} ${
                    activePreset === p.totalB
                      ? "border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/50"
                      : "border-stone-200 bg-white hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800"
                  }`}
                >
                  <span className={`num block font-semibold ${(p.labelOverride?.length ?? 0) > 4 ? "text-xs leading-4" : "text-sm"}`}>{p.labelOverride ?? `${p.totalB}B`}</span>
                  <span className="block break-words text-[10px] leading-3 text-stone-500 dark:text-stone-400">{p.scene}</span>
                </Button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-stone-400 dark:text-stone-500">
              假设：输入:输出=10:1（编码 agent 典型）、缓存命中率 70%、时间分布 24h 均匀不间断——点击后仍可逐项微调
            </p>
          </fieldset>
          <NumField label="月输入 tokens" suffix="百万" value={input.monthlyInputM} onChange={(v) => set({ monthlyInputM: v })} step={10} />
          <NumField label="月输出 tokens" suffix="百万" value={input.monthlyOutputM} onChange={(v) => set({ monthlyOutputM: v })} step={5} />
          <NumField label="缓存命中率" suffix="0-1" desc="DeepSeek 上下文缓存命中的输入占比，编程助手场景通常 0.5-0.9" value={input.cacheHitRate} onChange={(v) => set({ cacheHitRate: v })} step={0.05} max={1} />
          <fieldset>
            <legend className="mb-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">用量时间分布</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: "uniform" as TimePattern, label: "24h 均匀", hint: "agent 不间断" },
                { id: "workday" as TimePattern, label: "仅工作时间", hint: "工作日 9-18" },
                { id: "night" as TimePattern, label: "仅夜间", hint: "每天 22-08" },
              ]).map((p) => (
                <Button
                  key={p.id}
                  aria-label={`时间分布：${p.label}${input.timePattern === p.id ? "（当前）" : ""}`}
                  onClick={() => set({ timePattern: p.id })}
                  className={`rounded-md border px-2 py-1.5 text-left text-xs transition-colors ${
                    input.timePattern === p.id || (input.timePattern === "custom" && p.id === "uniform" && false)
                      ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/50"
                      : "border-stone-200 bg-white hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800"
                  }`}
                >
                  <span className="block text-xs font-semibold">{p.label}</span>
                  <span className="block text-[10px] leading-3 text-stone-500 dark:text-stone-400">{p.hint}</span>
                </Button>
              ))}
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] text-stone-400 dark:text-stone-500">高级：自定义峰值占比</summary>
              <div className="mt-2 space-y-2 rounded-md border border-stone-100 p-2 dark:border-stone-800">
                <Button
                  aria-label="启用自定义时间分布"
                  onClick={() => set({ timePattern: "custom" })}
                  className={`rounded-md border px-2 py-1 text-xs ${input.timePattern === "custom" ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/50" : "border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900"}`}
                >
                  {input.timePattern === "custom" ? "自定义模式（已启用）" : "启用自定义模式"}
                </Button>
                {input.timePattern === "custom" && (
                  <NumField label="峰值用量占比" suffix="0-1" desc="落在官方峰值窗口（工作日 9-12+14-18）的用量占比，其余均匀摊到闲时" value={input.customPeakShare ?? 0.6} onChange={(v) => set({ customPeakShare: v })} step={0.05} max={1} />
                )}
              </div>
            </details>
            <p className="mt-1.5 text-[11px] leading-4 text-stone-400 dark:text-stone-500">
              {input.timePattern === "uniform" && "24h 均匀：用量铺满全天——官方峰:闲 = 35h:133h（20.8% 峰值），百炼闲 25%:峰 75%，各渠道按自己窗口自动加权"}
              {input.timePattern === "workday" && "仅工作时间：用量集中在工作日 9-18 点——几乎全落在各家峰值窗口，峰谷折扣渠道按峰值价计"}
              {input.timePattern === "night" && "仅夜间：用量集中在每天 22-08 点——大量落在闲时/折扣窗口"}
              {input.timePattern === "custom" && "自定义：峰值占比摊到工作日 9-12+14-18，其余均匀摊到闲时"}
            </p>
          </fieldset>
        </section>

        <section aria-labelledby="toggles-h" className="space-y-3 rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 id="toggles-h" className="text-sm font-semibold">用途与开关</h2>
          <ToggleRow
            label="自动化批量用途"
            desc={toggles.purpose === "batch"
              ? "已开启：百炼 Token Plan、火山 Agent Plan、OpenCode Go 等限交互流量的 lane 全部出局"
              : "默认交互编码用途；开启后按自动化批量调用约束过滤（服务条款）"}
            checked={toggles.purpose === "batch"}
            onChange={(v) => setT({ purpose: v ? "batch" : "interactive" })}
          />
          <ToggleRow label="CrowLLM 充值 +100% 加赠" desc="至 2026-12-31（UTC），PAYG 实际成本减半" checked={toggles.crowllmBonus} onChange={(v) => setT({ crowllmBonus: v })} />
          <ToggleRow label="OpenGateway Eco 大输入翻倍" desc="单请求总输入 >256K tokens 时价格 ×2" checked={toggles.ogwEcoDoubled} onChange={(v) => setT({ ogwEcoDoubled: v })} />
        </section>
      </div>

      {/* 结果区 */}
      <div className="space-y-6">
        {/* —— 瀑布组合方案 Top 3 —— */}
        {valid && (
          <section aria-labelledby="plans-h" className="space-y-3">
            <div>
              <h2 id="plans-h" className="text-base font-semibold">组合方案 Top 3（瀑布分配）</h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                把 {totalTokensM.toLocaleString()}M tokens/月 像倒水一样灌进各 lane 的便宜段：先填满订阅免费额度（边际 ≈$0），溢出交给全场最便宜的可行 PAYG。固定月费只有分配到量才计入。
              </p>
            </div>
            <ol className="space-y-3">
              {plans.map((plan, idx) => (
                <li key={plan.planId + idx} className={`rounded-lg border bg-white dark:bg-stone-900 ${idx === 0 ? "border-emerald-300 dark:border-emerald-800" : "border-stone-200 dark:border-stone-800"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 pt-3">
                    <div className="flex items-baseline gap-2">
                      {idx === 0 && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">最优</span>}
                      <span className="text-sm font-semibold">{plan.title}</span>
                    </div>
                    <div className="num text-end">
                      <span className="text-lg font-bold">${plan.totalCostUsd.toFixed(2)}</span>
                      <span className="text-xs text-stone-400"> /月</span>
                      {plan.savingsVsBaselineUsd > 0.005 && (
                        <span className="ms-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          比纯 PAYG 省 ${plan.savingsVsBaselineUsd.toFixed(2)}（{plan.savingsPct.toFixed(1)}%）
                        </span>
                      )}
                    </div>
                  </div>
                  {/* 一句话总结分配策略 */}
                  <p className="px-4 pt-1.5 text-xs leading-5 text-stone-600 dark:text-stone-300">
                    {summarizePlan(plan.allocation, totalTokensM)}
                  </p>
                  {/* 分配瀑布 */}
                  <div className="px-4 py-3">
                    <div className="flex h-6 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800" role="img" aria-label={`分配瀑布：${plan.allocation.map((a) => `${a.laneLabel} ${a.sharePct}%`).join("，")}`}>
                      {plan.allocation.map((a, i) => (
                        <div
                          key={a.laneId + i}
                          className={`flex h-full items-center justify-center overflow-hidden ${SEG_COLORS[a.role]}`}
                          style={{ width: `${Math.max(0.8, a.sharePct)}%` }}
                          title={`${NUM_MARKS[i] ?? i + 1} ${a.laneLabel}：${a.sharePct}%`}
                        >
                          {a.sharePct >= 12 && (
                            <span className="truncate px-1 text-[10px] font-semibold text-white/95">
                              {a.sharePct >= 30 ? `${NUM_MARKS[i] ?? i + 1} ${shortLaneName(a.laneLabel)}` : (NUM_MARKS[i] ?? i + 1)}
                            </span>
                          )}
                          {a.sharePct < 12 && a.sharePct >= 3 && (
                            <span className="text-[10px] font-semibold text-white/95">{NUM_MARKS[i] ?? i + 1}</span>
                          )}
                        </div>
                      ))}
                    </div>
                    {/* 段明细：序号 + 渠道 + 承接量(占比) + 成本三要素 */}
                    <ul className="mt-2.5 space-y-1.5">
                      {plan.allocation.map((a, i) => (
                        <li key={a.laneId + i} className="num flex flex-wrap items-baseline gap-x-1.5 text-xs text-stone-600 dark:text-stone-300">
                          <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${SEG_DOT_COLORS[a.role]}`} aria-hidden="true">{i + 1}</span>
                          <span className="font-medium text-stone-800 dark:text-stone-100">{a.laneLabel}</span>
                          <span className="text-stone-500 dark:text-stone-400">
                            {a.tokensM.toLocaleString()}M tokens（{a.sharePct}%）
                          </span>
                          <span aria-hidden="true" className="text-stone-300 dark:text-stone-600">—</span>
                          {a.role === "free-pool" && a.costUsd <= 0 && (
                            <span className="text-emerald-600 dark:text-emerald-400">边际 $0（含在固定费内）</span>
                          )}
                          {a.role === "free-pool" && a.costUsd > 0 && (
                            <span>额度内边际 $0，超额 ${a.costUsd.toFixed(2)}</span>
                          )}
                          {a.role !== "free-pool" && (
                            <span className="font-medium">${a.costUsd.toFixed(2)}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {/* 固定费独立一行 + 合计分解 */}
                    <div className="num mt-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-stone-100 pt-2 text-xs dark:border-stone-800">
                      {plan.allocation.some((a) => a.fixedFeeUsd > 0) ? (
                        <>
                          <span className="text-stone-600 dark:text-stone-300">
                            固定订阅费：{plan.allocation.filter((a) => a.fixedFeeUsd > 0).map((a) => `${shortLaneName(a.laneLabel)} $${a.fixedFeeUsd.toFixed(2)}/月`).join(" + ")}
                          </span>
                          <span className="text-stone-500 dark:text-stone-400">
                            流量段成本：${(plan.totalCostUsd - plan.allocation.reduce((s, a) => s + a.fixedFeeUsd, 0)).toFixed(2)}
                          </span>
                          <span className="font-medium text-stone-700 dark:text-stone-200">
                            合计 = 订阅门票 ${plan.allocation.reduce((s, a) => s + a.fixedFeeUsd, 0).toFixed(2)} + 按量流量 ${(plan.totalCostUsd - plan.allocation.reduce((s, a) => s + a.fixedFeeUsd, 0)).toFixed(2)}
                          </span>
                        </>
                      ) : (
                        <span className="text-stone-600 dark:text-stone-300">无固定订阅费——全部成本为按量流量 ${plan.totalCostUsd.toFixed(2)}</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-2.5 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900/60 dark:text-stone-300">
              <span className="font-medium">基线对照：</span>{baseline.title} <span className="num">${baseline.totalCostUsd.toFixed(2)}/月</span>
              （{baseline.allocation.map((a) => `${a.laneLabel} ${a.sharePct}%`).join(" + ")}）——组合方案相对它计算节省额
            </div>
          </section>
        )}

        {/* —— 平铺竞争：独奏成本排名 —— */}
        {cheapest && valid && (
          <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/40">
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">独奏最便宜（单渠道独自承接全部用量）</div>
            <div className="mt-1 text-lg font-bold text-emerald-900 dark:text-emerald-100">
              {cheapest.laneLabel} <span className="num">${cheapest.monthlyUSD.toFixed(2)}</span> /月
            </div>
            <p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-200/80">
              注意：组合方案通常比独奏更省——上面 Top 3 才是推荐答案；此处排名供「只用一家」的场景参考
            </p>
          </div>
        )}

        <section aria-labelledby="flat-h" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="flat-h" className="text-base font-semibold">全部价格方案平铺竞争</h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">勾选参与瀑布分配；独奏成本 = 该方案独自承接全部用量的月成本</p>
          </div>
          <ol className="space-y-2" aria-label="各方案独奏成本排序">
            {lanes.filter((l) => !l.batchExcluded).map((lane) => {
              const widthPct = Math.max(2, (lane.monthlyUSD / maxCost) * 100);
              const checked = activeIds.has(lane.laneId);
              const outSolo = lane.infeasible || lane.blocked || lane.unavailable;
              return (
                <li key={lane.laneId} className={`rounded-lg border bg-white dark:bg-stone-900 ${outSolo ? "border-red-200/70 opacity-75 dark:border-red-900/50" : "border-stone-200 dark:border-stone-800"}`}>
                  <Accordion>
                    <AccordionItem value={lane.laneId}>
                      <div className="flex items-center gap-3 px-3 py-2.5">
                        <Checkbox
                          aria-label={`${lane.laneLabel} 参与瀑布分配`}
                          checked={checked && !lane.unavailable}
                          disabled={lane.unavailable === true}
                          onCheckedChange={() => toggleLane(lane.laneId)}
                          className="h-4 w-4 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="text-sm font-medium">{lane.laneLabel}</span>
                            {lane.reference && <span className="rounded bg-stone-100 px-1 text-[10px] text-stone-500 dark:bg-stone-800 dark:text-stone-400">参照</span>}
                            {lane.blocked && <span className="rounded bg-red-100 px-1 text-[10px] text-red-600 dark:bg-red-900/50 dark:text-red-300">需订阅准入</span>}
                            {lane.unavailable && <span className="rounded bg-stone-200 px-1 text-[10px] text-stone-600 dark:bg-stone-700 dark:text-stone-300">未开售·不进排名</span>}
                            {lane.infeasible && <span className="rounded bg-red-100 px-1 text-[10px] text-red-600 dark:bg-red-900/50 dark:text-red-300">独奏不可行</span>}
                            {lane.interactiveOnly && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">限交互</span>}
                          </div>
                          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800" aria-hidden="true">
                            <div className={`h-full rounded-full ${lane === cheapest ? "bg-emerald-500" : "bg-stone-400 dark:bg-stone-500"}`} style={{ width: `${widthPct}%` }} />
                          </div>
                        </div>
                        <div className="num text-end">
                          <div className="text-base font-bold">${lane.monthlyUSD.toFixed(2)}</div>
                          {lane.nativeCurrency === "CNY" && <div className="text-xs text-stone-400">¥{lane.nativeCost.toFixed(2)}</div>}
                        </div>
                        <AccordionHeader className="m-0">
                          <AccordionTrigger aria-label={`展开 ${lane.laneLabel} 的计算明细`} className="rounded p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800">
                            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                          </AccordionTrigger>
                        </AccordionHeader>
                      </div>
                      <AccordionPanel>
                        <div className="space-y-2 border-t border-stone-100 px-3 py-3 text-xs text-stone-600 dark:border-stone-800 dark:text-stone-300">
                          {lane.infeasibleReason && (
                            <p className="rounded bg-red-50 px-2 py-1.5 text-red-700 dark:bg-red-950/40 dark:text-red-300">{lane.infeasibleReason}</p>
                          )}
                          {lane.unavailableReason && (
                            <p className="rounded bg-stone-100 px-2 py-1.5 text-stone-600 dark:bg-stone-800 dark:text-stone-300">{lane.unavailableReason}</p>
                          )}
                          {lane.capacityRangeM && (
                            <p className="num rounded bg-emerald-50 px-2 py-1.5 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                              套餐免费容量区间：{lane.capacityRangeM[0].toLocaleString()}M（保守）– {lane.capacityRangeM[1].toLocaleString()}M（乐观）tokens/月
                              {lane.modelCapUsd != null && ` · 额度口径 $${lane.modelCapUsd}`}
                            </p>
                          )}
                          {(lane.breakdown.subscriptionFee > 0 || lane.breakdown.excessCost > 0) && (
                            <div className="num flex flex-wrap gap-x-4 gap-y-1">
                              <span>订阅费 ${lane.breakdown.subscriptionFee.toFixed(2)}</span>
                              {lane.breakdown.includedUsage > 0 && <span>额度内消化 ${lane.breakdown.includedUsage.toFixed(2)}</span>}
                              {lane.breakdown.paygCost > 0 && <span>按量 ${lane.breakdown.paygCost.toFixed(2)}</span>}
                              {lane.breakdown.excessCost > 0 && <span>超量 ${lane.breakdown.excessCost.toFixed(2)}</span>}
                            </div>
                          )}
                          {lane.notes.length > 0 && (
                            <ul className="space-y-1">{lane.notes.map((n, i) => <li key={i}>· {n}</li>)}</ul>
                          )}
                          {lane.assumptions.length > 0 && (
                            <ul className="space-y-1 text-blue-700 dark:text-blue-300">
                              {lane.assumptions.map((n, i) => <li key={i}>≈ 假设：{n}</li>)}
                            </ul>
                          )}
                          {lane.warnings.length > 0 && (
                            <ul className="space-y-1 text-amber-600 dark:text-amber-400">
                              {lane.warnings.map((n, i) => <li key={i}>⚠ {n}</li>)}
                            </ul>
                          )}
                        </div>
                      </AccordionPanel>
                    </AccordionItem>
                  </Accordion>
                </li>
              );
            })}
          </ol>
        </section>

        {/* 批量用途出局说明 */}
        {outLanes.some((l) => l.batchExcluded) && (
          <section aria-labelledby="batch-out-h" className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
            <h2 id="batch-out-h" className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              批量用途出局（服务条款限制，{outLanes.filter((l) => l.batchExcluded).length} 条）
            </h2>
            <ul className="mt-2 space-y-1 text-xs text-amber-800/90 dark:text-amber-200/80">
              {outLanes.filter((l) => l.batchExcluded).map((l) => (
                <li key={l.laneId}>· {l.laneLabel}——仅限交互式编码/智能体流量，自动化批量调用违反服务条款</li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-xs text-stone-400 dark:text-stone-500">
          单位：美元/月。人民币渠道按 {data.cnyPerUsd} 折算对比（推断/约定汇率）。三套峰谷定义不可混用：官方为北京时间工作日 9-12+14-18 点（deeprelay 同此时段的 UTC 表达 01-04+06-10）；百炼/硅基为北京时间凌晨 2-8 每天；OpenGateway 为 KST 分时段。OpenKodo 与 OpenDesign 的峰/闲时起止时段官方均未公布——OpenKodo 按保守口径全高峰计费并在明细给区间，OpenDesign 拆成高峰/闲时两条独立 lane。瀑布分配是近似模型：额度消耗按混合比例均匀折算，未建模周/5h 滚动窗内的集中突发。
        </p>
      </div>
    </div>
  );
}
