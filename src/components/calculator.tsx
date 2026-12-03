"use client";

import { useMemo, useState } from "react";
import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger } from "@ui-sdk/react/accordion";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Button } from "@ui-sdk/react/button";
import { computeLanes, defaultToggles, type CalcInput, type Toggles } from "@/lib/calculator";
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

function PlanSelect({
  label, value, onChange, items,
}: {
  label: string; value: string; onChange: (v: string) => void; items: { value: string; label: string }[];
}) {
  return (
    <Field>
      <FieldLabel className="mb-1 block text-sm font-medium">{label}</FieldLabel>
      <Select value={value} onValueChange={(v) => v && onChange(v)} items={items}>
        <SelectTrigger className="flex w-full items-center justify-between rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-md border border-stone-200 bg-white p-1 shadow-lg dark:border-stone-700 dark:bg-stone-900">
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value} className="cursor-pointer rounded px-2 py-1.5 text-sm data-highlighted:bg-stone-100 dark:data-highlighted:bg-stone-800">
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

interface QuickPreset {
  totalB: number; // 月总量（B = 十亿 tokens）
  scene: string;
}

const quickPresets: QuickPreset[] = [
  { totalB: 1, scene: "轻度个人" },
  { totalB: 10, scene: "重度个人" },
  { totalB: 30, scene: "小团队级" },
  { totalB: 50, scene: "高强度" },
  { totalB: 100, scene: "团队级" },
  { totalB: 200, scene: "超强度/平台" },
];

// 编码场景默认比例：输入:输出 = 10:1，缓存命中率 70%，峰值 50%，夜间(22-08) 20%
function presetToInput(totalB: number): CalcInput {
  const totalM = totalB * 1000;
  return {
    monthlyInputM: r1((totalM * 10) / 11),
    monthlyOutputM: r1(totalM / 11),
    cacheHitRate: 0.7,
    peakShare: 0.5,
    nightShare: 0.2,
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export function Calculator() {
  const [input, setInput] = useState<CalcInput>({
    monthlyInputM: 100,
    monthlyOutputM: 20,
    cacheHitRate: 0.5,
    peakShare: 0.6,
    nightShare: 0.2,
  });
  const [toggles, setToggles] = useState<Toggles>({ ...defaultToggles });

  const lanes = useMemo(() => computeLanes(data, input, toggles), [input, toggles]);
  const valid = input.peakShare + input.nightShare <= 1;
  const weekendShare = Math.max(0, 1 - input.peakShare - input.nightShare);

  const feasibleLanes = lanes.filter((l) => !l.infeasible);
  const infeasibleLanes = lanes.filter((l) => l.infeasible);
  const cheapest = valid ? feasibleLanes.filter((l) => !l.reference && !l.blocked)[0] : null;
  const maxCost = valid ? Math.max(...feasibleLanes.map((l) => l.monthlyUSD), 1) : 1;
  const set = (patch: Partial<CalcInput>) => { setActivePreset(null); setInput((s) => ({ ...s, ...patch })); };
  const setT = (patch: Partial<Toggles>) => setToggles((s) => ({ ...s, ...patch }));
  const [activePreset, setActivePreset] = useState<number | null>(null);
  const applyPreset = (p: QuickPreset) => {
    setInput(presetToInput(p.totalB));
    setActivePreset(p.totalB);
  };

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
                  aria-label={`快速档位 ${p.totalB}B tokens/月（${p.scene}）`}
                  onClick={() => applyPreset(p)}
                  title={`按编码场景默认比例填充：输入:输出=10:1、缓存命中率 70%、峰值占比 50%、夜间(22-08)占比 20%。月总量 ${p.totalB}B tokens`}
                  className={`rounded-md border px-2 py-1.5 text-left text-xs transition-colors ${
                    activePreset === p.totalB
                      ? "border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/50"
                      : "border-stone-200 bg-white hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800"
                  }`}
                >
                  <span className="num block text-sm font-semibold">{p.totalB}B</span>
                  <span className="block text-[10px] leading-3 text-stone-500 dark:text-stone-400">{p.scene}</span>
                </Button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-stone-400 dark:text-stone-500">
              假设：输入:输出=10:1（编码 agent 典型）、缓存命中率 70%、峰值占比 50%、夜间 20%——点击后仍可逐项微调
            </p>
          </fieldset>
          <NumField label="月输入 tokens" suffix="百万" value={input.monthlyInputM} onChange={(v) => set({ monthlyInputM: v })} step={10} />
          <NumField label="月输出 tokens" suffix="百万" value={input.monthlyOutputM} onChange={(v) => set({ monthlyOutputM: v })} step={5} />
          <NumField label="缓存命中率" suffix="0-1" desc="DeepSeek 上下文缓存命中的输入占比，编程助手场景通常 0.5-0.9" value={input.cacheHitRate} onChange={(v) => set({ cacheHitRate: v })} step={0.05} max={1} />
          <NumField label="峰值用量占比" suffix="0-1" desc="工作日白天的用量占比（近似映射到各家峰值窗口）" value={input.peakShare} onChange={(v) => set({ peakShare: v })} step={0.05} max={1} />
          <NumField label="夜间占比" suffix="0-1" desc={`工作日夜间用量占比；周末占 ${(weekendShare * 100).toFixed(0)}%（自动推算）`} value={input.nightShare} onChange={(v) => set({ nightShare: v })} step={0.05} max={1} />
          {!valid && <p role="alert" className="text-xs text-red-600 dark:text-red-400">峰值 + 夜间占比不能超过 100%</p>}
        </section>

        <section aria-labelledby="toggles-h" className="space-y-3 rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
          <h2 id="toggles-h" className="text-sm font-semibold">套餐与开关</h2>
          <PlanSelect label="deeprelay flat plan" value={toggles.deeprelayPlan} onChange={(v) => setT({ deeprelayPlan: v as Toggles["deeprelayPlan"] })}
            items={[
              { value: "hybrid", label: "Base $0.99 + 超量 PAYG（推荐）" },
              { value: "payg", label: "纯 PAYG（不订阅）" },
              { value: "base", label: "Base $0.99 单算" },
              { value: "plus", label: "Plus $4.99 单算" },
            ]} />
          <PlanSelect label="百炼 Token Plan" value={toggles.bailianTokenPlan} onChange={(v) => setT({ bailianTokenPlan: v as Toggles["bailianTokenPlan"] })}
            items={[
              { value: "none", label: "不订阅" },
              { value: "lite", label: "Lite ¥39（新客 ¥19.5）" },
              { value: "essential", label: "Essential ¥79（新客 ¥39.5）" },
              { value: "standard", label: "Standard ¥139" },
              { value: "pro", label: "Pro ¥312" },
            ]} />
          <PlanSelect label="CrowLLM 订阅" value={toggles.crowllmPlan} onChange={(v) => setT({ crowllmPlan: v as Toggles["crowllmPlan"] })}
            items={[
              { value: "pro", label: "Pro $25（含 $125 credit）" },
              { value: "none", label: "不订阅（付费渠道不可用）" },
            ]} />
          <PlanSelect label="UncensoredLabs 折扣包" value={toggles.uncensoredPkg} onChange={(v) => setT({ uncensoredPkg: v as Toggles["uncensoredPkg"] })}
            items={[
              { value: "none", label: "不购买（原价）" },
              { value: "developer", label: "Developer $20 · −2.5%" },
              { value: "growth", label: "Growth $50 · −5%" },
              { value: "scale", label: "Scale $200 · −10%" },
            ]} />
          <PlanSelect label="OpenCode Go 订阅" value={toggles.opencodePlan} onChange={(v) => setT({ opencodePlan: v as Toggles["opencodePlan"] })}
            items={[
              { value: "none", label: "不订阅（纯 PAYG 60% off）" },
              { value: "go", label: "Go $10/月（池 $100 面额）" },
              { value: "go-plus", label: "Go Plus $40/月（池 $200 面额）" },
            ]} />
          <PlanSelect label="Experiential 订阅档" value={toggles.experientialPro ? toggles.experientialTier : "none"} onChange={(v) => v === "none" ? setT({ experientialPro: false }) : setT({ experientialPro: true, experientialTier: v as Toggles["experientialTier"] })}
            items={[
              { value: "pro", label: "Pro $20/月（每日 700cr≈$7 免费池）" },
              { value: "max", label: "Max $200/月（每日 7,000cr≈$70）" },
              { value: "ultra", label: "Ultra $2,000/月（每日 70,000cr≈$700）" },
              { value: "none", label: "未订阅（按目录价）" },
            ]} />
          <ToggleRow label="CrowLLM 充值 +100% 加赠" desc={`至 ${data.crowllmPromo.endsAtHuman}，PAYG 实际成本减半`} checked={toggles.crowllmBonus} onChange={(v) => setT({ crowllmBonus: v })} />
          <ToggleRow label="OpenGateway Eco 大输入翻倍" desc="单请求总输入 >256K tokens 时价格 ×2" checked={toggles.ogwEcoDoubled} onChange={(v) => setT({ ogwEcoDoubled: v })} />
        </section>
      </div>

      {/* 结果区 */}
      <div className="space-y-4">
        {cheapest && valid && (
          <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/40">
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">最便宜组合</div>
            <div className="mt-1 text-lg font-bold text-emerald-900 dark:text-emerald-100">
              {cheapest.laneLabel} <span className="num">${cheapest.monthlyUSD.toFixed(2)}</span> /月
            </div>
            <p className="mt-1 text-xs text-emerald-800/80 dark:text-emerald-200/80">
              参照行（百炼/硅基按量）不参与评选；点开每行看计算假设——近似模型的误差可能大于价差
            </p>
          </div>
        )}

        <ol className="space-y-2" aria-label="各渠道月成本排序">
          {feasibleLanes.map((lane) => {
            const widthPct = Math.max(2, (lane.monthlyUSD / maxCost) * 100);
            return (
              <li key={lane.laneId} className={`rounded-lg border bg-white dark:bg-stone-900 ${lane.blocked ? "border-stone-200 opacity-60 dark:border-stone-800" : "border-stone-200 dark:border-stone-800"}`}>
                <Accordion>
                  <AccordionItem value={lane.laneId}>
                    <div className="flex items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-medium">{lane.laneLabel}</span>
                          {lane.reference && <span className="rounded bg-stone-100 px-1 text-[10px] text-stone-500 dark:bg-stone-800 dark:text-stone-400">参照</span>}
                          {lane.blocked && <span className="rounded bg-red-100 px-1 text-[10px] text-red-600 dark:bg-red-900/50 dark:text-red-300">需订阅准入</span>}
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

        {infeasibleLanes.length > 0 && (
          <section aria-labelledby="infeasible-h" className="space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-4 dark:border-red-900/60 dark:bg-red-950/20">
            <h2 id="infeasible-h" className="text-sm font-semibold text-red-800 dark:text-red-300">
              供应量不足 · 不参与排名（{infeasibleLanes.length}）
            </h2>
            <p className="text-xs text-red-700/80 dark:text-red-300/80">
              以下渠道的月供应上限低于你设定的用量——不是价格问题，是供应量物理上不够（额度阻断或速率封顶），因此移出排名列表：
            </p>
            <ul className="space-y-2">
              {infeasibleLanes.map((lane) => (
                <li key={lane.laneId} className="rounded-md border border-red-200/70 bg-white/70 px-3 py-2 dark:border-red-900/50 dark:bg-stone-900/60">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-sm font-medium text-stone-700 dark:text-stone-200">{lane.laneLabel}</span>
                    {lane.supplyM != null && (
                      <span className="num text-xs text-red-600 dark:text-red-400">
                        最大供应 {lane.supplyM.toLocaleString()}M tokens/月 &lt; 你的需求 {(input.monthlyInputM + input.monthlyOutputM).toLocaleString()}M tokens/月
                      </span>
                    )}
                  </div>
                  {lane.infeasibleReason && (
                    <p className="mt-1 text-xs leading-4 text-stone-500 dark:text-stone-400">{lane.infeasibleReason}</p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="text-xs text-stone-400 dark:text-stone-500">
          单位：美元/月。人民币渠道按 {data.cnyPerUsd} 折算对比（推断/约定汇率）。三套峰谷定义不可混用：官方为北京时间工作日 9-12+14-18 点（deeprelay 同此时段的 UTC 表达 01-04+06-10）；百炼/硅基为北京时间凌晨 2-8 每天；OpenGateway 为 KST 分时段。OpenCode/UncensoredLabs/CrowLLM/Experiential 不分峰谷。计算器已分别建模，你的「峰值/夜间占比」是近似映射。
        </p>
      </div>
    </div>
  );
}
