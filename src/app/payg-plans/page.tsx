import type { Metadata } from "next";
import { data, providerById } from "@/lib/data";
import type { Plan } from "@/lib/types";

export const metadata: Metadata = { title: "PAYG 与套餐" };

function tierCell(v: unknown) {
  if (v == null) return "—";
  if (typeof v === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return String(v);
}

const tierColumns: Record<string, { key: string; label: string; prefix?: string; suffix?: string }[]> = {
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
};

function renderCell(plan: Plan, key: string, v: unknown) {
  if (plan.id === "deeprelay-flat" && key === "weeklyCapInputM") {
    return `${tierCell(v)} / —`;
  }
  if (plan.id === "uncensored-30day" && key === "discount") {
    return v != null ? `−${(v as number) * 100}%` : "—";
  }
  if (key === "multiplier") return v != null ? `${v}×` : "—";
  if (key === "breakevenUtil") return v != null ? `${v}%` : "—";
  return tierCell(v);
}

function PlanCard({ plan }: { plan: Plan }) {
  const cols = tierColumns[plan.id] ?? [];
  const provider = providerById.get(plan.providerId);
  return (
    <article className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-base font-semibold">{plan.name}</h3>
        <span className="text-xs text-stone-400 dark:text-stone-500">{provider?.name} · {plan.currency}</span>
      </header>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500 dark:border-stone-800 dark:text-stone-400">
              {cols.map((c) => <th key={c.key} scope="col" className="px-2 py-1.5 font-medium">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {plan.tiers.map((t) => (
              <tr key={t.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800/60">
                {cols.map((c, ci) =>
                  ci === 0 ? (
                    <th key={c.key} scope="row" className="px-2 py-1.5 text-left font-medium">
                      {String(t.name)}
                      {t.note != null && <span className="ms-1 text-xs font-normal text-stone-400">{String(t.note)}</span>}
                    </th>
                  ) : (
                    <td key={c.key} className="num px-2 py-1.5">{renderCell(plan, c.key, t[c.key])}</td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="mt-3 space-y-1.5 text-sm text-stone-600 dark:text-stone-300">
        {Object.entries(plan.rules).map(([key, val]) => (
          <li key={key} className="flex gap-2">
            <span aria-hidden="true" className="text-stone-400">·</span>
            <span>
              {Array.isArray(val) ? (
                <>
                  <b className="font-medium">硬约束：</b>
                  {val.join("；")}
                </>
              ) : (
                String(val)
              )}
            </span>
          </li>
        ))}
      </ul>
      {plan.tiersNote && (
        <p className="mt-2 rounded bg-blue-50 px-2 py-1.5 text-xs text-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
          ℹ {plan.tiersNote}{plan.tiersSource === "api-live" ? "（本表来自 API 实时返回）" : ""}
        </p>
      )}
    </article>
  );
}

export default function PaygPlansPage() {
  const plans = data.plans;
  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-xl font-bold sm:text-2xl">PAYG 与套餐分区分析</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          按量（PAYG）价格已在总览矩阵中。这里专注拆解 <b>7 家的套餐机制</b>——它们的计费方向完全不同：
          deeprelay 是「平坦订阅+超量按量」，CrowLLM 是「批发 credit」，UncensoredLabs 是「充值送折扣窗口」，
          Experiential 是「限额内免费+超额原价」，百炼是「credits 月度清零制」（个人版+团队坐席版），OpenCode Go 是「月面额池+滚动窗口」，
          火山方舟是「AFP 面值信用额+三层限速窗」。
        </p>
      </section>

      <section aria-labelledby="mech-h" className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 id="mech-h" className="text-sm font-semibold">30 秒看懂七种机制</h2>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            { t: "flat plan（deeprelay）", d: "月费买固定额度（500M in + 50M out），超量转 PAYG。输出超 ~4M tokens/月就回本，几乎无脑买。" },
            { t: "批发 credit（CrowLLM）", d: "$25 买 $125 credit，credit 1:1 美元永不重置——同时是付费模型的准入门槛。" },
            { t: "折扣窗口（UncensoredLabs）", d: "充值等额 credit（永不过期）+ 30 天 token 折扣 −2.5~10%。小额不如直接 $3 起充。" },
            { t: "限额免费（Experiential）", d: "每日 700cr≈$7 面值内免费，超额按目录原价（别家 5-10 倍价）扣。交互使用神器，跑批灾难。" },
            { t: "credits 清零制（百炼）", d: "月付 ¥39-312 买 credits，月底清零、用尽即阻断。仅限编程 agent 交互使用，夜间五折。" },
            { t: "月面额池（OpenCode Go）", d: "$10 买 $100/月面额池（V4.1-Flash），月内自由分配 + 5h/周/月三层滚动窗。仅限 coding agent 流量。⚠️ 面额按目录价还是 6 折价折算未明确（待确认）。达顶可开 Extra Usage 按 PAYG 价继续。" },
            { t: "AFP 信用额+限速窗（火山方舟）", d: "¥40 买 20,000 AFP/月（1 AFP≈¥1 目录面值，500× 倍率全场最高）。真正的约束是限速窗：5h 2,000 AFP——按用户实测混合口径 ≈¥240/百万 tokens 消耗速度折算。限智能体交互场景，AFP 用尽即限流不转按量。" },
          ].map((m) => (
            <div key={m.t} className="rounded-md border border-stone-100 p-3 dark:border-stone-800">
              <div className="font-medium">{m.t}</div>
              <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{m.d}</div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="plans-h" className="space-y-4">
        <h2 id="plans-h" className="text-base font-semibold">套餐明细</h2>
        {plans.map((p) => <PlanCard key={p.id} plan={p} />)}
      </section>

      <section aria-labelledby="nogplan-h" className="rounded-lg border border-stone-200 bg-white p-4 text-sm dark:border-stone-800 dark:bg-stone-900">
        <h2 id="nogplan-h" className="font-semibold">没有套餐的两家</h2>
        <ul className="mt-2 space-y-1.5 text-stone-600 dark:text-stone-300">
          <li>· <b>OpenGateway</b>：纯 prepaid PAYG。Eco −90% 常时促销（"可能随时结束"）、UltraFast 分时段 −30~70%；无订阅体系，团队折扣在 Eco 上不可叠加。</li>
          <li>· <b>火山方舟 PAYG</b>：标准（¥2/¥8/¥0.04，无峰谷）与独家 economy 经济档（¥1.6/¥6.4/¥0.032，同权重速度略慢）按量自明，套餐走上面的 Agent Plan；另有 Coding Plan（lite ¥40/pro ¥200）为独立产品线，本站暂不收录。</li>
          <li>· <b>官方 DeepSeek</b>：纯按量 + 充值余额。人民币计价（输入 ¥2/¥1、缓存 ¥0.04/¥0.02、输出 ¥8/¥4），峰值北京时间工作日 9-12+14-18 点，周末+法定节假日全天闲时——本身就是"隐形套餐"。⚠️ 旧模型 deepseek-chat（V3）已下线，官方当前只有 deepseek-flash 与 deepseek-v4-pro。</li>
        </ul>
      </section>
    </div>
  );
}
